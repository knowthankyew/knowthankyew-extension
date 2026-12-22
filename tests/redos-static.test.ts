import { describe, it, expect } from 'vitest';
import safeRegex from 'safe-regex';
import { ALL_RULES } from '../src/core/engine';

describe('ReDoS Star-Height Heuristic Screening (safe-regex)', () => {
  it('screens every regex pattern with safe-regex star-height heuristic against exponential backtracking', () => {
    const results: Array<{ id: string; pattern: string; isSafe: boolean }> = [];

    for (const rule of ALL_RULES) {
      for (const pattern of rule.patterns) {
        const isSafe = safeRegex(pattern);
        results.push({ id: rule.id, pattern: pattern.toString(), isSafe });
      }
    }

    // Print heuristic screening table
    console.log('\n=== SAFE-REGEX STAR-HEIGHT HEURISTIC SCREENING TABLE ===');
    for (const res of results) {
      console.log(`[${res.isSafe ? 'SAFE' : 'DANGEROUS'}] ${res.id}: ${res.pattern}`);
    }

    const unsafePatterns = results.filter(r => !r.isSafe);
    expect(unsafePatterns).toEqual([]);
  });
});
