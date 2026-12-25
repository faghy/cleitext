/**
 * Field values of entries imported before (plugin API 1.87): what the active
 * plugins make of an export's meta (`import.wxrMeta`, e.g. the dates of
 * The Events Calendar's events, ACF values, SEO fields), written onto the
 * entries a previous import of the same source created, without importing
 * anything again.
 *
 * - Entries are found by what the import recorded (`import_refs`, the
 *   WordPress post id), else as the importer does (type, language, address
 *   and title of an entry with no ref).
 * - Only the groups the plugins returned (or those asked for) change, field
 *   by field; the other fields of the entry are kept.
 * - References in the values: entries and media of the same import are
 *   resolved through its refs; others are left out.
 * - The entry's current and published revisions and its autosaves; older
 *   revisions are history. One transaction; a dry run changes nothing.
 */
import { auditLog, entries, importRefs, revisions, withSiteContext } from '@cleitext/db';
import type { Database } from '@cleitext/db';
import { importFieldRefs, type ImportRefMaps } from '@cleitext/shared';
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { slugify, SLUG_MAX } from '../content/slug.js';
import { importSource } from './importer.js';
import type { TransferDocument } from './model.js';

export interface RefreshFieldsReport {
  dryRun: boolean;
  /** Sets of values the plugins made of the export. */
  given: number;
  /** Entries found and changed (or that would be, in a dry run). */
  changed: { id: string; ref: string; type: string; title: string; groups: string[] }[];
  /** Entries found whose values were the same already. */
  unchanged: number;
  /** Values for records the site has no entry of. */
  missing: { ref: string; type: string; title: string }[];
  warnings: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Thrown to roll a dry run's transaction back. */
class DryRun extends Error {}

/** Values added to a record's: a group's fields merged with the group's, others replaced. */
function merged(
  current: Record<string, unknown>,
  added: Record<string, unknown>,
): Record<string, unknown> {
  const out = { ...current };
  for (const [key, value] of Object.entries(added)) {
    out[key] = isRecord(value) && isRecord(out[key]) ? { ...out[key], ...value } : value;
  }
  return out;
}

/** Stable JSON, for telling changed values from equal ones. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (isRecord(value))
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(value[k])}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

export async function refreshImportedFields(
  db: Database,
  input: {
    siteId: string;
    document: Pick<TransferDocument, 'source' | 'entries'>;
    /** Field values by entry ref, as `import.wxrMeta` returns them. */
    values: Record<string, unknown>;
    /** Only these groups (top-level keys); all the plugins returned when absent. */
    groups?: string[] | undefined;
    dryRun?: boolean | undefined;
    userId?: string | null | undefined;
  },
): Promise<RefreshFieldsReport> {
  const { siteId } = input;
  const report: RefreshFieldsReport = {
    dryRun: Boolean(input.dryRun),
    given: 0,
    changed: [],
    unchanged: 0,
    missing: [],
    warnings: [],
  };
  const source = importSource(input.document);
  const byRef = new Map(input.document.entries.map((e) => [e.ref, e]));
  const wanted = input.groups?.length ? new Set(input.groups) : null;
  const sets: [string, Record<string, unknown>][] = [];
  for (const [ref, raw] of Object.entries(input.values)) {
    if (!isRecord(raw)) continue;
    const values = Object.fromEntries(
      Object.entries(raw).filter(([group]) => !wanted || wanted.has(group)),
    );
    if (Object.keys(values).length) sets.push([ref, values]);
  }
  report.given = sets.length;
  if (!sets.length) return report;

  try {
    await withSiteContext(db, siteId, async (tx) => {
      // What the earlier import recorded: entries and media by the source's refs.
      const refs = source
        ? await tx
            .select({
              ref: importRefs.ref,
              entryId: importRefs.entryId,
              mediaId: importRefs.mediaId,
            })
            .from(importRefs)
            .where(and(eq(importRefs.siteId, siteId), eq(importRefs.source, source)))
        : [];
      const entryOf = new Map(
        refs.filter((r) => r.entryId).map((r) => [r.ref, r.entryId as string]),
      );
      const mediaOf = new Map(
        refs.filter((r) => r.mediaId).map((r) => [r.ref, r.mediaId as string]),
      );
      // Entries of older imports, with no ref: as the importer finds them.
      const findUnrecorded = async (ref: string): Promise<string | undefined> => {
        const entry = byRef.get(ref);
        if (!entry) return undefined;
        const written = slugify(entry.slug, SLUG_MAX);
        const slugs = [
          ...new Set(
            (written ? [written, slugify(entry.slug)] : [slugify(entry.title)]).filter(Boolean),
          ),
        ];
        if (!slugs.length) return undefined;
        const [found] = await tx
          .select({ id: entries.id })
          .from(entries)
          .where(
            and(
              eq(entries.typeSlug, entry.type),
              eq(entries.locale, entry.locale),
              inArray(entries.slug, slugs),
              eq(entries.title, entry.title),
              ne(entries.status, 'trashed'),
              sql`not exists (select 1 from ${importRefs} where ${importRefs.entryId} = ${entries.id})`,
            ),
          )
          .limit(1);
        return found?.id;
      };
      const maps: Partial<ImportRefMaps> = {
        entry: (ref) => entryOf.get(ref) ?? null,
        media: (ref) => mediaOf.get(ref) ?? null,
        term: () => null,
        user: () => null,
      };

      for (const [ref, values] of sets) {
        const id = entryOf.get(ref) ?? (await findUnrecorded(ref));
        const described = byRef.get(ref);
        if (!id) {
          report.missing.push({
            ref,
            type: described?.type ?? '',
            title: described?.title ?? '',
          });
          continue;
        }
        const [entry] = await tx
          .select({
            id: entries.id,
            type: entries.typeSlug,
            title: entries.title,
            status: entries.status,
            current: entries.currentRevisionId,
            published: entries.publishedRevisionId,
          })
          .from(entries)
          .where(and(eq(entries.siteId, siteId), eq(entries.id, id)));
        if (!entry || entry.status === 'trashed') {
          report.missing.push({ ref, type: described?.type ?? '', title: described?.title ?? '' });
          continue;
        }
        const resolved = importFieldRefs(values, maps) as Record<string, unknown>;
        const revisionIds = [entry.current, entry.published].filter((r): r is string => !!r);
        const revs = await tx
          .select({ id: revisions.id, fields: revisions.fields })
          .from(revisions)
          .where(
            and(
              eq(revisions.siteId, siteId),
              or(
                revisionIds.length ? inArray(revisions.id, revisionIds) : sql`false`,
                and(eq(revisions.entryId, entry.id), eq(revisions.kind, 'autosave')),
              ),
            ),
          );
        let changed = false;
        for (const rev of revs) {
          const before = (isRecord(rev.fields) ? rev.fields : {}) as Record<string, unknown>;
          const after = merged(before, resolved);
          if (stable(after) === stable(before)) continue;
          changed = true;
          await tx
            .update(revisions)
            .set({ fields: after })
            .where(and(eq(revisions.siteId, siteId), eq(revisions.id, rev.id)));
        }
        if (changed) {
          await tx
            .update(entries)
            .set({ updatedAt: sql`now()` as never })
            .where(and(eq(entries.siteId, siteId), eq(entries.id, entry.id)));
          report.changed.push({
            id: entry.id,
            ref,
            type: entry.type,
            title: entry.title,
            groups: Object.keys(resolved),
          });
        } else {
          report.unchanged++;
        }
      }
      if (report.changed.length) {
        await tx.insert(auditLog).values({
          siteId,
          userId: input.userId ?? null,
          action: 'entries.refresh_import_fields',
          targetType: 'site',
          targetId: siteId,
          meta: {
            source,
            entries: report.changed.length,
            groups: [...new Set(report.changed.flatMap((c) => c.groups))],
          },
          ip: null,
        });
      }
      if (report.dryRun) throw new DryRun();
    });
  } catch (error) {
    if (!(error instanceof DryRun)) throw error;
  }
  if (report.missing.length) {
    report.warnings.push(
      `${report.missing.length} record(s) of the export have no entry on the site: they were left out (import them first).`,
    );
  }
  return report;
}
