/**
 * DarCalend on a site imported from The Events Calendar (core 0.147, plugin
 * API 1.87): the events and venues are imported before the plugin is active,
 * so they have no dates; the export read again gives them theirs
 * (`refreshFields`), the plugin's table follows, and the event's page shows
 * the date badge and the details. An event without dates shows none.
 */
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlugin, installPlugin } from '@cleitext/cli';
import { htmlToCxd } from '@cleitext/blocks/html';
import type { DatabaseClient } from '@cleitext/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MediaService } from '../src/media/media.service.js';
import { PluginServicesProvider } from '../src/plugins/plugin-services.service.js';
import { PageCacheService } from '../src/public/page-cache.service.js';
import { importDocument } from '../src/transfer/importer.js';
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

let app: NestFastifyApplication;
let owner: DatabaseClient;
let site: SeededSite;
let admin: TestClient;
let visitor: TestClient;
let adminId = '';

const SOURCE = 'https://festa.example.com';
const doc = {
  format: 'cleitext-transfer',
  version: 1,
  source: { kind: 'wordpress', url: SOURCE, exportedAt: '2026-12-25T10:00:00Z' },
  contentTypes: [
    {
      slug: 'tribe_events',
      name: { it: 'Eventi' },
      hierarchical: false,
      permalink: '/event/{slug}',
    },
    {
      slug: 'tribe_venue',
      name: { it: 'Luoghi' },
      hierarchical: false,
      permalink: '/luogo/{slug}',
    },
  ],
  entries: [
    { id: 30, type: 'tribe_events', slug: 'teatro-in-piazza', title: 'Teatro in piazza' },
    { id: 31, type: 'tribe_events', slug: 'auguri', title: 'Auguri' },
    { id: 40, type: 'tribe_venue', slug: 'teatro-comunale', title: 'Teatro comunale' },
  ].map((e) => ({
    ref: `post:${e.id}`,
    type: e.type,
    locale: 'it',
    slug: e.slug,
    title: e.title,
    status: 'published',
    publishedAt: '2026-03-28T08:00:00Z',
    document: htmlToCxd(`<p>${e.title}</p>`),
  })),
};

const meta = (id: number, type: string, values: Record<string, string>) => ({
  ref: `post:${id}`,
  id,
  type,
  status: 'publish',
  name: '',
  title: '',
  content: '',
  excerpt: '',
  parent: 0,
  menuOrder: 0,
  imported: true,
  meta: values,
});

beforeAll(async () => {
  owner = ownerDatabase();
  const pluginsPath = await mkdtemp(join(tmpdir(), 'cleitext-plugins-'));
  await buildPlugin(join(pluginsRoot, 'darcalend'));
  const source = join(pluginsPath, 'src-darcalend');
  await cp(join(pluginsRoot, 'darcalend'), source, {
    recursive: true,
    filter: (file) => !file.includes('node_modules') && !file.includes('.build-lock'),
  });
  await installPlugin(owner.db, {
    source,
    pluginsPath,
    appRole: new URL(inject('appUrl')).username,
  });
  // A page builder's loop, in small: another plugin's block for each item (core 0.147.1).
  const kit = join(await mkdtemp(join(tmpdir(), 'loop-kit-src-')), 'loop-kit');
  await cp(fileURLToPath(new URL('./fixtures/loop-kit', import.meta.url)), kit, {
    recursive: true,
  });
  await buildPlugin(kit);
  await installPlugin(owner.db, {
    source: kit,
    pluginsPath,
    appRole: new URL(inject('appUrl')).username,
  });
  app = await startTestApp({ pluginsPath });
  site = await seedSite(owner, 'darcalend', { locale: 'it' });
  const seeded = await seedUser(owner, {
    email: 'admin@darcalend.test',
    password: PASSWORD,
    site,
    role: 'administrator',
  });
  adminId = seeded;
  admin = new TestClient(app, site.host, '10.63.0.1');
  await admin.login('admin@darcalend.test', PASSWORD);
  visitor = new TestClient(app, site.host, '10.63.0.2');
  // Imported first, with the plugin not active yet.
  await importDocument(doc, {
    db: owner.db,
    siteId: site.id,
    asUserId: adminId,
    media: app.get(MediaService),
    cache: app.get(PageCacheService),
    readFile: () => Promise.reject(new Error('no files')),
  });
  const activated = await admin.post('/api/v1/plugins/darcalend/activate');
  expect(activated.statusCode, activated.body).toBe(200);
  const kitOn = await admin.post('/api/v1/plugins/loop-kit/activate');
  expect(kitOn.statusCode, kitOn.body).toBe(200);
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

describe('DarCalend on an imported site', () => {
  it('gives imported events their dates from the export, then shows them', async () => {
    const before = await visitor.get('/event/teatro-in-piazza');
    expect(before.statusCode).toBe(200);
    expect(before.body).not.toContain('dc-badge__day');

    const wxrMeta = {
      items: [
        meta(30, 'tribe_events', {
          _EventStartDate: '2026-04-10 21:00:00',
          _EventEndDate: '2026-04-10 23:00:00',
          _EventVenueID: '40',
        }),
        meta(40, 'tribe_venue', { _VenueAddress: 'Piazza Grande 1', _VenueCity: 'Savona' }),
      ],
      terms: [],
    };
    const services = app.get(PluginServicesProvider);
    const dry = await services.refreshFields(site.id, doc, {
      userId: adminId,
      wxrMeta,
      dryRun: true,
    });
    expect(dry.changed.map((c) => c.ref).sort()).toEqual(['post:30', 'post:40']);

    const real = await services.refreshFields(site.id, doc, { userId: adminId, wxrMeta });
    expect(real.changed).toHaveLength(2);

    const page = await visitor.get('/event/teatro-in-piazza');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('dc-badge__day');
    expect(page.body).toMatch(/>\s*10\s*</);
    expect(page.body).toMatch(/APR/i);
    expect(page.body).toContain('Teatro comunale');
    expect(page.body).toContain('"@type":"Event"');

    // An event with no dates: no badge, never the publish date instead.
    const none = await visitor.get('/event/auguri');
    expect(none.statusCode).toBe(200);
    expect(none.body).not.toContain('dc-badge__day');

    // The plugin's table followed: its service orders the event.
    const ids = await services.findEntries(site.id, { status: 'any', limit: 50 });
    const event = ids.find((e) => e.slug === 'teatro-in-piazza')!;
    const ics = await visitor.get(`/darcalend/${event.id}.ics`);
    expect(ics.statusCode).toBe(200);
    expect(ics.body).toContain('BEGIN:VEVENT');
  });

  it('draws the badge of each item of a loop on another page (core 0.147.1)', async () => {
    const services = app.get(PluginServicesProvider);
    const all = await services.findEntries(site.id, { status: 'any', limit: 50 });
    const event = all.find((e) => e.slug === 'teatro-in-piazza')!;
    const created = await admin.post('/api/v1/entries', {
      type: 'page',
      title: 'News ed eventi',
      document: {
        schema: 1,
        blocks: [{ id: 'loop1', type: 'loop-kit/item', v: 1, attrs: { entry: event.id } }],
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const published = await admin.post(`/api/v1/entries/${created.json().id}/publish`);
    expect(published.statusCode, published.body).toBe(200);
    const page = await visitor.get(`/${published.json().slug as string}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toMatch(/loop-kit-item[^]*dc-badge__day[^>]*>10</);
  });
});
