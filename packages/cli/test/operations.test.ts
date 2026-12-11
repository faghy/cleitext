import {
  createDatabase,
  entries,
  sessions,
  settings,
  siteMembers,
  sites,
  superAdmins,
  users,
  withSiteContext,
  type DatabaseClient,
} from '@cleitext/db';
import { verify } from '@node-rs/argon2';
import { and, eq } from 'drizzle-orm';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import {
  addDomain,
  archiveSite,
  createSite,
  createUser,
  hasSites,
  listSites,
  normalizeHost,
  OperationError,
  replaceDomain,
  setPassword,
  updateSite,
} from '../src/operations.js';
import { rewriteHost } from '../src/site-copy.js';
import { uninstallTheme } from '../src/themes.js';
import { listUsers, signOutUser } from '../src/users.js';

let owner: DatabaseClient;

beforeAll(() => {
  owner = createDatabase(inject('ownerUrl'), { max: 2 });
});

afterAll(async () => {
  await owner?.close();
});

describe('sites', () => {
  it('creates a site with its primary domain and default language', async () => {
    expect(await hasSites(owner.db)).toBe(false);
    await createSite(owner.db, { slug: 'main', name: 'Main', host: 'Example.COM.', locale: 'it' });
    await addDomain(owner.db, { site: 'main', host: 'www.example.com' });
    const [site] = await listSites(owner.db);
    expect(site).toMatchObject({ slug: 'main', name: 'Main', status: 'active' });
    expect(site?.domains.sort()).toEqual(['example.com (primary)', 'www.example.com']);
    expect(await hasSites(owner.db)).toBe(true);
  });

  it('switches the primary domain', async () => {
    await addDomain(owner.db, { site: 'main', host: 'new.example.com', primary: true });
    const [site] = await listSites(owner.db);
    expect(site?.domains.filter((d) => d.endsWith('(primary)'))).toEqual([
      'new.example.com (primary)',
    ]);
  });

  it('rejects duplicate slugs, taken domains and invalid hosts', async () => {
    await expect(createSite(owner.db, { slug: 'main', name: 'X', host: 'x.test' })).rejects.toThrow(
      OperationError,
    );
    await expect(
      createSite(owner.db, { slug: 'dup', name: 'X', host: 'example.com' }),
    ).rejects.toThrow(/already assigned/);
    expect(() => normalizeHost('https://example.com')).toThrow(OperationError);
    expect(() => normalizeHost('example.com:8080')).toThrow(OperationError);
    expect(normalizeHost('127.0.0.1')).toBe('127.0.0.1');
  });

  it('updates name, slug, default language and time zone', async () => {
    await createSite(owner.db, { slug: 'second', name: 'Second', host: 'second.test' });
    await updateSite(owner.db, 'second', {
      name: 'Secondo',
      slug: 'secondo',
      locale: 'it',
      timezone: 'Europe/Rome',
    });
    const [site] = await owner.db.select().from(sites).where(eq(sites.slug, 'secondo'));
    expect(site).toMatchObject({ name: 'Secondo', defaultLocale: 'it', timezone: 'Europe/Rome' });

    // With content in it, the language stays: switching is the Multilingual plugin's job.
    await withSiteContext(owner.db, site!.id, (tx) =>
      tx.insert(entries).values({ siteId: site!.id, typeSlug: 'page', locale: 'it', slug: 'home' }),
    );
    await expect(updateSite(owner.db, 'secondo', { locale: 'fr' })).rejects.toThrow(
      /Multilingual plugin/,
    );
    await expect(updateSite(owner.db, 'secondo', { locale: 'xx_bad' })).rejects.toThrow(
      OperationError,
    );
    await expect(updateSite(owner.db, 'secondo', { timezone: 'Mars/Base' })).rejects.toThrow(
      /time zone/,
    );
    await expect(updateSite(owner.db, 'secondo', { slug: 'main' })).rejects.toThrow(
      /already exists/,
    );
    await expect(updateSite(owner.db, 'secondo', {})).rejects.toThrow(/Nothing to change/);
  });

  it('archives a site and brings it back', async () => {
    await archiveSite(owner.db, 'secondo');
    expect((await listSites(owner.db)).find((s) => s.slug === 'secondo')?.status).toBe('archived');
    await expect(archiveSite(owner.db, 'secondo')).rejects.toThrow(/already archived/);
    await archiveSite(owner.db, 'secondo', true);
    expect((await listSites(owner.db)).find((s) => s.slug === 'secondo')?.status).toBe('active');
    await expect(archiveSite(owner.db, 'missing')).rejects.toThrow(/No site/);
  });

  it('keeps a copy out of search engines, and lets them in again', async () => {
    const value = async () => {
      const [site] = await owner.db.select().from(sites).where(eq(sites.slug, 'secondo'));
      const [row] = await withSiteContext(owner.db, site!.id, (tx) =>
        tx
          .select()
          .from(settings)
          .where(and(eq(settings.namespace, 'core'), eq(settings.key, 'discourageSearchEngines'))),
      );
      return row?.value;
    };
    await updateSite(owner.db, 'secondo', { searchEngines: false });
    expect(await value()).toBe(true);
    await updateSite(owner.db, 'secondo', { searchEngines: true });
    expect(await value()).toBe(false);
  });

  it('moves a site to another domain, with the addresses written in its content', async () => {
    await createSite(owner.db, { slug: 'copy', name: 'Copy', host: 'shop.example.org' });
    const [site] = await owner.db.select().from(sites).where(eq(sites.slug, 'copy'));
    const text = [
      'https://shop.example.org/chi-siamo/',
      'http://www.shop.example.org/?p=1',
      '//shop.example.org/media/a.jpg',
      'https://shop.example.org',
      'https://shop.example.org.au/',
      'https://shop.example.org-outlet.it/',
      'https://other.shop.example.org/',
      'mailto:info@shop.example.org',
    ].join(' ');
    await withSiteContext(owner.db, site!.id, (tx) =>
      tx.insert(settings).values({
        siteId: site!.id,
        namespace: 'theme',
        key: 'footer',
        value: { html: text },
      }),
    );
    expect(
      await replaceDomain(owner.db, { from: 'shop.example.org', to: 'staging.example.org' }),
    ).toEqual({
      site: 'copy',
      primary: true,
    });
    expect(await rewriteHost(owner.db, 'copy', 'shop.example.org', 'staging.example.org')).toEqual({
      settings: { rows: 1, addresses: 4 },
    });
    const [row] = await withSiteContext(owner.db, site!.id, (tx) =>
      tx
        .select()
        .from(settings)
        .where(and(eq(settings.namespace, 'theme'), eq(settings.key, 'footer'))),
    );
    expect((row?.value as { html: string }).html.split(' ')).toEqual([
      'https://staging.example.org/chi-siamo/',
      'http://staging.example.org/?p=1',
      '//staging.example.org/media/a.jpg',
      'https://staging.example.org',
      'https://shop.example.org.au/',
      'https://shop.example.org-outlet.it/',
      'https://other.shop.example.org/',
      'mailto:info@shop.example.org',
    ]);
  });
});

describe('users', () => {
  it('creates a super admin with an argon2id password', async () => {
    const id = await createUser(owner.db, {
      email: 'Root@Example.com',
      password: 'a long enough password',
      superAdmin: true,
    });
    const [user] = await owner.db.select().from(users).where(eq(users.id, id));
    expect(user?.email).toBe('root@example.com');
    expect(user?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verify(user!.passwordHash!, 'a long enough password')).toBe(true);
    expect(
      await owner.db.select().from(superAdmins).where(eq(superAdmins.userId, id)),
    ).toHaveLength(1);
  });

  it('adds a member to a site with a role', async () => {
    const id = await createUser(owner.db, {
      email: 'editor@example.com',
      password: 'a long enough password',
      site: 'main',
      role: 'editor',
    });
    const site = (await listSites(owner.db)).find((s) => s.slug === 'main');
    const members = await withSiteContext(owner.db, site!.id, (tx) =>
      tx.select().from(siteMembers).where(eq(siteMembers.userId, id)),
    );
    expect(members).toHaveLength(1);
  });

  it('validates input and resets passwords', async () => {
    await expect(
      createUser(owner.db, { email: 'x@example.com', password: 'short' }),
    ).rejects.toThrow(/password/);
    await expect(
      createUser(owner.db, { email: 'root@example.com', password: 'a long enough password' }),
    ).rejects.toThrow(/already exists/);
    await setPassword(owner.db, 'root@example.com', 'another long password');
    const [user] = await owner.db.select().from(users).where(eq(users.email, 'root@example.com'));
    expect(await verify(user!.passwordHash!, 'another long password')).toBe(true);
  });

  it('lists the accounts and signs one out (0.135.3)', async () => {
    const list = await listUsers(owner.db);
    expect(list[0]).toMatchObject({ email: 'root@example.com', superAdmin: true });
    expect(list.find((u) => u.email === 'editor@example.com')).toMatchObject({
      superAdmin: false,
      sites: [{ slug: 'main', role: 'editor' }],
      sessions: 0,
    });
    expect((await listUsers(owner.db, { site: 'main' })).map((u) => u.email)).toContain(
      'editor@example.com',
    );
    await expect(listUsers(owner.db, { site: 'nope' })).rejects.toThrow(/No site/);

    const [editor] = await owner.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'editor@example.com'));
    await owner.db.insert(sessions).values([
      { id: 'session-a', userId: editor!.id, expiresAt: new Date(Date.now() + 3_600_000) },
      { id: 'session-b', userId: editor!.id, expiresAt: new Date(Date.now() + 3_600_000) },
    ]);
    expect(
      (await listUsers(owner.db)).find((u) => u.email === 'editor@example.com')?.sessions,
    ).toBe(2);
    expect(await signOutUser(owner.db, { email: 'Editor@Example.com' })).toEqual({
      email: 'editor@example.com',
      closed: 2,
    });
    expect(await signOutUser(owner.db, { email: 'editor@example.com' })).toMatchObject({
      closed: 0,
    });
    await expect(signOutUser(owner.db, { email: 'nobody@example.com' })).rejects.toThrow(/No user/);
  });
});

describe('theme uninstall', () => {
  it('refuses themes still used by a site', async () => {
    const themesPath = await mkdtemp(path.join(tmpdir(), 'cleitext-themes-'));
    await mkdir(path.join(themesPath, 'used'));
    await writeFile(
      path.join(themesPath, 'used', 'theme.json'),
      JSON.stringify({ slug: 'used', name: 'Used', version: '1.0.0' }),
    );
    await owner.db.update(sites).set({ themeSlug: 'used' }).where(eq(sites.slug, 'main'));
    await expect(uninstallTheme(owner.db, 'used', themesPath)).rejects.toThrow(/Used by main/);
    await owner.db.update(sites).set({ themeSlug: null }).where(eq(sites.slug, 'main'));
    await uninstallTheme(owner.db, 'used', themesPath);
  });
});
