/**
 * What a site makes of a pack: its choices (kept by the plugin, per site and
 * per pack, as the values of a form), the space they give, and the page the
 * visitor gets. The 3D is only a layer over this page: the HTML lists the
 * same places and links, so the site works without JavaScript, without
 * WebGL2, for search engines and for screen readers.
 *
 * Nothing here touches the server: the entries are read through `Lookup`.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import type { FieldDefinition, FieldValues } from '@cleitext/plugin-sdk';
import type { Pack } from './catalog.ts';
import {
  hotspotsFrom,
  isSafeHref,
  parseSpace,
  textIn,
  type Hotspot,
  type Space,
  type Text,
} from './format/space.ts';

/** The site's choices. */
export interface SiteConfig {
  /** The pack in use. */
  pack: string;
  /** The 3D opens by itself (when the visitor's device and settings allow it). */
  auto: boolean;
  /** Heading of the section; the pack's name when empty. */
  title: string;
  /** The form values of each pack, kept when another pack is chosen. */
  packs: Record<string, FieldValues>;
}

/** A hotspot's target as the server resolved it, as the viewer gets it. */
export interface Resolved {
  title: string;
  excerpt?: string;
  image?: string;
  url: string;
  action?: string;
  external?: boolean;
}

/** How the server reads the site's entries and pictures. */
export interface Lookup {
  /** A published entry, or null. */
  entry(id: string): Promise<{
    title: string;
    url: string;
    excerpt?: string | null;
    featuredMediaId?: string | null;
  } | null>;
  /** A picture's public address, or null. */
  media(id: string): Promise<string | null>;
}

export const DEFAULT_PACK = 'datacenter';
const LIMIT_EXCERPT = 280;
const LIMIT_LABEL = 60;
const LIMIT_TITLE = 120;

export function defaultConfig(): SiteConfig {
  return { pack: DEFAULT_PACK, auto: true, title: '', packs: {} };
}

/** Anything stored or sent, made into a config: unknown keys and wrong types are dropped. */
export function normalizeConfig(input: unknown): SiteConfig {
  const out = defaultConfig();
  if (!input || typeof input !== 'object') return out;
  const raw = input as Record<string, unknown>;
  if (typeof raw.pack === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(raw.pack))
    out.pack = raw.pack;
  if (typeof raw.auto === 'boolean') out.auto = raw.auto;
  if (typeof raw.title === 'string') out.title = raw.title.trim().slice(0, LIMIT_TITLE);
  if (raw.packs && typeof raw.packs === 'object') {
    for (const [id, values] of Object.entries(raw.packs as Record<string, unknown>)) {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || !values || typeof values !== 'object') continue;
      const clean: FieldValues = {};
      for (const [k, v] of Object.entries(values as Record<string, unknown>)) {
        if (!/^[hs]_[a-z0-9_]{1,80}$/.test(k)) continue;
        if (typeof v === 'string') clean[k] = v.slice(0, 2000);
        else if (v === null) clean[k] = null;
      }
      out.packs[id] = clean;
    }
  }
  return out;
}

/** Form field names use `_` where ids use `-`. */
const key = (id: string) => id.replace(/-/g, '_');

export type HotspotChoice =
  | { kind: 'off' }
  | { kind: 'entry'; id: string; label?: string }
  | { kind: 'url'; href: string; label?: string; action?: string };

/** What the site chose for a hotspot. */
export function hotspotChoice(values: FieldValues | undefined, hotspotId: string): HotspotChoice {
  const v = values ?? {};
  const k = key(hotspotId);
  const str = (name: string) => {
    const value = v[`h_${k}_${name}`];
    return typeof value === 'string' ? value.trim() : '';
  };
  const label = str('label').slice(0, LIMIT_LABEL) || undefined;
  const kind = str('kind');
  if (kind === 'entry' && str('entry')) return { kind: 'entry', id: str('entry'), label };
  if (kind === 'url' && isSafeHref(str('url')))
    return {
      kind: 'url',
      href: str('url'),
      label,
      action: str('action').slice(0, 40) || undefined,
    };
  return { kind: 'off' };
}

/** The form of a pack in the admin: for each hotspot what it opens, for each picture slot its picture. */
export function packFields(pack: Pack): FieldDefinition[] {
  const fields: FieldDefinition[] = [];
  for (const h of pack.space.hotspots ?? []) {
    const k = key(h.id);
    const name = textIn(h.label, 'it');
    const nameEn = textIn(h.label, 'en');
    fields.push(
      {
        name: `h_${k}_kind`,
        type: 'choice',
        display: 'buttons',
        group: { it: `Punto «${name}»`, en: `Point «${nameEn}»` },
        label: { it: 'Apre', en: 'Opens' },
        default: 'off',
        options: [
          { value: 'entry', label: { it: 'Una pagina del sito', en: 'A page of the site' } },
          { value: 'url', label: { it: 'Un indirizzo', en: 'An address' } },
          { value: 'off', label: { it: 'Niente (nascosto)', en: 'Nothing (hidden)' } },
        ],
      } as FieldDefinition,
      {
        name: `h_${k}_entry`,
        type: 'entry',
        label: { it: 'Pagina', en: 'Page' },
        showIf: { field: `h_${k}_kind`, equals: 'entry' },
      } as FieldDefinition,
      {
        name: `h_${k}_url`,
        type: 'url',
        label: { it: 'Indirizzo', en: 'Address' },
        showIf: { field: `h_${k}_kind`, equals: 'url' },
      } as FieldDefinition,
      {
        name: `h_${k}_action`,
        type: 'text',
        maxLength: 40,
        label: { it: 'Testo del pulsante', en: 'Button text' },
        help: {
          it: 'Per esempio «Vai su GitHub». Vuoto: «Apri il link».',
          en: 'For example «Go to GitHub». Empty: «Open the link».',
        },
        showIf: { field: `h_${k}_kind`, equals: 'url' },
      } as FieldDefinition,
      {
        name: `h_${k}_label`,
        type: 'text',
        maxLength: LIMIT_LABEL,
        label: { it: 'Etichetta nello spazio', en: 'Label in the space' },
        help: { it: `Vuota: «${name}».`, en: `Empty: «${nameEn}».` },
        showIf: { field: `h_${k}_kind`, not: 'off' },
      } as FieldDefinition,
    );
  }
  for (const s of pack.space.slots ?? []) {
    if (s.kind !== 'image') continue;
    fields.push({
      name: `s_${key(s.id)}`,
      type: 'media',
      group: { it: textIn(s.label, 'it'), en: textIn(s.label, 'en') },
      label: { it: 'Immagine', en: 'Picture' },
      help: {
        it: 'Vuota: il nome e il motto del sito. Meglio orizzontale, 16:9.',
        en: 'Empty: the site’s name and motto. Best landscape, 16:9.',
      },
    } as FieldDefinition);
  }
  return fields;
}

/**
 * The space of the site: the pack's, with the site's targets and labels and
 * hotspots without a target hidden. Checked again with the format's rules.
 */
export function siteSpace(
  pack: Pack,
  values: FieldValues | undefined,
  locale: string,
  images: Record<string, string>,
): Space {
  const space = structuredClone(pack.space);
  space.hotspots = (space.hotspots ?? []).map((h): Hotspot => {
    const choice = hotspotChoice(values, h.id);
    if (choice.kind === 'off') return { ...h, target: null, hidden: true };
    const label: Text = choice.label ? { ...h.label, [locale]: choice.label } : h.label;
    const target =
      choice.kind === 'entry'
        ? { kind: 'entry' as const, id: choice.id }
        : { kind: 'url' as const, href: choice.href };
    return { ...h, label, target };
  });
  space.slots = (space.slots ?? []).map((s) => {
    const image = images[s.id];
    return image ? { ...s, value: image } : { ...s, value: undefined };
  });
  return parseSpace(space);
}

/** Media ids of the picture slots the site filled. */
export function slotMedia(pack: Pack, values: FieldValues | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of pack.space.slots ?? []) {
    const v = values?.[`s_${key(s.id)}`];
    if (s.kind === 'image' && typeof v === 'string' && v) out[s.id] = v;
  }
  return out;
}

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const shorten = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;

/** The targets of the shown hotspots, read through `lookup`. Entries gone or unpublished leave their hotspot out. */
export async function resolveTargets(
  pack: Pack,
  values: FieldValues | undefined,
  lookup: Lookup,
  origin: string,
  locale: string,
): Promise<{ resolved: Record<string, Resolved>; entries: string[] }> {
  const resolved: Record<string, Resolved> = {};
  const entries: string[] = [];
  for (const h of pack.space.hotspots ?? []) {
    const choice = hotspotChoice(values, h.id);
    if (choice.kind === 'entry') {
      entries.push(choice.id);
      const entry = await lookup.entry(choice.id);
      if (!entry) continue;
      const excerpt = entry.excerpt ? shorten(plain(entry.excerpt), LIMIT_EXCERPT) : '';
      const image = entry.featuredMediaId ? await lookup.media(entry.featuredMediaId) : null;
      resolved[h.id] = {
        title: entry.title,
        url: entry.url,
        ...(excerpt ? { excerpt } : {}),
        ...(image ? { image } : {}),
      };
    } else if (choice.kind === 'url') {
      let external: boolean;
      try {
        external = new URL(choice.href, origin).origin !== new URL(origin).origin;
      } catch {
        continue;
      }
      resolved[h.id] = {
        title: choice.label ?? textIn(h.label, locale),
        url: choice.href,
        ...(choice.action ? { action: choice.action } : {}),
        ...(external ? { external } : {}),
      };
    }
  }
  return { resolved, entries };
}

/** The words of the page and of the viewer, in the visitor's language (Italian or English). */
export function words(locale: string) {
  const it = locale.split('-')[0] === 'it';
  return {
    enter: it ? 'Esplora in 3D' : 'Explore in 3D',
    find: it ? 'Cosa trovi' : 'What you will find',
    places: it ? 'Luoghi' : 'Places',
    viewer: it
      ? {}
      : {
          scene: '3D view. Drag or use the arrow keys to look around.',
          goTo: 'Go to',
          open: 'Open the page',
          openLink: 'Open the link',
          close: 'Close',
          classic: 'Classic site',
          places: 'Places',
          loading: 'Loading the space…',
          failed: 'The 3D space did not load. The classic site works as always.',
        },
  };
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export interface SectionInput {
  pack: Pack;
  space: Space;
  resolved: Record<string, Resolved>;
  locale: string;
  site: { name: string; tagline?: string };
  /** Heading of the section. */
  title: string;
  /** Address of the space, e.g. `/3d` (or `/en/3d`): each place has `<base>/<id>`. */
  base: string;
  /** Where the pack's files are, ending with `/`. */
  baseUrl: string;
  auto: boolean;
  /** The place the visitor asked for (`/3d/<id>`), else the space's start. */
  viewpoint?: string;
  /** `page`: the space's own page, whose title the theme shows; `h2`: a block, with its own heading. */
  heading: 'page' | 'h2';
  /** The page is the space's own address (`/3d…`): the viewer writes the places in it. */
  ownAddress: boolean;
}

/** The HTML section: the space as a list, with the data for the 3D. */
export function renderSection(input: SectionInput): string {
  const { space, resolved, locale } = input;
  const w = words(locale);
  const shown = (space.hotspots ?? []).filter((h) => !h.hidden && h.target && resolved[h.id]);
  const label = (h: Hotspot) => textIn(h.label, locale);
  const items = shown
    .map((h) => {
      const r = resolved[h.id]!;
      const rel = r.external ? ' rel="noopener"' : '';
      const excerpt = r.excerpt ? `: ${esc(r.excerpt)}` : '';
      return `<li id="${esc(h.id)}"><a href="${esc(r.url)}"${rel}>${esc(label(h))}</a>${excerpt}</li>`;
    })
    .join('');
  const places = space.viewpoints
    .map((vp) => {
      const here = hotspotsFrom(space, vp.id).filter((h) => resolved[h.id]);
      const names = here.map((h) => esc(label(h))).join(', ');
      return `<li><a href="${esc(`${input.base}/${vp.id}`)}">${esc(textIn(vp.label, locale))}</a>${names ? `: ${names}` : ''}</li>`;
    })
    .join('');
  const viewpoint = input.viewpoint ?? space.start;
  const data = {
    space,
    baseUrl: input.baseUrl,
    resolved,
    locale,
    site: input.site,
    auto: input.auto,
    words: w.viewer,
    ...(input.ownAddress ? { addressBase: input.base } : {}),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const h = input.heading;
  return (
    (h === 'page'
      ? `<section class="spazho" data-spazho data-viewpoint="${esc(viewpoint)}" aria-label="${esc(input.title)}">`
      : `<section class="spazho" data-spazho data-viewpoint="${esc(viewpoint)}" aria-labelledby="spazho-title">` +
        `<h2 id="spazho-title">${esc(input.title)}</h2>`) +
    `<p><button type="button" class="spazho-enter" data-spazho-enter hidden>${esc(w.enter)}</button></p>` +
    (items
      ? `<h${h === 'page' ? 2 : 3}>${esc(w.find)}</h${h === 'page' ? 2 : 3}><ul class="spazho-list">${items}</ul>`
      : '') +
    `<h${h === 'page' ? 2 : 3}>${esc(w.places)}</h${h === 'page' ? 2 : 3}><ul class="spazho-places">${places}</ul>` +
    `<script type="application/json">${json}</script>` +
    `</section>`
  );
}

/**
 * The config as `cleitext export` carries it (0.1.2): pages as `{ $entry }`
 * and pictures as `{ id, url }`, which the import remaps to the new site's.
 */
export async function exportConfig(
  config: SiteConfig,
  mediaUrl: (id: string) => Promise<string | null>,
): Promise<unknown> {
  const packs: Record<string, Record<string, unknown>> = {};
  for (const [pack, values] of Object.entries(config.packs)) {
    const out: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(values)) {
      if (typeof value === 'string' && value && /^h_.+_entry$/.test(name))
        out[name] = { $entry: value, prefix: '' };
      else if (typeof value === 'string' && value && name.startsWith('s_')) {
        const url = await mediaUrl(value);
        if (url) out[name] = { id: value, url };
      } else out[name] = value;
    }
    packs[pack] = out;
  }
  return { version: 1, config: { ...config, packs } };
}

/** The config of an import, with its pages and pictures already remapped. */
export function importConfig(data: unknown): SiteConfig | null {
  const raw = (data as { config?: unknown } | null)?.config;
  if (!raw || typeof raw !== 'object') return null;
  const config = raw as Record<string, unknown>;
  const packs: Record<string, Record<string, unknown>> = {};
  for (const [pack, values] of Object.entries((config.packs ?? {}) as Record<string, unknown>)) {
    if (!values || typeof values !== 'object') continue;
    const out: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(values as Record<string, unknown>)) {
      const id = value && typeof value === 'object' ? (value as { id?: unknown }).id : value;
      out[name] = typeof id === 'string' || id === null ? id : undefined;
    }
    packs[pack] = out;
  }
  return normalizeConfig({ ...config, packs });
}
