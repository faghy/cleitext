/**
 * Cleishop's one screen for a product (Cleishop 1.28, plugin API 1.84): Add
 * product opens a draft in the block editor that starts with the synced
 * pattern of the settings; the «Product» panel under the content changes the
 * price, and the editor's own Save keeps the entry and the product together.
 * The plugin is installed fresh and uninstalled at the end.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { api, removeEntries, signIn } from './fixtures/api.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));

function cli(...args: string[]) {
  execFileSync('node', ['--env-file-if-exists=.env', 'packages/cli/dist/bin.js', ...args], {
    cwd: root,
    stdio: 'pipe',
  });
}

test.describe.configure({ mode: 'serial' });

const entries: string[] = [];
const patterns: string[] = [];

test.beforeAll(() => {
  try {
    cli('plugin:uninstall', 'shop', '--yes');
  } catch {
    // Not installed yet.
  }
  cli('plugin:install', 'plugins/shop', '--build');
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  try {
    await signIn(page);
    await removeEntries(page, entries);
    for (const id of patterns) await api(page, 'DELETE', `/patterns/${id}`).catch(() => undefined);
  } finally {
    await page.close();
    cli('plugin:uninstall', 'shop', '--yes');
  }
});

test('a product is made and edited in one screen, and saved with one button', async ({ page }) => {
  const stamp = Date.now();
  await signIn(page);
  await api(page, 'POST', '/plugins/shop/activate').catch(() => undefined);
  const pattern = await api<{ id: string }>(page, 'POST', '/patterns', {
    title: `Quote ${stamp}`,
    synced: true,
    document: {
      schema: 1,
      blocks: [
        {
          id: 'q',
          type: 'core/paragraph',
          v: 1,
          attrs: {},
          content: [{ text: `Ask for a quote ${stamp}` }],
        },
      ],
    },
  });
  patterns.push(pattern.id);
  await api(page, 'PATCH', '/plugins/shop/settings', { newProductPattern: `quote ${stamp}` });

  // Cleishop → Products → Add product: a draft in the block editor.
  await page.goto('/cl-admin/ext/shop/products');
  await page.getByRole('button', { name: /Add product|Aggiungi prodotto/ }).click();
  await page.waitForURL(/\/cl-admin\/entries\/[0-9a-f-]{36}/);
  const id = /entries\/([0-9a-f-]{36})/.exec(page.url())![1]!;
  entries.push(id);

  // It starts with the synced pattern.
  const canvas = page.frameLocator('iframe[name="editor-canvas"]');
  await expect(canvas.getByText(`Synced pattern: Quote ${stamp}`)).toBeVisible();

  // The product's data is under the content; the featured image box gives way to it.
  const panel = page.getByRole('region', { name: /Product|Prodotto/ });
  await expect(panel.getByRole('tab', { name: /Images|Immagini/ })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Set featured image|Imposta immagine/ }),
  ).toHaveCount(0);

  // The whole editor area scrolls, so the panel gets the full screen (0.135.2).
  const fields = page.getByRole('region', { name: /^(Fields|Campi)$/ });
  expect(await fields.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await panel.getByRole('tab', { name: /Prices and stock|Prezzi e magazzino/ }).click();
  // Scrolled to the end, the content moves up and the whole panel is in sight.
  const area = page.locator('div.overflow-y-auto', { has: fields }).first();
  await area.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  expect(await area.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const box = (await panel.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await area.evaluate((el) => el.scrollTo(0, 0));

  await page.locator('#entry-title').fill(`Panel product ${stamp}`);
  await panel.getByRole('tab', { name: /Prices and stock|Prezzi e magazzino/ }).click();
  await panel.getByLabel(/^(Selling price|Prezzo di vendita)/).fill('42');
  await panel.getByRole('tab', { name: /Images|Immagini/ }).click();
  await panel.getByLabel(/Short description|Descrizione breve/).fill(`Short ${stamp}`);

  // One Save for both.
  await page.getByRole('button', { name: /^(Save draft|Salva bozza)$/ }).click();
  await expect(page.getByText(/Draft saved\.|Bozza salvata\./)).toBeVisible();

  const product = await api<{ regularPrice: string | null }>(
    page,
    'GET',
    `/ext/shop/products/${id}`,
  );
  expect(Number(product.regularPrice)).toBe(42);
  const entry = await api<{ title: string; revision: { excerpt: string | null } }>(
    page,
    'GET',
    `/entries/${id}`,
  );
  expect(entry.title).toBe(`Panel product ${stamp}`);
  expect(entry.revision.excerpt).toBe(`Short ${stamp}`);

  // Old links to the product form open the same screen.
  // (Firefox may report the first load as aborted: the page moves on at once.)
  await page.goto(`/cl-admin/ext/shop/products?product=${id}`).catch(() => undefined);
  await expect(page).toHaveURL(new RegExp(`/cl-admin/entries/${id}`));
});
