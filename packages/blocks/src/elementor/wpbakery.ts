/**
 * WPBakery Page Builder's layouts (shortcodes `[vc_row]…[/vc_row]` in the
 * post content) → Fresco: each row, column and element is rewritten as
 * Elementor's own (sections, columns, widgets), then converted as those, so
 * backgrounds, spacing, images, buttons and galleries share one conversion.
 * The rules of `css=".vc_custom_…{…}"` come from the page's
 * `_wpb_shortcodes_custom_css`. Elements without a counterpart keep their
 * text and are reported by name. The shortcode names and their attributes
 * are a data format: they appear here only to be read.
 */
import type { CxdBlock } from '../cxd.js';
import { parseShortcodeAttrs } from '../html/shortcodes.js';
import {
  lineaIcon,
  salientColor,
  salientPalette,
  type SalientHeadings,
  type SalientPalette,
} from './salient.js';
import { elementorToFresco, type ElementorContext, type ElementorNode } from './convert.js';
import { type Settings } from './values.js';

export interface WpBakeryNode {
  tag: string;
  attrs: Record<string, string>;
  children: WpBakeryNode[];
  /** The text inside the element (its HTML), without its child elements. */
  content: string;
  /** The opening tag as written. */
  open?: string;
  /** Whether a closing tag ended it. */
  closed?: boolean;
}

export interface WpBakeryContext extends ElementorContext {
  /** A WordPress attachment's address (image ids of WPBakery's elements). */
  attachmentUrl?(id: number): string | undefined;
  /** Salient's named colors (its options), for Salient's elements; its defaults without. */
  salient?: SalientPalette;
  /** Salient's heading levels (family, weight, case), for headings using the theme's fonts. */
  salientHeadings?: SalientHeadings;
}

/** Elements this file converts; any other `vc_` element is reported. */
const CONTAINERS = new Set([
  'vc_row',
  'vc_row_inner',
  'vc_section',
  'vc_column',
  'vc_column_inner',
  'vc_tta_tabs',
  'vc_tta_accordion',
  'vc_tta_tour',
  'vc_tta_section',
  // Salient's elements holding others.
  'toggles',
  'page_submenu',
]);

const TAG = /\[(\/?)([a-z][a-z0-9_-]*)((?:[^\]"']|"[^"]*"|'[^']*')*?)(\/?)\]/gi;

/** Whether a text holds a WPBakery layout. */
export const isWpBakeryLayout = (text: string): boolean => /\[vc_row[\s\]]/.test(text);

/**
 * The elements of a layout as a tree: WPBakery's `vc_*` (and themes' elements
 * written as shortcodes inside its columns). Other shortcodes and HTML inside
 * an element are its content.
 */
export function parseWpBakery(text: string): WpBakeryNode[] {
  const root: WpBakeryNode = { tag: '', attrs: {}, children: [], content: '' };
  const stack: WpBakeryNode[] = [root];
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    const [, closing, rawTag, rawAttrs, selfClosing] = m;
    const tag = rawTag!.toLowerCase();
    const top = stack.at(-1)!;
    // Only rows, columns and their elements are elements; other shortcodes are text.
    const element = CONTAINERS.has(tag) || (top !== root && CONTAINERS.has(top.tag) && !closing);
    if (!element && !(closing && stack.some((s) => s.tag === tag))) continue;
    top.content += text.slice(last, m.index);
    last = m.index + m[0].length;
    if (closing) {
      const at = stack.findLastIndex((entry) => entry.tag === tag);
      if (at > 0) {
        stack[at]!.closed = true;
        stack.length = at;
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [key, value] of Object.entries(parseShortcodeAttrs(rawAttrs ?? ''))) {
      // WPBakery writes double quotes inside attributes as two backticks.
      if (!/^\d+$/.test(key)) attrs[key] = value.replace(/``/g, '"');
    }
    const node: WpBakeryNode = { tag, attrs, children: [], content: '', open: m[0] };
    top.children.push(node);
    // Elements without a closing tag later in the text are single.
    const closes = new RegExp(`\\[/${tag}\\]`, 'i').test(text.slice(last));
    if (!selfClosing && (CONTAINERS.has(tag) || closes)) stack.push(node);
  }
  stack.at(-1)!.content += text.slice(last);
  return root.children;
}

/** `.vc_custom_123{margin-top:10px !important;…}` → declarations by class. */
export function customCss(css: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  for (const m of css.matchAll(/\.(vc_custom_\d+)\s*\{([^}]*)\}/g)) {
    const rules: Record<string, string> = {};
    for (const decl of m[2]!.split(';')) {
      const at = decl.indexOf(':');
      if (at < 0) continue;
      const name = decl.slice(0, at).trim().toLowerCase();
      const value = decl
        .slice(at + 1)
        .replace(/!important/gi, '')
        .trim();
      if (name && value) rules[name] = value;
    }
    out.set(m[1]!, rules);
  }
  return out;
}

const px = (value: string | undefined) => {
  const m = /^(-?\d+(?:\.\d+)?)(px|em|rem|%|vh|vw)?$/.exec((value ?? '').trim());
  return m ? { size: Number(m[1]), unit: m[2] ?? 'px' } : undefined;
};
const box = (
  top?: string,
  right?: string,
  bottom?: string,
  left?: string,
  /** Pixels a percentage is of (the element's width on a device). */
  reference = 1140,
) => {
  let sides = [top, right, bottom, left].map((v) => px(v));
  if (sides.every((s) => !s)) return undefined;
  // Percentages are of the element's own width in WPBakery, of its parent's in
  // Fresco: pixels of the width it has on the device.
  sides = sides.map((s) =>
    s && s.unit === '%' ? { size: Math.round((s.size * reference) / 100), unit: 'px' } : s,
  );
  const unit = sides.find((s) => s && s.size)?.unit ?? sides.find(Boolean)!.unit;
  return {
    unit,
    top: String(sides[0]?.size ?? 0),
    right: String(sides[1]?.size ?? 0),
    bottom: String(sides[2]?.size ?? 0),
    left: String(sides[3]?.size ?? 0),
    isLinked: false,
  };
};

/** `margin: 10px 0` style shorthands → the four sides. */
const sidesOf = (value: string | undefined): [string?, string?, string?, string?] => {
  const parts = (value ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const [a, b = a, c = a, d = b] = parts;
  return [a, b, c, d];
};

/** URL parts of WPBakery's links: `url:https%3A%2F%2F…|title:…|target:_blank`. */
function vcLink(value: string | undefined): Settings | undefined {
  if (!value) return undefined;
  const parts = Object.fromEntries(
    value.split('|').map((p) => {
      const at = p.indexOf(':');
      return at < 0 ? [p, ''] : [p.slice(0, at), decodeURIComponent(p.slice(at + 1))];
    }),
  ) as Record<string, string>;
  if (!parts.url) return undefined;
  return { url: parts.url, is_external: /_blank/.test(parts.target ?? '') ? 'on' : '' };
}

/** `tag:h2|font_size:32|text_align:center|color:%23333` → its parts. */
const fontContainer = (value: string | undefined): Record<string, string> =>
  Object.fromEntries(
    (value ?? '')
      .split('|')
      .filter(Boolean)
      .map((p) => {
        const at = p.indexOf(':');
        return [p.slice(0, at), decodeURIComponent(p.slice(at + 1))];
      }),
  );

const fraction = (width: string | undefined): number => {
  const m = /^(\d+)\/(\d+)$/.exec((width ?? '').trim());
  return m ? (Number(m[1]) / Number(m[2])) * 100 : 100;
};

/** WordPress's wpautop on an element's text, as far as these texts need it (and its stray `</p>`, `<p>`). */
export function vcAutop(html: string): string {
  const text = html
    .trim()
    .replace(/^(\s*<\/p>)+/i, '')
    .replace(/(<p>\s*)+$/i, '')
    .trim();
  if (!text) return '';
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.join('<br />\n')}</p>`);
    para = [];
  };
  const BLOCK = /(<(h[1-6]|ul|ol|table|blockquote|div|figure|pre)\b[\s\S]*?<\/\2>|<hr\s*\/?>)/gi;
  let last = 0;
  const lines = (chunk: string) => {
    for (const line of chunk.split('\n')) {
      if (!line.trim()) {
        flush();
        continue;
      }
      // Existing paragraphs: their content.
      const pieces = line.trim().split(/<\/?p\b[^>]*>/i);
      pieces.forEach((piece, i) => {
        if (piece.trim()) para.push(piece.trim());
        else if (i > 0 || pieces.length > 1) flush();
      });
    }
  };
  for (const m of text.matchAll(BLOCK)) {
    lines(text.slice(last, m.index));
    flush();
    out.push(m[0].trim());
    last = m.index + m[0].length;
  }
  lines(text.slice(last));
  flush();
  return out.join('\n');
}

/** A text that is one heading (with inline spans for its color): its parts, otherwise null. */
function loneHeading(html: string) {
  const m = /^\s*<(h[1-6])((?:\s[^>]*)?)>([\s\S]*?)<\/\1>\s*$/i.exec(html);
  if (!m || /<(?!\/?(span|strong|b|br|em)\b)[a-z]/i.test(m[3]!)) return null;
  const style = `${m[2] ?? ''} ${[...m[3]!.matchAll(/style="([^"]*)"/g)].map((x) => x[1]).join(' ')}`;
  return {
    tag: m[1]!.toLowerCase(),
    title: m[3]!
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .trim(),
    color: /(?<![-\w])color:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i.exec(style)?.[1],
    align: /text-align:\s*(left|center|right|justify)/i.exec(style)?.[1],
    bold: /<(strong|b)\b/i.test(m[3]!),
  };
}

/** A shortcode inside a text, with its content and closing tag when it has them. */
const INLINE_SHORTCODE =
  /\[([a-z][\w-]*)\b(?:[^\]"']|"[^"]*"|'[^']*')*\](?:(?:(?!\[\/?\1\b)[\s\S])*\[\/\1\])?/gi;
/** WPBakery's Linecons icons → the closest Font Awesome ones (regular when it has one, as Linecons are outlines). */
const LINECONS: Record<string, string> = {
  heart: 'far fa-heart',
  cloud: 'fas fa-cloud',
  star: 'far fa-star',
  tv: 'fas fa-tv',
  sound: 'fas fa-volume-high',
  video: 'fas fa-video',
  trash: 'far fa-trash-can',
  user: 'far fa-user',
  key: 'fas fa-key',
  search: 'fas fa-magnifying-glass',
  settings: 'fas fa-gear',
  camera: 'fas fa-camera',
  tag: 'fas fa-tag',
  lock: 'fas fa-lock',
  bulb: 'far fa-lightbulb',
  pen: 'fas fa-pen',
  diamond: 'far fa-gem',
  display: 'fas fa-desktop',
  location: 'fas fa-location-dot',
  eye: 'far fa-eye',
  bubble: 'far fa-comment',
  stack: 'fas fa-layer-group',
  cup: 'fas fa-mug-hot',
  phone: 'fas fa-phone',
  news: 'far fa-newspaper',
  mail: 'far fa-envelope',
  like: 'far fa-thumbs-up',
  photo: 'far fa-image',
  note: 'far fa-note-sticky',
  clock: 'far fa-clock',
  paperplane: 'far fa-paper-plane',
  params: 'fas fa-sliders',
  banknote: 'far fa-money-bill-1',
  data: 'fas fa-database',
  music: 'fas fa-music',
  megaphone: 'fas fa-bullhorn',
  study: 'fas fa-graduation-cap',
  lab: 'fas fa-flask',
  food: 'fas fa-utensils',
  't-shirt': 'fas fa-shirt',
  fire: 'fas fa-fire',
  clip: 'fas fa-paperclip',
  shop: 'fas fa-bag-shopping',
  calendar: 'far fa-calendar',
  wallet: 'fas fa-wallet',
  vynil: 'fas fa-record-vinyl',
  truck: 'fas fa-truck',
  world: 'fas fa-earth-europe',
};

/** Shortcodes that are part of a text (WordPress's own). */
const KEPT_IN_TEXT = new Set(['caption', 'wp_caption', 'embed', 'audio', 'video', 'playlist']);

/** WPBakery's color names (buttons, separators, icons) → their color. */
const VC_COLORS: Record<string, string> = {
  blue: '#5472d2',
  turquoise: '#00c1cf',
  pink: '#fe6c61',
  violet: '#8d6dc4',
  peacoc: '#4cadc9',
  chino: '#cec2ab',
  'mulled-wine': '#50485b',
  'vista-blue': '#75d69c',
  black: '#2a2a2a',
  grey: '#ebebeb',
  orange: '#f7be68',
  sky: '#5aa1e3',
  green: '#6dab3c',
  'juicy-pink': '#f4524d',
  'sandy-brown': '#f79468',
  purple: '#b97ebb',
  white: '#ffffff',
};

/** Font Awesome classes (`fa fa-gift`, `fab fa-x`) → Elementor's icon. */
const faIcon = (value: string) => ({
  value: value.trim().replace(/^fa /, 'fas '),
  library: /^fab /.test(value.trim())
    ? 'fa-brands'
    : /^far /.test(value.trim())
      ? 'fa-regular'
      : 'fa-solid',
});

/** A column's width on a device from `offset="vc_col-lg-4 vc_col-md-6"` (twelfths), if given. */
const offsetWidth = (offset: string | undefined, device: 'lg' | 'md' | 'sm' | 'xs') => {
  const m = new RegExp(`vc_col-${device}-(\\d+)(?:\\/5)?\\b`).exec(offset ?? '');
  return m ? (Number(m[1]) / 12) * 100 : undefined;
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 of ASCII text (WPBakery encodes URL-encoded text) → the text. */
function base64Ascii(value: string): string {
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const ch of value.replace(/[^A-Za-z0-9+/]/g, '')) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((acc >> bits) & 0xff);
    }
  }
  return out;
}

/** WPBakery's `vc_raw_html` content: base64 of the URL-encoded HTML. */
function rawHtml(content: string): string {
  try {
    return decodeURIComponent(base64Ascii(content.trim()));
  } catch {
    return content;
  }
}

/** Attributes WPBakery encodes as `#E-8_` + base64 of the URL-encoded text (links, map frames). */
export function vcEncoded(value: string | undefined): string {
  const v = (value ?? '').trim();
  return v.startsWith('#E-8_') ? rawHtml(v.slice(5)) : v;
}

let counter = 0;
const id = () => `wb${(counter++).toString(36)}`;

/** A layout (the post content and its custom CSS) → Fresco blocks, or null when it has no row. */
export function wpbakeryToFresco(
  content: string,
  css: string,
  ctx: WpBakeryContext,
): CxdBlock[] | null {
  const tree = parseWpBakery(content);
  if (!tree.length) return null;
  const rules = customCss(css);
  const unknown = new Map<string, number>();
  const palette = ctx.salient ?? salientPalette(null);
  /** A Salient color name (`accent-color`, `Extra-Color-1`) as a value. */
  const sColor = (value: string | undefined) => salientColor(value, palette);
  /** A heading level's typography as Salient sets it (its own weight and case), if known. */
  const level = (tag: string | undefined): Settings => {
    const h = ctx.salientHeadings?.[tag ?? ''];
    if (!h) return {};
    return {
      typography_typography: 'custom',
      ...(h.family ? { typography_font_family: h.family } : {}),
      ...(h.weight ? { typography_font_weight: h.weight } : {}),
      ...(h.transform ? { typography_text_transform: h.transform } : {}),
    };
  };
  /** CSS giving the headings written in a text Salient's weight and case for their level. */
  const levelCss = (html: string): string =>
    [...new Set([...html.matchAll(/<(h[1-6])\b/gi)].map((m) => m[1]!.toLowerCase()))]
      .map((tag) => {
        const h = ctx.salientHeadings?.[tag];
        if (!h) return '';
        const rules = [
          h.weight ? `font-weight:${h.weight}` : '',
          h.transform ? `text-transform:${h.transform}` : '',
        ].filter(Boolean);
        return rules.length ? `selector ${tag}{${rules.join(';')}}` : '';
      })
      .join('');
  /** Text written inside Salient's elements, without WPBakery's wrappers around it. */
  const inner = (html: string) => vcAutop(html.replace(/\[\/?vc_[a-z_]+[^\]]*\]/gi, '')).trim();
  /** Salient's entrance animations → Fresco's. */
  const entrance = (value: string | undefined, delay?: string): Settings => {
    const name = {
      'fade in': 'fadeIn',
      'fade-in': 'fadeIn',
      'fade in from bottom': 'fadeInUp',
      'fade-in-from-bottom': 'fadeInUp',
      'fade in from left': 'fadeInLeft',
      'fade in from right': 'fadeInRight',
      'grow in': 'zoomIn',
    }[(value ?? '').trim().toLowerCase()];
    if (!name) return {};
    const ms = Number(delay);
    return { _animation: name, ...(ms > 0 ? { _animation_delay: ms } : {}) };
  };
  let missingImages = 0;

  const image = (value: string | undefined): Settings | undefined => {
    const n = Number((value ?? '').split(',')[0]);
    if (!Number.isInteger(n) || n <= 0) {
      const url = (value ?? '').trim();
      return /^https?:\/\//.test(url) ? { id: '', url } : undefined;
    }
    const url = ctx.attachmentUrl?.(n);
    return url ? { id: n, url } : undefined;
  };

  /** The `css` attribute's rules (spacing, background, border radius) as Elementor settings. */
  const cssOf = (
    attrs: Record<string, string>,
    prefix = '',
    widget = false,
    defaults: { margin?: string[]; padding?: string[] } = {},
    /** The element's share of the row (columns), for percentages. */
    share = 1,
  ): Settings => {
    const name = /vc_custom_\d+/.exec(attrs.css ?? '')?.[0];
    // The rules are in the page's custom CSS, and written in the attribute too.
    const r = (name ? (rules.get(name) ?? customCss(attrs.css ?? '').get(name)) : undefined) ?? {};
    const out: Settings = {};
    // WPBakery's own spacing (under elements, beside columns), unless the design options set it.
    const side = (kind: 'margin' | 'padding') => {
      const short = sidesOf(r[kind]);
      const sides = (['top', 'right', 'bottom', 'left'] as const).map(
        (s, i) => r[`${kind}-${s}`] ?? short[i] ?? defaults[kind]?.[i],
      );
      // Percentages: pixels of the element's width on each device (columns stack on phones).
      const percent = sides.some((v) => /%\s*$/.test(v ?? ''));
      const [t, ri, b, l] = sides;
      return {
        base: box(t, ri, b, l, 1170 * share),
        ...(percent
          ? { tablet: box(t, ri, b, l, 1024 * share), mobile: box(t, ri, b, l, 390) }
          : {}),
      };
    };
    for (const kind of ['padding', 'margin'] as const) {
      const value = side(kind);
      const key = `${widget ? '_' : prefix}${kind}`;
      if (value.base) out[key] = value.base;
      if (value.tablet) out[`${key}_tablet`] = value.tablet;
      if (value.mobile) out[`${key}_mobile`] = value.mobile;
    }
    const bgColor =
      r['background-color'] ?? (/^#|^rgb/.test(r.background ?? '') ? r.background : undefined);
    const bgUrl = /url\(["']?([^"')]+)["']?\)/.exec(
      r['background-image'] ?? r.background ?? '',
    )?.[1];
    if (bgColor || bgUrl) {
      out[`${widget ? '_' : ''}background_background`] = 'classic';
      if (bgColor) out[`${widget ? '_' : ''}background_color`] = bgColor;
      if (bgUrl) {
        const attachment = Number(/[?&]id=(\d+)/.exec(bgUrl)?.[1]);
        out[`${widget ? '_' : ''}background_image`] = {
          url: bgUrl.replace(/\?id=\d+$/, ''),
          id: Number.isInteger(attachment) && attachment > 0 ? attachment : '',
        };
        out[`${widget ? '_' : ''}background_size`] = /contain/.test(r['background-size'] ?? '')
          ? 'contain'
          : 'cover';
        out[`${widget ? '_' : ''}background_position`] = 'center center';
      }
    }
    const p = widget ? '_' : '';
    const sides = ['top', 'right', 'bottom', 'left'] as const;
    const [wt, wr, wb, wl] = sidesOf(r['border-width']);
    const widths = sides.map((s, i) => r[`border-${s}-width`] ?? [wt, wr, wb, wl][i]);
    const style = r['border-style'] ?? sides.map((s) => r[`border-${s}-style`]).find(Boolean);
    const borderWidth = box(...widths);
    if (style && style !== 'none' && borderWidth) {
      out[`${p}border_border`] = style.split(/\s+/)[0];
      out[`${p}border_width`] = borderWidth;
      const borderColor =
        r['border-color'] ?? sides.map((s) => r[`border-${s}-color`]).find(Boolean);
      if (borderColor) out[`${p}border_color`] = borderColor;
    }
    const radius = px(r['border-radius']);
    if (radius) {
      out[`${widget ? '_' : ''}border_radius`] = {
        unit: radius.unit,
        top: String(radius.size),
        right: String(radius.size),
        bottom: String(radius.size),
        left: String(radius.size),
        isLinked: true,
      };
    }
    return out;
  };

  /** An element's id, classes and design options; `gap` is WPBakery's space under it. */
  const common = (attrs: Record<string, string>, gap = 35): Settings => ({
    ...(attrs.el_id ? { _element_id: attrs.el_id } : {}),
    ...(classesOf(attrs) ? { _css_classes: classesOf(attrs) } : {}),
    ...cssOf(attrs, '', true, gap ? { margin: ['0', '0', `${gap}px`, '0'] } : {}),
  });

  const widget = (widgetType: string, settings: Settings): ElementorNode => ({
    id: id(),
    elType: 'widget',
    widgetType,
    settings,
    elements: [],
  });

  /** Plain HTML of an element (and of what is inside it), e.g. for tabs. */
  const htmlOf = (node: WpBakeryNode): string =>
    [
      node.content,
      ...node.children.map((child) =>
        child.tag === 'vc_raw_html' ? rawHtml(child.content) : htmlOf(child),
      ),
    ]
      .join('\n')
      .trim();

  /** A text: a heading when it is just one, otherwise the text with its paragraphs. */
  const textElement = (content: string, a: Record<string, string>): ElementorNode[] => {
    const html = vcAutop(content);
    // An empty text block still takes its 35px, as WordPress prints its empty wrapper.
    if (!html) return [widget('spacer', { space: { size: 35, unit: 'px' } })];
    const heading = loneHeading(content.replace(/^(\s*<\/p>)+|(<p>\s*)+$/gi, ''));
    if (heading)
      return [
        widget('heading', {
          title: heading.title,
          header_size: heading.tag,
          ...(heading.align ? { align: heading.align } : {}),
          ...(heading.color ? { title_color: heading.color } : {}),
          ...level(heading.tag),
          ...(heading.bold
            ? { typography_typography: 'custom', typography_font_weight: '700' }
            : {}),
          ...common(a),
        }),
      ];
    const css = levelCss(html);
    return [
      widget('text-editor', { editor: html, ...(css ? { custom_css: css } : {}), ...common(a) }),
    ];
  };

  const element = (node: WpBakeryNode): ElementorNode[] => {
    const a = node.attrs;
    switch (node.tag) {
      case 'vc_row':
      case 'vc_row_inner':
      case 'vc_section':
        return [row(node)];
      case 'vc_column_text': {
        // Shortcodes written inside the text (a form, products…) are elements of their own,
        // between the parts of the text; the wrapper they were written in stays out.
        const parts: ElementorNode[] = [];
        let last = 0;
        const textPart = (html: string, first: boolean) => {
          const cleaned = html.replace(/<(div|p)\b[^>]*>\s*$|^\s*<\/(div|p)>/gi, '').trim();
          if (!cleaned.replace(/<[^>]+>|&nbsp;|\s/g, '')) return;
          parts.push(...textElement(cleaned, first ? a : {}));
        };
        for (const m of node.content.matchAll(INLINE_SHORTCODE)) {
          const tag = m[1]!.toLowerCase();
          if (KEPT_IN_TEXT.has(tag) || tag.startsWith('vc_')) continue;
          textPart(node.content.slice(last, m.index), parts.length === 0);
          parts.push(widget('shortcode', { shortcode: m[0], ...common({}) }));
          last = m.index + m[0].length;
        }
        if (last === 0) return textElement(node.content, a);
        textPart(node.content.slice(last), parts.length === 0);
        return parts;
      }
      case 'vc_custom_heading': {
        const font = fontContainer(a.font_container);
        const family = /font_family:([^%|:]+)/.exec(decodeURIComponent(a.google_fonts ?? ''))?.[1];
        const weight = /font_style:(\d{3})/.exec(decodeURIComponent(a.google_fonts ?? ''))?.[1];
        const tag = /^h[1-6]$|^p$|^div$/.test(font.tag ?? '') ? font.tag : 'h2';
        return [
          widget('heading', {
            title: a.text ?? node.content,
            header_size: tag,
            // The theme's fonts: Salient's own weight and case for this level.
            ...(a.use_theme_fonts === 'yes' ? level(tag) : {}),
            ...(font.text_align ? { align: font.text_align } : {}),
            ...(font.color ? { title_color: font.color } : {}),
            ...(font.font_size || family || weight
              ? {
                  typography_typography: 'custom',
                  ...(px(font.font_size) ? { typography_font_size: px(font.font_size) } : {}),
                  ...(px(font.line_height)
                    ? { typography_line_height: { unit: 'em', size: Number(font.line_height) } }
                    : {}),
                  ...(family ? { typography_font_family: family } : {}),
                  ...(weight ? { typography_font_weight: weight } : {}),
                }
              : {}),
            ...(vcLink(a.link) ? { link: vcLink(a.link) } : {}),
            ...common(a),
          }),
        ];
      }
      case 'vc_single_image': {
        const picture =
          image(a.image) ?? (a.source === 'external_link' ? image(a.custom_src) : undefined);
        // A missing picture: WordPress still shows its empty frame (and the space under it).
        if (!picture) {
          missingImages++;
          return [widget('spacer', { space: { size: 24, unit: 'px' }, ...common(a) })];
        }
        const crop = /^(\d+)x(\d+)/.exec((a.img_size ?? '').trim());
        const link =
          a.link && (a.onclick === 'custom_link' || !a.onclick)
            ? { url: a.link, is_external: /_blank/.test(a.img_link_target ?? '') ? 'on' : '' }
            : undefined;
        return [
          widget('image', {
            image: picture,
            // WPBakery's size: a name of WordPress's sizes, or a crop `600x700`.
            // (also `400x557,91`: a size WPBakery wrote with more after it).
            ...(crop
              ? {
                  image_size: 'custom',
                  image_custom_dimension: { width: Number(crop[1]), height: Number(crop[2]) },
                }
              : // Not given: WordPress's thumbnail; given empty: medium (as WPBakery prints them).
                { image_size: a.img_size === undefined ? 'thumbnail' : a.img_size || 'medium' }),
            align: a.alignment === 'center' || a.alignment === 'right' ? a.alignment : 'left',
            ...(a.onclick === 'img_link_large' ||
            a.onclick === 'link_image' ||
            a.img_link_large === 'yes'
              ? { link_to: 'file', open_lightbox: 'yes' }
              : link
                ? { link_to: 'custom', link }
                : {}),
            ...(a.add_caption === 'yes' ? { caption_source: 'attachment' } : {}),
            ...(a.title ? { _title: a.title } : {}),
            // "3D shadow" draws its shadow 15px under the picture.
            ...common(a, a.style === 'vc_box_shadow_3d' ? 50 : 35),
          }),
        ];
      }
      case 'vc_btn':
      case 'vc_button':
      case 'vc_button2': {
        const link = vcLink(a.link ?? a.url);
        const named = VC_COLORS[a.color ?? 'grey'] ?? VC_COLORS.grey!;
        const custom = a.color === 'custom' || a.style === 'custom';
        const look: Settings =
          a.style === 'outline' || a.style === 'outline-custom'
            ? {
                background_color: 'transparent',
                button_text_color: a.outline_custom_color ?? (a.color ? named : '#ffffff'),
                border_border: 'solid',
                border_width: {
                  unit: 'px',
                  top: '2',
                  right: '2',
                  bottom: '2',
                  left: '2',
                  isLinked: true,
                },
                border_color: a.outline_custom_color ?? (a.color ? named : '#ffffff'),
              }
            : custom
              ? {
                  ...(a.custom_background ? { background_color: a.custom_background } : {}),
                  ...(a.custom_text ? { button_text_color: a.custom_text } : {}),
                }
              : {
                  // WPBakery's own colours: grey when none is chosen.
                  background_color: named,
                  button_text_color:
                    (a.color ?? 'grey') === 'white' || (a.color ?? 'grey') === 'grey'
                      ? '#2a2a2a'
                      : '#ffffff',
                };
        // WPBakery's sizes (padding) and shapes (rounded 5px, square, round).
        const pad = { xs: [6, 10], sm: [9, 15], md: [14, 20], lg: [18, 25] }[a.size ?? 'md'] ?? [
          14, 20,
        ];
        const radius = { square: 0, round: 999, rounded: 5 }[a.shape ?? 'rounded'] ?? 5;
        return [
          widget('button', {
            text: a.title ?? 'Text on the button',
            ...(link ? { link } : {}),
            align:
              a.button_block === 'true'
                ? 'justify'
                : a.align === 'center' || a.align === 'right' || a.align === 'left'
                  ? a.align
                  : '',
            size: { xs: 'xs', sm: 'sm', md: 'md', lg: 'lg' }[a.size ?? ''] ?? 'sm',
            text_padding: {
              unit: 'px',
              top: String(pad[0]),
              right: String(pad[1]),
              bottom: String(pad[0]),
              left: String(pad[1]),
              isLinked: false,
            },
            border_radius: {
              unit: 'px',
              top: String(radius),
              right: String(radius),
              bottom: String(radius),
              left: String(radius),
              isLinked: true,
            },
            ...look,
            ...(a.add_icon === 'true' && a.i_icon_fontawesome
              ? {
                  selected_icon: faIcon(a.i_icon_fontawesome),
                  icon_align: a.i_align === 'right' ? 'right' : 'left',
                  icon_indent: { size: 12, unit: 'px' },
                }
              : {}),
            // WPBakery's buttons have 21.735px under them.
            ...common(a, 22),
          }),
        ];
      }
      case 'vc_gallery':
      case 'vc_images_carousel': {
        // Custom links: one per image, in order (an empty one leaves its image unlinked).
        const links =
          a.onclick === 'custom_link'
            ? vcEncoded(a.custom_links)
                .split(/[,\n]/)
                .map((l) => l.trim())
            : [];
        const newTab = /_blank/.test(a.custom_links_target ?? '') ? 'on' : '';
        const pictures = (a.images ?? '')
          .split(',')
          .map((v, i) => {
            const picture = image(v.trim());
            return picture && links[i]
              ? { ...picture, link: { url: links[i], is_external: newTab } }
              : picture;
          })
          .filter((p): p is Settings => Boolean(p));
        if (!pictures.length) return [];
        // A gallery is a slideshow unless it is a grid (WPBakery's default is a slider).
        const carousel = node.tag === 'vc_images_carousel' || a.type !== 'image_grid';
        const slideshow = node.tag === 'vc_gallery';
        return [
          carousel
            ? widget('image-carousel', {
                carousel: pictures,
                // A gallery's slideshow: one picture at a time, fading by default, every `interval` seconds.
                slides_to_show: String(slideshow ? 1 : Number(a.slides_per_view) || 1),
                ...(a.autoplay === 'yes' || slideshow ? {} : { autoplay: 'no' }),
                ...(slideshow
                  ? { autoplay_speed: (Number(a.interval) || 5) * 1000 }
                  : Number(a.speed) > 0
                    ? { autoplay_speed: Number(a.speed) }
                    : {}),
                ...(a.wrap === 'yes' || slideshow ? {} : { infinite: 'no' }),
                ...(slideshow && (a.type ?? 'flexslider_fade') === 'flexslider_fade'
                  ? { effect: 'fade' }
                  : {}),
                ...(a.hide_pagination_control === 'yes' && a.hide_prev_next_buttons === 'yes'
                  ? { navigation: 'none' }
                  : a.hide_pagination_control === 'yes'
                    ? { navigation: 'arrows' }
                    : a.hide_prev_next_buttons === 'yes'
                      ? { navigation: 'dots' }
                      : {}),
                ...(a.onclick === 'link_image' ? { link_to: 'file' } : {}),
                ...common(a),
              })
            : widget('image-gallery', {
                wp_gallery: pictures,
                gallery_columns: String(Math.min(10, Number(a.columns) || 3)),
                gallery_link: a.onclick === 'link_image' ? 'file' : 'none',
                ...common(a),
              }),
        ];
      }
      case 'vc_separator':
      case 'vc_text_separator':
        return [
          widget('divider', {
            color: a.accent_color ?? VC_COLORS[a.color ?? 'grey'] ?? VC_COLORS.grey,
            ...(['solid', 'double', 'dotted', 'dashed'].includes(a.style ?? '')
              ? { style: a.style }
              : {}),
            weight: { size: Number(a.border_width) || 1, unit: 'px' },
            // WPBakery's separators have no space of their own above and below the line.
            gap: { size: 0, unit: 'px' },
            ...(a.el_width ? { width: { unit: '%', size: Number(a.el_width) } } : {}),
            align:
              a.align === 'align_left' ? 'left' : a.align === 'align_right' ? 'right' : 'center',
            ...(node.tag === 'vc_text_separator' && a.title
              ? { look: 'line_text', text: a.title }
              : {}),
            ...common(a),
          }),
        ];
      case 'vc_empty_space':
        return [
          widget('spacer', {
            space: px(a.height ?? '32px') ?? { size: 32, unit: 'px' },
            ...common(a, 0),
          }),
        ];
      case 'vc_video': {
        const url = a.link ?? '';
        const vimeo = /vimeo\.com/.test(url);
        return url
          ? [
              widget('video', {
                ...(vimeo
                  ? { video_type: 'vimeo', vimeo_url: url }
                  : { video_type: 'youtube', youtube_url: url }),
                // WPBakery's video wrapper keeps 76px under the player.
                ...common(a, 76),
              }),
            ]
          : [];
      }
      case 'vc_gmaps': {
        const frame = vcEncoded(a.link);
        const src =
          /src=["']([^"']+)["']/.exec(frame)?.[1] ?? (/^https?:/.test(frame) ? frame : '');
        // The address: the `q` of the address, the place's name of a `pb` embed, or its coordinates.
        const named = /[?&]q=([^&"]+)/.exec(frame)?.[1] ?? /!2s([^!]+)!/.exec(frame)?.[1];
        const point = /!2d(-?[\d.]+)!3d(-?[\d.]+)/.exec(frame);
        const query = named ?? (point ? `${point[2]},${point[1]}` : undefined);
        const height = { size: Number(a.size) > 0 ? Number(a.size) : 300, unit: 'px' };
        if (query)
          return [
            widget('google_maps', {
              address: decodeURIComponent(query.replace(/\+/g, ' ')),
              height,
              zoom: { size: 15, unit: 'px' },
              // Maps have no space under them.
              ...common(a, 0),
            }),
          ];
        return src
          ? [
              widget('html', {
                html: `<iframe src="${src.replace(/"/g, '&quot;')}" width="100%" height="${height.size}" style="border:0" loading="lazy" allowfullscreen></iframe>`,
                ...common(a),
              }),
            ]
          : [];
      }
      case 'vc_hoverbox': {
        const picture = image(a.image);
        const title = a.primary_title ?? a.hover_title ?? '';
        const color = fontContainer(a.primary_title_font_container).color;
        return [
          widget('image-box', {
            ...(picture ? { image: picture } : {}),
            title_text: title,
            description_text:
              node.content.trim() ||
              (a.hover_title && a.hover_title !== title ? a.hover_title : ''),
            ...(color ? { title_color: color } : {}),
            ...(vcLink(a.hover_btn_link) ? { link: vcLink(a.hover_btn_link) } : {}),
            ...common(a),
          }),
        ];
      }
      case 'vc_raw_html':
        return [widget('html', { html: rawHtml(node.content), ...common(a) })];
      case 'vc_icon': {
        // WPBakery's default icon is Font Awesome's "adjust"; Linecons become the closest.
        const linecon =
          a.type === 'linecons'
            ? LINECONS[/vc_li-([\w-]+)/.exec(a.icon_linecons ?? 'vc_li vc_li-heart')?.[1] ?? '']
            : undefined;
        const value =
          linecon ??
          (a.type && a.type !== 'fontawesome'
            ? 'fa fa-circle'
            : (a.icon_fontawesome ?? 'fa fa-adjust'));
        if (a.type && a.type !== 'fontawesome' && !linecon)
          ctx.warn(
            `A WPBakery icon of the set "${a.type}" became a Font Awesome circle: choose its icon in Fresco.`,
          );
        const link = vcLink(a.link);
        return [
          widget('icon', {
            selected_icon: faIcon(value),
            align: a.align === 'center' || a.align === 'right' ? a.align : 'left',
            primary_color:
              a.color === 'custom'
                ? (a.custom_color ?? '#5472d2')
                : (VC_COLORS[a.color ?? 'blue'] ?? '#5472d2'),
            size: {
              size: { xs: 14, sm: 21, md: 28, lg: 42, xl: 56 }[a.size ?? 'md'] ?? 28,
              unit: 'px',
            },
            // Its background: a filled or outlined circle or square (Fresco's stacked or framed view).
            ...(a.background_style
              ? {
                  view: /outline/.test(a.background_style) ? 'framed' : 'stacked',
                  shape: /rounded(?!-less)/.test(a.background_style) ? 'circle' : 'square',
                  [/outline/.test(a.background_style) ? 'primary_color' : 'secondary_color']:
                    a.background_color === 'custom'
                      ? (a.custom_background_color ?? '#ebebeb')
                      : (VC_COLORS[a.background_color ?? 'grey'] ?? '#ebebeb'),
                }
              : {}),
            ...(link ? { link } : {}),
            ...common(a),
          }),
        ];
      }
      case 'vc_message':
        return [
          widget('alert', {
            alert_type: 'info',
            alert_title: '',
            alert_description: node.content.trim(),
            ...common(a),
          }),
        ];
      case 'vc_tta_tabs':
      case 'vc_tta_tour':
      case 'vc_tta_accordion': {
        const sections = node.children.filter((child) => child.tag === 'vc_tta_section');
        const items = sections.map((section, i) => ({
          _id: id(),
          tab_title: section.attrs.title ?? `${i + 1}`,
          tab_content: htmlOf(section),
        }));
        return [
          widget(node.tag === 'vc_tta_accordion' ? 'accordion' : 'tabs', {
            tabs: items,
            ...common(a),
          }),
        ];
      }
      // ---- Salient's elements -------------------------------------------------------
      case 'divider': {
        // A space of `custom_height`, with a line in its middle (or none).
        const height = Number(a.custom_height) || 25;
        const line = (a.line_type ?? 'No Line').toLowerCase();
        if (line === 'no line' || !line)
          return [widget('spacer', { space: { size: height, unit: 'px' }, ...common(a, 0) })];
        const full = line === 'full width line';
        return [
          widget('divider', {
            color: sColor(a.divider_color) ?? '#dddddd',
            weight: { size: Number(a.line_thickness) || 1, unit: 'px' },
            gap: { size: Math.round(height / 2), unit: 'px' },
            width: full
              ? { unit: '%', size: 100 }
              : { unit: 'px', size: Number(a.custom_line_width) || 20 },
            align:
              a.line_alignment === 'center'
                ? 'center'
                : a.line_alignment === 'right'
                  ? 'right'
                  : 'left',
            ...(a.animate === 'yes' ? entrance('fade in', a.delay) : {}),
            ...common(a, 0),
          }),
        ];
      }
      case 'image_with_animation': {
        const picture = image(a.image_url);
        if (!picture) {
          missingImages++;
          return [];
        }
        const width = /^(\d+)%$/.exec(a.max_width ?? '')?.[1];
        const radius = px(a.border_radius);
        return [
          widget('image', {
            image: picture,
            image_size: 'full',
            align: a.alignment === 'center' || a.alignment === 'right' ? a.alignment : 'left',
            ...(width && width !== '100' ? { width: { unit: '%', size: Number(width) } } : {}),
            ...(radius && radius.size
              ? {
                  image_border_radius: {
                    unit: radius.unit,
                    top: String(radius.size),
                    right: String(radius.size),
                    bottom: String(radius.size),
                    left: String(radius.size),
                    isLinked: true,
                  },
                }
              : {}),
            ...(a.img_link_large === 'yes'
              ? { link_to: 'file', open_lightbox: 'yes' }
              : a.img_link
                ? {
                    link_to: 'custom',
                    link: {
                      url: a.img_link,
                      is_external: a.img_link_target === '_blank' ? 'on' : '',
                    },
                  }
                : {}),
            ...entrance(a.animation, a.delay),
            ...common(a, Number(a.margin_bottom) || 0),
          }),
        ];
      }
      case 'nectar_icon': {
        const value =
          a.icon_family === 'linea'
            ? (lineaIcon(a.icon_linea) ?? 'fa fa-circle')
            : (a.icon_fontawesome ?? 'fa fa-circle');
        if (a.icon_family === 'linea' && !lineaIcon(a.icon_linea))
          ctx.warn(
            `A Salient icon "${a.icon_linea ?? ''}" became a Font Awesome circle: choose its icon in Fresco.`,
          );
        const url = a.url && a.url !== '#' ? a.url : '';
        return [
          widget('icon', {
            // `fa fa-…`: Font Awesome 4's names, read as such (brands included).
            selected_icon: { value, library: 'fa-solid' },
            align: 'left',
            primary_color: sColor(a.icon_color) ?? palette.accent,
            size: { size: Number(a.icon_size) || 50, unit: 'px' },
            ...(px(a.icon_padding) ? { icon_padding: px(a.icon_padding) } : {}),
            ...(url ? { link: { url, is_external: a.open_new_tab === 'true' ? 'on' : '' } } : {}),
            ...common(a, 0),
          }),
        ];
      }
      case 'nectar_video_lightbox': {
        const url = a.video_url ?? '';
        if (!url) return [];
        const youtube = /(?:youtu\.be\/|[?&]v=|embed\/)([\w-]{11})/.exec(url)?.[1];
        const vimeo = /vimeo\.com/.test(url);
        const poster = image(a.image_url);
        const cover =
          poster ??
          (youtube
            ? { id: '', url: `https://img.youtube.com/vi/${youtube}/hqdefault.jpg` }
            : undefined);
        // Salient's play button styles: a round button only (with its text under it); the
        // others show the picture with the play button over it.
        const buttonOnly = /^play_button(_with_text)?$/.test(a.link_style ?? '') && !poster;
        const parts: ElementorNode[] = [
          widget('video', {
            ...(vimeo
              ? { video_type: 'vimeo', vimeo_url: url }
              : { video_type: 'youtube', youtube_url: url }),
            ...(buttonOnly
              ? { fresco_play_button: 'yes' }
              : cover
                ? { show_image_overlay: 'yes', image_overlay: cover, lightbox: 'yes' }
                : {}),
            ...common(a, buttonOnly ? 10 : undefined),
          }),
        ];
        if (a.link_style === 'play_button_with_text' && a.link_text)
          parts.push(
            widget('heading', {
              title: a.link_text,
              header_size: /^h[1-6]$|^p$/.test(a.font_style ?? '') ? a.font_style : 'p',
              ...(buttonOnly ? { align: 'center' } : {}),
            }),
          );
        return parts;
      }
      case 'fancy_box': {
        // Salient's box: a background picture darkened, the text at the top in white and a small
        // spaced-out link at the bottom with an arrow in a circle; as wide as its column and a
        // little less tall (6:5), never under its minimum height.
        const picture = image(a.image_url);
        const text = inner(node.content);
        const link = a.link_url && a.link_url !== '#' ? a.link_url : '';
        const height = Number(a.min_height) || 300;
        const white = 'selector :is(h1,h2,h3,h4,h5,h6,p,li){color:#ffffff}';
        const headings = text ? levelCss(text) : '';
        const pad = (n: number) => ({
          unit: 'px',
          top: String(n),
          right: String(n),
          bottom: String(n),
          left: String(n),
          isLinked: true,
        });
        return [
          {
            id: id(),
            elType: 'section',
            isInner: true,
            settings: {
              height_inner: 'min-height',
              custom_height_inner: { size: height, unit: 'px' },
              column_position: 'stretch',
              ...(picture
                ? {
                    background_background: 'classic',
                    background_image: picture,
                    background_size: 'cover',
                    background_position: 'center center',
                    background_overlay_background: 'classic',
                    background_overlay_color: '#000000',
                    background_overlay_opacity: { size: 0.4, unit: 'px' },
                  }
                : {
                    background_background: 'classic',
                    background_color: sColor(a.color) ?? palette.accent,
                  }),
              color_text: '#ffffff',
              heading_color: '#ffffff',
              custom_css: 'selector{aspect-ratio:6/5}',
              margin: {
                unit: 'px',
                top: '0',
                right: '0',
                bottom: '35',
                left: '0',
                isLinked: false,
              },
            },
            elements: [
              {
                id: id(),
                elType: 'column',
                settings: {
                  _column_size: 100,
                  _inline_size: null,
                  content_position: 'space-between',
                  space_between_widgets: { size: 0, unit: 'px' },
                  padding: pad(30),
                  padding_mobile: pad(20),
                },
                elements: [
                  ...(text
                    ? [
                        widget('text-editor', {
                          editor: text,
                          text_color: '#ffffff',
                          custom_css: `${white}selector :is(h1,h2,h3,h4,h5,h6){margin-top:0}${headings}`,
                        }),
                      ]
                    : []),
                  ...(a.link_text
                    ? [
                        widget('button', {
                          text: a.link_text,
                          ...(link ? { link: { url: link, is_external: '' } } : {}),
                          selected_icon: {
                            value: 'far fa-arrow-alt-circle-right',
                            library: 'fa-regular',
                          },
                          icon_align: 'right',
                          icon_indent: { size: 8, unit: 'px' },
                          background_color: 'transparent',
                          button_text_color: '#ffffff',
                          typography_typography: 'custom',
                          typography_font_size: { size: 11, unit: 'px' },
                          typography_font_weight: '700',
                          typography_letter_spacing: { size: 2, unit: 'px' },
                          typography_text_transform: 'uppercase',
                          text_padding: pad(0),
                          ...common({}, 0),
                        }),
                      ]
                    : []),
                ],
              },
            ],
          },
        ];
      }
      case 'nectar_btn': {
        const color = sColor(a.button_color_2 ?? a.button_color) ?? palette.accent;
        const outline = /see-through/.test(a.button_style ?? '');
        const pad = { small: [10, 18], medium: [15, 28], large: [20, 40], jumbo: [28, 56] }[
          a.size ?? 'medium'
        ] ?? [15, 28];
        const url = a.url && a.url !== '#' ? a.url : '';
        return [
          widget('button', {
            text: a.text ?? '',
            ...(url ? { link: { url, is_external: a.open_new_tab === 'true' ? 'on' : '' } } : {}),
            align: a.alignment === 'center' || a.alignment === 'right' ? a.alignment : '',
            text_padding: {
              unit: 'px',
              top: String(pad[0]),
              right: String(pad[1]),
              bottom: String(pad[0]),
              left: String(pad[1]),
              isLinked: false,
            },
            border_radius: {
              unit: 'px',
              top: '3',
              right: '3',
              bottom: '3',
              left: '3',
              isLinked: true,
            },
            ...(outline
              ? {
                  background_color: 'transparent',
                  button_text_color: color,
                  border_border: 'solid',
                  border_width: {
                    unit: 'px',
                    top: '2',
                    right: '2',
                    bottom: '2',
                    left: '2',
                    isLinked: true,
                  },
                  border_color: color,
                }
              : { background_color: color, button_text_color: '#ffffff' }),
            ...common(a, 15),
          }),
        ];
      }
      case 'fancy-ul': {
        // A list with Salient's icon before each item.
        const items = [...node.content.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) =>
          m[1]!.replace(/<[^>]+>/g, '').trim(),
        );
        if (!items.length) {
          const text = inner(node.content);
          return text ? [widget('text-editor', { editor: text, ...common(a) })] : [];
        }
        const icon = /icon-ok|check/.test(a.icon ?? '')
          ? 'fa fa-check'
          : /^fa /.test(a.icon ?? '')
            ? a.icon!
            : 'fa fa-check';
        return [
          widget('icon-list', {
            icon_list: items.map((text) => ({
              _id: id(),
              text,
              selected_icon: { value: icon, library: 'fa-solid' },
            })),
            icon_color: sColor(a.color) ?? palette.accent,
            ...common(a),
          }),
        ];
      }
      case 'toggles': {
        const items = node.children
          .filter((child) => child.tag === 'toggle')
          .map((child, i) => ({
            _id: id(),
            tab_title: child.attrs.title ?? `${i + 1}`,
            tab_content: inner(htmlOf(child)),
          }));
        // Salient's default toggles: light grey bars, the title small, light and in capitals,
        // a round icon on the left.
        return items.length
          ? [
              widget('toggle', {
                tabs: items,
                selected_icon: { value: 'fa fa-plus-circle', library: 'fa-solid' },
                selected_active_icon: { value: 'fa fa-minus-circle', library: 'fa-solid' },
                icon_align: 'left',
                icon_color: '#888888',
                title_background: '#f4f4f4',
                title_color: '#333333',
                title_typography_typography: 'custom',
                title_typography_font_size: { size: 13, unit: 'px' },
                title_typography_font_weight: '300',
                title_typography_text_transform: 'uppercase',
                title_typography_letter_spacing: { size: 1, unit: 'px' },
                custom_css:
                  'selector .fr-acc__item{border:0;margin-bottom:8px}selector .fr-acc__body{padding:15px 20px}',
                ...common(a),
              }),
            ]
          : [];
      }
      case 'nectar_single_testimonial': {
        const picture = image(a.image);
        return [
          widget('testimonial', {
            testimonial_content: a.quote ?? inner(node.content),
            testimonial_name: a.name ?? '',
            ...(a.subtitle ? { testimonial_job: a.subtitle } : {}),
            ...(picture ? { testimonial_image: picture } : {}),
            // Salient's small modern style: on the left, its quote marks above in the
            // element's color, the quote light and italic, the name small, grey and italic.
            testimonial_alignment: 'left',
            name_text_color: '#888888',
            custom_css: [
              `selector .fr-quote__content::before{content:'\\201D';display:block;margin-bottom:6px;color:${sColor(a.color) ?? palette.accent};font:italic 700 40px/0.8 Georgia,serif}`,
              'selector .fr-quote__content{font-style:italic;font-weight:300}',
              'selector .fr-quote__name{font-style:italic;font-size:13px;font-weight:400}',
            ].join(''),
            ...common(a),
          }),
        ];
      }
      case 'nectar_blog': {
        // The latest posts (Fresco Pro's posts), in columns like Salient's masonry.
        const count = Number(a.posts_per_page) || 6;
        const category = a.category && a.category !== 'all' ? a.category : '';
        if (category)
          ctx.warn(
            `A Salient blog shows the category "${category}": choose it again in the posts element.`,
          );
        return [
          widget('posts', {
            _skin: 'cards',
            cards_columns: /fullwidth|masonry/.test(a.layout ?? '') ? '3' : '2',
            cards_posts_per_page: count,
            cards_meta_data: a.blog_remove_post_date === 'true' ? [] : ['date'],
            cards_show_read_more: '',
            // Salient's look: the category in the accent color, no avatar, the title large,
            // light and in capitals.
            cards_show_avatar: '',
            cards_badge_bg_color: palette.accent,
            cards_badge_color: '#ffffff',
            cards_title_typography_typography: 'custom',
            cards_title_typography_font_size: { size: 22, unit: 'px' },
            cards_title_typography_font_weight: '300',
            cards_title_typography_text_transform: 'uppercase',
            cards_title_typography_line_height: { size: 1.3, unit: 'em' },
            posts_post_type: 'post',
            posts_orderby: a.orderby === 'title' ? 'title' : 'post_date',
            posts_order: a.order === 'ASC' ? 'asc' : 'desc',
            ...(a.enable_pagination === 'true'
              ? {
                  pagination_type: /infinite|load/.test(a.pagination_type ?? '')
                    ? 'load_more_infinite_scroll'
                    : 'numbers',
                }
              : {}),
            ...common(a),
          }),
        ];
      }
      case 'page_submenu': {
        // A bar of links to the page's own sections (their ids).
        const links = node.children
          .filter((child) => child.tag === 'page_link')
          .map((child) => ({ title: child.attrs.title ?? '', url: child.attrs.link_url ?? '' }))
          .filter((l) => l.title && l.url);
        if (!links.length) return [];
        return [
          widget('icon-list', {
            view: 'inline',
            icon_list: links.map((l) => ({
              _id: id(),
              text: l.title,
              link: { url: l.url, is_external: '' },
            })),
            // Salient's submenu links: dark grey, the accent color on hover.
            text_color: sColor(a.link_color) ?? '#333333',
            text_color_hover: palette.accent,
            ...(a.sticky === 'true' ? { sticky: 'top' } : {}),
            ...common(a),
          }),
        ];
      }
      default: {
        // Other plugins' shortcodes (shops, forms…): active plugins may take them on import.
        if (!node.tag.startsWith('vc_') && node.open) {
          const text = `${node.open}${node.content}${node.closed ? `[/${node.tag}]` : ''}`;
          return [widget('shortcode', { shortcode: text, ...common(a) })];
        }
        // Elements without a counterpart (of WPBakery or of a theme): their text stays.
        unknown.set(node.tag, (unknown.get(node.tag) ?? 0) + 1);
        const text = htmlOf(node);
        return text ? [widget('text-editor', { editor: text })] : [];
      }
    }
  };

  /**
   * The element's own classes, with WPBakery's that themes' CSS names: its
   * design class (`vc_custom_123…`) and, for columns, `vc_col-sm-N`.
   */
  const classesOf = (attrs: Record<string, string>, columnWidth?: number) =>
    [
      attrs.el_class ?? '',
      /vc_custom_\d+/.exec(attrs.css ?? '')?.[0] ?? '',
      columnWidth !== undefined
        ? `vc_col-sm-${Math.max(1, Math.round((columnWidth / 100) * 12))}`
        : '',
    ]
      .filter(Boolean)
      .join(' ');

  /** Whether an element's design options give it a background (WPBakery's "has fill"). */
  const filled = (attrs: Record<string, string>) => {
    const r = cssOf(attrs);
    return Boolean(r.background_background);
  };

  /** Whether a row or column was written by Salient (its own attributes). */
  const isSalient = (attrs: Record<string, string>) =>
    'type' in attrs ||
    'top_padding' in attrs ||
    'bg_image' in attrs ||
    'column_padding' in attrs ||
    'text_color' in attrs;

  /**
   * Salient's settings of a row: background picture or color, overlay (a color
   * or a gradient, with its strength), light or dark text, padding above and
   * below (a percentage of the page's width), alignment and id (its submenu's
   * anchors).
   */
  const salientRow = (a: Record<string, string>, inner = false): Settings => {
    const out: Settings = {};
    const picture = image(a.bg_image);
    const color = sColor(a.bg_color);
    if (picture || color) out.background_background = 'classic';
    if (color) out.background_color = color;
    if (picture) {
      out.background_image = picture;
      out.background_size = 'cover';
      out.background_position = a.bg_position || 'center center';
      out.background_repeat = a.bg_repeat || 'no-repeat';
    }
    const overlay = sColor(a.color_overlay);
    const strength = Number(a.overlay_strength);
    if (overlay && (picture || color)) {
      const second = a.enable_gradient === 'true' ? sColor(a.color_overlay_2) : undefined;
      out.background_overlay_background = second ? 'gradient' : 'classic';
      out.background_overlay_color = overlay;
      if (second) {
        out.background_overlay_color_b = second;
        out.background_overlay_gradient_angle = {
          size: a.gradient_direction === 'left_to_right' ? 90 : 180,
          unit: 'deg',
        };
      }
      out.background_overlay_opacity = {
        size: Number.isFinite(strength) && strength > 0 ? strength : 0.3,
        unit: 'px',
      };
    }
    if (a.text_color === 'light') {
      out.color_text = '#ffffff';
      out.heading_color = '#ffffff';
    }
    if (a.text_align === 'center' || a.text_align === 'right') out.text_align = a.text_align;
    const unit = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v) ? `${v}px` : v);
    const top = unit(a.top_padding);
    const bottom = unit(a.bottom_padding);
    // Salient keeps a row's content in its container, with a gutter on the sides (90px on
    // computers, less on tablets and phones). A row with a full width background has the gutter
    // inside it; a row in the container (the default) is as wide as the container, background
    // included, whatever the width of the page.
    const gutter = !inner && a.type === 'full_width_background';
    if (!inner && (a.type ?? 'in_container') === 'in_container')
      out.custom_css =
        'selector{--sl-gutter:90px;width:min(1425px,calc(100% - 2 * var(--sl-gutter)));margin-inline:auto}' +
        '@media (max-width:999px){selector{--sl-gutter:40px}}' +
        '@media (max-width:690px){selector{--sl-gutter:20px}}';
    if (top || bottom || gutter) {
      const at = (reference: number, side: string) =>
        box(top ?? '0', side, bottom ?? '0', side, reference);
      const base = at(1425, gutter ? '90px' : '0');
      if (base) out.padding = base;
      if (gutter || [top, bottom].some((v) => /%$/.test(v ?? ''))) {
        out.padding_tablet = at(1000, gutter ? '40px' : '0');
        out.padding_mobile = at(390, gutter ? '20px' : '0');
      }
    }
    if (a.id) out._element_id = a.id;
    return out;
  };

  /** Salient's column padding (`padding-4-percent` on some sides) and centered text. */
  const salientColumn = (a: Record<string, string>, share: number): Settings => {
    const out: Settings = {};
    const percent = /^padding-(\d+)-percent$/.exec(a.column_padding ?? '')?.[1];
    if (percent) {
      const v = `${percent}%`;
      const where = a.column_padding_position ?? 'all';
      const sides = {
        all: [v, v, v, v],
        top: [v, '0', '0', '0'],
        right: ['0', v, '0', '0'],
        left: ['0', '0', '0', v],
        bottom: ['0', '0', v, '0'],
        'left-right': ['0', v, '0', v],
        'top-bottom': [v, '0', v, '0'],
      }[where] ?? [v, v, v, v];
      const padding = box(sides[0], sides[1], sides[2], sides[3], 1425 * share);
      if (padding) out.padding = padding;
      const mobile = box(sides[0], sides[1], sides[2], sides[3], 390);
      if (mobile) out.padding_mobile = mobile;
    }
    if (a.centered_text === 'true') out.text_align = 'center';
    if (a.enable_animation === 'true') Object.assign(out, entrance(a.animation, a.delay));
    const color = sColor(a.background_color);
    if (color) {
      out.background_background = 'classic';
      out.background_color = color;
    }
    return out;
  };

  /**
   * A column. WPBakery's columns have 15px on each side, and their row 15px
   * less on each side: the content of the first and last columns lines up
   * with the page's. In Fresco the row is the page's width, so those two
   * have no padding on that side (on phones, where columns stack, they have
   * both). Rows with a background (and columns with one) add 35px above the
   * content, for the 35px under the last element.
   */
  const column = (
    node: WpBakeryNode,
    place: { first: boolean; last: boolean; spacing: 'edges' | 'gutters' | 'none'; fill: boolean },
  ): ElementorNode => {
    const size = offsetWidth(node.attrs.offset, 'lg') ?? fraction(node.attrs.width);
    const tablet = offsetWidth(node.attrs.offset, 'md') ?? offsetWidth(node.attrs.offset, 'sm');
    const mobile = offsetWidth(node.attrs.offset, 'xs');
    const round = (n: number) => Math.round(n * 1000) / 1000;
    const gutter = place.spacing === 'none' ? '0' : '15px';
    const top = place.fill || filled(node.attrs) ? '35px' : '0';
    const own = cssOf(
      node.attrs,
      '',
      false,
      {
        padding: [
          top,
          place.spacing === 'edges' && place.last ? '0' : gutter,
          '0',
          place.spacing === 'edges' && place.first ? '0' : gutter,
        ],
      },
      size / 100,
    );
    const phone = place.spacing === 'edges' && (place.first || place.last);
    return {
      id: id(),
      elType: 'column',
      settings: {
        _column_size: Math.round(size),
        _inline_size: size === 100 ? null : round(size),
        ...(tablet !== undefined ? { _inline_size_tablet: round(tablet) } : {}),
        ...(mobile !== undefined ? { _inline_size_mobile: round(mobile) } : {}),
        space_between_widgets: { size: 0, unit: 'px' },
        ...own,
        ...(isSalient(node.attrs) ? salientColumn(node.attrs, size / 100) : {}),
        ...(phone && !own.padding_mobile && !/padding/.test(JSON.stringify(cssOf(node.attrs)))
          ? {
              padding_mobile: {
                unit: 'px',
                top: String(parseFloat(top)),
                right: '15',
                bottom: '0',
                left: '15',
                isLinked: false,
              },
            }
          : {}),
        ...(node.attrs.el_id ? { _element_id: node.attrs.el_id } : {}),
        ...(classesOf(node.attrs, size) ? { css_classes: classesOf(node.attrs, size) } : {}),
        // `vc_hidden-lg/md/sm/xs`: hidden on that device.
        ...(/vc_hidden-(lg|md)\b/.test(node.attrs.offset ?? '')
          ? { hide_desktop: 'hidden-desktop' }
          : {}),
        ...(/vc_hidden-sm\b/.test(node.attrs.offset ?? '') ? { hide_tablet: 'hidden-tablet' } : {}),
        ...(/vc_hidden-xs\b/.test(node.attrs.offset ?? '') ? { hide_mobile: 'hidden-mobile' } : {}),
      },
      elements: [
        ...(node.content.trim()
          ? [widget('text-editor', { editor: vcAutop(node.content), ...common({}) })]
          : []),
        ...node.children.flatMap(element),
      ],
    };
  };

  const row = (node: WpBakeryNode, afterFill = false): ElementorNode => {
    const a = node.attrs;
    const inner = node.tag === 'vc_row_inner';
    const columns = node.children.filter((c) => /^vc_column(_inner)?$/.test(c.tag));
    const others = node.children.filter((c) => !/^vc_column(_inner)?$/.test(c.tag));
    const stretched =
      a.type === 'full_width_background' ||
      a.type === 'full_width_content' ||
      a.full_width === 'stretch_row' ||
      a.full_width === 'stretch_row_content' ||
      a.full_width === 'stretch_row_content_no_spaces';
    const spacing =
      a.full_width === 'stretch_row_content_no_spaces'
        ? 'none'
        : a.full_width === 'stretch_row_content'
          ? 'gutters'
          : 'edges';
    // Salient's rows set their own padding: no WPBakery "has fill" space.
    const fill =
      !isSalient(a) &&
      (filled(a) || Boolean(a.parallax_image) || a.video_bg === 'yes' || afterFill);
    // More columns than a line holds: WPBakery's floats go on the next line.
    const total = columns.reduce(
      (sum, c) => sum + (offsetWidth(c.attrs.offset, 'lg') ?? fraction(c.attrs.width)),
      0,
    );
    const list = columns.length
      ? columns
      : [{ tag: 'vc_column', attrs: {}, children: others, content: node.content }];
    return {
      id: id(),
      elType: 'section',
      ...(inner ? { isInner: true } : {}),
      settings: {
        ...(stretched ? { stretch_section: 'section-stretched' } : {}),
        ...(total > 100.1 ? { flex_wrap: 'wrap' } : {}),
        layout:
          a.full_width === 'stretch_row_content' || a.full_width === 'stretch_row_content_no_spaces'
            ? 'full_width'
            : 'boxed',
        ...(a.full_height === 'yes' ? { height: 'full' } : {}),
        ...(a.full_height === 'yes'
          ? {
              column_position:
                a.columns_placement === 'top'
                  ? 'top'
                  : a.columns_placement === 'bottom'
                    ? 'bottom'
                    : a.columns_placement === 'stretch'
                      ? 'stretch'
                      : 'middle',
            }
          : {}),
        ...(a.content_placement === 'middle'
          ? { content_position: 'middle' }
          : a.content_placement === 'bottom'
            ? { content_position: 'bottom' }
            : {}),
        ...(a.parallax ? { background_attachment: 'fixed' } : {}),
        ...(a.parallax_image
          ? {
              background_background: 'classic',
              background_image: image(a.parallax_image),
              background_size: 'cover',
            }
          : {}),
        ...(a.video_bg === 'yes' && a.video_bg_url
          ? { background_background: 'video', background_video_link: a.video_bg_url }
          : {}),
        ...(isSalient(a) ? salientRow(a, inner) : {}),
        ...cssOf(a),
        ...(a.el_id ? { _element_id: a.el_id } : {}),
        ...(a.el_class ? { css_classes: a.el_class } : {}),
      },
      elements: list.map((c, i) =>
        column(c, { first: i === 0, last: i === list.length - 1, spacing, fill }),
      ),
    };
  };

  // Columns outside a row (WPBakery shows them as one) share a row.
  const elements: ElementorNode[] = [];
  let loose: WpBakeryNode[] = [];
  // The row after one with a background has 35px above its content too (WPBakery's CSS).
  let previousFilled = false;
  const add = (node: WpBakeryNode) => {
    elements.push(row(node, previousFilled));
    previousFilled = filled(node.attrs) || Boolean(node.attrs.parallax_image);
  };
  const flush = () => {
    if (loose.length) add({ tag: 'vc_row', attrs: {}, children: loose, content: '' });
    loose = [];
  };
  for (const node of tree) {
    if (node.tag === 'vc_column') {
      loose.push(node);
      continue;
    }
    flush();
    if (/^vc_(row|section)$/.test(node.tag)) add(node);
    else {
      elements.push(...element(node));
      previousFilled = false;
    }
  }
  flush();
  if (missingImages)
    ctx.warn(
      `${missingImages} WPBakery image(s) have no picture in the export: their space was kept.`,
    );
  for (const [tag, n] of unknown) {
    ctx.warn(
      `${n} WPBakery element(s) "${tag}" have no Fresco counterpart yet: their text, if any, was kept.`,
    );
  }
  return elementorToFresco(JSON.stringify(elements), ctx);
}
