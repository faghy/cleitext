/**
 * What the plugin watchdog (RF-PLG-05) decides from, kept apart so it can be
 * tested on its own (core 0.135.1). A plugin that keeps failing on a site is
 * deactivated there, except:
 *
 * - when the server is slow: time limits passed by several plugins in the
 *   same minutes are the server's load (e.g. every site of a server updating
 *   at once), not a fault of each plugin;
 * - when the site's pages are made with its editor (a page builder such as
 *   Fresco): without it they would be blank, so it stays on and only the
 *   part that failed is left out of the page.
 *
 * A plugin deactivated because it was too slow is tried again a little later.
 */

/** Whether an error is a time limit passed (`hookDeadline`), rather than a bug. */
export function isTimeout(error: string): boolean {
  return /timed out after \d+ ms/.test(error);
}

/** How long the time limits passed by plugins are remembered to tell load from a slow plugin. */
export const LOAD_WINDOW_MS = 10 * 60 * 1000;
/** A plugin turned off for passing time limits is turned on again after this. */
export const RETRY_AFTER_MS = 10 * 60 * 1000;
/** No new try for a plugin turned off again within this time of the last one. */
export const RETRY_COOLDOWN_MS = 60 * 60 * 1000;
/** At most one email a plugin and site in this time, for a plugin that keeps failing. */
export const EMAIL_EVERY_MS = 60 * 60 * 1000;

/**
 * The time limits plugins passed in this process (every site): when another
 * plugin passed one in the same minutes, the server is slow.
 */
export class TimeoutLedger {
  private entries: { slug: string; at: number }[] = [];

  note(slug: string, now = Date.now()): void {
    this.entries = this.entries.filter((e) => now - e.at < LOAD_WINDOW_MS);
    this.entries.push({ slug, at: now });
    if (this.entries.length > 1000) this.entries = this.entries.slice(-1000);
  }

  /** Whether plugins other than `slug` passed a time limit in the window. */
  underLoad(slug: string, now = Date.now()): boolean {
    return this.entries.some((e) => e.slug !== slug && now - e.at < LOAD_WINDOW_MS);
  }
}

/** Whether something keyed (`slug:siteId`) happened less than `every` ms ago; notes it when not. */
export class Throttle {
  private readonly last = new Map<string, number>();

  constructor(private readonly every: number) {}

  allow(key: string, now = Date.now()): boolean {
    const at = this.last.get(key);
    if (at !== undefined && now - at < this.every) return false;
    this.last.set(key, now);
    return true;
  }
}

/**
 * `LIKE` patterns that find documents made with a plugin's editor (a page
 * builder such as Fresco) in their JSON text: `jsonb::text` writes
 * `"editor": {"id": "<slug>"` (`id` is its shortest key, so it comes first).
 * Pages made that way are blank without the plugin; a page that only uses
 * one of a plugin's blocks still shows the rest.
 */
export function usagePatterns(slug: string): string[] {
  if (!/^[a-z][a-z0-9-]*$/.test(slug)) return [];
  return [`%"editor": {"id": "${slug}"%`];
}
