/**
 * The copy of the events' dates in the plugin's table, to list and order
 * events by date (`ctx.content.find` orders by publication only), behind a
 * small interface so the ordering can be tested without a database.
 */
import type { PluginContext } from '@cleitext/plugin-sdk';
import { and, asc, count, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { fromSql, toSql } from './model/dates';

export const events = pgTable('events', {
  siteId: uuid('site_id').notNull(),
  entryId: uuid('entry_id').notNull(),
  locale: text('locale').notNull(),
  type: text('type').notNull(),
  startsAt: timestamp('starts_at', { mode: 'string' }).notNull(),
  endsAt: timestamp('ends_at', { mode: 'string' }),
  allDay: boolean('all_day').notNull().default(false),
  status: text('status').notNull(),
  published: boolean('published').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One event as the table keeps it; times are wall time, `YYYY-MM-DDTHH:MM`. */
export interface EventRow {
  entryId: string;
  locale: string;
  type: string;
  start: string;
  end: string | null;
  allDay: boolean;
  status: string;
  published: boolean;
}

export interface EventFilter {
  types?: string[];
  locale?: string;
  /** Published events only (default). */
  publishedOnly?: boolean;
  /** Events not over at this time: their end (or start) ≥ it. */
  notOverAt?: string;
  /** Events over before this time: their end (or start) < it. */
  overBefore?: string;
  /** Events starting before this time. */
  startsBefore?: string;
  order: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface EventStore {
  put(siteId: string, row: EventRow): Promise<void>;
  /** Several rows at once (a rebuild), in one transaction. */
  putMany(siteId: string, rows: EventRow[]): Promise<void>;
  remove(siteId: string, entryId: string): Promise<void>;
  clear(siteId: string): Promise<void>;
  select(siteId: string, filter: EventFilter): Promise<EventRow[]>;
  count(siteId: string, filter: Omit<EventFilter, 'order' | 'limit' | 'offset'>): Promise<number>;
  byIds(siteId: string, ids: string[]): Promise<EventRow[]>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID_RE.test(value);

type Row = typeof events.$inferSelect;

/**
 * When an event is over: its end, else the end of its day for an all-day
 * event (it stays «upcoming» all day), else its start.
 */
export function untilOf(row: Pick<EventRow, 'start' | 'end' | 'allDay'>): string {
  return row.end ?? (row.allDay ? `${row.start.slice(0, 10)}T23:59` : row.start);
}

const toRow = (r: Row): EventRow => {
  const start = fromSql(r.startsAt) ?? '';
  let end = fromSql(r.endsAt);
  // The table keeps the end of an all-day event's only day: it has none.
  if (r.allDay && end === `${start.slice(0, 10)}T23:59`) end = null;
  return {
    entryId: r.entryId,
    locale: r.locale,
    type: r.type,
    start,
    end,
    allDay: r.allDay,
    status: r.status,
    published: r.published,
  };
};

/** The table, through the plugin's database role. */
export function sqlStore(ctx: PluginContext): EventStore {
  const until = sql`coalesce(${events.endsAt}, ${events.startsAt})`;
  const where = (siteId: string, f: Omit<EventFilter, 'order' | 'limit' | 'offset'>) => {
    const parts: SQL[] = [eq(events.siteId, siteId)];
    if (f.publishedOnly !== false) parts.push(eq(events.published, true));
    if (f.types?.length) parts.push(inArray(events.type, f.types));
    if (f.locale) parts.push(eq(events.locale, f.locale));
    if (f.notOverAt) parts.push(gte(until, toSql(f.notOverAt)));
    if (f.overBefore) parts.push(lt(until, toSql(f.overBefore)));
    if (f.startsBefore) parts.push(lt(events.startsAt, toSql(f.startsBefore)));
    return and(...parts);
  };
  const store: EventStore = {
    async put(siteId, row) {
      await store.putMany(siteId, [row]);
    },
    async putMany(siteId, list) {
      if (!list.length) return;
      const now = new Date();
      const values = list.map((row) => ({
        siteId,
        entryId: row.entryId,
        locale: row.locale,
        type: row.type,
        startsAt: toSql(row.start),
        endsAt: row.end || row.allDay ? toSql(untilOf(row)) : null,
        allDay: row.allDay,
        status: row.status,
        published: row.published,
        updatedAt: now,
      }));
      await ctx.db.transaction(siteId, (tx) =>
        tx
          .insert(events)
          .values(values)
          .onConflictDoUpdate({
            target: [events.siteId, events.entryId],
            set: {
              locale: sql`excluded.locale`,
              type: sql`excluded.type`,
              startsAt: sql`excluded.starts_at`,
              endsAt: sql`excluded.ends_at`,
              allDay: sql`excluded.all_day`,
              status: sql`excluded.status`,
              published: sql`excluded.published`,
              updatedAt: sql`excluded.updated_at`,
            },
          }),
      );
    },
    async remove(siteId, entryId) {
      await ctx.db.transaction(siteId, (tx) =>
        tx.delete(events).where(and(eq(events.siteId, siteId), eq(events.entryId, entryId))),
      );
    },
    async clear(siteId) {
      await ctx.db.transaction(siteId, (tx) => tx.delete(events).where(eq(events.siteId, siteId)));
    },
    async select(siteId, f) {
      const direction = f.order === 'desc' ? desc : asc;
      const rows = await ctx.db.transaction(siteId, (tx) =>
        tx
          .select()
          .from(events)
          .where(where(siteId, f))
          .orderBy(direction(events.startsAt), direction(events.entryId))
          .limit(f.limit)
          .offset(f.offset),
      );
      return rows.map(toRow);
    },
    async count(siteId, f) {
      const [row] = await ctx.db.transaction(siteId, (tx) =>
        tx.select({ n: count() }).from(events).where(where(siteId, f)),
      );
      return Number(row?.n ?? 0);
    },
    async byIds(siteId, ids) {
      const wanted = ids.filter(isUuid);
      if (!wanted.length) return [];
      const rows = await ctx.db.transaction(siteId, (tx) =>
        tx
          .select()
          .from(events)
          .where(and(eq(events.siteId, siteId), inArray(events.entryId, wanted))),
      );
      return rows.map(toRow);
    },
  };
  return store;
}

/** The same in memory, for tests and previews. */
export function memoryStore(): EventStore & { rows: Map<string, EventRow> } {
  const rows = new Map<string, EventRow>();
  const match = (r: EventRow, f: Omit<EventFilter, 'order' | 'limit' | 'offset'>) => {
    const until = untilOf(r);
    if (f.publishedOnly !== false && !r.published) return false;
    if (f.types?.length && !f.types.includes(r.type)) return false;
    if (f.locale && r.locale !== f.locale) return false;
    if (f.notOverAt && until < f.notOverAt) return false;
    if (f.overBefore && until >= f.overBefore) return false;
    if (f.startsBefore && r.start >= f.startsBefore) return false;
    return true;
  };
  return {
    rows,
    async put(_siteId, row) {
      rows.set(row.entryId, { ...row });
    },
    async putMany(_siteId, list) {
      for (const row of list) rows.set(row.entryId, { ...row });
    },
    async remove(_siteId, entryId) {
      rows.delete(entryId);
    },
    async clear() {
      rows.clear();
    },
    async select(_siteId, f) {
      const sign = f.order === 'desc' ? -1 : 1;
      return [...rows.values()]
        .filter((r) => match(r, f))
        .sort(
          (a, b) => sign * (a.start.localeCompare(b.start) || a.entryId.localeCompare(b.entryId)),
        )
        .slice(f.offset, f.offset + f.limit);
    },
    async count(_siteId, f) {
      return [...rows.values()].filter((r) => match(r, f)).length;
    },
    async byIds(_siteId, ids) {
      return ids.map((id) => rows.get(id)).filter((r): r is EventRow => Boolean(r));
    },
  };
}
