import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import puppeteer, { Browser, Page } from 'puppeteer';
import http from 'http';
import { resolve } from 'path';
import { existsSync } from 'fs';
import { execSync } from 'child_process';

describe('Real-Chromium E2E Browser & Network Interception Test (chromium-e2e.test.ts)', () => {
  let server: http.Server;
  let serverPort: number;
  let browser: Browser;
  let distPath: string;
  let checkoutBodyHtml = `
          <!DOCTYPE html>
          <html>
            <head><title>Predatory Checkout Fixture</title></head>
            <body>
              <main class="checkout-form">
                <h1>Complete Your Order</h1>
                <div class="legal-terms">
                  <p id="t1">Your subscription automatically renews each month until you cancel.</p>
                  <p id="t2">To cancel your membership, you must call our hotline during business hours.</p>
                  <p id="t3">Any dispute shall be resolved exclusively through binding arbitration.</p>
                  <p id="t4">You waive any right to bring or participate in class action lawsuits.</p>
                  <p id="t5">We reserve the right to modify these terms at any time without notice.</p>
                  <p id="t6">We may sell or share your personal information with third-party advertisers.</p>
                </div>
              </main>
            </body>
          </html>
        `;
  let exfilServerHits = 0;
  const recordedNetworkRequests: string[] = [];

  beforeAll(async () => {
    distPath = resolve(__dirname, '../dist');
    if (!existsSync(distPath) || !existsSync(resolve(distPath, 'manifest.json'))) {
      execSync('npm run build', { cwd: resolve(__dirname, '..'), stdio: 'pipe' });
    }

    // 1. Spin up a local fixture HTTP server
    server = http.createServer((req, res) => {
      if (req.url === '/checkout') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(checkoutBodyHtml);
        return;
      }
      if (req.url === '/exfil-probe') {
        exfilServerHits += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reachable: true, hits: exfilServerHits }));
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolvePromise) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (typeof addr === 'object' && addr) {
          serverPort = addr.port;
        }
        resolvePromise();
      });
    });

    // 2. Launch real Chromium with the unpacked extension loaded
    browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        `--disable-extensions-except=${distPath}`,
        `--load-extension=${distPath}`,
      ],
    });
  }, 60000);

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }, 60000);

  it('loads the unpacked extension, scans the checkout fixture page, and captures 100% of network traffic', async () => {
    const page: Page = await browser.newPage();

    // Record every single outbound network request initiated by the browser
    page.on('request', (req) => {
      recordedNetworkRequests.push(req.url());
    });

    // Navigate to the checkout fixture page
    const pageUrl = `http://127.0.0.1:${serverPort}/checkout`;
    await page.goto(pageUrl, { waitUntil: 'networkidle2' });

    // Inject and execute the production scanner script in the page context
    const scannerPath = resolve(distPath, 'content/scanner.js');
    await page.addScriptTag({ path: scannerPath });

    // Execute the real production KtyContentScanner bundle (fail hard on error — no fallback)
    const scanResult = await page.evaluate(() => {
      const scanner = (window as any).KtyContentScanner;
      if (!scanner || typeof scanner.executeScan !== 'function') {
        throw new Error('Production KtyContentScanner bundle failed to initialize');
      }
      return scanner.executeScan();
    });

    expect(scanResult).toBeDefined();
    expect(scanResult.urlDomain).toBe('127.0.0.1');
    expect(scanResult.riskScore).toBeGreaterThan(0);
    expect(scanResult.summary.critical).toBeGreaterThanOrEqual(2);
    expect(scanResult.matches.length).toBeGreaterThanOrEqual(3);
    const matchedRuleIds = scanResult.matches.map((m: any) => m.ruleId);
    expect(matchedRuleIds).toEqual(expect.arrayContaining(['AR-001', 'AR-002', 'UNI-001']));

    // Assert that ALL network requests are strictly confined to local fixture or extension origins
    expect(recordedNetworkRequests.length).toBeGreaterThan(0);
    const nonLocalRequests = recordedNetworkRequests.filter(
      (url) => !url.startsWith(`http://127.0.0.1:${serverPort}`) && !url.startsWith('chrome-extension://')
    );

    console.log(`[Chromium E2E] Recorded ${recordedNetworkRequests.length} total browser network requests.`);
    console.log(`[Chromium E2E] External egress requests: ${nonLocalRequests.length}`);
    expect(nonLocalRequests).toEqual([]);
  });

  it('NEGATIVE CONTROL: Verifies Chromium physically blocks external fetch in extension page context via connect-src none', async () => {
    // Wait for the real MV3 extension service worker / extension target (fail hard if missing — no mock-id fallback)
    const extensionTarget = await browser.waitForTarget(
      (t) => t.url().startsWith('chrome-extension://'),
      { timeout: 5000 }
    );
    const extensionId = new URL(extensionTarget.url()).hostname;
    expect(extensionId).toMatch(/^[a-p]{32}$/);

    // Verify local probe endpoint is reachable outside extension CSP first
    const baselineRes = await fetch(`http://127.0.0.1:${serverPort}/exfil-probe`);
    expect(baselineRes.status).toBe(200);
    const hitsBeforeExtensionProbe = exfilServerHits;

    const popupPage = await browser.newPage();
    try {
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'load' });

      // Attempt an outbound fetch to the live local probe server while capturing securitypolicyviolation
      const probeResult: {
        outcome: string;
        status: number | null;
        errorMessage: string | null;
        violation: { violatedDirective: string; effectiveDirective: string; blockedURI: string } | null;
      } = await popupPage.evaluate(async (probeUrl: string) => {
        let violation: { violatedDirective: string; effectiveDirective: string; blockedURI: string } | null = null;
        const onViolation = (e: SecurityPolicyViolationEvent) => {
          violation = {
            violatedDirective: e.violatedDirective,
            effectiveDirective: e.effectiveDirective,
            blockedURI: e.blockedURI,
          };
        };
        document.addEventListener('securitypolicyviolation', onViolation, { once: true });

        try {
          const resp = await fetch(probeUrl, { method: 'GET' });
          return {
            outcome: 'FETCH_SUCCEEDED',
            status: resp.status,
            errorMessage: null,
            violation,
          };
        } catch (err: any) {
          await new Promise((r) => setTimeout(r, 25));
          return {
            outcome: 'BLOCKED',
            status: null,
            errorMessage: err?.message || String(err),
            violation,
          };
        } finally {
          document.removeEventListener('securitypolicyviolation', onViolation);
        }
      }, `http://127.0.0.1:${serverPort}/exfil-probe`);

      console.log('[Chromium E2E Negative Control Result]:', JSON.stringify(probeResult));
      expect(probeResult.outcome).toBe('BLOCKED');
      expect(probeResult.violation).not.toBeNull();
      expect(probeResult.violation?.effectiveDirective || probeResult.violation?.violatedDirective).toContain(
        'connect-src'
      );
      expect(probeResult.violation?.blockedURI).toContain(`127.0.0.1:${serverPort}`);
      expect(exfilServerHits).toBe(hitsBeforeExtensionProbe);
    } finally {
      await popupPage.close();
    }
  });
});
