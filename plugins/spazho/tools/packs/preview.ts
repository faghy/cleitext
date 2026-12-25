/**
 * Renders a pack's still for the classic page (`preview.webp`, 1280×720) with
 * our own engine in a headless browser: the start viewpoint, without buttons.
 * Then run the pack's generator again, so LICENSES.json lists the still.
 *
 *   pnpm cleitext plugin:build ./plugins/spazho   (the engine in dist/public)
 *   node tools/packs/preview.ts datacenter
 *   node tools/packs/datacenter.ts
 *
 * Packs of another plugin: `PACKS_DIR=<its src/public/packs> node tools/packs/preview.ts shop`.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const id = process.argv[2] ?? 'datacenter';
if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Not a pack id: ${id}`);
// Another plugin's packs (Spazho Pro): PACKS_DIR=<its src/public/packs>.
const PACK = join(process.env.PACKS_DIR ?? join(ROOT, 'src/public/packs'), id);
const ENGINE = join(ROOT, 'dist/public/viewer.mjs');
const ORIGIN = 'http://pack.invalid';

const space = JSON.parse(readFileSync(join(PACK, 'space.json'), 'utf8'));
const page_ = `<!doctype html><meta charset="utf-8"><title>preview</title>
<style>html,body{margin:0;background:#000}.spazho-layer,.spazho-top,.spazho-nav,.spazho-status{display:none!important}</style>
<script type="module">
  import { Viewer } from '/viewer.mjs';
  await Viewer.open({ space: ${JSON.stringify(space)}, baseUrl: '/pack/', resolved: {}, locale: 'it' });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  document.title = 'ready';
</script>`;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.route(`${ORIGIN}/**`, async (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === '/') return route.fulfill({ body: page_, contentType: 'text/html' });
  if (path === '/viewer.mjs')
    return route.fulfill({ body: readFileSync(ENGINE), contentType: 'text/javascript' });
  const file = /^\/pack\/([a-z0-9._-]+)$/.exec(path)?.[1];
  if (file && !file.includes('..'))
    return route.fulfill({
      body: readFileSync(join(PACK, file)),
      contentType: 'application/octet-stream',
    });
  return route.fulfill({ status: 404 });
});
page.on('pageerror', (e) => console.error(e));
await page.goto(`${ORIGIN}/`);
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60_000 });
await page.waitForTimeout(300);
const png = await page.screenshot({ type: 'png' });
// WebP through the browser's own encoder: no image library in the repository.
const webp = await page.evaluate(async (b64) => {
  const img = new Image();
  img.src = `data:image/png;base64,${b64}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.drawImage(img, 0, 0);
  return c.toDataURL('image/webp', 0.8).split(',')[1]!;
}, png.toString('base64'));
await browser.close();
const out = Buffer.from(webp, 'base64');
writeFileSync(join(PACK, 'preview.webp'), out);
console.log(`${id}: preview.webp ${(out.length / 1024).toFixed(0)} KB`);
