/**
 * The Cleitext signature at the foot of the public pages (Settings →
 * General, on by default since 0.154): the Cleitext mark and «Runs on
 * Cleitext» in the page's language, linking to cleitext.com. It sits after
 * the theme's own footer, so it works with every theme, and stays quiet:
 * small, centred, in the page's background and the theme's text colour
 * (so it reads as well as the theme's own text).
 */

const LABELS: Record<string, string> = {
  en: 'Runs on',
  it: 'Vive su',
  es: 'Funciona con',
  fr: 'Propulsé par',
  de: 'Läuft mit',
  pt: 'Funciona com',
};

const HOMES: Record<string, string> = {
  it: 'https://cleitext.com/it',
};

const STYLE = `.cx-credit{all:revert;display:block;box-sizing:border-box;margin:0;padding:12px 16px;text-align:center;font:12px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:normal;text-transform:none}
.cx-credit a{display:inline-flex;align-items:center;gap:6px;color:inherit;text-decoration:none}
.cx-credit a:hover{text-decoration:underline}
.cx-credit a:focus-visible{outline:2px solid #0369a1;outline-offset:2px;border-radius:3px}
.cx-credit svg{display:block;flex:none;width:14px;height:14px}
.cx-credit strong{font-weight:600}
@media print{.cx-credit{display:none}}`;

/** The Cleitext mark (apps/admin/public/brand/logo-mark.svg). */
const MARK =
  '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="15" fill="#0369a1"/><path d="M38.5 22.5 A13.5 13.5 0 1 0 38.5 41.5" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><rect x="43" y="19" width="5" height="26" rx="2.5" fill="#7dd3fc"/></svg>';

export function poweredByLabel(locale: string): string {
  return LABELS[locale.slice(0, 2).toLowerCase()] ?? LABELS.en!;
}

/** The signature, before `</body>`. */
export function withPoweredBy(html: string, locale: string): string {
  const lang = locale.slice(0, 2).toLowerCase();
  const home = HOMES[lang] ?? 'https://cleitext.com/';
  const credit =
    `<style>${STYLE}</style>` +
    `<div class="cx-credit"><a href="${home}" title="Cleitext">${MARK}<span>${poweredByLabel(locale)} <strong>Cleitext</strong></span></a></div>`;
  const at = html.lastIndexOf('</body>');
  return at === -1 ? html + credit : html.slice(0, at) + credit + html.slice(at);
}
