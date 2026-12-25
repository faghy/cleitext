/**
 * Field values of entries imported before (plugin API 1.87): what plugins
 * make of an export's meta is written onto the entries the earlier import
 * created (found by their refs), field by field, on the current and
 * published revisions; a dry run changes nothing; records the site has no
 * entry of are reported.
 */
import {
  contentTypes,
  entries,
  revisions,
  superAdmins,
  users,
  withSiteContext,
  type DatabaseClient,
} from '@cleitext/db';
import { htmlToCxd } from '@cleitext/blocks/html';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MediaService } from '../src/media/media.service.js';
import { PageCacheService } from '../src/public/page-cache.service.js';
import { importDocument } from '../src/transfer/importer.js';
import { refreshImportedFields } from '../src/transfer/refresh-fields.js';
import { ownerDatabase, seedSite, startTestApp } from './helpers.js';

let app: NestFastifyApplication;
let owner: DatabaseClient;
let importer: string;

const SOURCE = 'https://eventi.example.com';

function document(posts: { id: number; slug: string; title: string; fields?: object }[]) {
  return {
    format: 'cleitext-transfer',
    version: 1,
    source: { kind: 'wordpress', url: SOURCE, exportedAt: '2026-12-25T10:00:00Z' },
    entries: posts.map((p) => ({
      ref: `post:${p.id}`,
      type: 'page',
      locale: 'it',
      slug: p.slug,
      title: p.title,
      status: 'published',
      publishedAt: '2026-03-28T08:00:00Z',
      document: htmlToCxd(`<p>${p.title}</p>`),
      ...(p.fields ? { fields: p.fields } : {}),
    })),
  };
}

async function fieldsOf(siteId: string, slug: string) {
  return withSiteContext(owner.db, siteId, async (tx) => {
    const [entry] = await tx.select().from(entries).where(eq(entries.slug, slug));
    const revs = await tx
      .select({ id: revisions.id, fields: revisions.fields })
      .from(revisions)
      .where(eq(revisions.entryId, entry!.id));
    return {
      current: revs.find((r) => r.id === entry!.currentRevisionId)?.fields,
      published: revs.find((r) => r.id === entry!.publishedRevisionId)?.fields,
    };
  });
}

beforeAll(async () => {
  app = await startTestApp();
  owner = ownerDatabase();
  const [user] = await owner.db
    .insert(users)
    .values({ email: 'importer@refresh.test', displayName: 'Importer' })
    .returning();
  importer = user!.id;
  await owner.db.insert(superAdmins).values({ userId: importer });
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

describe('refreshing fields of imported entries', () => {
  it('writes the values onto the entries of the earlier import, field by field', async () => {
    const site = await seedSite(owner, 'refresh-fields');
    const doc = document([
      { id: 10, slug: 'teatro', title: 'Teatro', fields: { seo: { title: 'Kept' } } },
      { id: 11, slug: 'concerto', title: 'Concerto' },
    ]);
    await importDocument(doc, {
      db: owner.db,
      siteId: site.id,
      asUserId: importer,
      media: app.get(MediaService),
      cache: app.get(PageCacheService),
      readFile: () => Promise.reject(new Error('no files')),
    });
    const values = {
      'post:10': {
        darcalend: {
          start: '2026-04-10T21:00:00',
          end: '2026-04-10T23:00:00',
          venue: { $entry: 'post:11' },
        },
        other: { x: 1 },
      },
      'post:99': { darcalend: { start: '2026-01-01T00:00:00' } },
    };

    const dry = await refreshImportedFields(owner.db, {
      siteId: site.id,
      document: doc as never,
      values,
      groups: ['darcalend'],
      dryRun: true,
    });
    expect(dry.dryRun).toBe(true);
    expect(dry.changed.map((c) => c.ref)).toEqual(['post:10']);
    expect(dry.missing.map((m) => m.ref)).toEqual(['post:99']);
    expect((await fieldsOf(site.id, 'teatro')).current).not.toHaveProperty('darcalend');

    const real = await refreshImportedFields(owner.db, {
      siteId: site.id,
      document: doc as never,
      values,
      groups: ['darcalend'],
    });
    expect(real.changed).toHaveLength(1);
    const after = await fieldsOf(site.id, 'teatro');
    const [venue] = await withSiteContext(owner.db, site.id, (tx) =>
      tx.select({ id: entries.id }).from(entries).where(eq(entries.slug, 'concerto')),
    );
    for (const fields of [after.current, after.published]) {
      expect(fields).toMatchObject({
        seo: { title: 'Kept' },
        darcalend: { start: '2026-04-10T21:00:00', end: '2026-04-10T23:00:00', venue: venue!.id },
      });
      expect(fields).not.toHaveProperty('other');
    }

    // Again: the same values, nothing to change.
    const again = await refreshImportedFields(owner.db, {
      siteId: site.id,
      document: doc as never,
      values,
      groups: ['darcalend'],
    });
    expect(again.changed).toHaveLength(0);
    expect(again.unchanged).toBe(1);
  });

  it('gives imported types the featured image and summary their entries have', async () => {
    const site = await seedSite(owner, 'refresh-types');
    const doc = {
      ...document([]),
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
          permalink: '/venue/{slug}',
        },
      ],
      entries: [
        {
          ref: 'post:20',
          type: 'tribe_events',
          locale: 'it',
          slug: 'festa',
          title: 'Festa',
          status: 'published',
          excerpt: 'Una festa',
          document: htmlToCxd('<p>Festa</p>'),
        },
      ],
    };
    await importDocument(doc, {
      db: owner.db,
      siteId: site.id,
      asUserId: importer,
      media: app.get(MediaService),
      cache: app.get(PageCacheService),
      readFile: () => Promise.reject(new Error('no files')),
    });
    const types = await withSiteContext(owner.db, site.id, (tx) =>
      tx.select({ slug: contentTypes.slug, supports: contentTypes.supports }).from(contentTypes),
    );
    expect(types.find((t) => t.slug === 'tribe_events')?.supports).toContain('excerpt');
    expect(types.find((t) => t.slug === 'tribe_venue')?.supports).toEqual([
      'title',
      'blocks',
      'revisions',
    ]);
  });
});
