/**
 * The <head> of public pages: title and description from the templates,
 * robots with Rank Math's precedence (the entry, then its content type or
 * taxonomy, then the site), canonical, Open Graph, X cards, Slack labels
 * and the webmaster verification tags. Pure: the server resolves media first.
 */
import {
  flag,
  keywordsOf,
  minEntries,
  taxonomyValue,
  text,
  typeValue,
  value,
  type Config,
  type EntrySeo,
} from './config.js';
import {
  capitalize,
  plainDescription,
  replaceVariables,
  type VariableContext,
} from './variables.js';

/** The longest description of a term archive (2.3.1): Rank Math does not shorten it. */
export const TERM_DESCRIPTION_MAX = 1000;
export interface Head {
  title: string;
  description: string;
  canonical: string | null;
  alternates: { hreflang: string; href: string }[];
  og: Record<string, string>;
  robots?: string;
  tags?: (
    { tag: 'meta' | 'link'; attrs: Record<string, string> } | { tag: 'json-ld'; data: unknown }
  )[];
}

export interface HeadEntry {
  id: string;
  type: string;
  title: string;
  url: string;
  excerpt: string;
  publishedAt: string | null;
  author: { displayName: string } | null;
  terms: Record<string, { name: string }[]>;
  fields: Record<string, unknown>;
  words: number;
}

export interface HeadInput {
  head: Head;
  config: Config;
  locale: string;
  route: 'entry' | 'archive' | 'search' | '404' | 'maintenance';
  path: string;
  isFrontPage: boolean;
  archive?: { taxonomy?: string; term?: string; type?: string; home?: boolean };
  entry?: HeadEntry;
  /**
   * The page of the posts, on its archive (core plugin API 1.55): its own
   * search title, description and robots apply there (`seo` holds them), as
   * Rank Math does on the posts page.
   */
  postsPage?: { id: string; title: string; url: string; excerpt: string };
  /**
   * Term archives: the term shown, when found; `seo` then holds its own
   * Vetta fields (search title, description, robots, canonical, social).
   */
  term?: {
    name: string;
    description: string | null;
    /** Its published entries, when the taxonomy has a least number (1.6). */
    count?: number;
  };
  /** Archives and searches: the page shown and how many there are (core plugin API 1.57). */
  pagination?: { page: number; pages: number };
  seo: EntrySeo;
  /** The site's tagline, for `%sitedesc%` in an entry's own title. */
  sitedesc?: string;
  /** The social image chosen for the page, or the site's default one. */
  image?: { url: string; width?: number | null; height?: number | null; alt?: string } | null;
  now?: Date;
}

const T = (locale: string, en: string, it: string) => (locale.startsWith('it') ? it : en);

/** The page number of an archive address: `/blog/page/3` → 3. */
export function pageNumber(path: string): number {
  const m = /\/page\/(\d+)\/?$/.exec(path);
  return m ? Number(m[1]) : 1;
}

/**
 * "Name – Site" from the core's title: the name part, without the "Page 2
 * of 22" the core adds on later pages (the templates' `%page%` says it).
 */
function namePart(title: string, siteName: string): string {
  let name = title;
  if (siteName) {
    for (const sep of [' – ', ' | ', ' - ', ' — ']) {
      const suffix = `${sep}${siteName}`;
      if (name.endsWith(suffix)) {
        name = name.slice(0, -suffix.length);
        break;
      }
    }
  }
  return name.replace(/ – (?:Page \d+ of|Pagina \d+ di) \d+$/, '');
}

interface Robots {
  noindex: boolean;
  nofollow: boolean;
  noarchive: boolean;
  noimageindex: boolean;
  nosnippet: boolean;
}

function globalRobots(c: Config): Robots {
  return {
    noindex: flag(c, 'robots_noindex'),
    nofollow: flag(c, 'robots_nofollow'),
    noarchive: flag(c, 'robots_noarchive'),
    noimageindex: flag(c, 'robots_noimageindex'),
    nosnippet: flag(c, 'robots_nosnippet'),
  };
}

export function robotsFor(
  input: Pick<
    HeadInput,
    'config' | 'route' | 'path' | 'archive' | 'entry' | 'seo' | 'postsPage' | 'term'
  >,
): Robots {
  const c = input.config;
  let r = globalRobots(c);
  if (input.route === 'archive' && input.postsPage && !input.archive?.taxonomy) {
    // The posts page's own choices (noindex…) apply to its archive.
    const s = input.seo;
    r = {
      noindex: s.noindex ?? r.noindex,
      nofollow: s.nofollow ?? r.nofollow,
      noarchive: s.noarchive ?? r.noarchive,
      noimageindex: s.noimageindex ?? r.noimageindex,
      nosnippet: s.nosnippet ?? r.nosnippet,
    };
  } else if (input.route === 'entry' && input.entry) {
    if (typeValue(c, input.entry.type, 'custom_robots') === true) {
      r = {
        ...r,
        noindex: typeValue(c, input.entry.type, 'robots_noindex') === true,
        nofollow: typeValue(c, input.entry.type, 'robots_nofollow') === true,
      };
    }
    const s = input.seo;
    // The entry's own choices win; unset ones keep the defaults.
    r = {
      noindex: s.noindex ?? r.noindex,
      nofollow: s.nofollow ?? r.nofollow,
      noarchive: s.noarchive ?? r.noarchive,
      noimageindex: s.noimageindex ?? r.noimageindex,
      nosnippet: s.nosnippet ?? r.nosnippet,
    };
  } else if (input.route === 'archive' && input.archive?.taxonomy) {
    const tax = input.archive.taxonomy;
    if (taxonomyValue(c, tax, 'custom_robots') === true) {
      r = {
        ...r,
        noindex: taxonomyValue(c, tax, 'robots_noindex') === true,
        nofollow: taxonomyValue(c, tax, 'robots_nofollow') === true,
      };
    }
    // The term's own choices win (Vetta's fields of the term).
    if (input.term) {
      r = {
        ...r,
        noindex: input.seo.noindex ?? r.noindex,
        nofollow: input.seo.nofollow ?? r.nofollow,
      };
    }
    // Too few contents for the taxonomy's least number: noindex, links still followed (1.6).
    const least = minEntries(c, tax);
    if (least > 0 && input.term?.count !== undefined && input.term.count < least) {
      r = { ...r, noindex: true };
    }
  } else if (
    input.route === 'archive' &&
    /^(\/[a-z]{2,3}(-[a-z]{2,4})?)?\/author\//i.test(input.path)
  ) {
    if (flag(c, 'author_noindex')) r = { ...r, noindex: true };
  }
  if (input.route === 'search' && flag(c, 'noindex_search')) r = { ...r, noindex: true };
  if (input.route === '404' || input.route === 'maintenance') r = { ...r, noindex: true };
  if (pageNumber(input.path) > 1 && flag(c, 'noindex_paginated')) r = { ...r, noindex: true };
  return r;
}

/** `index, follow, max-snippet:-1, …` with the advanced values only when the page may be shown. */
export function robotsContent(r: Robots, c: Config): string {
  const parts = [r.noindex ? 'noindex' : 'index', r.nofollow ? 'nofollow' : 'follow'];
  if (r.noarchive) parts.push('noarchive');
  if (r.noimageindex) parts.push('noimageindex');
  if (r.nosnippet) parts.push('nosnippet');
  if (!r.noindex && !r.nosnippet) {
    const snippet = Number(value(c, 'max_snippet'));
    const video = Number(value(c, 'max_video_preview'));
    const image = String(value(c, 'max_image_preview'));
    parts.push(`max-snippet:${Number.isFinite(snippet) ? snippet : -1}`);
    parts.push(`max-video-preview:${Number.isFinite(video) ? video : -1}`);
    parts.push(
      `max-image-preview:${['large', 'standard', 'none'].includes(image) ? image : 'large'}`,
    );
  }
  return parts.join(', ');
}

const httpUrl = (v: string | null | undefined) => {
  const s = v?.trim();
  return s && /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : null;
};

const VERIFY: [string, string][] = [
  ['verify_google', 'google-site-verification'],
  ['verify_bing', 'msvalidate.01'],
  ['verify_yandex', 'yandex-verification'],
  ['verify_baidu', 'baidu-site-verification'],
  ['verify_pinterest', 'p:domain_verify'],
  ['verify_norton', 'norton-safeweb-site-verification'],
];

/** The code of a verification tag: the value of `content`, from the whole tag pasted too. */
export function verificationCode(raw: string): string {
  const m = /content=["']([^"']+)["']/i.exec(raw);
  return (m ? m[1]! : raw)
    .trim()
    .replace(/[^A-Za-z0-9_\-.:=+/]/g, '')
    .slice(0, 200);
}

/**
 * Names that other routes of the site answer: never served as verification files.
 * ads.txt and app-ads.txt (AdSense, ad networks) are served from the list since 2.2.
 */
const RESERVED_FILES = new Set(['robots.txt', 'llms.txt', 'sitemap.xml']);
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(html|txt|xml)$/;
/** The longest content of a verification file (Pinterest's page is about 7,000 characters). */
export const VERIFY_FILE_MAX = 20_000;

/**
 * Why a list of verification files cannot be saved as it is, or null: a file is
 * refused with its reason instead of being dropped without a word.
 */
export function verifyFilesProblem(list: unknown): string | null {
  if (list === undefined || list === null) return null;
  if (!Array.isArray(list)) return 'The verification files are not a list.';
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      return 'A verification file is not valid.';
    const row = item as Record<string, unknown>;
    const name = typeof row.name === 'string' ? row.name.trim().replace(/^\/+/, '') : '';
    const content = typeof row.content === 'string' ? row.content : '';
    if (!name && !content.trim()) continue;
    const label = name || '(no name)';
    if (!FILE_NAME.test(name) || name.includes('..'))
      return `${label}: the name must end in .html, .txt or .xml, with letters, digits, dots, dashes or underscores only.`;
    if (RESERVED_FILES.has(name.toLowerCase()))
      return `${label}: this address is answered by the site itself (robots.txt and llms.txt have their own settings).`;
    if (content.length > VERIFY_FILE_MAX)
      return `${label}: the content has ${content.length} characters, more than ${VERIFY_FILE_MAX}.`;
  }
  return null;
}

/** A verification file at the site root (e.g. `google….html`, `BingSiteAuth.xml`). */
export interface VerificationFile {
  body: string;
  contentType: string;
}

/**
 * The verification file asked for by name (`<name>.<ext>` at the root), from
 * the `verify_files` list of the settings; null when there is none.
 */
export function verificationFile(list: unknown, requested: string): VerificationFile | null {
  const name = requested.trim();
  if (!FILE_NAME.test(name) || RESERVED_FILES.has(name.toLowerCase()) || name.includes('..'))
    return null;
  if (!Array.isArray(list)) return null;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (typeof row.name !== 'string' || row.name.trim().replace(/^\/+/, '') !== name) continue;
    const body = typeof row.content === 'string' ? row.content : '';
    if (!body.trim()) return null;
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const contentType =
      ext === 'html'
        ? 'text/html; charset=utf-8'
        : ext === 'xml'
          ? 'application/xml; charset=utf-8'
          : 'text/plain; charset=utf-8';
    return { body, contentType };
  }
  return null;
}

export function buildHead(input: HeadInput): Head {
  const c = input.config;
  const { head, entry, seo, locale } = input;
  const siteName = head.og['og:site_name'] ?? '';
  const sep = text(c, 'separator') || '–';
  const page = input.pagination?.page ?? pageNumber(input.path);
  const base: VariableContext = {
    sep,
    sitename: siteName,
    locale,
    page,
    ...(input.pagination ? { pages: input.pagination.pages } : {}),
    pageWord: T(locale, 'Page', 'Pagina'),
    ofWord: T(locale, 'of', 'di'),
    ...(input.now ? { now: input.now } : {}),
    orgName: text(c, 'knowledge_name') || siteName,
  };
  const next: Head = { ...head, og: { ...head.og }, tags: [...(head.tags ?? [])] };
  let title = head.title;
  let description = head.description;

  if (input.route === 'entry' && entry) {
    const vars: VariableContext = {
      ...base,
      title: entry.title,
      excerpt: plainDescription(entry.excerpt ?? ''),
      url: entry.url,
      id: entry.id,
      date: entry.publishedAt,
      name: entry.author?.displayName ?? '',
      categories: (entry.terms.category ?? []).map((t) => t.name),
      tags: (entry.terms.tag ?? []).map((t) => t.name),
      keywords: keywordsOf(seo),
      fields: entry.fields,
    };
    const typeTitle = String(typeValue(c, entry.type, 'title') ?? '');
    // A title of the SEO plugin is the page's part only: the template adds the rest.
    title =
      seo.title && !seo.legacyTitle
        ? replaceVariables(seo.title, { ...vars, sitedesc: input.sitedesc ?? '' })
        : replaceVariables(
            typeTitle,
            seo.title ? { ...vars, title: replaceVariables(seo.title, vars) } : vars,
          ) || head.title;
    const typeDescription = String(typeValue(c, entry.type, 'description') ?? '');
    description = seo.description
      ? replaceVariables(seo.description, vars)
      : replaceVariables(typeDescription, vars) || head.description;
    // The home page's search title, when the front page is a page without its own.
    if (input.isFrontPage && !seo.title)
      title = replaceVariables(text(c, 'home_title'), { ...vars, title: entry.title }) || title;
    if (input.isFrontPage && !seo.description && text(c, 'home_description')) {
      description = replaceVariables(text(c, 'home_description'), vars);
    }
  } else if (input.route === 'archive' && input.archive?.home) {
    title = replaceVariables(text(c, 'home_title'), base) || head.title;
    if (text(c, 'home_description'))
      description = replaceVariables(text(c, 'home_description'), base);
  } else if (input.route === 'archive' && input.archive?.taxonomy) {
    const vars: VariableContext = {
      ...base,
      term: input.term?.name || namePart(head.title, siteName),
      // Whole, as Rank Math writes it (2.3.1).
      termDescription: input.term
        ? plainDescription(input.term.description ?? '', TERM_DESCRIPTION_MAX)
        : head.description,
      keywords: keywordsOf(seo),
    };
    // The term's own search title and description, then the taxonomy's templates.
    title =
      (seo.title ? replaceVariables(seo.title, vars) : '') ||
      replaceVariables(String(taxonomyValue(c, input.archive.taxonomy, 'title') ?? ''), vars) ||
      head.title;
    description = seo.noDescription
      ? ''
      : (seo.description ? replaceVariables(seo.description, vars) : '') ||
        replaceVariables(
          String(taxonomyValue(c, input.archive.taxonomy, 'description') ?? ''),
          vars,
        ) ||
        head.description;
  } else if (input.route === 'archive' && input.postsPage) {
    const vars: VariableContext = {
      ...base,
      title: input.postsPage.title,
      excerpt: plainDescription(input.postsPage.excerpt),
      url: input.postsPage.url,
      id: input.postsPage.id,
      keywords: keywordsOf(seo),
    };
    // Its own search title, as on the page itself; the archive's title otherwise.
    const own = seo.title
      ? seo.legacyTitle
        ? replaceVariables(String(typeValue(c, 'page', 'title') ?? ''), {
            ...vars,
            title: replaceVariables(seo.title, vars),
          })
        : replaceVariables(seo.title, { ...vars, sitedesc: input.sitedesc ?? '' })
      : '';
    title =
      own ||
      replaceVariables('%title% %page% %sep% %sitename%', {
        ...base,
        title: input.postsPage.title,
      }) ||
      head.title;
    if (seo.description) description = replaceVariables(seo.description, vars);
  } else if (input.route === 'archive' && /\/author\//.test(input.path)) {
    title =
      replaceVariables(text(c, 'author_title'), {
        ...base,
        name: namePart(head.title, siteName),
      }) || head.title;
  } else if (input.route === 'archive') {
    title =
      replaceVariables('%title% %page% %sep% %sitename%', {
        ...base,
        title: namePart(head.title, siteName),
      }) || head.title;
  } else if (input.route === 'search') {
    const query = namePart(head.title, siteName);
    title =
      replaceVariables(text(c, 'search_title'), { ...base, searchQuery: query }) || head.title;
  } else if (input.route === '404') {
    title =
      replaceVariables(text(c, 'not_found_title'), {
        ...base,
        title: T(locale, 'Page not found', 'Pagina non trovata'),
      }) || head.title;
  }
  if (flag(c, 'capitalize_titles')) title = capitalize(title);
  next.title = title;
  // A term archive's description stays whole, as on WordPress with Rank Math (2.3.1).
  const termArchive = input.route === 'archive' && Boolean(input.archive?.taxonomy);
  next.description = plainDescription(description ?? '', termArchive ? TERM_DESCRIPTION_MAX : 160);

  // Robots and canonical.
  const robots = robotsFor(input);
  // What the core keeps out of search engines stays out (a site hidden from them, Settings → Reading).
  if (/\bnoindex\b/i.test(input.head.robots ?? '')) robots.noindex = true;
  next.robots = robotsContent(robots, c);
  if (robots.noindex) next.canonical = null;
  else if (
    (input.route === 'entry' || (input.route === 'archive' && input.term)) &&
    httpUrl(seo.canonical)
  )
    next.canonical = httpUrl(seo.canonical);

  // Open Graph and X.
  const ogTitle = seo.ogTitle?.trim() || title;
  // Whole on term archives too (2.3.2), as their description.
  const ogDescription = plainDescription(
    seo.ogDescription?.trim() || next.description,
    termArchive ? TERM_DESCRIPTION_MAX : 200,
  );
  next.og['og:title'] = ogTitle;
  if (ogDescription) next.og['og:description'] = ogDescription;
  else delete next.og['og:description'];
  next.og['og:locale'] = locale.replace('-', '_');
  if (input.route === 'entry' && entry && !input.isFrontPage) {
    next.og['og:type'] = 'article';
    if (entry.publishedAt) next.og['article:published_time'] = entry.publishedAt;
    const section = entry.terms.category?.[0]?.name;
    if (section) next.og['article:section'] = section;
  } else {
    next.og['og:type'] = 'website';
  }
  if (input.image?.url) {
    next.og['og:image'] = input.image.url;
    if (input.image.width) next.og['og:image:width'] = String(input.image.width);
    if (input.image.height) next.og['og:image:height'] = String(input.image.height);
    if (input.image.alt) next.og['og:image:alt'] = input.image.alt;
  }
  const facebook = httpUrl(text(c, 'facebook_url'));
  if (facebook && input.route === 'entry') next.og['article:publisher'] = facebook;
  const appId = text(c, 'facebook_app_id').replace(/\D/g, '');
  if (appId) next.og['fb:app_id'] = appId;

  const meta = (name: string, content: string) =>
    next.tags!.push({ tag: 'meta', attrs: { name, content } });
  const card =
    text(c, 'twitter_card') === 'summary' || !next.og['og:image']
      ? 'summary'
      : 'summary_large_image';
  meta('twitter:card', card);
  meta('twitter:title', ogTitle);
  if (ogDescription) meta('twitter:description', ogDescription);
  if (next.og['og:image']) meta('twitter:image', next.og['og:image']);
  const handle = text(c, 'twitter_site')
    .trim()
    .replace(/^@?/, '@')
    .replace(/[^@A-Za-z0-9_]/g, '');
  if (handle.length > 1) meta('twitter:site', handle);

  // Slack and other apps show two labels under the link.
  if (input.route === 'entry' && entry && !input.isFrontPage) {
    const minutes = Math.max(1, Math.round(entry.words / 200));
    let n = 1;
    if (entry.author?.displayName && entry.type !== 'page') {
      meta(`twitter:label${n}`, T(locale, 'Written by', 'Scritto da'));
      meta(`twitter:data${n}`, entry.author.displayName);
      n++;
    }
    meta(`twitter:label${n}`, T(locale, 'Time to read', 'Tempo di lettura'));
    meta(
      `twitter:data${n}`,
      T(
        locale,
        `${minutes} minute${minutes === 1 ? '' : 's'}`,
        `${minutes} minut${minutes === 1 ? 'o' : 'i'}`,
      ),
    );
  }

  // Webmaster tools, on the home page only.
  const home =
    input.isFrontPage ||
    input.archive?.home === true ||
    /^(\/[a-z]{2,3}(-[a-z]{2,4})?)?\/?$/i.test(input.path);
  if (home) {
    for (const [key, name] of VERIFY) {
      const code = verificationCode(text(c, key));
      if (code) meta(name, code);
    }
  }
  return next;
}
