/**
 * Content (milestone M2): entries, revisions, statuses, scheduling,
 * permissions and redirects (translations: the multilingual plugin).
 */
import {
  auditLog,
  comments,
  entries,
  redirects,
  users,
  withSiteContext,
  type DatabaseClient,
} from '@cleitext/db';
import type { CxdDocument } from '@cleitext/blocks';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SchedulerService } from '../src/content/scheduler.service.js';
import { MediaService } from '../src/media/media.service.js';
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
let other: SeededSite;
const as: Record<string, TestClient> = {};

const doc = (text: string): CxdDocument => ({
  schema: 1,
  blocks: [
    { id: 'h', type: 'core/heading', v: 1, attrs: { level: 2 }, content: [{ text: 'Title' }] },
    { id: 'p', type: 'core/paragraph', v: 1, attrs: {}, content: [{ text, marks: ['bold'] }] },
  ],
});

beforeAll(async () => {
  app = await startTestApp();
  owner = ownerDatabase();
  site = await seedSite(owner, 'content');
  other = await seedSite(owner, 'content-other');
  let ip = 1;
  for (const role of ['administrator', 'editor', 'author', 'contributor', 'subscriber'] as const) {
    await seedUser(owner, { email: `${role}@content.test`, password: PASSWORD, site, role });
    as[role] = new TestClient(app, site.host, `10.9.0.${ip++}`);
    await as[role].login(`${role}@content.test`, PASSWORD);
  }
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

async function createArticle(client: TestClient, title: string, text = 'Body') {
  const res = await client.post('/api/v1/entries', { type: 'article', title, document: doc(text) });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe('content types', () => {
  it('lists the default types', async () => {
    const types = (await as.author!.get('/api/v1/content-types')).json();
    expect(types.map((t: { slug: string }) => t.slug)).toEqual(['article', 'page']);
  });

  it('are not available to subscribers', async () => {
    expect((await as.subscriber!.get('/api/v1/content-types')).statusCode).toBe(403);
  });
});

describe('entries', () => {
  it('creates a draft with a slug and a first revision', async () => {
    const entry = await createArticle(as.author!, 'Città e Caffè: guida!');
    expect(entry).toMatchObject({
      type: 'article',
      locale: 'en',
      status: 'draft',
      slug: 'citta-e-caffe-guida',
      permissions: { edit: true, publish: true, delete: true },
    });
    expect(entry.revision.document).toEqual(doc('Body'));
    expect(entry.author.displayName).toBe('author');
  });

  it('makes slugs unique within type and language', async () => {
    const a = await createArticle(as.author!, 'Same title');
    const b = await createArticle(as.author!, 'Same title');
    expect([a.slug, b.slug]).toEqual(['same-title', 'same-title-2']);
  });

  it('derives the slug from the title until the entry is published', async () => {
    const created = (
      await as.author!.post('/api/v1/entries', { type: 'article', title: '' })
    ).json();
    expect(created.slug).toMatch(/^untitled(-\d+)?$/);
    const titled = (
      await as.author!.request('PATCH', `/api/v1/entries/${created.id}`, { title: 'Spring news' })
    ).json();
    expect(titled.slug).toBe('spring-news');
    // A slug chosen by hand is kept.
    await as.author!.request('PATCH', `/api/v1/entries/${created.id}`, { slug: 'my-choice' });
    const renamed = (
      await as.author!.request('PATCH', `/api/v1/entries/${created.id}`, { title: 'Autumn news' })
    ).json();
    expect(renamed.slug).toBe('my-choice');
  });

  it('rejects invalid documents with details', async () => {
    const bad = await as.author!.post('/api/v1/entries', {
      type: 'article',
      title: 'Bad',
      document: {
        schema: 1,
        blocks: [
          { id: 'x', type: 'core/heading', v: 1, attrs: { level: 9 } },
          {
            id: 'y',
            type: 'core/paragraph',
            v: 1,
            attrs: {},
            content: [{ type: 'link', href: 'javascript:alert(1)', children: [{ text: 'x' }] }],
          },
        ],
      },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().errors.length).toBeGreaterThan(0);
  });

  it('rejects unknown content types and other languages (no language plugin)', async () => {
    expect(
      (await as.author!.post('/api/v1/entries', { type: 'event', title: 'x' })).statusCode,
    ).toBe(400);
    expect(
      (await as.author!.post('/api/v1/entries', { type: 'article', title: 'x', locale: 'de' }))
        .statusCode,
    ).toBe(400);
  });

  it('keeps entries of other sites invisible', async () => {
    const entry = await createArticle(as.author!, 'Private to this site');
    const stranger = new TestClient(app, other.host, '10.9.9.9');
    await seedUser(owner, {
      email: 'admin@other.test',
      password: PASSWORD,
      site: other,
      role: 'administrator',
    });
    await stranger.login('admin@other.test', PASSWORD);
    expect((await stranger.get(`/api/v1/entries/${entry.id}`)).statusCode).toBe(404);
  });
});

describe('revisions (RF-CNT-05/07)', () => {
  it('saves every change as a revision and restores old ones', async () => {
    const entry = await createArticle(as.author!, 'Revised', 'first');
    await as.author!.request('PATCH', `/api/v1/entries/${entry.id}`, { document: doc('second') });
    await as.author!.request('PATCH', `/api/v1/entries/${entry.id}`, { title: 'Revised again' });

    const list = (await as.author!.get(`/api/v1/entries/${entry.id}/revisions`)).json();
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({ current: true, title: 'Revised again' });
    expect(list[1].title).toBe('Revised');

    const first = list[2];
    const restored = (
      await as.author!.post(`/api/v1/entries/${entry.id}/revisions/${first.id}/restore`)
    ).json();
    expect(restored.title).toBe('Revised');
    expect(restored.revision.document).toEqual(doc('first'));
    expect(restored.revision.kind).toBe('restore');
  });

  it('keeps the published version while edits are pending', async () => {
    const entry = await createArticle(as.author!, 'Live', 'v1');
    const published = (await as.author!.post(`/api/v1/entries/${entry.id}/publish`)).json();
    expect(published).toMatchObject({ status: 'published', hasUnpublishedChanges: false });
    // The public address, for the editor's «View the page» link; none while a draft.
    expect(entry.path).toBeNull();
    expect(published.path).toBe(
      `/${new Date(published.publishedAt).getUTCFullYear()}/${published.slug}`,
    );
    const page = await as.author!.get(published.path);
    expect(page.statusCode).toBe(200);
    const edited = (
      await as.author!.request('PATCH', `/api/v1/entries/${entry.id}`, { document: doc('v2') })
    ).json();
    expect(edited.hasUnpublishedChanges).toBe(true);
    const republished = (await as.author!.post(`/api/v1/entries/${entry.id}/publish`)).json();
    expect(republished.hasUnpublishedChanges).toBe(false);
    expect(republished.publishedAt).toBe(published.publishedAt);
  });

  it('autosaves without changing the entry and offers recovery', async () => {
    const entry = await createArticle(as.author!, 'Draft in progress', 'saved');
    const autosave = await as.author!.request('PUT', `/api/v1/entries/${entry.id}/autosave`, {
      title: 'Draft in progress',
      document: doc('unsaved'),
    });
    expect(autosave.statusCode).toBe(200);
    const view = (await as.author!.get(`/api/v1/entries/${entry.id}`)).json();
    expect(view.revision.document).toEqual(doc('saved'));
    expect(view.autosave.document).toEqual(doc('unsaved'));
    // Autosaves do not appear in the revision history.
    expect((await as.author!.get(`/api/v1/entries/${entry.id}/revisions`)).json()).toHaveLength(1);
  });
});

describe('old revisions (limit and clean-up)', () => {
  const titles = async (client: TestClient, id: string) =>
    ((await client.get(`/api/v1/entries/${id}/revisions`)).json() as { title: string }[]).map(
      (r) => r.title,
    );

  it('keep only the newest ones when a limit is set, the published one always', async () => {
    const admin = as.administrator!;
    const entry = await createArticle(admin, 'v1');
    await admin.post(`/api/v1/entries/${entry.id}/publish`);
    expect(
      (await admin.request('PATCH', '/api/v1/settings/core', { revisionsToKeep: 2 })).statusCode,
    ).toBe(200);
    try {
      for (const title of ['v2', 'v3', 'v4']) {
        await admin.request('PATCH', `/api/v1/entries/${entry.id}`, { title });
      }
      // The newest two, and v1 that is still the published one.
      expect(await titles(admin, entry.id)).toEqual(['v4', 'v3', 'v1']);
      await admin.post(`/api/v1/entries/${entry.id}/publish`);
      await admin.request('PATCH', `/api/v1/entries/${entry.id}`, { title: 'v5' });
      expect(await titles(admin, entry.id)).toEqual(['v5', 'v4']);
    } finally {
      await admin.request('PATCH', '/api/v1/settings/core', { revisionsToKeep: 0 });
    }
  });

  it('are deleted on request, for one entry or the whole site, after a confirmation', async () => {
    const admin = as.administrator!;
    const one = await createArticle(as.author!, 'a1');
    const two = await createArticle(admin, 'b1');
    for (const title of ['a2', 'a3']) {
      await as.author!.request('PATCH', `/api/v1/entries/${one.id}`, { title });
    }
    for (const title of ['b2', 'b3']) {
      await admin.request('PATCH', `/api/v1/entries/${two.id}`, { title });
    }

    const unconfirmed = await as.author!.post(`/api/v1/entries/${one.id}/revisions/cleanup`, {
      keep: 1,
    });
    expect(unconfirmed.statusCode).toBe(400);
    const mine = await as.author!.post(`/api/v1/entries/${one.id}/revisions/cleanup`, {
      keep: 1,
      confirm: true,
    });
    expect(mine.json()).toEqual({ deleted: 2 });
    expect(await titles(as.author!, one.id)).toEqual(['a3']);
    // Not someone else's entry, nor the whole site, without the rights.
    expect(
      (
        await as.author!.post(`/api/v1/entries/${two.id}/revisions/cleanup`, {
          keep: 0,
          confirm: true,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await as.editor!.post('/api/v1/revisions/cleanup', { keep: 0, confirm: true })).statusCode,
    ).toBe(403);

    const all = await admin.post('/api/v1/revisions/cleanup', { keep: 0, confirm: true });
    expect(all.statusCode).toBe(200);
    expect(all.json().deleted).toBeGreaterThanOrEqual(2);
    // The current revision always stays: the entry is unchanged.
    expect(await titles(admin, two.id)).toEqual(['b3']);
    expect((await admin.get(`/api/v1/entries/${two.id}`)).json().title).toBe('b3');
    const audit = await withSiteContext(owner.db, site.id, (tx) =>
      tx.select().from(auditLog).where(eq(auditLog.action, 'entry.revisions.cleaned')),
    );
    expect(audit.length).toBeGreaterThanOrEqual(2);
  });
});

describe('workflow and permissions', () => {
  it('lets a contributor write and submit, but not publish', async () => {
    const entry = await createArticle(as.contributor!, 'For review');
    expect(entry.permissions).toEqual({ edit: true, publish: false, delete: true });
    expect((await as.contributor!.post(`/api/v1/entries/${entry.id}/publish`)).statusCode).toBe(
      403,
    );
    const pending = (await as.contributor!.post(`/api/v1/entries/${entry.id}/submit`)).json();
    expect(pending.status).toBe('pending');
    // An editor publishes it.
    expect((await as.editor!.post(`/api/v1/entries/${entry.id}/publish`)).json().status).toBe(
      'published',
    );
    // The contributor can no longer change or delete it.
    expect(
      (await as.contributor!.request('PATCH', `/api/v1/entries/${entry.id}`, { title: 'x' }))
        .statusCode,
    ).toBe(403);
    expect((await as.contributor!.post(`/api/v1/entries/${entry.id}/trash`)).statusCode).toBe(403);
  });

  it('lets authors edit only their own entries, editors everyone’s', async () => {
    const mine = await createArticle(as.editor!, 'Editor note');
    expect(
      (await as.author!.request('PATCH', `/api/v1/entries/${mine.id}`, { title: 'x' })).statusCode,
    ).toBe(403);
    const theirs = await createArticle(as.author!, 'Author note');
    expect(
      (await as.editor!.request('PATCH', `/api/v1/entries/${theirs.id}`, { title: 'Edited' }))
        .statusCode,
    ).toBe(200);
  });

  it('moves entries through the trash before deleting them', async () => {
    const entry = await createArticle(as.author!, 'Disposable');
    expect((await as.author!.request('DELETE', `/api/v1/entries/${entry.id}`)).statusCode).toBe(
      409,
    );
    expect((await as.author!.post(`/api/v1/entries/${entry.id}/trash`)).json().status).toBe(
      'trashed',
    );
    const listed = (await as.author!.get('/api/v1/entries?type=article&limit=100')).json();
    expect(listed.items.some((e: { id: string }) => e.id === entry.id)).toBe(false);
    expect((await as.author!.post(`/api/v1/entries/${entry.id}/restore`)).json().status).toBe(
      'draft',
    );
    await as.author!.post(`/api/v1/entries/${entry.id}/trash`);
    expect((await as.author!.request('DELETE', `/api/v1/entries/${entry.id}`)).statusCode).toBe(
      204,
    );
    expect((await as.author!.get(`/api/v1/entries/${entry.id}`)).statusCode).toBe(404);
  });
});

describe('scheduling (RF-CNT-08)', () => {
  it('rejects past dates and publishes when the time comes', async () => {
    const entry = await createArticle(as.author!, 'Later');
    const past = await as.author!.post(`/api/v1/entries/${entry.id}/schedule`, {
      scheduledAt: new Date(Date.now() - 60_000).toISOString(),
    });
    expect(past.statusCode).toBe(400);

    const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = (
      await as.author!.post(`/api/v1/entries/${entry.id}/schedule`, { scheduledAt })
    ).json();
    expect(scheduled).toMatchObject({ status: 'scheduled', scheduledAt });

    // Time passes…
    await withSiteContext(owner.db, site.id, (tx) =>
      tx
        .update(entries)
        .set({ scheduledAt: new Date(Date.now() - 1_000) })
        .where(eq(entries.id, entry.id)),
    );
    expect(await app.get(SchedulerService).tick()).toBeGreaterThanOrEqual(1);
    expect((await as.author!.get(`/api/v1/entries/${entry.id}`)).json().status).toBe('published');
  });
});

describe('slugs and redirects (RF-CNT-11)', () => {
  it('redirects the old path when a published page changes slug', async () => {
    const parent = (
      await as.editor!.post('/api/v1/entries', { type: 'page', title: 'About' })
    ).json();
    const child = (
      await as.editor!.post('/api/v1/entries', { type: 'page', title: 'Team', parentId: parent.id })
    ).json();
    await as.editor!.post(`/api/v1/entries/${child.id}/publish`);
    await as.editor!.request('PATCH', `/api/v1/entries/${child.id}`, { slug: 'our-team' });

    const rows = await withSiteContext(owner.db, site.id, (tx) => tx.select().from(redirects));
    expect(rows).toEqual([
      expect.objectContaining({ fromPath: '/about/team', toPath: '/about/our-team', status: 301 }),
    ]);
  });

  it('prevents parent loops and parents of another type', async () => {
    const a = (await as.editor!.post('/api/v1/entries', { type: 'page', title: 'A' })).json();
    const b = (
      await as.editor!.post('/api/v1/entries', { type: 'page', title: 'B', parentId: a.id })
    ).json();
    expect(
      (await as.editor!.request('PATCH', `/api/v1/entries/${a.id}`, { parentId: b.id })).statusCode,
    ).toBe(400);
    const article = await createArticle(as.editor!, 'Article');
    expect(
      (await as.editor!.post('/api/v1/entries', { type: 'page', title: 'C', parentId: article.id }))
        .statusCode,
    ).toBe(400);
  });
});

describe('listing', () => {
  it('paginates with a cursor and filters by status', async () => {
    for (let i = 0; i < 5; i++) await createArticle(as.administrator!, `Paged ${i}`);
    const first = (
      await as.administrator!.get('/api/v1/entries?type=article&limit=3&q=Paged')
    ).json();
    expect(first.items).toHaveLength(3);
    const second = (
      await as.administrator!.get(
        `/api/v1/entries?type=article&limit=3&q=Paged&cursor=${first.nextCursor}`,
      )
    ).json();
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.items, ...second.items].map((e: { id: string }) => e.id);
    expect(new Set(ids).size).toBe(5);

    const published = (
      await as.administrator!.get('/api/v1/entries?status=published&limit=100')
    ).json();
    expect(published.items.every((e: { status: string }) => e.status === 'published')).toBe(true);
  });
});

describe('featured image and excerpt (RF-CNT-12)', () => {
  it('are saved in revisions and used by the public site', async () => {
    const admin = as.administrator!;
    const image = sharp({
      create: { width: 1200, height: 600, channels: 3, background: '#336699' },
    });
    const upload = await admin.upload(
      '/api/v1/media',
      'cover.png',
      await image.png().toBuffer(),
      'image/png',
    );
    const cover = upload.json();
    const created = (
      await admin.post('/api/v1/entries', {
        type: 'article',
        title: 'With a cover',
        document: doc('The body text, which is not the excerpt.'),
        excerpt: 'A short summary written by hand.',
        featuredMediaId: cover.id,
      })
    ).json();
    expect(created.revision).toMatchObject({
      excerpt: 'A short summary written by hand.',
      featuredMediaId: cover.id,
    });
    await admin.post(`/api/v1/entries/${created.id}/publish`);

    const visitor = new TestClient(app, site.host, '10.12.0.1');
    const page = (await visitor.get(`/${new Date().getUTCFullYear()}/with-a-cover`)).body;
    expect(page).toContain('class="entry-featured"');
    expect(page).toContain('<meta name="description" content="A short summary written by hand."/>');
    expect(page).toMatch(/og:image" content="[^"]+\/media\//);
    const home = (await visitor.get('/')).body;
    expect(home).toContain('A short summary written by hand.');

    // Unpublished changes stay hidden; the previous excerpt is still public.
    await admin.request('PATCH', `/api/v1/entries/${created.id}`, { excerpt: 'Changed later.' });
    expect((await visitor.get('/')).body).not.toContain('Changed later.');

    // Removing the image clears the reference, the entry stays.
    await admin.request('DELETE', `/api/v1/media/${cover.id}`);
    const after = (await admin.get(`/api/v1/entries/${created.id}`)).json();
    expect(after.revision.featuredMediaId).toBeNull();
  });

  it('gives link previews a light JPEG of a heavy image', async () => {
    const admin = as.administrator!;
    // Noise: a PNG of a few MB, too heavy for WhatsApp's previews.
    const pixels = randomBytes(1300 * 600 * 3);
    const heavy = await sharp(pixels, { raw: { width: 1300, height: 600, channels: 3 } })
      .png()
      .toBuffer();
    expect(heavy.length).toBeGreaterThan(300 * 1024);
    const cover = (await admin.upload('/api/v1/media', 'heavy.png', heavy, 'image/png')).json();
    await app.get(MediaService).idle();
    const created = (
      await admin.post('/api/v1/entries', {
        type: 'article',
        title: 'Heavy cover',
        document: doc('Text.'),
        featuredMediaId: cover.id,
      })
    ).json();
    await admin.post(`/api/v1/entries/${created.id}/publish`);
    const visitor = new TestClient(app, site.host, '10.12.0.2');
    const path = `/${new Date().getUTCFullYear()}/heavy-cover`;
    const ogImage = (html: string) => html.match(/property="og:image" content="([^"]+)"/)?.[1];

    // At first the largest WebP up to 1280 pixels, while the JPEG is made…
    const first = ogImage((await visitor.get(path)).body);
    expect(first).toMatch(/heavy-lg(-\d+)?\.webp$/);
    await app.get(MediaService).idle();
    // … then the JPEG, 1200 pixels wide.
    const page = (await visitor.get(path)).body;
    const social = ogImage(page)!;
    expect(social).toMatch(/heavy-social(-\d+)?\.jpg$/);
    expect(page).toContain('property="og:image:width" content="1200"');
    expect(page).toContain('property="og:image:height" content="554"');
    const file = await visitor.get(new URL(social).pathname);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect(file.rawPayload.length).toBeLessThan(heavy.length / 2);
    // Not a variant pages use in <picture>.
    const view = (await admin.get(`/api/v1/media/${cover.id}`)).json();
    expect(view.variants.some((v: { variant: string }) => v.variant === 'social')).toBe(false);
    // A light image goes out as it is.
    expect(ogImage((await visitor.get('/')).body) ?? '').not.toMatch(/social/);
    // Random pixels compress slowly (AVIF variants too), above all under coverage.
  }, 120_000);

  it('refuses a featured image that is not an image of the site', async () => {
    const res = await as.administrator!.post('/api/v1/entries', {
      type: 'article',
      title: 'Bad cover',
      featuredMediaId: '00000000-0000-4000-8000-000000000000',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('featuredMediaId');
  });
});

describe('trash (RF-CNT-14)', () => {
  it('is emptied after the configured number of days', async () => {
    const admin = as.administrator!;
    const old = (
      await admin.post('/api/v1/entries', { type: 'article', title: 'Old trash' })
    ).json();
    const recent = (
      await admin.post('/api/v1/entries', { type: 'article', title: 'Recent trash' })
    ).json();
    await admin.post(`/api/v1/entries/${old.id}/trash`);
    await admin.post(`/api/v1/entries/${recent.id}/trash`);
    await withSiteContext(owner.db, site.id, (tx) =>
      tx
        .update(entries)
        .set({ trashedAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) })
        .where(eq(entries.id, old.id)),
    );
    expect(await app.get(SchedulerService).purge()).toBeGreaterThanOrEqual(1);
    expect((await admin.get(`/api/v1/entries/${old.id}`)).statusCode).toBe(404);
    expect((await admin.get(`/api/v1/entries/${recent.id}`)).statusCode).toBe(200);

    // 0 keeps the trash.
    await admin.request('PATCH', '/api/v1/settings/core', { trashDays: 0 });
    await withSiteContext(owner.db, site.id, (tx) =>
      tx
        .update(entries)
        .set({ trashedAt: new Date(Date.now() - 400 * 24 * 3600 * 1000) })
        .where(eq(entries.id, recent.id)),
    );
    await app.get(SchedulerService).purge();
    expect((await admin.get(`/api/v1/entries/${recent.id}`)).statusCode).toBe(200);
  });
});

describe('IP addresses of comments (0.131)', () => {
  it('are forgotten after the months the site keeps them', async () => {
    const admin = as.administrator!;
    const entry = (
      await admin.post('/api/v1/entries', { type: 'article', title: 'With comments' })
    ).json();
    const month = 31 * 24 * 3600 * 1000;
    const rows = await withSiteContext(owner.db, site.id, (tx) =>
      tx
        .insert(comments)
        .values(
          [13, 1].map((months) => ({
            siteId: site.id,
            entryId: entry.id,
            authorName: 'Anna',
            content: `${months} months ago`,
            status: 'approved' as const,
            ip: '10.9.8.7',
            userAgent: 'Firefox',
            createdAt: new Date(Date.now() - months * month),
          })),
        )
        .returning({ id: comments.id }),
    );
    const read = () =>
      withSiteContext(owner.db, site.id, (tx) =>
        tx
          .select({ id: comments.id, ip: comments.ip, userAgent: comments.userAgent })
          .from(comments)
          .where(eq(comments.entryId, entry.id)),
      );
    await app.get(SchedulerService).purge();
    const after = await read();
    const old = after.find((r) => r.id === rows[0]!.id)!;
    const recent = after.find((r) => r.id === rows[1]!.id)!;
    expect(old).toMatchObject({ ip: null, userAgent: null });
    expect(recent.ip).toBe('10.9.8.7');
    expect(recent.userAgent).toBe('Firefox');

    // 0 keeps them; a shorter time forgets the recent one too.
    await admin.request('PATCH', '/api/v1/settings/core', { commentIpMonths: 0 });
    await withSiteContext(owner.db, site.id, (tx) =>
      tx
        .update(comments)
        .set({ createdAt: new Date(Date.now() - 40 * month) })
        .where(eq(comments.id, rows[1]!.id)),
    );
    await app.get(SchedulerService).purge();
    expect((await read()).find((r) => r.id === rows[1]!.id)!.ip).toBe('10.9.8.7');
    await admin.request('PATCH', '/api/v1/settings/core', { commentIpMonths: 12 });
    await app.get(SchedulerService).purge();
    expect((await read()).find((r) => r.id === rows[1]!.id)!.ip).toBeNull();
  });
});

describe('private entries (RF-CNT-16)', () => {
  it('are visible only to signed-in users who may read them', async () => {
    const admin = as.administrator!;
    const created = (
      await admin.post('/api/v1/entries', {
        type: 'page',
        title: 'Staff only',
        document: doc('Internal notes.'),
      })
    ).json();
    const published = await admin.post(`/api/v1/entries/${created.id}/publish`, {
      visibility: 'private',
    });
    expect(published.json().status).toBe('private');

    const visitor = new TestClient(app, site.host, '10.12.1.1');
    expect((await visitor.get('/staff-only')).statusCode).toBe(404);
    const page = await admin.get('/staff-only');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Internal notes.');
    expect(page.headers['x-cache']).toBe('BYPASS');
    // A subscriber cannot read private entries.
    expect((await as.subscriber!.get('/staff-only')).statusCode).toBe(404);

    // Back to public.
    await admin.post(`/api/v1/entries/${created.id}/publish`);
    expect((await visitor.get('/staff-only')).statusCode).toBe(200);
  });
});

describe('changing the author (RF-CNT-18)', () => {
  it('lets editors give an entry to another writer, audited and shown in public', async () => {
    const editor = as.editor!;
    const entry = await createArticle(editor, 'Handed over', 'Passed on.');
    expect((await editor.post(`/api/v1/entries/${entry.id}/publish`)).statusCode).toBe(200);
    const path = `/${new Date().getFullYear()}/handed-over`;
    const visitor = new TestClient(app, site.host, '10.12.2.1');
    expect((await visitor.get(path)).statusCode).toBe(200); // now in the page cache

    // The choices: active members who can write, not subscribers.
    const choices = (await editor.get('/api/v1/entries/authors')).json();
    const emails = choices.map((c: { email: string }) => c.email);
    expect(emails).toContain('contributor@content.test');
    expect(emails).not.toContain('subscriber@content.test');
    expect((await as.author!.get('/api/v1/entries/authors')).statusCode).toBe(403);

    const [contributor] = await owner.db
      .select({ id: users.id, slug: users.slug, name: users.displayName })
      .from(users)
      .where(eq(users.email, 'contributor@content.test'));
    const editorId = entry.author.id as string;
    const res = await editor.request('PATCH', `/api/v1/entries/${entry.id}`, {
      authorId: contributor!.id,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      author: { id: contributor!.id },
      status: 'published',
      revision: { id: entry.revision.id },
    });

    const logged = await withSiteContext(owner.db, site.id, (tx) =>
      tx
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'entry.author_changed'), eq(auditLog.targetId, entry.id))),
    );
    expect(logged).toHaveLength(1);
    expect(logged[0]!.meta).toEqual({ from: editorId, to: contributor!.id });

    // The page, the author archive and the feed show the new author at once.
    const page = (await visitor.get(path)).body;
    expect(page).toContain(`href="/author/${contributor!.slug}"`);
    const archive = await visitor.get(`/author/${contributor!.slug}`);
    expect(archive.statusCode).toBe(200);
    expect(archive.body).toContain('Handed over');
    expect((await visitor.get('/feed')).body).toContain(
      `<dc:creator>${contributor!.name}</dc:creator>`,
    );
  });

  it('refuses people without the capability, and authors who cannot write here', async () => {
    const own = await createArticle(as.author!, 'Mine to keep');
    const [editorUser] = await owner.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'editor@content.test'));
    // An author cannot give away even their own entry.
    const refused = await as.author!.request('PATCH', `/api/v1/entries/${own.id}`, {
      authorId: editorUser!.id,
    });
    expect(refused.statusCode).toBe(403);
    // Sending the same author is not a change.
    expect(
      (await as.author!.request('PATCH', `/api/v1/entries/${own.id}`, { authorId: own.author.id }))
        .statusCode,
    ).toBe(200);

    const admin = as.administrator!;
    const outsider = await seedUser(owner, {
      email: 'outsider@content.test',
      password: PASSWORD,
      site: other,
      role: 'editor',
    });
    const [subscriber] = await owner.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'subscriber@content.test'));
    for (const [authorId, message] of [
      [outsider, /not a member/],
      [subscriber!.id, /cannot write entries/],
    ] as const) {
      const res = await admin.request('PATCH', `/api/v1/entries/${own.id}`, { authorId });
      expect(res.statusCode).toBe(400);
      expect(res.body).toMatch(message);
    }
    expect((await admin.get(`/api/v1/entries/${own.id}`)).json().author.id).toBe(own.author.id);
  });

  it('works as a bulk action', async () => {
    const admin = as.administrator!;
    const a = await createArticle(as.author!, 'Bulk one');
    const b = await createArticle(as.author!, 'Bulk two');
    const [editorUser] = await owner.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'editor@content.test'));
    const missing = await admin.post('/api/v1/entries/bulk', { ids: [a.id], action: 'author' });
    expect(missing.statusCode).toBe(400);
    const res = await admin.post('/api/v1/entries/bulk', {
      ids: [a.id, b.id],
      action: 'author',
      authorId: editorUser!.id,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().results.every((r: { ok: boolean }) => r.ok)).toBe(true);
    for (const id of [a.id, b.id]) {
      expect((await admin.get(`/api/v1/entries/${id}`)).json().author.id).toBe(editorUser!.id);
    }
    const byAuthor = await as.author!.post('/api/v1/entries/bulk', {
      ids: [a.id],
      action: 'author',
      authorId: editorUser!.id,
    });
    expect(byAuthor.statusCode).toBe(403);
  });
});

describe('publication date (core 0.99)', () => {
  it('is changed by those who may publish, and old addresses redirect', async () => {
    const author = as.author!;
    const created = (
      await author.post('/api/v1/entries', { type: 'article', title: 'Dated story' })
    ).json();
    // Set before publishing: kept when it is published (an imported post).
    const dated = await author.request('PATCH', `/api/v1/entries/${created.id}`, {
      publishedAt: '2024-03-10T09:00:00.000Z',
    });
    expect(dated.statusCode, dated.body).toBe(200);
    const published = (await author.post(`/api/v1/entries/${created.id}/publish`, {})).json();
    expect(published.publishedAt.slice(0, 10)).toBe('2024-03-10');
    const visitor = new TestClient(app, site.host, '10.12.0.9');
    expect((await visitor.get(`/2024/${published.slug}`)).statusCode).toBe(200);

    // Moved to another year: the old address redirects to the new one.
    const moved = await author.request('PATCH', `/api/v1/entries/${created.id}`, {
      publishedAt: '2025-01-05T10:00:00.000Z',
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const old = await visitor.get(`/2024/${published.slug}`);
    expect(old.statusCode).toBe(301);
    expect(old.headers.location).toContain(`/2025/${published.slug}`);
    expect((await visitor.get(`/2025/${published.slug}`)).statusCode).toBe(200);

    // Not ahead once published, and not for those who cannot publish.
    const ahead = await author.request('PATCH', `/api/v1/entries/${created.id}`, {
      publishedAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    expect(ahead.statusCode).toBe(400);
    const theirs = (
      await as.contributor!.post('/api/v1/entries', { type: 'article', title: 'Contributor draft' })
    ).json();
    const refused = await as.contributor!.request('PATCH', `/api/v1/entries/${theirs.id}`, {
      publishedAt: '2024-01-01T00:00:00.000Z',
    });
    expect(refused.statusCode).toBe(403);
  });

  it('can be given when publishing', async () => {
    const created = (
      await as.author!.post('/api/v1/entries', { type: 'article', title: 'Given date' })
    ).json();
    const published = (
      await as.author!.post(`/api/v1/entries/${created.id}/publish`, {
        publishedAt: '2023-06-01T12:00:00.000Z',
      })
    ).json();
    expect(published.publishedAt.slice(0, 10)).toBe('2023-06-01');
  });
});
