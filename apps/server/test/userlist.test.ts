/**
 * The Userlist plugin (shipped on its own): administrators get the users by
 * role as an .eml draft or a CSV made in the browser, the exports are
 * recorded, and sending from the site works only once turned on.
 */
import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlugin, installPlugin } from '@cleitext/cli';
import type { DatabaseClient } from '@cleitext/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MailService } from '../src/mail/mail.service.js';
import {
  ownerDatabase,
  seedSite,
  seedUser,
  startTestApp,
  TestClient,
  type SeededSite,
} from './helpers.js';

const PASSWORD = 'correct horse battery staple';
const pluginsRoot = fileURLToPath(new URL('../../../plugins', import.meta.url));

let app: NestFastifyApplication;
let owner: DatabaseClient;
let site: SeededSite;
let admin: TestClient;
let editor: TestClient;
let mail: MailService;

beforeAll(async () => {
  owner = ownerDatabase();
  const pluginsPath = await mkdtemp(join(tmpdir(), 'cleitext-plugins-'));
  const source = join(await mkdtemp(join(tmpdir(), 'userlist-src-')), 'userlist');
  await cp(join(pluginsRoot, 'userlist'), source, {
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
  mail = app.get(MailService);
  site = await seedSite(owner, 'userlist');
  await seedUser(owner, {
    email: 'admin@userlist.test',
    password: PASSWORD,
    site,
    role: 'administrator',
  });
  await seedUser(owner, {
    email: 'editor@userlist.test',
    password: PASSWORD,
    site,
    role: 'editor',
  });
  admin = new TestClient(app, site.host, '10.71.0.1');
  await admin.login('admin@userlist.test', PASSWORD);
  editor = new TestClient(app, site.host, '10.71.0.2');
  await editor.login('editor@userlist.test', PASSWORD);
  expect((await admin.post('/api/v1/plugins/userlist/activate')).statusCode).toBe(200);
});

afterAll(async () => {
  await app?.close();
  await owner?.close();
});

describe('userlist', () => {
  it('is only for administrators', async () => {
    expect((await editor.get('/api/v1/ext/userlist/state')).statusCode).toBe(403);
    expect(
      (await editor.post('/api/v1/ext/userlist/log', { kind: 'eml', count: 1 })).statusCode,
    ).toBe(403);
  });

  it('records the exports, newest first', async () => {
    const eml = await admin.post('/api/v1/ext/userlist/log', {
      kind: 'eml',
      count: 2,
      roles: ['author', 'editor'],
    });
    expect(eml.statusCode, eml.body).toBe(204);
    await admin.post('/api/v1/ext/userlist/log', { kind: 'csv', count: 2, roles: ['author'] });
    const state = (await admin.get('/api/v1/ext/userlist/state')).json();
    expect(state.sendFromSite).toBe(false);
    expect(state.log.map((e: { kind: string }) => e.kind)).toEqual(['csv', 'eml']);
    expect(state.log[1]).toMatchObject({
      count: 2,
      roles: ['author', 'editor'],
      userName: 'admin',
    });
    expect(
      (await admin.post('/api/v1/ext/userlist/log', { kind: 'pdf', count: 1 })).statusCode,
    ).toBe(400);
  });

  it('sends from the site only once turned on, one email per person', async () => {
    const message = {
      subject: '{site}: nuovo accesso',
      text: 'Ciao {name}, accedi da {login}',
      site: 'Geekpress',
      login: 'https://userlist.test/cl-admin/',
      roles: ['editor'],
      recipients: [
        { email: 'lia@selectra.test', name: 'Lia' },
        { email: 'mario@papernest.test', name: 'Mario' },
      ],
    };
    const off = await admin.post('/api/v1/ext/userlist/send', message);
    expect(off.statusCode).toBe(403);

    const on = await admin.request('PATCH', '/api/v1/plugins/userlist/settings', {
      send_from_site: true,
    });
    expect(on.statusCode, on.body).toBe(200);
    mail.outbox.length = 0;
    const sent = await admin.post('/api/v1/ext/userlist/send', message);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json()).toEqual({ sent: 2, failed: [] });
    expect(mail.outbox).toHaveLength(2);
    const lia = mail.outbox.find((m) => String(m.to).includes('lia@selectra.test'))!;
    expect(lia.subject).toBe('Geekpress: nuovo accesso');
    expect(lia.text).toContain('Ciao Lia, accedi da https://userlist.test/cl-admin/');
    // Each person gets their own email: no one sees the others.
    expect(String(lia.to)).not.toContain('mario');
    const state = (await admin.get('/api/v1/ext/userlist/state')).json();
    expect(state.log[0]).toMatchObject({ kind: 'send', count: 2, failed: 0 });
  });
});
