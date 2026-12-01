/**
 * The official Accesso dinamico plugin (issue #26): with a secret word set,
 * the admin's sign-in works only with the pass given by the site's secret
 * address, through `form.challenge`, `form.verify` and a public route that
 * leaves other addresses to the site (plugin API 1.69).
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
const EMAIL = 'admin@accesso.test';
const WORD = 'porta-7k2q9';
const pluginsRoot = fileURLToPath(new URL('../../../plugins', import.meta.url));

let app: NestFastifyApplication;
let owner: DatabaseClient;
let site: SeededSite;
let admin: TestClient;
let n = 0;
/** A new browser each time, from its own address (the core limits failed sign-ins by address). */
const browser = () => new TestClient(app, site.host, `10.62.0.${++n}`);

/** The pass the secret address gives, as its page hands it to the script. */
async function passFrom(client: TestClient): Promise<string> {
  const page = await client.get(`/${WORD}`);
  expect(page.statusCode).toBe(200);
  expect(page.headers['cache-control']).toContain('no-store');
  const pass = /data-pass="([^"]+)"/.exec(page.body)?.[1];
  expect(pass).toBeTruthy();
  expect(page.body).toContain('data-to="/cl-admin/"');
  return pass!;
}

beforeAll(async () => {
  owner = ownerDatabase();
  const pluginsPath = await mkdtemp(join(tmpdir(), 'cleitext-plugins-'));
  const source = join(await mkdtemp(join(tmpdir(), 'accesso-src-')), 'accesso-dinamico');
  await cp(join(pluginsRoot, 'accesso-dinamico'), source, {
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
  site = await seedSite(owner, 'accesso');
  await seedUser(owner, { email: EMAIL, password: PASSWORD, site, role: 'administrator' });
  admin = browser();
  expect((await admin.login(EMAIL, PASSWORD)).statusCode).toBe(200);
  const on = await admin.post('/api/v1/plugins/accesso-dinamico/activate');
  expect(on.statusCode, on.body).toBe(200);
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

describe('Accesso dinamico', () => {
  it('changes nothing until a secret word is set', async () => {
    expect((await browser().login(EMAIL, PASSWORD)).statusCode).toBe(200);
    const challenge = await browser().get('/api/v1/auth/challenge?form=core/admin-login');
    expect(challenge.json()).toEqual({ html: '' });
    expect((await browser().get(`/${WORD}`)).statusCode).toBe(404);
  });

  it('refuses a word too short to protect anything', async () => {
    const saved = await admin.request('PATCH', '/api/v1/plugins/accesso-dinamico/settings', {
      word: 'corta',
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await browser().login(EMAIL, PASSWORD)).statusCode).toBe(200);
  });

  it('with a word, signs in only after the secret address', async () => {
    const saved = await admin.request('PATCH', '/api/v1/plugins/accesso-dinamico/settings', {
      word: WORD,
      hours: 24,
    });
    expect(saved.statusCode, saved.body).toBe(200);

    const bot = browser();
    const refused = await bot.login(EMAIL, PASSWORD);
    expect(refused.statusCode).toBe(400);
    expect(refused.body).toContain('Open the site');
    const forged = await bot.post('/api/v1/auth/login', {
      email: EMAIL,
      password: PASSWORD,
      accesso_dinamico: `${Math.floor(Date.now() / 1000) + 3600}.${'a'.repeat(43)}`,
    });
    expect(forged.statusCode).toBe(400);
    // Lost password too, by default.
    const lost = await bot.post('/api/v1/auth/password/forgot', { email: EMAIL });
    expect(lost.statusCode).toBe(400);

    const me = browser();
    const challenge = (await me.get('/api/v1/auth/challenge?form=core/admin-login')).json();
    expect(challenge.html).toContain('name="accesso_dinamico"');
    expect(challenge.html).toMatch(/<script src="[^"]*accesso\.js/);
    const pass = await passFrom(me);
    const signedIn = await me.post('/api/v1/auth/login', {
      email: EMAIL,
      password: PASSWORD,
      accesso_dinamico: pass,
    });
    expect(signedIn.statusCode, signedIn.body).toBe(200);
    // The session already open keeps working.
    expect((await admin.get('/api/v1/auth/me')).statusCode).toBe(200);
  });

  it('leaves the other one-word addresses to the site', async () => {
    const other = await browser().get('/a-page-that-is-not-there');
    expect(other.statusCode).toBe(404);
    expect(other.body).not.toContain('data-pass');
    expect((await browser().get('/')).statusCode).toBe(200);
  });

  it('a new word makes the old passes useless', async () => {
    const me = browser();
    const pass = await passFrom(me);
    await admin.request('PATCH', '/api/v1/plugins/accesso-dinamico/settings', {
      word: 'nuova-parola-42',
    });
    const fresh = await browser().get('/nuova-parola-42');
    expect(fresh.statusCode).toBe(200);
    const login = await me.post('/api/v1/auth/login', {
      email: EMAIL,
      password: PASSWORD,
      accesso_dinamico: pass,
    });
    expect(login.statusCode).toBe(400);
    expect((await browser().get(`/${WORD}`)).statusCode).toBe(404);
  });
});
