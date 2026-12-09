import { definePlugin, type PluginContext, type TrackerDeclaration } from '@cleitext/plugin-sdk';
import {
  matomoBase,
  PATTERNS,
  retentionMonths,
  retentionSentence,
  verificationToken,
  withDefaults,
  type AnalyticsConfig,
} from './config';

/**
 * Analytics (official plugin, shipped on its own): Matomo, Google Analytics 4,
 * Google Tag Manager, Meta Pixel, Google Ads, and the verification of Google Search
 * Console and Bing Webmaster Tools. Each service declares its privacy rules;
 * Privacy & GDPR applies them (consent category, cookies, policy, Consent
 * Mode). Services that need consent are only loaded through its banner.
 */

const CACHE_TAGS = ['analytics', 'privacy'];

async function config(ctx: PluginContext, siteId: string): Promise<AnalyticsConfig> {
  return withDefaults(await ctx.storage.get<Partial<AnalyticsConfig>>(siteId, 'config'));
}

/** A purpose with the retention sentence added, when the months are set. */
function withRetention(purpose: { en: string; it: string }, months: number) {
  const more = retentionSentence(months);
  return more ? { en: purpose.en + more.en, it: purpose.it + more.it } : purpose;
}

/** What each active service does, for the privacy plugin. */
export function trackersOf(cfg: AnalyticsConfig): TrackerDeclaration[] {
  const trackers: TrackerDeclaration[] = [];
  const matomo = matomoBase(cfg.matomo.url);
  if (cfg.matomo.enabled && matomo && PATTERNS.matomoSite.test(cfg.matomo.siteId)) {
    const mode = cfg.matomo.mode;
    const cookies = [
      {
        name: '_pk_id.*',
        duration: '13 months',
        purpose: {
          en: 'Recognizes returning visitors for statistics.',
          it: 'Riconosce i visitatori che tornano, per le statistiche.',
        },
      },
      {
        name: '_pk_ses.*',
        duration: '30 minutes',
        purpose: {
          en: 'Groups the pages of one visit.',
          it: 'Raggruppa le pagine di una visita.',
        },
      },
    ];
    trackers.push({
      id: 'analytics.matomo',
      name: 'Matomo',
      provider: new URL(matomo).host,
      category: 'statistics',
      requiresConsent: mode === 'consent',
      cookies: mode === 'consent' ? cookies : [],
      purpose: withRetention(
        mode === 'hybrid'
          ? {
              en: 'We use Matomo, without cookies, to measure how the site is used in aggregate: pages visited, time spent, the device and the site of origin, with IP addresses anonymized.',
              it: 'Usiamo Matomo, senza cookie, per misurare in forma aggregata come viene usato il sito: pagine visitate, tempo di permanenza, dispositivo e sito di provenienza, con gli indirizzi IP anonimizzati.',
            }
          : {
              en: 'We use Matomo to measure how the site is used: pages visited, time spent, the device and the site of origin.',
              it: 'Usiamo Matomo per misurare come viene usato il sito: pagine visitate, tempo di permanenza, dispositivo e sito di provenienza.',
            },
        cfg.matomo.retentionMonths,
      ),
      privacyPolicyUrl: 'https://matomo.org/privacy-policy/',
    });
    // Hybrid (1.2.0): the same tracker sets its cookies only with the consent to Statistics.
    if (mode === 'hybrid')
      trackers.push({
        id: 'analytics.matomo-cookies',
        name: 'Matomo (cookie)',
        provider: new URL(matomo).host,
        category: 'statistics',
        requiresConsent: true,
        cookies,
        purpose: {
          en: 'With your consent to statistics, Matomo also sets cookies: it recognizes returning visitors and groups the pages of each visit. Revoking the consent deletes them.',
          it: 'Con il tuo consenso alle statistiche, Matomo usa anche dei cookie: riconosce i visitatori che tornano e raggruppa le pagine di ogni visita. Revocando il consenso vengono cancellati.',
        },
        privacyPolicyUrl: 'https://matomo.org/privacy-policy/',
      });
  }
  if (cfg.ga4.enabled && PATTERNS.ga4.test(cfg.ga4.measurementId)) {
    trackers.push({
      id: 'analytics.ga4',
      name: 'Google Analytics 4',
      provider: 'Google Ireland Ltd',
      category: 'statistics',
      requiresConsent: true,
      cookies: [
        {
          name: '_ga',
          duration: '2 years',
          purpose: { en: 'Distinguishes visitors.', it: 'Distingue i visitatori.' },
        },
        {
          name: `_ga_${cfg.ga4.measurementId.slice(2)}`,
          duration: '2 years',
          purpose: { en: 'Keeps the state of the visit.', it: 'Mantiene lo stato della visita.' },
        },
      ],
      purpose: {
        en: 'We use Google Analytics 4 to measure how the site is used, in aggregate; IP addresses are not stored by Google Analytics 4.',
        it: 'Usiamo Google Analytics 4 per misurare in forma aggregata come viene usato il sito; Google Analytics 4 non conserva gli indirizzi IP.',
      },
      transfersOutsideEu: true,
      privacyPolicyUrl: 'https://policies.google.com/privacy',
      googleConsentMode: true,
    });
  }
  if (cfg.gtm.enabled && PATTERNS.gtm.test(cfg.gtm.containerId)) {
    trackers.push({
      id: 'analytics.gtm',
      name: 'Google Tag Manager',
      provider: 'Google Ireland Ltd',
      category: cfg.gtm.category,
      requiresConsent: true,
      cookies: [],
      purpose: {
        en: 'We use Google Tag Manager to load the measurement and marketing tags configured in our container; their cookies are listed in the cookie policy.',
        it: 'Usiamo Google Tag Manager per caricare i tag di misurazione e marketing configurati nel nostro contenitore; i loro cookie sono elencati nella cookie policy.',
      },
      transfersOutsideEu: true,
      privacyPolicyUrl: 'https://policies.google.com/privacy',
      googleConsentMode: true,
    });
  }
  if (cfg.metaPixel.enabled && PATTERNS.pixel.test(cfg.metaPixel.pixelId)) {
    trackers.push({
      id: 'analytics.meta',
      name: 'Meta Pixel',
      provider: 'Meta Platforms Ireland Ltd',
      category: 'marketing',
      requiresConsent: true,
      cookies: [
        {
          name: '_fbp',
          duration: '3 months',
          purpose: {
            en: 'Measures and targets ads on Facebook and Instagram.',
            it: 'Misura e indirizza la pubblicità su Facebook e Instagram.',
          },
        },
        {
          name: 'fr',
          duration: '3 months',
          purpose: {
            en: 'Shows relevant ads on Meta services.',
            it: 'Mostra pubblicità pertinente sui servizi di Meta.',
          },
        },
      ],
      purpose: {
        en: 'We use the Meta Pixel to measure the results of our ads on Facebook and Instagram and to show them to people who visited the site.',
        it: 'Usiamo il Meta Pixel per misurare i risultati delle nostre inserzioni su Facebook e Instagram e mostrarle a chi ha visitato il sito.',
      },
      transfersOutsideEu: true,
      privacyPolicyUrl: 'https://www.facebook.com/privacy/policy/',
    });
  }
  if (cfg.googleAds.enabled && PATTERNS.ads.test(cfg.googleAds.conversionId)) {
    trackers.push({
      id: 'analytics.ads',
      name: 'Google Ads',
      provider: 'Google Ireland Ltd',
      category: 'marketing',
      requiresConsent: true,
      cookies: [
        {
          name: '_gcl_au',
          duration: '3 months',
          purpose: {
            en: 'Links visits to the site with clicks on our Google ads, to measure their results.',
            it: 'Collega le visite al sito ai clic sui nostri annunci Google, per misurarne i risultati.',
          },
        },
      ],
      purpose: {
        en: 'We use Google Ads to measure the results of our ads on Google (visits and contacts that come from them) and to show them to people who visited the site.',
        it: 'Usiamo Google Ads per misurare i risultati dei nostri annunci su Google (visite e contatti che ne derivano) e mostrarli a chi ha visitato il sito.',
      },
      transfersOutsideEu: true,
      privacyPolicyUrl: 'https://policies.google.com/privacy',
      googleConsentMode: true,
    });
  }
  return trackers;
}

/** The labels of the conversions sent by the page, when valid. */
function adsConversions(cfg: AnalyticsConfig): {
  phone?: string;
  whatsapp?: string;
  form?: string;
} {
  const id = cfg.googleAds.conversionId;
  const label = (value: string) =>
    PATTERNS.adsLabel.test(value.trim()) ? `${id}/${value.trim()}` : undefined;
  const out = {
    phone: label(cfg.googleAds.phoneLabel),
    whatsapp: label(cfg.googleAds.whatsappLabel),
    form: label(cfg.googleAds.formLabel),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as typeof out;
}

/**
 * How Matomo starts. Anonymous: never cookies. Hybrid (1.2.0): no cookies
 * until the visitor accepts Statistics in the banner (then at once, without
 * reloading), and they are deleted when the consent is taken back; without
 * the banner, the same as anonymous. With consent the whole tracker waits.
 */
export function matomoStart(
  mode: AnalyticsConfig['matomo']['mode'],
  consentBanner: boolean,
): string {
  if (mode === 'consent') return '';
  if (mode === 'anonymous' || !consentBanner) return "_paq.push(['disableCookies']);";
  return "_paq.push(['requireCookieConsent']);(function(){var on=null;function sync(c){var yes=!!c&&c.indexOf('statistics')>=0;if(yes===on)return;on=yes;_paq.push([yes?'rememberCookieConsentGiven':'forgetCookieConsentGiven']);}var cc=window.cleitextConsent;if(cc&&cc.categories)sync(cc.categories);document.addEventListener('cleitext:consent',function(e){sync(e.detail&&e.detail.categories);});})();";
}

/**
 * The page view, or on the site's search results (`/search?q=`) a search of
 * Matomo, with how many results the page lists when it says so.
 */
const MATOMO_PAGE =
  "(function(){var q=/^\\/(?:[a-z]{2}\\/)?search\\/?$/.test(location.pathname)?new URLSearchParams(location.search).get('q'):null;_paq.push(q?['trackSiteSearch',q,false,false]:['trackPageView']);})();";

/**
 * Matomo events (1.3.0), without new cookies: a click on a phone number or an
 * email address (Contacts › Phone / Email, the page's path), the scroll depth
 * once per page view (Reading › 25%…100%), and what the page marks with
 * `data-cx-event="Category|Action|Name"` on a link or a button (clicked) or a
 * form (sent), or with `data-cx-event-view` on an element shown when the address
 * points at it (`#id`, e.g. a form's "sent" message); without a name, the page's
 * path. Plugins' scripts call `window.cxEvent(category, action, name)` and
 * `window.cxSearch(words, category, results)` when they exist (events on).
 * Italian pages get Italian names.
 */
export const MATOMO_EVENTS =
  "(function(){var it=/^it\\b/i.test(document.documentElement.lang||''),L=it?{c:'Contatti',p:'Telefono',e:'Email',r:'Lettura'}:{c:'Contacts',p:'Phone',e:'Email',r:'Reading'},path=location.pathname;function ev(c,a,n){_paq.push(['trackEvent',c,a,n||path]);}window.cxEvent=function(c,a,n){if(c&&a)ev(String(c).slice(0,100),String(a).slice(0,100),n?String(n).slice(0,200):'');};window.cxSearch=function(q,cat,n){q=String(q||'').trim().slice(0,100);if(q.length>1)_paq.push(['trackSiteSearch',q,cat?String(cat).slice(0,100):false,typeof n==='number'?n:false]);};function marked(el,attr){var p=(el.getAttribute(attr||'data-cx-event')||'').split('|');if(p[0]&&p[1]){cxEvent(p[0],p[1],p[2]);return true;}return false;}document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('a[href],button,[data-cx-event]'):null;if(!t)return;var m=t.closest('[data-cx-event]');if(m&&m.tagName!=='FORM'&&marked(m))return;if(t.tagName!=='A')return;var h=t.getAttribute('href')||'';if(/^tel:/i.test(h))ev(L.c,L.p);else if(/^mailto:/i.test(h))ev(L.c,L.e);},true);document.addEventListener('submit',function(e){var f=e.target;if(f&&f.getAttribute&&f.getAttribute('data-cx-event'))marked(f);},true);var shown={};function view(){var id=decodeURIComponent(location.hash.slice(1));var el=id&&document.getElementById(id);if(el&&!shown[id]&&el.getAttribute('data-cx-event-view')){shown[id]=1;marked(el,'data-cx-event-view');}}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',view);else view();addEventListener('hashchange',view);var done={};function sc(){var h=document.documentElement,max=h.scrollHeight-innerHeight,pct=max<=0?100:Math.round(scrollY/max*100);[25,50,75,100].forEach(function(m){if(pct>=m&&!done[m]){done[m]=1;ev(L.r,m+'%');}});if(done[100])removeEventListener('scroll',sc);}addEventListener('scroll',sc,{passive:true});})();";

/** A script that runs at once, or waits in the page for the consent to its category. */
function script(code: string, category: string | null, src?: string): string {
  const gate = category ? ` type="text/plain" data-cx-category="${category}"` : '';
  return src ? `<script${gate} async src="${src}"></script>` : `<script${gate}>${code}</script>`;
}

/** The tags of the active services for a page. */
export function headTags(cfg: AnalyticsConfig, consentBanner: boolean): string {
  const tags: string[] = [];
  if (cfg.searchConsole.enabled) {
    const token = verificationToken(cfg.searchConsole.token);
    if (PATTERNS.token.test(token))
      tags.push(`<meta name="google-site-verification" content="${token}">`);
  }
  if (cfg.bing.enabled) {
    const token = verificationToken(cfg.bing.token);
    if (PATTERNS.token.test(token)) tags.push(`<meta name="msvalidate.01" content="${token}">`);
  }
  for (const tracker of trackersOf(cfg)) {
    // Without the banner there is no way to ask: services that need consent stay off.
    if (tracker.requiresConsent && !consentBanner) continue;
    const category = tracker.requiresConsent ? tracker.category : null;
    if (tracker.id === 'analytics.matomo-cookies') continue;
    if (tracker.id === 'analytics.matomo') {
      const base = JSON.stringify(matomoBase(cfg.matomo.url));
      const site = JSON.stringify(cfg.matomo.siteId);
      tags.push(
        script(
          `var _paq=window._paq=window._paq||[];${matomoStart(cfg.matomo.mode, consentBanner)}${MATOMO_PAGE}_paq.push(['enableLinkTracking']);_paq.push(['enableHeartBeatTimer']);${cfg.matomo.events ? MATOMO_EVENTS : ''}(function(){var u=${base};_paq.push(['setTrackerUrl',u+'matomo.php']);_paq.push(['setSiteId',${site}]);var d=document,g=d.createElement('script'),s=d.getElementsByTagName('script')[0];g.async=true;g.src=u+'matomo.js';s.parentNode.insertBefore(g,s);})();`,
          category,
        ),
      );
    } else if (tracker.id === 'analytics.ga4') {
      const id = cfg.ga4.measurementId;
      tags.push(
        script('', category, `https://www.googletagmanager.com/gtag/js?id=${id}`),
        script(
          `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}');`,
          category,
        ),
      );
    } else if (tracker.id === 'analytics.gtm') {
      const id = cfg.gtm.containerId;
      tags.push(
        script(
          `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${id}');`,
          category,
        ),
      );
    } else if (tracker.id === 'analytics.ads') {
      // Its own copy of gtag.js under Marketing: with Google Analytics too, each
      // service loads only with the consent to its own category.
      const id = cfg.googleAds.conversionId;
      const conversions = adsConversions(cfg);
      const events = Object.keys(conversions).length
        ? `(function(c){function s(t){gtag('event','conversion',{send_to:t});}document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;var h=a.getAttribute('href')||'';if(c.phone&&/^tel:/i.test(h))s(c.phone);else if(c.whatsapp&&/^(https?:)?\\/\\/(wa\\.me|api\\.whatsapp\\.com|web\\.whatsapp\\.com)\\b|^whatsapp:/i.test(h))s(c.whatsapp);},true);if(c.form)document.addEventListener('submit',function(e){var f=e.target;if(f&&f.getAttribute&&f.getAttribute('role')!=='search'&&!/search/i.test(f.getAttribute('action')||''))s(c.form);},true);})(${JSON.stringify(conversions)});`
        : '';
      tags.push(
        script('', category, `https://www.googletagmanager.com/gtag/js?id=${id}`),
        script(
          `window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){dataLayer.push(arguments);};gtag('js',new Date());gtag('config','${id}');${events}`,
          category,
        ),
      );
    } else if (tracker.id === 'analytics.meta') {
      const id = cfg.metaPixel.pixelId;
      tags.push(
        script(
          `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');`,
          category,
        ),
      );
    }
  }
  return tags.join('');
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';
const bool = (value: unknown) => value === true;

function cleanConfig(input: unknown): AnalyticsConfig {
  const body = withDefaults((input ?? {}) as Partial<AnalyticsConfig>);
  return {
    matomo: {
      enabled: bool(body.matomo.enabled),
      url: matomoBase(text(body.matomo.url, 300)),
      siteId: text(body.matomo.siteId, 9),
      mode:
        body.matomo.mode === 'consent' || body.matomo.mode === 'hybrid'
          ? body.matomo.mode
          : 'anonymous',
      events: bool(body.matomo.events),
      retentionMonths: retentionMonths(body.matomo.retentionMonths),
    },
    ga4: {
      enabled: bool(body.ga4.enabled),
      measurementId: text(body.ga4.measurementId, 30).toUpperCase(),
    },
    gtm: {
      enabled: bool(body.gtm.enabled),
      containerId: text(body.gtm.containerId, 30).toUpperCase(),
      category: body.gtm.category === 'marketing' ? 'marketing' : 'statistics',
    },
    metaPixel: { enabled: bool(body.metaPixel.enabled), pixelId: text(body.metaPixel.pixelId, 20) },
    googleAds: {
      enabled: bool(body.googleAds.enabled),
      conversionId: text(body.googleAds.conversionId, 20).toUpperCase(),
      phoneLabel: text(body.googleAds.phoneLabel, 40),
      whatsappLabel: text(body.googleAds.whatsappLabel, 40),
      formLabel: text(body.googleAds.formLabel, 40),
    },
    searchConsole: {
      enabled: bool(body.searchConsole.enabled),
      token: verificationToken(text(body.searchConsole.token, 300)),
    },
    bing: {
      enabled: bool(body.bing.enabled),
      token: verificationToken(text(body.bing.token, 300)),
    },
  };
}

/** What is wrong with the settings of the active services, for the admin. */
function problems(cfg: AnalyticsConfig): string[] {
  const list: string[] = [];
  if (
    cfg.matomo.enabled &&
    (!matomoBase(cfg.matomo.url) || !PATTERNS.matomoSite.test(cfg.matomo.siteId))
  )
    list.push('matomo');
  if (cfg.ga4.enabled && !PATTERNS.ga4.test(cfg.ga4.measurementId)) list.push('ga4');
  if (cfg.gtm.enabled && !PATTERNS.gtm.test(cfg.gtm.containerId)) list.push('gtm');
  if (cfg.metaPixel.enabled && !PATTERNS.pixel.test(cfg.metaPixel.pixelId)) list.push('metaPixel');
  if (
    cfg.googleAds.enabled &&
    (!PATTERNS.ads.test(cfg.googleAds.conversionId) ||
      [cfg.googleAds.phoneLabel, cfg.googleAds.whatsappLabel, cfg.googleAds.formLabel].some(
        (label) => label.trim() !== '' && !PATTERNS.adsLabel.test(label.trim()),
      ))
  )
    list.push('googleAds');
  if (cfg.searchConsole.enabled && !PATTERNS.token.test(cfg.searchConsole.token))
    list.push('searchConsole');
  if (cfg.bing.enabled && !PATTERNS.token.test(cfg.bing.token)) list.push('bing');
  return list;
}

export default definePlugin({
  setup(ctx) {
    ctx.access.defineCapability('manage_analytics', {
      label: { en: 'Manage analytics', it: 'Gestire le statistiche' },
      roles: ['administrator'],
    });

    ctx.privacy.declareTrackers(async (siteId) => trackersOf(await config(ctx, siteId)));

    // After Privacy & GDPR (priority 10), which adds the banner and the Consent Mode defaults.
    ctx.hooks.filter(
      'render.html',
      async (html, context) => {
        context.tag('analytics');
        const cfg = await config(ctx, context.siteId);
        const tags = headTags(cfg, html.includes('id="cx-consent"'));
        if (!tags) return html;
        const end = html.search(/<\/head>/i);
        return end >= 0 ? `${html.slice(0, end)}${tags}${html.slice(end)}` : html;
      },
      { priority: 20 },
    );

    ctx.routes.api({
      method: 'GET',
      path: '/config',
      capability: 'manage_analytics',
      async handler(request) {
        const cfg = await config(ctx, request.siteId);
        return { body: { config: cfg, problems: problems(cfg) } };
      },
    });

    ctx.routes.api({
      method: 'PUT',
      path: '/config',
      capability: 'manage_analytics',
      async handler(request) {
        const cfg = cleanConfig(request.body);
        await ctx.storage.set(request.siteId, 'config', cfg);
        await ctx.cache.invalidate(request.siteId, CACHE_TAGS);
        return { body: { config: cfg, problems: problems(cfg) } };
      },
    });
  },
});
