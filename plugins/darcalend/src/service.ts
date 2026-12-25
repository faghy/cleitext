/**
 * Keeping the table in step with the entries, and the `darcalend` service
 * other plugins call (Fresco Pro's loop orders events by their date with it).
 */
import { EVENT_GROUP } from './config';
import { datesOf, type EventDates } from './model/dates';
import type { EventFilter, EventRow, EventStore } from './store';

/** What the sync needs of an entry (an entry event or `ctx.content.find`'s entry). */
export interface EntryLike {
  id: string;
  type: string;
  locale: string;
  status: string;
  fields: Record<string, unknown>;
}

/** The table's row of an entry, or null when it has no event date. */
export function rowOf(entry: EntryLike): EventRow | null {
  const dates = datesOf(entry.fields?.[EVENT_GROUP]);
  if (!dates) return null;
  return {
    entryId: entry.id,
    locale: entry.locale,
    type: entry.type,
    start: dates.start,
    end: dates.end,
    allDay: dates.allDay,
    status: entry.status,
    published: entry.status === 'published',
  };
}

/**
 * Writes (or removes) an entry's row. Entries that never had the event
 * fields are left alone, so saving a page costs nothing. Idempotent.
 */
export async function syncEntry(
  store: EventStore,
  siteId: string,
  entry: EntryLike,
): Promise<void> {
  if (!entry.fields || !(EVENT_GROUP in entry.fields)) return;
  const row = rowOf(entry);
  if (row) await store.put(siteId, row);
  else await store.remove(siteId, entry.id);
}

export type When = 'upcoming' | 'past' | 'all';

export interface OrderOptions {
  /** Content types; every type when left out. */
  types?: string[];
  /** `upcoming` (default): not over yet, soonest first; `past`: over, latest first; `all`: by start. */
  when?: When;
  locale?: string;
  /** Default 10, at most 200. */
  limit?: number;
  offset?: number;
}

const int = (value: unknown, fallback: number, min: number, max: number): number => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** The table's filter for an order of events, `now` being the site's wall time. */
export function filterFor(options: OrderOptions, now: string): EventFilter {
  const when: When = options.when === 'past' || options.when === 'all' ? options.when : 'upcoming';
  const types = Array.isArray(options.types)
    ? options.types.filter((t): t is string => typeof t === 'string' && t.length > 0)
    : undefined;
  return {
    ...(types?.length ? { types } : {}),
    ...(typeof options.locale === 'string' && options.locale ? { locale: options.locale } : {}),
    ...(when === 'upcoming' ? { notOverAt: now } : when === 'past' ? { overBefore: now } : {}),
    order: when === 'past' ? 'desc' : 'asc',
    limit: int(options.limit, 10, 1, 200),
    offset: int(options.offset, 0, 0, 100_000),
  };
}

/** Published events' ids in date order. */
export async function orderIds(
  store: EventStore,
  siteId: string,
  options: OrderOptions,
  now: string,
): Promise<string[]> {
  return (await store.select(siteId, filterFor(options ?? {}, now))).map((r) => r.entryId);
}

export type DatesById = Record<string, EventDates>;

/** The dates of some entries (those without dates are left out). */
export async function datesById(
  store: EventStore,
  siteId: string,
  ids: string[],
): Promise<DatesById> {
  const out: DatesById = {};
  if (!Array.isArray(ids)) return out;
  for (const row of await store.byIds(siteId, ids.slice(0, 500)))
    out[row.entryId] = { start: row.start, end: row.end, allDay: row.allDay };
  return out;
}
