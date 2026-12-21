/**
 * Salient (a WPBakery theme): its options (`salient_redux`, the Redux
 * framework's option) and its named colors. Pages built with Salient are
 * WPBakery layouts with Salient's own elements (`nectar_*`, `divider`,
 * `fancy_box`…), converted in wpbakery.ts with the palette read here. The
 * option names are a data format: they appear here only to be read.
 */

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
const hex = (v: unknown): string | undefined => {
  const s = str(v);
  return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) ? s.toLowerCase() : undefined;
};

/** Salient's own colors, when the options do not set them. */
const DEFAULTS = {
  accent: '#3452ff',
  extra1: '#ff1053',
  extra2: '#2ac4ea',
  extra3: '#333333',
};

export interface SalientPalette {
  accent: string;
  extra1: string;
  extra2: string;
  extra3: string;
}

/**
 * Salient's options in a file or value: `salient_redux` itself (as `wp option get`
 * gives it), or an object holding it. Null when it is not Salient's.
 */
export function salientOptions(data: unknown): Rec | null {
  const looksLike = (o: Rec) =>
    'accent-color' in o &&
    ['extra-color-1', 'header_layout', 'theme-skin', 'button-styling'].some((k) => k in o);
  const seen = new Set<unknown>();
  const visit = (o: unknown, depth: number): Rec | null => {
    if (depth > 3 || !isRec(o) || seen.has(o)) return null;
    seen.add(o);
    if (looksLike(o)) return o;
    for (const key of ['salient_redux', 'options', 'data']) {
      const found = visit(o[key], depth + 1);
      if (found) return found;
    }
    return null;
  };
  return visit(data, 0);
}

/** The four named colors of Salient's options (its defaults where not set). */
export function salientPalette(options: Rec | null | undefined): SalientPalette {
  const o = options ?? {};
  return {
    accent: hex(o['accent-color']) ?? DEFAULTS.accent,
    extra1: hex(o['extra-color-1']) ?? DEFAULTS.extra1,
    extra2: hex(o['extra-color-2']) ?? DEFAULTS.extra2,
    extra3: hex(o['extra-color-3']) ?? DEFAULTS.extra3,
  };
}

/**
 * A color as Salient's elements write it: a palette name (`accent-color`,
 * `Extra-Color-2`, `Default-Accent-Color`), a plain name or a hex value.
 */
export function salientColor(
  value: string | undefined,
  palette: SalientPalette,
): string | undefined {
  const v = (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^default-/, '');
  if (!v || v === 'default' || v === 'inherit') return undefined;
  if (v === 'accent-color' || v === 'accent') return palette.accent;
  const extra = /^extra-color-([123])$/.exec(v);
  if (extra) return palette[`extra${extra[1]}` as 'extra1' | 'extra2' | 'extra3'];
  if (v === 'white') return '#ffffff';
  if (v === 'black') return '#000000';
  return hex(v);
}

/** Linea icons (Salient's line icons) → their closest Font Awesome icons (FA4 names). */
const LINEA: Record<string, string> = {
  'arrows-compress': 'compress',
  'arrows-expand': 'expand',
  'arrows-right': 'arrow-right',
  'arrows-left': 'arrow-left',
  'basic-heart': 'heart-o',
  'basic-lightbulb': 'lightbulb-o',
  'basic-star': 'star-o',
  'basic-mail': 'envelope-o',
  'basic-mail-open': 'envelope-open-o',
  'basic-globe': 'globe',
  'basic-home': 'home',
  'basic-gear': 'cog',
  'basic-clock': 'clock-o',
  'basic-calendar': 'calendar',
  'basic-headset': 'headphones',
  'basic-world': 'globe',
  'basic-target': 'bullseye',
  'basic-paperplane': 'paper-plane-o',
  'basic-picture': 'picture-o',
  'basic-pencil-ruler': 'pencil',
  'basic-magnifier': 'search',
  'basic-map': 'map-o',
  'basic-geolocalize-01': 'map-marker',
  'basic-smartphone': 'mobile',
  'basic-laptop': 'laptop',
  'basic-display': 'desktop',
  'basic-lock': 'lock',
  'basic-key': 'key',
  'basic-share': 'share-alt',
  'basic-todo': 'list',
  'basic-signs': 'map-signs',
  'basic-sheet-txt': 'file-text-o',
  'basic-book': 'book',
  'basic-flag1': 'flag-o',
  'ecommerce-cart': 'shopping-cart',
  'ecommerce-bag': 'shopping-bag',
  'ecommerce-money': 'money',
  'ecommerce-graph1': 'line-chart',
  'music-play-button': 'play-circle-o',
  'software-pen': 'pencil',
  'software-layers2': 'clone',
  'weather-sun': 'sun-o',
};

/**
 * A Linea icon class (`icon-basic-heart`) → a Font Awesome 4 class (`fa fa-heart-o`),
 * or null when it has no counterpart.
 */
export function lineaIcon(value: string | undefined): string | null {
  const name = /icon-([\w-]+)/.exec(value ?? '')?.[1];
  const fa = name ? LINEA[name] : undefined;
  return fa ? `fa fa-${fa}` : null;
}

/** Salient's typography option: family, weight, size, line height, transform. */
function font(options: Rec, key: string) {
  const t = isRec(options[key]) ? options[key] : {};
  const size = Number.parseFloat(str(t['font-size']));
  const line = Number.parseFloat(str(t['line-height']));
  const weight = str(t['font-weight']);
  return {
    family: str(t['font-family']),
    weight: /^\d{3}$/.test(weight) ? weight : '',
    size: Number.isFinite(size) && size > 0 ? size : null,
    // Salient writes line heights in pixels: Fresco's kit keeps them as a ratio.
    line:
      Number.isFinite(line) && line > 0 && Number.isFinite(size) && size > 0
        ? Math.round((line / size) * 100) / 100
        : null,
    transform: str(t['text-transform']),
    style: str(t['font-style']),
  };
}

/**
 * Salient's options as Fresco's kit: the four named colors as global colors,
 * the fonts of the body and of the headings, the width of the content.
 * `fonts` is told each family the kit uses (to load it).
 */
export function salientKit(options: Rec | null, fonts: (family: string) => void): Rec {
  const o = options ?? {};
  const palette = salientPalette(o);
  const body = font(o, 'body_font_family');
  const bodyFamily = body.family || 'Open Sans';
  const headings = [1, 2, 3, 4, 5, 6].map((n) => font(o, `h${n}_font_family`));
  const headingFamily = headings.find((h) => h.family)?.family || bodyFamily;
  fonts(bodyFamily);
  if (headingFamily !== bodyFamily) fonts(headingFamily);
  const headingWeight = headings.find((h) => h.weight)?.weight || '600';
  const px = (size: number) => ({ size: Math.round(size), unit: 'px' });
  const texts: Rec = {
    body: {
      family: bodyFamily,
      ...(body.weight ? { weight: body.weight } : {}),
      size: px(body.size ?? 14),
      line: { size: body.line ?? 1.8, unit: 'em' },
      color: 'var(--fr-c-text)',
    },
  };
  const defaultSizes = [54, 42, 24, 18, 16, 14];
  headings.forEach((h, i) => {
    texts[`h${i + 1}`] = {
      family: h.family || headingFamily,
      weight: h.weight || headingWeight,
      size: px(h.size ?? defaultSizes[i]!),
      ...(h.line ? { line: { size: h.line, unit: 'em' } } : {}),
      transform: h.transform === 'uppercase' ? 'uppercase' : 'none',
      ...(h.style === 'italic' ? { style: 'italic' } : {}),
      color: 'var(--fr-c-primary)',
    };
  });
  const width = Number.parseFloat(str(o.max_container_width));
  return {
    colors: [
      { id: 'primary', title: 'Headings', value: '#000000' },
      { id: 'secondary', title: 'Extra color 3', value: palette.extra3 },
      { id: 'text', title: 'Text', value: '#676767' },
      { id: 'accent', title: 'Accent', value: palette.accent },
      { id: 'extra-color-1', title: 'Extra color 1', value: palette.extra1 },
      { id: 'extra-color-2', title: 'Extra color 2', value: palette.extra2 },
      { id: 'extra-color-3', title: 'Extra color 3', value: palette.extra3 },
    ],
    fonts: [
      { id: 'primary', title: 'Headings', family: headingFamily, weight: headingWeight },
      { id: 'secondary', title: 'Secondary', family: bodyFamily, weight: '400' },
      { id: 'text', title: 'Body', family: bodyFamily, weight: body.weight || '400' },
      { id: 'accent', title: 'Accent', family: bodyFamily, weight: '600' },
    ],
    containerWidth: {
      size: Number.isFinite(width) && width >= 600 && width <= 2400 ? Math.round(width) : 1425,
      unit: 'px',
    },
    breakpoints: { tablet: 1000, mobile: 690 },
    style: {
      text: 'var(--fr-c-text)',
      link: palette.accent,
      background: hex(o['overall-bg-color']) ?? '#ffffff',
    },
    theme: { texts },
  };
}

/** Each heading level's own family, weight and case (`h1`…`h6`), as Salient sets them. */
export type SalientHeadings = Record<
  string,
  { family?: string; weight?: string; transform?: string }
>;

export function salientHeadings(options: Rec | null | undefined): SalientHeadings {
  const o = options ?? {};
  const out: SalientHeadings = {};
  for (let n = 1; n <= 6; n++) {
    const f = font(o, `h${n}_font_family`);
    if (!f.family && !f.weight && !f.transform) continue;
    out[`h${n}`] = {
      ...(f.family ? { family: f.family } : {}),
      ...(f.weight ? { weight: f.weight } : {}),
      transform: f.transform === 'uppercase' ? 'uppercase' : 'none',
    };
  }
  return out;
}
