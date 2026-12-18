import { describe, expect, it } from 'vitest';
import { resolveGatewayDecision } from '../../src/modules/ticketing/gateway.js';
import { generateTicketCode } from '../../src/shared/ids.js';

describe('F03 gateway defaults & ticket code unit tests', () => {
  const defaultGatewayConfig = {
    mode: 'simulated',
    fastMinMs: 2000,
    fastMaxMs: 5000,
    slowMinMs: 30000,
    slowMaxMs: 40000,
    workerPollMs: 250
  };

  it('C-F03-11: respects exact default gateway rules for card endings', () => {
    for (let i = 0; i < 20; i++) {
      const d1 = resolveGatewayDecision('4000000000000001', defaultGatewayConfig);
      expect(d1.outcome).toBe('confirmed');
      expect(d1.delayMs).toBeGreaterThanOrEqual(2000);
      expect(d1.delayMs).toBeLessThanOrEqual(5000);

      const d2 = resolveGatewayDecision('4000000000000002', defaultGatewayConfig);
      expect(d2.outcome).toBe('declined');
      expect(d2.delayMs).toBeGreaterThanOrEqual(2000);
      expect(d2.delayMs).toBeLessThanOrEqual(5000);

      const d3 = resolveGatewayDecision('4000000000000003', defaultGatewayConfig);
      expect(d3.outcome).toBe('confirmed');
      expect(d3.delayMs).toBeGreaterThanOrEqual(30000);
      expect(d3.delayMs).toBeLessThanOrEqual(40000);

      const d4 = resolveGatewayDecision('4000000000000004', defaultGatewayConfig);
      expect(d4.outcome).toBe('declined');
      expect(d4.delayMs).toBeGreaterThanOrEqual(30000);
      expect(d4.delayMs).toBeLessThanOrEqual(40000);

      const dOther = resolveGatewayDecision('4000000000009999', defaultGatewayConfig);
      expect(dOther.outcome).toBe('declined');
      expect(dOther.delayMs).toBeGreaterThanOrEqual(2000);
      expect(dOther.delayMs).toBeLessThanOrEqual(5000);
    }
  });

  it('generates 8-char alphanumeric codes', () => {
    const set = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const code = generateTicketCode(8);
      expect(code).toMatch(/^[A-Z2-9]{8}$/);
      set.add(code);
    }
    expect(set.size).toBe(200);
  });
});
