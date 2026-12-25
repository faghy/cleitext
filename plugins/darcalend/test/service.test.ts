import { describe, expect, it } from 'vitest';
import { dateProblems } from '../src/model/dates';
import { datesById, filterFor, orderIds, syncEntry, type EntryLike } from '../src/service';
import { memoryStore } from '../src/store';

const SITE = 'site';
const NOW = '2026-04-10T12:00';

const entry = (
  id: string,
  fields: Record<string, unknown> | null,
  over: Partial<EntryLike> = {},
): EntryLike => ({
  id,
  type: 'darcalend-event',
  locale: 'it',
  status: 'published',
  fields: fields ? { darcalend: fields } : {},
  ...over,
});

async function seeded() {
  const store = memoryStore();
  const all = [
    entry('past-1', { startDate: '2026-03-01', startTime: '20:00' }),
    entry('past-2', { startDate: '2026-04-01', allDay: true }),
    // Started yesterday, ends tomorrow: still upcoming (not over).
    entry('running', { startDate: '2026-04-09', endDate: '2026-04-11', allDay: true }),
    // All day today: upcoming until the day is over.
    entry('today', { startDate: '2026-04-10', allDay: true }),
    entry('soon', { startDate: '2026-04-10', startTime: '21:00' }),
    entry('later', { startDate: '2026-06-01', startTime: '09:00' }),
    entry('draft', { startDate: '2026-04-20' }, { status: 'draft' }),
    entry('english', { startDate: '2026-04-21' }, { locale: 'en' }),
    entry('venue', null, { type: 'darcalend-venue' }),
  ];
  for (const e of all) await syncEntry(store, SITE, e);
  return store;
}

describe('ordering service', () => {
  it('lists upcoming events soonest first and past ones latest first', async () => {
    const store = await seeded();
    expect(await orderIds(store, SITE, { when: 'upcoming', locale: 'it' }, NOW)).toEqual([
      'running',
      'today',
      'soon',
      'later',
    ]);
    expect(await orderIds(store, SITE, { when: 'past', locale: 'it' }, NOW)).toEqual([
      'past-2',
      'past-1',
    ]);
    expect(await orderIds(store, SITE, { when: 'all' }, NOW)).toEqual([
      'past-1',
      'past-2',
      'running',
      'today',
      'soon',
      'english',
      'later',
    ]);
    expect(await orderIds(store, SITE, { limit: 1, offset: 2, locale: 'it' }, NOW)).toEqual([
      'soon',
    ]);
    expect(await orderIds(store, SITE, { types: ['tribe_events'] }, NOW)).toEqual([]);
  });

  it('gives the dates of entries, leaving out those without', async () => {
    const store = await seeded();
    expect(await datesById(store, SITE, ['soon', 'venue', 'nope'])).toEqual({
      soon: { start: '2026-04-10T21:00', end: null, allDay: false },
    });
  });

  it('follows changes and forgets entries whose dates are removed', async () => {
    const store = await seeded();
    await syncEntry(store, SITE, entry('soon', { startDate: null }));
    expect(store.rows.has('soon')).toBe(false);
    await syncEntry(store, SITE, entry('later', { startDate: '2026-06-01' }, { status: 'trash' }));
    expect(await orderIds(store, SITE, { locale: 'it' }, NOW)).toEqual(['running', 'today']);
    // Saving the same entry twice changes nothing.
    await syncEntry(store, SITE, entry('x', { startDate: '2026-07-01' }));
    await syncEntry(store, SITE, entry('x', { startDate: '2026-07-01' }));
    expect([...store.rows.keys()].filter((k) => k === 'x')).toHaveLength(1);
  });

  it('checks its options', () => {
    expect(filterFor({ when: 'nonsense' as never, limit: 9999, offset: -4 }, NOW)).toEqual({
      notOverAt: NOW,
      order: 'asc',
      limit: 200,
      offset: 0,
    });
  });
});

describe('date checks', () => {
  it('refuses an end before the start', () => {
    expect(dateProblems({ startDate: '2026-04-10', endDate: '2026-04-09' })).toEqual([
      { path: 'endDate', problem: 'end-before-start' },
    ]);
    expect(dateProblems({ startDate: '2026-04-10', startTime: '20:00', endTime: '19:00' })).toEqual(
      [{ path: 'endTime', problem: 'end-before-start' }],
    );
    expect(dateProblems({ endDate: '2026-04-10' })).toEqual([
      { path: 'startDate', problem: 'no-start' },
    ]);
    expect(
      dateProblems({
        startDate: '2026-04-10',
        startTime: '20:00',
        endDate: '2026-04-11',
        endTime: '01:00',
      }),
    ).toEqual([]);
    expect(
      dateProblems({ startDate: '2026-04-10', startTime: '20:00', endTime: '19:00', allDay: true }),
    ).toEqual([]);
    expect(dateProblems({})).toEqual([]);
  });
});
