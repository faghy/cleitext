import { describe, expect, it } from 'vitest';
import { serverOf, sitesFor, usageOf, type InstallRow } from './installations-page';

const row = (origin: string, extra: Partial<InstallRow> = {}): InstallRow => ({
  origin,
  installId: 'i',
  coreVersion: '0.135.3',
  themeSlug: 'canvas',
  themeVersion: '1.0.0',
  plugins: [],
  themes: [{ slug: 'canvas', version: '1.0.0' }],
  firstSeenAt: '2026-12-01T00:00:00Z',
  lastSeenAt: '2026-12-12T00:00:00Z',
  ...extra,
});

describe('the lists behind the summary (1.8)', () => {
  const rows = [
    row('https://a.it', { internal: true, serverHost: 'server1.2clic.it' }),
    row('https://b.it', {
      internal: false,
      serverIp: '192.0.2.1',
      plugins: [{ slug: 'setax', version: '2.4.0', active: true }],
    }),
    row('https://c.it', {
      internal: false,
      unknown: true,
      plugins: [{ slug: 'setax', version: '2.3.0', active: false }],
      themeSlug: 'varko',
      themes: [
        { slug: 'canvas', version: '1.0.0' },
        { slug: 'varko', version: '1.1.0' },
      ],
    }),
  ];

  it('picks the sites of each number', () => {
    const origins = (list: InstallRow[]) => list.map((r) => r.origin);
    expect(origins(sitesFor(rows, { kind: 'internal' }))).toEqual(['https://a.it']);
    expect(origins(sitesFor(rows, { kind: 'external' }))).toEqual(['https://b.it']);
    expect(origins(sitesFor(rows, { kind: 'unknown' }))).toEqual(['https://c.it']);
    expect(
      origins(sitesFor(rows, { kind: 'item', item: 'plugin', slug: 'setax', active: false })),
    ).toEqual(['https://c.it']);
    expect(origins(sitesFor(rows, { kind: 'item', item: 'theme', slug: 'canvas' }))).toHaveLength(
      3,
    );
    expect(
      origins(sitesFor(rows, { kind: 'item', item: 'theme', slug: 'canvas', active: true })),
    ).toEqual(['https://a.it', 'https://b.it']);
    expect(rows.map(serverOf)).toEqual(['server1.2clic.it', '192.0.2.1', null]);
  });

  it('counts each theme and plugin in use and installed only', () => {
    const setax = usageOf(rows).find((u) => u.slug === 'setax')!;
    expect([setax.active.size, setax.inactive.size]).toEqual([1, 1]);
    const canvas = usageOf(rows).find((u) => u.slug === 'canvas')!;
    expect([canvas.active.size, canvas.inactive.size]).toEqual([2, 1]);
    expect(usageOf(rows)[0]!.kind).toBe('theme');
  });
});
