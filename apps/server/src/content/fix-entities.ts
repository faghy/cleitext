/**
 * `cleitext entry:fix-entities --site <s>` (core 0.146): HTML character
 * references left as text by imports before core 0.146 (`pi&ugrave;` shown
 * as written instead of `più`: the importer knew only a few named ones).
 *
 * - Entries imported (`import_refs`), or every entry with `--all`.
 * - Text of the documents (paragraphs, headings, lists, captions, alt and
 *   title texts), titles, excerpts and SEO title and description: each
 *   reference ending in `;` is decoded once. Code and Custom HTML blocks are
 *   left as they are.
 * - The entry's current and published revisions and its autosaves; older
 *   revisions are history. One database transaction, an audit row, the
 *   site's page cache cleared. `--dry-run` changes nothing.
 * - Once per site: after it, a `&ugrave;` left in a text was written so on
 *   purpose (`&amp;ugrave;`), so a second run asks for `--again`.
 */
import { auditLog, entries, importRefs, revisions, withSiteContext } from '@cleitext/db';
import { decodeEntitiesStrict, documentText, type CxdDocument } from '@cleitext/blocks';
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { siteBySlug, type TaskContext } from '../tasks.js';

const REFERENCE = /&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/i;

/** Blocks whose text is code or markup: a reference there is meant. */
const KEEP_BLOCKS = new Set(['core/code', 'core/html', 'core/shortcode']);

/** Text attributes of blocks. */
const TEXT_ATTRS = new Set(['alt', 'title', 'caption', 'label', 'text', 'citation']);

export function fixText(value: string): string {
  return REFERENCE.test(value) ? decodeEntitiesStrict(value) : value;
}

const isInline = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (node) =>
      node !== null &&
      typeof node === 'object' &&
      (typeof (node as { text?: unknown }).text === 'string' ||
        (node as { type?: unknown }).type === 'link'),
  );

function fixInline(nodes: Record<string, unknown>[]): Record<string, unknown>[] {
  return nodes.map((node) => {
    if (node.type === 'link' && Array.isArray(node.children)) {
      return { ...node, children: fixInline(node.children as Record<string, unknown>[]) };
    }
    return typeof node.text === 'string' ? { ...node, text: fixText(node.text) } : node;
  });
}

function fixBlock(block: Record<string, unknown>): Record<string, unknown> {
  if (typeof block.type === 'string' && KEEP_BLOCKS.has(block.type)) return block;
  const result: Record<string, unknown> = { ...block };
  if (isInline(block.content)) result.content = fixInline(block.content);
  if (block.attrs && typeof block.attrs === 'object' && !Array.isArray(block.attrs)) {
    const attrs: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(block.attrs as Record<string, unknown>)) {
      if (typeof value === 'string' && TEXT_ATTRS.has(key)) attrs[key] = fixText(value);
      else if (isInline(value)) attrs[key] = fixInline(value);
      else attrs[key] = value;
    }
    result.attrs = attrs;
  }
  if (Array.isArray(block.children)) {
    result.children = (block.children as Record<string, unknown>[]).map(fixBlock);
  }
  return result;
}

/** A document with its references decoded (the same object when none). */
export function fixDocument(document: unknown): unknown {
  if (!document || typeof document !== 'object') return document;
  const doc = document as { blocks?: unknown };
  if (!Array.isArray(doc.blocks)) return document;
  const fixed = { ...doc, blocks: (doc.blocks as Record<string, unknown>[]).map(fixBlock) };
  return JSON.stringify(fixed) === JSON.stringify(document) ? document : fixed;
}

function fixFields(fields: unknown): unknown {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return fields;
  const seo = (fields as { seo?: unknown }).seo;
  if (!seo || typeof seo !== 'object' || Array.isArray(seo)) return fields;
  const fixed: Record<string, unknown> = { ...(seo as Record<string, unknown>) };
  let changed = false;
  for (const key of ['title', 'description', 'rawTitle']) {
    const value = fixed[key];
    if (typeof value === 'string' && fixText(value) !== value) {
      fixed[key] = fixText(value);
      changed = true;
    }
  }
  return changed ? { ...(fields as Record<string, unknown>), seo: fixed } : fields;
}

export interface FixEntitiesResult {
  site: string;
  dryRun: boolean;
  all: boolean;
  /** Entries looked at. */
  checked: number;
  /** Entries with text changed (or that would be). */
  entries: { id: string; slug: string; title: string; revisions: number }[];
  revisions: number;
}

/** Thrown to roll a dry run's transaction back. */
class DryRun extends Error {}

export async function fixEntitiesTask(
  context: TaskContext,
  options: { site: string; dryRun?: boolean; all?: boolean; again?: boolean },
): Promise<FixEntitiesResult> {
  const site = await siteBySlug(context, options.site);
  if (!options.again && !options.dryRun) {
    const [done] = await withSiteContext(context.owner.db, site.id, (tx) =>
      tx
        .select({ at: auditLog.createdAt })
        .from(auditLog)
        .where(and(eq(auditLog.siteId, site.id), eq(auditLog.action, 'entries.fix_entities')))
        .limit(1),
    );
    if (done) {
      throw new Error(
        `The entries of ${options.site} were repaired already (${new Date(done.at).toISOString().slice(0, 10)}): a reference left now was written on purpose. Add --again to run anyway.`,
      );
    }
  }
  const result: FixEntitiesResult = {
    site: options.site,
    dryRun: Boolean(options.dryRun),
    all: Boolean(options.all),
    checked: 0,
    entries: [],
    revisions: 0,
  };
  try {
    await withSiteContext(context.owner.db, site.id, async (tx) => {
      let rows = await tx
        .select({
          id: entries.id,
          slug: entries.slug,
          title: entries.title,
          current: entries.currentRevisionId,
          published: entries.publishedRevisionId,
        })
        .from(entries)
        .where(eq(entries.siteId, site.id));
      if (!options.all) {
        const imported = new Set(
          (
            await tx
              .select({ entryId: importRefs.entryId })
              .from(importRefs)
              .where(and(eq(importRefs.siteId, site.id), isNotNull(importRefs.entryId)))
          ).map((r) => r.entryId),
        );
        rows = rows.filter((e) => imported.has(e.id));
      }
      result.checked = rows.length;

      for (let at = 0; at < rows.length; at += 200) {
        const batch = rows.slice(at, at + 200);
        const ids = batch.map((e) => e.id);
        const revisionIds = batch.flatMap((e) =>
          [e.current, e.published].filter((id): id is string => Boolean(id)),
        );
        const revs = await tx
          .select({
            id: revisions.id,
            entryId: revisions.entryId,
            title: revisions.title,
            excerpt: revisions.excerpt,
            fields: revisions.fields,
            document: revisions.document,
          })
          .from(revisions)
          .where(
            and(
              eq(revisions.siteId, site.id),
              or(
                revisionIds.length ? inArray(revisions.id, revisionIds) : sql`false`,
                and(inArray(revisions.entryId, ids), eq(revisions.kind, 'autosave')),
              ),
            ),
          );
        const fixedDocs = new Map<string, unknown>();
        const changedOf = new Map<string, number>();
        for (const rev of revs) {
          const title = fixText(rev.title);
          const excerpt = rev.excerpt === null ? null : fixText(rev.excerpt);
          const fields = fixFields(rev.fields);
          const document = fixDocument(rev.document);
          fixedDocs.set(rev.id, document);
          if (
            title === rev.title &&
            excerpt === rev.excerpt &&
            fields === rev.fields &&
            document === rev.document
          ) {
            continue;
          }
          await tx
            .update(revisions)
            .set({ title, excerpt, fields, document })
            .where(and(eq(revisions.siteId, site.id), eq(revisions.id, rev.id)));
          changedOf.set(rev.entryId, (changedOf.get(rev.entryId) ?? 0) + 1);
          result.revisions++;
        }
        for (const entry of batch) {
          const count = changedOf.get(entry.id);
          const title = fixText(entry.title);
          if (!count && title === entry.title) continue;
          // Search as publishing writes it: the title and the published text.
          const shown = entry.published ?? entry.current;
          const doc = shown ? fixedDocs.get(shown) : undefined;
          const text = doc ? documentText(doc as CxdDocument) : '';
          await tx
            .update(entries)
            .set({
              title,
              search: sql`to_tsvector('simple', unaccent(${`${title}\n${text}`}))` as never,
            })
            .where(and(eq(entries.siteId, site.id), eq(entries.id, entry.id)));
          result.entries.push({ id: entry.id, slug: entry.slug, title, revisions: count ?? 0 });
        }
      }

      if (result.entries.length) {
        await tx.insert(auditLog).values({
          siteId: site.id,
          userId: null,
          action: 'entries.fix_entities',
          targetType: 'site',
          targetId: site.id,
          meta: { entries: result.entries.length, revisions: result.revisions, via: 'cli' },
          ip: null,
        });
      }
      if (result.dryRun) throw new DryRun();
    });
  } catch (error) {
    if (!(error instanceof DryRun)) throw error;
  }
  if (!result.dryRun && result.entries.length) {
    const payload = JSON.stringify({ siteId: site.id, tags: ['site'] });
    await context.owner.db.execute(sql`select pg_notify('cleitext_cache', ${payload})`);
  }
  return result;
}

/** The result, for people. */
export function fixEntitiesText(r: FixEntitiesResult): string {
  const lines = r.entries.slice(0, 50).map((e) => `${e.slug}: "${e.title}"`);
  if (r.entries.length > 50) lines.push(`… and ${r.entries.length - 50} more.`);
  lines.push(
    `${r.entries.length} of ${r.checked} ${r.all ? '' : 'imported '}entries ${r.dryRun ? 'would get' : 'got'} their HTML character references decoded (${r.revisions} revision(s)).`,
  );
  if (r.dryRun) lines.push('Dry run: nothing was changed. Run again without --dry-run to apply.');
  return lines.join('\n');
}
