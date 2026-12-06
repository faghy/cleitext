/** Media library (milestone M2): uploads, type checks, variants, isolation. */
import type { DatabaseClient } from '@cleitext/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MediaService } from '../src/media/media.service.js';
import { stripMetadata } from '../src/media/metadata.js';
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
let author: TestClient;
let contributor: TestClient;
let stranger: TestClient;
let admin: TestClient;

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#3366cc' } })
    .png()
    .toBuffer();

beforeAll(async () => {
  app = await startTestApp();
  owner = ownerDatabase();
  site = await seedSite(owner, 'media');
  const other = await seedSite(owner, 'media-other');
  await seedUser(owner, { email: 'author@media.test', password: PASSWORD, site, role: 'author' });
  await seedUser(owner, {
    email: 'contrib@media.test',
    password: PASSWORD,
    site,
    role: 'contributor',
  });
  await seedUser(owner, {
    email: 'admin@media.test',
    password: PASSWORD,
    site,
    role: 'administrator',
  });
  await seedUser(owner, {
    email: 'admin@media-other.test',
    password: PASSWORD,
    site: other,
    role: 'administrator',
  });
  author = new TestClient(app, site.host, '10.8.0.1');
  contributor = new TestClient(app, site.host, '10.8.0.2');
  stranger = new TestClient(app, other.host, '10.8.0.3');
  admin = new TestClient(app, site.host, '10.8.0.4');
  await admin.login('admin@media.test', PASSWORD);
  await author.login('author@media.test', PASSWORD);
  await contributor.login('contrib@media.test', PASSWORD);
  await stranger.login('admin@media-other.test', PASSWORD);
});

afterAll(async () => {
  await app?.get(MediaService).idle();
  await app?.close();
  await owner?.close();
});

describe('upload', () => {
  it('stores an image under its safe name and creates resized variants', async () => {
    const res = await author.upload(
      '/api/v1/media',
      '../../evil name.png',
      await png(1600, 900),
      'image/png',
    );
    expect(res.statusCode, res.body).toBe(201);
    const uploaded = res.json();
    expect(uploaded).toMatchObject({
      filename: 'evil name.png',
      mime: 'image/png',
      kind: 'image',
      width: 1600,
      height: 900,
    });
    expect(uploaded.url).toMatch(new RegExp(`^/media/${site.id}/\\d{4}/\\d{2}/evil-name\\.png$`));

    await app.get(MediaService).idle();
    const media = (await author.get(`/api/v1/media/${uploaded.id}`)).json();
    const names = media.variants.map(
      (v: { variant: string; format: string }) => `${v.variant}.${v.format}`,
    );
    // 1600 px wide: thumb, md and lg; no xl (it would be an enlargement).
    expect(names.sort()).toEqual([
      'lg.avif',
      'lg.webp',
      'md.avif',
      'md.webp',
      'thumb.avif',
      'thumb.webp',
    ]);
    const thumb = media.variants.find(
      (v: { variant: string; format: string }) => v.variant === 'thumb' && v.format === 'webp',
    );
    expect(thumb).toMatchObject({ width: 300, height: 169 });

    const file = await author.get(media.url);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect((await author.get(thumb.url)).headers['content-type']).toBe('image/webp');
  });

  it('checks the real type of the file, not its name', async () => {
    const fake = Buffer.from('MZ\x90\x00 this is an executable');
    const res = await author.upload('/api/v1/media', 'photo.png', fake, 'image/png');
    expect(res.statusCode).toBe(415);
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    expect(
      (await author.upload('/api/v1/media', 'logo.svg', svg, 'image/svg+xml')).statusCode,
    ).toBe(415);
  });

  it('accepts PDF documents without variants', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF');
    const res = await author.upload('/api/v1/media', 'brochure.pdf', pdf);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      mime: 'application/pdf',
      kind: 'document',
      width: null,
      variants: [],
    });
  });

  it('accepts WOFF and WOFF2 fonts, served with their type (0.130)', async () => {
    const font = (sig: string) =>
      Buffer.concat([Buffer.from(sig), Buffer.from([0, 1, 0, 0]), Buffer.alloc(64)]);
    for (const [name, data, mime] of [
      ['circe.woff2', font('wOF2'), 'font/woff2'],
      ['circe.woff', font('wOFF'), 'font/woff'],
    ] as const) {
      const res = await author.upload('/api/v1/media', name, data);
      expect(res.statusCode).toBe(201);
      const media = res.json();
      expect(media).toMatchObject({ mime, kind: 'document', variants: [] });
      expect(media.url).toMatch(new RegExp(`\\.${mime.split('/')[1]}$`));
      const file = await author.get(media.url);
      expect(file.statusCode).toBe(200);
      expect(file.headers['content-type']).toContain(mime);
    }
  });

  it('is not allowed without upload_media', async () => {
    const res = await contributor.upload('/api/v1/media', 'a.png', await png(10, 10), 'image/png');
    expect(res.statusCode).toBe(403);
  });
});

describe('library', () => {
  it('lists, filters and updates alternative text per language', async () => {
    const res = await author.upload('/api/v1/media', 'cat.png', await png(400, 300), 'image/png');
    const id = res.json().id;
    const images = (await author.get('/api/v1/media?kind=image')).json();
    expect(images.items.every((m: { kind: string }) => m.kind === 'image')).toBe(true);
    expect(images.items.some((m: { id: string }) => m.id === id)).toBe(true);
    const found = (await author.get('/api/v1/media?q=cat')).json();
    expect(found.items.map((m: { filename: string }) => m.filename)).toContain('cat.png');

    const updated = await author.request('PATCH', `/api/v1/media/${id}`, {
      alt: { en: 'A cat', it: 'Un gatto' },
    });
    expect(updated.json().alt).toEqual({ en: 'A cat', it: 'Un gatto' });
  });

  it('searches captions and alternative texts and filters by type', async () => {
    const res = await author.upload('/api/v1/media', 'img-1.png', await png(20, 20), 'image/png');
    const id = res.json().id;
    const updated = await author.request('PATCH', `/api/v1/media/${id}`, {
      caption: { it: 'Tramonto sul lago' },
      alt: { en: 'Lighthouse' },
    });
    expect(updated.json().caption).toEqual({ it: 'Tramonto sul lago' });
    const byCaption = (await author.get('/api/v1/media?q=tramonto')).json();
    expect(byCaption.items.map((m: { id: string }) => m.id)).toEqual([id]);
    const byAlt = (await author.get('/api/v1/media?q=lighthouse')).json();
    expect(byAlt.items.map((m: { id: string }) => m.id)).toEqual([id]);
    expect((await author.get('/api/v1/media?kind=video')).json().items).toEqual([]);
    expect((await author.get('/api/v1/media?kind=other')).statusCode).toBe(400);
  });

  it('deletes the file and its variants', async () => {
    const res = await author.upload('/api/v1/media', 'gone.png', await png(800, 600), 'image/png');
    const { id, url } = res.json();
    await app.get(MediaService).idle();
    const variants = (await author.get(`/api/v1/media/${id}`)).json().variants;
    expect((await author.request('DELETE', `/api/v1/media/${id}`)).statusCode).toBe(204);
    expect((await author.get(`/api/v1/media/${id}`)).statusCode).toBe(404);
    expect((await author.get(url)).statusCode).toBe(404);
    expect((await author.get(variants[0].url)).statusCode).toBe(404);
  });
});

describe('duplicates, usage and focal point', () => {
  it('reuses a file uploaded twice and tells where media are used', async () => {
    const data = await png(31, 17);
    const first = (await author.upload('/api/v1/media', 'same.png', data, 'image/png')).json();
    const again = await author.upload('/api/v1/media', 'same-again.png', data, 'image/png');
    expect(again.json()).toMatchObject({ id: first.id, duplicate: true });

    expect((await author.get(`/api/v1/media/${first.id}/usage`)).json()).toEqual([]);
    const entry = (
      await author.post('/api/v1/entries', {
        type: 'article',
        title: 'Uses it',
        featuredMediaId: first.id,
      })
    ).json();
    const usage = (await author.get(`/api/v1/media/${first.id}/usage`)).json();
    expect(usage).toEqual([{ id: entry.id, type: 'article', title: 'Uses it', status: 'draft' }]);
  });

  it('keeps a focal point, used where images are cropped', async () => {
    const image = (
      await author.upload('/api/v1/media', 'focus.png', await png(60, 40), 'image/png')
    ).json();
    const updated = await author.request('PATCH', `/api/v1/media/${image.id}`, {
      focalPoint: { x: 0.25, y: 0.8 },
    });
    expect(updated.json().focalPoint).toEqual({ x: 0.25, y: 0.8 });
    expect(
      (await author.request('PATCH', `/api/v1/media/${image.id}`, { focalPoint: { x: 2, y: 0 } }))
        .statusCode,
    ).toBe(400);
    const entry = (
      await author.post('/api/v1/entries', {
        type: 'article',
        title: 'Focus',
        document: {
          schema: 1,
          blocks: [{ id: 'i', type: 'core/image', v: 1, attrs: { id: image.id, url: image.url } }],
        },
      })
    ).json();
    await author.post(`/api/v1/entries/${entry.id}/publish`);
    const page = await author.get(`/${new Date().getUTCFullYear()}/${entry.slug}`);
    expect(page.body).toContain('object-position:25% 80%');
  });

  it('keeps a title and a description per language and renders the title (#40)', async () => {
    const image = (
      await author.upload('/api/v1/media', 'titled.png', await png(48, 32), 'image/png')
    ).json();
    expect(image).toMatchObject({ title: {}, description: {} });
    const updated = await author.request('PATCH', `/api/v1/media/${image.id}`, {
      title: { en: 'Harbour at dawn', it: "Porto all'alba" },
      description: { en: 'Fishing boats in the old harbour.' },
    });
    expect(updated.statusCode).toBe(200);
    // Another language later keeps the ones already set.
    await author.request('PATCH', `/api/v1/media/${image.id}`, {
      description: { it: 'Barche nel porto vecchio.' },
    });
    const view = (await author.get(`/api/v1/media/${image.id}`)).json();
    expect(view.title).toEqual({ en: 'Harbour at dawn', it: "Porto all'alba" });
    expect(view.description).toEqual({
      en: 'Fishing boats in the old harbour.',
      it: 'Barche nel porto vecchio.',
    });
    expect(
      (await author.request('PATCH', `/api/v1/media/${image.id}`, { title: { 'x!': 'no' } }))
        .statusCode,
    ).toBe(400);
    // The search looks at titles too.
    const found = (await author.get('/api/v1/media?q=harbour%20at')).json();
    expect(found.items.map((m: { id: string }) => m.id)).toEqual([image.id]);

    const entry = (
      await author.post('/api/v1/entries', {
        type: 'article',
        title: 'Titled image',
        featuredMediaId: image.id,
        document: {
          schema: 1,
          blocks: [{ id: 'i', type: 'core/image', v: 1, attrs: { id: image.id, url: image.url } }],
        },
      })
    ).json();
    await author.post(`/api/v1/entries/${entry.id}/publish`);
    const page = await author.get(`/${new Date().getUTCFullYear()}/${entry.slug}`);
    expect(page.body).toContain('title="Harbour at dawn"');
    // Images without a title get no attribute.
    const plain = (
      await author.upload('/api/v1/media', 'untitled.png', await png(36, 24), 'image/png')
    ).json();
    const other = (
      await author.post('/api/v1/entries', {
        type: 'article',
        title: 'Untitled image',
        document: {
          schema: 1,
          blocks: [{ id: 'i', type: 'core/image', v: 1, attrs: { id: plain.id, url: plain.url } }],
        },
      })
    ).json();
    await author.post(`/api/v1/entries/${other.id}/publish`);
    const plainPage = await author.get(`/${new Date().getUTCFullYear()}/${other.slug}`);
    expect(plainPage.body).toMatch(new RegExp(`<img src="${plain.url}"`));
    expect(plainPage.body).not.toMatch(/<img[^>]*\btitle="/);
  });

  it('refuses SVG unless enabled', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    expect((await author.upload('/api/v1/media', 'x.svg', svg, 'image/svg+xml')).statusCode).toBe(
      415,
    );
  });

  it('accepts sanitized SVG when the site allows it, served so that it cannot run anything', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10">' +
        '<defs><linearGradient id="g"><stop offset="0" stop-color="#22d3ee"/></linearGradient></defs>' +
        '<script>alert(1)</script><rect width="10" height="10" fill="url(#g)" onclick="alert(2)"/>' +
        '<foreignObject><div>x</div></foreignObject><use href="https://evil.example/x.svg#a"/></svg>',
    );
    // Only administrators change the setting.
    expect(
      (await author.request('PATCH', '/api/v1/settings/core', { allowSvg: true })).statusCode,
    ).toBe(403);
    expect(
      (await admin.request('PATCH', '/api/v1/settings/core', { allowSvg: true })).statusCode,
    ).toBe(200);
    try {
      const res = await author.upload('/api/v1/media', 'logo.svg', svg, 'image/svg+xml');
      expect(res.statusCode).toBe(201);
      const media = res.json();
      expect(media.mime).toBe('image/svg+xml');
      const file = await author.get(media.url);
      const body = file.body;
      expect(body).toContain('linearGradient');
      expect(body).toContain('stop-color="#22d3ee"');
      expect(body).not.toMatch(/script|onclick|foreignObject|evil\.example/);
      expect(file.headers['content-security-policy']).toContain('sandbox');
      // Another site keeps refusing them.
      expect(
        (await stranger.upload('/api/v1/media', 'logo.svg', svg, 'image/svg+xml')).statusCode,
      ).toBe(415);
    } finally {
      await admin.request('PATCH', '/api/v1/settings/core', { allowSvg: false });
    }
  });
});

describe('profile pictures', () => {
  it('crops the image, serves it on every site and replaces it', async () => {
    const res = await author.upload('/api/v1/profile/avatar', 'me.png', await png(600, 300));
    expect(res.statusCode).toBe(201);
    const { avatarUrl } = res.json();
    expect(avatarUrl).toMatch(/^\/media\/avatars\/[0-9a-f-]+\/[0-9a-f-]+\.webp$/);
    const image = await author.get(avatarUrl);
    expect(image.statusCode).toBe(200);
    const meta = await sharp(image.rawPayload).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);
    // Users belong to several sites: the picture is served on all of them.
    expect((await stranger.get(avatarUrl)).statusCode).toBe(200);
    expect((await author.get('/api/v1/auth/me')).json().user.avatarUrl).toBe(avatarUrl);

    const next = (
      await author.upload('/api/v1/profile/avatar', 'me2.png', await png(80, 80))
    ).json().avatarUrl;
    expect(next).not.toBe(avatarUrl);
    expect((await author.get(avatarUrl)).statusCode).toBe(404);

    const removed = await author.request('DELETE', '/api/v1/profile/avatar');
    expect(removed.json()).toEqual({ avatarUrl: null });
    expect((await author.get(next)).statusCode).toBe(404);
  });

  it('accepts only images', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
    const res = await author.upload('/api/v1/profile/avatar', 'me.pdf', pdf);
    expect(res.statusCode).toBe(415);
  });
});

describe('isolation', () => {
  it('does not serve or expose files of another site', async () => {
    const res = await author.upload('/api/v1/media', 'mine.png', await png(50, 50), 'image/png');
    const { id, url } = res.json();
    expect((await stranger.get(url)).statusCode).toBe(404);
    expect((await stranger.get(`/api/v1/media/${id}`)).statusCode).toBe(404);
    expect((await stranger.get('/api/v1/media')).json().items).toEqual([]);
  });

  it('rejects path traversal', async () => {
    for (const path of [
      `/media/${site.id}/../../etc/passwd`,
      `/media/${site.id}/%2e%2e/%2e%2e/etc/passwd`,
      `/media/${site.id}/..%2f..%2fetc%2fpasswd`,
    ]) {
      const res = await author.get(path);
      expect([400, 403, 404], path).toContain(res.statusCode);
      expect(res.body).not.toContain('root:x:0:0');
    }
  });
});

describe('camera data in photos (core 0.120)', () => {
  /** A photo as a phone saves it: camera, GPS position, turned by its EXIF. */
  const phonePhoto = (orientation = 6) =>
    sharp({ create: { width: 64, height: 32, channels: 3, background: '#884422' } })
      .jpeg()
      .withExif({
        IFD0: { Make: 'SecretCam', Model: 'X1' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '44/1 25/1 0/1' },
      })
      .withMetadata({ orientation })
      .toBuffer();

  it('removes EXIF, GPS and text, keeps the picture and its orientation', async () => {
    const jpeg = await phonePhoto();
    expect(jpeg.includes('SecretCam')).toBe(true);
    const clean = stripMetadata(jpeg, 'image/jpeg', 6);
    expect(clean.includes('SecretCam')).toBe(false);
    expect(clean.includes('GPS')).toBe(false);
    const meta = await sharp(clean).metadata();
    expect(meta).toMatchObject({ width: 64, height: 32, orientation: 6 });
    // The pixels are the same bytes: no new compression.
    const scan = (b: Buffer) => b.subarray(b.indexOf(Buffer.from([0xff, 0xda])));
    expect(scan(clean).equals(scan(jpeg))).toBe(true);

    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .png()
      .withExif({ IFD0: { Make: 'SecretCam' } })
      .toBuffer();
    const cleanPng = stripMetadata(png, 'image/png');
    expect(cleanPng.includes('SecretCam')).toBe(false);
    expect((await sharp(cleanPng).metadata()).width).toBe(8);

    const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .webp()
      .withExif({ IFD0: { Make: 'SecretCam' } })
      .toBuffer();
    const cleanWebp = stripMetadata(webp, 'image/webp');
    expect(cleanWebp.includes('SecretCam')).toBe(false);
    expect((await sharp(cleanWebp).metadata()).width).toBe(8);
    // Not a picture after all: given back as it is.
    expect(stripMetadata(Buffer.from('not a jpeg'), 'image/jpeg')).toEqual(
      Buffer.from('not a jpeg'),
    );
  });

  it('strips them at upload unless the site keeps them', async () => {
    const photo = await phonePhoto(1);
    const uploaded = (await admin.upload('/api/v1/media', 'phone.jpg', photo, 'image/jpeg')).json();
    const stored = (await admin.get(uploaded.url)).rawPayload;
    expect(stored.includes('SecretCam')).toBe(false);
    expect(uploaded.sizeBytes).toBeLessThan(photo.length);

    const saved = await admin.request('PATCH', '/api/v1/settings/core', {
      keepPhotoMetadata: true,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const other = await sharp(photo)
      .jpeg()
      .withExif({ IFD0: { Make: 'SecretCam' } })
      .toBuffer();
    const kept = (await admin.upload('/api/v1/media', 'kept.jpg', other, 'image/jpeg')).json();
    expect((await admin.get(kept.url)).rawPayload.includes('SecretCam')).toBe(true);
    await admin.request('PATCH', '/api/v1/settings/core', { keepPhotoMetadata: false });
  });
});
