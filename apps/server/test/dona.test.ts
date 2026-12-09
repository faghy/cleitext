/**
 * The Dona plugin (shipped on its own): a donations box with PayPal,
 * Liberapay and other services, bank transfer and 5×1000, as a block and
 * under the posts.
 */
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlugin, installPlugin } from '@cleitext/cli';
import type { DatabaseClient } from '@cleitext/db';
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

let app: NestFastifyApplication;
let owner: DatabaseClient;
let site: SeededSite;
let admin: TestClient;
let visitor: TestClient;
let postPath = '';
let pageSlug = '';

const settings = async (values: Record<string, unknown>) => {
  const saved = await admin.request('PATCH', '/api/v1/plugins/dona/settings', values);
  expect(saved.statusCode, saved.body).toBe(200);
};

const publish = async (type: string, title: string, slug: string, blocks: unknown[]) => {
  const created = (
    await admin.post('/api/v1/entries', { type, title, slug, document: { schema: 1, blocks } })
  ).json();
  await admin.post(`/api/v1/entries/${created.id}/publish`);
};

beforeAll(async () => {
  owner = ownerDatabase();
  const pluginsPath = await mkdtemp(join(tmpdir(), 'cleitext-plugins-'));
  const source = join(await mkdtemp(join(tmpdir(), 'dona-src-')), 'dona');
  await cp(join(pluginsRoot, 'dona'), source, {
    recursive: true,
    filter: (file) => !file.includes('node_modules') && !file.includes('.build-lock'),
  });
  await buildPlugin(source);
  await installPlugin(owner.db, {
    source,
    pluginsPath,
    appRole: new URL(inject('appUrl')).username,
  });
  app = await startTestApp({ pluginsPath });
  site = await seedSite(owner, 'dona');
  await seedUser(owner, {
    email: 'admin@dona.test',
    password: PASSWORD,
    site,
    role: 'administrator',
  });
  admin = new TestClient(app, site.host, '10.44.0.1');
  await admin.login('admin@dona.test', PASSWORD);
  visitor = new TestClient(app, site.host, '10.44.0.2');
  expect((await admin.post('/api/v1/plugins/dona/activate')).statusCode).toBe(200);
  const paragraph = {
    id: 'p1',
    type: 'core/paragraph',
    v: 1,
    attrs: {},
    content: [{ text: 'Il testo.' }],
  };
  await publish('article', 'Un post', 'un-post', [paragraph]);
  postPath = `/${new Date().getFullYear()}/un-post`;
  pageSlug = 'sostienici';
  await publish('page', 'Sostienici', pageSlug, [
    paragraph,
    { id: 'd1', type: 'dona/box', v: 1, attrs: { title: 'Aiuta la biblioteca' } },
  ]);
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

describe('dona', () => {
  it('shows nothing until a way to donate is set', async () => {
    const html = (await visitor.get(`/${pageSlug}`)).body;
    expect(html).toContain('>Il testo.<');
    expect(html).not.toContain('class="dn');
  });

  it('shows the block with the services, transfer and 5×1000', async () => {
    await settings({
      message: 'Ogni aiuto conta.',
      paypal: 'info@example.org',
      amounts: '5, 10',
      liberapay: '@biblioteca',
      iban: 'IT60 X054 2811 1010 0000 0123 456',
      holder: 'Biblioteca Esempio',
      // A tax code of digits only is read back as a number by the core for now.
      tax_code: 'RSSMRA80A01H501U',
    });
    const html = (await visitor.get(`/${pageSlug}`)).body;
    expect(html).toContain('<span>Aiuta la biblioteca</span>');
    expect(html).toContain('<p>Ogni aiuto conta.</p>');
    expect(html).toContain(
      'https://www.paypal.com/donate/?business=info%40example.org&amp;currency_code=EUR&amp;amount=5',
    );
    expect(html).toContain('href="https://liberapay.com/biblioteca/donate"');
    expect(html).toContain('IT60 X054 2811 1010 0000 0123 456');
    expect(html).toContain('RSSMRA80A01H501U');
    expect(html).toContain('window.__dnReady');
    // Not under the posts until chosen.
    expect((await visitor.get(postPath)).body).not.toContain('class="dn');
  });

  it('goes under the posts when chosen', async () => {
    await settings({ place: 'after' });
    const html = (await visitor.get(postPath)).body;
    expect(html).toContain('class="dn"');
    expect(html.indexOf('>Il testo.<')).toBeLessThan(html.indexOf('class="dn"'));
    expect(html).toContain('<span>Support us</span>');
  });
});
