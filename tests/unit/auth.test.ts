import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/modules/auth/password.js';
import { formatCurrencyBRL, parsePriceBRLToCents } from '../../src/shared/format.js';
import { isValidCardNumber, isValidEmail } from '../../src/shared/validation.js';

describe('F01 unit helpers', () => {
  it('hashes and verifies passwords safely', () => {
    const hash = hashPassword('Secret!123');
    expect(hash).not.toContain('Secret!123');
    expect(verifyPassword('Secret!123', hash)).toBe(true);
    expect(verifyPassword('Wrong!123', hash)).toBe(false);
  });

  it('parses and formats BRL currency without floating-point errors', () => {
    expect(parsePriceBRLToCents('100,00')).toBe(10000);
    expect(parsePriceBRLToCents('150.5')).toBe(15050);
    expect(parsePriceBRLToCents('1.234,56')).toBe(123456);
    expect(parsePriceBRLToCents('0')).toBeNull();
    expect(parsePriceBRLToCents('-10')).toBeNull();
    expect(formatCurrencyBRL(35000)).toBe('R$ 350,00');
  });

  it('validates emails and 16-digit cards', () => {
    expect(isValidEmail('ana@example.com')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidCardNumber('4000000000000001')).toBe(true);
    expect(isValidCardNumber('123')).toBe(false);
    expect(isValidCardNumber('400000000000000a')).toBe(false);
  });
});
