import type { FieldBlockDefinition } from '@cleitext/editor-core';
import { labelText, type PluginAdminInfo, type PluginBlockView } from '@cleitext/shared';
import type * as GutenbergModule from '@cleitext/editor-gutenberg';
import { getLanguage } from '@cleitext/admin-sdk';
import { api } from './api';

/**
 * What plugins add to the block editor: their blocks (generated forms, or
 * blocks of their own editor entries, plugin API 1.23) and the styles of
 * their blocks for the canvas. The editor entries run before the editor
 * mounts, so their blocks are registered when the document opens.
 */
export async function editorExtensions(
  locale: string,
): Promise<{ fieldBlocks: FieldBlockDefinition[]; styleUrls: string[] }> {
  const [infos, blocks, { loadPluginEditors }] = await Promise.all([
    api<PluginAdminInfo[]>('GET', '/plugins/admin').catch(() => [] as PluginAdminInfo[]),
    api<PluginBlockView[]>('GET', '/blocks').catch(() => [] as PluginBlockView[]),
    loadGutenberg(),
  ]);
  await loadPluginEditors(infos.flatMap((info) => (info.editorUrl ? [info.editorUrl] : [])));
  return {
    fieldBlocks: blocks.map((block) => toFieldBlock(block, locale)),
    styleUrls: infos.flatMap((info) => info.editorStyles ?? []),
  };
}

function toFieldBlock(block: PluginBlockView, locale: string): FieldBlockDefinition {
  return {
    type: block.type,
    title: labelText(block.title, locale),
    ...(block.description ? { description: labelText(block.description, locale) } : {}),
    ...(block.icon ? { icon: block.icon } : {}),
    category: block.category,
    version: block.version,
    attributes: block.attributes,
    ...(block.native ? { native: true } : {}),
    ...(block.richAttributes ? { richAttributes: block.richAttributes } : {}),
    ...(block.container ? { container: true } : {}),
  };
}

let gutenberg: Promise<typeof GutenbergModule> | null = null;

/**
 * The block editor's module, with its own texts in the admin's language
 * (core 0.143). The translation is set before the module loads: Gutenberg
 * translates some texts (block categories, variations) as it loads, and
 * block names as blocks register.
 */
export function loadGutenberg(uiLanguage: string = getLanguage()): Promise<typeof GutenbergModule> {
  gutenberg ??= import('@cleitext/editor-gutenberg/locale')
    .then(({ loadEditorLanguage }) => loadEditorLanguage(uiLanguage))
    .catch(() => {})
    .then(() => import('@cleitext/editor-gutenberg'));
  return gutenberg;
}
