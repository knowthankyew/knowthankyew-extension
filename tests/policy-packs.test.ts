import { describe, it, expect } from 'vitest';
import {
  ALL_POLICY_PACKS,
  compilePolicyPack,
  COMPILED_POLICY_RULES,
  ukDmccPack,
  euCrdPack,
} from '../src/core/policy-packs';
import safeRegex from 'safe-regex';

describe('Declarative Policy Pack Architecture (policy-packs.test.ts)', () => {
  it('loads valid bundled policy packs with required fields', () => {
    expect(ALL_POLICY_PACKS.length).toBe(4);
    expect(ukDmccPack.packId).toBe('uk-dmcc');
    expect(euCrdPack.packId).toBe('eu-crd');

    const validCategories = [
      'AUTO_RENEWAL',
      'ARBITRATION',
      'UNILATERAL_CHANGE',
      'SURVEILLANCE',
      'WARRANTY_DISCLAIMER',
    ];
    const validClassifications = [
      'STATUTORY_VIOLATION',
      'RIGHTS_WAIVER',
      'ONE_SIDED_DISCRETION',
      'SURVEILLANCE_NOTICE',
      'PROSPECTIVE_DUTY',
    ];

    for (const pack of ALL_POLICY_PACKS) {
      expect(pack.packId).toMatch(/^[a-z0-9-]+$/);
      expect(typeof pack.name).toBe('string');
      expect(pack.name.trim().length).toBeGreaterThan(0);
      expect(typeof pack.jurisdiction).toBe('string');
      expect(pack.jurisdiction.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(pack.rules)).toBe(true);
      expect(pack.rules.length).toBeGreaterThan(0);

      for (const rule of pack.rules) {
        expect(rule.id).toMatch(/^[A-Z0-9-]+$/);
        expect(typeof rule.title).toBe('string');
        expect(rule.title.trim().length).toBeGreaterThan(0);
        expect(validCategories).toContain(rule.category);
        expect(validClassifications).toContain(rule.classification);
        expect(rule.severity).toMatch(/^(CRITICAL|WARNING|INFO)$/);
        expect(Array.isArray(rule.patterns)).toBe(true);
        expect(rule.patterns.length).toBeGreaterThan(0);
        expect(typeof rule.statute?.code).toBe('string');
        expect(rule.statute.code.trim().length).toBeGreaterThan(0);
        expect(typeof rule.statute?.title).toBe('string');
        expect(rule.statute.title.trim().length).toBeGreaterThan(0);
        expect(typeof rule.statute?.jurisdiction).toBe('string');
        expect(rule.statute.jurisdiction.trim().length).toBeGreaterThan(0);
        expect(typeof rule.statute?.plainExplanation).toBe('string');
        expect(rule.statute.plainExplanation.trim().length).toBeGreaterThan(0);
        expect(typeof rule.explanation).toBe('string');
        expect(rule.explanation.trim().length).toBeGreaterThan(0);
        expect(typeof rule.recommendation).toBe('string');
        expect(rule.recommendation.trim().length).toBeGreaterThan(0);

        // Verify tracking metadata for CI legal monitor
        if (rule.tracking) {
          expect(Array.isArray(rule.tracking.apiKeywords)).toBe(true);
          expect(rule.tracking.apiKeywords.length).toBeGreaterThan(0);
          expect(rule.tracking.lastVerifiedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }
    }
  });

  it('compiles declarative string patterns into executable and safe RegExps', () => {
    for (const pack of ALL_POLICY_PACKS) {
      const compiled = compilePolicyPack(pack);
      expect(compiled.length).toBe(pack.rules.length);

      for (const rule of compiled) {
        for (const pattern of rule.patterns) {
          expect(pattern).toBeInstanceOf(RegExp);
          expect(pattern.flags).toContain('i');
          expect(safeRegex(pattern)).toBe(true);
        }
      }
    }
  });

  it('verifies COMPILED_POLICY_RULES accurately populates engine rules across all jurisdictions', () => {
    expect(COMPILED_POLICY_RULES.length).toBe(19);
    const ruleIds = COMPILED_POLICY_RULES.map(r => r.id);

    // US Federal
    expect(ruleIds).toContain('AR-001');
    expect(ruleIds).toContain('AR-002');
    expect(ruleIds).toContain('ARB-001');
    expect(ruleIds).toContain('ARB-002');
    expect(ruleIds).toContain('ARB-003');
    expect(ruleIds).toContain('UNI-001');
    expect(ruleIds).toContain('UNI-002');

    // State ARL
    expect(ruleIds).toContain('AR-003');
    expect(ruleIds).toContain('SURV-001');
    expect(ruleIds).toContain('SURV-002');
    expect(ruleIds).toContain('US-CO-001');
    expect(ruleIds).toContain('US-IL-001');
    expect(ruleIds).toContain('US-OR-001');

    // UK DMCC
    expect(ruleIds).toContain('UK-AR-001');
    expect(ruleIds).toContain('UK-AR-002');
    expect(ruleIds).toContain('UK-CONS-001');

    // EU CRD
    expect(ruleIds).toContain('EU-AR-001');
    expect(ruleIds).toContain('EU-AR-002');
    expect(ruleIds).toContain('EU-SURV-001');

    // Jurisdiction checks
    expect(COMPILED_POLICY_RULES.some(r => r.statute?.jurisdiction === 'UK')).toBe(true);
    expect(COMPILED_POLICY_RULES.some(r => r.statute?.jurisdiction === 'EU')).toBe(true);
  });
});
