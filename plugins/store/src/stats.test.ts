import { describe, expect, it } from 'vitest';
import { countInstalls, isProductionOrigin } from './stats';

describe('countInstalls', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  it('counts external sites seen in the last day and month, and nothing else', () => {
    const rows = [
      { origin: 'https://a.example', lastSeenAt: ago(0.5) },
      { origin: 'https://b.example', lastSeenAt: ago(3) },
      { origin: 'https://c.example', lastSeenAt: ago(40) },
      { origin: 'https://ours.example', lastSeenAt: ago(0.1) },
    ];
    const stats = countInstalls(rows, (origin) => origin !== 'https://ours.example', now);
    expect(stats).toEqual({ day: 1, month: 2, sites: 2, updatedAt: now.toISOString() });
    expect(JSON.stringify(stats)).not.toContain('example');
  });

  it('counts the sites in production, ours included, without copies for tests and demos', () => {
    const rows = [
      { origin: 'https://example.it', lastSeenAt: ago(1) },
      { origin: 'https://www.example.it', lastSeenAt: ago(2) },
      { origin: 'https://nuovo.example.it', lastSeenAt: ago(1) },
      { origin: 'https://ours.example', lastSeenAt: ago(1) },
      { origin: 'https://stale.example', lastSeenAt: ago(31) },
      { origin: 'https://unknown.example', lastSeenAt: ago(1) },
    ];
    const stats = countInstalls(
      rows,
      () => false,
      now,
      (origin) => origin !== 'https://unknown.example',
    );
    expect(stats).toMatchObject({ day: 0, month: 0, sites: 2 });
  });
});

describe('isProductionOrigin', () => {
  it('leaves out copies for tests, staging and demos', () => {
    for (const origin of [
      'https://nuovo.geekpress.it',
      'https://new.meta-morfosi.it',
      'https://nuovovillage.pratonevoso.com',
      'https://staging.cimoneoutdoor.com',
      'https://demo.cleitext.com',
      'https://tema.abatonbros.us',
      'https://cleitext-test.2clic.it',
      'not an address',
    ]) {
      expect(isProductionOrigin(origin), origin).toBe(false);
    }
    for (const origin of [
      'https://geekpress.it',
      'https://www.dueclic.com',
      'https://insisto.it',
    ]) {
      expect(isProductionOrigin(origin), origin).toBe(true);
    }
  });
});
