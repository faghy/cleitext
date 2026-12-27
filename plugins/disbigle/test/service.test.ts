import type { PluginContext } from '@cleitext/plugin-sdk';
import { describe, expect, it } from 'vitest';
import type { HttpRequest } from '../src/mastodon';
import { Disbigle, KEY, SECRET } from '../src/service';
import type { Announcement, Connection } from '../src/types';

const INSTANCE = 'https://social.example.com';
const CONNECTION: Connection = {
  instance: INSTANCE,
  clientId: 'c',
  accountId: '7',
  acct: 'news@social.example.com',
  accountUrl: `${INSTANCE}/@news`,
  connectedAt: '2026-12-01T00:00:00.000Z',
  siteUrl: 'https://blog.example.com',
};
/** A translation group: `zh` carried the announcement, the others point to it. */
const GROUP = ['en', 'it', 'zh'];
const DONE: Announcement = {
  state: 'done',
  entryId: 'zh',
  title: 'Spam',
  instance: INSTANCE,
  accountId: '7',
  at: '2026-12-27T17:37:34.000Z',
  attempts: 1,
  statusId: '900',
  url: `${INSTANCE}/@news/900`,
  told: ['ann@other.example.org'],
  mentions: [{ acct: 'ann@other.example.org', url: 'https://other.example.org/@ann' }],
  ids: ['zh', 'en', 'it'],
};

function setUp(stored: Record<string, unknown>) {
  const storage = new Map<string, unknown>(Object.entries(stored));
  const invalidated: string[] = [];
  const calls: string[] = [];
  const ctx = {
    storage: {
      get: async (_s: string, key: string) => storage.get(key) ?? null,
      set: async (_s: string, key: string, value: unknown) => void storage.set(key, value),
      delete: async (_s: string, key: string) => void storage.delete(key),
    },
    secrets: { get: async (_s: string, key: string) => (key === SECRET.token ? 't' : null) },
    content: {
      get: async (_s: string, id: string) => ({
        id,
        type: 'article',
        status: 'published',
        title: `Spam (${id})`,
        locale: id,
        publishedAt: '2026-12-27T17:34:00.000Z',
        fields: {},
      }),
      find: async (_s: string, query: { ids?: string[] }) =>
        query.ids
          ? []
          : GROUP.map((id) => ({
              id,
              type: 'article',
              status: 'published',
              publishedAt: '2026-12-27T17:34:00.000Z',
            })),
      translations: async (_s: string, id: string) =>
        GROUP.filter((g) => g !== id).map((g) => ({ id: g })),
    },
    terms: { find: async () => [] },
    cache: { invalidate: async (_s: string, tags: string[]) => void invalidated.push(...tags) },
    log: { info: () => undefined, warn: () => undefined },
  } as unknown as PluginContext;
  const http = async (request: HttpRequest) => {
    calls.push(`${request.method} ${request.url}`);
    if (request.url.endsWith('/api/v1/statuses/900'))
      return {
        status: 200,
        text: JSON.stringify({
          id: '900',
          url: `${INSTANCE}/@news/900`,
          mentions: [{ acct: 'ann@other.example.org', url: 'https://other.example.org/@ann' }],
        }),
      };
    if (request.url.endsWith('/api/v1/statuses/900/context'))
      return {
        status: 200,
        text: JSON.stringify({
          descendants: [
            {
              id: '901',
              account: { id: '7' },
              mentions: [{ acct: 'bob', url: `${INSTANCE}/@bob` }],
            },
            {
              id: '902',
              account: { id: '99' },
              mentions: [{ acct: 'eve@else.example.net', url: 'https://else.example.net/@eve' }],
            },
          ],
        }),
      };
    if (request.url.endsWith('/api/v2/instance'))
      return { status: 200, text: JSON.stringify({ domain: 'social.example.com' }) };
    return { status: 404, text: '{}' };
  };
  const disbigle = new Disbigle(ctx, http, () => new Date('2026-12-27T18:00:00.000Z'));
  return { disbigle, storage, invalidated, calls };
}

const base = {
  [KEY.connection]: CONNECTION,
  [KEY.index]: [{ entryId: 'zh', statusId: '900', at: DONE.at }],
  [KEY.post('en')]: { ref: 'zh' },
  [KEY.post('it')]: { ref: 'zh' },
};

describe('an announced article published again', () => {
  it('keeps the announcement when the translation that carried it comes out again', async () => {
    const z = setUp({ ...base, [KEY.post('zh')]: DONE });
    expect(await z.disbigle.announce('s', 'zh')).toBe('already');
    expect(z.storage.get(KEY.post('zh'))).toEqual(DONE);
    for (const id of GROUP) expect((await z.disbigle.published('s', id))?.url).toBe(DONE.url);
    // Never a second post.
    expect(z.calls.some((c) => c.startsWith('POST'))).toBe(false);
  });

  it('rebuilds a record lost to a pointer at itself, from the post on the server', async () => {
    const z = setUp({ ...base, [KEY.post('zh')]: { ref: 'zh' } });
    expect(await z.disbigle.published('s', 'en')).toBeNull();
    await z.disbigle.announcePending('s');
    const record = z.storage.get(KEY.post('zh')) as Announcement;
    expect(record).toMatchObject({
      state: 'done',
      entryId: 'zh',
      statusId: '900',
      url: `${INSTANCE}/@news/900`,
      ids: ['zh', 'en', 'it'],
    });
    // The post's mentions and the account's own replies, not other people's.
    expect(record.told).toEqual(['ann@other.example.org', 'bob@social.example.com']);
    for (const id of GROUP) expect((await z.disbigle.published('s', id))?.statusId).toBe('900');
    expect(z.invalidated).toEqual(['entry:zh', 'entry:en', 'entry:it']);
    expect(z.calls.some((c) => c.startsWith('POST'))).toBe(false);
  });
});
