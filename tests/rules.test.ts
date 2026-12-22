import { describe, it, expect } from 'vitest';
import { ALL_RULES } from '../src/core/engine';

describe('Auto-Renewal Rule Pack (ROSCA & State ARLs)', () => {
  it('detects negative option automatic renewal clauses', () => {
    const text = 'Your subscription automatically renews for successive one-month periods unless you cancel at least 24 hours prior.';
    const rule = ALL_RULES.find(r => r.id === 'AR-001')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Your one-month pass ends on the expiration date and requires a manual renewal in your account settings before any new charge occurs.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects phone-only cancellation dark patterns', () => {
    const text = 'To cancel your membership, you must call our customer support department during regular business hours.';
    const rule = ALL_RULES.find(r => r.id === 'AR-002')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'You can cancel your membership online at any time with one click in your account dashboard, and our phone support line is optional.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects free trial conversion traps', () => {
    const text = 'Upon the expiration of your trial, your account will be billed the standard price automatically.';
    const rule = ALL_RULES.find(r => r.id === 'AR-003')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'When your 14-day free trial ends, your account simply pauses with zero charges unless you choose to purchase a paid plan.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('Arbitration & Class Action Waiver Rule Pack', () => {
  it('detects mandatory binding arbitration agreements', () => {
    const text = 'Any dispute arising out of or relating to this contract shall be resolved by binding arbitration administered by the American Arbitration Association.';
    const rule = ALL_RULES.find(r => r.id === 'ARB-001')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const contractorText = 'You and the contractor agree to binding arbitration for all disputes.';
    expect(rule.patterns.some(p => p.test(contractorText))).toBe(true);

    const clientText = 'You and the client agree to binding arbitration regarding any claim.';
    expect(rule.patterns.some(p => p.test(clientText))).toBe(true);

    const benign = 'Any dispute arising out of this agreement may be brought in public state or federal court, and you retain your full right to a jury trial unless both parties voluntarily elect optional mediation.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects class action bans', () => {
    const text = 'You waive the right to pursue any class action against the company or participate as a plaintiff or class member.';
    const rule = ALL_RULES.find(r => r.id === 'ARB-002')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Nothing in these terms limits your right to participate in a class action, collective proceeding, or representative lawsuit in court.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('Unilateral Modification Rule Pack', () => {
  it('detects unilateral rights to modify without notice', () => {
    const text = 'We reserve the right to modify these terms at any time without notice in our sole discretion.';
    const rule = ALL_RULES.find(r => r.id === 'UNI-001')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'We will provide at least 30 days advance email notice before any material changes to these terms take effect, giving you the opportunity to review and accept or decline the updates.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects deemed consent via continued usage', () => {
    const text = 'Your continued use of the service thereafter shall constitute your acceptance of the revised terms.';
    const rule = ALL_RULES.find(r => r.id === 'UNI-002')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Continued use of the service does not imply consent to material price increases; revised terms apply only after you click an affirmative acceptance prompt.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('Surveillance & Data Brokerage Rule Pack', () => {
  it('detects third-party behavioral advertising data sharing', () => {
    const text = 'We may share your personal information with third-party advertisers for targeted cross-context tracking.';
    const rule = ALL_RULES.find(r => r.id === 'SURV-001')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'We never sell or trade customer records, and personal information is used strictly to deliver your requested service without third-party advertising networks.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects continuous background biometric or location collection', () => {
    const text = 'We collect precise geolocation data in the background while the application is closed.';
    const rule = ALL_RULES.find(r => r.id === 'SURV-002')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Location access is used only while you actively request a delivery map, and we do not record biometric identifiers or track GPS coordinates when the app is closed.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('Arbitration Opt-Out Provision (ARB-003)', () => {
  it('detects 30-day arbitration opt-out provisions', () => {
    const text = 'You have the right to opt-out of this arbitration agreement by mailing a written notice within 30 days.';
    const rule = ALL_RULES.find(r => r.id === 'ARB-003')!;
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Optional dispute resolution preferences can be updated anytime in your online profile settings, and no arbitration agreement applies to your account.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('UK DMCC Act 2024 Rule Pack', () => {
  it('detects missing pre-renewal reminder disclosures (UK-AR-001)', () => {
    const text = 'Your subscription will automatically renew each month without prior notice unless cancelled.';
    const rule = ALL_RULES.find(r => r.id === 'UK-AR-001')!;
    expect(rule.id).toBe('UK-AR-001');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'For UK subscribers, we send a clear email renewal reminder notice at least 14 days before any subscription renewal or concessionary trial rollover.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects 14-day cooling-off rights waivers (UK-AR-002)', () => {
    const text = 'You acknowledge and waive cooling-off period once digital content is accessed.';
    const rule = ALL_RULES.find(r => r.id === 'UK-AR-002')!;
    expect(rule.id).toBe('UK-AR-002');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'UK consumers retain a full 14-day cooling-off period from initial sign-up and each annual renewal, with an immediate pro-rata refund upon cancellation.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects unilateral variation of material subscription terms (UK-CONS-001)', () => {
    const text = 'We reserve the right to vary subscription fees at any time at our sole discretion.';
    const rule = ALL_RULES.find(r => r.id === 'UK-CONS-001')!;
    expect(rule.id).toBe('UK-CONS-001');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'UK subscription fees remain fixed for your billing cycle, and any proposed price change requires 30 days written notice and your right to exit penalty-free.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('EU Consumer Rights Directive (2011/83/EU) Rule Pack', () => {
  it('detects pre-ticked consent boxes (EU-AR-001)', () => {
    const text = 'The monthly subscription checkbox is pre-selected for your convenience at checkout.';
    const rule = ALL_RULES.find(r => r.id === 'EU-AR-001')!;
    expect(rule.id).toBe('EU-AR-001');
    expect(rule.patterns.some(p => p.test(text))).toBe(true);

    const directText = 'An additional fee is checked by default at checkout.';
    expect(rule.patterns.some(p => p.test(directText))).toBe(true);

    const benign = 'All optional add-on services and monthly subscription checkboxes remain unchecked at checkout until you actively select them.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects statutory withdrawal right waivers (EU-AR-002)', () => {
    const text = 'By subscribing to this digital service you waive right of withdrawal immediately.';
    const rule = ALL_RULES.find(r => r.id === 'EU-AR-002')!;
    expect(rule.id).toBe('EU-AR-002');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'EU customers may exercise their statutory 14-day right of withdrawal for any reason without penalty by notifying our support team.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects bundled tracking and profiling consent (EU-SURV-001)', () => {
    const text = 'Agreeing to these terms includes consent to profiling and targeted advertising.';
    const rule = ALL_RULES.find(r => r.id === 'EU-SURV-001')!;
    expect(rule.id).toBe('EU-SURV-001');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Accepting these terms covers core service delivery only; optional analytics cookies and marketing preferences are managed separately in your privacy panel.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('Expanded State ARL Rule Pack (CO, IL, OR)', () => {
  it('detects Colorado advance renewal notice disclaimers (US-CO-001)', () => {
    const text = 'Colorado residents agree that no advance notice of subscription renewal shall be given.';
    const rule = ALL_RULES.find(r => r.id === 'US-CO-001')!;
    expect(rule.id).toBe('US-CO-001');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Colorado residents receive an advance renewal reminder email with clear cancellation instructions at least 25 days prior to any recurring charge.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects Illinois asymmetric online cancellation obstructions (US-IL-001)', () => {
    const text = 'Illinois residents must call our customer service hotline to cancel your subscription.';
    const rule = ALL_RULES.find(r => r.id === 'US-IL-001')!;
    expect(rule.id).toBe('US-IL-001');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Illinois subscribers who sign up online can cancel directly online from their account page with an instant confirmation receipt.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });

  it('detects Oregon statutory acknowledgment and cancellation omissions (US-OR-001)', () => {
    const text = 'Oregon residents acknowledge that no written acknowledgment or cancellation details will be provided.';
    const rule = ALL_RULES.find(r => r.id === 'US-OR-001')!;
    expect(rule.id).toBe('US-OR-001');
    const matched = rule.patterns.some(p => p.test(text));
    expect(matched).toBe(true);

    const benign = 'Oregon residents receive a written email acknowledgment summarizing offer terms, renewal pricing, and step-by-step online cancellation instructions.';
    expect(rule.patterns.some(p => p.test(benign))).toBe(false);
  });
});

describe('Negative Tests: False Positive Prevention', () => {
  it('does NOT trigger on standard benign cancellation language', () => {
    const text = 'You may cancel your subscription at any time through your online account settings. No fees or penalties apply.';
    for (const rule of ALL_RULES) {
      const matched = rule.patterns.some(p => p.test(text));
      expect(matched, `Rule ${rule.id} (${rule.title}) should NOT match benign cancellation language`).toBe(false);
    }
  });

  it('does NOT trigger on standard privacy-respecting data policy', () => {
    const text = 'We do not sell or share your personal data with third parties. Your information is stored securely and deleted upon account closure.';
    for (const rule of ALL_RULES) {
      const matched = rule.patterns.some(p => p.test(text));
      expect(matched, `Rule ${rule.id} (${rule.title}) should NOT match privacy-respecting policy`).toBe(false);
    }
  });

  it('does NOT trigger on standard refund policy language', () => {
    const text = 'If you are not satisfied with your purchase, you may request a full refund within 30 days. Contact our support team via email or chat for assistance.';
    for (const rule of ALL_RULES) {
      const matched = rule.patterns.some(p => p.test(text));
      expect(matched, `Rule ${rule.id} (${rule.title}) should NOT match standard refund policy`).toBe(false);
    }
  });

  it('does NOT trigger on standard UK statutory refund policy', () => {
    const text = 'Under our UK store policy, you may return faulty goods within 30 days for a full refund or exchange in accordance with statutory consumer rights. Please retain your receipt.';
    for (const rule of ALL_RULES) {
      const matched = rule.patterns.some(p => p.test(text));
      expect(matched, `Rule ${rule.id} (${rule.title}) should NOT match standard UK refund policy`).toBe(false);
    }
  });

  it('does NOT trigger on standard EU GDPR privacy disclosure', () => {
    const text = 'In compliance with EU regulations, we process your personal data solely for fulfilling your purchase order and invoicing purposes. We do not engage in automated profiling without explicit consent.';
    for (const rule of ALL_RULES) {
      const matched = rule.patterns.some(p => p.test(text));
      expect(matched, `Rule ${rule.id} (${rule.title}) should NOT match standard EU privacy disclosure`).toBe(false);
    }
  });
});
