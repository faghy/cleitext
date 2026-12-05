/**
 * Hide empty tabs (Fresco 2.15): which panels of a tabs element show
 * nothing. A panel shows nothing when, leaving out its accordion title and
 * what Fresco Pro marks as empty (`.is-empty`, e.g. a dynamic field row
 * without a value), it has no text and no media or form field.
 *
 * Only what a DOM node has, so it runs in the browser and in tests.
 */
export interface PanelNode {
  nodeType: number;
  nodeValue: string | null;
  childNodes: ArrayLike<PanelNode>;
  tagName?: string;
  getAttribute?: (name: string) => string | null;
}

const LEFT_OUT = /(^|\s)(fr-tabs__mobile-title|is-empty)(\s|$)/;
const NOT_SHOWN = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);
const CONTENT = new Set([
  'IMG',
  'PICTURE',
  'VIDEO',
  'AUDIO',
  'IFRAME',
  'SVG',
  'CANVAS',
  'OBJECT',
  'EMBED',
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'BUTTON',
  'HR',
]);

/** Whether a node shows something (text, media, a form field). */
export function showsContent(node: PanelNode): boolean {
  const children = node.childNodes;
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    if (child.nodeType === 3) {
      if ((child.nodeValue ?? '').trim()) return true;
      continue;
    }
    if (child.nodeType !== 1) continue;
    const tag = (child.tagName ?? '').toUpperCase();
    if (NOT_SHOWN.has(tag)) continue;
    if (LEFT_OUT.test(child.getAttribute?.('class') ?? '')) continue;
    if (CONTENT.has(tag) || showsContent(child)) return true;
  }
  return false;
}

/**
 * The tab to select from `current` with a key (arrows, Home, End), skipping
 * the hidden ones; -1 for other keys or when no tab is left.
 */
export function tabForKey(hidden: boolean[], current: number, key: string): number {
  const count = hidden.length;
  const visible = hidden.map((h, i) => (h ? -1 : i)).filter((i) => i >= 0);
  if (!visible.length) return -1;
  if (key === 'Home') return visible[0]!;
  if (key === 'End') return visible[visible.length - 1]!;
  const step =
    key === 'ArrowRight' || key === 'ArrowDown'
      ? 1
      : key === 'ArrowLeft' || key === 'ArrowUp'
        ? -1
        : 0;
  if (!step) return -1;
  for (let n = 1; n <= count; n++) {
    const i = (((current + step * n) % count) + count) % count;
    if (!hidden[i]) return i;
  }
  return -1;
}
