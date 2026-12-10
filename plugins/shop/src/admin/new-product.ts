/**
 * The first blocks of a new product (plugin API 1.84): the synced pattern
 * named in the settings («Pattern of new products»), e.g. a quote request
 * form every product page shows under its description.
 */
import type { AdminPageProps, NewEntryDocumentDefinition } from '@cleitext/admin-sdk';
import { core, type Setup } from './shared';

type CxdDocument = NonNullable<Awaited<ReturnType<NewEntryDocumentDefinition['document']>>>;

interface PatternView {
  id: string;
  title: string;
  synced: boolean;
}

/** The synced pattern with that title (case and spaces ignored), if any. */
export function findPattern(patterns: PatternView[], name: string): PatternView | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  return patterns.find((p) => p.synced && p.title.trim().toLowerCase() === key);
}

/** A document with the pattern, or undefined for an empty one. */
export async function newProductDocument(
  props: Pick<AdminPageProps, 'api'>,
): Promise<CxdDocument | undefined> {
  const setup = await props.api<Setup>('GET', '/setup');
  const name = setup.settings.newProductPattern ?? '';
  if (!name.trim()) return undefined;
  const pattern = findPattern(await core<PatternView[]>('GET', '/patterns'), name);
  if (!pattern) return undefined;
  return patternDocument(pattern.id);
}

export function patternDocument(ref: string): CxdDocument {
  return {
    schema: 1,
    blocks: [{ id: crypto.randomUUID(), type: 'cleitext/pattern', v: 1, attrs: { ref } }],
  } as CxdDocument;
}
