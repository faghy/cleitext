/**
 * Passes of the secret address: `<expiry>.<signature>`, signed with a key
 * of the site and the address itself, so choosing a new address makes the
 * old passes useless. No visitor data in them.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** The field the admin's sign-in form sends with the pass. */
export const FIELD = 'accesso_dinamico';

/** Words that cannot be the secret address: the site's own paths. */
const RESERVED = new Set(['cl-admin', 'api', 'media', 'plugins', 'themes', 'feed', 'sitemap']);

/**
 * The secret word as the address uses it, or null when it is not good
 * enough to protect anything: at least 8 letters, digits or hyphens.
 */
export function normalizeWord(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const word = value
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{7,63}$/.test(word)) return null;
  return RESERVED.has(word) ? null : word;
}

const sign = (key: string, word: string, expiry: number) =>
  createHmac('sha256', key).update(`${word}|${expiry}`).digest('base64url');

/** A pass valid for `hours` from `now` (milliseconds). */
export function makePass(key: string, word: string, hours: number, now = Date.now()): string {
  const expiry = Math.floor(now / 1000) + Math.round(hours * 3600);
  return `${expiry}.${sign(key, word, expiry)}`;
}

/** The pass was given by this address and has not expired. */
export function checkPass(key: string, word: string, pass: unknown, now = Date.now()): boolean {
  if (typeof pass !== 'string') return false;
  const match = /^(\d{1,12})\.([\w-]{43})$/.exec(pass);
  if (!match) return false;
  const expiry = Number(match[1]);
  if (expiry * 1000 <= now) return false;
  const expected = Buffer.from(sign(key, word, expiry));
  const given = Buffer.from(match[2]!);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Hours a pass lasts: 1 to 720 (30 days), 24 by default. */
export function normalizeHours(value: unknown): number {
  const hours = Number(value);
  if (!Number.isFinite(hours)) return 24;
  return Math.min(720, Math.max(1, Math.round(hours)));
}
