/**
 * `cleitext entry:set-fields --site <s> --group <g> --values <json> --slugs <file>`
 * (core 0.148): the same field values for many published entries at once,
 * e.g. Vetta's `noindex` on thousands of pages (and `false` to undo it).
 *
 * - Entries by slug, one per line of the file (blank lines and `#` comments
 *   skipped), of `--type` (default `page`), under the entry `--parent` when
 *   given, in `--locale` when given.
 * - The values are merged into the group (`fields[group]`) of the published
 *   revision; the other fields and groups stay as they are. A value `null`
 *   removes that field.
 * - Left out, and listed: slugs matching no entry or more than one, entries
 *   not published, entries with a draft waiting (their current revision is
 *   not the published one), with `--only-author` entries whose published
 *   revision is by someone else, and entries that have those values already.
 * - `--offset`/`--limit` take a slice of the list, for batches. One database
 *   transaction per run, an audit row, the site's page cache cleared once.
 *   `--dry-run` changes nothing and tells what would change.
 */
import { auditLog, entries, revisions, users, withSiteContext } from '@cleitext/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { siteBySlug, type TaskContext } from '../tasks.js';

export interface SetFieldsOptions {
  site: string;
  group: string;
  values: Record<string, unknown>;
  slugs: string[];
  type?: string;
  parent?: string;
  locale?: string;
  onlyAuthor?: string;
  offset?: number;
  limit?: number;
  dryRun?: boolean;
}

export type SetFieldsSkip =
  'not-found' | 'ambiguous' | 'not-published' | 'draft-waiting' | 'other-author' | 'unchanged';

export interface SetFieldsResult {
  site: string;
  dryRun: boolean;
  group: string;
  values: Record<string, unknown>;
  given: number;
  changed: { id: string; slug: string }[];
  skipped: { slug: string; reason: SetFieldsSkip }[];
}

class DryRun extends Error {}

const GROUP = /^[a-z0-9_-]{1,60}$/i;
const FIELD = /^[A-Za-z0-9_-]{1,60}$/;

/** The lines of a slug list: trimmed, without blanks, comments and repeats. */
export function slugList(text: string): string[] {
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const slug =
      line
        .trim()
        .replace(/^\/+|\/+$/g, '')
        .split('/')
        .pop() ?? '';
    if (slug && !slug.startsWith('#')) seen.add(slug);
  }
  return [...seen];
}

/** A group's values with the given ones merged in (`null` removes a field). */
export function mergeGroup(
  current: unknown,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> =
    current && typeof current === 'object' && !Array.isArray(current)
      ? { ...(current as Record<string, unknown>) }
      : {};
  for (const [key, value] of Object.entries(values)) {
    if (value === null) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}

export async function setFieldsTask(
  context: TaskContext,
  options: SetFieldsOptions,
): Promise<SetFieldsResult> {
  if (!GROUP.test(options.group)) throw new Error(`Not a field group name: "${options.group}".`);
  const keys = Object.keys(options.values);
  if (keys.length === 0 || keys.some((k) => !FIELD.test(k)))
    throw new Error('--values must be a JSON object of field names and values.');
  const site = await siteBySlug(context, options.site);
  const offset = Math.max(0, options.offset ?? 0);
  const slugs = options.slugs.slice(
    offset,
    options.limit && options.limit > 0 ? offset + options.limit : undefined,
  );
  const result: SetFieldsResult = {
    site: options.site,
    dryRun: Boolean(options.dryRun),
    group: options.group,
    values: options.values,
    given: slugs.length,
    changed: [],
    skipped: [],
  };
  if (slugs.length === 0) return result;
  const type = options.type ?? 'page';

  let authorId: string | null = null;
  if (options.onlyAuthor) {
    const [user] = await context.owner.db
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`lower(${users.email})`, options.onlyAuthor.trim().toLowerCase()));
    if (!user) throw new Error(`No account with email ${options.onlyAuthor}.`);
    authorId = user.id;
  }

  try {
    await withSiteContext(context.owner.db, site.id, async (tx) => {
      let parentIds: string[] | null = null;
      if (options.parent) {
        const parents = await tx
          .select({ id: entries.id })
          .from(entries)
          .where(
            and(
              eq(entries.siteId, site.id),
              eq(entries.typeSlug, type),
              eq(entries.slug, options.parent),
              isNull(entries.parentId),
              ...(options.locale ? [eq(entries.locale, options.locale)] : []),
            ),
          );
        if (parents.length === 0) throw new Error(`No ${type} "${options.parent}" at the top.`);
        parentIds = parents.map((p) => p.id);
      }

      for (let at = 0; at < slugs.length; at += 500) {
        const batch = slugs.slice(at, at + 500);
        const rows = await tx
          .select({
            id: entries.id,
            slug: entries.slug,
            status: entries.status,
            current: entries.currentRevisionId,
            published: entries.publishedRevisionId,
          })
          .from(entries)
          .where(
            and(
              eq(entries.siteId, site.id),
              eq(entries.typeSlug, type),
              inArray(entries.slug, batch),
              ...(parentIds ? [inArray(entries.parentId, parentIds)] : []),
              ...(options.locale ? [eq(entries.locale, options.locale)] : []),
            ),
          );
        const bySlug = new Map<string, typeof rows>();
        for (const row of rows) bySlug.set(row.slug, [...(bySlug.get(row.slug) ?? []), row]);
        const revisionIds = rows.flatMap((r) => (r.published ? [r.published] : []));
        const revs = revisionIds.length
          ? await tx
              .select({ id: revisions.id, fields: revisions.fields, authorId: revisions.authorId })
              .from(revisions)
              .where(inArray(revisions.id, revisionIds))
          : [];
        const revById = new Map(revs.map((r) => [r.id, r]));

        for (const slug of batch) {
          const found = bySlug.get(slug) ?? [];
          const skip = (reason: SetFieldsSkip) => result.skipped.push({ slug, reason });
          if (found.length === 0) {
            skip('not-found');
            continue;
          }
          if (found.length > 1) {
            skip('ambiguous');
            continue;
          }
          const entry = found[0]!;
          const rev = entry.published ? revById.get(entry.published) : undefined;
          if (entry.status !== 'published' || !rev) {
            skip('not-published');
            continue;
          }
          if (entry.current !== entry.published) {
            skip('draft-waiting');
            continue;
          }
          if (authorId && rev.authorId !== authorId) {
            skip('other-author');
            continue;
          }
          const fields =
            rev.fields && typeof rev.fields === 'object' && !Array.isArray(rev.fields)
              ? (rev.fields as Record<string, unknown>)
              : {};
          const group = mergeGroup(fields[options.group], options.values);
          if (JSON.stringify(group) === JSON.stringify(fields[options.group] ?? {})) {
            skip('unchanged');
            continue;
          }
          await tx
            .update(revisions)
            .set({ fields: { ...fields, [options.group]: group } })
            .where(eq(revisions.id, rev.id));
          result.changed.push({ id: entry.id, slug });
        }
      }

      if (result.changed.length) {
        const ids = result.changed.map((c) => c.id);
        for (let at = 0; at < ids.length; at += 1000) {
          await tx
            .update(entries)
            .set({ updatedAt: new Date() })
            .where(inArray(entries.id, ids.slice(at, at + 1000)));
        }
        await tx.insert(auditLog).values({
          siteId: site.id,
          userId: null,
          action: 'entries.set_fields',
          targetType: 'entry',
          targetId: null,
          meta: {
            group: options.group,
            values: options.values,
            count: ids.length,
            ids: ids.slice(0, 10_000),
          },
          ip: null,
        });
      }
      if (result.dryRun) throw new DryRun();
    });
  } catch (error) {
    if (!(error instanceof DryRun)) throw error;
  }
  if (!result.dryRun && result.changed.length) {
    const payload = JSON.stringify({ siteId: site.id, tags: ['site'], from: 'cli' });
    await context.owner.db.execute(sql`select pg_notify('cleitext_cache', ${payload})`);
  }
  return result;
}

export function setFieldsText(r: SetFieldsResult): string {
  const counts = new Map<string, number>();
  for (const s of r.skipped) counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1);
  const lines = [
    `${r.changed.length} of ${r.given} entries ${r.dryRun ? 'would get' : 'got'} ${r.group} ${JSON.stringify(r.values)}.`,
    ...[...counts].map(([reason, n]) => `Left out (${reason}): ${n}`),
    ...r.skipped.slice(0, 50).map((s) => `  ${s.reason}: ${s.slug}`),
    ...(r.skipped.length > 50 ? [`  … ${r.skipped.length - 50} more (--json lists them all)`] : []),
  ];
  return lines.join('\n');
}
