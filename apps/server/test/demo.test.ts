/** A public demo (core 0.132): what reaches outside it is refused, the rest works. */
import type { DatabaseClient } from '@cleitext/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { demoRefuses } from '../src/common/demo.js';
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
let plain: NestFastifyApplication;
let owner: DatabaseClient;
let site: SeededSite;
let admin: TestClient;

beforeAll(async () => {
  app = await startTestApp({
    env: {
      CLEITEXT_DEMO: 'true',
      CLEITEXT_DEMO_LOGIN: 'demo@demo.test',
      CLEITEXT_DEMO_PASSWORD: PASSWORD,
    },
  });
  plain = await startTestApp();
  owner = ownerDatabase();
  site = await seedSite(owner, 'demo');
  await seedUser(owner, {
    email: 'demo@demo.test',
    password: PASSWORD,
    site,
    role: 'administrator',
  });
  admin = new TestClient(app, site.host, '10.15.0.1');
  await admin.login('demo@demo.test', PASSWORD);
});

afterAll(async () => {
  await app?.close();
  await plain?.close();
  await owner?.close();
});

describe('a public demo', () => {
  it('tells the sign-in page the account to use, and nothing on other servers', async () => {
    expect((await admin.get('/api/v1/auth/demo')).json()).toEqual({
      demo: true,
      login: 'demo@demo.test',
      password: PASSWORD,
    });
    const other = new TestClient(plain, site.host, '10.15.0.2');
    expect((await other.get('/api/v1/auth/demo')).json()).toEqual({
      demo: false,
      login: null,
      password: null,
    });
  });

  it('refuses uploads, packages, email settings and changes to the account', async () => {
    for (const [method, url, body] of [
      ['POST', '/api/v1/plugins/upload', {}],
      ['POST', '/api/v1/catalog/plugin/seo/install', {}],
      ['PUT', '/api/v1/settings/mail', { host: 'smtp.example.com' }],
      ['POST', '/api/v1/profile/password', { current: PASSWORD, password: 'x'.repeat(20) }],
      ['PATCH', '/api/v1/profile', { email: 'mine@example.com' }],
      ['POST', '/api/v1/users/invite', { email: 'friend@example.com', role: 'editor' }],
    ] as const) {
      const res = await admin.request(method, url, body);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json()).toMatchObject({ code: 'demo' });
    }
  });

  it('does not warn that emails cannot be sent: a demo keeps them in the log on purpose', async () => {
    const board = (await admin.get('/api/v1/dashboard')).json();
    expect(board.warnings.join(' ')).not.toContain('Emails cannot be sent');
  });

  it('lets the content be tried', async () => {
    const res = await admin.post('/api/v1/entries', {
      type: 'article',
      title: 'Tried in the demo',
    });
    expect(res.statusCode).toBeLessThan(300);
  });
});

describe('demoRefuses', () => {
  it('reads only writes under /api/v1, and MCP', () => {
    expect(demoRefuses('GET', '/api/v1/settings/mail')).toBe(false);
    expect(demoRefuses('POST', '/api/v1/media')).toBe(true);
    expect(demoRefuses('POST', '/api/v1/media?x=1')).toBe(true);
    expect(demoRefuses('PATCH', '/api/v1/media/abc')).toBe(false);
    expect(demoRefuses('POST', '/api/v1/plugins/seo/activate')).toBe(false);
    expect(demoRefuses('POST', '/mcp')).toBe(true);
    expect(demoRefuses('POST', '/contact')).toBe(false);
  });
});
