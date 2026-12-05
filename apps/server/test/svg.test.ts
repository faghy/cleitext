/** SVG uploads when enabled (RF-MED-09): sanitized, served without scripts. */
import type { DatabaseClient } from '@cleitext/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { looksLikeSvg, sanitizeSvg } from '../src/media/media-types.js';
import { ownerDatabase, seedSite, seedUser, startTestApp, TestClient } from './helpers.js';

const PASSWORD = 'correct horse battery staple';
const EVIL = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" onload="alert(1)">
  <script>alert(2)</script>
  <style>circle { fill: url(https://evil.example/x) }</style>
  <foreignObject><iframe src="https://evil.example"></iframe></foreignObject>
  <defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs>
  <circle cx="5" cy="5" r="4" fill="url(#g)" onclick="alert(3)"/>
  <use xlink:href="https://evil.example/sprite.svg#a"/>
  <use href="#g"/>
  <a href="javascript:alert(4)"><text x="1" y="9">Hi</text></a>
</svg>`;

// Adobe Illustrator always writes a DOCTYPE with an internal subset of entities.
const ILLUSTRATOR = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 24.3.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
${Array.from({ length: 40 }, (_, i) => `\t<!ENTITY ns_${i} "http://ns.adobe.com/Extensibility/${i}.0/">`).join('\n')}
\t<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
\t<!ENTITY xxe SYSTEM "file:///etc/passwd">
]>
<svg version="1.1" xmlns:x="&ns_0;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" width="20" height="10">
  <title>&lol2;&xxe;</title><rect width="5" height="5"/>
</svg>`;

let app: NestFastifyApplication;
let owner: DatabaseClient;
let author: TestClient;

beforeAll(async () => {
  app = await startTestApp({ env: { MEDIA_ALLOW_SVG: 'true' } });
  owner = ownerDatabase();
  const site = await seedSite(owner, 'svg');
  await seedUser(owner, { email: 'author@svg.test', password: PASSWORD, site, role: 'author' });
  author = new TestClient(app, site.host, '10.38.0.1');
  await author.login('author@svg.test', PASSWORD);
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

describe('SVG', () => {
  it('keeps the drawing and drops everything active', () => {
    const clean = sanitizeSvg(EVIL);
    expect(clean).toContain('viewBox="0 0 10 10"');
    expect(clean).toContain('<circle cx="5" cy="5" r="4" fill="url(#g)"');
    expect(clean).toContain('<use href="#g"');
    expect(clean).toContain('stop-color="red"');
    expect(clean).not.toMatch(
      /script|onload|onclick|style|foreignObject|iframe|evil\.example|javascript/i,
    );
  });

  it('recognizes Illustrator files and drops their DOCTYPE and entities', () => {
    expect(ILLUSTRATOR.indexOf('<svg')).toBeGreaterThan(1024);
    expect(looksLikeSvg(Buffer.from(ILLUSTRATOR))).toBe(true);
    expect(looksLikeSvg(Buffer.from('<!DOCTYPE html [ <!ENTITY a "b"> ]><html></html>'))).toBe(
      false,
    );
    expect(looksLikeSvg(Buffer.from('<!-- x --><p>not an svg</p>'))).toBe(false);
    const clean = sanitizeSvg(ILLUSTRATOR);
    expect(clean).toMatch(/^<svg /);
    expect(clean).toContain('<rect width="5" height="5"');
    expect(clean).not.toMatch(/DOCTYPE|ENTITY|passwd|\]>|lollol/);
  });

  it('accepts an Illustrator upload', async () => {
    const res = await author.upload(
      '/api/v1/media',
      'drawing-ai.svg',
      Buffer.from(ILLUSTRATOR),
      'image/svg+xml',
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ mime: 'image/svg+xml', width: 20 });
    const file = await author.get(res.json().url);
    expect(file.body).not.toMatch(/ENTITY|passwd/);
  });

  it('stores sanitized SVG and serves it with a sandbox policy', async () => {
    const res = await author.upload(
      '/api/v1/media',
      'drawing.svg',
      Buffer.from(EVIL),
      'image/svg+xml',
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ mime: 'image/svg+xml', kind: 'image', width: 10 });
    const file = await author.get(res.json().url);
    expect(file.body).not.toContain('alert');
    expect(file.headers['content-security-policy']).toContain('sandbox');
  });
});
