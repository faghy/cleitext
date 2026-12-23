import { setLocaleData } from '@wordpress/i18n';

/**
 * The block editor's own texts (block names, toolbars, settings, tooltips) in
 * the admin user's language, from WordPress's translation (scripts/
 * locale-from-wordpress.mjs). Call it before mounting the editor: block
 * names are translated when blocks are registered. English needs nothing.
 */
const LANGUAGES: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
  it: () => import('./locales/it.json'),
};

let loaded: string | null = null;

export async function loadEditorLanguage(language: string | undefined): Promise<void> {
  const lang = (language ?? 'en').toLowerCase().split(/[-_]/)[0] ?? 'en';
  if (lang === loaded) return;
  const load = LANGUAGES[lang];
  if (!load) return;
  const { default: data } = await load();
  setLocaleData(data as Parameters<typeof setLocaleData>[0]);
  loaded = lang;
}
