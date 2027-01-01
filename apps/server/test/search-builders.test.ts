/**
 * Search reads the texts of page builder elements (issue #79), also in the
 * entries published by an older core: their index is rebuilt once, at the
 * site's first search.
 */
import { entries, revisions, settings, withSiteContext, type DatabaseClient } from '@cleitext/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ownerDatabase,
  seedSite,
  seedUser,
  startTestApp,
  TestClient,
  type SeededSite,
} from './helpers.js';

const PASSWORD = 'correct horse battery staple';

let app: NestFastifyApplication;
let owner: DatabaseClient;
let site: SeededSite;
let admin: TestClient;
let visitor: TestClient;

beforeAll(async () => {
  app = await startTestApp();
  owner = ownerDatabase();
  site = await seedSite(owner, 'search-builders');
  await seedUser(owner, {
    email: 'admin@search.test',
    password: PASSWORD,
    site,
    role: 'administrator',
  });
  admin = new TestClient(app, site.host, '10.7.9.1');
  await admin.login('admin@search.test', PASSWORD);
  visitor = new TestClient(app, site.host, '10.7.9.2');
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

const found = async (q: string) => (await visitor.get(`/search?q=${encodeURIComponent(q)}`)).body;

/** The site's rows as the owner, under its row security. */
const asSite = <T>(fn: (tx: Parameters<Parameters<typeof withSiteContext>[2]>[0]) => Promise<T>) =>
  withSiteContext(owner.db, site.id, fn);

/** The entry's index as an older core wrote it: its title only. */
const titleOnly = (id: string) =>
  asSite((tx) =>
    tx
      .update(entries)
      .set({ search: sql`to_tsvector('simple', 'Portfolio')` as never })
      .where(eq(entries.id, id)),
  );

describe('search and page builders', () => {
  it('finds words kept in the settings of builder elements, after one rebuild', async () => {
    const res = await admin.post('/api/v1/entries', { type: 'page', title: 'Portfolio' });
    expect(res.statusCode, res.body).toBeLessThan(300);
    const { id } = res.json() as { id: string };
    expect((await admin.post(`/api/v1/entries/${id}/publish`)).statusCode).toBeLessThan(300);
    // As a page builder saved it.
    await asSite(async (tx) => {
      const [entry] = await tx.select().from(entries).where(eq(entries.id, id));
      await tx
        .update(revisions)
        .set({
          document: {
            schema: 1,
            blocks: [
              {
                id: 'h1',
                type: 'vitality/heading',
                v: 2,
                attrs: { heading: 'Storie di <em>montagne</em>', tag: 'h2' },
              },
            ],
          } as never,
        })
        .where(eq(revisions.id, entry!.publishedRevisionId!));
      await tx
        .delete(settings)
        .where(and(eq(settings.siteId, site.id), eq(settings.namespace, 'search')));
    });
    await titleOnly(id);

    expect(await found('montagne')).toContain('Portfolio');
    const [mark] = await asSite((tx) =>
      tx
        .select()
        .from(settings)
        .where(and(eq(settings.siteId, site.id), eq(settings.namespace, 'search'))),
    );
    expect(mark).toMatchObject({ key: 'indexVersion', value: 2 });
    // Once only: later, the index is written when entries are published.
    await titleOnly(id);
    expect(await found('montagne')).not.toContain('Portfolio');
  });
});
