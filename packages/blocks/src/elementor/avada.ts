/**
 * Avada's Fusion Builder layouts (shortcodes `[fusion_builder_container]…`
 * in the post content, Theme Builder sections and Library elements) →
 * Fresco. As for WPBakery, each container, column and element is rewritten
 * as Elementor's own (containers, widgets), then converted as those, so
 * backgrounds, spacing, images, buttons and the rest share one conversion.
 * Avada's global colors (`var(--awb-color4)`) become Fresco's global colors
 * of the same names (`awb-color4`), whose values come from Avada's options
 * (`fusionKit`) or, without them, Avada's default palette. Elements without
 * a counterpart keep their text and are reported by name. The shortcode
 * names and their attributes are a data format: they appear here only to be
 * read.
 */
import type { CxdBlock } from '../cxd.js';
import { parseShortcodeAttrs } from '../html/shortcodes.js';
import {
  ANIMATIONS,
  elementorToFresco,
  type ElementorContext,
  type ElementorNode,
} from './convert.js';
import { type Settings } from './values.js';
import { vcAutop } from './wpbakery.js';

export interface FusionNode {
  tag: string;
  attrs: Record<string, string>;
  /** The element's text and child elements, in order. */
  parts: (string | FusionNode)[];
}

export interface FusionContext extends ElementorContext {
  /** A WordPress attachment's address (image ids of Avada's elements). */
  attachmentUrl?(id: number): string | undefined;
  /** The attachment id of an address of the media library, when it is one. */
  attachmentId?(url: string): number | undefined;
  /** The layout of a Library element (`fusion_element`), for global elements. */
  library?(id: number): string | undefined;
  /** The content of an Avada form (`fusion_form`), for its form element. */
  form?(id: number): { title: string; content: string } | undefined;
  /** Avada's options (`fusionOptions`), when they came with the export. */
  options?: Settings | null;
  /** Global colors the layout uses (`awb-color4`…), to report those without a value. */
  usedColor?(id: string): void;
}

/** Elements holding other elements; the others hold text (nested shortcodes are part of it). */
const CONTAINERS = new Set([
  'fusion_builder_container',
  'fusion_builder_row',
  'fusion_builder_row_inner',
  'fusion_builder_column',
  'fusion_builder_column_inner',
  'fusion_tabs',
  'fusion_tab',
  'fusion_accordion',
  'fusion_toggle',
  'fusion_checklist',
  'fusion_content_boxes',
  'fusion_counters_box',
  'fusion_counters_circle',
  'fusion_gallery',
  'fusion_images',
  'fusion_slider',
  'fusion_testimonials',
  'fusion_modal',
]);

const TAG = /\[(\/?)(fusion_[a-z0-9_]+)((?:[^\]"']|"[^"]*"|'[^']*')*?)(\/?)\]/gi;

/** Whether a text holds a Fusion Builder layout. */
export const isFusionLayout = (text: string): boolean =>
  /\[fusion_builder_(container|column|row)[\s\]]/.test(text);

/** The elements of a layout as a tree. Other shortcodes and HTML are text. */
export function parseFusion(text: string): FusionNode[] {
  const root: FusionNode = { tag: '', attrs: {}, parts: [] };
  const stack: FusionNode[] = [root];
  let last = 0;
  const push = (node: FusionNode, value: string) => {
    if (!value) return;
    const prev = node.parts.at(-1);
    if (typeof prev === 'string') node.parts[node.parts.length - 1] = prev + value;
    else node.parts.push(value);
  };
  for (const m of text.matchAll(TAG)) {
    const [, closing, rawTag, rawAttrs, selfClosing] = m;
    const tag = rawTag!.toLowerCase();
    const top = stack.at(-1)!;
    const leaf = top !== root && !CONTAINERS.has(top.tag);
    if (closing) {
      const at = stack.findLastIndex((entry) => entry.tag === tag);
      // Inside a text element, only its own end counts.
      if (leaf && at !== stack.length - 1) continue;
      push(top, text.slice(last, m.index));
      last = m.index + m[0].length;
      if (at > 0) stack.length = at;
      continue;
    }
    if (leaf) continue;
    push(top, text.slice(last, m.index));
    last = m.index + m[0].length;
    const attrs: Record<string, string> = {};
    for (const [key, value] of Object.entries(parseShortcodeAttrs(rawAttrs ?? ''))) {
      if (!/^\d+$/.test(key)) attrs[key] = value;
    }
    const node: FusionNode = { tag, attrs, parts: [] };
    top.parts.push(node);
    if (!selfClosing && closes(text, tag, last)) stack.push(node);
  }
  push(stack.at(-1)!, text.slice(last));
  return root.parts.filter((p): p is FusionNode => typeof p !== 'string');
}

/** Whether an element's end comes before another element of its name. */
function closes(text: string, tag: string, from: number): boolean {
  const end = text.indexOf(`[/${tag}]`, from);
  if (end < 0) return false;
  if (CONTAINERS.has(tag)) return true;
  const next = new RegExp(`\\[${tag}[\\s\\]/]`, 'g');
  next.lastIndex = from;
  const open = next.exec(text);
  return !open || open.index > end;
}

/** The text of an element (without its child elements). */
const textOf = (node: FusionNode): string =>
  node.parts.filter((p): p is string => typeof p === 'string').join('');
const childrenOf = (node: FusionNode, tag?: string): FusionNode[] =>
  node.parts.filter((p): p is FusionNode => typeof p !== 'string' && (!tag || p.tag === tag));

// ---- Values -------------------------------------------------------------------------

const LENGTH = /^(-?\d*\.?\d+)\s*(px|em|rem|%|vh|vw)?$/i;
const length = (value: string | undefined, unit = 'px') => {
  const m = LENGTH.exec((value ?? '').trim());
  return m ? { size: Number(m[1]), unit: (m[2] ?? unit).toLowerCase() } : undefined;
};
/**
 * Four sides as an Elementor box. Fresco's boxes have one unit: when the
 * sides mix pixels and percentages, percentages become pixels of
 * `reference` (the width they are of), when it is known.
 */
const boxOf = (sides: (string | undefined)[], reference?: number): Settings | undefined => {
  let values = sides.map((v) => length(v));
  if (values.every((v) => !v)) return undefined;
  const units = new Set(values.filter((v) => v && v.size).map((v) => v!.unit));
  if (units.size > 1 && units.has('%') && reference) {
    values = values.map((v) =>
      v && v.unit === '%' ? { size: Math.round((v.size * reference) / 100), unit: 'px' } : v,
    );
  }
  const unit = values.find((v) => v && v.size)?.unit ?? values.find(Boolean)!.unit;
  return {
    unit,
    top: String(values[0]?.size ?? 0),
    right: String(values[1]?.size ?? 0),
    bottom: String(values[2]?.size ?? 0),
    left: String(values[3]?.size ?? 0),
    isLinked: false,
  };
};
const SIDE_NAMES = ['top', 'right', 'bottom', 'left'] as const;
/** Avada's devices: large (desktop), medium (tablet), small (phone). */
const DEVICE_SUFFIX: [string, string][] = [
  ['', ''],
  ['_medium', '_tablet'],
  ['_small', '_mobile'],
];

/**
 * Four sides of each device as Elementor boxes (`key`, `key_tablet`,
 * `key_mobile`). `name(side)` is the attribute of a side; a device without a
 * value of its own for a side has the larger device's (as in Avada).
 */
function sidesOf(
  a: Record<string, string>,
  name: (side: string) => string,
  key: string,
  defaults: (string | undefined)[] = [],
  /** Pixels a percentage is of, per device (for sides mixing units). */
  references: number[] = [],
): Settings {
  const out: Settings = {};
  let previous: (string | undefined)[] = SIDE_NAMES.map((s, i) => a[name(s)] || defaults[i]);
  DEVICE_SUFFIX.forEach(([from, to], i) => {
    const own = SIDE_NAMES.map((s) => a[`${name(s)}${from}`] || undefined);
    if (i > 0 && own.every((v) => v === undefined)) return;
    const values = i === 0 ? previous : own.map((v, j) => v ?? previous[j]);
    previous = values;
    const value = boxOf(values, references[i]);
    if (value) out[`${key}${to}`] = value;
  });
  return out;
}

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\)|transparent)$/i;

/** Avada's legacy color names (buttons, boxes). */
const NAMED: Record<string, string> = {
  green: '#a0ce4e',
  darkgreen: '#7c9e3f',
  orange: '#e9a825',
  blue: '#2f70b3',
  red: '#e10707',
  pink: '#e9a0d2',
  darkgray: '#555555',
  lightgray: '#bbbbbb',
};

/** Avada's default palette (Avada → Options → Colors), for sites whose options are not given. */
export const AVADA_PALETTE: Record<string, string> = {
  color1: '#ffffff',
  color2: '#f9f9fb',
  color3: '#f2f3f5',
  color4: '#65bd7d',
  color5: '#198fd9',
  color6: '#434549',
  color7: '#212326',
  color8: '#141617',
};

/** A global color of a value (`var(--awb-color4)`, its lighter `hsla(var(--awb-color4-h)…)`). */
const globalOf = (value: string): string | undefined => {
  const m = /var\(\s*--awb-(color\d|custom_color_\d+)(?:-[hsla])?\s*\)/i.exec(value);
  return m ? `awb-${m[1]!.toLowerCase().replace(/_/g, '-')}` : undefined;
};

/** A section of Avada's options: the export file, or the option itself (`fusion_options`). */
export function fusionOptions(value: unknown): Settings | null {
  const looksLike = (o: Settings) =>
    ['color_palette', 'site_width', 'primary_color', 'body_typography', 'h1_typography'].some(
      (key) => key in o,
    );
  const seen = new Set<unknown>();
  const visit = (o: unknown, depth: number): Settings | null => {
    if (depth > 4 || !o || typeof o !== 'object' || Array.isArray(o) || seen.has(o)) return null;
    seen.add(o);
    const record = o as Settings;
    if (looksLike(record)) return record;
    for (const key of ['fusion_options', 'avada_options', 'options', 'data']) {
      const found = visit(record[key], depth + 1);
      if (found) return found;
    }
    return null;
  };
  return visit(value, 0);
}

const optionString = (options: Settings | null | undefined, key: string): string => {
  const v = options?.[key];
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
};

/** The palette of Avada's options (`color_palette`): global color → value and title. */
function palette(
  options: Settings | null | undefined,
): Map<string, { value: string; title: string }> {
  const out = new Map<string, { value: string; title: string }>();
  const raw = options?.color_palette;
  const record =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw) as unknown;
          } catch {
            return null;
          }
        })()
      : raw;
  if (record && typeof record === 'object' && !Array.isArray(record)) {
    for (const [key, entry] of Object.entries(record as Settings)) {
      const e = entry && typeof entry === 'object' ? (entry as Settings) : {};
      const value = typeof e.color === 'string' ? e.color.trim() : '';
      if (!/^(color\d|custom_color_\d+)$/.test(key) || !COLOR.test(value)) continue;
      out.set(`awb-${key.replace(/_/g, '-')}`, {
        value,
        title: typeof e.label === 'string' && e.label.trim() ? e.label.trim() : key,
      });
    }
  }
  return out;
}

export interface FusionKit {
  /** Fresco's kit: the global colors (and the content width) of the site. */
  kit: Settings;
  /** Global colors without a value (custom colors of a site whose options are not given). */
  missing: string[];
}

/**
 * Avada's options (or its defaults) as Fresco's kit: the global colors of
 * the palette the pages use (`awb-color1`…`awb-color8`, custom colors), the
 * site width and the breakpoints.
 */
export function fusionKit(options: Settings | null | undefined, used: Iterable<string>): FusionKit {
  const own = palette(options);
  const ids = new Set<string>([
    ...Object.keys(AVADA_PALETTE).map((key) => `awb-${key}`),
    ...own.keys(),
    ...used,
  ]);
  const missing: string[] = [];
  const colors = [...ids].map((id) => {
    const found = own.get(id);
    const base = AVADA_PALETTE[id.replace(/^awb-/, '')];
    if (!found && !base) missing.push(id);
    const number = /(\d+)$/.exec(id)?.[1] ?? '';
    return {
      id,
      title:
        found?.title ??
        (id.startsWith('awb-custom') ? `Custom color ${number}` : `Color ${number}`),
      value: found?.value ?? base ?? '#888888',
    };
  });
  const width = length(optionString(options, 'site_width'));
  return {
    kit: {
      colors,
      containerWidth: width && width.unit === 'px' ? width : { size: 1200, unit: 'px' },
      breakpoints: { tablet: 1024, mobile: 640 },
    },
    missing,
  };
}

/** Font Awesome classes as Avada writes them (`fa-gift fas`, `fas fa-gift`, `fa-gift`) → Elementor's icon. */
function faIcon(value: string | undefined): Settings | undefined {
  const classes = (value ?? '').trim().split(/\s+/);
  const name = classes.find(
    (c) => /^fa-[\w-]+$/.test(c) && !/^fa-(solid|regular|brands|light)$/.test(c),
  );
  if (!name) return undefined;
  const style = classes.find((c) => /^fa[srbld]$/.test(c)) ?? 'fas';
  return {
    value: `${style === 'fab' ? 'fab' : style === 'far' ? 'far' : 'fas'} ${name}`,
    library: style === 'fab' ? 'fa-brands' : style === 'far' ? 'fa-regular' : 'fa-solid',
  };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** UTF-8 text of base64 (Avada's code blocks and some attributes), or null when it is not. */
function base64Text(value: string): string | null {
  const v = value.replace(/\s+/g, '');
  if (!v || v.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
  let bits = 0;
  let acc = 0;
  let escaped = '';
  for (const ch of v.replace(/=+$/, '')) {
    acc = ((acc << 6) | B64.indexOf(ch)) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      escaped += `%${((acc >> bits) & 0xff).toString(16).padStart(2, '0')}`;
    }
  }
  try {
    const text = decodeURIComponent(escaped);
    // Text, not binary data.
    return [...text].some(
      (ch) => ch.charCodeAt(0) < 9 || (ch.charCodeAt(0) > 13 && ch.charCodeAt(0) < 32),
    )
      ? null
      : text;
  } catch {
    return null;
  }
}

/** Post titles and featured images in these nodes link to their post. */
function linkToPost(nodes: ElementorNode[]): void {
  for (const n of nodes) {
    if (
      (n.widgetType === 'theme-post-title' || n.widgetType === 'theme-post-featured-image') &&
      n.settings &&
      !Array.isArray(n.settings)
    )
      (n.settings as Settings).link_to = 'post';
    linkToPost(n.elements ?? []);
  }
}

/** A JSON attribute encoded in base64 (`dynamic_params`), or an empty object. */
function base64Json(value: string | undefined): Settings {
  const text = base64Text(value ?? '');
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Settings)
      : {};
  } catch {
    return {};
  }
}

/** A column's width: `1_2`, `33.33`, `auto`. */
const fraction = (value: string | undefined): number | undefined => {
  const v = (value ?? '').trim();
  const m = /^(\d+)_(\d+)$/.exec(v);
  if (m) return Math.round((Number(m[1]) / Number(m[2])) * 100000) / 1000;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : undefined;
};

/** Avada's `left top` (horizontal first) → Elementor's `top left`. */
const position = (value: string | undefined): string | undefined => {
  const parts = (value ?? '').trim().toLowerCase().split(/\s+/);
  if (parts.length !== 2) return undefined;
  const [h, v] =
    ['left', 'right'].includes(parts[1]!) || ['top', 'bottom'].includes(parts[0]!)
      ? [parts[1], parts[0]]
      : [parts[0], parts[1]];
  const out = `${v} ${h}`;
  return /^(top|center|bottom) (left|center|right)$/.test(out) ? out : undefined;
};

/** WordPress's autop as Avada applies it to texts, and Avada's inline shortcodes as HTML. */
const plain = (html: string) =>
  html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

let counter = 0;
const id = () => `fu${(counter++).toString(36)}`;

/** A layout (post content) → Fresco blocks, or null when it has no element. */
export function fusionToFresco(content: string, ctx: FusionContext): CxdBlock[] | null {
  const tree = parseFusion(content);
  if (!tree.length) return null;
  const unknown = new Map<string, number>();
  const notes = new Map<string, number>();
  const note = (text: string) => notes.set(text, (notes.get(text) ?? 0) + 1);
  const options = ctx.options ?? null;
  const elements = convertFusion(tree, ctx, { unknown, note, options, depth: 0 });
  for (const [tag, n] of unknown) {
    ctx.unconverted?.(tag, n);
    ctx.warn(
      `${n} Avada element(s) "${tag}" have no Fresco counterpart yet: their text, if any, was kept.`,
    );
  }
  for (const [text, n] of notes) ctx.warn(`${text}${n > 1 ? ` (${n}×)` : ''}.`);
  return elementorToFresco(JSON.stringify(elements), ctx);
}

interface State {
  unknown: Map<string, number>;
  note(text: string): void;
  options: Settings | null;
  /** Global elements inside global elements: how deep. */
  depth: number;
}

/** The tree of a layout → Elementor's elements. */
function convertFusion(tree: FusionNode[], ctx: FusionContext, state: State): ElementorNode[] {
  const { note, options } = state;
  const opt = (key: string) => optionString(options, key);

  const widget = (widgetType: string, settings: Settings): ElementorNode => ({
    id: id(),
    elType: 'widget',
    widgetType,
    settings,
    elements: [],
  });
  const box = (settings: Settings, elements: ElementorNode[]): ElementorNode => ({
    id: id(),
    elType: 'container',
    settings,
    elements,
  });

  /** A color setting: Avada's global color, or its own value. */
  const setColor = (s: Settings, key: string, raw: string | undefined) => {
    const value = (raw ?? '').trim();
    if (!value) return;
    const global = globalOf(value);
    if (global) {
      ctx.usedColor?.(global);
      s.__globals__ = {
        ...((s.__globals__ as Settings | undefined) ?? {}),
        [key]: `globals/colors?id=${global}`,
      };
    } else if (COLOR.test(value)) s[key] = value;
    else if (NAMED[value.toLowerCase()]) s[key] = NAMED[value.toLowerCase()];
  };

  const image = (url: string | undefined, attachment?: string | number): Settings | undefined => {
    const n = Number(String(attachment ?? '').split('|')[0]);
    const own = Number.isInteger(n) && n > 0 ? n : undefined;
    const address = (url ?? '').trim();
    const found = own ?? (address ? ctx.attachmentId?.(address) : undefined);
    const src =
      /^(https?:)?\/\//.test(address) || address.startsWith('/')
        ? address
        : found
          ? ctx.attachmentUrl?.(found)
          : undefined;
    if (!src) return undefined;
    return { id: found ?? '', url: src };
  };

  const link = (url: string | undefined, target?: string): Settings | undefined => {
    const value = (url ?? '').trim();
    if (!value) return undefined;
    return { url: value, is_external: target === '_blank' ? 'on' : '' };
  };

  /** Hidden devices (`hide_on_mobile` lists where the element shows). */
  const visibility = (a: Record<string, string>): Settings => {
    const value = a.hide_on_mobile ?? '';
    if (!value.trim()) return {};
    const out: Settings = {};
    if (!value.includes('small-visibility')) out.hide_mobile = 'hidden-mobile';
    if (!value.includes('medium-visibility')) out.hide_tablet = 'hidden-tablet';
    if (!value.includes('large-visibility')) out.hide_desktop = 'hidden-desktop';
    return out;
  };

  /** Avada's entrance animations → Elementor's (the closest one). */
  const animation = (a: Record<string, string>, prefix = '_'): Settings => {
    const type = (a.animation_type ?? '').trim().toLowerCase();
    if (!type) return {};
    const direction = (a.animation_direction ?? '').trim().toLowerCase();
    const dir = { left: 'Left', right: 'Right', up: 'Up', down: 'Down' }[direction] ?? '';
    const names: Record<string, string> = {
      fade: `fadeIn${dir}`,
      slide: `slideIn${dir || 'Up'}`,
      bounce: `bounceIn${dir}`,
      zoom: 'zoomIn',
      flash: 'flash',
      shake: 'shake',
      rubberband: 'rubberBand',
      flipinx: 'flipInX',
      flipiny: 'flipInY',
      lightspeedin: 'lightSpeedIn',
    };
    const name = names[type];
    if (!name || !ANIMATIONS[name]) {
      note('some of Avada’s entrance animations have no counterpart and were left out');
      return {};
    }
    const delay = Number.parseFloat(a.animation_delay ?? '');
    return {
      [`${prefix}animation`]: name,
      ...(delay > 0 ? { [`${prefix}animation_delay`]: Math.round(delay * 1000) } : {}),
    };
  };

  /** An element's id, classes, margins, visibility and animation. */
  const common = (
    a: Record<string, string>,
    margins: (string | undefined)[] = [],
    names: (side: string) => string = (s) => `margin_${s}`,
  ): Settings => ({
    ...(a.id ? { _element_id: a.id } : {}),
    ...(a.class ? { _css_classes: a.class } : {}),
    ...sidesOf(a, names, '_margin', margins),
    ...visibility(a),
    ...animation(a),
  });

  /** Font settings of an element (`prefix_typography: custom`…). */
  const typography = (
    s: Settings,
    prefix: string,
    a: Record<string, string>,
    keys: { size?: string; line?: string; letter?: string; transform?: string; font?: string },
  ) => {
    const out: Settings = {};
    const size = length(a[keys.size ?? 'font_size']);
    if (size) out[`${prefix}_font_size`] = size;
    const lineRaw = a[keys.line ?? 'line_height'];
    const line = length(lineRaw, '');
    if (line) out[`${prefix}_line_height`] = line.unit ? line : { size: line.size, unit: 'em' };
    const letter = length(a[keys.letter ?? 'letter_spacing']);
    if (letter) out[`${prefix}_letter_spacing`] = letter;
    const transform = a[keys.transform ?? 'text_transform'];
    if (transform && ['uppercase', 'lowercase', 'capitalize', 'none'].includes(transform))
      out[`${prefix}_text_transform`] = transform;
    if (keys.font) {
      const family = (a[`fusion_font_family_${keys.font}`] ?? '')
        .trim()
        .replace(/^["']|["']$/g, '');
      if (family && !family.startsWith('var(')) out[`${prefix}_font_family`] = family;
      const variant = a[`fusion_font_variant_${keys.font}`] ?? '';
      const weight = /^(\d00)/.exec(variant)?.[1] ?? (variant === 'regular' ? '400' : undefined);
      if (weight) out[`${prefix}_font_weight`] = weight;
      if (/italic/.test(variant)) out[`${prefix}_font_style`] = 'italic';
    }
    if (Object.keys(out).length) Object.assign(s, { [`${prefix}_typography`]: 'custom' }, out);
  };

  const align = (s: Settings, key: string, a: Record<string, string>, from: string) => {
    for (const [suffix, to] of DEVICE_SUFFIX) {
      const value = a[`${from}${suffix}`];
      if (value && ['left', 'center', 'right', 'justify'].includes(value)) s[`${key}${to}`] = value;
    }
  };

  /** Avada's inline shortcodes inside a text → HTML (others keep their content and are reported). */
  const inline = (html: string): string =>
    html.replace(
      /\[(fusion_[a-z0-9_]+)((?:[^\]"']|"[^"]*"|'[^']*')*?)\/?\](?:((?:(?!\[\/?\1[\s\]])[\s\S])*?)\[\/\1\])?/gi,
      (_m, rawTag: string, rawAttrs: string, inner: string | undefined) => {
        const tag = rawTag.toLowerCase();
        const a = parseShortcodeAttrs(rawAttrs ?? '');
        const text = inline(inner ?? '');
        switch (tag) {
          case 'fusion_dropcap':
            return `<span style="float:left;font-size:3em;line-height:1;margin:0 0.1em 0 0">${text}</span>`;
          case 'fusion_highlight': {
            const color = COLOR.test((a.color ?? '').trim()) ? a.color!.trim() : '';
            return color
              ? `<mark style="background-color:${color}">${text}</mark>`
              : `<mark>${text}</mark>`;
          }
          case 'fusion_tooltip':
            return `<span title="${escapeAttr(a.title ?? '')}">${text}</span>`;
          case 'fusion_popover':
            return `<span title="${escapeAttr(plain(a.content ?? a.title ?? ''))}">${text}</span>`;
          case 'fusion_one_page_text_link':
            return a.link ? `<a href="${escapeAttr(a.link)}">${text}</a>` : text;
          case 'fusion_modal_text_link':
            note('links opening an Avada modal window became plain text');
            return text;
          case 'fusion_fontawesome': {
            const icon = faIcon(a.icon);
            return icon
              ? `<i class="${escapeAttr(String(icon.value))}" aria-hidden="true"></i>${text}`
              : text;
          }
          default:
            state.unknown.set(tag, (state.unknown.get(tag) ?? 0) + 1);
            return text;
        }
      },
    );

  /** A text element's HTML (autop, inline shortcodes). */
  const html = (text: string) => vcAutop(inline(text));

  // ---- Elements ----------------------------------------------------------------------

  /** A text, a heading of its own, or the elements written inside a container-like element. */
  const partsOf = (node: FusionNode): ElementorNode[] =>
    node.parts.flatMap((part) => {
      if (typeof part !== 'string') return element(part);
      const text = html(part);
      return text.replace(/<[^>]+>|&nbsp;|\s/g, '')
        ? [widget('text-editor', { editor: text })]
        : [];
    });

  /** A row of items side by side (`columns` per line), each in a column of its share. */
  const grid = (items: ElementorNode[], columns: number, a: Record<string, string>, gap = 30) => {
    const n = Math.max(1, Math.min(6, columns || items.length || 1));
    return box(
      {
        content_width: 'full',
        flex_direction: 'row',
        flex_wrap: 'wrap',
        flex_gap: { size: 0, column: '0', row: '0', unit: 'px' },
        padding: box0(),
        ...common(a, [], (s) => `margin_${s}`),
      },
      items.map((item) =>
        box(
          {
            content_width: 'full',
            width: { size: Math.round((100 / n) * 1000) / 1000, unit: '%' },
            padding: {
              unit: 'px',
              top: '0',
              right: String(gap / 2),
              bottom: String(gap),
              left: String(gap / 2),
              isLinked: false,
            },
            flex_gap: { size: 0, column: '0', row: '0', unit: 'px' },
          },
          [item],
        ),
      ),
    );
  };

  const element = (node: FusionNode): ElementorNode[] => {
    const a = node.attrs;
    const text = textOf(node);
    switch (node.tag) {
      case 'fusion_builder_container':
        return container(node);
      case 'fusion_builder_row':
      case 'fusion_builder_row_inner':
        return [row(childrenOf(node), opt('col_spacing') || '4%', a)];
      case 'fusion_builder_column':
      case 'fusion_builder_column_inner':
        return [row([node], opt('col_spacing') || '4%', {})];

      // ---- Text ------------------------------------------------------------------------
      case 'fusion_text': {
        const s: Settings = { editor: html(text) };
        align(s, 'align', a, 'content_alignment');
        setColor(s, 'text_color', a.text_color);
        typography(s, 'typography', a, { font: 'text_font' });
        const columns = Number(a.columns);
        if (columns > 1) s.text_columns = String(Math.min(10, columns));
        const gap = length(a.column_spacing);
        if (columns > 1 && gap) s.column_gap = gap;
        return [widget('text-editor', { ...s, ...common(a) })];
      }
      case 'fusion_title': {
        // The title's own HTML: a heading or paragraph written inside it, bold all through.
        let title = inline(text)
          .trim()
          .replace(/^<(h[1-6]|p|div)\b[^>]*>([\s\S]*)<\/\1>$/i, '$2')
          .trim();
        const bold = /^(\s*<(strong|b)>[\s\S]*?<\/\2>\s*)+$/i.test(title);
        if (bold) title = title.replace(/<\/?(strong|b)>/gi, '');
        if (
          a.title_type === 'highlight' ||
          a.title_type === 'rotating' ||
          a.title_type === 'marquee'
        ) {
          const rotating = (a.rotation_text ?? '').split('|')[0] ?? '';
          title =
            [
              a.before_text,
              a.title_type === 'highlight' ? a.highlight_text : rotating,
              a.after_text,
            ]
              .filter(Boolean)
              .join(' ') || title;
          note('animated Avada titles (highlighted, rotating, marquee) became plain headings');
        }
        if (a.style_type && !['default', 'none', ''].includes(a.style_type))
          note('the lines beside Avada titles were left out');
        const size = a.size ?? '1';
        const tag = /^[1-6]$/.test(size) ? `h${size}` : ['div', 'p'].includes(size) ? size : 'h1';
        const s: Settings = { header_size: tag };
        align(s, 'align', a, 'content_align');
        setColor(s, 'title_color', a.text_color);
        typography(s, 'typography', a, { font: 'title_font' });
        // Avada's line heights of headings, unless the title has its own.
        if (!s.typography_line_height) {
          const lines: Record<string, number> = {
            h1: 1.16,
            h2: 1.17,
            h3: 1.27,
            h4: 1.36,
            h5: 1.4,
            h6: 1.5,
          };
          const line = lines[tag] ?? 1.5;
          s.typography_typography = 'custom';
          s.typography_line_height = { size: line, unit: 'em' };
        }
        if (bold && !s.typography_font_weight) {
          s.typography_typography = 'custom';
          s.typography_font_weight = '700';
        }
        const own = common(a, [
          opt('title_margin_top') || '10px',
          undefined,
          opt('title_margin_bottom') || '15px',
        ]);
        // Old titles: margins for phones (`margin_top_mobile`).
        if (a.margin_top_mobile || a.margin_bottom_mobile) {
          const phone = boxOf([
            a.margin_top_mobile || a.margin_top,
            a.margin_right,
            a.margin_bottom_mobile || a.margin_bottom,
            a.margin_left,
          ]);
          if (phone) own._margin_mobile = phone;
        }
        const dynamic = base64Json(a.dynamic_params);
        const source = String((dynamic.element_content as Settings | undefined)?.data ?? '');
        if (source === 'post_title' || source === 'archive_title') {
          // A post title linked to its post: «Link» on, or the link address
          // taken from the post's permalink (Avada's post cards).
          const linkSource = String((dynamic.link_url as Settings | undefined)?.data ?? '');
          const linked =
            source === 'post_title' && (a.title_link === 'on' || linkSource === 'post_permalink');
          return [
            widget(source === 'post_title' ? 'theme-post-title' : 'theme-archive-title', {
              ...s,
              ...(linked ? { link_to: 'post' } : {}),
              ...own,
            }),
          ];
        }
        if (source) note('dynamic content of Avada titles kept their text');
        return [
          widget('heading', {
            title,
            ...s,
            ...(a.title_link === 'on' && link(a.link_url, a.link_target)
              ? { link: link(a.link_url, a.link_target) }
              : {}),
            ...own,
          }),
        ];
      }
      case 'fusion_table':
        return [widget('text-editor', { editor: inline(text), ...common(a) })];

      // ---- Media -----------------------------------------------------------------------
      case 'fusion_imageframe': {
        // The post's featured image (a Theme Builder layout's dynamic image).
        const source = String(
          (base64Json(a.dynamic_params).element_content as Settings | undefined)?.data ?? '',
        );
        if (source === 'post_featured_image')
          return [widget('theme-post-featured-image', { image_size: 'full', ...common(a) })];
        const url = /src=["']([^"']+)["']/.exec(text)?.[1] ?? plain(text);
        const picture = image(url, a.image_id);
        if (!picture) {
          note('Avada images without a picture in the export were left out');
          return [];
        }
        if (a.alt) picture.alt = a.alt;
        const sizeName = (a.image_id ?? '').split('|')[1] ?? 'full';
        const s: Settings = {
          image: picture,
          image_size: ['thumbnail', 'medium', 'large', 'full'].includes(sizeName)
            ? sizeName
            : 'full',
          align: ['left', 'center', 'right'].includes(a.align ?? '') ? a.align : 'left',
        };
        for (const [suffix, to] of DEVICE_SUFFIX.slice(1)) {
          const value = a[`align${suffix}`];
          if (value && ['left', 'center', 'right'].includes(value)) s[`align${to}`] = value;
        }
        const max = length(a.max_width);
        if (max) s.space = max;
        if (a.lightbox === 'yes') {
          s.link_to = 'file';
          s.open_lightbox = 'yes';
        } else if (link(a.link, a.linktarget)) {
          s.link_to = 'custom';
          s.link = link(a.link, a.linktarget);
        }
        const border = length(a.bordersize);
        if (border && border.size > 0) {
          s.image_border_border = 'solid';
          s.image_border_width = {
            unit: 'px',
            top: String(border.size),
            right: String(border.size),
            bottom: String(border.size),
            left: String(border.size),
            isLinked: true,
          };
          setColor(s, 'image_border_color', a.bordercolor);
        }
        const radius =
          a.borderradius === 'round' ? { size: 50, unit: '%' } : length(a.borderradius);
        if (radius && radius.size > 0) {
          s.image_border_radius = {
            unit: radius.unit,
            top: String(radius.size),
            right: String(radius.size),
            bottom: String(radius.size),
            left: String(radius.size),
            isLinked: true,
          };
        }
        const hover = { zoomin: 'grow', zoomout: 'shrink', liftup: 'float' }[a.hover_type ?? ''];
        if (hover) s.hover_animation = hover;
        if (a.caption_style && a.caption_style !== 'off' && (a.caption_title || a.caption_text)) {
          s.caption_source = 'custom';
          s.caption = [a.caption_title, a.caption_text].filter(Boolean).join(' – ');
        }
        return [widget('image', { ...s, ...common(a) })];
      }
      case 'fusion_gallery': {
        const pictures = [
          ...childrenOf(node, 'fusion_gallery_image').map((child) =>
            image(child.attrs.image, child.attrs.image_id),
          ),
          ...(a.image_ids ?? '')
            .split(',')
            .filter((v) => v.trim())
            .map((v) => image(undefined, v.trim())),
        ].filter((p): p is Settings => Boolean(p));
        if (!pictures.length) return [];
        if (a.layout === 'masonry') note('Avada masonry galleries became grids');
        const gap = length(a.column_spacing);
        return [
          widget('image-gallery', {
            wp_gallery: pictures,
            gallery_columns: String(Math.min(10, Number(a.columns) || 3)),
            gallery_link: a.lightbox === 'no' ? 'none' : 'file',
            ...(gap ? { image_spacing: 'custom', image_spacing_custom: gap } : {}),
            gallery_display_caption: 'none',
            ...common(a),
          }),
        ];
      }
      case 'fusion_images':
      case 'fusion_slider': {
        const slides = childrenOf(
          node,
          node.tag === 'fusion_images' ? 'fusion_image' : 'fusion_slide',
        );
        const pictures = slides
          .filter((slide) => slide.attrs.type !== 'video')
          .map((slide) => {
            const picture = image(slide.attrs.image ?? plain(textOf(slide)), slide.attrs.image_id);
            const own = link(slide.attrs.link, slide.attrs.linktarget);
            return picture && own ? { ...picture, link: own } : picture;
          })
          .filter((p): p is Settings => Boolean(p));
        if (slides.some((slide) => slide.attrs.type === 'video'))
          note('videos of Avada sliders were left out');
        if (!pictures.length) return [];
        const slider = node.tag === 'fusion_slider';
        const autoplay = slider ? a.slideshow_autoplay !== 'no' : a.autoplay === 'yes';
        return [
          widget('image-carousel', {
            carousel: pictures,
            slides_to_show: String(slider ? 1 : Number(a.columns) || 5),
            ...(autoplay ? {} : { autoplay: 'no' }),
            ...(slider && Number(a.slideshow_speed) > 0
              ? { autoplay_speed: Number(a.slideshow_speed) }
              : {}),
            ...(slider && (a.animation ?? 'fade') === 'fade' ? { effect: 'fade' } : {}),
            ...(a.show_nav === 'no' ? { navigation: 'none' } : {}),
            ...(a.lightbox === 'yes' ? { link_to: 'file' } : {}),
            ...common(a),
          }),
        ];
      }
      case 'fusion_youtube':
      case 'fusion_vimeo': {
        const value = (a.id ?? '').trim();
        if (!value) return [];
        const youtube = node.tag === 'fusion_youtube';
        const url = /^https?:/.test(value)
          ? value
          : youtube
            ? `https://www.youtube.com/watch?v=${value}`
            : `https://vimeo.com/${value}`;
        return [
          widget('video', {
            video_type: youtube ? 'youtube' : 'vimeo',
            [youtube ? 'youtube_url' : 'vimeo_url']: url,
            ...(a.autoplay === 'yes' || a.autoplay === 'true'
              ? { autoplay: 'yes', mute: 'yes' }
              : {}),
            ...common(a),
          }),
        ];
      }
      case 'fusion_video': {
        const url = (a.video ?? a.video_webm ?? a.mp4 ?? '').trim();
        if (!url) return [];
        const poster = image(a.preview_image);
        return [
          widget('video', {
            video_type: 'hosted',
            insert_url: 'yes',
            external_url: { url },
            ...(a.autoplay === 'yes' ? { autoplay: 'yes' } : {}),
            ...(a.loop === 'yes' ? { loop: 'yes' } : {}),
            ...(a.mute === 'yes' ? { mute: 'yes' } : {}),
            ...(a.controls === 'no' ? { controls: '' } : {}),
            ...(poster ? { show_image_overlay: 'yes', image_overlay: poster } : {}),
            ...common(a),
          }),
        ];
      }

      // ---- Actions and boxes -------------------------------------------------------------
      case 'fusion_button':
        return [button(a, plain(inline(text)) || a.button_text || 'Button')];
      case 'fusion_separator': {
        const own = a.style_type && a.style_type !== 'default' ? a.style_type : '';
        const style = (own || opt('separator_style_type') || 'double solid').replace(/\|/g, ' ');
        if (style === 'none') {
          const space = (length(a.top_margin)?.size ?? 0) + (length(a.bottom_margin)?.size ?? 0);
          return [widget('spacer', { space: { size: space, unit: 'px' }, ...visibility(a) })];
        }
        if (style.includes('shadow')) note('shadowed Avada separators became lines');
        const s: Settings = {
          style: /double/.test(style)
            ? 'double'
            : /dashed/.test(style)
              ? 'dashed'
              : /dotted/.test(style)
                ? 'dotted'
                : 'solid',
          weight: {
            size:
              Number.parseFloat(a.border_size ?? '') ||
              Number.parseFloat(opt('separator_border_size')) ||
              1,
            unit: 'px',
          },
          gap: { size: 0, unit: 'px' },
          align: a.alignment === 'left' || a.alignment === 'right' ? a.alignment : 'center',
        };
        setColor(s, 'color', a.sep_color || opt('sep_color') || 'var(--awb-color3)');
        const width = length(a.width);
        if (width) s.width = width;
        const icon = faIcon(a.icon);
        if (icon) {
          s.look = 'line_icon';
          s.icon = icon;
          setColor(s, 'primary_color', a.icon_color);
        }
        return [
          widget('divider', {
            ...s,
            ...common(a, [], (side) =>
              side === 'top'
                ? 'top_margin'
                : side === 'bottom'
                  ? 'bottom_margin'
                  : `margin_${side}`,
            ),
          }),
        ];
      }
      case 'fusion_section_separator': {
        const shapes: Record<string, string> = {
          triangle: 'arrow',
          bigtriangle: 'triangle',
          slant: 'tilt',
          curved: 'curve',
          'big-half-circle': 'curve',
          clouds: 'clouds',
          waves: 'waves',
          waves_opacity: 'waves',
          hills: 'mountains',
          hills_opacity: 'mountains',
          horizon: 'opacity-tilt',
          paper: 'zigzag',
          pyramid: 'pyramids',
        };
        const shape = shapes[a.divider_type ?? 'triangle'];
        if (!shape) {
          note('some Avada section separators have no counterpart and were left out');
          return [];
        }
        note('Avada section separators became shape dividers: check their position');
        const edge = /top/.test(a.divider_candy ?? '') ? 'top' : 'bottom';
        const height = length(a.divider_height) ?? { size: 80, unit: 'px' };
        const s: Settings = {
          content_width: 'full',
          min_height: height,
          padding: box0(),
          [`shape_divider_${edge}`]: shape,
          [`shape_divider_${edge}_height`]: height,
          ...(a.divider_flip === 'yes' || a.divider_position === 'right'
            ? { [`shape_divider_${edge}_flip`]: 'yes' }
            : {}),
          ...visibility(a),
        };
        setColor(s, `shape_divider_${edge}_color`, a.backgroundcolor || 'var(--awb-color1)');
        return [box(s, [])];
      }
      case 'fusion_content_boxes': {
        const items = childrenOf(node, 'fusion_content_box').map((child) => contentBox(child, a));
        return items.length ? [grid(items, Number(a.columns) || items.length, a)] : [];
      }
      case 'fusion_tagline_box': {
        const inner: ElementorNode[] = [];
        if (a.title)
          inner.push(widget('heading', { title: a.title, header_size: 'h2', _margin: margin0() }));
        const body = [a.description ? `<p>${a.description}</p>` : '', html(text)]
          .filter(Boolean)
          .join('\n');
        if (body) inner.push(widget('text-editor', { editor: body }));
        if (a.button && a.link)
          inner.push(
            button(
              { ...a, color: a.buttoncolor || 'default', link: a.link, target: a.linktarget ?? '' },
              a.button,
            ),
          );
        const s: Settings = {
          content_width: 'full',
          flex_gap: { size: 15, column: '15', row: '15', unit: 'px' },
          padding: { unit: 'px', top: '30', right: '30', bottom: '30', left: '30', isLinked: true },
          background_background: 'classic',
          ...common(a),
        };
        setColor(s, 'background_color', a.backgroundcolor || 'var(--awb-color2)');
        const border = length(a.border);
        if (border && border.size > 0) {
          s.border_border = 'solid';
          s.border_width = {
            unit: 'px',
            top: String(border.size),
            right: String(border.size),
            bottom: String(border.size),
            left: String(border.size),
            isLinked: true,
          };
          setColor(s, 'border_color', a.bordercolor);
        }
        if (a.content_alignment && ['left', 'center', 'right'].includes(a.content_alignment))
          s.text_align = a.content_alignment;
        return [box(s, inner)];
      }
      case 'fusion_alert': {
        const kinds: Record<string, string> = {
          general: 'info',
          error: 'danger',
          success: 'success',
          notice: 'warning',
        };
        const s: Settings = {
          alert_type: kinds[a.type ?? 'general'] ?? 'info',
          alert_title: '',
          alert_description: plain(inline(text)),
          show_dismiss: a.dismissable === 'no' ? 'hide' : 'show',
        };
        if (a.type === 'custom') {
          setColor(s, 'background', a.background_color);
          setColor(s, 'border_color', a.border_color || a.accent_color);
          setColor(s, 'description_color', a.accent_color);
        }
        return [widget('alert', { ...s, ...common(a) })];
      }

      // ---- Lists and icons ---------------------------------------------------------------
      case 'fusion_checklist': {
        const items = childrenOf(node, 'fusion_li_item').map((item, i) => ({
          _id: `li${i}`,
          text: inline(textOf(item))
            .trim()
            .replace(/^<p>([\s\S]*)<\/p>$/i, '$1')
            .trim(),
          selected_icon: faIcon(item.attrs.icon || a.icon) ?? {
            value: 'fas fa-check',
            library: 'fa-solid',
          },
        }));
        const s: Settings = { icon_list: items };
        setColor(s, 'icon_color', a.iconcolor);
        setColor(s, 'text_color', a.textcolor);
        const size = length(a.size);
        if (size) {
          s.icon_size = size;
          s.icon_typography_typography = 'custom';
          s.icon_typography_font_size = size;
        }
        if (a.divider === 'yes') {
          s.divider = 'yes';
          setColor(s, 'divider_color', a.divider_color);
        }
        const spacing = length(a.item_padding_top);
        if (spacing) s.space_between = spacing;
        return [widget('icon-list', { ...s, ...common(a) })];
      }
      case 'fusion_fontawesome': {
        const icon = faIcon(a.icon);
        if (!icon) return [];
        const circle = a.circle === 'yes';
        const s: Settings = {
          selected_icon: icon,
          align: ['left', 'center', 'right'].includes(a.alignment ?? '') ? a.alignment : 'left',
          ...(length(a.size) ? { size: length(a.size) } : {}),
          ...(circle ? { view: 'stacked', shape: 'circle' } : {}),
          ...(link(a.link, a.linktarget) ? { link: link(a.link, a.linktarget) } : {}),
        };
        if (circle) {
          setColor(s, 'primary_color', a.circlecolor);
          setColor(s, 'secondary_color', a.iconcolor);
        } else setColor(s, 'primary_color', a.iconcolor);
        return [widget('icon', { ...s, ...common(a) })];
      }

      // ---- Interactive ---------------------------------------------------------------------
      case 'fusion_tabs': {
        const tabs = childrenOf(node, 'fusion_tab');
        return [
          {
            id: id(),
            elType: 'widget',
            widgetType: 'nested-tabs',
            settings: {
              tabs: tabs.map((tab, i) => ({
                _id: `t${i}`,
                tab_title: tab.attrs.title ?? `${i + 1}`,
              })),
              ...(a.layout === 'vertical' ? { tabs_direction: 'inline-start' } : {}),
              ...common(a),
            },
            elements: tabs.map((tab) => box({ content_width: 'full' }, partsOf(tab))),
          },
        ];
      }
      case 'fusion_accordion': {
        const toggles = childrenOf(node, 'fusion_toggle');
        const first = toggles.findIndex((t) => t.attrs.open === 'yes');
        if (first > 0) note('Avada accordions open on an item other than the first start closed');
        return [
          {
            id: id(),
            elType: 'widget',
            widgetType: 'nested-accordion',
            settings: {
              items: toggles.map((t, i) => ({
                _id: `a${i}`,
                item_title: t.attrs.title ?? `${i + 1}`,
              })),
              default_state: first === 0 ? 'expanded' : 'all_collapsed',
              max_items_expended:
                (a.type || opt('accordion_type')) === 'toggles' ? 'multiple' : 'one',
              ...common(a),
            },
            elements: toggles.map((t) => box({ content_width: 'full' }, partsOf(t))),
          },
        ];
      }
      case 'fusion_counters_box': {
        const items = childrenOf(node, 'fusion_counter_box').map((child) => {
          const c = child.attrs;
          const value = Number.parseFloat(c.value ?? '') || 0;
          const unit = c.unit ?? '';
          const s: Settings = {
            starting_number: c.direction === 'down' ? value : 0,
            ending_number: c.direction === 'down' ? 0 : value,
            ...(unit && c.unit_pos === 'prefix' ? { prefix: unit } : unit ? { suffix: unit } : {}),
            title: plain(inline(textOf(child))),
            thousand_separator: c.delimiter ? 'yes' : '',
            ...(c.delimiter && /^[. _',]$/.test(c.delimiter)
              ? { thousand_separator_char: c.delimiter }
              : {}),
          };
          setColor(s, 'number_color', a.color);
          setColor(s, 'title_color', a.body_color);
          const size = length(a.title_size);
          if (size) {
            s.typography_number_typography = 'custom';
            s.typography_number_font_size = size;
          }
          return widget('counter', s);
        });
        return items.length ? [grid(items, Number(a.columns) || items.length, a)] : [];
      }
      case 'fusion_counters_circle': {
        note('Avada circle counters became number counters');
        const items = childrenOf(node, 'fusion_counter_circle').map((child) => {
          const s: Settings = {
            starting_number: 0,
            ending_number: Number.parseFloat(child.attrs.value ?? '') || 0,
            suffix: '%',
            title: plain(inline(textOf(child))),
          };
          setColor(s, 'number_color', child.attrs.filledcolor);
          return widget('counter', s);
        });
        return items.length ? [grid(items, items.length, a)] : [];
      }
      case 'fusion_progress': {
        const s: Settings = {
          title: plain(inline(text)),
          percent: { size: Number.parseFloat(a.percentage ?? '') || 0, unit: '%' },
          ...(a.show_percentage === 'no' ? { display_percentage: 'hide' } : {}),
        };
        setColor(s, 'bar_color', a.filledcolor);
        setColor(s, 'bar_bg_color', a.unfilledcolor);
        const height = length(a.height);
        if (height) s.bar_height = height;
        return [widget('progress', { ...s, ...common(a) })];
      }

      // ---- People and quotes ---------------------------------------------------------------
      case 'fusion_person': {
        const inner: ElementorNode[] = [];
        const picture = image(a.picture, a.picture_id);
        if (picture)
          inner.push(
            widget('image', {
              image: picture,
              image_size: 'full',
              align:
                a.content_alignment === 'right' || a.content_alignment === 'left'
                  ? a.content_alignment
                  : 'center',
              ...(link(a.pic_link, a.linktarget)
                ? { link_to: 'custom', link: link(a.pic_link, a.linktarget) }
                : {}),
            }),
          );
        if (a.name)
          inner.push(widget('heading', { title: a.name, header_size: 'h4', _margin: margin0() }));
        if (a.title) inner.push(widget('text-editor', { editor: `<p>${a.title}</p>` }));
        if (text.trim()) inner.push(widget('text-editor', { editor: html(text) }));
        const social = socialList(a);
        if (social.length) inner.push(widget('social-icons', { social_icon_list: social }));
        return [
          box(
            {
              content_width: 'full',
              padding: box0(),
              ...(a.content_alignment && ['left', 'center', 'right'].includes(a.content_alignment)
                ? { text_align: a.content_alignment }
                : {}),
              ...common(a),
            },
            inner,
          ),
        ];
      }
      case 'fusion_testimonials': {
        const items = childrenOf(node, 'fusion_testimonial');
        if (items.length > 1) note('Avada testimonial sliders became a list of testimonials');
        return items.map((item) => {
          const t = item.attrs;
          const picture = t.avatar === 'image' || t.image ? image(t.image, t.image_id) : undefined;
          const s: Settings = {
            testimonial_content: plain(inline(textOf(item))),
            testimonial_name: t.name ?? '',
            testimonial_job: t.company ?? '',
            ...(picture ? { testimonial_image: picture } : {}),
            ...(link(t.link, t.target) ? { link: link(t.link, t.target) } : {}),
          };
          setColor(s, 'content_content_color', a.textcolor);
          return widget('testimonial', { ...s, ...common(a) });
        });
      }

      // ---- Other -----------------------------------------------------------------------------
      case 'fusion_map': {
        const address = (a.embed_address || a.address || '')
          .split('|')[0]!
          .replace(/^latlng=/, '')
          .trim();
        if (!address) return [];
        return [
          widget('google_maps', {
            address,
            zoom: { size: Number(a.zoom) || 14, unit: 'px' },
            height: length(a.height) ?? { size: 300, unit: 'px' },
            ...common(a),
          }),
        ];
      }
      case 'fusion_code': {
        const code = base64Text(text) ?? text;
        return code.trim() ? [widget('html', { html: code.trim(), ...common(a) })] : [];
      }
      case 'fusion_blog':
      case 'fusion_recent_posts': {
        if (a.cat_slug || a.cat_id)
          note(
            'the categories chosen by Avada’s blog elements were left out: choose them in Fresco',
          );
        const per = Number(a.number_posts) || (node.tag === 'fusion_blog' ? 6 : 6);
        const layout = a.layout ?? '';
        const columns =
          Number(a.blog_grid_columns || a.columns) ||
          (/grid|masonry/.test(layout) || node.tag === 'fusion_recent_posts' ? 3 : 1);
        return [
          widget('posts', {
            _skin: 'classic',
            classic_columns: String(columns),
            classic_posts_per_page: per,
            posts_post_type: 'post',
            classic_thumbnail: a.thumbnail === 'no' ? 'none' : 'top',
            classic_show_excerpt: a.excerpt === 'no' || a.excerpt === 'hide' ? '' : 'yes',
            ...(Number(a.excerpt_length)
              ? { classic_excerpt_length: Number(a.excerpt_length) }
              : {}),
            ...(Number(a.offset) ? { posts_offset: Number(a.offset) } : {}),
            ...(a.order ? { posts_order: a.order.toLowerCase() } : {}),
            ...(a.scrolling === 'pagination'
              ? { pagination_type: 'numbers' }
              : a.scrolling === 'load_more_button' || a.scrolling === 'infinite'
                ? { pagination_type: 'load_more_on_click' }
                : {}),
            ...common(a),
          }),
        ];
      }
      case 'fusion_post_cards': {
        const carousel = a.layout === 'carousel' || a.layout === 'slider';
        if (a.source && a.source !== 'posts')
          note('Avada post cards of terms show the latest entries');
        if (a.terms || a.include_term_category)
          note('the categories chosen by Avada’s post cards were left out: choose them in Fresco');
        const gap = length(a.column_spacing);
        const rowGap = length(a.row_spacing);
        return [
          widget(carousel ? 'loop-carousel' : 'loop-grid', {
            template_id: a.post_card ?? '',
            posts_per_page: Number(a.number_posts) || 6,
            post_query_post_type: a.post_type || 'post',
            ...(carousel
              ? { slides_to_show: String(Number(a.columns) || 3) }
              : { columns: String(Number(a.columns) || 3) }),
            ...(gap ? { column_gap: gap } : {}),
            ...(rowGap ? { row_gap: rowGap } : {}),
            ...(Number(a.offset) ? { post_query_offset: Number(a.offset) } : {}),
            ...(a.orderby ? { post_query_orderby: a.orderby } : {}),
            ...(a.order ? { post_query_order: a.order } : {}),
            ...(a.scrolling === 'pagination'
              ? { pagination_type: 'numbers' }
              : a.scrolling === 'load_more_button' || a.scrolling === 'infinite'
                ? { pagination_type: 'load_more_on_click' }
                : {}),
            ...common(a),
          }),
        ];
      }
      case 'fusion_social_links':
        return [socialIcons(a)];
      case 'fusion_sharing': {
        const networks = (a.social_share_links || 'facebook,twitter,linkedin,whatsapp,email')
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean);
        const out: ElementorNode[] = [];
        if (a.tagline) out.push(widget('heading', { title: a.tagline, header_size: 'h4' }));
        out.push(
          widget('share-buttons', {
            share_buttons: networks.map((n, i) => ({
              _id: `s${i}`,
              button: n === 'mail' ? 'email' : n,
            })),
            view: 'icon',
            ...common(a),
          }),
        );
        return out;
      }
      case 'fusion_modal': {
        note(
          'Avada modal windows were kept hidden in their page: show their content with a Fresco Pro popup',
        );
        return [
          box(
            {
              content_width: 'full',
              css_classes: 'fusion-modal',
              ...(a.name && /^[A-Za-z][\w-]*$/.test(a.name) ? { _element_id: a.name } : {}),
              hide_desktop: 'hidden-desktop',
              hide_tablet: 'hidden-tablet',
              hide_mobile: 'hidden-mobile',
            },
            [
              ...(a.title ? [widget('heading', { title: a.title, header_size: 'h3' })] : []),
              ...partsOf(node),
            ],
          ),
        ];
      }
      case 'fusion_widget_area':
        note('Avada widget areas were left out (their widgets are not in the export)');
        return [];
      case 'fusion_menu':
        return [
          widget('nav-menu', {
            menu: a.menu ?? '',
            layout: a.direction === 'column' ? 'vertical' : 'horizontal',
            ...(['left', 'center', 'right'].includes(a.main_justify_content ?? '')
              ? { align_items: a.main_justify_content }
              : a.main_justify_content === 'space-between'
                ? { align_items: 'justify' }
                : {}),
            dropdown: a.breakpoint === 'never' ? 'none' : 'tablet',
            ...colors({
              color_menu_item: a.color,
              color_menu_item_active: a.active_color,
              color_menu_item_hover: a.active_color,
            }),
            pointer: 'none',
            ...common(a),
          }),
        ];
      case 'fusion_form':
        return form(a);
      case 'fusion_global': {
        const content = Number(a.id) ? ctx.library?.(Number(a.id)) : undefined;
        if (!content || state.depth > 3) {
          note('Avada global elements not in the export were left out');
          return [];
        }
        return convertFusion(parseFusion(content), ctx, { ...state, depth: state.depth + 1 });
      }
      case 'fusion_builder_next_page':
      case 'fusion_builder_blank_page':
        return [];

      // ---- Theme Builder ---------------------------------------------------------------------
      case 'fusion_tb_content': {
        if (a.excerpt === 'yes') {
          const s: Settings = {};
          setColor(s, 'text_color', a.text_color);
          return [widget('theme-post-excerpt', { ...s, ...common(a) })];
        }
        return [widget('theme-post-content', common(a))];
      }
      case 'fusion_post_card_image':
      case 'fusion_tb_featured_slider':
        return [
          widget('theme-post-featured-image', {
            image_size: 'full',
            ...(a.image_link === 'yes' ? { link_to: 'post' } : {}),
            ...common(a),
          }),
        ];
      case 'fusion_tb_meta': {
        const meta = (a.meta ?? 'author,published_date,categories').split(',');
        return [
          widget('post-info', {
            icon_list: [
              ...(meta.includes('published_date') || meta.includes('modified_date')
                ? [{ type: 'date' }]
                : []),
              ...(meta.includes('author') ? [{ type: 'author' }] : []),
              ...(meta.includes('categories') || meta.includes('tags') ? [{ type: 'terms' }] : []),
            ],
            ...common(a),
          }),
        ];
      }
      case 'fusion_tb_pagination':
        return [widget('post-navigation', common(a))];
      case 'fusion_tb_author':
        return [widget('author-box', common(a))];
      case 'fusion_tb_archives':
      case 'fusion_tb_post_card_archives':
        return [widget('archive-posts', common(a))];
      case 'fusion_breadcrumbs':
        return [widget('breadcrumbs', common(a))];
      case 'fusion_search':
        return [widget('search-form', { placeholder: a.placeholder ?? '', ...common(a) })];
      case 'fusion_logo': {
        const picture = image(a.default ?? a.logo);
        return [
          widget('theme-site-logo', { ...(picture ? { image: picture } : {}), ...common(a) }),
        ];
      }
      default: {
        // Elements without a counterpart: their text stays, and they are reported.
        state.unknown.set(node.tag, (state.unknown.get(node.tag) ?? 0) + 1);
        return partsOf(node);
      }
    }
  };

  const colors = (values: Record<string, string | undefined>): Settings => {
    const s: Settings = {};
    for (const [key, value] of Object.entries(values)) setColor(s, key, value);
    return s;
  };

  /** A button (also a tagline box's). */
  const button = (a: Record<string, string>, label: string): ElementorNode => {
    const s: Settings = { text: label };
    const own = link(a.link, a.target);
    if (own) s.link = own;
    if (a.stretch === 'yes') s.align = 'justify';
    else align(s, 'align', a, 'alignment');
    const size = a.size || opt('button_size') || 'large';
    s.size = { small: 'sm', medium: 'md', large: 'lg', xlarge: 'xl' }[size] ?? 'md';
    const pad =
      boxOf([a.padding_top, a.padding_right, a.padding_bottom, a.padding_left]) ??
      (
        { small: [9, 20], medium: [11, 23], large: [13, 29], xlarge: [17, 40] } as Record<
          string,
          number[]
        >
      )[size]?.map(String);
    s.text_padding = Array.isArray(pad)
      ? { unit: 'px', top: pad[0], right: pad[1], bottom: pad[0], left: pad[1], isLinked: false }
      : pad;
    const custom = a.color === 'custom';
    const named = NAMED[a.color ?? ''];
    // Colors: the button's own, else Avada's options for buttons, else Avada's defaults.
    const pick = (key: string, option: string, fallback: string) =>
      (custom ? a[key] : '') || opt(option) || fallback;
    setColor(
      s,
      'background_color',
      named ?? pick('button_gradient_top_color', 'button_gradient_top_color', 'var(--awb-color5)'),
    );
    const bottom = custom ? a.button_gradient_bottom_color : '';
    if (bottom && bottom !== a.button_gradient_top_color) {
      s.background_background = 'gradient';
      setColor(s, 'background_color_b', bottom);
    }
    setColor(
      s,
      'button_background_hover_color',
      named ??
        pick(
          'button_gradient_top_color_hover',
          'button_gradient_top_color_hover',
          'var(--awb-color4)',
        ),
    );
    setColor(
      s,
      'button_text_color',
      named ? '#ffffff' : pick('accent_color', 'button_accent_color', 'var(--awb-color1)'),
    );
    setColor(
      s,
      'hover_color',
      named
        ? '#ffffff'
        : pick('accent_hover_color', 'button_accent_hover_color', 'var(--awb-color1)'),
    );
    const widths =
      boxOf([a.border_top, a.border_right, a.border_bottom, a.border_left]) ??
      boxOf(Array(4).fill(a.border_width || opt('button_border_width') || undefined));
    if (
      widths &&
      [widths.top, widths.right, widths.bottom, widths.left].some((v) => Number(v) > 0)
    ) {
      s.border_border = 'solid';
      s.border_width = widths;
      setColor(s, 'border_color', pick('border_color', 'button_border_color', 'var(--awb-color1)'));
      setColor(
        s,
        'button_hover_border_color',
        pick('border_hover_color', 'button_border_hover_color', 'var(--awb-color1)'),
      );
    }
    const radius =
      boxOf([
        a.border_radius_top_left,
        a.border_radius_top_right,
        a.border_radius_bottom_right,
        a.border_radius_bottom_left,
      ]) ?? boxOf(Array(4).fill(a.border_radius || opt('button_border_radius') || undefined));
    if (radius) s.border_radius = radius;
    typography(s, 'typography', a, { font: 'button_font' });
    const icon = faIcon(a.icon);
    if (icon) {
      s.selected_icon = icon;
      s.icon_align = a.icon_position === 'right' ? 'right' : 'left';
      s.icon_indent = { size: 8, unit: 'px' };
    }
    if (a.modal) note('buttons opening an Avada modal window link nowhere');
    return widget('button', { ...s, ...common(a) });
  };

  /** A content box: an icon or image box. */
  const contentBox = (node: FusionNode, parent: Record<string, string>): ElementorNode => {
    const a = node.attrs;
    const layout = parent.layout ?? 'icon-with-title';
    const side = /icon-on-side|clean-horizontal|timeline-horizontal|icon-with-title/.test(layout);
    const picture = image(a.image, a.image_id);
    const s: Settings = {
      title_text: a.title ?? '',
      description_text: plain(inline(textOf(node))),
      position: side ? 'left' : 'top',
      text_align: side ? 'left' : 'center',
      title_size: 'h2',
    };
    const own = link(a.link, a.link_target || parent.link_target);
    if (own) s.link = own;
    setColor(s, 'title_color', parent.title_color);
    setColor(s, 'description_color', parent.body_color);
    const titleSize = length(parent.title_size);
    if (titleSize) {
      s.title_typography_typography = 'custom';
      s.title_typography_font_size = titleSize;
    }
    if (picture) return widget('image-box', { ...s, image: picture });
    const icon = faIcon(a.icon || parent.icon);
    if (icon) s.selected_icon = icon;
    else s.selected_icon = { value: '', library: '' };
    const circle = (a.icon_circle || parent.icon_circle) !== 'no' && Boolean(icon);
    if (circle) {
      s.view = 'stacked';
      s.shape = 'circle';
      setColor(s, 'primary_color', a.circlecolor || parent.circlecolor || 'var(--awb-color5)');
      setColor(s, 'secondary_color', a.iconcolor || parent.iconcolor || 'var(--awb-color1)');
    } else setColor(s, 'primary_color', a.iconcolor || parent.iconcolor);
    const iconSize = length(a.icon_size || parent.icon_size);
    if (iconSize) s.icon_size = iconSize;
    return widget('icon-box', s);
  };

  const NETWORKS: Record<string, string> = {
    facebook: 'fab fa-facebook-f',
    twitter: 'fab fa-x-twitter',
    instagram: 'fab fa-instagram',
    linkedin: 'fab fa-linkedin-in',
    youtube: 'fab fa-youtube',
    pinterest: 'fab fa-pinterest-p',
    tiktok: 'fab fa-tiktok',
    whatsapp: 'fab fa-whatsapp',
    telegram: 'fab fa-telegram',
    vimeo: 'fab fa-vimeo-v',
    flickr: 'fab fa-flickr',
    tumblr: 'fab fa-tumblr',
    reddit: 'fab fa-reddit-alien',
    spotify: 'fab fa-spotify',
    twitch: 'fab fa-twitch',
    discord: 'fab fa-discord',
    github: 'fab fa-github',
    dribbble: 'fab fa-dribbble',
    behance: 'fab fa-behance',
    soundcloud: 'fab fa-soundcloud',
    skype: 'fab fa-skype',
    xing: 'fab fa-xing',
    vk: 'fab fa-vk',
    yelp: 'fab fa-yelp',
    mastodon: 'fab fa-mastodon',
    threads: 'fab fa-threads',
    bluesky: 'fab fa-bluesky',
    rss: 'fas fa-rss',
    email: 'fas fa-envelope',
    mail: 'fas fa-envelope',
    phone: 'fas fa-phone',
  };

  /** The networks of a social element (`facebook="https://…"`), in Avada's order. */
  const socialList = (a: Record<string, string>): Settings[] =>
    Object.entries(a)
      .filter(([key, value]) => NETWORKS[key] && value.trim() && value.trim() !== 'no')
      .map(([key, value], i) => {
        const url =
          key === 'email' || key === 'mail'
            ? value.startsWith('mailto:')
              ? value
              : `mailto:${value.trim()}`
            : key === 'phone' && !value.startsWith('tel:')
              ? `tel:${value.trim()}`
              : value.trim();
        const icon = NETWORKS[key]!;
        return {
          _id: `n${i}`,
          social_icon: { value: icon, library: icon.startsWith('fab') ? 'fa-brands' : 'fa-solid' },
          link: { url, is_external: a.linktarget === '_self' ? '' : 'on' },
        };
      });

  const socialIcons = (a: Record<string, string>): ElementorNode => {
    const list = socialList(a);
    const s: Settings = { social_icon_list: list };
    const boxed = (a.icons_boxed || opt('social_links_boxed')) === 'yes';
    const first = (value?: string) => (value ?? '').split('|')[0]?.trim();
    if (a.color_type !== 'brand') {
      s.icon_color = 'custom';
      if (boxed) setColor(s, 'icon_primary_color', first(a.box_colors) || 'var(--awb-color2)');
      else s.icon_primary_color = 'rgba(0,0,0,0)';
      setColor(s, 'icon_secondary_color', first(a.icon_colors) || 'var(--awb-color6)');
      setColor(s, 'hover_primary_color', boxed ? first(a.box_colors_hover) : undefined);
      setColor(s, 'hover_secondary_color', first(a.icon_colors_hover));
    }
    const radius = length(a.icons_boxed_radius);
    s.shape =
      !boxed || !radius
        ? 'square'
        : radius.unit === '%' || radius.size >= 50
          ? 'circle'
          : 'rounded';
    if (!boxed) s.icon_padding = { size: 0, unit: 'em' };
    s.icon_size = length(a.font_size) ?? { size: 16, unit: 'px' };
    s.icon_spacing = { size: 10, unit: 'px' };
    align(s, 'align', a, 'alignment');
    return widget('social-icons', { ...s, ...common(a) });
  };

  /** An Avada form: its fields, as a Fresco Pro form. */
  const form = (a: Record<string, string>): ElementorNode[] => {
    const found = Number(a.form_post_id) ? ctx.form?.(Number(a.form_post_id)) : undefined;
    if (!found) {
      note('Avada forms not in the export were left out');
      return [];
    }
    const TYPES: Record<string, string> = {
      fusion_form_text: 'text',
      fusion_form_email: 'email',
      fusion_form_textarea: 'textarea',
      fusion_form_phone_number: 'tel',
      fusion_form_number: 'number',
      fusion_form_date: 'date',
      fusion_form_time: 'time',
      fusion_form_select: 'select',
      fusion_form_radio: 'radio',
      fusion_form_checkbox: 'checkbox',
      fusion_form_password: 'password',
      fusion_form_hidden: 'hidden',
      fusion_form_consent: 'acceptance',
      fusion_form_upload: 'upload',
    };
    const fields: Settings[] = [];
    let submit = '';
    let skipped = false;
    for (const m of found.content.matchAll(
      /\[(fusion_form_[a-z_]+)((?:[^\]"']|"[^"]*"|'[^']*')*?)\/?\](?:([\s\S]*?)\[\/\1\])?/gi,
    )) {
      const tag = m[1]!.toLowerCase();
      const f = parseShortcodeAttrs(m[2] ?? '');
      if (tag === 'fusion_form_submit') {
        submit = plain(m[3] ?? '') || f.button_text || '';
        continue;
      }
      const type = TYPES[tag];
      if (!type) {
        skipped = true;
        continue;
      }
      // Choices: base64 JSON of [checked, label, value] rows (Avada 7), or `a|b|c`.
      const raw = f.options ?? '';
      let choices: string[] = [];
      const decoded = base64Text(raw);
      try {
        const rows = decoded ? (JSON.parse(decoded) as unknown) : null;
        if (Array.isArray(rows))
          choices = rows
            .map((r) => (Array.isArray(r) ? String(r[1] ?? '') : String(r)))
            .filter(Boolean);
      } catch {
        choices = [];
      }
      if (!choices.length && raw && !decoded)
        choices = raw
          .split(/[|,]/)
          .map((c) => c.trim())
          .filter(Boolean);
      fields.push({
        _id: `f${fields.length}`,
        field_type: type,
        field_label: f.label ?? '',
        custom_id: (f.name ?? '').replace(/[^\w-]/g, '_') || `field_${fields.length + 1}`,
        ...(f.placeholder ? { placeholder: f.placeholder } : {}),
        ...(f.required === 'yes' ? { required: 'true' } : {}),
        ...(choices.length ? { field_options: choices.join('\n') } : {}),
        ...(type === 'acceptance'
          ? { acceptance_text: plain(m[3] ?? '') || f.description || f.label || '' }
          : {}),
        ...(f.value ? { field_value: f.value } : {}),
      });
    }
    if (skipped) note('some fields of Avada forms (notices, ratings, images…) were left out');
    note('Avada forms became Fresco Pro forms: check where they send their messages');
    return [
      widget('form', {
        form_name: found.title || 'Form',
        form_fields: fields,
        button_text: submit || 'Send',
        ...common(a),
      }),
    ];
  };

  // ---- Containers, rows and columns ------------------------------------------------------

  /** A container: its rows side by side, wrapping (its columns' widths and spacing). */
  const container = (node: FusionNode): ElementorNode[] => {
    const a = node.attrs;
    if (a.status === 'draft') {
      note('Avada containers saved as drafts were left out');
      return [];
    }
    const full = a.hundred_percent === 'yes';
    const spacing = a.flex_column_spacing || opt('col_spacing') || '4%';
    const s: Settings = {
      content_width: full ? 'full' : 'boxed',
      ...(full ? {} : { boxed_width: siteWidth() }),
      flex_direction: 'column',
      flex_gap: { size: 0, column: '0', row: '0', unit: 'px' },
      ...sidesOf(
        a,
        (side) => `padding_${side}`,
        'padding',
        [
          '0',
          full ? opt('hundred_percent_padding') || '30px' : '0',
          '0',
          full ? opt('hundred_percent_padding') || '30px' : '0',
        ],
        [siteWidth().size, 1024, 390],
      ),
      ...sidesOf(a, (side) => `margin_${side}`, 'margin', ['0', '0', '0', '0']),
      ...visibility(a),
      ...animation(a, ''),
      ...(a.id || a.menu_anchor ? { _element_id: a.id || a.menu_anchor } : {}),
      ...(a.class ? { css_classes: a.class } : {}),
    };
    // Height: the window's (`yes`), or a minimum.
    if (a.hundred_percent_height === 'yes') s.min_height = { size: 100, unit: 'vh' };
    else if (a.hundred_percent_height === 'min' && length(a.min_height))
      s.min_height = length(a.min_height);
    if (Number(a.z_index)) s.z_index = Number(a.z_index);
    if (a.overflow === 'hidden') s.overflow = 'hidden';
    if (a.hundred_percent_height_scroll === 'yes')
      note('Avada’s scrolling sections became ordinary containers');
    if (a.sticky === 'on') note('sticky Avada containers became ordinary containers');
    setColor(s, 'color_link', a.link_color);
    setColor(s, 'color_link_hover', a.link_hover_color);
    background(s, a, true);
    border(s, a);
    const rows = node.parts.filter((p): p is FusionNode => typeof p !== 'string');
    const rowNodes = rows.filter(
      (r) => r.tag === 'fusion_builder_row' || r.tag === 'fusion_builder_row_inner',
    );
    const children: ElementorNode[] = [];
    const looseColumns = rows.filter((r) => /^fusion_builder_column(_inner)?$/.test(r.tag));
    for (const r of rowNodes) children.push(row(childrenOf(r), spacing, a));
    if (looseColumns.length) children.push(row(looseColumns, spacing, a));
    for (const other of rows.filter((r) => !rowNodes.includes(r) && !looseColumns.includes(r)))
      children.push(...element(other));
    // One row: its columns are the container's own.
    if (children.length === 1 && rowNodes.length + (looseColumns.length ? 1 : 0) === 1) {
      const only = children[0]!;
      return [{ ...only, settings: { ...s, ...rowFlex((only.settings ?? {}) as Settings, a) } }];
    }
    return [box(s, children)];
  };

  const siteWidth = () => {
    const width = length(opt('site_width'));
    return width && width.unit === 'px' ? width : { size: 1200, unit: 'px' };
  };

  /** A row's flex settings (Avada's container aligns its columns). */
  const rowFlex = (row: Settings, a: Record<string, string>): Settings => {
    const out: Settings = {
      flex_direction: 'row',
      flex_wrap: 'wrap',
      flex_gap: row.flex_gap,
    };
    const items =
      a.flex_align_items || (a.equal_height_columns === 'yes' ? 'stretch' : 'flex-start');
    if (['flex-start', 'center', 'flex-end', 'stretch'].includes(items))
      out.flex_align_items = items;
    if (a.flex_justify_content && a.flex_justify_content !== 'flex-start')
      out.flex_justify_content = a.flex_justify_content;
    return out;
  };

  /**
   * Columns side by side. Avada's columns are spaced by half of the column
   * spacing on each side, and the row reaches out by as much: the content of
   * the first and last columns of a line lines up with the container's. In
   * Fresco those have no spacing on that side; on phones, where columns
   * stack, none at all.
   */
  const row = (
    columns: FusionNode[],
    spacing: string,
    a: Record<string, string>,
  ): ElementorNode => {
    const half = (() => {
      const value = length(spacing, '%');
      return value ? `${value.size / 2}${value.unit}` : '2%';
    })();
    let line = 0;
    const list = columns.map((col, i) => {
      const width = fraction(col.attrs.type || col.attrs.layout) ?? 100;
      // A line: Avada's `first` / `last`, or widths adding up to the whole.
      const first = col.attrs.first ? col.attrs.first === 'true' : line === 0;
      line = first ? width : line + width;
      const next = columns[i + 1];
      const nextWidth = next ? (fraction(next.attrs.type || next.attrs.layout) ?? 100) : 0;
      const last = col.attrs.last
        ? col.attrs.last === 'true' || col.attrs.last === 'yes'
        : !next || line + nextWidth > 100.5;
      if (last) line = 0;
      return column(col, { first, last, half, width });
    });
    return box(
      {
        content_width: 'full',
        padding: box0(),
        flex_gap: { size: 0, column: '0', row: '0', unit: 'px' },
        ...rowFlex({ flex_gap: { size: 0, column: '0', row: '0', unit: 'px' } }, a),
      },
      list,
    );
  };

  const column = (
    node: FusionNode,
    place: { first: boolean; last: boolean; half: string; width: number },
  ): ElementorNode => {
    const a = node.attrs;
    const left = place.first ? '0' : a.spacing_left || place.half;
    const right = place.last ? '0' : a.spacing_right || place.half;
    const content = partsOf(node);
    // A column linked to the post it shows (Avada's post cards): its title and
    // featured image take the link to the post.
    if (
      String((base64Json(a.dynamic_params).link as Settings | undefined)?.data ?? '') ===
      'post_permalink'
    )
      linkToPost(content);
    const flex: Settings = {
      flex_direction: a.content_layout === 'row' ? 'row' : 'column',
      flex_gap: { size: 0, column: '0', row: '0', unit: 'px' },
      ...(a.content_layout === 'row' ? { flex_wrap: 'wrap' } : {}),
    };
    const justify = a.align_content;
    if (
      justify &&
      justify !== 'flex-start' &&
      ['center', 'flex-end', 'space-between', 'space-around', 'space-evenly'].includes(justify)
    )
      flex.flex_justify_content = justify;
    if (
      a.content_layout === 'row' &&
      a.valign_content &&
      ['center', 'flex-end', 'stretch'].includes(a.valign_content)
    )
      flex.flex_align_items = a.valign_content;
    if (a.content_layout === 'block' || a.center_content === 'yes')
      flex.flex_justify_content = 'center';
    // The column's own look (on Avada's inner wrapper).
    const look: Settings = {};
    background(look, a, false);
    border(look, a);
    setColor(look, 'background_hover_color', a.background_color_hover);
    if (
      look.background_hover_color ||
      (look.__globals__ as Settings | undefined)?.background_hover_color
    )
      look.background_hover_background = 'classic';
    const ownLink = link(a.link, a.target);
    if (ownLink) {
      look.html_tag = 'a';
      look.link = ownLink;
    }
    const width = place.width;
    const tablet = fraction(a.type_medium);
    const phone = fraction(a.type_small);
    // Percentages of the column's own width (Avada's padding is on the box inside it).
    const padding = sidesOf(
      a,
      (side) => `padding_${side}`,
      'padding',
      [],
      [
        (siteWidth().size * width) / 100,
        (1024 * (tablet ?? width)) / 100,
        (390 * (phone ?? 100)) / 100,
      ],
    );
    const ownSides = Object.values(padding).some(
      (p) => Number((p as Settings).left) || Number((p as Settings).right),
    );
    const gutter = Number.parseFloat(left) > 0 || Number.parseFloat(right) > 0;
    const wrap = Object.keys(look).length > 0 || (ownSides && gutter);
    const outer: Settings = {
      content_width: 'full',
      width: { size: width, unit: '%' },
      ...(tablet ? { width_tablet: { size: tablet, unit: '%' } } : {}),
      width_mobile: { size: phone ?? 100, unit: '%' },
      ...sidesOf(a, (side) => `margin_${side}`, 'margin', [
        opt('col_margin_top') || '0',
        '0',
        opt('col_margin_bottom') || '20px',
        '0',
      ]),
      ...visibility(a),
      ...animation(a, ''),
      ...(a.id ? { _element_id: a.id } : {}),
      ...(a.class ? { css_classes: a.class } : {}),
      ...(['flex-start', 'center', 'flex-end', 'stretch'].includes(a.align_self ?? '')
        ? { _flex_align_self: a.align_self }
        : {}),
    };
    // Side margins are not Avada's (only top and bottom): none.
    for (const key of ['margin', 'margin_tablet', 'margin_mobile']) {
      const m = outer[key] as Settings | undefined;
      if (m) outer[key] = { ...m, left: '0', right: '0' };
    }
    const gutters = (own?: Settings): Settings => ({
      unit: own?.unit === '%' || /%$/.test(left) || /%$/.test(right) ? '%' : 'px',
      top: own ? String(own.top) : '0',
      right: String(Number.parseFloat(right) || 0),
      bottom: own ? String(own.bottom) : '0',
      left: String(Number.parseFloat(left) || 0),
      isLinked: false,
    });
    const phoneGutters = (own?: Settings): Settings => ({
      unit: (own?.unit as string | undefined) ?? 'px',
      top: own ? String(own.top) : '0',
      right: '0',
      bottom: own ? String(own.bottom) : '0',
      left: '0',
      isLinked: false,
    });
    if (!wrap) {
      const own = padding.padding as Settings | undefined;
      // The gutters with the column's own top and bottom padding (same unit: else the gutters win).
      const sameUnit =
        !own || own.unit === gutters().unit || (!Number(own.top) && !Number(own.bottom));
      return box(
        {
          ...outer,
          ...flex,
          padding: own && !gutter ? own : sameUnit ? gutters(own) : gutters(),
          ...(padding.padding_tablet ? { padding_tablet: padding.padding_tablet } : {}),
          padding_mobile:
            (padding.padding_mobile as Settings | undefined) ??
            (own && !gutter ? own : phoneGutters(own)),
        },
        content,
      );
    }
    return box(
      {
        ...outer,
        padding: gutters(),
        padding_mobile: phoneGutters(),
        flex_direction: 'column',
        flex_gap: { size: 0, column: '0', row: '0', unit: 'px' },
      },
      [
        box(
          {
            content_width: 'full',
            ...flex,
            padding: (padding.padding as Settings | undefined) ?? box0(),
            ...(padding.padding_tablet ? { padding_tablet: padding.padding_tablet } : {}),
            ...(padding.padding_mobile ? { padding_mobile: padding.padding_mobile } : {}),
            _flex_size: 'grow',
            ...look,
          },
          content,
        ),
      ],
    );
  };

  /** Background of a container or column: color, image, gradient (over the image), video, parallax. */
  const background = (s: Settings, a: Record<string, string>, isContainer: boolean) => {
    const picture = image(a.background_image, a.background_image_id);
    const start = a.gradient_start_color;
    const end = a.gradient_end_color;
    const gradient =
      Boolean(start || end) && a.background_type !== 'single' && a.background_type !== 'image';
    const video = isContainer ? (a.video_mp4 || a.video_webm || a.video_url || '').trim() : '';
    const hasColor = Boolean((a.background_color ?? '').trim());
    if (video) {
      s.background_background = 'video';
      s.background_video_link = video;
      const poster = image(a.video_preview_image);
      if (poster) s.background_video_fallback = poster;
      return;
    }
    if (!picture && !gradient && !hasColor) return;
    const gradientSettings = (prefix: string) => {
      setColor(s, `${prefix}_color`, start || 'rgba(255,255,255,0)');
      setColor(s, `${prefix}_color_b`, end || 'rgba(255,255,255,0)');
      s[`${prefix}_color_stop`] = { size: Number(a.gradient_start_position) || 0, unit: '%' };
      s[`${prefix}_color_b_stop`] = {
        size: Number(a.gradient_end_position ?? 100) || 100,
        unit: '%',
      };
      if (a.gradient_type === 'radial') {
        s[`${prefix}_gradient_type`] = 'radial';
        if (a.radial_direction) s[`${prefix}_gradient_position`] = a.radial_direction;
      } else
        s[`${prefix}_gradient_angle`] = { size: Number(a.linear_angle ?? 180) || 0, unit: 'deg' };
    };
    if (gradient && !picture) {
      s.background_background = 'gradient';
      gradientSettings('background');
      return;
    }
    s.background_background = 'classic';
    setColor(s, 'background_color', a.background_color);
    for (const [suffix, to] of DEVICE_SUFFIX.slice(1))
      setColor(s, `background_color${to}`, a[`background_color${suffix}`]);
    if (!picture) return;
    s.background_image = picture;
    const repeat = a.background_repeat || 'no-repeat';
    s.background_repeat = ['repeat', 'repeat-x', 'repeat-y', 'no-repeat'].includes(repeat)
      ? repeat
      : 'no-repeat';
    const pos = position(a.background_position) ?? 'center center';
    s.background_position = pos;
    const size = a.background_size;
    if (size === 'custom' && length(a.background_custom_size)) {
      s.background_size = 'initial';
      s.background_bg_width = length(a.background_custom_size);
    } else if (size === 'contain' || size === 'cover' || size === 'auto') s.background_size = size;
    else if (repeat === 'no-repeat') s.background_size = 'cover';
    if (a.background_parallax === 'fixed') s.background_attachment = 'fixed';
    else if (a.background_parallax && a.background_parallax !== 'none') {
      s.background_attachment = 'fixed';
      note('moving Avada parallax backgrounds became fixed backgrounds');
    }
    if (gradient) {
      s.background_overlay_background = 'gradient';
      gradientSettings('background_overlay');
      s.background_overlay_opacity = { size: 1, unit: 'px' };
    }
  };

  /** Border, its corners and shadow. */
  const border = (s: Settings, a: Record<string, string>) => {
    const widths =
      boxOf([
        a.border_sizes_top,
        a.border_sizes_right,
        a.border_sizes_bottom,
        a.border_sizes_left,
      ]) ?? boxOf(Array(4).fill(a.border_size || undefined));
    if (
      widths &&
      [widths.top, widths.right, widths.bottom, widths.left].some((v) => Number(v) > 0)
    ) {
      s.border_border = ['solid', 'dashed', 'dotted', 'double'].includes(a.border_style ?? '')
        ? a.border_style
        : 'solid';
      s.border_width = widths;
      setColor(s, 'border_color', a.border_color || 'var(--awb-color3)');
    }
    const radius = boxOf([
      a.border_radius_top_left,
      a.border_radius_top_right,
      a.border_radius_bottom_right,
      a.border_radius_bottom_left,
    ]);
    if (radius && [radius.top, radius.right, radius.bottom, radius.left].some((v) => Number(v) > 0))
      s.border_radius = radius;
    if (a.box_shadow === 'yes') {
      const color = (a.box_shadow_color ?? '').trim();
      s.box_shadow_box_shadow_type = 'yes';
      s.box_shadow_box_shadow = {
        horizontal: Number.parseFloat(a.box_shadow_horizontal ?? '') || 0,
        vertical: Number.parseFloat(a.box_shadow_vertical ?? '') || 0,
        blur: Number.parseFloat(a.box_shadow_blur ?? '') || 0,
        spread: Number.parseFloat(a.box_shadow_spread ?? '') || 0,
        color: COLOR.test(color) ? color : 'rgba(0,0,0,0.3)',
      };
    }
  };

  // ---- The layout ------------------------------------------------------------------------
  const out: ElementorNode[] = [];
  let loose: FusionNode[] = [];
  const flush = () => {
    if (loose.length) out.push(row(loose, opt('col_spacing') || '4%', {}));
    loose = [];
  };
  for (const node of tree) {
    if (/^fusion_builder_column(_inner)?$/.test(node.tag)) {
      loose.push(node);
      continue;
    }
    flush();
    out.push(...element(node));
  }
  flush();
  return out;
}

const box0 = (): Settings => ({
  unit: 'px',
  top: '0',
  right: '0',
  bottom: '0',
  left: '0',
  isLinked: true,
});
const margin0 = (): Settings => box0();
