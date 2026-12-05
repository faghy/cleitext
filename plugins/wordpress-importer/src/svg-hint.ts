/**
 * SVG files the site refused (its «Allow SVG files in the media library» is
 * off, as in WordPress): one line in the report says how to bring them.
 */

const REFUSED = /^Media "([^"]+\.svg)" not imported: This type of file is not allowed\b/i;

/** The report line for the SVG files the site refused, or null if there were none. */
export function svgRefusedHint(errors: readonly string[]): string | null {
  const files = errors.map((line) => REFUSED.exec(line)?.[1]).filter((f): f is string => !!f);
  if (!files.length) return null;
  return `${files.length} SVG file(s) were not imported because the site does not allow SVG (${files.slice(0, 5).join(', ')}${files.length > 5 ? ', …' : ''}): turn on «Allow SVG files in the media library» in Settings → Media, then import again.`;
}
