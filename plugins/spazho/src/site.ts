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
import type { Pack, ProPrepared, TrackEvent } from './catalog.ts';
import {
  hotspotsFrom,
  isSafeHref,
  parseSpace,
  textIn,
  type Hotspot,
  type Space,
  type Text,
} from './format/space.ts';
import { clock, parseCaptions, type Cue } from './captions.ts';

/** The site's choices. */
export interface SiteConfig {
  /** The pack in use. */
  pack: string;
  /** The 3D opens by itself (when the visitor's device and settings allow it). */
  auto: boolean;
  /** Heading of the section; the pack's name when empty. */
  title: string;
  /** What the site is, in a few lines: on the screen, read to screen readers and on the page (0.2.0). */
  intro: string;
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
  /** The page's text, to read it in the scene (0.4.0). */
  body?: Para[];
  /** A second button from Spazho Pro (0.5.0): «Add to cart», «Book»… */
  cta?: { label: string; href: string; external?: boolean };
}

/** A run of a paragraph: bold, or a link. */
export interface Run {
  text: string;
  bold?: boolean;
  href?: string;
}
/** A heading, paragraph or list item of a page, as the 3D reads it (0.4.0). */
export interface Para {
  kind: 'h' | 'p' | 'li';
  runs: Run[];
}

/** How the server reads the site's entries and pictures. */
export interface Lookup {
  /** A published entry, or null. */
  entry(id: string): Promise<{
    title: string;
    url: string;
    excerpt?: string | null;
    featuredMediaId?: string | null;
    /** The block document, to read the page in the scene (0.4.0). */
    document?: unknown;
  } | null>;
  /** A picture's (or, with `video`, an MP4's) public address, or null. */
  media(id: string, kind?: 'image' | 'video'): Promise<string | null>;
}

export const DEFAULT_PACK = 'datacenter';
const LIMIT_EXCERPT = 280;
/** Characters of a page read in the scene; longer pages end with «…» and the 2D page. */
const LIMIT_BODY = 6000;
const LIMIT_LABEL = 60;
const LIMIT_TITLE = 120;
const LIMIT_INTRO = 400;
/** Captions or a description of a video, pasted in the admin. */
const LIMIT_VIDEO_TEXT = 8000;

export function defaultConfig(): SiteConfig {
  return { pack: DEFAULT_PACK, auto: true, title: '', intro: '', packs: {} };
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
  if (typeof raw.intro === 'string') out.intro = raw.intro.trim().slice(0, LIMIT_INTRO);
  if (raw.packs && typeof raw.packs === 'object') {
    for (const [id, values] of Object.entries(raw.packs as Record<string, unknown>)) {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || !values || typeof values !== 'object') continue;
      const clean: FieldValues = {};
      for (const [k, v] of Object.entries(values as Record<string, unknown>)) {
        if (!/^[hstp]_[a-z0-9_]{1,80}$/.test(k)) continue;
        if (typeof v === 'string') clean[k] = v.slice(0, k[0] === 't' ? LIMIT_VIDEO_TEXT : 2000);
        else if (v === null) clean[k] = null;
        // Spazho Pro's switches (0.5.0).
        else if (typeof v === 'boolean' && k[0] === 'p') clean[k] = v;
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
    if (h.target) continue; // set by the pack (the remote): nothing to choose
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
    if (s.kind === 'video') {
      const group = { it: textIn(s.label, 'it'), en: textIn(s.label, 'en') };
      fields.push(
        {
          name: `s_${key(s.id)}`,
          type: 'file',
          accept: ['video/mp4'],
          group,
          label: { it: 'Video (MP4)', en: 'Video (MP4)' },
          help: {
            it: 'Breve, muto, 16:9: parte sullo schermo quando il visitatore preme Play, e si scarica solo allora. Vuoto: niente telecomando.',
            en: 'Short, silent, 16:9: it plays on the screen when the visitor presses Play, and downloads only then. Empty: no remote.',
          },
        } as FieldDefinition,
        {
          name: `s_${key(s.id)}_poster`,
          type: 'media',
          group,
          label: { it: 'Copertina del video', en: 'Video cover' },
          help: {
            it: 'L’immagine mostrata nella pagina prima che il video parta, 16:9. Vuota: il primo fotogramma, dove il browser lo mostra.',
            en: 'The picture shown on the page before the video plays, 16:9. Empty: the first frame, where the browser shows it.',
          },
        } as FieldDefinition,
        {
          name: `t_${key(s.id)}`,
          type: 'text',
          multiline: true,
          maxLength: LIMIT_VIDEO_TEXT,
          group,
          label: { it: 'Didascalie o descrizione', en: 'Captions or description' },
          help: {
            it: 'Il testo del video per chi non lo vede: incolla un file WebVTT (inizia con WEBVTT) oppure scrivi una descrizione. Compare sotto il video nella pagina e viene letto dai lettori di schermo.',
            en: 'The video as text, for those who cannot see it: paste a WebVTT file (it starts with WEBVTT) or write a description. It is shown under the video on the page and read by screen readers.',
          },
        } as FieldDefinition,
      );
      continue;
    }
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
  media: Record<string, string>,
): Space {
  const space = structuredClone(pack.space);
  space.hotspots = (space.hotspots ?? []).map((h): Hotspot => {
    // The remote shows only with a video to play.
    if (h.target?.kind === 'play')
      return media[h.target.slot] ? h : { ...h, target: null, hidden: true };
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
    const url = media[s.id];
    if (!url) return { ...s, value: undefined };
    return s.kind === 'video' ? { ...s, value: { src: url } } : { ...s, value: url };
  });
  return parseSpace(space);
}

/** Media ids of the picture and video slots the site filled, with the kind each needs. */
export function slotMedia(
  pack: Pack,
  values: FieldValues | undefined,
): Record<string, { id: string; kind: 'image' | 'video' }> {
  const out: Record<string, { id: string; kind: 'image' | 'video' }> = {};
  for (const s of pack.space.slots ?? []) {
    const v = values?.[`s_${key(s.id)}`];
    if ((s.kind === 'image' || s.kind === 'video') && typeof v === 'string' && v)
      out[s.id] = { id: v, kind: s.kind };
  }
  return out;
}

/** The text of a video slot: its captions when it is WebVTT, else a description. */
export function videoText(
  pack: Pack,
  values: FieldValues | undefined,
): { slot: string; cues: Cue[]; description: string; posterId?: string } | null {
  const slot = (pack.space.slots ?? []).find((s) => s.kind === 'video');
  if (!slot) return null;
  const raw = values?.[`t_${key(slot.id)}`];
  const text = typeof raw === 'string' ? raw.trim() : '';
  const cues = parseCaptions(text);
  const poster = values?.[`s_${key(slot.id)}_poster`];
  return {
    slot: slot.id,
    cues,
    description: cues.length ? '' : text,
    ...(typeof poster === 'string' && poster ? { posterId: poster } : {}),
  };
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
      const body = h.read ? pageBody(entry.document) : [];
      resolved[h.id] = {
        title: entry.title,
        url: entry.url,
        ...(excerpt ? { excerpt } : {}),
        ...(image ? { image } : {}),
        ...(body.length ? { body } : {}),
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

/**
 * A page's blocks as paragraphs to read in the scene (0.4.0): headings,
 * paragraphs, list items and buttons (as links), bold and links kept, the
 * rest left to the 2D page. At most LIMIT_BODY characters.
 */
export function pageBody(document: unknown): Para[] {
  const out: Para[] = [];
  let left = LIMIT_BODY;
  const runsOf = (content: unknown, href?: string): Run[] => {
    const runs: Run[] = [];
    for (const item of Array.isArray(content) ? content : []) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      if (o.type === 'link' && typeof o.href === 'string') {
        runs.push(...runsOf(o.children, o.href));
        continue;
      }
      if (typeof o.text !== 'string' || !o.text) continue;
      const bold = Array.isArray(o.marks) && o.marks.includes('bold');
      runs.push({
        text: o.text.replace(/\s+/g, ' '),
        ...(bold ? { bold } : {}),
        ...(href && safeHref(href) ? { href } : {}),
      });
    }
    return runs;
  };
  const push = (kind: Para['kind'], runs: Run[]) => {
    const length = runs.reduce((n, r) => n + r.text.length, 0);
    if (!length || left <= 0) return;
    if (length > left) {
      runs = [{ text: shorten(runs.map((r) => r.text).join(''), left) }];
    }
    left -= length;
    out.push({ kind, runs });
  };
  const walk = (blocks: unknown) => {
    for (const block of Array.isArray(blocks) ? blocks : []) {
      if (!block || typeof block !== 'object') continue;
      const b = block as {
        type?: string;
        content?: unknown;
        children?: unknown;
        attrs?: Record<string, unknown>;
      };
      if (b.type === 'core/heading') push('h', runsOf(b.content));
      else if (b.type === 'core/paragraph') push('p', runsOf(b.content));
      else if (b.type === 'core/list-item') push('li', runsOf(b.content));
      else if (b.type === 'core/button') {
        const href = typeof b.attrs?.url === 'string' ? b.attrs.url : undefined;
        push('p', runsOf(b.content, href));
      } else walk(b.children);
    }
  };
  walk((document as { blocks?: unknown } | null | undefined)?.blocks);
  return out;
}

/** Links a visitor may follow from the scene: the site's own paths, web addresses and mail. */
function safeHref(href: string): boolean {
  return /^(\/(?!\/)|https?:\/\/|mailto:)/i.test(href);
}

/** The words of the page and of the viewer, in the visitor's language (Italian or English). */
export function words(locale: string) {
  const it = locale.split('-')[0] === 'it';
  return {
    enter: it ? 'Esplora in 3D' : 'Explore in 3D',
    find: it ? 'Cosa trovi' : 'What you will find',
    places: it ? 'Luoghi' : 'Places',
    video: it ? 'Il video' : 'The video',
    transcript: it ? 'Il video in testo' : 'The video as text',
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
          watch: 'Watch the video',
          play: '▶ Play',
          pause: '❚❚ Pause',
          resume: '▶ Resume',
          leaveVideo: 'Leave the video',
          prev: 'Back',
          next: 'Next',
          page: 'Page',
          of: 'of',
          read: 'Read',
          plan: 'Map',
          planTitle: 'Map of the place: choose where to go',
          here: 'You are here',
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
  /** What the site is, in a few lines (0.2.0); empty: none. */
  intro?: string;
  /** Address of the space, e.g. `/3d` (or `/en/3d`): each place has `<base>/<id>`. */
  base: string;
  /** Where the pack's files are, ending with `/`. */
  baseUrl: string;
  /** The pack's still of the place (`preview.webp`), when it has one. */
  preview?: string;
  /** The video of the screen and its text, when the site gave one. */
  video?: { slot: string; src: string; poster?: string; cues: Cue[]; description: string } | null;
  auto: boolean;
  /** The place the visitor asked for (`/3d/<id>`), else the space's start. */
  viewpoint?: string;
  /** `page`: the space's own page, whose title the theme shows; `h2`: a block, with its own heading. */
  heading: 'page' | 'h2';
  /** Spazho Pro (0.5.0): the floor plan, and where the viewer counts the paths. */
  plan?: boolean;
  track?: string;
  /** The page is the space's own address (`/3d…`): the viewer writes the places in it. */
  ownAddress: boolean;
}

/**
 * The HTML section (0.2.0): a window in the place's colours over any theme,
 * with the still of the place, what the site is, the video as a normal video
 * with its text, the points as cards and the places; and the data for the 3D.
 */
export function renderSection(input: SectionInput): string {
  const { space, resolved, locale } = input;
  const w = words(locale);
  const shown = (space.hotspots ?? []).filter(
    (h) => !h.hidden && h.target && h.target.kind !== 'play' && resolved[h.id],
  );
  const label = (h: Hotspot) => textIn(h.label, locale);
  const cards = shown
    .map((h) => {
      const r = resolved[h.id]!;
      const rel = r.external ? ' rel="noopener"' : '';
      const excerpt = r.excerpt ? `<span class="spazho-card-text">${esc(r.excerpt)}</span>` : '';
      const cta = r.cta
        ? `<a class="spazho-cta" href="${esc(r.cta.href)}"${r.cta.external ? ' rel="noopener"' : ''}>${esc(r.cta.label)}</a>`
        : '';
      return (
        `<li id="${esc(h.id)}"><a class="spazho-card" href="${esc(r.url)}"${rel}>` +
        `<span class="spazho-card-title">${esc(label(h))}</span>${excerpt}</a>${cta}</li>`
      );
    })
    .join('');
  const places = space.viewpoints
    .map((vp) => {
      const here = hotspotsFrom(space, vp.id).filter(
        (h) => resolved[h.id] && h.target?.kind !== 'play',
      );
      const names = here.map((h) => esc(label(h))).join(', ');
      return `<li><a href="${esc(`${input.base}/${vp.id}`)}">${esc(textIn(vp.label, locale))}</a>${names ? `<span>${names}</span>` : ''}</li>`;
    })
    .join('');
  const env = space.environment.type === 'model' ? space.environment : null;
  const colors = [
    env?.background && `--spazho-bg:${env.background}`,
    env?.accent && `--spazho-accent:${env.accent}`,
    env?.warm && `--spazho-warm:${env.warm}`,
  ]
    .filter(Boolean)
    .join(';');
  const intro = input.intro?.trim();
  const video = input.video;
  const viewpoint = input.viewpoint ?? space.start;
  const data = {
    space,
    baseUrl: input.baseUrl,
    resolved,
    locale,
    site: input.site,
    ...(intro ? { intro } : {}),
    ...(video ? { video: { slot: video.slot, cues: video.cues } } : {}),
    auto: input.auto,
    words: w.viewer,
    ...(input.plan ? { plan: true } : {}),
    ...(input.track ? { track: input.track } : {}),
    ...(input.ownAddress ? { addressBase: input.base } : {}),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const h = input.heading;
  const sub = h === 'page' ? 'h2' : 'h3';
  const hero =
    `<div class="spazho-hero">` +
    (input.preview
      ? `<div class="spazho-shot"><img src="${esc(input.preview)}" alt="" width="1280" height="720" loading="lazy" decoding="async">` +
        `<button type="button" class="spazho-enter" data-spazho-enter hidden>${esc(w.enter)}</button></div>`
      : `<p><button type="button" class="spazho-enter" data-spazho-enter hidden>${esc(w.enter)}</button></p>`) +
    (intro ? `<p class="spazho-intro">${esc(intro)}</p>` : '') +
    `</div>`;
  let videoHtml = '';
  if (video) {
    const text = video.cues.length
      ? `<details><summary>${esc(w.transcript)}</summary><ol class="spazho-transcript">${video.cues
          .map((c) => `<li><span>${clock(c.start)}</span> ${esc(c.text)}</li>`)
          .join('')}</ol></details>`
      : video.description
        ? `<p>${esc(video.description)}</p>`
        : '';
    videoHtml =
      `<figure class="spazho-video"><video src="${esc(video.src)}"${video.poster ? ` poster="${esc(video.poster)}"` : ''} controls muted playsinline preload="${video.poster ? 'none' : 'metadata'}" aria-label="${esc(`${w.video}: ${input.site.name}`)}"></video>` +
      (text ? `<figcaption>${text}</figcaption>` : '') +
      `</figure>`;
  }
  return (
    `<section class="spazho" data-spazho data-viewpoint="${esc(viewpoint)}"` +
    (colors ? ` style="${esc(colors)}"` : '') +
    (h === 'page'
      ? ` aria-label="${esc(input.title)}">`
      : ` aria-labelledby="spazho-title"><h2 id="spazho-title">${esc(input.title)}</h2>`) +
    hero +
    videoHtml +
    (cards ? `<${sub}>${esc(w.find)}</${sub}><ul class="spazho-cards">${cards}</ul>` : '') +
    `<${sub}>${esc(w.places)}</${sub}><ul class="spazho-places">${places}</ul>` +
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

const HEX = /^#[0-9a-f]{6}$/i;

/** A button's address: a path of the site or https, never `//host`, `javascript:` or plain http. */
export function safeActionHref(href: string): boolean {
  if (href.length > 2000 || /[\s\\]/.test(href)) return false;
  if (href.startsWith('/')) return !href.startsWith('//');
  try {
    return new URL(href).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Applies what Spazho Pro prepared (0.5.0) to the site's space and targets:
 * colours of `color` slots and of the place, and a button on the points
 * that show. Entries are resolved through `entryUrl`; anything unsafe or
 * unknown is left out. Returns the entries used, for the cache tags.
 */
export async function applyPro(
  space: Space,
  resolved: Record<string, Resolved>,
  prepared: ProPrepared,
  entryUrl: (id: string) => Promise<string | null>,
  origin: string,
): Promise<string[]> {
  const entries: string[] = [];
  for (const slot of space.slots ?? []) {
    const value = prepared.colors?.[slot.id];
    if (slot.kind === 'color' && typeof value === 'string' && HEX.test(value)) slot.value = value;
  }
  const env = space.environment;
  if (env.type === 'model') {
    if (typeof prepared.accent === 'string' && HEX.test(prepared.accent))
      env.accent = prepared.accent;
    if (typeof prepared.warm === 'string' && HEX.test(prepared.warm)) env.warm = prepared.warm;
  }
  for (const [id, action] of Object.entries(prepared.actions ?? {})) {
    const r = resolved[id];
    const label = typeof action?.label === 'string' ? action.label.trim().slice(0, 40) : '';
    if (!r || !label) continue;
    let href: string | null = null;
    if (typeof action.entry === 'string' && action.entry) {
      entries.push(action.entry);
      href = await entryUrl(action.entry);
    } else if (typeof action.href === 'string') href = action.href.trim();
    if (!href || !safeActionHref(href)) continue;
    let external: boolean;
    try {
      external = new URL(href, origin).origin !== new URL(origin).origin;
    } catch {
      continue;
    }
    r.cta = { label, href, ...(external ? { external } : {}) };
  }
  return entries;
}

/** The steps the viewer sent (0.5.0), checked against the pack: at most 20, ids it knows. */
export function trackEvents(body: unknown, pack: Pack): TrackEvent[] {
  const list = (body as { events?: unknown } | null)?.events;
  if (!Array.isArray(list)) return [];
  const places = new Set(pack.space.viewpoints.map((v) => v.id));
  const points = new Set((pack.space.hotspots ?? []).map((h) => h.id));
  const out: TrackEvent[] = [];
  for (const raw of list.slice(0, 20)) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    const id = typeof e.id === 'string' ? e.id : '';
    if (e.kind === 'v' && places.has(id)) {
      const from = typeof e.from === 'string' && places.has(e.from) ? e.from : undefined;
      out.push({ kind: 'v', pack: pack.id, id, ...(from ? { from } : {}) });
    } else if ((e.kind === 'h' || e.kind === 'a' || e.kind === 'p') && points.has(id))
      out.push({ kind: e.kind, pack: pack.id, id });
  }
  return out;
}
