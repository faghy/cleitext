/**
 * Sigyl (paid plugin of the private catalog, next to this checkout) with
 * Cleishop: keys made when an order is paid and shown in Cleishop's email,
 * activations through the signed API, a renewal once per line and undone
 * by a refund, a stock list that runs out and is refilled, keys revoked
 * with a refunded order. Skipped when the private catalog is not there.
 */
import { existsSync } from 'node:fs';
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicKey, verify } from 'node:crypto';
import { buildPlugin, installPlugin } from '@cleitext/cli';
import { settings, withSiteContext, type DatabaseClient } from '@cleitext/db';
import { licenseStorageKey } from '@cleitext/shared';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MailService } from '../src/mail/mail.service.js';
import { ownerDatabase, seedSite, seedUser, startTestApp, TestClient } from './helpers.js';

const PASSWORD = 'correct horse battery staple';
const pluginsRoot = fileURLToPath(new URL('../../../plugins', import.meta.url));
const sigylDir = fileURLToPath(
  new URL('../../../../cleitext-catalog-private/plugins/sigyl', import.meta.url),
);
const SHOP = '/api/v1/ext/shop';
const SIGYL = '/api/v1/ext/sigyl';

let app: NestFastifyApplication;
let owner: DatabaseClient;
let admin: TestClient;
let host: string;
let siteId: string;
let appProduct: string;
let renewal: string;
let boxed: string;
let publicKey: string;

async function install(source: string, pluginsPath: string, appRole: string, copy: boolean) {
  let dir = source;
  if (copy) {
    dir = join(await mkdtemp(join(tmpdir(), 'plugin-src-')), source.split('/').pop()!);
    await cp(source, dir, {
      recursive: true,
      filter: (f) => !f.includes('node_modules') && !f.includes('.build-lock'),
    });
  }
  await buildPlugin(dir);
  await installPlugin(owner.db, { source: dir, pluginsPath, appRole });
}

async function product(title: string, data: Record<string, unknown>) {
  const { id } = (await admin.post('/api/v1/entries', { type: 'product', title })).json() as {
    id: string;
  };
  const saved = await admin.request('PUT', `${SHOP}/products/${id}`, { product: data });
  expect(saved.statusCode, saved.body).toBe(200);
  expect((await admin.post(`/api/v1/entries/${id}/publish`)).statusCode).toBe(200);
  return id;
}

const billing = {
  email: 'Anna@Example.test',
  'billing.firstName': 'Anna',
  'billing.lastName': 'Rossi',
  'billing.address1': 'Via Roma 1',
  'billing.city': 'Varazze',
  'billing.postcode': '17019',
  'billing.province': 'Savona',
  'billing.country': 'IT',
  'billing.phone': '019 123456',
  payment: 'bacs',
  terms: '1',
  // Licenses are digital: supplied now, without the withdrawal (Cleishop 1.25).
  digitalConsent: '1',
};

async function buy(link: string, ip: string): Promise<string> {
  const anna = new TestClient(app, host, ip);
  const added = await anna.request('GET', link);
  expect(added.statusCode, added.body).toBe(303);
  const placed = await anna.postForm('/checkout', billing);
  expect(placed.statusCode, placed.body).toBe(303);
  return (await admin.get(`${SHOP}/orders`)).json().items[0].id as string;
}

const setStatus = async (id: string, status: string) => {
  const done = await admin.request('PATCH', `${SHOP}/orders/${id}/status`, { status });
  expect(done.statusCode, done.body).toBe(200);
};

interface KeyItem {
  id: string;
  status: string;
  orderId: string | null;
  expiresAt: string | null;
  productName: string;
}
const keysOf = async (query = '') =>
  (await admin.get(`${SIGYL}/keys?${query}`)).json().items as KeyItem[];

const call = (path: string, body: Record<string, unknown>, ip = '10.98.0.50') =>
  new TestClient(app, host, ip).request('POST', `${SIGYL}/v1/${path}`, body, {
    csrf: false,
    origin: null,
  });

/** The code of an API answer: only the signed payload says it. */
const codeOf = (res: { json(): { payload: string } }) =>
  JSON.parse(res.json().payload).code as string;

const signedBy = (answer: { payload: string; signature: string }) =>
  verify(
    null,
    Buffer.from(answer.payload),
    createPublicKey(publicKey),
    Buffer.from(answer.signature, 'base64'),
  );

describe.skipIf(!existsSync(sigylDir))('Sigyl with Cleishop', () => {
  beforeAll(async () => {
    owner = ownerDatabase();
    const pluginsPath = await mkdtemp(join(tmpdir(), 'cleitext-plugins-'));
    const appRole = new URL(inject('appUrl')).username;
    await install(join(pluginsRoot, 'shop'), pluginsPath, appRole, true);
    await install(sigylDir, pluginsPath, appRole, false);
    app = await startTestApp({ pluginsPath });
    const site = await seedSite(owner, 'sigyl-cleishop');
    host = site.host;
    siteId = site.id;
    await seedUser(owner, {
      email: 'admin@sigyl-cleishop.test',
      password: PASSWORD,
      site,
      role: 'administrator',
    });
    // A license for the site, as after an activation.
    await withSiteContext(owner.db, siteId, (tx) =>
      tx.insert(settings).values({
        siteId,
        namespace: 'licenses',
        key: licenseStorageKey('plugin', 'sigyl'),
        value: {
          key: 'local',
          activation: 'local',
          server: 'https://cleitext.com/api/v1/ext/store/v1',
          keyHint: 'LOCAL',
          activatedAt: new Date().toISOString(),
          updatesUntil: null,
          seats: { used: 1, total: 1 },
          renewUrl: null,
        },
      }),
    );
    admin = new TestClient(app, host, '10.98.0.1');
    await admin.login('admin@sigyl-cleishop.test', PASSWORD);
    for (const slug of ['shop', 'sigyl']) {
      const on = await admin.post(`/api/v1/plugins/${slug}/activate`);
      expect(on.statusCode, on.body).toBe(200);
    }
    await admin.request('PATCH', '/api/v1/plugins/shop/settings', {
      termsUrl: 'http://sigyl-cleishop.test/terms',
    });
    const payments = await admin.request('PUT', `${SHOP}/payments`, {
      bacs: {
        enabled: true,
        accounts: [{ accountName: 'Molinari', iban: 'IT60X0542811101000000123456' }],
      },
    });
    expect(payments.statusCode, payments.body).toBe(200);
    appProduct = await product('Notes app', { sku: 'NOTES', regularPrice: '49', virtual: true });
    renewal = await product('Notes renewal', { sku: 'NOTES-R', regularPrice: '19', virtual: true });
    boxed = await product('Office suite', { sku: 'SUITE', regularPrice: '99', virtual: true });

    const generator = await admin.request('POST', `${SIGYL}/generators`, {
      name: 'Notes',
      config: { prefix: 'NOTE-', blocks: 4, blockLength: 5 },
    });
    expect(generator.statusCode, generator.body).toBe(201);
    const config = await admin.request('PUT', `${SIGYL}/products`, {
      productId: appProduct,
      label: 'Notes app',
      sku: 'NOTES',
      mode: 'generator',
      generatorId: generator.json().id,
      maxActivations: 2,
      validity: { unit: 'years', amount: 1 },
      renewalProductId: renewal,
    });
    expect(config.statusCode, config.body).toBe(200);
    const settingsAnswer = await admin.get(`${SIGYL}/settings`);
    publicKey = settingsAnswer.json().publicKey;
    expect(publicKey).toContain('BEGIN PUBLIC KEY');
  }, 300_000);

  afterAll(async () => {
    await app?.close();
    await owner?.close();
  });

  let keyId = '';
  let key = '';
  let paid = '';

  it('gives a key when the order is paid, in Cleishop’s email, once', async () => {
    paid = await buy(`/cart/add?product=${appProduct}`, '10.98.0.2');
    expect(await keysOf()).toEqual([]);
    const outbox = app.get(MailService).outbox;
    const before = outbox.length;
    await setStatus(paid, 'processing');
    const [made] = await keysOf();
    expect(made).toMatchObject({ status: 'delivered', orderId: paid, productName: 'Notes app' });
    keyId = made!.id;
    key = (await admin.request('POST', `${SIGYL}/keys/${keyId}/reveal`)).json().key;
    expect(key).toMatch(/^NOTE-[A-Z0-9]{5}(-[A-Z0-9]{5}){3}$/);
    const sent = outbox.slice(before).filter((m) => m.to === 'anna@example.test');
    // Shown in Cleishop's order email: no second email from Sigyl.
    expect(sent.filter((m) => m.text.includes(key))).toHaveLength(1);
    await setStatus(paid, 'completed');
    expect(await keysOf()).toHaveLength(1);
    const detail = (await admin.get(`${SIGYL}/keys/${keyId}`)).json();
    expect(detail.events.map((e: { kind: string }) => e.kind)).toEqual(
      expect.arrayContaining(['sold', 'delivered', 'shown']),
    );
  });

  it('activates up to the limit, with signed answers', async () => {
    const one = await call('activate', { key, instance: 'laptop-1', label: 'Laptop', nonce: 'n1' });
    expect(one.statusCode, one.body).toBe(200);
    const body = one.json();
    // Only what is signed: nothing a client acts on lies outside the signature.
    expect(Object.keys(body).sort()).toEqual(['algorithm', 'payload', 'signature']);
    expect(codeOf(one)).toBe('activated');
    expect(signedBy(body)).toBe(true);
    expect(JSON.parse(body.payload)).toMatchObject({
      ok: true,
      nonce: 'n1',
      instance: 'laptop-1',
      license: { id: keyId, status: 'active', maxActivations: 2, activations: 1, state: 'valid' },
    });
    expect(codeOf(await call('activate', { key, instance: 'laptop-1' }))).toBe('already_active');
    expect(codeOf(await call('activate', { key, instance: 'desk-2' }))).toBe('activated');
    const full = await call('activate', { key, instance: 'phone-3' });
    expect(full.statusCode).toBe(409);
    expect(codeOf(full)).toBe('limit_reached');
    expect(signedBy(full.json())).toBe(true);
    expect(codeOf(await call('deactivate', { key, instance: 'laptop-1' }))).toBe('deactivated');
    expect(codeOf(await call('validate', { key, instance: 'desk-2' }))).toBe('valid');
    expect((await call('validate', { key, instance: 'laptop-1' })).statusCode).toBe(404);
    const unknown = await call('validate', { key: 'NOTE-NOPE' });
    expect(unknown.statusCode).toBe(404);
    expect(codeOf(unknown)).toBe('invalid_key');
  });

  it('renews the key named by the renewal link once, and undoes it with a refund', async () => {
    const before = Date.parse((await keysOf()).find((k) => k.id === keyId)!.expiresAt!);
    const order = await buy(`/cart/add?product=${renewal}&ref=${keyId}`, '10.98.0.3');
    await setStatus(order, 'processing');
    await setStatus(order, 'completed');
    const keys = await keysOf();
    expect(keys).toHaveLength(1);
    const after = Date.parse(keys[0]!.expiresAt!);
    expect(after - before).toBeGreaterThan(360 * 86_400_000);
    expect(after - before).toBeLessThan(370 * 86_400_000);
    await setStatus(order, 'refunded');
    expect(Date.parse((await keysOf())[0]!.expiresAt!)).toBe(before);
    expect((await keysOf())[0]!.status).toBe('active');
  });

  it('waits for stock, then delivers the missing key by email', async () => {
    const list = (
      await admin.request('POST', `${SIGYL}/stock-lists`, { name: 'Suite', lowStock: 0 })
    ).json();
    const imported = await admin.request('POST', `${SIGYL}/stock-lists/${list.id}/import`, {
      text: 'SUITE-AAAA-1111\nSUITE-AAAA-1111\n',
    });
    expect(imported.json()).toMatchObject({ added: 1, duplicates: [2] });
    const config = await admin.request('PUT', `${SIGYL}/products`, {
      productId: boxed,
      label: 'Office suite',
      mode: 'stock',
      stockListId: list.id,
      maxActivations: 1,
      validity: { unit: 'lifetime', amount: 1 },
    });
    expect(config.statusCode, config.body).toBe(200);
    const order = await buy(`/cart/add?product=${boxed}&quantity=2`, '10.98.0.4');
    await setStatus(order, 'processing');
    expect(await keysOf(`list=${list.id}&status=delivered`)).toHaveLength(1);
    expect((await admin.get(`${SIGYL}/overview`)).json().waitingOrders).toBe(1);
    const again = await admin.request('POST', `${SIGYL}/stock-lists/${list.id}/import`, {
      text: 'SUITE-AAAA-1111\nSUITE-BBBB-2222\n',
    });
    expect(again.json()).toMatchObject({ added: 1, existing: [1] });
    const outbox = app.get(MailService).outbox;
    const before = outbox.length;
    const delivered = await admin.request('POST', `${SIGYL}/orders/${order}/deliver`);
    expect(delivered.json()).toMatchObject({ state: 'done', assigned: 1, emailed: 1 });
    expect(outbox.slice(before).some((m) => m.text.includes('SUITE-BBBB-2222'))).toBe(true);
    expect((await admin.get(`${SIGYL}/overview`)).json().waitingOrders).toBe(0);
    const owned = await keysOf(`list=${list.id}`);
    expect(owned.map((k) => k.status).sort()).toEqual(['delivered', 'delivered']);
    expect(owned.every((k) => k.expiresAt === null)).toBe(true);

    await setStatus(order, 'refunded');
    expect((await keysOf(`list=${list.id}`)).map((k) => k.status)).toEqual(['revoked', 'revoked']);
    const revoked = await call('validate', { key: 'SUITE-BBBB-2222' });
    expect(revoked.statusCode).toBe(403);
    expect(codeOf(revoked)).toBe('revoked');
  });

  it('finds keys by the whole key, and exports them', async () => {
    expect((await keysOf(`q=${encodeURIComponent(key)}`)).map((k) => k.id)).toEqual([keyId]);
    const csv = await admin.get(`${SIGYL}/export.csv?full=1`);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain(key);
  });
  it('renews again an order paid after a cancellation, and never turns a renewal into a key', async () => {
    const expiry = async () => Date.parse((await keysOf()).find((k) => k.id === keyId)!.expiresAt!);
    const before = await expiry();
    const year = (ms: number) => ms > 360 * 86_400_000 && ms < 370 * 86_400_000;
    const order = await buy(`/cart/add?product=${renewal}&ref=${keyId}`, '10.98.0.5');
    await setStatus(order, 'processing');
    expect(year((await expiry()) - before)).toBe(true);
    await setStatus(order, 'cancelled');
    expect(await expiry()).toBe(before);
    // Paid again: the renewal applies again (it had been undone).
    await setStatus(order, 'processing');
    expect(year((await expiry()) - before)).toBe(true);
    // The key is revoked; the renewal order, cancelled and paid again, gives no new key.
    const total = (await keysOf()).length;
    await admin.request('POST', `${SIGYL}/keys/bulk`, { ids: [keyId], action: 'revoke' });
    await setStatus(order, 'cancelled');
    await setStatus(order, 'processing');
    const after = await keysOf();
    expect(after).toHaveLength(total);
    expect(after.filter((k) => k.orderId === order)).toEqual([]);
    expect(after.find((k) => k.id === keyId)!.status).toBe('revoked');
    await admin.request('POST', `${SIGYL}/keys/bulk`, { ids: [keyId], action: 'restore' });
  });

  it('shows keys in the account that placed the order, never by email alone', async () => {
    const site = { id: siteId, host } as Parameters<typeof seedUser>[1]['site'];
    await seedUser(owner, {
      email: 'bob@example.test',
      password: PASSWORD,
      site,
      role: 'subscriber',
    });
    await seedUser(owner, {
      email: 'anna@example.test',
      password: PASSWORD,
      site,
      role: 'subscriber',
    });
    const bob = new TestClient(app, host, '10.98.0.6');
    await bob.login('bob@example.test', PASSWORD);
    expect((await bob.request('GET', `/cart/add?product=${appProduct}`)).statusCode).toBe(303);
    const placed = await bob.postForm('/checkout', { ...billing, email: 'bob@example.test' });
    expect(placed.statusCode, placed.body).toBe(303);
    const order = (await admin.get(`${SHOP}/orders`)).json().items[0].id as string;
    await setStatus(order, 'processing');
    const [bobs] = (await keysOf()).filter((k) => k.orderId === order);
    const bobKey = (await admin.request('POST', `${SIGYL}/keys/${bobs!.id}/reveal`)).json().key;
    expect(codeOf(await call('activate', { key: bobKey, instance: 'bob-pc' }))).toBe('activated');
    const page = await bob.get('/account/licenses');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(bobKey);
    const activation = /name="activation" value="([0-9a-f-]{36})"/.exec(page.body)![1]!;

    // Anna's guest orders are hers by email only: a new account with that address sees nothing.
    const anna = new TestClient(app, host, '10.98.0.7');
    await anna.login('anna@example.test', PASSWORD);
    const hers = await anna.get('/account/licenses');
    expect(hers.body).not.toContain(key);
    expect(hers.body).not.toContain(bobKey);
    const away = await anna.postForm('/account/licenses/deactivate', { activation });
    expect(away.headers.location).toContain('done=0');
    expect(codeOf(await call('validate', { key: bobKey, instance: 'bob-pc' }))).toBe('valid');
    const gone = await bob.postForm('/account/licenses/deactivate', { activation });
    expect(gone.headers.location).toContain('done=1');
  });

  it('puts back in stock only keys never activated, and emails keys once', async () => {
    const saved = await admin.request('PUT', `${SIGYL}/settings`, { returnToStock: true });
    expect(saved.statusCode, saved.body).toBe(200);
    const [list] = (await admin.get(`${SIGYL}/stock-lists`)).json() as { id: string }[];
    await admin.request('POST', `${SIGYL}/stock-lists/${list!.id}/import`, {
      text: 'SUITE-CCCC-3333\nSUITE-DDDD-4444\n',
    });
    const order = await buy(`/cart/add?product=${boxed}&quantity=2`, '10.98.0.8');
    await setStatus(order, 'processing');
    const sold = (await keysOf(`list=${list!.id}`)).filter((k) => k.orderId === order);
    expect(sold.map((k) => k.status)).toEqual(['delivered', 'delivered']);
    const used = sold[0]!;
    const text = (await admin.request('POST', `${SIGYL}/keys/${used.id}/reveal`)).json().key;
    expect(codeOf(await call('activate', { key: text, instance: 'office-1' }))).toBe('activated');
    expect(codeOf(await call('deactivate', { key: text, instance: 'office-1' }))).toBe(
      'deactivated',
    );
    // Delivered already: asking again sends nothing.
    expect((await admin.request('POST', `${SIGYL}/orders/${order}/deliver`)).json().emailed).toBe(
      0,
    );
    await setStatus(order, 'refunded');
    const after = await keysOf(`list=${list!.id}`);
    expect(after.find((k) => k.id === used.id)!.status).toBe('revoked');
    expect(after.find((k) => k.id === sold[1]!.id)!.status).toBe('available');
    await admin.request('PUT', `${SIGYL}/settings`, {});
  });
});
