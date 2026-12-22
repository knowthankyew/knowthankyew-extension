import { describe, it, expect, beforeEach, vi } from 'vitest';
import { telemetry, recordScanMetrics, hardBurnAllData } from '../src/telemetry/client';

describe('Pillar 5: Amnesiac Hard Burn Invariant (burn.test.ts)', () => {
  let mockStorage: Record<string, any>;
  let badgeText: string;
  let tabMessages: Array<{ tabId: number; message: any }>;

  beforeEach(() => {
    mockStorage = {
      'kty_findings_cache': { sample: 'data' },
      'kty_user_settings': { autoScan: true }
    };
    badgeText = '3';
    tabMessages = [];

    // Reset telemetry instance
    telemetry.reset();

    // Mock Chrome WebExtensions API environment
    (globalThis as any).chrome = {
      storage: {
        local: {
          get: vi.fn(async () => mockStorage),
          set: vi.fn(async (items) => Object.assign(mockStorage, items)),
          clear: vi.fn(async () => {
            mockStorage = {};
          }),
        },
      },
      action: {
        setBadgeText: vi.fn(async ({ text }) => {
          badgeText = text;
        }),
      },
      tabs: {
        query: vi.fn(async () => [{ id: 101, active: true }]),
        sendMessage: vi.fn(async (id, msg) => {
          tabMessages.push({ tabId: id, message: msg });
        }),
      },
    };
  });

  it('populates telemetry, storage, and badge prior to burn', () => {
    recordScanMetrics({ critical: 2, warning: 1, info: 0 }, 88);
    expect(telemetry.getBufferedSpans().length).toBe(1);
    expect(telemetry.getAuditLog().length).toBe(1);
    expect(Object.keys(mockStorage).length).toBe(2);
    expect(badgeText).toBe('3');
  });

  it('hard burn atomically purges in-memory spans, clears audit logs, wipes chrome.storage, and resets badges', async () => {
    recordScanMetrics({ critical: 2, warning: 1, info: 0 }, 88);
    expect(telemetry.getBufferedSpans().length).toBeGreaterThan(0);
    expect(telemetry.getAuditLog().length).toBeGreaterThan(0);
    expect(Object.keys(mockStorage).length).toBe(2);
    expect(badgeText).toBe('3');

    await hardBurnAllData();

    // 1. In-memory spans and audit logs purged
    expect(telemetry.getBufferedSpans().length).toBe(0);
    expect(telemetry.getAuditLog().length).toBe(0);

    const report = telemetry.getPrivacyAuditReport();
    expect(report.activeSpanCount).toBe(0);
    expect(report.sessionAuditCount).toBe(0);

    // 2. Storage flushed
    expect(chrome.storage.local.clear).toHaveBeenCalled();
    expect(Object.keys(mockStorage).length).toBe(0);

    // 3. Action badge cleared
    expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '' });
    expect(badgeText).toBe('');

    // 4. Content script notified to tear down DOM overlays
    expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(101, { type: 'KTY_HARD_BURN_DOM' });
    expect(tabMessages.length).toBe(1);
  });

  it('tombstones telemetry instance after hard burn, dropping all subsequent data recording attempts', async () => {
    await hardBurnAllData();

    // Any subsequent recording fails closed into noop
    const span = telemetry.startSpan('extension.forbidden_scan', { 'extension.action': 'scan_completed' });
    expect(span.spanId).toBe('noop');
    span.end('OK');

    telemetry.recordAuditEvent('audit_performed', 'Illegal post-burn audit');

    // Verification that zero data was retained
    expect(telemetry.getBufferedSpans().length).toBe(0);
    expect(telemetry.getAuditLog().length).toBe(0);
  });

  it('broadcasts KTY_HARD_BURN_DOM to all open tabs and tolerates non-fatal tab rejections', async () => {
    (globalThis as any).chrome.tabs.query = vi.fn(async () => [
      { id: 101 },
      { id: 102 },
      { id: undefined },
      { id: 103 },
    ]);
    (globalThis as any).chrome.tabs.sendMessage = vi.fn(async (id: number) => {
      if (id === 102) {
        throw new Error('No receiver in tab 102');
      }
      tabMessages.push({ tabId: id, message: { type: 'KTY_HARD_BURN_DOM' } });
    });

    expect(Object.keys(mockStorage).length).toBe(2);
    expect(badgeText).toBe('3');

    await hardBurnAllData();

    expect(telemetry.getBufferedSpans().length).toBe(0);
    expect(telemetry.getAuditLog().length).toBe(0);
    expect(chrome.storage.local.clear).toHaveBeenCalledTimes(1);
    expect(Object.keys(mockStorage).length).toBe(0);
    expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '' });
    expect(badgeText).toBe('');
    expect((globalThis as any).chrome.tabs.sendMessage).toHaveBeenCalledWith(101, { type: 'KTY_HARD_BURN_DOM' });
    expect((globalThis as any).chrome.tabs.sendMessage).toHaveBeenCalledWith(102, { type: 'KTY_HARD_BURN_DOM' });
    expect((globalThis as any).chrome.tabs.sendMessage).toHaveBeenCalledWith(103, { type: 'KTY_HARD_BURN_DOM' });
    expect(tabMessages.map(t => t.tabId)).toEqual([101, 103]);
  });

  it('handles gracefully when chrome API or tabs are missing/disconnected during burn', async () => {
    (globalThis as any).chrome = {
      storage: {
        local: {
          clear: vi.fn(async () => {
            mockStorage = {};
          }),
        },
      },
      action: {
        setBadgeText: vi.fn(async ({ text }) => {
          badgeText = text;
        }),
      },
      tabs: {
        query: vi.fn(async () => {
          throw new Error('Tab connection failed');
        }),
      },
    };

    expect(Object.keys(mockStorage).length).toBe(2);
    expect(badgeText).toBe('3');

    await hardBurnAllData();

    expect(telemetry.getBufferedSpans().length).toBe(0);
    expect(telemetry.getAuditLog().length).toBe(0);
    expect(chrome.storage.local.clear).toHaveBeenCalledTimes(1);
    expect(Object.keys(mockStorage).length).toBe(0);
    expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '' });
    expect(badgeText).toBe('');
    expect(chrome.tabs.query).toHaveBeenCalledWith({});
  });

  it('coordinates cross-context amnesia via BroadcastChannel("kty_hard_burn")', async () => {
    const postMessageSpy = vi.fn();
    const closeSpy = vi.fn();
    let channelName = '';

    class MockBroadcastChannel {
      constructor(name: string) {
        channelName = name;
      }
      postMessage(msg: any) {
        postMessageSpy(msg);
      }
      close() {
        closeSpy();
      }
    }

    const originalBroadcastChannel = (globalThis as any).BroadcastChannel;
    (globalThis as any).BroadcastChannel = MockBroadcastChannel;

    try {
      expect(Object.keys(mockStorage).length).toBe(2);
      expect(badgeText).toBe('3');

      await hardBurnAllData();

      expect(channelName).toBe('kty_hard_burn');
      expect(postMessageSpy).toHaveBeenCalledWith({ type: 'KTY_HARD_BURN_DOM' });
      expect(closeSpy).toHaveBeenCalled();
      expect(telemetry.getBufferedSpans().length).toBe(0);
      expect(telemetry.getAuditLog().length).toBe(0);
      expect(Object.keys(mockStorage).length).toBe(0);
      expect(badgeText).toBe('');
    } finally {
      (globalThis as any).BroadcastChannel = originalBroadcastChannel;
    }
  });

  it('resiliently completes hard burn even if BroadcastChannel throws an exception', async () => {
    class FailingBroadcastChannel {
      constructor() {
        throw new Error('BroadcastChannel restricted by sandbox');
      }
    }

    const originalBroadcastChannel = (globalThis as any).BroadcastChannel;
    (globalThis as any).BroadcastChannel = FailingBroadcastChannel;

    try {
      expect(Object.keys(mockStorage).length).toBe(2);
      expect(badgeText).toBe('3');

      await hardBurnAllData();

      expect(telemetry.getBufferedSpans().length).toBe(0);
      expect(telemetry.getAuditLog().length).toBe(0);
      expect(chrome.storage.local.clear).toHaveBeenCalledTimes(1);
      expect(Object.keys(mockStorage).length).toBe(0);
      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '' });
      expect(badgeText).toBe('');
      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(101, { type: 'KTY_HARD_BURN_DOM' });
      expect(tabMessages).toEqual([{ tabId: 101, message: { type: 'KTY_HARD_BURN_DOM' } }]);
    } finally {
      (globalThis as any).BroadcastChannel = originalBroadcastChannel;
    }
  });

  it('scanner handleHardBurnDOM is strictly idempotent when receiving dual-broadcast messages', async () => {
    const {
      executeScan,
      handleHardBurnDOM,
      getCachedScanResult,
      resetHardBurnForTesting,
    } = await import('../src/content/scanner');

    resetHardBurnForTesting();
    try {
      const scanResult = executeScan();
      expect(scanResult.urlDomain).toBe('current-page');
      expect(getCachedScanResult()).not.toBeNull();
      expect(getCachedScanResult()).toEqual(scanResult);

      // Simulate receiving KTY_HARD_BURN_DOM over BroadcastChannel
      handleHardBurnDOM();
      expect(getCachedScanResult()).toBeNull();

      // Simulate receiving redundant KTY_HARD_BURN_DOM over chrome.tabs.sendMessage milliseconds later
      handleHardBurnDOM();
      expect(getCachedScanResult()).toBeNull();
    } finally {
      resetHardBurnForTesting();
    }
  });
});
