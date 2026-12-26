/**
 * Setax (paid plugin of the private catalog, next to this checkout): a site
 * of Setax 1.x (the filter in the block's attributes) shows the same after
 * the update, also once its filter is saved in Setax's page; a filter of
 * three dimensions (type, brand, town) crossed, each choice with results a
 * page of its own for search engines, the sitemap capped; a choice of two
 * or more dimensions with one result points to that page (2.2.0); a site of
 * more than 200 pages, the oldest still in the head and the sitemap (2.2.0).
 * Skipped when the private catalog is not there.
 */
import { existsSync } from 'node:fs';
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlugin, installPlugin } from '@cleitext/cli';
import { settings, withSiteContext, type DatabaseClient } from '@cleitext/db';
import { licenseStorageKey } from '@cleitext/shared';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  ownerDatabase,
  seedSite,
  seedUser,
  startTestApp,
  TestClient,
  type SeededSite,
} from './helpers.js';

const PASSWORD = 'correct horse battery staple';
const pluginsRoot = fileURLToPath(new URL('../../../plugins', import.meta.url));
const setaxDir = fileURLToPath(
  new URL('../../../../cleitext-catalog-private/plugins/setax', import.meta.url),
);

let app: NestFastifyApplication;
let owner: DatabaseClient;
let site: SeededSite;
let admin: TestClient;
let visitor: TestClient;

async function install(from: string, pluginsPath: string) {
  const source = join(await mkdtemp(join(tmpdir(), 'plugin-src-')), from.split('/').pop()!);
  await cp(from, source, {
    recursive: true,
    filter: (file) => !file.includes('node_modules') && !file.includes('.build-lock'),
  });
  await buildPlugin(source);
  await installPlugin(owner.db, {
    source,
    pluginsPath,
    appRole: new URL(inject('appUrl')).username,
  });
}

const ld = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1]!) as Record<string, unknown>,
  );

/** What search engines read of a page: title, H1, robots, canonical, structured data. */
const seoOf = (html: string) => ({
  title: /<title>(.*?)<\/title>/.exec(html)?.[1],
  h1: /<h1[^>]*>(.*?)<\/h1>/.exec(html)?.[1],
  robots: /<meta name="robots" content="([^"]*)"/.exec(html)?.[1],
  description: /<meta name="description" content="([^"]*)"/.exec(html)?.[1],
  canonical: /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1],
  ld: ld(html),
  block: /<div class="setax">.*?<\/form>/.exec(html)?.[0],
  index: /<nav class="setax-index".*?<\/nav>/.exec(html)?.[0],
  results: /<section class="setax-results".*?<\/section>/.exec(html)?.[0],
});

const LEGACY_ADDRESSES = [
  '/zone',
  '/zone?tipo=lavatrici&comune=albenga',
  '/zone?comune=albenga&tipo=lavatrici',
  '/zone?tipo=lavatrici',
  '/zone?comune=cairo-montenotte',
  '/zone?tipo=frigoriferi-a-incasso&comune=cairo-montenotte',
  '/zone?tipo=xxx&comune=albenga',
];

describe.skipIf(!existsSync(setaxDir))('Setax 2', () => {
  beforeAll(async () => {
    owner = ownerDatabase();
    const pluginsPath = await mkdtemp(join(tmpdir(), 'cleitext-plugins-'));
    await install(setaxDir, pluginsPath);
    await install(join(pluginsRoot, 'seo'), pluginsPath);
    app = await startTestApp({ pluginsPath });
    site = await seedSite(owner, 'setax', { locale: 'it' });
    await seedUser(owner, {
      email: 'admin@setax.test',
      password: PASSWORD,
      site,
      role: 'administrator',
    });
    // A license for the site, as after an activation.
    await withSiteContext(owner.db, site.id, (tx) =>
      tx.insert(settings).values({
        siteId: site.id,
        namespace: 'licenses',
        key: licenseStorageKey('plugin', 'setax'),
        value: {
          key: 'local',
          activation: 'local',
          server: 'https://cleitext.com/api/v1/ext/store/v1',
          keyHint: 'LOCAL',
          activatedAt: new Date().toISOString(),
          updatesUntil: null,
          seats: { used: 1, total: 1 },
          renewUrl: null,
        },
      }),
    );
    admin = new TestClient(app, site.host, '10.44.0.1');
    await admin.login('admin@setax.test', PASSWORD);
    visitor = new TestClient(app, site.host, '10.44.0.2');
    for (const slug of ['setax', 'seo']) {
      const on = await admin.post(`/api/v1/plugins/${slug}/activate`);
      expect(on.statusCode, on.body).toBe(200);
    }

    // As imported: a taxonomy of the theme on pages, the brands, and the place field.
    for (const [slug, name] of [
      ['elettrodomestici', 'Elettrodomestici'],
      ['marche', 'Marche'],
    ]) {
      const made = await admin.post('/api/v1/taxonomies', {
        slug,
        name: { it: name },
        contentTypes: ['page'],
      });
      expect(made.statusCode, made.body).toBe(201);
    }
    const term = async (taxonomy: string, name: string) =>
      (await admin.post(`/api/v1/taxonomies/${taxonomy}/terms`, { name })).json() as {
        id: string;
      };
    const aeg = await term('marche', 'Aeg');
    const bosch = await term('marche', 'Bosch');
    const lavatrici = await term('elettrodomestici', 'Lavatrici');
    const frigo = await term('elettrodomestici', 'Frigoriferi a incasso');
    const page = async (title: string, types: string[], brands: string[], place: string) => {
      const created = (await admin.post('/api/v1/entries', { type: 'page', title })).json();
      const saved = await admin.request('PATCH', `/api/v1/entries/${created.id}`, {
        terms: { marche: brands, elettrodomestici: types },
        fields: { setax: { place } },
      });
      expect(saved.statusCode, saved.body).toBe(200);
      await admin.post(`/api/v1/entries/${created.id}/publish`);
    };
    await page('Riparazione lavatrici Albenga', [lavatrici.id], [aeg.id], 'Albenga');
    await page('Riparazione lavatrici Bosch Albenga', [lavatrici.id], [bosch.id], 'Albenga');
    await page('Riparazione frigoriferi Albenga', [frigo.id], [aeg.id], 'Albenga');
    await page(
      'Riparazione lavatrici Cairo Montenotte',
      [lavatrici.id],
      [aeg.id],
      'Cairo Montenotte',
    );
    const filterPage = async (title: string, slug: string, attrs: Record<string, unknown>) => {
      const made = (
        await admin.post('/api/v1/entries', {
          type: 'page',
          title,
          slug,
          document: { schema: 1, blocks: [{ id: 'f1', type: 'setax/filter', v: 1, attrs }] },
        })
      ).json();
      await admin.post(`/api/v1/entries/${made.id}/publish`);
    };
    // A block of Setax 1.x, as on the sites that used it.
    await filterPage('Tipo e Zone', 'zone', { taxonomy: 'elettrodomestici', paramPlace: 'comune' });
    // A block naming a filter of three dimensions, saved later in Setax's page.
    await filterPage('Marche e zone', 'marche-e-zone', { filter: 'elettro' });
  });

  afterAll(async () => {
    await app?.close();
    await owner?.close();
  });

  describe('a block of Setax 1.x', () => {
    it('shows the form and links to every choice with results on its page', async () => {
      const page = await visitor.get('/zone');
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain('name="tipo"');
      expect(page.body).toContain('<option value="lavatrici">Lavatrici</option>');
      expect(page.body).toContain('<option value="cairo-montenotte">Cairo Montenotte</option>');
      expect(page.body).toContain('href="/zone?tipo=lavatrici&amp;comune=albenga"');
      expect(page.body).not.toContain('noindex');
    });

    it('gives each choice with results its own title, description, canonical address and data', async () => {
      const page = await visitor.get('/zone?tipo=lavatrici&comune=albenga');
      expect(page.statusCode).toBe(200);
      const html = page.body;
      expect(html).toContain('<h2 class="setax-heading">Lavatrici ad Albenga</h2>');
      expect(html).toContain('Riparazione lavatrici Albenga');
      expect(html).not.toContain('>Riparazione frigoriferi Albenga<');
      expect(html).toMatch(/<title>Lavatrici ad Albenga/);
      // One graph (the SEO plugin's): its page is the choice, with one breadcrumb ending in it.
      const nodes = ld(html).flatMap((b) => (b['@graph'] as Record<string, unknown>[]) ?? [b]);
      const crumbs = nodes.filter((n) => n['@type'] === 'BreadcrumbList');
      expect(crumbs).toHaveLength(1);
      const choiceUrl = 'http://setax.test/zone?tipo=lavatrici&comune=albenga';
      const webPage = nodes.find((n) => n['@type'] === 'WebPage');
      expect(webPage).toMatchObject({ '@id': choiceUrl, url: choiceUrl });
      expect(String(webPage!.name)).toMatch(/^Lavatrici ad Albenga/);
      const steps = crumbs[0]!.itemListElement as { name: string; item?: string }[];
      expect(steps.at(-1)).toMatchObject({ name: 'Lavatrici ad Albenga' });
      expect(steps.at(-2)).toMatchObject({ name: 'Tipo e Zone', item: 'http://setax.test/zone' });
      // The page's own heading names the choice too (plugin API 1.65).
      expect(html).toMatch(/<h1[^>]*>Lavatrici ad Albenga<\/h1>/);
      expect((await visitor.get('/zone')).body).toMatch(/<h1[^>]*>Tipo e Zone<\/h1>/);
      expect((await visitor.get('/zone?tipo=xxx&comune=albenga')).body).toMatch(
        /<h1[^>]*>Tipo e Zone<\/h1>/,
      );
      expect(html).toContain(
        '<link rel="canonical" href="http://setax.test/zone?tipo=lavatrici&amp;comune=albenga"',
      );
      expect(html).toContain('"@type":"ItemList"');
      expect(html).not.toContain('noindex');
      // The same choice in another order: the canonical address is one.
      expect((await visitor.get('/zone?comune=albenga&tipo=lavatrici')).body).toContain(
        'href="http://setax.test/zone?tipo=lavatrici&amp;comune=albenga"',
      );
    });

    it('keeps choices without results out of search', async () => {
      const page = await visitor.get('/zone?tipo=frigoriferi-a-incasso&comune=cairo-montenotte');
      expect(page.body).toContain('Nessun risultato trovato.');
      expect(page.body).toMatch(/<meta name="robots" content="noindex, follow"/);
      expect((await visitor.get('/zone?tipo=sconosciuto')).body).toMatch(/noindex, follow/);
      expect((await visitor.get('/zone?tipo=xxx&comune=albenga')).body).toMatch(
        /<meta name="robots" content="noindex, follow"/,
      );
    });

    it('describes each page with a place as a service in its town, by the business', async () => {
      const service = (html: string) => ld(html).find((d) => d['@type'] === 'Service');
      const before = service((await visitor.get('/riparazione-lavatrici-albenga')).body);
      expect(before).toMatchObject({
        '@type': 'Service',
        name: 'Riparazione lavatrici Albenga',
        serviceType: 'Lavatrici',
        areaServed: { '@type': 'City', name: 'Albenga' },
      });
      const seo = await admin.request('PUT', '/api/v1/ext/seo/config', {
        representation: {
          kind: 'organization',
          name: 'Assistenza',
          businessType: 'HomeAndConstructionBusiness',
        },
      });
      expect(seo.statusCode).toBe(200);
      const after = service((await visitor.get('/riparazione-lavatrici-albenga')).body);
      expect(after?.provider).toEqual({ '@id': 'http://setax.test/#organization' });
      await admin.request('PUT', '/api/v1/ext/seo/config', {});
      expect(service((await visitor.get('/zone')).body)).toBeUndefined();
    });

    it('lists the choices with results in the sitemap', async () => {
      const sitemap = (await visitor.get('/sitemap-page-it.xml')).body;
      expect(sitemap).toContain(
        '<loc>http://setax.test/zone?tipo=lavatrici&amp;comune=albenga</loc>',
      );
      expect(sitemap).toContain('<loc>http://setax.test/zone?comune=cairo-montenotte</loc>');
      expect(sitemap).not.toContain('tipo=frigoriferi-a-incasso&amp;comune=cairo-montenotte');
    });
  });

  describe("Setax's page", () => {
    let before: Record<string, unknown>;
    let sitemapBefore: string[];
    const zoneUrls = (xml: string) =>
      [...xml.matchAll(/<loc>(http:\/\/setax\.test\/zone[^<]*)<\/loc>/g)].map((m) => m[1]!);

    it('starts from the filter of the Setax 1.x block, not saved yet', async () => {
      before = Object.fromEntries(
        await Promise.all(
          LEGACY_ADDRESSES.map(async (a) => [a, seoOf((await visitor.get(a)).body)] as const),
        ),
      );
      sitemapBefore = zoneUrls((await visitor.get('/sitemap-page-it.xml')).body);
      expect(sitemapBefore.length).toBeGreaterThan(4);
      const got = await admin.get('/api/v1/ext/setax/filters');
      expect(got.statusCode, got.body).toBe(200);
      const { filters, derived } = got.json();
      expect(derived).toBe(true);
      expect(filters).toHaveLength(1);
      expect(filters[0]).toMatchObject({
        id: 'default',
        dimensions: [
          { source: 'taxonomy', taxonomy: 'elettrodomestici', param: 'tipo' },
          { source: 'place', param: 'comune' },
        ],
      });
      expect((await visitor.get('/api/v1/ext/setax/filters')).statusCode).toBe(401);
    });

    it('refuses filters that cannot work', async () => {
      const bad = await admin.request('PUT', '/api/v1/ext/setax/filters', {
        filters: [{ id: 'x', dimensions: [{ param: 'tipo' }, { param: 'tipo' }] }],
      });
      expect(bad.statusCode).toBe(400);
      expect(bad.json().detail).toContain('«tipo» is used twice');
    });

    it('saves the filters; the Setax 1.x block keeps every address, title and sitemap entry', async () => {
      const { filters } = (await admin.get('/api/v1/ext/setax/filters')).json();
      const saved = await admin.request('PUT', '/api/v1/ext/setax/filters', {
        filters: [
          ...filters,
          {
            id: 'elettro',
            name: 'Elettrodomestici, marche e comuni',
            dimensions: [
              { source: 'taxonomy', taxonomy: 'elettrodomestici', param: 'tipo', label: 'Tipo' },
              { source: 'taxonomy', taxonomy: 'marche', param: 'marca', label: 'Marca' },
              { source: 'place', param: 'comune', label: 'Comune', required: true },
            ],
            titles: ['{tipo}[ {marca}][ a {comune}]', 'Assistenza[ {marca}][ a {comune}]'],
            descriptions: ['{tipo}[ {marca}][ a {comune}]: {n} risultati.'],
            maxUrls: 3,
          },
        ],
      });
      expect(saved.statusCode, saved.body).toBe(200);
      expect((await admin.get('/api/v1/ext/setax/filters')).json().derived).toBe(false);
      for (const address of LEGACY_ADDRESSES)
        expect(seoOf((await visitor.get(address)).body), address).toEqual(before[address]);
      expect(zoneUrls((await visitor.get('/sitemap-page-it.xml')).body)).toEqual(sitemapBefore);
    });

    it('crosses three dimensions, each choice with results a page of its own', async () => {
      const page = await visitor.get('/marche-e-zone?comune=albenga&marca=bosch&tipo=lavatrici');
      expect(page.statusCode).toBe(200);
      const seo = seoOf(page.body);
      expect(seo.title).toMatch(/^Lavatrici Bosch ad Albenga/);
      expect(seo.h1).toBe('Lavatrici Bosch ad Albenga');
      // One result for three dimensions: that page is the one for search engines (2.2.0).
      expect(seo.canonical).toBe('http://setax.test/riparazione-lavatrici-bosch-albenga');
      expect(seo.description).toBe('Lavatrici Bosch ad Albenga: 1 risultato.');
      expect(seo.results).toContain('Riparazione lavatrici Bosch Albenga');
      expect(seo.results).not.toContain('>Riparazione lavatrici Albenga<');
      expect(seo.robots).not.toMatch(/noindex/);
      expect(page.body).toContain('<select name="comune" required="">');
      // Without the required town: not a page of its own.
      const partial = seoOf((await visitor.get('/marche-e-zone?tipo=lavatrici&marca=aeg')).body);
      expect(partial.robots).toBe('noindex, follow');
      const none = seoOf(
        (await visitor.get('/marche-e-zone?tipo=frigoriferi-a-incasso&marca=bosch&comune=albenga'))
          .body,
      );
      expect(none.robots).toBe('noindex, follow');
      expect(
        seoOf((await visitor.get('/marche-e-zone?marca=aeg&comune=cairo-montenotte')).body).title,
      ).toMatch(/^Assistenza Aeg a Cairo Montenotte/);
    });

    it('lists at most the maximum of choices in the sitemap', async () => {
      const sitemap = (await visitor.get('/sitemap-page-it.xml')).body;
      const urls = [
        ...sitemap.matchAll(/<loc>(http:\/\/setax\.test\/marche-e-zone\?[^<]*)<\/loc>/g),
      ].map((m) => m[1]!);
      // Not the choices of two or more dimensions with one result (2.2.0).
      expect(urls).toEqual([
        'http://setax.test/marche-e-zone?tipo=lavatrici&amp;comune=albenga',
        'http://setax.test/marche-e-zone?marca=aeg&amp;comune=albenga',
        'http://setax.test/marche-e-zone?comune=albenga',
      ]);
    });

    it('keeps a choice with one result out of search, when the filter says so', async () => {
      const { filters } = (await admin.get('/api/v1/ext/setax/filters')).json();
      expect(filters.map((f: { single: string }) => f.single)).toEqual(['canonical', 'canonical']);
      const saved = await admin.request('PUT', '/api/v1/ext/setax/filters', {
        filters: filters.map((f: { id: string }) =>
          f.id === 'elettro' ? { ...f, single: 'noindex' } : f,
        ),
      });
      expect(saved.statusCode, saved.body).toBe(200);
      const seo = seoOf(
        (await visitor.get('/marche-e-zone?comune=albenga&marca=bosch&tipo=lavatrici')).body,
      );
      expect(seo.robots).toBe('noindex, follow');
      expect(seo.canonical).toBe(
        'http://setax.test/marche-e-zone?tipo=lavatrici&amp;marca=bosch&amp;comune=albenga',
      );
      // One dimension chosen (the town is required here, so the town alone): a page of its own.
      expect(
        seoOf((await visitor.get('/marche-e-zone?comune=cairo-montenotte')).body).robots,
      ).not.toMatch(/noindex/);
    });
  });

  describe('a site of more than 200 pages', () => {
    const TOWNS = 230;
    it('keeps the towns of the oldest pages in the head and the sitemap, the two agreeing', async () => {
      const taxonomy = (await admin.get('/api/v1/taxonomies/elettrodomestici/terms')).json() as
        { id: string; slug: string }[] | { items: { id: string; slug: string }[] };
      const terms = Array.isArray(taxonomy) ? taxonomy : taxonomy.items;
      const lavatrici = terms.find((t) => t.slug === 'lavatrici')!;
      // 230 newer pages: the pages of Albenga and Cairo Montenotte are now beyond the newest 200.
      for (let start = 0; start < TOWNS; start += 10) {
        await Promise.all(
          Array.from({ length: Math.min(10, TOWNS - start) }, async (_, k) => {
            const i = start + k;
            const created = (
              await admin.post('/api/v1/entries', {
                type: 'page',
                title: `Riparazione lavatrici Paese ${i}`,
              })
            ).json();
            const saved = await admin.request('PATCH', `/api/v1/entries/${created.id}`, {
              terms: { elettrodomestici: [lavatrici.id] },
              fields: { setax: { place: `Paese ${i}` } },
            });
            expect(saved.statusCode, saved.body).toBe(200);
            await admin.post(`/api/v1/entries/${created.id}/publish`);
          }),
        );
      }
      const sitemap = (await visitor.get('/sitemap-page-it.xml')).body;
      const listed = new Set(
        [...sitemap.matchAll(/<loc>(http:\/\/setax\.test\/zone\?[^<]*)<\/loc>/g)].map((m) => m[1]!),
      );
      for (const town of ['albenga', 'cairo-montenotte', 'paese-0', 'paese-229']) {
        const address = `/zone?comune=${town}`;
        expect(listed.has(`http://setax.test${address}`), town).toBe(true);
        const seo = seoOf((await visitor.get(address)).body);
        expect(seo.robots, town).not.toMatch(/noindex/);
        expect(seo.canonical, town).toBe(`http://setax.test${address}`);
      }
      // A town with one page of a type: that page, out of the sitemap.
      const one = seoOf((await visitor.get('/zone?tipo=lavatrici&comune=paese-7')).body);
      expect(one.canonical).toBe('http://setax.test/riparazione-lavatrici-paese-7');
      expect(listed.has('http://setax.test/zone?tipo=lavatrici&amp;comune=paese-7')).toBe(false);
      expect(listed.has('http://setax.test/zone?tipo=lavatrici&amp;comune=albenga')).toBe(true);
      // The block lists them all too.
      const page = (await visitor.get('/zone?comune=albenga')).body;
      expect(page).toContain('Riparazione lavatrici Albenga');
      expect(page).toContain('<option value="paese-229">Paese 229</option>');
    }, 120_000);
  });
});
