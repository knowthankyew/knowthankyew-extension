import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync, statSync, rmSync, existsSync } from 'fs';
import { resolve, join } from 'path';
import { execSync } from 'child_process';
import { Script } from 'node:vm';
import { parseAst } from 'vite';

/**
 * Parse a compiled JS bundle and report any ES module syntax (`import`, `export`,
 * `import.meta`, or classic-script `vm.Script` parse failure). Using the AST + V8
 * classic-script parser avoids false positives from prose strings inside literals.
 */
function findEsModuleSyntax(code: string): string[] {
  const findings: string[] = [];
  const ast = parseAst(code);

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    const type = record.type;
    if (
      type === 'ImportDeclaration' ||
      type === 'ImportExpression' ||
      type === 'ExportNamedDeclaration' ||
      type === 'ExportDefaultDeclaration' ||
      type === 'ExportAllDeclaration' ||
      type === 'MetaProperty'
    ) {
      findings.push(String(type));
    }
    for (const key of Object.keys(record)) {
      if (key === 'type' || key === 'start' || key === 'end') continue;
      walk(record[key]);
    }
  }

  walk(ast);

  try {
    new Script(code);
  } catch (err) {
    if (findings.length === 0) {
      const message = err instanceof Error ? err.message : String(err);
      findings.push(`ClassicScriptSyntaxError: ${message}`);
    }
  }

  return findings;
}

describe('Production Bundle Egress & Manifest Invariants (bundle-invariants.test.ts)', () => {
  const distDir = resolve(__dirname, '../dist');

  beforeAll(() => {
    // Ensure standard production build exists for testing without wiping during parallel test runs
    if (
      !existsSync(resolve(distDir, 'background/service-worker.js')) ||
      !existsSync(resolve(distDir, 'content/scanner.js')) ||
      !existsSync(resolve(distDir, 'manifest.json'))
    ) {
      execSync('npm run build', { cwd: resolve(__dirname, '..'), stdio: 'pipe' });
    }
  }, 30000);

  function getJsFilesRecursively(dir: string): string[] {
    const entries = readdirSync(dir);
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      if (statSync(fullPath).isDirectory()) {
        files.push(...getJsFilesRecursively(fullPath));
      } else if (entry.endsWith('.js')) {
        files.push(fullPath);
      }
    }
    return files;
  }

  it('verifies 100% absence of network egress primitives across all compiled JS files', () => {
    const jsFiles = getJsFilesRecursively(distDir);
    expect(jsFiles.length).toBeGreaterThan(0);
    const hasScanner = jsFiles.some(f => f.endsWith('scanner.js'));
    expect(hasScanner, 'Expected dist/content/scanner.js to be compiled and verified').toBe(true);

    const forbiddenPatterns = [
      /\bfetch\s*\(/,
      /\bWebSocket\b/,
      /\bsendBeacon\b/,
      /\bXMLHttpRequest\b/,
      /\bEventSource\b/,
      /\bimportScripts\s*\(/,
      /\/v1\/traces/,
      /__KTY_TEST_HOOK_/,
    ];

    const violations: Array<{ file: string; pattern: string }> = [];

    for (const filePath of jsFiles) {
      const content = readFileSync(filePath, 'utf-8');
      for (const pattern of forbiddenPatterns) {
        if (pattern.test(content)) {
          violations.push({
            file: filePath.replace(distDir, 'dist'),
            pattern: pattern.toString(),
          });
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('verifies content/scanner.js is an isolated classic script (IIFE) with 0 ES module import/export statements', () => {
    const scannerPath = resolve(distDir, 'content/scanner.js');
    expect(existsSync(scannerPath), 'dist/content/scanner.js must exist').toBe(true);

    const content = readFileSync(scannerPath, 'utf-8');

    // Content scripts injected into host tabs execute as classic scripts.
    // If Vite/Rollup code-splits or treats the content script as an ES module,
    // browsers throw: "Uncaught SyntaxError: Cannot use import statement outside a module"
    expect(
      findEsModuleSyntax(content),
      'dist/content/scanner.js must be a valid classic script with 0 ES module import/export statements'
    ).toEqual([]);

    // Must be compiled as an executable self-contained script
    expect(content.length).toBeGreaterThan(20000);
  });

  it('verifies manifest.json version matches package.json and enforces connect-src none', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf-8'));
    const manifest = JSON.parse(readFileSync(resolve(distDir, 'manifest.json'), 'utf-8'));

    expect(manifest.version).toBe(pkg.version);
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.content_security_policy.extension_pages).toContain("connect-src 'none'");
  });

  it('verifies loopback client is actively preserved when VITE_LOCAL_ML_ENABLED=true is set', () => {
    const rootDir = resolve(__dirname, '..');
    const testDistMl = resolve(__dirname, '../dist-test-ml');
    try {
      execSync('npx vite build --outDir dist-test-ml --bypass-lock', {
        cwd: rootDir,
        stdio: 'pipe',
        env: { ...process.env, VITE_LOCAL_ML_ENABLED: 'true' },
      });
      const jsFiles = getJsFilesRecursively(testDistMl);
      const hasLoopbackClient = jsFiles.some(f => readFileSync(f, 'utf-8').includes('127.0.0.1:8420'));
      expect(hasLoopbackClient).toBe(true);

      const manifest = JSON.parse(readFileSync(resolve(testDistMl, 'manifest.json'), 'utf-8'));
      expect(manifest.content_security_policy.extension_pages).toContain('127.0.0.1:8420');
      expect(manifest.host_permissions).toContain('http://127.0.0.1:8420/*');
    } finally {
      rmSync(testDistMl, { recursive: true, force: true });
    }
  }, 30000);

  it('verifies Firefox build target generates valid Gecko settings and background.scripts', () => {
    const rootDir = resolve(__dirname, '..');
    const testDistFfx = resolve(__dirname, '../dist-test-firefox');
    try {
      execSync('npx vite build --outDir dist-test-firefox --bypass-lock', {
        cwd: rootDir,
        stdio: 'pipe',
        env: { ...process.env, TARGET_BROWSER: 'firefox' },
      });
      const manifest = JSON.parse(readFileSync(resolve(testDistFfx, 'manifest.json'), 'utf-8'));
      expect(manifest.browser_specific_settings?.gecko?.id).toBe('reality-engine@knowthankyew.org');
      expect(manifest.browser_specific_settings?.gecko?.data_collection_permissions?.required).toEqual(['none']);
      expect(manifest.browser_specific_settings?.gecko_android?.strict_min_version).toBe('115.0');
      expect(manifest.background?.scripts).toEqual(['background/service-worker.js']);
      expect(manifest.background?.type).toBe('module');
      expect(manifest.content_security_policy.extension_pages).toContain("connect-src 'none'");

      const jsFiles = getJsFilesRecursively(testDistFfx);
      expect(jsFiles.length).toBeGreaterThan(0);
      const scannerFfx = resolve(testDistFfx, 'content/scanner.js');
      expect(existsSync(scannerFfx)).toBe(true);
      const scannerContent = readFileSync(scannerFfx, 'utf-8');
      expect(findEsModuleSyntax(scannerContent)).toEqual([]);

      const forbiddenPatterns = [
        /\bfetch\s*\(/,
        /\bWebSocket\b/,
        /\bsendBeacon\b/,
        /\bXMLHttpRequest\b/,
        /\bEventSource\b/,
        /\bimportScripts\s*\(/,
        /\/v1\/traces/,
        /__KTY_TEST_HOOK_/,
      ];
      for (const filePath of jsFiles) {
        const content = readFileSync(filePath, 'utf-8');
        for (const pattern of forbiddenPatterns) {
          expect(pattern.test(content)).toBe(false);
        }
      }
    } finally {
      rmSync(testDistFfx, { recursive: true, force: true });
    }
  }, 30000);

  it('verifies Safari build target generates valid MV3 manifest and zero-egress JS', () => {
    const rootDir = resolve(__dirname, '..');
    const testDistSafari = resolve(__dirname, '../dist-test-safari');
    try {
      execSync('npx vite build --outDir dist-test-safari --bypass-lock', {
        cwd: rootDir,
        stdio: 'pipe',
        env: { ...process.env, TARGET_BROWSER: 'safari' },
      });
      const manifest = JSON.parse(readFileSync(resolve(testDistSafari, 'manifest.json'), 'utf-8'));
      expect(manifest.browser_specific_settings).toBeUndefined();
      expect(manifest.version_name).toBeUndefined();
      expect(manifest.host_permissions).toBeUndefined();
      expect(manifest.permissions).toEqual(['activeTab', 'storage', 'scripting']);
      expect(manifest.background?.service_worker).toBe('background/service-worker.js');
      expect(manifest.background?.type).toBeUndefined();
      expect(manifest.options_ui?.open_in_tab).toBeUndefined();
      expect(manifest.content_security_policy.extension_pages).toContain("connect-src 'none'");

      const swSafari = resolve(testDistSafari, 'background/service-worker.js');
      expect(existsSync(swSafari)).toBe(true);
      const swSafariContent = readFileSync(swSafari, 'utf-8');
      expect(findEsModuleSyntax(swSafariContent)).toEqual([]);

      const jsFiles = getJsFilesRecursively(testDistSafari);
      expect(jsFiles.length).toBeGreaterThan(0);
      const scannerSafari = resolve(testDistSafari, 'content/scanner.js');
      expect(existsSync(scannerSafari)).toBe(true);
      const scannerContent = readFileSync(scannerSafari, 'utf-8');
      expect(findEsModuleSyntax(scannerContent)).toEqual([]);

      const forbiddenPatterns = [
        /\bfetch\s*\(/,
        /\bWebSocket\b/,
        /\bsendBeacon\b/,
        /\bXMLHttpRequest\b/,
        /\bEventSource\b/,
        /\bimportScripts\s*\(/,
        /\/v1\/traces/,
        /__KTY_TEST_HOOK_/,
      ];
      for (const filePath of jsFiles) {
        const content = readFileSync(filePath, 'utf-8');
        for (const pattern of forbiddenPatterns) {
          expect(pattern.test(content)).toBe(false);
        }
      }
    } finally {
      rmSync(testDistSafari, { recursive: true, force: true });
    }
  }, 30000);

  it('correctly detects and rejects same-line ES module import/export statements in classic scripts', () => {
    // Positive controls: same-line or minified ES module statements must be detected
    expect(findEsModuleSyntax('(()=>{})();import "./chunk.js";').length).toBeGreaterThan(0);
    expect(findEsModuleSyntax('const x=1;import("./dynamic.js");').length).toBeGreaterThan(0);
    expect(findEsModuleSyntax('import*as foo from"bar";').length).toBeGreaterThan(0);
    expect(findEsModuleSyntax('(()=>{})();export default foo;').length).toBeGreaterThan(0);
    expect(findEsModuleSyntax('const a=1;export{a};').length).toBeGreaterThan(0);

    // Negative controls: identifier substrings and string/template literals must not trigger
    expect(findEsModuleSyntax('const important = true;')).toEqual([]);
    expect(findEsModuleSyntax('function exportingData() {}')).toEqual([]);
    expect(findEsModuleSyntax('const labels = { export: `Local export generated` };')).toEqual([]);
    expect(findEsModuleSyntax('const prose = \'import("./fake.js") export default x\';')).toEqual([]);
  });
});
