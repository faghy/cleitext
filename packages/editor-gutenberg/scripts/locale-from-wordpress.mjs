#!/usr/bin/env node
/**
 * Builds the block editor's texts in a language from WordPress's own
 * translation (translate.wordpress.org, GPL-2.0-or-later, like Cleitext).
 *
 *   curl -sLO https://downloads.wordpress.org/translation/core/<version>/it_IT.zip
 *   unzip it_IT.zip -d it_IT
 *   node scripts/locale-from-wordpress.mjs it_IT it
 *
 * Writes src/locales/<lang>.json: the strings of the WordPress scripts the
 * editor uses (their JSON files) and the block texts of the PHP catalogue
 * (titles, descriptions, keywords, styles, variations), in the Jed format
 * of @wordpress/i18n's setLocaleData.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [dir, lang] = process.argv.slice(2);
if (!dir || !lang) {
  console.error('Usage: locale-from-wordpress.mjs <unzipped language pack> <language>');
  process.exit(1);
}
const wpLocale = dir
  .split('/')
  .filter(Boolean)
  .pop()
  .replace(/[^A-Za-z_]/g, '');

// The WordPress packages bundled in the editor (package.json, and their own dependencies).
const SCRIPTS = [
  'a11y',
  'block-editor',
  'block-library',
  'blocks',
  'commands',
  'components',
  'format-library',
  'keyboard-shortcuts',
  'notices',
  'patterns',
  'preferences',
  'rich-text',
];
// PHP catalogue contexts that the blocks' metadata is translated with.
const CONTEXTS =
  /^(block (title|description|keyword|style label|category)|block variation .*|.* block variation (name|title|description)|navigation link block (title|description))$/;

const messages = {};
let fromScripts = 0;
for (const name of SCRIPTS) {
  const hash = createHash('md5').update(`wp-includes/js/dist/${name}.js`).digest('hex');
  const file = join(dir, `${wpLocale}-${hash}.json`);
  if (!existsSync(file)) continue;
  const data = JSON.parse(readFileSync(file, 'utf8')).locale_data.messages;
  for (const [key, value] of Object.entries(data)) {
    if (key === '' || !Array.isArray(value) || !value.some(Boolean)) continue;
    messages[key] = value;
    fromScripts++;
  }
}

let fromPo = 0;
for (const entry of parsePo(readFileSync(join(dir, `${wpLocale}.po`), 'utf8'))) {
  if (!entry.ctxt || !CONTEXTS.test(entry.ctxt) || !entry.str.some(Boolean)) continue;
  messages[`${entry.ctxt}\u0004${entry.id}`] = entry.str;
  fromPo++;
}

const plural = readFileSync(join(dir, `${wpLocale}.po`), 'utf8').match(
  /Plural-Forms: ([^\\]+)/,
)?.[1];
const out = {
  '': { domain: 'default', lang, 'plural-forms': plural ?? 'nplurals=2; plural=n != 1;' },
  ...Object.fromEntries(Object.entries(messages).sort(([a], [b]) => (a < b ? -1 : 1))),
};
const target = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'locales',
  `${lang}.json`,
);
writeFileSync(target, `${JSON.stringify(out)}\n`);
console.log(`${target}: ${fromScripts} script strings, ${fromPo} block texts`);

/** The entries of a gettext .po file. */
function parsePo(text) {
  const entries = [];
  let current = null;
  let field = null;
  const unquote = (s) => JSON.parse(s);
  const flush = () => {
    if (current && current.id !== undefined) entries.push(current);
    current = { str: [] };
  };
  flush();
  for (const line of text.split('\n')) {
    let m;
    if (line.startsWith('#') || line.trim() === '') {
      if (line.trim() === '') field = null;
      continue;
    }
    if ((m = line.match(/^msgctxt (".*")$/))) {
      flush();
      current.ctxt = unquote(m[1]);
      field = 'ctxt';
    } else if ((m = line.match(/^msgid (".*")$/))) {
      if (current.id !== undefined) flush();
      current.id = unquote(m[1]);
      field = 'id';
    } else if ((m = line.match(/^msgid_plural (".*")$/))) {
      current.plural = unquote(m[1]);
      field = 'plural';
    } else if ((m = line.match(/^msgstr(?:\[(\d+)\])? (".*")$/))) {
      const i = Number(m[1] ?? 0);
      current.str[i] = unquote(m[2]);
      field = `str${i}`;
    } else if ((m = line.match(/^(".*")$/)) && field) {
      const s = unquote(m[1]);
      if (field.startsWith('str')) current.str[Number(field.slice(3))] += s;
      else current[field] += s;
    }
  }
  flush();
  return entries;
}
