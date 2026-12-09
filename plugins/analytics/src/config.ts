/** Settings of the Analytics plugin, shared by the server and the admin. */

export interface AnalyticsConfig {
  matomo: {
    enabled: boolean;
    /** Address of the Matomo installation, e.g. https://stats.example.com/ */
    url: string;
    siteId: string;
    /**
     * `anonymous`: no cookies, for aggregate statistics only, which the
     * Garante allows without consent; `consent`: with cookies, after consent;
     * `hybrid` (1.2.0): without cookies for everyone, and with cookies too
     * (returning visitors, visits) for those who accept statistics.
     */
    mode: 'anonymous' | 'consent' | 'hybrid';
    /**
     * Events (1.3.0): clicks on phone numbers and email addresses, the scroll
     * depth (25/50/75/100%) and what pages mark with `data-cx-event`.
     */
    events: boolean;
    /**
     * Retention (1.4.0): how many months Matomo keeps the raw data, as set in
     * Matomo (Privacy → Anonymize data → Delete old raw data). 0: not said.
     * Said in the privacy policy, in Matomo's purpose.
     */
    retentionMonths: number;
  };
  ga4: { enabled: boolean; measurementId: string };
  gtm: { enabled: boolean; containerId: string; category: 'statistics' | 'marketing' };
  metaPixel: { enabled: boolean; pixelId: string };
  /**
   * Google Ads (1.1.0): the base tag of an AW- conversion ID, and conversion
   * labels to send on a click on a phone number, on a WhatsApp link and when
   * a form is sent (empty: none).
   */
  googleAds: {
    enabled: boolean;
    conversionId: string;
    phoneLabel: string;
    whatsappLabel: string;
    formLabel: string;
  };
  searchConsole: { enabled: boolean; token: string };
  bing: { enabled: boolean; token: string };
}

export const DEFAULT_CONFIG: AnalyticsConfig = {
  matomo: {
    enabled: false,
    url: '',
    siteId: '1',
    mode: 'anonymous',
    events: false,
    retentionMonths: 0,
  },
  ga4: { enabled: false, measurementId: '' },
  gtm: { enabled: false, containerId: '', category: 'statistics' },
  metaPixel: { enabled: false, pixelId: '' },
  googleAds: { enabled: false, conversionId: '', phoneLabel: '', whatsappLabel: '', formLabel: '' },
  searchConsole: { enabled: false, token: '' },
  bing: { enabled: false, token: '' },
};

export function withDefaults(saved: Partial<AnalyticsConfig> | null): AnalyticsConfig {
  const value = saved ?? {};
  return {
    matomo: { ...DEFAULT_CONFIG.matomo, ...value.matomo },
    ga4: { ...DEFAULT_CONFIG.ga4, ...value.ga4 },
    gtm: { ...DEFAULT_CONFIG.gtm, ...value.gtm },
    metaPixel: { ...DEFAULT_CONFIG.metaPixel, ...value.metaPixel },
    googleAds: { ...DEFAULT_CONFIG.googleAds, ...value.googleAds },
    searchConsole: { ...DEFAULT_CONFIG.searchConsole, ...value.searchConsole },
    bing: { ...DEFAULT_CONFIG.bing, ...value.bing },
  };
}

export const PATTERNS = {
  ga4: /^G-[A-Z0-9]{4,20}$/,
  gtm: /^GTM-[A-Z0-9]{4,20}$/,
  pixel: /^\d{6,20}$/,
  ads: /^AW-\d{6,15}$/,
  adsLabel: /^[A-Za-z0-9_-]{4,40}$/,
  matomoSite: /^\d{1,9}$/,
  token: /^[A-Za-z0-9_.-]{8,128}$/,
};

/** A verification code, also when the whole `<meta …>` tag was pasted. */
export function verificationToken(value: string): string {
  const fromTag = /content\s*=\s*["']([^"']+)["']/i.exec(value)?.[1];
  return (fromTag ?? value).trim();
}

/** Months of retention as typed: a whole number from 1 to 120, else 0 (not said). */
export function retentionMonths(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= 120 ? n : 0;
}

/** The sentence on retention for the privacy policy, or '' when not set. */
export function retentionSentence(months: number): { en: string; it: string } | null {
  if (!months) return null;
  return {
    en: ` Data on individual visits collected by Matomo is kept for ${months} ${months === 1 ? 'month' : 'months'} and then deleted; only aggregate statistics, with no personal data, are kept.`,
    it: ` I dati delle singole visite raccolti da Matomo sono conservati per ${months} ${months === 1 ? 'mese' : 'mesi'} e poi cancellati; restano solo statistiche aggregate, senza dati personali.`,
  };
}

/** The Matomo address with a final slash, or '' when not a valid http(s) address. */
export function matomoBase(value: string): string {
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || /["'<>\s\\]/.test(url.href)) return '';
    url.search = '';
    url.hash = '';
    return url.href.replace(/(matomo\.php|matomo\.js|index\.php)$/, '').replace(/\/?$/, '/');
  } catch {
    return '';
  }
}
