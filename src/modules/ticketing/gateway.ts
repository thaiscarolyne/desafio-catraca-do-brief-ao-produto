import crypto from 'node:crypto';
import type { AppConfig } from '../../config.js';

export type GatewayOutcome = 'confirmed' | 'declined';

export interface GatewayDecision {
  outcome: GatewayOutcome;
  delayMs: number;
  last4: string;
}

function randomBetween(min: number, max: number): number {
  if (max <= min) return min;
  return min + crypto.randomInt(0, max - min + 1);
}

export function resolveGatewayDecision(
  cardNumber: string,
  gatewayConfig: AppConfig['gateway']
): GatewayDecision {
  const last4 = cardNumber.slice(-4);
  const { fastMinMs, fastMaxMs, slowMinMs, slowMaxMs } = gatewayConfig;

  switch (last4) {
    case '0001':
      return {
        outcome: 'confirmed',
        delayMs: randomBetween(fastMinMs, fastMaxMs),
        last4
      };
    case '0002':
      return {
        outcome: 'declined',
        delayMs: randomBetween(fastMinMs, fastMaxMs),
        last4
      };
    case '0003':
      return {
        outcome: 'confirmed',
        delayMs: randomBetween(slowMinMs, slowMaxMs),
        last4
      };
    case '0004':
      return {
        outcome: 'declined',
        delayMs: randomBetween(slowMinMs, slowMaxMs),
        last4
      };
    default:
      return {
        outcome: 'declined',
        delayMs: randomBetween(fastMinMs, fastMaxMs),
        last4
      };
  }
}
