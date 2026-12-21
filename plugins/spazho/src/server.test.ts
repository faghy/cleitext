import type { PluginContext } from '@cleitext/plugin-sdk';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { freePacks } from './catalog.ts';
import { validateSpace } from './format/space.ts';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { pickEncoding, setupSpazho } from './server.tsx';
import {
  hotspotChoice,
  normalizeConfig,
  packFields,
  renderSection,
  resolveTargets,
  siteSpace,
  words,
} from './site.ts';

const PACKS = fileURLToPath(new URL('./public/packs/', import.meta.url));

type Answer = {
  status?: number;
  body?: unknown;
  contentType?: string;
  headers?: Record<string, string>;
  cacheTags?: string[];
  page?: { title: string; html: string; index?: boolean };
} | null;
type Handler = (request: Record<string, unknown>) => Promise<Answer> | Answer;

const ENTRIES: Record<
  string,
  {
    id: string;
    title: string;
    url: string;
    status: string;
    excerpt: string | null;
    featuredMediaId: string | null;
  }
> = {
  p1: {
    id: 'p1',
    title: 'Funzioni',
    url: '/funzioni',
    status: 'published',
    excerpt: '<p>Sfogli e modifichi i database.</p>',
    featuredMediaId: 'm1',
  },
  p2: {
    id: 'p2',
    title: 'Bozza',
    url: '/bozza',
    status: 'draft',
    excerpt: null,
    featuredMediaId: null,
  },
};

function setUp() {
  const storage = new Map<string, unknown>();
  const publicRoutes = new Map<string, Handler>();
  const apiRoutes = new Map<string, Handler>();
  const blocks: { load: (attrs: object, context: unknown) => Promise<unknown> }[] = [];
  const assets: string[] = [];
  const invalidated: string[][] = [];
  const filters = new Map<string, (value: unknown, context: unknown) => Promise<unknown>>();
  const ctx = {
    plugin: { slug: 'spazho', version: '0.1.2' },
    hooks: {
      filter: (name: string, fn: (value: unknown, context: unknown) => Promise<unknown>) =>
        void filters.set(name, fn),
    },
    log: {
      warn: () => undefined,
      info: () => undefined,
      error: () => undefined,
      debug: () => undefined,
    },
    storage: {
      get: async (_s: string, key: string) => structuredClone(storage.get(key) ?? null),
      set: async (_s: string, key: string, value: unknown) =>
        void storage.set(key, structuredClone(value)),
    },
    content: { get: async (_s: string, id: string) => ENTRIES[id] ?? null },
    media: {
      get: async (_s: string, id: string) =>
        id === 'm1' || id === 'm2' ? { id, url: `/media/${id}.webp`, mime: 'image/webp' } : null,
    },
    site: async () => ({ id: 's', name: 'Fondak', defaultLocale: 'it', locales: ['it'] }),
    routes: {
      public: (route: { method: string; path: string; handler: Handler }) =>
        publicRoutes.set(route.path, route.handler),
      api: (route: { method: string; path: string; handler: Handler }) =>
        apiRoutes.set(`${route.method} ${route.path}`, route.handler),
    },
    blocks: { register: (block: (typeof blocks)[number]) => void blocks.push(block) },
    assets: { enqueue: ({ file }: { file: string }) => void assets.push(file) },
    access: { defineCapability: () => undefined },
    cache: { invalidate: async (_s: string, tags: string[]) => void invalidated.push(tags) },
  };
  setupSpazho(ctx as unknown as PluginContext, PACKS);
  const request = (extra: Record<string, unknown>) => ({
    siteId: 's',
    locale: 'it',
    origin: 'https://fondak.example',
    params: {},
    query: {},
    headers: {},
    ...extra,
  });
  return { storage, publicRoutes, apiRoutes, blocks, assets, invalidated, request, filters };
}

const CHOICES = {
  h_funzioni_kind: 'entry',
  h_funzioni_entry: 'p1',
  h_estensioni_kind: 'entry',
  h_estensioni_entry: 'p2',
  h_estensioni_label: 'Estensione Plesk',
  h_download_kind: 'url',
  h_download_url: 'https://github.com/faghy/fondak',
  h_download_action: 'Vai su GitHub',
  s_schermo: 'm2',
};

describe('site config', () => {
  it('keeps only known keys and safe values', () => {
    const cfg = normalizeConfig({
      pack: 'datacenter',
      auto: false,
      title: '  Il data center  ',
      extra: 1,
      packs: {
        datacenter: { h_a_kind: 'url', evil: 'x', h_b_url: 3 },
        'Bad Id': { h_a_kind: 'url' },
      },
    });
    expect(cfg).toEqual({
      pack: 'datacenter',
      auto: false,
      title: 'Il data center',
      packs: { datacenter: { h_a_kind: 'url' } },
    });
    expect(normalizeConfig(null).pack).toBe('datacenter');
    expect(normalizeConfig({ pack: '../x' }).pack).toBe('datacenter');
  });

  it('reads what a point opens, refusing unsafe addresses', () => {
    expect(hotspotChoice(CHOICES, 'download')).toEqual({
      kind: 'url',
      href: 'https://github.com/faghy/fondak',
      label: undefined,
      action: 'Vai su GitHub',
    });
    expect(hotspotChoice({ h_x_kind: 'url', h_x_url: 'javascript:alert(1)' }, 'x')).toEqual({
      kind: 'off',
    });
    expect(hotspotChoice({ h_x_kind: 'entry' }, 'x')).toEqual({ kind: 'off' });
    expect(hotspotChoice({ h_a_b_kind: 'entry', h_a_b_entry: 'p1' }, 'a-b')).toEqual({
      kind: 'entry',
      id: 'p1',
      label: undefined,
    });
  });

  it('gives a form with every point and picture of the pack', () => {
    const [pack] = freePacks(PACKS);
    const names = packFields(pack!).map((f) => f.name);
    for (const h of pack!.space.hotspots ?? []) expect(names).toContain(`h_${h.id}_kind`);
    expect(names).toContain('s_schermo');
  });
});

describe('the site’s space', () => {
  const [pack] = freePacks(PACKS);
  const lookup = {
    entry: async (id: string) => (ENTRIES[id]?.status === 'published' ? ENTRIES[id]! : null),
    media: async (id: string) => `/media/${id}.webp`,
  };

  it('hides points without a target and keeps the format valid', () => {
    const space = siteSpace(pack!, CHOICES, 'it', { schermo: '/media/m2.webp' });
    expect(validateSpace(space)).toEqual([]);
    const byId = Object.fromEntries((space.hotspots ?? []).map((h) => [h.id, h]));
    expect(byId.funzioni?.target).toEqual({ kind: 'entry', id: 'p1' });
    expect(byId.estensioni?.label.it).toBe('Estensione Plesk');
    expect(byId.documentazione?.hidden).toBe(true);
    expect(space.slots?.[0]?.value).toBe('/media/m2.webp');
  });

  it('resolves entries and addresses, leaving out drafts', async () => {
    const { resolved, entries } = await resolveTargets(
      pack!,
      CHOICES,
      lookup,
      'https://fondak.example',
      'it',
    );
    expect(entries).toEqual(['p1', 'p2']);
    expect(resolved.funzioni).toEqual({
      title: 'Funzioni',
      url: '/funzioni',
      excerpt: 'Sfogli e modifichi i database.',
      image: '/media/m1.webp',
    });
    expect(resolved.estensioni).toBeUndefined();
    expect(resolved.download).toEqual({
      title: 'Download',
      url: 'https://github.com/faghy/fondak',
      action: 'Vai su GitHub',
      external: true,
    });
  });

  it('writes the same places and links as HTML, with the data escaped', async () => {
    const { resolved } = await resolveTargets(
      pack!,
      CHOICES,
      lookup,
      'https://fondak.example',
      'it',
    );
    const space = siteSpace(pack!, CHOICES, 'it', {});
    const html = renderSection({
      pack: pack!,
      space,
      resolved,
      locale: 'it',
      site: { name: 'Fondak </script><b>' },
      title: 'Il data center',
      base: '/3d',
      baseUrl: '/spazho/packs/datacenter/1.0.0/',
      auto: true,
      heading: 'page',
      ownAddress: true,
    });
    expect(html).toContain(
      '<li id="funzioni"><a href="/funzioni">Funzioni</a>: Sfogli e modifichi i database.</li>',
    );
    expect(html).toContain('<a href="https://github.com/faghy/fondak" rel="noopener">Download</a>');
    expect(html).not.toContain('Estensione Plesk</a>');
    expect(html).toContain('<a href="/3d/corridoio">Corridoio</a>');
    expect(html).toContain('data-viewpoint="ingresso"');
    expect(html).not.toContain('</script><b>');
    const json = html.match(/<script type="application\/json">(.*)<\/script>/)![1]!;
    const data = JSON.parse(json);
    expect(data.addressBase).toBe('/3d');
    expect(data.site.name).toBe('Fondak </script><b>');
  });

  it('speaks Italian or English', () => {
    expect(words('it-IT').enter).toBe('Esplora in 3D');
    expect(words('de').viewer.classic).toBe('Classic site');
  });
});

describe('server', () => {
  it('serves the space at /3d and its places, with the cache tags of what it shows', async () => {
    const t = setUp();
    t.storage.set('config', {
      pack: 'datacenter',
      auto: true,
      title: '',
      packs: { datacenter: CHOICES },
    });
    const answer = await t.publicRoutes.get('/3d')!(t.request({ path: '/3d' }));
    expect(answer?.page?.title).toBe('Data center');
    expect(answer?.page?.index).toBe(true);
    expect(answer?.cacheTags).toEqual(['spazho', 'entry:p1', 'entry:p2']);
    const place = await t.publicRoutes.get('/3d/:viewpoint')!(
      t.request({ path: '/en/3d/corridoio', params: { viewpoint: 'corridoio' } }),
    );
    expect(place?.page?.html).toContain('data-viewpoint="corridoio"');
    expect(place?.page?.html).toContain('"addressBase":"/en/3d"');
    expect(
      await t.publicRoutes.get('/3d/:viewpoint')!(
        t.request({ path: '/3d/nowhere', params: { viewpoint: 'nowhere' } }),
      ),
    ).toBeNull();
    expect(t.assets).toEqual(['spazho.css', 'enter.mjs']);
  });

  it('serves only the pack’s own model', async () => {
    const t = setUp();
    const glb = t.publicRoutes.get('/spazho/packs/:pack/:version/:file.glb')!;
    const ok = await glb(
      t.request({ params: { pack: 'datacenter', version: '1.0.0', file: 'scene' } }),
    );
    expect(ok?.contentType).toBe('model/gltf-binary');
    expect((ok?.body as Buffer).subarray(0, 4).toString()).toBe('glTF');
    expect(
      await glb(t.request({ params: { pack: 'datacenter', version: '0.9.0', file: 'scene' } })),
    ).toBeNull();
    expect(
      await glb(
        t.request({ params: { pack: 'datacenter', version: '1.0.0', file: '../../server' } }),
      ),
    ).toBeNull();
    expect(
      await glb(t.request({ params: { pack: 'nope', version: '1.0.0', file: 'scene' } })),
    ).toBeNull();
  });

  // Brotli at quality 11 takes seconds on a slow CI runner.
  it(
    'compresses the model with brotli or gzip, as the browser accepts',
    { timeout: 30_000 },
    async () => {
      expect(pickEncoding('gzip, deflate, br, zstd')).toBe('br');
      expect(pickEncoding('gzip;q=1.0, br;q=0')).toBe('gzip');
      expect(pickEncoding('identity')).toBeNull();
      expect(pickEncoding(undefined)).toBeNull();
      expect(pickEncoding('xbr, gzipped')).toBeNull();
      const t = setUp();
      const glb = t.publicRoutes.get('/spazho/packs/:pack/:version/:file.glb')!;
      const params = { pack: 'datacenter', version: '1.0.0', file: 'scene' };
      const raw = (await glb(t.request({ params })))!.body as Buffer;
      const br = await glb(t.request({ params, headers: { 'accept-encoding': 'gzip, br' } }));
      expect(br?.headers?.['content-encoding']).toBe('br');
      expect(br?.headers?.vary).toBe('accept-encoding');
      expect((br?.body as Buffer).length).toBeLessThan(raw.length / 3);
      expect(brotliDecompressSync(br?.body as Buffer).equals(raw)).toBe(true);
      const gz = await glb(t.request({ params, headers: { 'accept-encoding': 'gzip' } }));
      expect(gz?.headers?.['content-encoding']).toBe('gzip');
      expect(gunzipSync(gz?.body as Buffer).equals(raw)).toBe(true);
    },
  );

  it('saves the admin’s choices, refusing unknown environments', async () => {
    const t = setUp();
    const get = await t.apiRoutes.get('GET /config')!(t.request({}));
    const overview = get?.body as {
      packs: { id: string; tier: string }[];
      config: { pack: string };
    };
    expect(overview.packs.map((p) => p.id)).toEqual(['datacenter']);
    expect(overview.config.pack).toBe('datacenter');
    const put = t.apiRoutes.get('PUT /config')!;
    expect((await put(t.request({ body: { pack: 'castle' } })))?.status).toBe(400);
    await put(
      t.request({
        body: { pack: 'datacenter', auto: false, title: 'X', packs: { datacenter: CHOICES } },
      }),
    );
    expect((t.storage.get('config') as { auto: boolean }).auto).toBe(false);
    expect(t.invalidated).toEqual([['spazho']]);
  });

  it('moves its settings with the site, pages and pictures as references', async () => {
    const t = setUp();
    t.storage.set('config', {
      pack: 'datacenter',
      auto: false,
      title: 'DC',
      packs: { datacenter: CHOICES },
    });
    const out = (await t.filters.get('export.pluginData')!(
      { other: 1 },
      { siteId: 's' },
    )) as Record<string, unknown>;
    expect(out.other).toBe(1);
    const values = (out.spazho as { config: { packs: { datacenter: Record<string, unknown> } } })
      .config.packs.datacenter;
    expect(values.h_funzioni_entry).toEqual({ $entry: 'p1', prefix: '' });
    expect(values.s_schermo).toEqual({ id: 'm2', url: '/media/m2.webp' });
    expect(values.h_download_url).toBe('https://github.com/faghy/fondak');
    // What the import gives back, remapped to the new site's ids.
    const remapped = structuredClone(out.spazho) as {
      config: { packs: { datacenter: Record<string, unknown> } };
    };
    remapped.config.packs.datacenter.h_funzioni_entry = 'new-p1';
    remapped.config.packs.datacenter.s_schermo = { id: 'new-m2', url: '/media/x.webp' };
    const fresh = setUp();
    expect(
      await fresh.filters.get('import.pluginData')!(null, {
        siteId: 's',
        slug: 'other',
        data: remapped,
      }),
    ).toBeNull();
    const result = (await fresh.filters.get('import.pluginData')!(null, {
      siteId: 's',
      slug: 'spazho',
      data: remapped,
    })) as { warnings: string[] };
    expect(result.warnings).toEqual(['Spazho: settings imported.']);
    const saved = fresh.storage.get('config') as {
      auto: boolean;
      title: string;
      packs: { datacenter: Record<string, unknown> };
    };
    expect(saved.auto).toBe(false);
    expect(saved.title).toBe('DC');
    expect(saved.packs.datacenter.h_funzioni_entry).toBe('new-p1');
    expect(saved.packs.datacenter.s_schermo).toBe('new-m2');
    expect(fresh.invalidated).toEqual([['spazho']]);
  });

  it('puts the space in a block, as a section for any page', async () => {
    const t = setUp();
    const tags: string[] = [];
    const data = (await t.blocks[0]!.load(
      {},
      {
        siteId: 's',
        locale: 'it',
        page: {
          site: {
            title: 'Fondak',
            tagline: '',
            home: 'https://fondak.example/',
            origin: 'https://fondak.example',
          },
        },
        tag: (tag: string) => void tags.push(tag),
      },
    )) as { html: string };
    expect(data.html).toContain('<h2 id="spazho-title">');
    expect(data.html).not.toContain('addressBase');
    expect(data.html).toContain('href="/3d/corridoio"');
    expect(tags).toContain('spazho');
  });
});
