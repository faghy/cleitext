/**
 * Vetta SEO on the server: the per-entry fields, the <head> of every page,
 * the schema.org graph, sitemaps, robots.txt, llms.txt, the 404 log,
 * IndexNow, link attributes and image texts, the breadcrumbs block and the
 * admin's endpoints.
 */
import { randomBytes } from 'node:crypto';
import { defineBlock, definePlugin, type PluginContext } from '@cleitext/plugin-sdk';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { parseDocument } from './analysis.js';
import {
  entrySeo,
  flag,
  keywordsOf,
  lines,
  moduleOn,
  minEntries,
  MODULES,
  sanitizeConfig,
  searchTitle,
  seoStatus,
  taxonomyValue,
  TERM_GROUP,
  termSeo,
  text,
  typeValue,
  value,
  type Config,
} from './config.js';
import { BOX_TYPE, ENTRY_FIELDS, TERM_FIELDS } from './fields.js';
import { buildHead, verificationFile, verifyFilesProblem } from './head.js';
import { termSeoFromWxr } from './import.js';
import { schemaGraph, type Crumb } from './jsonld.js';
import type { ProductFields } from './product.js';
import {
  effectiveConfig,
  installServerApi,
  isUnlocked,
  keptFeatures,
  limitsFor,
  type Limits,
  type ProFeature,
  type VettaServerApi,
} from './pro.js';
import { indexnowLog, notFound } from './schema.js';
import {
  excluded,
  imageTexts,
  linkAttributes,
  llmsText,
  NOISE,
  robotsText,
  type LlmsSection,
} from './tools.js';

const CACHE_TAG = 'vetta';
const configs = new Map<string, { config: Config; limits: Limits; at: number }>();
const origins = new Map<string, string>();
/** Vetta SEO Pro's hook list (set up again in every `setup`). */
let proApi: VettaServerApi = { version: 1, unlocked: [], upgradeUrl: '' };

/**
 * The features of Pro a site keeps for free. Missing on a site where Vetta
 * was already active before 2.0 (its activation set it otherwise): worked
 * out once from its settings and remembered.
 */
async function keptOf(ctx: PluginContext, siteId: string): Promise<ProFeature[]> {
  const stored = await ctx.storage.get<ProFeature[]>(siteId, 'kept');
  if (Array.isArray(stored)) return stored;
  const kept = keptFeatures(((await ctx.storage.get(siteId, 'config')) ?? {}) as Config);
  await ctx.storage.set(siteId, 'kept', kept);
  return kept;
}

async function load(ctx: PluginContext, siteId: string) {
  const hit = configs.get(siteId);
  if (hit && Date.now() - hit.at < 30_000) return hit;
  const raw = ((await ctx.storage.get(siteId, 'config')) ?? {}) as Config;
  const pro = await isUnlocked(proApi, siteId, (m) => ctx.log.warn(m));
  let kept = await keptOf(ctx, siteId);
  // What a site uses with Pro keeps working when its license ends, as with
  // the other paid plugins: only switching more on waits for it.
  if (pro) {
    const inUse = [...keptFeatures(raw), 'schemaPlus' as const].filter((f) => !kept.includes(f));
    if (inUse.length > 0) {
      kept = [...kept, ...inUse];
      await ctx.storage.set(siteId, 'kept', kept);
    }
  }
  const limits = limitsFor(pro, kept, proApi.upgradeUrl);
  const loaded = { config: effectiveConfig(raw, limits), limits, at: Date.now() };
  configs.set(siteId, loaded);
  return loaded;
}

/** The settings as the site may use them (the modules of Pro it may not use are off). */
async function configFor(ctx: PluginContext, siteId: string): Promise<Config> {
  return (await load(ctx, siteId)).config;
}

async function limitsOf(ctx: PluginContext, siteId: string): Promise<Limits> {
  return (await load(ctx, siteId)).limits;
}

/** The site's public address, as last seen by a page or the admin (for IndexNow and llms.txt). */
async function rememberOrigin(
  ctx: PluginContext,
  siteId: string,
  origin: string | null | undefined,
) {
  if (!origin || !/^https?:\/\/[^/\s]+$/.test(origin) || origins.get(siteId) === origin) return;
  origins.set(siteId, origin);
  if ((await ctx.storage.get(siteId, 'origin')) !== origin)
    await ctx.storage.set(siteId, 'origin', origin);
}

async function originOf(ctx: PluginContext, siteId: string): Promise<string | null> {
  return (
    origins.get(siteId) ?? (((await ctx.storage.get(siteId, 'origin')) as string | null) || null)
  );
}

/**
 * The term of an archive, by its taxonomy and slug in the page's language.
 * The plugin API finds terms by taxonomy only: the first 500 are looked at.
 */
async function findTerm(
  ctx: PluginContext,
  siteId: string,
  where: { taxonomy: string; slug: string; locale: string; withCounts?: boolean },
) {
  try {
    const terms = await ctx.terms.find(siteId, {
      taxonomy: where.taxonomy,
      locale: where.locale,
      limit: 500,
      // Published entries of each term, for the taxonomy's least number (1.6).
      ...(where.withCounts ? { withCounts: true } : {}),
    });
    return terms.find((t) => t.slug === where.slug) ?? null;
  } catch {
    return null;
  }
}

const homeLabel = (config: Config, locale: string) =>
  text(config, 'breadcrumbs_home_label') || (locale.startsWith('it') ? 'Home' : 'Home');

const languageHome = (url: string, locale: string) => {
  const prefix = `/${locale.toLowerCase()}`;
  return url === prefix || url.startsWith(`${prefix}/`) ? prefix : '/';
};

/** Home › (first category, or the published ancestors) › the entry. */
async function trail(
  ctx: PluginContext,
  siteId: string,
  config: Config,
  entry: {
    id: string;
    type: string;
    title: string;
    url: string;
    locale: string;
    terms?: Record<string, { name: string; url: string }[]>;
    crumbTitle?: string | null;
  },
): Promise<Crumb[]> {
  const middle: Crumb[] = [];
  const category = entry.terms?.category?.[0];
  if (entry.type !== 'page' && category) {
    middle.push({ title: category.name, url: category.url });
  } else {
    let current = await ctx.content.get(siteId, entry.id);
    for (let depth = 0; current?.parentId && depth < 10; depth++) {
      const parent = await ctx.content.get(siteId, current.parentId);
      if (!parent || parent.status !== 'published') break;
      const parentSeo = entrySeo(parent.fields);
      middle.unshift({
        title: parentSeo.breadcrumbTitle || parent.title,
        url: parent.url,
        fullTitle: parent.title,
      });
      current = parent;
    }
  }
  const home = languageHome(entry.url, entry.locale);
  return [
    ...(value(config, 'breadcrumbs_home') !== false
      ? [{ title: homeLabel(config, entry.locale), url: home }]
      : []),
    ...middle,
    ...(entry.url === home
      ? []
      : [{ title: entry.crumbTitle || entry.title, url: entry.url, fullTitle: entry.title }]),
  ];
}

/** Values added to other plugins' values of the same terms (each keeps its own groups). */
function mergeTerms(
  current: Record<string, Record<string, unknown>>,
  added: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [ref, values] of Object.entries(added)) out[ref] = { ...current[ref], ...values };
  return out;
}

/**
 * Vetta's modules another active plugin does instead (extension point
 * `vetta.replaces`: `{ modules(siteId) → module names }`), e.g. the
 * structured data of a dedicated plugin: Vetta leaves them out, never both.
 */
const replacedCache = new Map<string, { at: number; map: Record<string, string> }>();
async function replacedModules(
  ctx: PluginContext,
  siteId: string,
): Promise<Record<string, string>> {
  const hit = replacedCache.get(siteId);
  if (hit && Date.now() - hit.at < 30_000) return hit.map;
  const map: Record<string, string> = {};
  try {
    const offers =
      (await ctx.services?.all<{ modules: (siteId: string) => unknown }>(
        siteId,
        'vetta.replaces',
      )) ?? [];
    for (const { plugin, service } of offers) {
      const modules = await service.modules(siteId);
      if (!Array.isArray(modules)) continue;
      for (const m of modules)
        if (typeof m === 'string' && (MODULES as readonly string[]).includes(m) && !map[m])
          map[m] = plugin;
    }
  } catch (error) {
    ctx.log.warn('Cannot ask which modules other plugins replace', { error: String(error) });
  }
  replacedCache.set(siteId, { at: Date.now(), map });
  return map;
}

/** What IndexNow accepts as a key: letters, digits and dashes, 8 to 128. */
const INDEXNOW_KEY = /^[A-Za-z0-9-]{8,128}$/;

/**
 * The site's IndexNow key: a missing or invalid one (never saved, or written
 * by hand with other characters) is replaced by a new one, kept in the settings.
 */
async function indexNowKey(
  ctx: PluginContext,
  siteId: string,
  config: Record<string, unknown>,
): Promise<string | null> {
  const key = text(config, 'indexnow_key');
  if (INDEXNOW_KEY.test(key)) return key;
  if (!moduleOn(config, 'indexNow')) return null;
  const fresh = randomBytes(16).toString('hex');
  const stored = ((await ctx.storage.get(siteId, 'config')) ?? {}) as Record<string, unknown>;
  await ctx.storage.set(siteId, 'config', { ...stored, indexnow_key: fresh });
  configs.delete(siteId);
  return fresh;
}

/** Sends addresses to the search engines that share IndexNow (Bing, Yandex, Seznam…). */
async function indexNow(
  ctx: PluginContext,
  siteId: string,
  urls: string[],
  manual: boolean,
): Promise<{ status: number; message: string }> {
  const config = await configFor(ctx, siteId);
  const key = await indexNowKey(ctx, siteId, config);
  if (!key) return { status: 0, message: 'IndexNow is off.' };
  const origin = await originOf(ctx, siteId);
  if (!origin)
    return {
      status: 0,
      message: 'The site address is not known yet: open a page of the site, then try again.',
    };
  const list = [
    ...new Set(
      urls
        .map((u) => (u.startsWith('http') ? u : `${origin}${u}`))
        .filter((u) => u.startsWith(origin)),
    ),
  ].slice(0, 1000);
  if (list.length === 0) return { status: 0, message: 'No address of this site.' };
  let status = 0;
  let message = '';
  try {
    const response = await ctx.http.send({
      url: 'https://api.indexnow.org/indexnow',
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: new URL(origin).host,
        key,
        // At the site's root: a key in a folder only covers the addresses in that folder (422).
        keyLocation: `${origin}/${key}.txt`,
        urlList: list,
      }),
      timeoutMs: 10_000,
    });
    status = response.status;
    message =
      {
        200: 'Submitted.',
        202: 'Received: the key is being checked.',
        204: 'Submitted.',
        400: 'Bad request.',
        403: 'The key was not accepted: check that the key address opens.',
        422: 'Addresses of another site, or a key that does not match.',
        429: 'Too many requests: try again later.',
      }[status] ?? `Answer ${status}.`;
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  await ctx.db.transaction(siteId, async (tx) => {
    await tx.insert(indexnowLog).values({ siteId, urls: list, status, manual, message });
    // The last 100 only.
    const old = await tx
      .select({ id: indexnowLog.id })
      .from(indexnowLog)
      .where(eq(indexnowLog.siteId, siteId))
      .orderBy(desc(indexnowLog.createdAt))
      .offset(100);
    if (old.length)
      await tx.delete(indexnowLog).where(
        inArray(
          indexnowLog.id,
          old.map((r) => r.id),
        ),
      );
  });
  return { status, message };
}

const lastSent = new Map<string, number>();

/** How assistants fill Vetta's fields (create_entry and update_entry, `fields.vetta`). */
const AI_CONTEXT = `Every content type has the field group \`vetta\`; send it in \`fields\`, e.g.
\`{"vetta": {"keywords": "…", "title": "…", "description": "…"}}\` (only the given fields change).
Longer values are refused.

- \`vetta.keywords\` (max 300): the main keyword first, then up to four more, separated by commas.
  Use the main one in the search title, the description, the address (\`slug\`), the first
  paragraph, a subheading and an image's alt text: the editor's analysis scores the page on it.
  Give each page its own main keyword.
- \`vetta.title\` (max 200): the whole search title as written, with variables such as
  \`%title%\`, \`%sep%\` and \`%sitename%\`, e.g. \`"Fresh bread every day %sep% %sitename%"\`.
  About 60 characters once filled in. Empty: the content type's template (usually
  \`%title% %sep% %sitename%\`), so leave it empty when the title already works.
- \`vetta.description\` (max 400): about 150 characters, one or two sentences with the main
  keyword; empty uses the excerpt.
- \`vetta.ogTitle\`, \`vetta.ogDescription\` (social cards) and \`vetta.ogImage\` (a media id,
  1200×630 is best): only when sharing should differ from search.
- \`vetta.breadcrumbTitle\` (max 100): a shorter name in breadcrumbs, when the title is long.
- Leave alone unless asked: \`noindex\`, \`nofollow\`, \`noarchive\`, \`noimageindex\`,
  \`nosnippet\`, \`canonical\` (only for copies of a page elsewhere), \`schema\` ("auto",
  "Article", "BlogPosting", "NewsArticle", "none") and \`pillar\`.

Write them in the entry's language; a translation gets its own.

Categories, tags and other terms have the field group \`vetta-term\` (in a term's \`fields\`):
\`keywords\`, \`title\` (variables such as \`%term%\`, \`%sep%\`, \`%sitename%\`),
\`description\`, \`noindex\`, \`nofollow\`, \`canonical\`, \`ogTitle\`, \`ogDescription\` and
\`ogImage\`, used on the term's archive. Empty: the taxonomy's templates.`;

export default definePlugin({
  setup(ctx) {
    proApi = installServerApi();
    configs.clear();
    ctx.access.defineCapability('manage_vetta', {
      label: {
        en: 'Manage the SEO settings (Vetta SEO)',
        it: 'Gestire le impostazioni SEO (Vetta SEO)',
      },
      roles: ['administrator'],
    });

    // ---- Fields of every entry -------------------------------------------------------
    // A layout field (plugin API 1.49): it holds no value, the admin draws Vetta's box with it.
    ctx.fields.registerType({ type: BOX_TYPE, kind: 'text' });
    ctx.content.registerFieldGroup({
      id: 'vetta',
      title: 'Vetta SEO',
      types: ['*'],
      fields: ENTRY_FIELDS,
    });

    // ---- Fields of every term (categories, tags, other taxonomies; plugin API 1.47) ------
    ctx.fields.addGroup({
      id: TERM_GROUP,
      title: 'Vetta SEO',
      location: [[{ param: 'taxonomy', operator: '==', value: '*' }]],
      fields: TERM_FIELDS,
    });

    // ---- AI assistants (plugin API 1.40; missing on older cores) -----------------------
    ctx.ai?.addContext({ title: 'SEO fields (Vetta SEO)', markdown: AI_CONTEXT });

    // ---- The <head> ---------------------------------------------------------------------
    ctx.hooks.filter(
      'render.head',
      async (head, context) => {
        context.tag(CACHE_TAG);
        const config = await configFor(ctx, context.siteId);
        const entry = context.entry;
        // The posts page's own SEO fields, on its archive (core plugin API 1.55).
        const postsPage =
          !entry && context.route === 'archive' && !context.archive?.taxonomy
            ? context.postsPage
            : undefined;
        // A term archive: the term's own Vetta fields.
        const term =
          !entry && context.route === 'archive' && context.archive?.taxonomy && context.archive.term
            ? await findTerm(ctx, context.siteId, {
                taxonomy: context.archive.taxonomy,
                slug: context.archive.term,
                locale: context.locale,
                withCounts: minEntries(config, context.archive.taxonomy) > 0,
              })
            : null;
        // SEO on each term needs Pro (or a site that had it before 2.0).
        const termFieldsOn = term ? (await limitsOf(ctx, context.siteId)).terms : false;
        const seo = term
          ? termSeo(termFieldsOn ? term.fields : undefined)
          : entrySeo((entry ?? postsPage)?.fields);
        const pageUrl = head.canonical ?? head.og['og:url'] ?? null;
        if (pageUrl) await rememberOrigin(ctx, context.siteId, new URL(pageUrl).origin);

        // The social image: the entry's own, the featured image, then the site's.
        let image: {
          url: string;
          width?: number | null;
          height?: number | null;
          alt?: string;
        } | null = null;
        const mediaUrl = async (id: unknown) => {
          if (typeof id !== 'string' || !id) return null;
          const media = await ctx.media.get(context.siteId, id);
          // The light picture for link previews (core 0.119), else the original.
          const picture = media?.social ?? media;
          return media && picture && media.mime.startsWith('image/') && pageUrl
            ? {
                url: new URL(picture.url, pageUrl).href,
                width: picture.width ?? null,
                height: picture.height ?? null,
                alt: '',
              }
            : null;
        };
        if (moduleOn(config, 'social')) {
          image =
            (await mediaUrl(seo.ogImage)) ??
            (head.og['og:image']
              ? {
                  url: head.og['og:image'],
                  width: Number(head.og['og:image:width']) || null,
                  height: Number(head.og['og:image:height']) || null,
                }
              : null) ??
            (await mediaUrl(value(config, 'og_image')));
        }
        // The tagline, read only by titles that show it (plugin API 1.47; missing on older cores).
        const tagline = async (locale: string) => {
          try {
            const v = await ctx.dynamic?.resolve(context.siteId, 'site.tagline', { locale });
            return typeof v === 'string' ? v : '';
          } catch {
            return '';
          }
        };
        const words = entry
          ? parseDocument(entry.document as never)
              .text.split(/\s+/)
              .filter(Boolean).length
          : 0;
        const next = buildHead({
          head: head as never,
          config,
          locale: context.locale,
          route: context.route,
          path: context.path,
          isFrontPage: context.isFrontPage === true,
          ...(context.archive ? { archive: context.archive } : {}),
          ...(term
            ? {
                term: {
                  name: term.name,
                  description: term.description,
                  ...(term.count !== undefined ? { count: term.count } : {}),
                },
              }
            : {}),
          // Plugin API 1.57: "Page 2 of 22" (older cores: "Page 2").
          ...(context.pagination ? { pagination: context.pagination } : {}),
          ...(postsPage
            ? {
                postsPage: {
                  id: postsPage.id,
                  // As written in WordPress, as Rank Math shows it (not the page's curly quotes).
                  title: searchTitle(postsPage.title, seo.rawTitle),
                  url: postsPage.url,
                  excerpt: postsPage.excerpt ?? '',
                },
              }
            : {}),
          ...(entry
            ? {
                entry: {
                  id: entry.id,
                  type: entry.type,
                  title: searchTitle(entry.title, seo.rawTitle),
                  url: entry.url,
                  excerpt: entry.excerpt ?? '',
                  publishedAt: entry.publishedAt,
                  author: entry.author ? { displayName: entry.author.displayName } : null,
                  terms: entry.terms,
                  fields: entry.fields,
                  words,
                },
              }
            : {}),
          seo,
          image,
          ...(seo.title?.includes('sitedesc') ? { sitedesc: await tagline(context.locale) } : {}),
        });

        if (
          moduleOn(config, 'schema') &&
          next.canonical !== null &&
          !(await replacedModules(ctx, context.siteId)).schema
        ) {
          const crumbs =
            entry && moduleOn(config, 'breadcrumbs')
              ? await trail(ctx, context.siteId, config, {
                  id: entry.id,
                  type: entry.type,
                  title: entry.title,
                  url: entry.url,
                  locale: entry.locale,
                  terms: entry.terms as Record<string, { name: string; url: string }[]>,
                  crumbTitle: seo.breadcrumbTitle ?? null,
                })
              : [];
          const logo = await mediaUrl(value(config, 'knowledge_logo'));
          const graph = schemaGraph({
            config,
            pageUrl: next.canonical ?? pageUrl,
            title: next.title,
            description: next.description,
            siteName: head.og['og:site_name'] ?? '',
            locale: context.locale,
            isHome: context.isFrontPage === true || context.archive?.home === true,
            route: context.route,
            image: next.og['og:image'] ?? null,
            logo: logo?.url ?? null,
            crumbs,
            entry: entry
              ? {
                  type: entry.type,
                  title: next.og['og:title'] ?? entry.title,
                  publishedAt: entry.publishedAt,
                  author: entry.author?.displayName ?? null,
                  keywords: keywordsOf(seo),
                  sections: (entry.terms.category ?? []).map((t) => t.name),
                  schema: seo.schema ?? null,
                }
              : null,
            ...(entry && (await limitsOf(ctx, context.siteId)).schema
              ? { product: (entry.fields?.vetta ?? {}) as ProductFields, entryTitle: entry.title }
              : {}),
          });
          // One graph: the core's or another plugin's is replaced.
          next.tags = (next.tags ?? []).filter(
            (t) =>
              !(
                t.tag === 'json-ld' &&
                JSON.stringify((t as { data: unknown }).data).includes('"@graph"')
              ),
          );
          if (graph) next.tags.push({ tag: 'json-ld', data: graph });
        }
        return next as typeof head;
      },
      { priority: 20 },
    );

    // ---- Links and images in the page --------------------------------------------------
    ctx.hooks.filter('render.html', async (html, context) => {
      if (context.editorFrame) return html;
      const config = await configFor(ctx, context.siteId);
      let out = html;
      // Only inside the page's content: the theme's menus and footer are its own.
      const start = out.search(/<main\b/i);
      const end = out.search(/<\/main>/i);
      if (start < 0 || end < start) return html;
      let main = out.slice(start, end);
      if (moduleOn(config, 'links')) {
        const host = (() => {
          const m =
            /<link rel="canonical" href="https?:\/\/([^/"]+)/i.exec(out) ??
            /property="og:url" content="https?:\/\/([^/"]+)/i.exec(out);
          return m?.[1] ?? '';
        })();
        if (host) {
          main = linkAttributes(main, {
            host,
            nofollowExternal: flag(config, 'links_nofollow_external'),
            newWindowExternal: value(config, 'links_new_window_external') === true,
            nofollowImages: flag(config, 'links_nofollow_images'),
            nofollowDomains: lines(text(config, 'links_nofollow_domains')).map((d) =>
              d.toLowerCase().replace(/^www\./, ''),
            ),
            followDomains: lines(text(config, 'links_follow_domains')).map((d) =>
              d.toLowerCase().replace(/^www\./, ''),
            ),
          });
        }
      }
      if (moduleOn(config, 'imageSeo')) {
        main = imageTexts(main, {
          addAlt: flag(config, 'image_add_alt'),
          altFormat: text(config, 'image_alt_format'),
          addTitle: flag(config, 'image_add_title'),
          titleFormat: text(config, 'image_title_format'),
          title: context.entry?.title ?? '',
          sitename: '',
        });
      }
      out = out.slice(0, start) + main + out.slice(end);
      return out;
    });

    // ---- Sitemaps ------------------------------------------------------------------------
    ctx.hooks.filter('sitemap.sources', async (sources, { siteId }) => {
      const config = await configFor(ctx, siteId);
      if (!moduleOn(config, 'sitemap')) return sources;
      return sources.filter((s) =>
        s.kind === 'type'
          ? typeValue(config, s.slug, 'sitemap') !== false &&
            !(
              typeValue(config, s.slug, 'custom_robots') === true &&
              typeValue(config, s.slug, 'robots_noindex') === true
            )
          : taxonomyValue(config, s.slug, 'sitemap') !== false &&
            !(
              taxonomyValue(config, s.slug, 'custom_robots') === true &&
              taxonomyValue(config, s.slug, 'robots_noindex') === true
            ),
      );
    });
    ctx.hooks.filter('sitemap.urls', async (urls, { siteId }) => {
      const config = await configFor(ctx, siteId);
      if (!moduleOn(config, 'sitemap')) return urls;
      const exclude = new Set(lines(text(config, 'sitemap_exclude').replace(/,/g, '\n')));
      const images = value(config, 'sitemap_images') !== false;
      // Terms carry no fields here: theirs are read, 500 at a time.
      const termIds = [...new Set(urls.flatMap((u) => (u.term ? [u.term.id] : [])))];
      const termFields = new Map<string, Record<string, unknown>>();
      const termCounts = new Map<string, number>();
      // Taxonomies with a least number of entries need the counts (1.6).
      const withCounts = urls.some((u) => u.term && minEntries(config, u.term.taxonomy) > 0);
      for (let i = 0; i < termIds.length; i += 500) {
        const ids = termIds.slice(i, i + 500);
        for (const t of await ctx.terms.find(siteId, {
          ids,
          limit: 500,
          ...(withCounts ? { withCounts: true } : {}),
        })) {
          termFields.set(t.id, t.fields);
          if (t.count !== undefined) termCounts.set(t.id, t.count);
        }
      }
      const termsOn = (await limitsOf(ctx, siteId)).terms;
      return urls
        .filter((url) => {
          if (url.entry && exclude.has(url.entry.id)) return false;
          if (url.term && exclude.has(url.term.id)) return false;
          if (url.term) {
            const least = minEntries(config, url.term.taxonomy);
            const count = termCounts.get(url.term.id);
            if (least > 0 && count !== undefined && count < least) return false;
          }
          const seo = url.term
            ? termSeo(termsOn ? termFields.get(url.term.id) : undefined)
            : entrySeo(url.entry?.fields);
          if (seo.noindex) return false;
          const canonical = seo.canonical?.trim();
          return !canonical || canonical.replace(/\/+$/, '') === url.loc.replace(/\/+$/, '');
        })
        .map((url) => (images ? url : { ...url, images: [] }));
    });

    // ---- WordPress import: Rank Math's SEO of categories and tags ------------------------
    ctx.hooks.filter('import.wxrMeta', (result, { terms, metaValue }) => {
      const values = termSeoFromWxr(terms, metaValue);
      return Object.keys(values).length
        ? { ...result, terms: { ...result.terms, ...mergeTerms(result.terms, values) } }
        : result;
    });

    // ---- robots.txt and llms.txt ------------------------------------------------------
    ctx.hooks.filter('robots.txt', async (base, { siteId, sitemap }) => {
      const config = await configFor(ctx, siteId);
      const custom = text(config, 'robots_txt');
      return moduleOn(config, 'robotsTxt') && custom.trim() ? robotsText(custom, sitemap) : base;
    });

    ctx.routes.public({
      method: 'GET',
      path: '/llms.txt',
      async handler(request) {
        const config = await configFor(ctx, request.siteId);
        if (!moduleOn(config, 'llms') || (await replacedModules(ctx, request.siteId)).llms)
          return { status: 404, body: 'Not Found', contentType: 'text/plain; charset=utf-8' };
        await rememberOrigin(ctx, request.siteId, request.origin);
        const site = await ctx.site(request.siteId);
        const limit = Math.min(Math.max(Number(value(config, 'llms_limit')) || 50, 1), 200);
        const types = lines(text(config, 'llms_types').replace(/,/g, '\n'));
        const sections: LlmsSection[] = [];
        for (const type of types.length ? types : ['page', 'article']) {
          if (typeValue(config, type, 'llms') === false) continue;
          const entries = await ctx.content.find(request.siteId, {
            type,
            locale: site.defaultLocale,
            limit,
          });
          sections.push({
            title: type === 'page' ? 'Pages' : type === 'article' ? 'Posts' : type,
            items: entries
              .filter((e) => !entrySeo(e.fields).noindex)
              .map((e) => ({
                title: e.title,
                url: e.url,
                excerpt: entrySeo(e.fields).description ?? '',
              })),
          });
        }
        return {
          body: llmsText({
            name: site.name,
            summary: text(config, 'llms_summary'),
            origin: request.origin,
            sections,
            extra: text(config, 'llms_extra'),
          }),
          contentType: 'text/plain; charset=utf-8',
          headers: { 'x-robots-tag': 'noindex, nofollow' },
          cacheTags: ['type:page', 'type:article', CACHE_TAG],
        };
      },
    });

    // ---- IndexNow -------------------------------------------------------------------------
    ctx.routes.public({
      method: 'GET',
      path: '/indexnow-key/:key',
      handler: async (request) =>
        (await keyFile(request)) ?? {
          status: 404,
          body: 'Not Found',
          contentType: 'text/plain; charset=utf-8',
        },
    });
    // The key at the root, where IndexNow looks for it (plugin API 1.69).
    ctx.routes.public({
      method: 'GET',
      path: '/:key.txt',
      // A verification file, else any other .txt (robots.txt, ads.txt…) is left to the site.
      handler: async (request) => (await keyFile(request)) ?? (await verifyFile(request, 'txt')),
    });

    // ---- Verification files at the root (google….html, BingSiteAuth.xml) ----------------
    for (const ext of ['html', 'xml'] as const)
      ctx.routes.public({
        method: 'GET',
        path: `/:key.${ext}`,
        // Pages or feeds with the same address are left to the site.
        handler: async (request) => await verifyFile(request, ext),
      });
    async function verifyFile(
      request: { siteId: string; params: Record<string, string> },
      ext: 'html' | 'txt' | 'xml',
    ) {
      const config = await configFor(ctx, request.siteId);
      const file = verificationFile(config.verify_files, `${request.params.key ?? ''}.${ext}`);
      return file
        ? {
            body: file.body,
            contentType: file.contentType,
            headers: {
              'x-robots-tag': 'noindex',
              'content-security-policy': "default-src 'none'; sandbox",
            },
          }
        : null;
    }
    async function keyFile(request: { siteId: string; params: Record<string, string> }) {
      const config = await configFor(ctx, request.siteId);
      const key = text(config, 'indexnow_key');
      return INDEXNOW_KEY.test(key) && request.params.key === key && moduleOn(config, 'indexNow')
        ? {
            body: key,
            contentType: 'text/plain; charset=utf-8',
            headers: { 'x-robots-tag': 'noindex' },
          }
        : null;
    }

    ctx.hooks.on('entry.published', async ({ entry }, { siteId }) => {
      const config = await configFor(ctx, siteId);
      if (!moduleOn(config, 'indexNow') || value(config, 'indexnow_auto') === false) return;
      if (typeValue(config, entry.type, 'indexnow') === false) return;
      const full = await ctx.content.get(siteId, entry.id);
      if (!full || entrySeo(full.fields).noindex) return;
      // The same address at most once every 5 seconds (several saves in a row).
      const key = `${siteId}:${full.url}`;
      if (Date.now() - (lastSent.get(key) ?? 0) < 5000) return;
      lastSent.set(key, Date.now());
      await indexNow(ctx, siteId, [full.url], false);
    });

    // ---- 404 log --------------------------------------------------------------------------
    ctx.hooks.on('request.notFound', async (event, { siteId }) => {
      const config = await configFor(ctx, siteId);
      if (!moduleOn(config, 'monitor404')) return;
      if (NOISE.test(event.path) || excluded(event.path, text(config, 'monitor_exclude'))) return;
      const path = (
        value(config, 'monitor_ignore_query') === false && event.query
          ? `${event.path}?${event.query}`
          : event.path
      ).slice(0, 1000);
      const limit = Math.min(Math.max(Number(value(config, 'monitor_limit')) || 500, 10), 5000);
      await ctx.db.transaction(siteId, async (tx) => {
        await tx
          .insert(notFound)
          .values({ siteId, path, referrer: event.referrer, userAgent: event.userAgent })
          .onConflictDoUpdate({
            target: [notFound.siteId, notFound.path],
            set: {
              hits: sql`${notFound.hits} + 1`,
              lastSeen: new Date(),
              ...(event.referrer ? { referrer: event.referrer } : {}),
              ...(event.userAgent ? { userAgent: event.userAgent } : {}),
            },
          });
        // Over the limit: the addresses not seen for longest go.
        const [{ count } = { count: 0 }] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(notFound)
          .where(eq(notFound.siteId, siteId));
        if (count > limit) {
          const old = await tx
            .select({ id: notFound.id })
            .from(notFound)
            .where(eq(notFound.siteId, siteId))
            .orderBy(notFound.lastSeen)
            .limit(count - limit);
          await tx.delete(notFound).where(
            inArray(
              notFound.id,
              old.map((r) => r.id),
            ),
          );
        }
      });
    });

    // ---- Breadcrumbs block --------------------------------------------------------------
    ctx.blocks.register(
      defineBlock<
        Record<string, never>,
        { crumbs: Crumb[]; separator: string; prefix: string; hideLast: boolean }
      >({
        type: 'vetta/breadcrumbs',
        title: { en: 'Breadcrumbs', it: 'Briciole di pane' },
        description: {
          en: 'Home › Category › This page: where the page sits in the site.',
          it: 'Home › Categoria › Questa pagina: dove si trova la pagina nel sito.',
        },
        icon: 'arrow-right-alt2',
        category: 'widgets',
        async load(_attrs, context) {
          context.tag(CACHE_TAG);
          const config = await configFor(ctx, context.siteId);
          const separator = text(config, 'breadcrumbs_separator') || '›';
          const prefix = text(config, 'breadcrumbs_prefix');
          const hideLast = flag(config, 'breadcrumbs_hide_title');
          if (!context.entry) return { crumbs: [], separator, prefix, hideLast };
          const entry = await ctx.content.get(context.siteId, context.entry.id);
          if (!entry) return { crumbs: [], separator, prefix, hideLast };
          const page = context.entry as unknown as {
            terms?: Record<string, { name: string; url: string }[]>;
          };
          const crumbs = await trail(ctx, context.siteId, config, {
            id: entry.id,
            type: entry.type,
            title: entry.title,
            url: entry.url,
            locale: entry.locale,
            ...(page.terms ? { terms: page.terms } : {}),
            crumbTitle: entrySeo(entry.fields).breadcrumbTitle ?? null,
          });
          return { crumbs, separator, prefix, hideLast };
        },
        render({ data, context }) {
          if (!data || data.crumbs.length < 2) return null;
          const it = context.locale.toLowerCase().startsWith('it');
          const crumbs = data.hideLast ? data.crumbs.slice(0, -1) : data.crumbs;
          return (
            <nav className="vetta-breadcrumbs" aria-label={it ? 'Briciole di pane' : 'Breadcrumbs'}>
              <style>
                {'.vetta-breadcrumbs ol{display:flex;flex-wrap:wrap;gap:.35rem;list-style:none;margin:0 0 1rem;padding:0;font-size:.9em}' +
                  '.vetta-breadcrumbs li+li::before{content:attr(data-sep);margin-right:.35rem;opacity:.6}' +
                  '.vetta-breadcrumbs [aria-current]{opacity:.75}'}
              </style>
              <ol>
                {data.prefix && <li>{data.prefix}</li>}
                {crumbs.map((crumb, i) =>
                  i === data.crumbs.length - 1 ? (
                    <li key={crumb.url} data-sep={data.separator} aria-current="page">
                      {crumb.title}
                    </li>
                  ) : (
                    <li key={crumb.url} data-sep={data.separator}>
                      <a href={crumb.url} title={crumb.fullTitle ?? crumb.title}>
                        {crumb.title}
                      </a>
                    </li>
                  ),
                )}
              </ol>
            </nav>
          );
        },
      }),
    );

    // ---- Admin endpoints ---------------------------------------------------------------
    ctx.routes.api({
      method: 'GET',
      path: '/config',
      capability: 'manage_vetta',
      async handler(request) {
        await rememberOrigin(ctx, request.siteId, request.origin);
        // The settings show a valid IndexNow key, made now when missing.
        await indexNowKey(ctx, request.siteId, await configFor(ctx, request.siteId));
        replacedCache.delete(request.siteId);
        return {
          body: {
            config: await configFor(ctx, request.siteId),
            limits: await limitsOf(ctx, request.siteId),
            origin: request.origin,
            replaced: await replacedModules(ctx, request.siteId),
          },
        };
      },
    });

    ctx.routes.api({
      method: 'PUT',
      path: '/config',
      capability: 'manage_vetta',
      async handler(request) {
        const input = (request.body as { config?: unknown } | null)?.config;
        // A verification file that cannot be kept is refused with its reason, never lost.
        const problem = verifyFilesProblem(
          input && typeof input === 'object'
            ? (input as Record<string, unknown>).verify_files
            : undefined,
        );
        if (problem) return { status: 400, body: { error: problem } };
        const next = sanitizeConfig(input);
        // IndexNow needs a key: one is made when the module is on and none is set.
        if (!INDEXNOW_KEY.test(text(next, 'indexnow_key')) && next.module_indexNow !== false)
          next.indexnow_key = randomBytes(16).toString('hex');
        await ctx.storage.set(request.siteId, 'config', next);
        configs.delete(request.siteId);
        await ctx.cache.invalidate(request.siteId, ['site', CACHE_TAG]);
        return { body: { config: await configFor(ctx, request.siteId) } };
      },
    });

    // What the editor's analysis needs to preview titles: templates, separator, modules (nothing secret).
    ctx.routes.api({
      method: 'GET',
      path: '/editor-config',
      capability: 'edit_entries',
      async handler(request) {
        const config = await configFor(ctx, request.siteId);
        const site = await ctx.site(request.siteId);
        const shown = Object.fromEntries(
          Object.entries(config).filter(
            ([k]) =>
              k === 'separator' ||
              k.startsWith('module_') ||
              /^pt_[a-z0-9_]+_(title|description)$/.test(k) ||
              k === 'home_title',
          ),
        );
        return {
          body: { config: shown, siteName: site.name, limits: await limitsOf(ctx, request.siteId) },
        };
      },
    });

    // The main keyword used elsewhere already (the analysis tells the editor).
    // The column of the lists of entries (#80): what each entry sets of its search snippet.
    ctx.routes.api({
      method: 'GET',
      path: '/seo-status',
      capability: 'edit_entries',
      async handler(request) {
        const ids = String(request.query.ids ?? '')
          .split(',')
          .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
          .slice(0, 200);
        if (!ids.length) return { body: {} };
        const entries = await ctx.content.find(request.siteId, { ids, status: 'any', limit: 200 });
        return { body: Object.fromEntries(entries.map((e) => [e.id, seoStatus(e.fields)])) };
      },
    });

    ctx.routes.api({
      method: 'GET',
      path: '/keyword-used',
      capability: 'edit_entries',
      async handler(request) {
        const keyword = String(request.query.keyword ?? '')
          .trim()
          .toLowerCase();
        const id = String(request.query.id ?? '');
        if (!keyword) return { body: null };
        const entries = await ctx.content.find(request.siteId, {
          limit: 200,
          ...(request.query.locale ? { locale: String(request.query.locale) } : {}),
        });
        const found = entries.find(
          (e) => e.id !== id && keywordsOf(entrySeo(e.fields))[0]?.toLowerCase() === keyword,
        );
        return { body: found ? { title: found.title, url: found.url } : null };
      },
    });

    ctx.routes.api({
      method: 'GET',
      path: '/not-found',
      capability: 'manage_vetta',
      async handler(request) {
        const rows = await ctx.db.transaction(request.siteId, (tx) =>
          tx
            .select()
            .from(notFound)
            .where(eq(notFound.siteId, request.siteId))
            .orderBy(desc(notFound.lastSeen))
            .limit(500),
        );
        return { body: rows };
      },
    });

    ctx.routes.api({
      method: 'DELETE',
      path: '/not-found',
      capability: 'manage_vetta',
      async handler(request) {
        const ids = Array.isArray((request.body as { ids?: unknown } | null)?.ids)
          ? ((request.body as { ids: unknown[] }).ids.filter(
              (i) => typeof i === 'string' && /^[0-9a-f-]{36}$/.test(i),
            ) as string[])
          : null;
        await ctx.db.transaction(request.siteId, (tx) =>
          tx
            .delete(notFound)
            .where(
              ids
                ? and(eq(notFound.siteId, request.siteId), inArray(notFound.id, ids))
                : eq(notFound.siteId, request.siteId),
            ),
        );
        return { body: { ok: true } };
      },
    });

    ctx.routes.api({
      method: 'GET',
      path: '/indexnow',
      capability: 'manage_vetta',
      async handler(request) {
        const rows = await ctx.db.transaction(request.siteId, (tx) =>
          tx
            .select()
            .from(indexnowLog)
            .where(eq(indexnowLog.siteId, request.siteId))
            .orderBy(desc(indexnowLog.createdAt))
            .limit(100),
        );
        return { body: rows };
      },
    });

    ctx.routes.api({
      method: 'POST',
      path: '/indexnow',
      capability: 'manage_vetta',
      async handler(request) {
        await rememberOrigin(ctx, request.siteId, request.origin);
        const urls = String((request.body as { urls?: unknown } | null)?.urls ?? '')
          .split(/\s+/)
          .map((u) => u.trim())
          .filter((u) => /^(https?:\/\/|\/)[^\s"'<>]*$/.test(u))
          .slice(0, 1000);
        if (urls.length === 0)
          return { status: 400, body: { error: 'Write one or more addresses of this site.' } };
        return { body: await indexNow(ctx, request.siteId, urls, true) };
      },
    });

    // Old IndexNow rows go after 30 days anyway.
    ctx.schedule.every('vetta-cleanup', 24 * 60, async (siteId) => {
      await ctx.db.transaction(siteId, (tx) =>
        tx
          .delete(indexnowLog)
          .where(
            and(
              eq(indexnowLog.siteId, siteId),
              lt(indexnowLog.createdAt, new Date(Date.now() - 30 * 86_400_000)),
            ),
          ),
      );
    });
  },
  // A site switching Vetta on keeps the features of Pro only if it had them
  // before (settings saved by a Vetta older than 2.0, then switched off).
  async onActivate(site, ctx) {
    if (Array.isArray(await ctx.storage.get(site.id, 'kept'))) return;
    const config = (await ctx.storage.get(site.id, 'config')) as Config | null;
    await ctx.storage.set(site.id, 'kept', config ? keptFeatures(config) : []);
    configs.delete(site.id);
  },
});
