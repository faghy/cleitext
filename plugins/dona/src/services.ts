/**
 * The donation services and how a site's settings become their links. Every
 * field takes what people have at hand: a username, or the address copied
 * from the service. No payment passes through the site: the buttons open the
 * service's own page, where the visitor pays.
 */

export interface Service {
  id: string;
  label: string;
  /** Hosts whose addresses are taken as they are (https only). */
  hosts: string[];
  /** The donation page of a username. */
  page?: (user: string) => string;
  /** Brand color of the icon (else the text color). */
  color?: string;
}

export const SERVICES: Service[] = [
  { id: 'paypal', label: 'PayPal', hosts: ['paypal.com', 'paypal.me'], color: '#0070e0' },
  {
    id: 'liberapay',
    label: 'Liberapay',
    hosts: ['liberapay.com'],
    page: (u) => `https://liberapay.com/${u}/donate`,
  },
  {
    id: 'stripe',
    label: 'Stripe',
    hosts: ['donate.stripe.com', 'buy.stripe.com'],
    color: '#635bff',
  },
  {
    id: 'kofi',
    label: 'Ko-fi',
    hosts: ['ko-fi.com'],
    page: (u) => `https://ko-fi.com/${u}`,
    color: '#ff5e5b',
  },
  {
    id: 'buymeacoffee',
    label: 'Buy Me a Coffee',
    hosts: ['buymeacoffee.com'],
    page: (u) => `https://buymeacoffee.com/${u}`,
  },
  {
    id: 'patreon',
    label: 'Patreon',
    hosts: ['patreon.com'],
    page: (u) => `https://www.patreon.com/${u}`,
  },
  {
    id: 'github',
    label: 'GitHub Sponsors',
    hosts: ['github.com'],
    page: (u) => `https://github.com/sponsors/${u}`,
  },
  {
    id: 'opencollective',
    label: 'Open Collective',
    hosts: ['opencollective.com'],
    page: (u) => `https://opencollective.com/${u}/donate`,
    color: '#1f87ff',
  },
];

export const BY_ID = new Map(SERVICES.map((s) => [s.id, s]));

const USER_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/;

/** An https address on one of the hosts (or their subdomains), else null. */
export function onHost(value: string, hosts: string[]): string | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  if (url.username || url.password) return null;
  url.protocol = 'https:';
  return url.href;
}

/** A username as people write it: `@name`, `name`, with spaces around. */
export function username(value: string): string | null {
  const user = value.trim().replace(/^@/, '').replace(/\/+$/, '');
  return USER_RE.test(user) ? user : null;
}

/**
 * The donation link of a service from what the site wrote: the service's
 * address, or a username. PayPal also takes the email of the account, a
 * PayPal.me name and the ID of a donate button. Null when it is not usable.
 */
export function serviceUrl(id: string, raw: unknown, currency = 'EUR'): string | null {
  const service = BY_ID.get(id);
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!service || !value) return null;
  if (id === 'paypal') return paypalUrl(value, currency);
  const url = onHost(value, service.hosts);
  if (url && (/^https?:\/\//i.test(value) || value.includes('/'))) return url;
  const user = username(value);
  return user && service.page ? service.page(user) : null;
}

export type PayPalKind = 'email' | 'me' | 'button' | 'link';

/** What a PayPal value is: an email, a PayPal.me name, a donate button ID or an address. */
export function paypalKind(value: string): PayPalKind | null {
  const v = value.trim();
  if (EMAIL_RE.test(v)) return 'email';
  if (/^[A-Z0-9]{10,20}$/.test(v)) return 'button';
  const url = onHost(v, ['paypal.com', 'paypal.me']);
  if (url && (/^https?:\/\//i.test(v) || v.includes('/') || /^(www\.)?paypal\.me/i.test(v))) {
    return /paypal\.me$/i.test(new URL(url).hostname) ? 'me' : 'link';
  }
  return null;
}

export function paypalUrl(value: string, currency = 'EUR', amount?: number): string | null {
  const v = value.trim();
  const kind = paypalKind(v);
  const money = amount && amount > 0 ? amount : undefined;
  if (kind === 'email') {
    const q = new URLSearchParams({ business: v, currency_code: currency });
    if (money) q.set('amount', String(money));
    return `https://www.paypal.com/donate/?${q}`;
  }
  if (kind === 'button') return `https://www.paypal.com/donate/?hosted_button_id=${v}`;
  if (kind === 'me') {
    const url = new URL(onHost(v, ['paypal.me'])!);
    const name = url.pathname.split('/').filter(Boolean)[0];
    if (!name || !USER_RE.test(name)) return null;
    return `https://www.paypal.me/${name}${money ? `/${money}${currency}` : ''}`;
  }
  if (kind === 'link') return onHost(v, ['paypal.com']);
  return null;
}

/** Whether a PayPal value takes an amount chosen on the site (not a donate button). */
export const paypalTakesAmount = (value: string): boolean => {
  const kind = paypalKind(value);
  return kind === 'email' || kind === 'me';
};

/** Suggested amounts from text like `5, 10, 25` (at most 6, positive, two decimals). */
export function amounts(raw: unknown): number[] {
  if (typeof raw !== 'string') return [];
  const out: number[] = [];
  for (const part of raw.split(/[;\s]+|,(?!\d{1,2}(?:\D|$))/)) {
    if (part.includes('-')) continue;
    const n = Number(part.replace(',', '.').replace(/[^\d.]/g, ''));
    if (Number.isFinite(n) && n > 0 && n < 1_000_000 && !out.includes(n))
      out.push(Math.round(n * 100) / 100);
  }
  return out.slice(0, 6);
}

/** An IBAN without spaces, upper case, when its check digits are right. */
export function iban(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) return null;
  const digits = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, (c) =>
    String(c.charCodeAt(0) - 55),
  );
  let rest = 0;
  for (const ch of digits) rest = (rest * 10 + Number(ch)) % 97;
  return rest === 1 ? v : null;
}

/** An IBAN in groups of four, as it is printed. */
export const ibanGroups = (value: string): string => value.replace(/(.{4})(?=.)/g, '$1 ');

/** The tax code of a body for the 5×1000: 11 digits (or the 16 characters of a person). */
export function taxCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.replace(/\s/g, '').toUpperCase();
  return /^\d{11}$/.test(v) || /^[A-Z0-9]{16}$/.test(v) ? v : null;
}

/** A Bitcoin address (legacy, P2SH or bech32). */
export function bitcoin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().replace(/^bitcoin:/i, '');
  return /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(v) ? v : null;
}

/** A custom link: https (or http) only. */
export function customUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}
