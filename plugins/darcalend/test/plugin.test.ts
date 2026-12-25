/**
 * The plugin's wiring, with a stand-in for the core's context: the checks
 * before saving, the details placed on events, the service and the import.
 */
import type { CxdBlock, PluginContext } from '@cleitext/plugin-sdk';
import { describe, expect, it } from 'vitest';
import plugin from '../src/server';

type Handler = (...args: never[]) => unknown;

function fakeContext() {
  const filters = new Map<string, Handler>();
  const services = new Map<string, Record<string, Handler>>();
  const blocks = new Map<string, unknown>();
  let groups: ((siteId: string) => unknown) | null = null;
  const noop = () => undefined;
  const ctx = {
    plugin: { slug: 'darcalend', version: '1.0.0' },
    apiVersion: '1.86.0',
    site: async () => ({
      id: 's',
      name: 'S',
      defaultLocale: 'it',
      locales: ['it'],
      timezone: 'Europe/Rome',
    }),
    log: { debug: noop, info: noop, warn: noop, error: noop },
    settings: { define: noop, get: async () => ({}) },
    content: { registerType: noop, get: async () => null, find: async () => [] },
    fields: { provideGroups: (p: (siteId: string) => unknown) => (groups = p) },
    hooks: { on: noop, filter: (name: string, h: Handler) => filters.set(name, h) },
    services: { provide: (name: string, fns: Record<string, Handler>) => services.set(name, fns) },
    blocks: { register: (b: { type: string }) => blocks.set(b.type, b) },
    assets: { enqueue: noop },
    routes: { public: noop, api: noop },
    db: { transaction: async () => [] },
    cache: { invalidate: noop },
  };
  plugin.setup(ctx as unknown as PluginContext);
  return { filters, services, blocks, groups: () => groups };
}

describe('plugin', () => {
  it('registers four blocks and the service', () => {
    const { blocks, services } = fakeContext();
    expect([...blocks.keys()].sort()).toEqual([
      'darcalend/calendar',
      'darcalend/date-badge',
      'darcalend/details',
      'darcalend/list',
    ]);
    expect(Object.keys(services.get('darcalend') ?? {}).sort()).toEqual(['dateOf', 'order']);
  });

  it('gives the field groups to the default event types', async () => {
    const { groups } = fakeContext();
    const list = (await groups()!('s')) as { id: string; location: { value: string }[][] }[];
    expect(list.map((g) => g.id)).toEqual(['darcalend', 'darcalend-venue', 'darcalend-organizer']);
    expect(list[0]!.location.map((r) => r[0]!.value)).toEqual([
      'darcalend-event',
      'event',
      'events',
      'evento',
      'eventi',
      'tribe_events',
    ]);
  });

  it('refuses an end before the start when saving, in the site’s language', async () => {
    const { filters } = fakeContext();
    const validate = filters.get('entry.validate') as unknown as (
      errors: unknown[],
      context: unknown,
    ) => Promise<{ path: string; message: string }[]>;
    const context = (darcalend: unknown) => ({ siteId: 's', fields: { darcalend } });
    expect(await validate([], context({ startDate: '2026-04-10', endDate: '2026-04-01' }))).toEqual(
      [{ path: 'fields.darcalend.endDate', message: 'La fine non può venire prima dell’inizio.' }],
    );
    expect(await validate([], context({ startDate: '2026-04-10', endDate: '2026-04-12' }))).toEqual(
      [],
    );
    expect(await validate([], { siteId: 's', fields: {} })).toEqual([]);
  });

  it('puts the details at the top of events with dates only', async () => {
    const { filters } = fakeContext();
    const run = filters.get('render.blocks') as unknown as (
      blocks: CxdBlock[],
      context: unknown,
    ) => Promise<CxdBlock[]>;
    const paragraph: CxdBlock = { id: 'p', type: 'core/paragraph', v: 1, attrs: {} };
    const event = (fields: unknown, type = 'tribe_events') => ({
      siteId: 's',
      entry: { type, fields: { darcalend: fields } },
    });
    const added = await run([paragraph], event({ startDate: '2026-04-10' }));
    expect(added.map((b) => b.type)).toEqual(['darcalend/details', 'core/paragraph']);
    // No dates, another type, or a DarCalend block already placed: as it is.
    expect(await run([paragraph], event({}))).toEqual([paragraph]);
    expect(await run([paragraph], event({ startDate: '2026-04-10' }, 'page'))).toEqual([paragraph]);
    const placed: CxdBlock = { id: 'b', type: 'darcalend/date-badge', v: 1, attrs: {} };
    expect(
      await run([{ ...paragraph, children: [placed] }], event({ startDate: '2026-04-10' })),
    ).toHaveLength(1);
  });

  it('reads The Events Calendar in WordPress imports', async () => {
    const { filters } = fakeContext();
    const run = filters.get('import.wxrMeta') as unknown as (
      r: unknown,
      c: unknown,
    ) => { entries: Record<string, unknown> };
    const result = run(
      { entries: {}, terms: {}, fieldGroups: [], optionsPages: [], options: [], warnings: [] },
      {
        items: [
          {
            ref: 'post:5',
            id: 5,
            type: 'tribe_events',
            imported: true,
            meta: { _EventStartDate: '2026-09-01 18:00:00' },
          },
        ],
      },
    );
    expect(result.entries['post:5']).toMatchObject({
      darcalend: { startDate: '2026-09-01', startTime: '18:00' },
    });
  });
});
