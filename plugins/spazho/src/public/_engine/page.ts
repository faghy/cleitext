/**
 * Pages read in the scene (0.4.0): a page's title and text laid out on the
 * surface of an object (a calendar's sheet, a folder's page, a monitor), page
 * by page, and the picture the surface shows while closed (the title).
 * Drawn on a canvas, then used as the surface's texture.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */

/** A run of a paragraph: bold, or a link. */
export interface Run {
  text: string;
  bold?: boolean;
  href?: string;
}
/** A heading, paragraph or list item. */
export interface Para {
  kind: 'h' | 'p' | 'li';
  runs: Run[];
}

export interface Colours {
  accent: string;
  warm: string;
  background: string;
}

interface Word {
  text: string;
  x: number;
  bold: boolean;
  link: boolean;
}
interface Line {
  words: Word[];
  kind: 'h' | 'p' | 'li' | 'title';
  /** First line of a list item: it gets the bullet. */
  bullet?: boolean;
  size: number;
  /** Space before the line. */
  before: number;
}
export interface Layout {
  width: number;
  height: number;
  style: 'paper' | 'screen';
  title: string;
  pages: Line[][];
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const font = (size: number, bold: boolean) =>
  `${bold ? '700 ' : '400 '}${Math.round(size)}px ${FONT}`;

/** The canvas size for a surface of this shape: about 1400 px on its long side, at most 2048. */
function sizeFor(aspect: number) {
  let height = 1400;
  let width = Math.round(height * aspect);
  if (width > 2048) {
    width = 2048;
    height = Math.round(width / aspect);
  }
  return { width, height };
}

function measurer() {
  const c = document.createElement('canvas').getContext('2d')!;
  return (text: string, size: number, bold: boolean) => {
    c.font = font(size, bold);
    return c.measureText(text).width;
  };
}

/** The page's lines, cut into pages that fit the surface. */
export function layoutPage(
  title: string,
  body: Para[],
  aspect: number,
  style: 'paper' | 'screen',
): Layout {
  const { width, height } = sizeFor(aspect);
  const unit = Math.min(height, width * 1.25);
  const margin = Math.round(width * 0.07);
  const top = Math.round(height * 0.07);
  const bottom = Math.round(height * 0.08);
  const text = unit * 0.027;
  const measure = measurer();
  const lines: Line[] = [];

  const wrap = (
    runs: Run[],
    kind: Line['kind'],
    size: number,
    boldAll: boolean,
    indent: number,
    before: number,
  ) => {
    const space = measure(' ', size, false);
    const max = width - margin * 2 - indent;
    let line: Line = { words: [], kind, size, before, bullet: kind === 'li' };
    let x = 0;
    // A run that starts right after the previous one, with no space between
    // (a comma after a link, «:» after bold), is glued to it.
    let gap = true;
    for (const run of runs) {
      const bold = boldAll || Boolean(run.bold);
      const pieces = run.text.split(/\s+/).filter(Boolean);
      pieces.forEach((piece, i) => {
        const w = measure(piece, size, bold);
        const glued = i === 0 && !gap && !/^\s/.test(run.text) && x > 0;
        if (glued) x -= space;
        if (x > 0 && x + w > max && !glued) {
          lines.push(line);
          line = { words: [], kind, size, before: 0 };
          x = 0;
        }
        line.words.push({ text: piece, x: indent + x, bold, link: Boolean(run.href) });
        x += w + space;
      });
      if (pieces.length) gap = /\s$/.test(run.text);
    }
    if (line.words.length) lines.push(line);
  };

  wrap([{ text: title }], 'title', unit * 0.05, true, 0, 0);
  let previous: Para['kind'] | null = null;
  for (const para of body) {
    if (para.kind === 'h') wrap(para.runs, 'h', text * 1.3, true, 0, text * 1.1);
    else if (para.kind === 'li')
      wrap(para.runs, 'li', text, false, text * 1.3, previous === 'li' ? text * 0.35 : text * 0.7);
    else wrap(para.runs, 'p', text, false, 0, text * 0.8);
    previous = para.kind;
  }

  // Pages: lines while they fit; a heading never ends a page.
  const pages: Line[][] = [];
  const room = height - top - bottom;
  let page: Line[] = [];
  let used = 0;
  const heightOf = (l: Line, first: boolean) => (first ? 0 : l.before) + l.size * 1.42;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const h = heightOf(l, page.length === 0);
    const next = lines[i + 1];
    const keep = l.kind === 'h' && next ? heightOf(next, false) : 0;
    if (page.length && used + h + keep > room) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(l);
    used += heightOf(l, page.length === 1);
  }
  if (page.length) pages.push(page);
  return { width, height, style, title, pages };
}

function base(width: number, height: number, style: 'paper' | 'screen', c: Colours) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  if (style === 'paper') {
    g.fillStyle = '#fbfaf5';
    g.fillRect(0, 0, width, height);
    // the paper's grain, very light
    g.fillStyle = 'rgba(120, 110, 90, 0.035)';
    for (let y = 0; y < height; y += 6) g.fillRect(0, y, width, 1);
  } else {
    const grad = g.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, mix(c.accent, c.background, 0.35));
    grad.addColorStop(1, mix(c.accent, c.background, 0.12));
    g.fillStyle = grad;
    g.fillRect(0, 0, width, height);
  }
  return { canvas, g };
}

/** One page of the layout, as a picture. */
export function pagePicture(layout: Layout, index: number, c: Colours): HTMLCanvasElement {
  const { width, height, style } = layout;
  const { canvas, g } = base(width, height, style, c);
  const ink = style === 'paper' ? '#1c2224' : '#f2f5f4';
  const soft = style === 'paper' ? '#4a5254' : '#d3dcda';
  const strong =
    style === 'paper' ? mix(c.accent, '#000000', 0.62) : mix(c.accent, '#ffffff', 0.45);
  const margin = Math.round(width * 0.07);
  const top = Math.round(height * 0.07);
  g.fillStyle = style === 'paper' ? c.accent : c.warm;
  g.fillRect(0, 0, width, Math.max(8, Math.round(height * 0.012)));
  let y = top;
  const lines = layout.pages[index] ?? [];
  lines.forEach((l, i) => {
    y += (i === 0 ? 0 : l.before) + l.size * 1.12;
    for (const w of l.words) {
      g.font = font(l.size, w.bold);
      g.fillStyle =
        l.kind === 'title'
          ? ink
          : l.kind === 'h'
            ? strong
            : w.link
              ? strong
              : l.kind === 'li' || l.kind === 'p'
                ? soft
                : ink;
      if (w.bold && l.kind !== 'h' && l.kind !== 'title') g.fillStyle = ink;
      g.fillText(w.text, margin + w.x, y);
      if (w.link) {
        const tw = g.measureText(w.text).width;
        g.fillRect(margin + w.x, y + l.size * 0.14, tw, Math.max(2, l.size * 0.06));
      }
    }
    if (l.bullet) {
      g.fillStyle = style === 'paper' ? c.accent : c.warm;
      g.beginPath();
      g.arc(margin + l.size * 0.45, y - l.size * 0.33, l.size * 0.17, 0, Math.PI * 2);
      g.fill();
    }
    if (l.kind === 'title' && lines[i + 1]?.kind !== 'title') {
      g.fillStyle = c.warm;
      g.fillRect(margin, y + l.size * 0.35, Math.round(width * 0.09), Math.max(5, l.size * 0.09));
      y += l.size * 0.55;
    }
    y += l.size * 0.3;
  });
  if (layout.pages.length > 1) {
    g.font = font(height * 0.022, false);
    g.fillStyle = soft;
    g.textAlign = 'right';
    g.fillText(`${index + 1} / ${layout.pages.length}`, width - margin, height - height * 0.035);
    g.textAlign = 'left';
  }
  return canvas;
}

/** What a closed surface shows: its page's title and summary. */
export function titlePicture(
  title: string,
  summary: string,
  aspect: number,
  c: Colours,
): HTMLCanvasElement {
  const { width, height } = sizeFor(aspect);
  const { canvas, g } = base(width, height, 'paper', c);
  const unit = Math.min(height, width * 1.25);
  const margin = Math.round(width * 0.09);
  g.fillStyle = c.accent;
  g.fillRect(0, 0, width, Math.round(height * 0.1));
  const measure = measurer();
  const wrap = (text: string, size: number, bold: boolean, max: number) => {
    const out: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next, size, bold) > width - margin * 2) {
        out.push(line);
        line = word;
        if (out.length === max) return out;
      } else line = next;
    }
    if (line) out.push(line);
    return out.slice(0, max);
  };
  let y = height * 0.1 + unit * 0.11;
  const ts = unit * 0.075;
  g.fillStyle = '#1c2224';
  g.font = font(ts, true);
  for (const line of wrap(title, ts, true, 3)) {
    g.fillText(line, margin, y);
    y += ts * 1.2;
  }
  g.fillStyle = c.warm;
  g.fillRect(margin, y - ts * 0.55, Math.round(width * 0.14), Math.max(6, ts * 0.1));
  y += ts * 0.35;
  const ss = unit * 0.038;
  g.fillStyle = '#4a5254';
  g.font = font(ss, false);
  for (const line of wrap(summary, ss, false, 7)) {
    y += ss * 1.45;
    g.fillText(line, margin, y);
  }
  // lines of text below, as on a printed page
  g.fillStyle = 'rgba(30, 40, 40, 0.12)';
  for (let ly = y + ss * 2.2; ly < height * 0.9; ly += ss * 1.45) {
    const w = (width - margin * 2) * (0.6 + 0.4 * Math.abs(Math.sin(ly)));
    g.fillRect(margin, ly, w, Math.max(4, ss * 0.32));
  }
  return canvas;
}

/** `a` mixed into `b`: `t` of `a` (colours as #rrggbb). */
function mix(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(ch(a, i) * t + ch(b, i) * (1 - t))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}
