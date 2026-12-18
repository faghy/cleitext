/**
 * The home page in the visitor's language (Multilingual 1.8.0): a small
 * script, only on the home page when the setting is on, that opens the
 * home of the browser's language. It reads the page's own hreflang links,
 * so the cached page is the same for everyone (no `Vary: Accept-Language`)
 * and search engines, which do not choose a language, see every page.
 *
 * It runs only on the home page of the site's main language (the
 * `x-default` address), once per browser session, and never when the
 * visitor comes from another page of the site: someone who chose a language
 * with the switcher keeps it.
 */

/** The language home to open for these browser languages, or null to stay. */
export function chooseHome(
  alternates: { hreflang: string; href: string }[],
  here: string,
  languages: readonly string[],
): string | null {
  const strip = (url: string) => url.split(/[?#]/)[0]!.replace(/\/$/, '');
  const homes = new Map<string, string>();
  let main: string | null = null;
  for (const { hreflang, href } of alternates) {
    const code = hreflang.toLowerCase();
    if (code === 'x-default') main = href;
    else {
      homes.set(code, href);
      const base = code.split('-')[0]!;
      if (!homes.has(base)) homes.set(base, href);
    }
  }
  if (!main || strip(main) !== strip(here)) return null;
  for (const language of languages) {
    const code = String(language).toLowerCase();
    const target = homes.get(code) ?? homes.get(code.split('-')[0]!);
    if (target) return strip(target) === strip(here) ? null : target;
  }
  return null;
}

/** `chooseHome` and its use, as a script for the page (no modules, old browsers too). */
export const BROWSER_LANGUAGE_SCRIPT = `(function(){try{var d=document,l=location;if(d.referrer){try{if(new URL(d.referrer).host===l.host)return}catch(e){}}var s=window.sessionStorage;if(s.getItem('ml-lang'))return;s.setItem('ml-lang','1');var a=[],n=d.querySelectorAll('link[rel="alternate"][hreflang]');for(var i=0;i<n.length;i++)a.push({hreflang:n[i].getAttribute('hreflang'),href:n[i].href});var g=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||''];var t=(${chooseHome.toString()})(a,l.origin+l.pathname,g);if(t)l.replace(t)}catch(e){}})();`;

/** The script in the page's `<head>`, after the hreflang links it reads. */
export function withBrowserLanguage(html: string): string {
  const at = html.indexOf('</head>');
  if (at < 0 || html.includes('data-ml-lang')) return html;
  return `${html.slice(0, at)}<script data-ml-lang>${BROWSER_LANGUAGE_SCRIPT}</script>${html.slice(at)}`;
}
