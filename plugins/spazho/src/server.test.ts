import type { PluginContext } from '@cleitext/plugin-sdk';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { freePacks, type SpazhoServerApi } from './catalog.ts';
import { parseSpace, validateSpace } from './format/space.ts';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { pickEncoding, setupSpazho } from './server.tsx';
import {
  hotspotChoice,
  normalizeConfig,
  pageBody,
  packFields,
  renderSection,
  resolveTargets,
  siteSpace,
  videoText,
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

function setUp(pro: unknown = null) {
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
    content: {
      get: async (_s: string, id: string) => ENTRIES[id] ?? null,
      find: async (_s: string, q: { ids?: string[] }) =>
        (q.ids ?? []).flatMap((id) => (ENTRIES[id]?.status === 'published' ? [ENTRIES[id]] : [])),
    },
    media: {
      get: async (_s: string, id: string) =>
        id === 'm1' || id === 'm2'
          ? { id, url: `/media/${id}.webp`, mime: 'image/webp' }
          : id === 'v1'
            ? { id, url: '/media/demo.mp4', mime: 'video/mp4' }
            : null,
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
    services: {
      use: async (_s: string, name: string) => (name === 'spazho.pro' ? pro : null),
    },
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
      intro: '  Uno strumento per i database.  ',
      extra: 1,
      packs: {
        datacenter: { h_a_kind: 'url', evil: 'x', h_b_url: 3, t_video: 'WEBVTT' },
        'Bad Id': { h_a_kind: 'url' },
      },
    });
    expect(cfg).toEqual({
      pack: 'datacenter',
      auto: false,
      title: 'Il data center',
      intro: 'Uno strumento per i database.',
      packs: { datacenter: { h_a_kind: 'url', t_video: 'WEBVTT' } },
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
    for (const h of pack!.space.hotspots ?? [])
      if (!h.target) expect(names).toContain(`h_${h.id}_kind`);
    // The remote is the pack's: nothing to choose, only the video and its text.
    expect(names).not.toContain('h_telecomando_kind');
    expect(names).toEqual(expect.arrayContaining(['s_schermo', 's_video', 't_video']));
    expect(packFields(pack!).find((f) => f.name === 's_video')).toMatchObject({
      type: 'file',
      accept: ['video/mp4'],
    });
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
      baseUrl: '/spazho/packs/datacenter/1.2.0/',
      auto: true,
      heading: 'page',
      ownAddress: true,
    });
    expect(html).toContain(
      '<li id="funzioni"><a class="spazho-card" href="/funzioni"><span class="spazho-card-title">Funzioni</span><span class="spazho-card-text">Sfogli e modifichi i database.</span></a></li>',
    );
    expect(html).toContain(
      '<a class="spazho-card" href="https://github.com/faghy/fondak" rel="noopener"><span class="spazho-card-title">Download</span>',
    );
    expect(html).not.toContain('Estensione Plesk</span>');
    expect(html).toContain('<a href="/3d/corridoio">Corridoio</a>');
    expect(html).toContain(
      'style="--spazho-bg:#0f1312;--spazho-accent:#4cbcae;--spazho-warm:#c25a2c"',
    );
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
      t.request({ params: { pack: 'datacenter', version: '1.2.0', file: 'scene' } }),
    );
    expect(ok?.contentType).toBe('model/gltf-binary');
    expect((ok?.body as Buffer).subarray(0, 4).toString()).toBe('glTF');
    expect(
      await glb(t.request({ params: { pack: 'datacenter', version: '0.9.0', file: 'scene' } })),
    ).toBeNull();
    expect(
      await glb(
        t.request({ params: { pack: 'datacenter', version: '1.2.0', file: '../../server' } }),
      ),
    ).toBeNull();
    expect(
      await glb(t.request({ params: { pack: 'nope', version: '1.2.0', file: 'scene' } })),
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
      const params = { pack: 'datacenter', version: '1.2.0', file: 'scene' };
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
    expect(overview.packs.map((p) => p.id)).toEqual(['datacenter', 'office']);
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

const VTT = `WEBVTT

1
00:00:00.000 --> 00:00:02.500
Fondak – <b>Gestione</b> dei database

2
00:00:02.500 --> 00:00:05.000
Accedi con un utente del database`;

describe('the screen’s video and the remote (0.2.0)', () => {
  const [pack] = freePacks(PACKS);

  it('shows the remote only when the screen has a video', () => {
    const without = siteSpace(pack!, CHOICES, 'it', {});
    expect(without.hotspots!.find((h) => h.id === 'telecomando')).toMatchObject({ hidden: true });
    const withVideo = siteSpace(pack!, CHOICES, 'it', { video: '/media/demo.mp4' });
    expect(validateSpace(withVideo)).toEqual([]);
    const remote = withVideo.hotspots!.find((h) => h.id === 'telecomando')!;
    expect(remote.hidden).toBeUndefined();
    expect(remote.target).toEqual({ kind: 'play', slot: 'video' });
    expect(withVideo.slots!.find((s) => s.id === 'video')!.value).toEqual({
      src: '/media/demo.mp4',
    });
  });

  it('reads the video’s text as captions when it is WebVTT, else as a description', () => {
    expect(videoText(pack!, { t_video: VTT })).toEqual({
      slot: 'video',
      description: '',
      cues: [
        { start: 0, end: 2.5, text: 'Fondak – Gestione dei database' },
        { start: 2.5, end: 5, text: 'Accedi con un utente del database' },
      ],
    });
    expect(videoText(pack!, { t_video: 'Una visita di Fondak.' })).toEqual({
      slot: 'video',
      cues: [],
      description: 'Una visita di Fondak.',
    });
  });

  it('puts the intro, the still, the video and its text on the page', () => {
    const space = siteSpace(pack!, CHOICES, 'it', { video: '/media/demo.mp4' });
    const html = renderSection({
      pack: pack!,
      space,
      resolved: {},
      locale: 'it',
      site: { name: 'Fondak' },
      title: 'Il data center',
      intro: 'Uno strumento <web> per i database.',
      base: '/3d',
      baseUrl: '/spazho/packs/datacenter/1.2.0/',
      preview: '/spazho/packs/datacenter/1.2.0/preview.webp',
      video: { ...videoText(pack!, { t_video: VTT })!, src: '/media/demo.mp4' },
      auto: true,
      heading: 'h2',
      ownAddress: false,
    });
    expect(html).toContain('<p class="spazho-intro">Uno strumento &lt;web&gt; per i database.</p>');
    expect(html).toContain('<img src="/spazho/packs/datacenter/1.2.0/preview.webp" alt=""');
    expect(html).toContain(
      '<video src="/media/demo.mp4" controls muted playsinline preload="metadata"',
    );
    expect(html).toContain('<li><span>0:02</span> Accedi con un utente del database</li>');
    const data = JSON.parse(html.match(/<script type="application\/json">(.*)<\/script>/)![1]!);
    expect(data.intro).toBe('Uno strumento <web> per i database.');
    expect(data.video.slot).toBe('video');
    expect(data.video.cues).toHaveLength(2);
  });

  it('serves the page with the video, and the pack’s still', async () => {
    const t = setUp();
    t.storage.set('config', {
      pack: 'datacenter',
      auto: true,
      title: '',
      intro: 'Uno strumento per i database.',
      packs: { datacenter: { ...CHOICES, s_video: 'v1', t_video: VTT } },
    });
    const page = await t.publicRoutes.get('/3d')!(t.request({ path: '/3d' }));
    expect(page?.page?.html).toContain('<video src="/media/demo.mp4"');
    expect(page?.page?.html).toContain('class="spazho-intro"');
    const still = t.publicRoutes.get('/spazho/packs/:pack/:version/preview.webp')!;
    const ok = await still(t.request({ params: { pack: 'datacenter', version: '1.2.0' } }));
    expect(ok?.contentType).toBe('image/webp');
    expect((ok?.body as Buffer).subarray(8, 12).toString()).toBe('WEBP');
    expect(await still(t.request({ params: { pack: 'datacenter', version: '1.0.0' } }))).toBeNull();
  });

  it('refuses a picture where a video goes, and a remote without a video slot', () => {
    const space = structuredClone(pack!.space);
    space.hotspots!.find((h) => h.id === 'telecomando')!.target = { kind: 'play', slot: 'schermo' };
    expect(validateSpace(space).map((p) => p.message)).toContain(
      'no video slot has the id "schermo"',
    );
  });
});

describe('pages read in the scene (0.4.0)', () => {
  it('keeps headings, paragraphs, list items, bold and safe links', () => {
    const body = pageBody({
      blocks: [
        { type: 'core/heading', attrs: { level: 2 }, content: [{ text: 'Come  funziona' }] },
        {
          type: 'core/paragraph',
          content: [
            { text: 'Scrivi a ' },
            {
              type: 'link',
              href: 'mailto:info@example.com',
              children: [{ text: 'info@example.com' }],
            },
            { text: ', o ' },
            { type: 'link', href: 'javascript:alert(1)', children: [{ text: 'qui' }] },
          ],
        },
        {
          type: 'core/list',
          children: [
            {
              type: 'core/list-item',
              content: [{ text: 'Uno', marks: ['bold'] }, { text: ': primo' }],
            },
          ],
        },
        {
          type: 'core/buttons',
          children: [
            { type: 'core/button', attrs: { url: '/prezzi' }, content: [{ text: 'Prezzi' }] },
          ],
        },
        { type: 'core/image', attrs: { src: '/media/x.webp' } },
      ],
    });
    expect(body).toEqual([
      { kind: 'h', runs: [{ text: 'Come funziona' }] },
      {
        kind: 'p',
        runs: [
          { text: 'Scrivi a ' },
          { text: 'info@example.com', href: 'mailto:info@example.com' },
          { text: ', o ' },
          { text: 'qui' },
        ],
      },
      { kind: 'li', runs: [{ text: 'Uno', bold: true }, { text: ': primo' }] },
      { kind: 'p', runs: [{ text: 'Prezzi', href: '/prezzi' }] },
    ]);
  });

  it('stops at a few thousand characters', () => {
    const long = { type: 'core/paragraph', content: [{ text: 'parola '.repeat(400) }] };
    const body = pageBody({ blocks: Array.from({ length: 10 }, () => long) });
    const length = body.flatMap((p) => p.runs).reduce((n, r) => n + r.text.length, 0);
    expect(length).toBeLessThanOrEqual(6000);
    expect(pageBody(null)).toEqual([]);
  });
});

describe('Spazho Pro (0.5.0)', () => {
  const calls: { events: unknown[] } = { events: [] };
  const pro = {
    fields: () => [{ name: 'p_plan', type: 'boolean', label: { it: 'Pianta' } }],
    prepare: async () => ({
      accent: '#112233',
      warm: 'red',
      actions: {
        funzioni: { label: 'Compra', entry: 'p1' },
        download: { label: 'Rotto', href: 'javascript:alert(1)' },
        estensioni: { label: 'Nascosto', href: '/x' },
      },
      plan: true,
      track: true,
    }),
    track: async (_s: string, events: unknown[]) => void calls.events.push(...events),
    stats: async () => ({
      days: 30,
      places: { ingresso: 3 },
      points: {},
      actions: {},
      paths: {},
      plays: 0,
    }),
  };
  const config = {
    pack: 'datacenter',
    auto: true,
    title: '',
    packs: { datacenter: { ...CHOICES, p_plan: true, x_bad: 'no' } },
  };
  const addProPack = () => {
    const api = (globalThis as unknown as Record<symbol, SpazhoServerApi>)[
      Symbol.for('cleitext.spazho')
    ]!;
    const [base] = freePacks(PACKS);
    api.packs.push(() => [
      { ...base!, id: 'shop', tier: 'pro', space: { ...base!.space, id: 'shop' } },
    ]);
  };

  it('keeps Pro’s switches in the config, and nothing else new', () => {
    const cfg = normalizeConfig(config);
    expect(cfg.packs.datacenter?.p_plan).toBe(true);
    expect(cfg.packs.datacenter?.x_bad).toBeUndefined();
    expect(normalizeConfig({ packs: { datacenter: { h_x_kind: true } } }).packs.datacenter).toEqual(
      {},
    );
  });

  it('adds nothing without Spazho Pro on the site', async () => {
    const t = setUp();
    addProPack();
    t.storage.set('config', config);
    const html = (await t.publicRoutes.get('/3d')!(t.request({ path: '/3d' })))?.page?.html ?? '';
    expect(html).not.toContain('"plan":true');
    expect(html).not.toContain('"track"');
    expect(html).not.toContain('spazho-cta');
    const get = await t.apiRoutes.get('GET /config')!(t.request({}));
    const body = get?.body as { packs: { id: string }[]; pro: boolean; stats?: unknown };
    expect(body.packs.map((p) => p.id)).toEqual(['datacenter', 'office']);
    expect(body.pro).toBe(false);
    expect(body.stats).toBeUndefined();
    const put = t.apiRoutes.get('PUT /config')!;
    expect((await put(t.request({ body: { pack: 'shop' } })))?.status).toBe(400);
    expect(
      await t.publicRoutes.get('/spazho/track')!(
        t.request({ body: { events: [{ kind: 'v', id: 'ingresso' }] } }),
      ),
    ).toEqual({ status: 204 });
  });

  it('applies colours, safe buttons, the plan and the paths with Spazho Pro', async () => {
    const t = setUp(pro);
    t.storage.set('config', config);
    const answer = await t.publicRoutes.get('/3d')!(t.request({ path: '/3d' }));
    const html = answer?.page?.html ?? '';
    expect(html).toContain('--spazho-accent:#112233');
    expect(html).toContain('<a class="spazho-cta" href="/funzioni">Compra</a>');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('Nascosto'); // its point opens a draft: not shown
    expect(html).toContain('"plan":true');
    expect(html).toContain('"track":"/spazho/track"');
    const data = JSON.parse(/<script type="application\/json">(.*?)<\/script>/.exec(html)![1]!);
    expect(data.resolved.funzioni.cta).toEqual({ label: 'Compra', href: '/funzioni' });
    expect(data.space.environment.warm).not.toBe('red');
    expect(() => parseSpace(data.space)).not.toThrow();
  });

  it('passes on only the steps the pack knows', async () => {
    const t = setUp(pro);
    t.storage.set('config', config);
    calls.events = [];
    await t.publicRoutes.get('/spazho/track')!(
      t.request({
        ip: '1.2.3.4',
        body: {
          events: [
            { kind: 'v', id: 'corridoio', from: 'ingresso' },
            { kind: 'v', id: 'corridoio', from: 'nowhere' },
            { kind: 'h', id: 'funzioni' },
            { kind: 'h', id: 'nothing' },
            { kind: 'x', id: 'funzioni' },
            'junk',
          ],
        },
      }),
    );
    const vp = freePacks(PACKS)[0]!.space.viewpoints.map((v) => v.id);
    expect(vp).toContain('corridoio');
    expect(calls.events).toEqual([
      {
        kind: 'v',
        pack: 'datacenter',
        id: 'corridoio',
        ...(vp.includes('ingresso') ? { from: 'ingresso' } : {}),
      },
      { kind: 'v', pack: 'datacenter', id: 'corridoio' },
      { kind: 'h', pack: 'datacenter', id: 'funzioni' },
    ]);
  });

  it('offers the Pro packs, the Pro fields and the paths in the admin', async () => {
    const t = setUp(pro);
    addProPack();
    t.storage.set('config', config);
    const get = await t.apiRoutes.get('GET /config')!(t.request({}));
    const body = get?.body as {
      packs: { id: string; fields: { name: string }[] }[];
      pro: boolean;
      stats?: { days: number };
    };
    expect(body.packs.map((p) => p.id)).toEqual(['datacenter', 'office', 'shop']);
    expect(body.packs[0]!.fields.at(-1)!.name).toBe('p_plan');
    expect(body.pro).toBe(true);
    expect(body.stats?.days).toBe(30);
    const put = t.apiRoutes.get('PUT /config')!;
    expect((await put(t.request({ body: { pack: 'shop' } })))?.status).toBeUndefined();
  });
});
