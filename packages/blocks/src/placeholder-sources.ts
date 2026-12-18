/**
 * Placeholders left where an address should be (core 0.138.2): HTML written
 * by hand often keeps texts such as `<img src="INSERISCI_URL_FOTO_1">` until
 * the real picture arrives. The browser reads them as relative addresses and
 * asks the server for each one (`/page/INSERISCI_URL_FOTO_1`), a burst of
 * 404s that firewalls (CrowdSec http-probing) take for a scan, banning the
 * person who is editing the page.
 *
 * Only what the browser fetches by itself is touched (`src`, `srcset`,
 * `poster`, `url()` in styles), and only bare words: no `/`, `.`, `:`, `#`,
 * `?` or space, so no real file name or address. The attribute becomes
 * `data-placeholder-…` (the value stays visible in the page's source, the
 * saved content is not changed); a `url()` becomes `none`.
 */

/** A bare word in place of an address, e.g. `INSERISCI_URL_FOTO_1`: never a real file. */
export function isPlaceholderAddress(value: string): boolean {
  const text = value.trim();
  return text.length > 0 && !/[/.:#?\s\\]/.test(text);
}

const FETCHED_ATTR = /(\s)(src|srcset|poster)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const CSS_URL = /url\(\s*(["']?)([^"')]*)\1\s*\)/gi;

function placeholderSrcset(value: string): boolean {
  const candidates = value
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0] ?? '')
    .filter(Boolean);
  return candidates.length > 0 && candidates.every(isPlaceholderAddress);
}

/** The HTML without requests to placeholder addresses. */
export function withoutPlaceholderSources(html: string): string {
  if (!html) return html;
  let out = html.replace(FETCHED_ATTR, (whole, space, name, equals, dq, sq, bare) => {
    const value = (dq ?? sq ?? bare ?? '') as string;
    const lower = String(name).toLowerCase();
    const placeholder = lower === 'srcset' ? placeholderSrcset(value) : isPlaceholderAddress(value);
    return placeholder
      ? `${space}data-placeholder-${lower}${equals}"${value.replace(/"/g, '&quot;')}"`
      : whole;
  });
  out = out.replace(CSS_URL, (whole, _quote, value) =>
    isPlaceholderAddress(String(value)) ? 'none' : whole,
  );
  return out;
}
