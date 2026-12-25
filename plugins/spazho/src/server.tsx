import {
  defineBlock,
  definePlugin,
  type PluginContext,
  type RouteRequest,
} from '@cleitext/plugin-sdk';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  allPacks,
  freePacks,
  installServerApi,
  PRO_SERVICE,
  type Pack,
  type SpazhoProService,
  type SpazhoServerApi,
} from './catalog.ts';
import { textIn } from './format/space.ts';
import {
  applyPro,
  defaultConfig,
  exportConfig,
  importConfig,
  normalizeConfig,
  packFields,
  renderSection,
  resolveTargets,
  siteSpace,
  slotMedia,
  trackEvents,
  videoText,
  type Lookup,
  type SiteConfig,
} from './site.ts';

/**
 * Spazho (official plugin, shipped on its own): the site as a place to
 * explore in 3D, over a page that lists the same places and links.
 *
 * - `/3d` and `/3d/<place>` are the space's own page, a page of the theme.
 * - The `spazho/space` block puts the same section on any page (the home).
 * - `enter.mjs` (a few hundred bytes) opens the 3D by itself when the
 *   visitor's device and settings allow it, else shows a button; the engine
 *   (`viewer.mjs`, ours, no outside library) is loaded only then.
 * - The pack's model is served by `/spazho/packs/<pack>/<version>/<file>.glb`,
 *   as the core does not serve `.glb` files from the public folder, with
 *   brotli or gzip when the browser accepts it (0.1.1).
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

/**
 * Brotli or gzip, as the browser accepts (a model is about a quarter of its
 * size compressed). Cloudflare and other proxies pass the form on, and
 * `vary` keeps them apart.
 */
export function pickEncoding(accepted: string | undefined): 'br' | 'gzip' | null {
  const ok = (name: string) => {
    const match = new RegExp(`(?:^|,)\\s*${name}\\s*(?:;\\s*q=([0-9.]+))?\\s*(?:,|$)`, 'i').exec(
      accepted ?? '',
    );
    return match !== null && (match[1] === undefined || Number(match[1]) > 0);
  };
  if (ok('br')) return 'br';
  if (ok('gzip')) return 'gzip';
  return null;
}

const CAPABILITY = 'manage_spazho';
const CACHE_TAG = 'spazho';
const CONFIG_KEY = 'config';
const ADDRESS = '/3d';

/** The built server entry is `dist/server.js`; the packs are in `dist/public/packs`. */
const PACKS_ROOT = fileURLToPath(new URL('./public/packs/', import.meta.url));

export default definePlugin({
  setup(ctx) {
    setupSpazho(ctx);
  },
});

/** Everything `setup` declares; `packsRoot` is where the free packs are (tests give `src/public/packs`). */
export function setupSpazho(ctx: PluginContext, packsRoot = PACKS_ROOT): void {
  const api: SpazhoServerApi = installServerApi();
  const warn = (message: string) => ctx.log.warn(message);
  const free = freePacks(packsRoot, warn);
  const packs = () => allPacks(free, api, warn);
  /**
   * The models, read once, with their compressed forms: those shipped with the
   * pack (`scene.glb.br`, `.gz`, 0.1.3), else made once (they never change for a version).
   */
  const models = new Map<string, { raw: Buffer; br?: Buffer; gzip?: Buffer }>();
  /** Spazho Pro's service on the site (0.5.0): only where Spazho Pro is active. */
  async function pro(siteId: string): Promise<SpazhoProService | null> {
    try {
      return ((await ctx.services?.use(siteId, PRO_SERVICE)) ??
        null) as unknown as SpazhoProService | null;
    } catch {
      return null;
    }
  }
  /** The packs a site may use: the Pro ones only with Spazho Pro active on it. */
  const packsFor = (withPro: boolean) => packs().filter((p) => p.tier === 'free' || withPro);
  const packOf = (id: string, withPro: boolean): Pack | undefined => {
    const list = packsFor(withPro);
    return list.find((p) => p.id === id) ?? list.find((p) => p.id === free[0]?.id);
  };

  async function config(siteId: string): Promise<SiteConfig> {
    return normalizeConfig((await ctx.storage.get<unknown>(siteId, CONFIG_KEY)) ?? defaultConfig());
  }

  function lookup(siteId: string): Lookup {
    return {
      async entry(id) {
        // With its block document, to read the page in the scene (0.4.0).
        const [entry] = await ctx.content
          .find(siteId, { ids: [id], status: 'published', withDocument: true, limit: 1 })
          .catch(() => []);
        return entry ?? null;
      },
      async media(id, kind = 'image') {
        const media = await ctx.media.get(siteId, id).catch(() => null);
        return media && media.mime.startsWith(kind === 'video' ? 'video/mp4' : 'image/')
          ? media.url
          : null;
      },
    };
  }

  /** The section of the site's space, with the cache tags of what it shows. */
  async function section(
    siteId: string,
    locale: string,
    origin: string,
    options: { viewpoint?: string; base: string; heading: 'page' | 'h2'; ownAddress: boolean },
  ) {
    const site = await ctx.site(siteId);
    const cfg = await config(siteId);
    const extra = await pro(siteId);
    const pack = packOf(cfg.pack, Boolean(extra));
    if (!pack) return null;
    const values = cfg.packs[pack.id];
    const look = lookup(siteId);
    const { resolved, entries } = await resolveTargets(pack, values, look, origin, locale);
    const media: Record<string, string> = {};
    for (const [slot, m] of Object.entries(slotMedia(pack, values))) {
      const url = await look.media(m.id, m.kind);
      if (url) media[slot] = url;
    }
    const space = siteSpace(pack, values, locale, media);
    const text = videoText(pack, values);
    const poster = text?.posterId ? await look.media(text.posterId) : null;
    const video =
      text && media[text.slot]
        ? { ...text, src: media[text.slot]!, ...(poster ? { poster } : {}) }
        : null;
    if (options.viewpoint && !space.viewpoints.some((vp) => vp.id === options.viewpoint))
      return null;
    // Spazho Pro (0.5.0): colours, buttons, the floor plan, the paths.
    let prepared: Awaited<ReturnType<SpazhoProService['prepare']>> = {};
    if (extra) {
      try {
        prepared = await extra.prepare(siteId, {
          pack: pack.id,
          space: pack.space,
          values: values ?? {},
          locale,
          prefix: options.base.replace(/\/3d$/, ''),
        });
      } catch (error) {
        ctx.log.warn(`Spazho Pro could not prepare the space: ${String(error)}`);
      }
      entries.push(
        ...(await applyPro(
          space,
          resolved,
          prepared ?? {},
          async (id) => (await look.entry(id))?.url ?? null,
          origin,
        )),
      );
    }
    const title = cfg.title || textIn(pack.name, locale);
    const html = renderSection({
      pack,
      space,
      resolved,
      locale,
      site: { name: site.name },
      title,
      intro: cfg.intro,
      base: options.base,
      baseUrl: `/spazho/packs/${pack.id}/${pack.version}/`,
      preview: pack.preview
        ? `/spazho/packs/${pack.id}/${pack.version}/${pack.preview}`
        : undefined,
      video,
      auto: cfg.auto,
      viewpoint: options.viewpoint,
      heading: options.heading,
      ownAddress: options.ownAddress,
      plan: Boolean(prepared?.plan),
      track: prepared?.track ? '/spazho/track' : undefined,
    });
    return { html, title, tags: [CACHE_TAG, ...entries.map((id) => `entry:${id}`)] };
  }

  /** `/3d` behind a language prefix stays behind it: `/en/3d` → places at `/en/3d/<id>`. */
  const baseOf = (request: RouteRequest) => {
    const at = request.path.indexOf(ADDRESS);
    return at > 0 ? request.path.slice(0, at) + ADDRESS : ADDRESS;
  };

  async function page(request: RouteRequest, viewpoint?: string) {
    const found = await section(request.siteId, request.locale ?? 'it', request.origin, {
      viewpoint,
      base: baseOf(request),
      heading: 'page',
      ownAddress: true,
    });
    if (!found) return null;
    return {
      cacheTags: found.tags,
      page: { title: found.title, html: found.html, index: true },
    };
  }

  ctx.routes.public({ method: 'GET', path: ADDRESS, handler: (request) => page(request) });
  ctx.routes.public({
    method: 'GET',
    path: `${ADDRESS}/:viewpoint`,
    handler: (request) => page(request, request.params.viewpoint),
  });

  // The pack's model. The version in the address makes it cacheable for a year.
  ctx.routes.public({
    method: 'GET',
    path: '/spazho/packs/:pack/:version/:file.glb',
    async handler(request) {
      const pack = packs().find((p) => p.id === request.params.pack);
      const file = `${request.params.file}.glb`;
      if (
        !pack ||
        pack.version !== request.params.version ||
        pack.space.environment.type !== 'model' ||
        pack.space.environment.src !== file
      )
        return null;
      const key = `${pack.id}/${pack.version}/${file}`;
      let forms = models.get(key);
      if (!forms) {
        const raw = await readFile(path.join(pack.dir, file)).catch(() => null);
        if (!raw) return null;
        forms = { raw };
        models.set(key, forms);
      }
      const encoding = pickEncoding(request.headers['accept-encoding']);
      const headers: Record<string, string> = {
        'cache-control': 'public, max-age=31536000, immutable',
        vary: 'accept-encoding',
      };
      let body = forms.raw;
      if (encoding === 'br') {
        body = forms.br ??=
          (await readFile(path.join(pack.dir, `${file}.br`)).catch(() => null)) ??
          (await brotli(forms.raw, {
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
              [zlib.constants.BROTLI_PARAM_SIZE_HINT]: forms.raw.length,
            },
          }));
        headers['content-encoding'] = 'br';
      } else if (encoding === 'gzip') {
        body = forms.gzip ??=
          (await readFile(path.join(pack.dir, `${file}.gz`)).catch(() => null)) ??
          (await gzip(forms.raw, { level: 9 }));
        headers['content-encoding'] = 'gzip';
      }
      return { body, contentType: 'model/gltf-binary', headers };
    },
  });

  // The pack's still for the classic page (0.2.0), cacheable as the model.
  ctx.routes.public({
    method: 'GET',
    path: '/spazho/packs/:pack/:version/preview.webp',
    async handler(request) {
      const pack = packs().find((p) => p.id === request.params.pack);
      if (!pack?.preview || pack.version !== request.params.version) return null;
      const body = await readFile(path.join(pack.dir, pack.preview)).catch(() => null);
      if (!body) return null;
      return {
        body,
        contentType: 'image/webp',
        headers: { 'cache-control': 'public, max-age=31536000, immutable' },
      };
    },
  });

  // The visitors' paths (0.5.0), for Spazho Pro: steps without cookie, id or address.
  const recent = new Map<string, number[]>();
  ctx.routes.public({
    method: 'POST',
    path: '/spazho/track',
    async handler(request) {
      const done = { status: 204 };
      const key = `${request.siteId}:${request.ip}`;
      const now = Date.now();
      const times = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
      if (times.length >= 30) return done;
      times.push(now);
      recent.set(key, times);
      if (recent.size > 10_000) recent.clear();
      const extra = await pro(request.siteId);
      if (!extra) return done;
      const cfg = await config(request.siteId);
      const pack = packOf(cfg.pack, true);
      if (!pack) return done;
      const events = trackEvents(request.body, pack);
      if (events.length) await extra.track(request.siteId, events).catch(() => {});
      return done;
    },
  });

  ctx.blocks.register(
    defineBlock<Record<string, never>, { html: string } | null>({
      type: 'spazho/space',
      title: { en: 'Space in 3D (Spazho)', it: 'Spazio in 3D (Spazho)' },
      description: {
        en: 'The site’s 3D space, with the list of its places and links. On the home page it can open by itself.',
        it: 'Lo spazio 3D del sito, con l’elenco dei suoi luoghi e collegamenti. Nella home può aprirsi da solo.',
      },
      icon: 'cube',
      category: 'media',
      attributes: [],
      async load(_attrs, context) {
        const origin = context.page.site.origin ?? context.page.site.home;
        const base = `${context.page.site.home.replace(/\/$/, '')}${ADDRESS}`.replace(
          /^https?:\/\/[^/]+/,
          '',
        );
        const found = await section(context.siteId, context.locale, origin, {
          base,
          heading: 'h2',
          ownAddress: false,
        });
        context.tag(CACHE_TAG);
        for (const tag of found?.tags ?? []) context.tag(tag);
        return found ? { html: found.html } : null;
      },
      render({ data }) {
        return data ? <div dangerouslySetInnerHTML={{ __html: data.html }} /> : null;
      },
    }),
  );

  ctx.assets.enqueue({ file: 'spazho.css', when: ({ html }) => html.includes('data-spazho') });
  ctx.assets.enqueue({ file: 'enter.mjs', when: ({ html }) => html.includes('data-spazho') });

  // The settings move with the site (`cleitext export` / `import`, 0.1.2).
  ctx.hooks.filter('export.pluginData', async (data, { siteId }) => {
    const stored = await ctx.storage.get<unknown>(siteId, CONFIG_KEY);
    if (!stored) return data;
    const exported = await exportConfig(normalizeConfig(stored), async (id) => {
      const media = await ctx.media.get(siteId, id).catch(() => null);
      return media?.url ?? null;
    });
    return { ...data, [ctx.plugin.slug]: exported };
  });
  ctx.hooks.filter('import.pluginData', async (result, { siteId, slug, data }) => {
    if (slug !== ctx.plugin.slug) return result;
    const imported = importConfig(data);
    if (!imported) return { warnings: [...(result?.warnings ?? []), 'Spazho: no settings found.'] };
    await ctx.storage.set(siteId, CONFIG_KEY, imported);
    await ctx.cache.invalidate(siteId, [CACHE_TAG]);
    return { warnings: [...(result?.warnings ?? []), 'Spazho: settings imported.'] };
  });

  ctx.access.defineCapability(CAPABILITY, {
    label: { en: 'Manage the 3D space', it: 'Gestire lo spazio 3D' },
    roles: ['administrator'],
  });

  adminRoutes(ctx, { config, packsFor, pro, api });
}

function adminRoutes(
  ctx: PluginContext,
  deps: {
    config: (siteId: string) => Promise<SiteConfig>;
    packsFor: (withPro: boolean) => Pack[];
    pro: (siteId: string) => Promise<SpazhoProService | null>;
    api: SpazhoServerApi;
  },
) {
  ctx.routes.api({
    method: 'GET',
    path: '/config',
    capability: CAPABILITY,
    async handler(request) {
      const extra = await deps.pro(request.siteId);
      const config = await deps.config(request.siteId);
      const list = deps.packsFor(Boolean(extra));
      const more = async (p: Pack) => {
        if (!extra) return [];
        try {
          return await extra.fields(request.siteId, { id: p.id, tier: p.tier, space: p.space });
        } catch {
          return [];
        }
      };
      const stats =
        extra && list.some((p) => p.id === config.pack)
          ? await extra.stats(request.siteId, config.pack).catch(() => null)
          : null;
      return {
        body: {
          config,
          packs: await Promise.all(
            list.map(async (p) => ({
              id: p.id,
              version: p.version,
              tier: p.tier,
              name: p.name,
              description: p.description,
              fields: [...packFields(p), ...(await more(p))],
              places: p.space.viewpoints.map((v) => ({ id: v.id, label: v.label })),
              points: (p.space.hotspots ?? []).map((h) => ({ id: h.id, label: h.label })),
            })),
          ),
          address: ADDRESS,
          upgradeUrl: deps.api.upgradeUrl,
          pro: Boolean(extra),
          ...(stats ? { stats } : {}),
        },
      };
    },
  });

  ctx.routes.api({
    method: 'PUT',
    path: '/config',
    capability: CAPABILITY,
    async handler(request) {
      const next = normalizeConfig(request.body);
      const withPro = Boolean(await deps.pro(request.siteId));
      if (!deps.packsFor(withPro).some((p) => p.id === next.pack))
        return { status: 400, body: { message: 'Unknown environment.' } };
      await ctx.storage.set(request.siteId, CONFIG_KEY, next);
      await ctx.cache.invalidate(request.siteId, [CACHE_TAG]);
      return { body: { config: next } };
    },
  });
}
