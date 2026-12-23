import { setLocaleData } from '@wordpress/i18n';
import { IT_CLEITEXT } from './locales/it-cleitext';

/**
 * The block editor's own texts (block names, toolbars, settings, tooltips) in
 * the admin user's language, from WordPress's translation (scripts/
 * locale-from-wordpress.mjs). Call it before mounting the editor: block
 * names are translated when blocks are registered. English needs nothing.
 */
const LANGUAGES: Record<
  string,
  { load: () => Promise<{ default: Record<string, unknown> }>; own: Record<string, string> }
> = {
  it: { load: () => import('./locales/it.json'), own: IT_CLEITEXT },
};

let loaded: string | null = null;

export async function loadEditorLanguage(language: string | undefined): Promise<void> {
  const lang = (language ?? 'en').toLowerCase().split(/[-_]/)[0] ?? 'en';
  if (lang === loaded) return;
  const entry = LANGUAGES[lang];
  if (!entry) return;
  const { default: data } = await entry.load();
  setLocaleData(data as Parameters<typeof setLocaleData>[0]);
  // Cleitext's own texts, added to WordPress's (setLocaleData merges).
  setLocaleData(Object.fromEntries(Object.entries(entry.own).map(([k, v]) => [k, [v]])));
  loaded = lang;
}
