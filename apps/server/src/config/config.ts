import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CATALOG_KEY, DEFAULT_CATALOG_URL } from '@cleitext/shared';
import { z } from 'zod';
import { parseTrustProxy, withCloudflare, type TrustProxy } from './trust-proxy.js';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

/**
 * Environment variables, validated at startup (docs/ARCHITECTURE.md §18.3).
 * The server refuses to start when the configuration is invalid.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
  /** Application role connection, subject to RLS. Never the table owner. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /**
   * Owner connection: never used by the web process itself, only handed to
   * the CLI it runs to install uploaded packages (RF-PLG-10).
   */
  DATABASE_ADMIN_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  /** Seconds before an unused connection is closed; 0 keeps them open (0.149.1). */
  DATABASE_IDLE_SECONDS: z.coerce.number().int().min(0).max(86_400).default(60),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /**
   * Proxies trusted for X-Forwarded-* (trust-proxy.ts): false, true (loopback
   * and private networks: nginx/Plesk, HAProxy), a number of hops, or a
   * comma-separated list of addresses and networks.
   */
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((value, ctx) => {
      const parsed = parseTrustProxy(value);
      if (parsed.ok) return parsed.value;
      ctx.addIssue({ code: 'custom', message: parsed.error });
      return z.NEVER;
    }),
  /** Also trust Cloudflare's published networks (the site is behind Cloudflare). */
  TRUST_CLOUDFLARE: booleanString.default(false),
  /** Secret for signed links (previews). Required in production, at least 32 characters. */
  APP_SECRET: z.string().min(32).optional(),
  /** Session lifetime without "remember me", and with it. */
  SESSION_TTL_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(12),
  SESSION_REMEMBER_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /**
   * Outgoing mail: `smtp://user:pass@host:587`, `smtps://…`, `sendmail://` (the
   * server's /usr/sbin/sendmail, or `sendmail:///path/to/sendmail`), `log://`
   * (print to the log, development) or `memory://` (kept in memory, tests).
   * Not set: the server's sendmail in production when there is one (as
   * WordPress does), the log otherwise.
   */
  MAIL_URL: z
    .string()
    .regex(
      /^(smtps?|sendmail|log|memory):\/\//,
      'Use smtp://, smtps://, sendmail://, log:// or memory://',
    )
    .optional(),
  /** Not set: each site sends as `"Site name" <no-reply@its domain>`. */
  MAIL_FROM: z.string().min(3).optional(),
  /** Uploaded files (disk storage driver). Relative paths start from the working directory. */
  MEDIA_PATH: z.string().min(1).default('cleitext-data/media'),
  /** Built admin (apps/admin/dist). Default: next to the server in the release. */
  ADMIN_PATH: z.string().min(1).optional(),
  /** Installed plugins (written by `cleitext plugin:install`). */
  PLUGINS_PATH: z.string().min(1).default('cleitext-data/plugins'),
  THEMES_PATH: z.string().min(1).default('cleitext-data/themes'),
  /**
   * Plugin code run while someone waits (a page, an API call, a hook): a
   * handler slower than this is abandoned (RF-PLG-06).
   */
  PLUGIN_HOOK_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5_000),
  /**
   * Plugin code run by background jobs (an import, core 0.82): the hooks it
   * calls may take this long each, still bounded so a hung one cannot block
   * the job forever.
   */
  PLUGIN_JOB_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(3_600_000).default(300_000),
  /** Plugins and themes can be uploaded from the admin (RF-PLG-10/12). */
  PLUGINS_INSTALL_FROM_UI: booleanString.default(true),
  /** Packages not signed by a registry (all uploads, for now) are accepted. */
  PLUGINS_ALLOW_UNSIGNED: booleanString.default(true),
  /** The signed index of the plugin and theme catalog; empty turns the catalog off. */
  CATALOG_URL: z.union([z.url({ protocol: /^https?$/ }), z.literal('')]).optional(),
  /** Ed25519 public key of the catalog (SPKI DER, base64). */
  CATALOG_PUBLIC_KEY: z.string().min(40).optional(),
  /** The registry the installation report goes to (catalog/install-report); empty turns it off. */
  INSTALL_REPORT_URL: z.union([z.url({ protocol: /^https?$/ }), z.literal('')]).optional(),
  /** The relay of the app's push notifications; empty turns them off. */
  CLEITEXT_PUSH_RELAY: z.union([z.url({ protocol: /^https?$/ }), z.literal('')]).optional(),
  /** The relay of Chriss base, the free AI of Cleitext sites; empty hides the preset. */
  CLEITEXT_AI_RELAY: z.union([z.url({ protocol: /^https?$/ }), z.literal('')]).optional(),
  /** Where updates come from (GitHub owner/name); empty turns the update check off. */
  UPDATES_REPO: z
    .string()
    .regex(/^([\w.-]+\/[\w.-]+)?$/)
    .optional(),
  /** SVG uploads, sanitized (RF-MED-09). Off by default, as in WordPress. */
  MEDIA_ALLOW_SVG: booleanString.default(false),
  MEDIA_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(20 * 1024 * 1024),
  /** Full-page cache for anonymous visitors: maximum pages kept (0 disables it). */
  PAGE_CACHE_MAX_ENTRIES: z.coerce.number().int().min(0).max(1_000_000).default(5_000),
  /** Safety lifetime of cached pages; changes invalidate them immediately anyway. */
  PAGE_CACHE_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(7 * 86_400)
    .default(3_600),
  /** How often scheduled entries are published; 0 disables it. */
  SCHEDULER_INTERVAL_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
  /**
   * A public demo (core 0.132): uploads, packages, updates, email and account
   * changes are refused, and the admin shows the demo account to sign in with.
   */
  CLEITEXT_DEMO: booleanString.default(false),
  /** The demo account shown on the sign-in page (email or username). */
  CLEITEXT_DEMO_LOGIN: z.string().max(200).optional(),
  CLEITEXT_DEMO_PASSWORD: z.string().max(200).optional(),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  database: { url: string; poolMax: number; idleSeconds: number; adminUrl: string | null };
  logLevel: string;
  /** The resolved trusted set, Cloudflare included; turned into Fastify's option by `fastifyTrustProxy`. */
  trustProxy: TrustProxy;
  session: { ttlHours: number; rememberDays: number };
  /** `from`: MAIL_FROM, or null (each site sends as itself). */
  mail: { url: string; from: string | null };
  schedulerIntervalSeconds: number;
  media: { path: string; maxBytes: number; allowSvg: boolean };
  /** `hookTimeoutMs`: interactive plugin code; `jobTimeoutMs`: plugin code in background jobs. */
  plugins: { path: string; hookTimeoutMs: number; jobTimeoutMs: number };
  themes: { path: string };
  packages: { installFromUi: boolean; allowUnsigned: boolean };
  /** Plugins → Add New and Themes → Add New (RF-PLG-07): an index signed with Ed25519. */
  catalog: { url: string; publicKey: string };
  updates: { repo: string };
  installReport: { url: string };
  /** Push notifications of the official app: where they are sent ('' = off). */
  push: { relayUrl: string };
  /** Chriss base, the free AI (the ai-relay plugin of cleitext.com): its address ('' = no preset). */
  ai: { relayUrl: string };
  /** Folder of the built admin, if the server serves it (production). */
  admin: { path: string | null };
  pageCache: { maxEntries: number; ttlSeconds: number };
  appSecret: string;
  /** A public demo (core 0.132): see `demoRefuses`. */
  demo: { enabled: boolean; login: string | null; password: string | null };
}

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const e = parsed.data;
  if (!e.APP_SECRET && e.NODE_ENV === 'production') {
    throw new ConfigError(['APP_SECRET: required in production (at least 32 random characters)']);
  }
  if (e.TRUST_CLOUDFLARE && typeof e.TRUST_PROXY === 'number') {
    throw new ConfigError([
      'TRUST_CLOUDFLARE: cannot be combined with a number of hops in TRUST_PROXY; use true or a list of addresses',
    ]);
  }
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    database: {
      url: e.DATABASE_URL,
      poolMax: e.DATABASE_POOL_MAX,
      idleSeconds: e.DATABASE_IDLE_SECONDS,
      adminUrl: e.DATABASE_ADMIN_URL ?? null,
    },
    logLevel: e.LOG_LEVEL,
    trustProxy: e.TRUST_CLOUDFLARE ? withCloudflare(e.TRUST_PROXY) : e.TRUST_PROXY,
    session: { ttlHours: e.SESSION_TTL_HOURS, rememberDays: e.SESSION_REMEMBER_DAYS },
    // A demo never sends email: whoever signs in could send it to anyone.
    mail: {
      url: e.CLEITEXT_DEMO ? 'log://' : (e.MAIL_URL ?? defaultMailUrl(e.NODE_ENV)),
      from: e.MAIL_FROM ?? null,
    },
    schedulerIntervalSeconds: e.SCHEDULER_INTERVAL_SECONDS,
    media: {
      path: resolve(e.MEDIA_PATH),
      maxBytes: e.MEDIA_MAX_BYTES,
      allowSvg: e.MEDIA_ALLOW_SVG,
    },
    plugins: {
      path: resolve(e.PLUGINS_PATH),
      hookTimeoutMs: e.PLUGIN_HOOK_TIMEOUT_MS,
      jobTimeoutMs: Math.max(e.PLUGIN_JOB_TIMEOUT_MS, e.PLUGIN_HOOK_TIMEOUT_MS),
    },
    themes: { path: resolve(e.THEMES_PATH) },
    packages: {
      installFromUi: e.PLUGINS_INSTALL_FROM_UI && !e.CLEITEXT_DEMO,
      allowUnsigned: e.PLUGINS_ALLOW_UNSIGNED,
    },
    catalog: {
      url: e.CATALOG_URL ?? (e.NODE_ENV === 'test' ? '' : DEFAULT_CATALOG_URL),
      publicKey: e.CATALOG_PUBLIC_KEY ?? DEFAULT_CATALOG_KEY,
    },
    // Tests never ask GitHub unless they say where.
    updates: { repo: e.UPDATES_REPO ?? (e.NODE_ENV === 'test' ? '' : 'faghy/cleitext') },
    installReport: {
      // Only real installations (production) report by default: never tests nor development.
      url: e.INSTALL_REPORT_URL ?? (e.NODE_ENV === 'production' ? DEFAULT_INSTALL_REPORT_URL : ''),
    },
    push: {
      // Tests never reach cleitext.com unless they say where.
      relayUrl: e.CLEITEXT_PUSH_RELAY ?? (e.NODE_ENV === 'test' ? '' : DEFAULT_PUSH_RELAY_URL),
    },
    ai: {
      // Tests never reach cleitext.com unless they say where.
      relayUrl: (
        e.CLEITEXT_AI_RELAY ?? (e.NODE_ENV === 'test' ? '' : DEFAULT_AI_RELAY_URL)
      ).replace(/\/+$/, ''),
    },
    admin: { path: adminPath(e.ADMIN_PATH) },
    pageCache: { maxEntries: e.PAGE_CACHE_MAX_ENTRIES, ttlSeconds: e.PAGE_CACHE_TTL_SECONDS },
    // Development and tests only: production refuses to start without one.
    appSecret: e.APP_SECRET ?? 'cleitext-development-secret-not-for-production',
    demo: {
      enabled: e.CLEITEXT_DEMO,
      login: e.CLEITEXT_DEMO ? e.CLEITEXT_DEMO_LOGIN?.trim() || null : null,
      password: e.CLEITEXT_DEMO ? e.CLEITEXT_DEMO_PASSWORD || null : null,
    },
  };
}

/** Where servers keep sendmail (Postfix, Exim…): Debian, RHEL, Plesk, cPanel. */
const SENDMAIL_PATHS = ['/usr/sbin/sendmail', '/usr/lib/sendmail'];

/**
 * MAIL_URL when it is not set: in production the server's sendmail, as
 * WordPress does with PHP's mail(), so password resets and invitations leave
 * without any setting; the log in development and tests, or without sendmail.
 */
export function defaultMailUrl(
  env: string,
  exists: (file: string) => boolean = existsSync,
): string {
  if (env !== 'production') return 'log://';
  const found = SENDMAIL_PATHS.find((file) => exists(file));
  if (!found) return 'log://';
  return found === SENDMAIL_PATHS[0] ? 'sendmail://' : `sendmail://${found}`;
}

/** The installation registry of cleitext.com (the Store plugin). */
export const DEFAULT_INSTALL_REPORT_URL = 'https://cleitext.com/api/v1/ext/store/v1/report';

/** The relay of push notifications on cleitext.com (the push-relay plugin). */
export const DEFAULT_PUSH_RELAY_URL = 'https://cleitext.com/api/v1/ext/push-relay/send';

/** Chriss base, the free AI of Cleitext sites (the ai-relay plugin on cleitext.com). */
export const DEFAULT_AI_RELAY_URL = 'https://cleitext.com/api/v1/ext/ai-relay';

/** The official catalog and its signing key (in @cleitext/shared: the CLI reads them too). */
export { DEFAULT_CATALOG_KEY, DEFAULT_CATALOG_URL };

/** Injection token for the validated configuration. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/** The built admin: ADMIN_PATH, or apps/admin/dist next to this server. */
function adminPath(value: string | undefined): string | null {
  const candidate = value
    ? resolve(value)
    : fileURLToPath(new URL('../../../admin/dist', import.meta.url));
  return existsSync(join(candidate, 'index.html')) ? candidate : null;
}
