/**
 * Rich text of Fresco widgets (Text, Tabs, Accordion…) is HTML written in the
 * editor. Before it reaches a page it goes through this allowlist: known
 * tags and attributes only, safe link addresses, no scripts, styles or event
 * handlers. The same code runs in the editor and on the server.
 */
import { Parser } from 'htmlparser2';
import { iconShape } from './icons.js';

const TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'code',
  'pre',
  'kbd',
  'a',
  'ul',
  'ol',
  'li',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'span',
  'div',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'figure',
  'figcaption',
  'img',
]);

const VOID = new Set(['br', 'hr', 'img']);

/** Attributes allowed on every tag, plus some per tag. */
const COMMON = new Set(['class', 'id', 'dir', 'lang', 'title']);
const BY_TAG: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  ol: new Set(['start', 'reversed', 'type']),
  ul: new Set(['type']),
  li: new Set(['value', 'type']),
};

/** List markers (Fresco 2.12): `<ol type>`, `<ul type>` and `<li type>` values. */
const LIST_TYPE = /^(1|a|A|i|I|disc|circle|square|none)$/;

const SAFE_URL = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#|\?)/i;
const SAFE_SRC = /^(https?:\/\/|\/(?!\/))/i;

const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (text: string) => escapeText(text).replace(/"/g, '&quot;');

/** Inline styles kept from pasted or imported text: alignment, colors and fonts only. */
const STYLE_RULES: Record<string, RegExp> = {
  'text-align': /^(left|right|center|justify|start|end)$/,
  color: /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\)|[a-z]{3,20})$/i,
  'background-color': /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\)|[a-z]{3,20})$/i,
  'font-weight': /^(normal|bold|[1-9]00)$/,
  'font-style': /^(normal|italic)$/,
  'text-decoration': /^(none|underline|line-through)$/,
  // Fresco 2.11: a family and size chosen in the text (imported pages, e.g. Divi's).
  'font-family': /^[\w\s,'"-]{1,100}$/,
  'font-size': /^\d{1,3}(\.\d{1,3})?(px|em|rem|%|pt|vw)$/,
};

const LENGTH = /^(0|auto|-?\d{1,4}(\.\d{1,3})?(px|em|rem|%|vw))$/;
const COLOR_VALUE = STYLE_RULES.color!;

/** The marker of a list (Fresco 2.12): `list-style-type`, its position, or both. */
const LIST_STYLE_TYPE =
  /^(none|disc|circle|square|decimal|decimal-leading-zero|lower-roman|upper-roman|lower-greek|lower-alpha|upper-alpha|lower-latin|upper-latin|armenian|georgian|disclosure-open|disclosure-closed)$/;
const LIST_RULES: Record<string, RegExp> = {
  'list-style-type': LIST_STYLE_TYPE,
  'list-style-position': /^(inside|outside)$/,
  'list-style':
    /^(none|disc|circle|square|decimal|decimal-leading-zero|lower-roman|upper-roman|lower-greek|lower-alpha|upper-alpha|lower-latin|upper-latin|armenian|georgian|disclosure-open|disclosure-closed)(\s+(inside|outside))?$|^(inside|outside)(\s+(none|disc|circle|square|decimal|lower-roman|upper-roman|lower-alpha|upper-alpha|lower-latin|upper-latin))?$/,
};

/**
 * Rules (Fresco 2.11.2) only some tags keep: the size, spacing and color of a
 * rule (`<hr>`); the markers of lists (2.12).
 */
const TAG_STYLE_RULES: Record<string, Record<string, RegExp>> = {
  ul: LIST_RULES,
  ol: LIST_RULES,
  li: LIST_RULES,
  hr: {
    width: LENGTH,
    'max-width': LENGTH,
    height: LENGTH,
    margin:
      /^(0|auto|-?\d{1,4}(\.\d{1,3})?(px|em|rem|%|vw))(\s+(0|auto|-?\d{1,4}(\.\d{1,3})?(px|em|rem|%|vw))){0,3}$/,
    'margin-top': LENGTH,
    'margin-bottom': LENGTH,
    'margin-left': LENGTH,
    'margin-right': LENGTH,
    'border-color': COLOR_VALUE,
    'border-style': /^(none|solid|dashed|dotted|double)$/,
    'border-width': /^(0|\d{1,2}(\.\d{1,2})?px)$/,
  },
};

export function safeStyle(value: string, tag = ''): string | null {
  const own = TAG_STYLE_RULES[tag];
  const kept: string[] = [];
  for (const declaration of value.split(';')) {
    const at = declaration.indexOf(':');
    if (at === -1) continue;
    const prop = declaration.slice(0, at).trim().toLowerCase();
    const val = declaration.slice(at + 1).trim();
    if (STYLE_RULES[prop]?.test(val) || own?.[prop]?.test(val)) kept.push(`${prop}: ${val}`);
  }
  return kept.length ? kept.join('; ') : null;
}

function attribute(tag: string, name: string, value: string): string | null {
  const key = name.toLowerCase();
  if (key === 'style') {
    const style = safeStyle(value, tag);
    return style ? `style="${escapeAttr(style)}"` : null;
  }
  if (!COMMON.has(key) && !BY_TAG[tag]?.has(key)) return null;
  if (key === 'href' && !SAFE_URL.test(value.trim())) return null;
  if (key === 'src' && !SAFE_SRC.test(value.trim())) return null;
  if (key === 'target' && value !== '_blank') return null;
  if (key === 'type' && !LIST_TYPE.test(value.trim())) return null;
  if (key === 'value' && !/^-?\d{1,6}$/.test(value.trim())) return null;
  if (key === 'class' && !/^[\w\s-]{0,200}$/.test(value)) return null;
  if (key === 'id' && !/^[A-Za-z][\w-]{0,63}$/.test(value)) return null;
  return `${key}="${escapeAttr(value)}"`;
}

/** Font Awesome 4 brand names whose glyph is another name today (`facebook` was the plain "f"). */
const FA4_BRANDS: Record<string, string> = {
  facebook: 'facebook-f',
  linkedin: 'linkedin-in',
  pinterest: 'pinterest-p',
  'google-plus': 'google-plus-g',
};

/**
 * Font Awesome classes (`fa fa-heart`, `fas fa-heart`, `fa-solid fa-heart`,
 * `fa-heart-o`, `fab fa-facebook`) → the inline SVG of Fresco's icon of that
 * name, or null when there is none (or the icons are not loaded yet). Sites
 * converted from WordPress keep their icons without loading the icon font.
 */
export function fontAwesomeSvg(classes: string): string | null {
  const list = classes.trim().split(/\s+/);
  if (!list.some((c) => /^(fa[srb]?|fa-(solid|regular|brands))$/.test(c))) return null;
  const name = list.find(
    (c) =>
      /^fa-[a-z0-9-]+$/.test(c) &&
      !/^fa-(solid|regular|brands|light|thin|duotone|fw|lg|xs|sm|[1-9]0?x|spin|pulse|border|pull-left|pull-right|li|ul|inverse|stack|stack-[12]x|rotate-\d+|flip-\w+)$/.test(
        c,
      ),
  );
  if (!name) return null;
  let base = name.slice(3);
  const style =
    list.includes('fab') || list.includes('fa-brands')
      ? 'brands'
      : list.includes('far') || list.includes('fa-regular')
        ? 'regular'
        : list.includes('fas') || list.includes('fa-solid')
          ? 'solid'
          : null;
  // Font Awesome 4 `-o`: the outlined icon, the regular style today.
  let sets: string[];
  if (!style && base.endsWith('-o')) {
    base = base.slice(0, -2);
    sets = ['regular', 'solid'];
  } else if (style) {
    sets = [style, 'solid', 'regular', 'brands'];
  } else {
    sets = ['solid', 'brands', 'regular'];
    if (FA4_BRANDS[base]) base = FA4_BRANDS[base]!;
  }
  for (const set of sets) {
    const shape = iconShape({ set, name: base });
    if (!shape) continue;
    const [width, height, path] = shape;
    return `<svg class="fr-icon" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><path fill="currentColor" d="${escapeAttr(path)}"/></svg>`;
  }
  return null;
}

const FA_SIZES: Record<string, string> = {
  'fa-lg': '1.33em',
  'fa-2x': '2em',
  'fa-3x': '3em',
  'fa-4x': '4em',
  'fa-5x': '5em',
};

/** Allowed HTML only; text is escaped, the rest is dropped (its text kept). */
export function sanitizeRich(html: unknown): string {
  if (typeof html !== 'string' || !html) return '';
  let out = '';
  const open: string[] = [];
  // Inside <script>, <style> and similar, nothing is kept, not even the text.
  let skipping = 0;
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        const tag = name.toLowerCase();
        if (
          [
            'script',
            'style',
            'iframe',
            'object',
            'embed',
            'template',
            'noscript',
            'textarea',
            'select',
            'svg',
            'math',
          ].includes(tag)
        ) {
          skipping++;
          return;
        }
        if (skipping || !TAGS.has(tag)) return;
        // A Font Awesome icon: drawn inline (its classes kept, so that editing keeps it).
        if (tag === 'i' && attrs.class && /^[\w\s-]{0,200}$/.test(attrs.class)) {
          const svg = fontAwesomeSvg(attrs.class);
          if (svg) {
            const size = attrs.class
              .split(/\s+/)
              .map((c) => FA_SIZES[c])
              .find(Boolean);
            const classes = /\bfr-fa\b/.test(attrs.class) ? attrs.class : `${attrs.class} fr-fa`;
            out += `<i class="${escapeAttr(classes)}" aria-hidden="true"${size ? ` style="font-size:${size}"` : ''}>${svg}`;
            open.push('i');
            return;
          }
        }
        const list = Object.entries(attrs)
          .map(([k, v]) => attribute(tag, k, v))
          .filter((a): a is string => a !== null);
        if (tag === 'a' && attrs.target === '_blank' && !list.some((a) => a.startsWith('rel='))) {
          list.push('rel="noopener"');
        }
        out += `<${tag}${list.length ? ` ${list.join(' ')}` : ''}>`;
        if (!VOID.has(tag)) open.push(tag);
      },
      ontext(text) {
        if (!skipping) out += escapeText(text);
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (
          [
            'script',
            'style',
            'iframe',
            'object',
            'embed',
            'template',
            'noscript',
            'textarea',
            'select',
            'svg',
            'math',
          ].includes(tag)
        ) {
          skipping = Math.max(0, skipping - 1);
          return;
        }
        if (skipping || !TAGS.has(tag) || VOID.has(tag)) return;
        const at = open.lastIndexOf(tag);
        if (at === -1) return;
        // Close what was left open inside it.
        while (open.length > at) out += `</${open.pop()!}>`;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();
  while (open.length) out += `</${open.pop()!}>`;
  return out;
}

/** Plain text: no markup at all (titles, labels). */
export function plainText(value: unknown): string {
  return typeof value === 'string'
    ? value
    : value === undefined || value === null
      ? ''
      : String(value);
}
