/**
 * Captions of a video, from a WebVTT file pasted in the admin (0.2.0): only
 * the times and the plain text of each cue. Tags, styles and regions are
 * dropped; a text that is not WebVTT gives no cues (it is a description).
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */

export interface Cue {
  /** Seconds from the start. */
  start: number;
  end: number;
  text: string;
}

const MAX_CUES = 300;
const MAX_CUE_TEXT = 300;
const TIME = /^(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})$/;

function seconds(stamp: string): number | null {
  const m = TIME.exec(stamp.trim());
  if (!m) return null;
  const [, h, min, s, ms] = m;
  if (Number(min) > 59 || Number(s) > 59) return null;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s) + Number(ms) / 1000;
}

export function parseCaptions(source: string): Cue[] {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(text)) return [];
  const cues: Cue[] = [];
  for (const block of text.split(/\n{2,}/).slice(1)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0 || at > 1) continue; // NOTE, STYLE, REGION or a broken block
    const [from, rest] = lines[at]!.split('-->');
    const start = seconds(from ?? '');
    const end = seconds((rest ?? '').trim().split(/\s+/)[0] ?? '');
    if (start === null || end === null || end <= start) continue;
    const words = lines
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]*>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_CUE_TEXT);
    if (words) cues.push({ start, end, text: words });
    if (cues.length >= MAX_CUES) break;
  }
  return cues;
}

/** «0:07» for a cue's start, as a transcript shows it. */
export function clock(t: number): string {
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
