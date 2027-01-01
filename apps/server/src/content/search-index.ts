/**
 * The search index of a site, rebuilt once when the way it is written
 * changes: since core 0.155 it also holds the texts of page builder elements
 * (issue #79). The first search of each site after an update brings its
 * published entries up to date; a mark in the settings keeps it to once.
 */
import { documentText, type CxdDocument } from '@cleitext/blocks';
import { entries, revisions, settings, type SiteTransaction } from '@cleitext/db';
import { and, eq, gt, isNotNull, asc, sql } from 'drizzle-orm';

/** Raise it whenever `documentText` reads more of the documents. */
export const SEARCH_INDEX_VERSION = 2;
const NAMESPACE = 'search';
const KEY = 'indexVersion';
const BATCH = 200;

/** Rewrites the search column of the site's published entries; returns how many. */
export async function rebuildSearchIndex(tx: SiteTransaction, siteId: string): Promise<number> {
  let done = 0;
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const rows = await tx
      .select({ id: entries.id, title: entries.title, document: revisions.document })
      .from(entries)
      .innerJoin(
        revisions,
        and(eq(revisions.siteId, entries.siteId), eq(revisions.id, entries.publishedRevisionId)),
      )
      .where(
        and(
          eq(entries.siteId, siteId),
          isNotNull(entries.publishedRevisionId),
          gt(entries.id, after),
        ),
      )
      .orderBy(asc(entries.id))
      .limit(BATCH);
    for (const row of rows) {
      const text = row.document ? documentText(row.document as CxdDocument) : '';
      await tx
        .update(entries)
        .set({ search: sql`to_tsvector('simple', unaccent(${`${row.title}\n${text}`}))` as never })
        .where(and(eq(entries.siteId, siteId), eq(entries.id, row.id)));
    }
    done += rows.length;
    if (rows.length < BATCH) return done;
    after = rows[rows.length - 1]!.id;
  }
}

/** Rebuilds the index when it was written by an older core (once per site). */
export async function ensureSearchIndex(tx: SiteTransaction, siteId: string): Promise<boolean> {
  const [row] = await tx
    .select({ value: settings.value })
    .from(settings)
    .where(
      and(eq(settings.siteId, siteId), eq(settings.namespace, NAMESPACE), eq(settings.key, KEY)),
    );
  if (Number(row?.value) >= SEARCH_INDEX_VERSION) return false;
  await rebuildSearchIndex(tx, siteId);
  await tx
    .insert(settings)
    .values({ siteId, namespace: NAMESPACE, key: KEY, value: SEARCH_INDEX_VERSION })
    .onConflictDoUpdate({
      target: [settings.siteId, settings.namespace, settings.key],
      set: { value: SEARCH_INDEX_VERSION },
    });
  return true;
}
