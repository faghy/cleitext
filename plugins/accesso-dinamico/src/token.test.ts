import { describe, expect, it } from 'vitest';
import { checkPass, makePass, normalizeHours, normalizeWord } from './token';

const KEY = 'k'.repeat(43);

describe('Accesso dinamico passes', () => {
  it('opens the sign-in until they expire', () => {
    const now = Date.UTC(2026, 11, 1);
    const pass = makePass(KEY, 'porta-7k2q9', 24, now);
    expect(checkPass(KEY, 'porta-7k2q9', pass, now)).toBe(true);
    expect(checkPass(KEY, 'porta-7k2q9', pass, now + 23 * 3600_000)).toBe(true);
    expect(checkPass(KEY, 'porta-7k2q9', pass, now + 24 * 3600_000)).toBe(false);
  });

  it('are refused when forged, from another key or after the word changed', () => {
    const pass = makePass(KEY, 'porta-7k2q9', 24);
    const [expiry, signature] = pass.split('.');
    expect(checkPass(KEY, 'altra-parola', pass)).toBe(false);
    expect(checkPass('x'.repeat(43), 'porta-7k2q9', pass)).toBe(false);
    expect(checkPass(KEY, 'porta-7k2q9', `${Number(expiry) + 3600}.${signature}`)).toBe(false);
    expect(checkPass(KEY, 'porta-7k2q9', '')).toBe(false);
    expect(checkPass(KEY, 'porta-7k2q9', undefined)).toBe(false);
  });

  it('take only secret words good enough', () => {
    expect(normalizeWord(' /Porta-7K2q9/ ')).toBe('porta-7k2q9');
    expect(normalizeWord('corta')).toBeNull();
    expect(normalizeWord('con spazi dentro')).toBeNull();
    expect(normalizeWord('-iniziacontrattino')).toBeNull();
    expect(normalizeWord(null)).toBeNull();
    expect(normalizeWord('cl-admin')).toBeNull();
  });

  it('last between 1 hour and 30 days', () => {
    expect(normalizeHours(undefined)).toBe(24);
    expect(normalizeHours(0)).toBe(1);
    expect(normalizeHours(10_000)).toBe(720);
    expect(normalizeHours('48')).toBe(48);
  });
});
