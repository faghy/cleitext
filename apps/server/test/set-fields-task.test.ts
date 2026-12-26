/**
 * `cleitext entry:set-fields` (core 0.148): the same field values on many
 * published entries by slug, with the ones it must leave alone listed.
 */
import { auditLog, entries, revisions, withSiteContext, type DatabaseClient } from '@cleitext/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadConfig } from '../src/config/config.js';
import { setFieldsTask, slugList, type TaskContext } from '../src/tasks.js';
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
let api: TestClient;
let other: TestClient;
let visitor: TestClient;
let context: TaskContext;

async function page(
  client: TestClient,
  title: string,
  slug: string,
  parentId?: string,
  fields?: unknown,
) {
  const created = await client.post('/api/v1/entries', {
    type: 'page',
    title,
    slug,
    ...(parentId ? { parentId } : {}),
    ...(fields ? { fields } : {}),
    document: { schema: 1, blocks: [] },
  });
  expect(created.statusCode, created.body).toBe(201);
  const id = created.json().id as string;
  expect((await client.post(`/api/v1/entries/${id}/publish`)).statusCode).toBe(200);
  return id;
}

beforeAll(async () => {
  owner = ownerDatabase();
  app = await startTestApp();
  site = await seedSite(owner, 'set-fields');
  for (const email of ['api@set-fields.test', 'other@set-fields.test'])
    await seedUser(owner, { email, password: PASSWORD, site, role: 'administrator' });
  api = new TestClient(app, site.host, '10.71.0.1');
  await api.login('api@set-fields.test', PASSWORD);
  other = new TestClient(app, site.host, '10.71.0.2');
  await other.login('other@set-fields.test', PASSWORD);
  visitor = new TestClient(app, site.host, '10.71.0.3');
  context = {
    app,
    config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: inject('appUrl') }),
    owner,
    log: () => {},
  };
  const zone = await page(api, 'Zone', 'zone');
  await page(api, 'Siti web Albenga', 'siti-web-albenga', zone, {
    vetta: { title: 'Siti web ad Albenga' },
  });
  await page(api, 'Siti web Alassio', 'siti-web-alassio', zone);
  await page(other, 'Siti web Varazze', 'siti-web-varazze', zone);
  const draft = await page(api, 'Siti web Celle', 'siti-web-celle', zone);
  // A draft waiting on a published page.
  expect(
    (await api.request('PATCH', `/api/v1/entries/${draft}`, { title: 'Siti web Celle (nuovo)' }))
      .statusCode,
  ).toBe(200);
  // The same slug outside /zone/ is not touched.
  await page(api, 'Siti web Albenga (altrove)', 'siti-web-albenga-altrove');
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

/** The Vetta group of an entry's published revision. */
async function vetta(slug: string): Promise<unknown> {
  const rows = await withSiteContext(owner.db, site.id, (tx) =>
    tx
      .select({ fields: revisions.fields })
      .from(entries)
      .innerJoin(revisions, eq(revisions.id, entries.publishedRevisionId))
      .where(and(eq(entries.siteId, site.id), eq(entries.slug, slug))),
  );
  return (rows[0]?.fields as Record<string, unknown> | undefined)?.vetta;
}

describe('setFieldsTask', () => {
  const run = (values: Record<string, unknown>, dryRun = false) =>
    setFieldsTask(context, {
      site: 'set-fields',
      group: 'vetta',
      values,
      slugs: slugList(
        '# zone\nsiti-web-albenga\n/zone/siti-web-alassio/\nsiti-web-varazze\nsiti-web-celle\nnessuna\n\nsiti-web-albenga\n',
      ),
      parent: 'zone',
      onlyAuthor: 'API@set-fields.test',
      dryRun,
    });

  it('tries first, then merges the values into the group, leaving out what it must', async () => {
    const dry = await run({ noindex: true }, true);
    expect(dry.given).toBe(5);
    expect(dry.changed.map((c) => c.slug)).toEqual(['siti-web-albenga', 'siti-web-alassio']);
    expect(dry.skipped).toEqual([
      { slug: 'siti-web-varazze', reason: 'other-author' },
      { slug: 'siti-web-celle', reason: 'draft-waiting' },
      { slug: 'nessuna', reason: 'not-found' },
    ]);
    expect(await vetta('siti-web-albenga')).toEqual({ title: 'Siti web ad Albenga' });

    const done = await run({ noindex: true });
    expect(done.changed).toHaveLength(2);
    // Merged into the group: the other Vetta fields stay.
    expect(await vetta('siti-web-albenga')).toEqual({
      title: 'Siti web ad Albenga',
      noindex: true,
    });
    expect(await vetta('siti-web-alassio')).toEqual({ noindex: true });
    expect(await vetta('siti-web-varazze')).toBeUndefined();
    expect(await vetta('siti-web-albenga-altrove')).toBeUndefined();
    const [audit] = await withSiteContext(owner.db, site.id, (tx) =>
      tx
        .select({ meta: auditLog.meta })
        .from(auditLog)
        .where(and(eq(auditLog.siteId, site.id), eq(auditLog.action, 'entries.set_fields'))),
    );
    expect(audit!.meta).toMatchObject({ group: 'vetta', values: { noindex: true }, count: 2 });

    // Again: nothing to change.
    expect(
      (await run({ noindex: true })).skipped.filter((s) => s.reason === 'unchanged'),
    ).toHaveLength(2);
    // Undone.
    expect((await run({ noindex: false })).changed).toHaveLength(2);
    expect(await vetta('siti-web-albenga')).toMatchObject({ noindex: false });
    // The page still opens, from the cache cleared after each run.
    expect((await visitor.get('/zone/siti-web-albenga')).statusCode).toBe(200);
  });
});
