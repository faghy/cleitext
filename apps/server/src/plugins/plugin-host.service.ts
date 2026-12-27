import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  afterCommit,
  contentTypes,
  detached,
  entries,
  mutedEmails,
  newId,
  plugins,
  pluginSites,
  revisions,
  roles,
  settings,
  siteDomains,
  siteMembers,
  sitePlugins,
  superAdmins,
  taxonomies,
  users,
  withContext,
  type DatabaseClient,
  type SiteTransaction,
} from '@cleitext/db';
import {
  CUSTOM_FIELD_TYPE_RE,
  fieldDefinitionSchema,
  fieldGroupSchema,
  fieldListSchema,
  fieldsValidator,
  labelText,
  locationRulesSchema,
  mayMatchType,
  registerFieldType,
  typesLocation,
  unregisterFieldType,
  type FieldDefinition,
  type FieldGroupInput,
  type FieldGroupView,
  type FieldTypeDefinition,
  type Label,
  optionsPageSchema,
  type OptionsPageInput,
  type OptionsPageView,
} from '@cleitext/shared';
import {
  pluginManifestSchema,
  SDK_VERSION,
  type Actions,
  type AiContextSection,
  type AiEditorDefinition,
  type AiToolDefinition,
  type ApiRoute,
  type ContentTypeDefinition,
  type ConversionInput,
  type ConversionReversalInput,
  type ContentProducer,
  type ContentProducerInfo,
  type DynamicSource,
  type ProduceRequest,
  type ServiceFunctions,
  type ReferralCapture,
  type ErasureResult,
  type FieldGroupDefinition,
  type FormChallengeContext,
  type FormSources,
  type FormVerifyContext,
  type FormVerifyResult,
  type FormReleasedEvent,
  type LanguageProvider,
  type MailDeliverResult,
  type OutgoingMail,
  type PersonalDataEraser,
  type PersonalDataExporter,
  type PersonalDataGroup,
  type CookieDeclaration,
  type DeclaredCookie,
  type TrackerDeclaration,
  type Filters,
  type PluginBlockDefinition,
  type PublicAsset,
  type PluginDefinition,
  type PluginManifest,
  type PublicRoute,
  type TaxonomyDefinition,
  type ThemeExtension,
} from '@cleitext/plugin-sdk';
import type { ThemeDefinition } from '@cleitext/theme-sdk';
import { installServerSharedModules } from '@cleitext/plugin-sdk/host';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import semver from 'semver';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { blockRegistry } from '../content/block-registry.js';
import { DATABASE } from '../database/database.module.js';
import { PageCacheService } from '../public/page-cache.service.js';
import { createPluginContext, type PluginServices } from './plugin-context.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import {
  EMAIL_EVERY_MS,
  isTimeout,
  RETRY_AFTER_MS,
  RETRY_COOLDOWN_MS,
  Throttle,
  TimeoutLedger,
  usagePatterns,
} from './plugin-watchdog.js';
import { compileRoute, type CompiledRoute } from './route-matcher.js';
import { extendTheme } from '../themes/theme-extensions.js';
import { orderPluginSlugs } from './plugin-order.js';
import { hookDeadline } from './hook-deadline.js';
import { cleanCapture, cleanConversion, cleanReversal, type SiteCapture } from './conversions.js';

/** Default priority of hooks, as in WordPress. */
const DEFAULT_PRIORITY = 10;
/**
 * Plugin code is bounded in time (RF-PLG-06): a handler slower than the
 * limit is abandoned (its plugin keeps running). The limit is the server's
 * `PLUGIN_HOOK_TIMEOUT_MS` (5 s) when someone waits for the answer, and
 * `PLUGIN_JOB_TIMEOUT_MS` (5 minutes) for hooks called by background jobs
 * such as an import (core 0.82): `{ timeout: 'job' }`.
 */
export interface HookTimeout {
  /** `long`: three times a job's, for producers of entries (plugin API 1.70). */
  timeout?: 'interactive' | 'job' | 'long';
}
/** RF-PLG-05: this many failures on a site within the window deactivate the plugin there. */
const FAILURE_LIMIT = 10;
const FAILURE_WINDOW_MS = 5 * 60 * 1000;
/** Settings namespace and key of the Dashboard notices about deactivated plugins. */
export const PLUGIN_NOTICES = { namespace: 'plugins', key: 'notices' } as const;
const ACTIVE_CACHE_MS = 30_000;
/** Delay of the first pass of the scheduled tasks after start-up. */
export const FIRST_RUN_DELAY_MS = 5_000;

export interface HookRegistration {
  plugin: string;
  kind: 'action' | 'filter';
  name: string;
  priority: number;
  order: number;
  handler: (value: unknown, context: unknown) => unknown;
}

export interface PluginStats {
  calls: number;
  errors: number;
  totalMs: number;
  lastError: string | null;
}

/** A plugin installed on this server, with what it registered. */
export interface LoadedPlugin {
  slug: string;
  version: string;
  manifest: PluginManifest;
  dir: string;
  definition: PluginDefinition | null;
  status: 'loaded' | 'error';
  error: string | null;
  types: ContentTypeDefinition[];
  taxonomies: TaxonomyDefinition[];
  /** `ctx.content.registerFieldGroup` and `ctx.fields.addGroup` (with rules since API 1.47). */
  fieldGroups: FieldGroupDefinition[];
  /** `ctx.fields.provideGroups` (plugin API 1.47): groups computed per site. */
  groupProviders: ((siteId: string) => FieldGroupInput[] | Promise<FieldGroupInput[]>)[];
  /** `ctx.fields.registerType` (plugin API 1.47). */
  fieldTypes: FieldTypeDefinition[];
  /** `ctx.fields.addOptionsPage` (plugin API 1.48). */
  optionsPages: OptionsPageInput[];
  /** `ctx.dynamic` (plugin API 1.47). */
  dynamicSources: DynamicSource[];
  /** Producers of entries for calendar plugins (plugin API 1.70). */
  producers: ContentProducer[];
  /** Functions offered to other plugins, by service name (plugin API 1.73). */
  services: Map<string, ServiceFunctions>;
  dynamicProviders: ((siteId: string) => DynamicSource[] | Promise<DynamicSource[]>)[];
  blocks: PluginBlockDefinition<Record<string, unknown>, unknown>[];
  apiRoutes: (ApiRoute & { compiled: CompiledRoute })[];
  publicRoutes: (PublicRoute & { compiled: CompiledRoute })[];
  settings: { fields: FieldDefinition[]; title?: unknown; capability?: string } | null;
  capabilities: Map<string, { label: unknown; roles: string[] }>;
  hooks: HookRegistration[];
  /** Set by `ctx.languages.provide` (permission `languages`). */
  languageProvider: LanguageProvider | null;
  /** Registered with `ctx.privacy` (GDPR requests). */
  exporters: PersonalDataExporter[];
  erasers: PersonalDataEraser[];
  /** Registered with `ctx.privacy.declareTrackers`. */
  trackerProviders: ((siteId: string) => TrackerDeclaration[] | Promise<TrackerDeclaration[]>)[];
  /** Registered with `ctx.privacy.declareCookies` (plugin API 1.80). */
  cookieProviders: ((siteId: string) => CookieDeclaration[] | Promise<CookieDeclaration[]>)[];
  /** Files of the `public` folder added to public pages (`ctx.assets.enqueue`). */
  assets: PublicAsset[];
  /** `ctx.referrals.capture` (plugin API 1.58). */
  referralProviders: ((
    siteId: string,
  ) => ReferralCapture | null | Promise<ReferralCapture | null>)[];
  /** Registered with `ctx.schedule.every` (plugin API 1.18). */
  schedules: { name: string; minutes: number; handler: (siteId: string) => Promise<void> | void }[];
  /** Registered with `ctx.themes.extend` (plugin API 1.32). */
  themeExtensions: { theme: string; extension: ThemeExtension }[];
  /** Registered with `ctx.ai` (plugin API 1.40): what AI assistants learn and can use. */
  ai: { editors: AiEditorDefinition[]; sections: AiContextSection[]; tools: AiToolDefinition[] };
  stats: PluginStats;
}

export class PluginError extends Error {}

/**
 * Loads installed plugins and runs them (docs/ARCHITECTURE.md §11): hooks,
 * content types, blocks, routes, settings and capabilities. Plugins are
 * installed globally and activated per site; everything they add is only
 * visible on sites where they are active.
 *
 * Installing or updating a plugin from the CLI notifies every process,
 * which reloads its plugins without restarting.
 */
@Injectable()
export class PluginHost implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Plugins');
  private loaded = new Map<string, LoadedPlugin>();
  private readonly active = new Map<string, { slugs: Set<string>; expiresAt: number }>();
  private readonly synced = new Set<string>();
  private generation = 0;
  private hookOrder = 0;
  private services: PluginServices | null = null;
  private retry: NodeJS.Timeout | undefined;
  /** Recent failures per plugin and site (`slug:siteId`), for RF-PLG-05. */
  private readonly failures = new Map<string, number[]>();
  private readonly disabling = new Set<string>();
  /** Time limits passed by plugins in the last minutes: load, when several pass them (0.135.1). */
  private readonly timeouts = new TimeoutLedger();
  /** Plugins turned off for being slow, turned on again at `at` (by `slug:siteId`). */
  private readonly retries = new Map<string, { siteId: string; slug: string; at: number }>();
  /** When each plugin was last given a new try, by `slug:siteId`. */
  private readonly retried = new Map<string, number>();
  private readonly emails = new Throttle(EMAIL_EVERY_MS);
  private retryTimer: NodeJS.Timeout | undefined;
  private ticker: NodeJS.Timeout | undefined;
  /** First pass of the scheduled tasks, soon after the plugins load (0.149.0). */
  private firstRun: NodeJS.Timeout | undefined;
  /** When each scheduled task last ran, by `slug:name:siteId`. */
  private readonly lastRuns = new Map<string, number>();
  /** Themes with their plugins' extensions, by plugin set (warnings logged once). */
  private loads = 0;
  private readonly extendedThemes = new WeakMap<ThemeDefinition, Map<string, ThemeDefinition>>();

  constructor(
    @Inject(DATABASE) private readonly database: DatabaseClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly cache: PageCacheService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  /** Late binding of the services plugins use (avoids circular providers). */
  bind(services: PluginServices): void {
    this.services = services;
  }

  onApplicationShutdown(): void {
    clearTimeout(this.retry);
    clearInterval(this.ticker);
    clearTimeout(this.firstRun);
    clearInterval(this.retryTimer);
  }

  onApplicationBootstrap(): void {
    this.cache.onPluginsChange(() => {
      void this.reload().catch((error: unknown) =>
        this.logger.error(`Reload failed: ${String(error)}`),
      );
    });
    // After the change is saved, outside the transaction that made it.
    this.cache.onInvalidate((siteId, tags) => {
      if (tags.includes('referrals') || tags.includes('site')) this.forgetReferralCaptures(siteId);
      if (this.loaded.size === 0) return;
      detached(() => setImmediate(() => void this.emit('cache.invalidated', { tags }, siteId)));
    });
    const seconds = this.config.schedulerIntervalSeconds;
    if (seconds > 0) {
      this.ticker = setInterval(() => void this.runSchedules(), Math.max(seconds, 30) * 1000);
      this.ticker.unref();
    }
    this.cache.onSiteChange(() => {
      this.active.clear();
      // A plugin activated for the whole network adds its types on every site.
      this.synced.clear();
    });
  }

  /**
   * Runs the plugins' scheduled tasks that are due (`ctx.schedule.every`),
   * for each site where their plugin is active. Returns how many ran.
   */
  async runSchedules(now = Date.now()): Promise<number> {
    const scheduled = [...this.loaded.values()].filter(
      (p) => p.status === 'loaded' && p.schedules.length > 0,
    );
    if (scheduled.length === 0) return 0;
    let ran = 0;
    try {
      const pairs = await pluginSites(this.database.db);
      for (const plugin of scheduled) {
        for (const { siteId } of pairs.filter((p) => p.slug === plugin.slug)) {
          for (const task of plugin.schedules) {
            const key = `${plugin.slug}:${task.name}:${siteId}`;
            if (now - (this.lastRuns.get(key) ?? 0) < task.minutes * 60_000) continue;
            this.lastRuns.set(key, now);
            ran++;
            await this.runHook({ plugin: plugin.slug, name: `schedule ${task.name}`, siteId }, () =>
              task.handler(siteId),
            );
          }
        }
      }
    } catch (error) {
      this.logger.error(`Scheduled tasks failed: ${describeError(error)}`);
    }
    return ran;
  }

  // ---- Loading ------------------------------------------------------------------------

  /** Loads every installed plugin. A plugin that fails is reported, not fatal. */
  async load(): Promise<void> {
    await installServerSharedModules();
    let rows: (typeof plugins.$inferSelect)[];
    try {
      rows = await this.database.db.select().from(plugins).orderBy(plugins.slug);
    } catch (error) {
      // The server still starts (health checks report the database); plugins load later.
      this.logger.error(`Cannot read installed plugins, retrying in 10 s: ${describeError(error)}`);
      clearTimeout(this.retry);
      this.retry = setTimeout(() => void this.reload().catch(() => {}), 10_000);
      this.retry.unref();
      return;
    }
    const next = new Map<string, LoadedPlugin>();
    this.generation++;
    for (const row of rows) {
      next.set(row.slug, await this.loadOne(row.slug, row.version));
    }
    for (const plugin of this.loaded.values()) {
      for (const block of plugin.blocks) blockRegistry.unregister(block.type);
      for (const type of plugin.fieldTypes) unregisterFieldType(type.type);
    }
    this.loaded = next;
    this.loads++;
    for (const plugin of next.values()) {
      for (const block of plugin.blocks) registerBlockDefinition(block);
      for (const type of plugin.fieldTypes) registerFieldType(type);
    }
    this.active.clear();
    this.synced.clear();
    const summary = [...next.values()].map(
      (p) => `${p.slug}@${p.version}${p.status === 'error' ? ' (error)' : ''}`,
    );
    if (summary.length) this.logger.log(`Plugins: ${summary.join(', ')}`);
    // Hosts that stop idle processes within a minute (e.g. Passenger with a small
    // pool) would otherwise never reach the first tick: queues and imports stall.
    if (this.loads === 1 && this.config.schedulerIntervalSeconds > 0) {
      this.firstRun = setTimeout(() => void this.runSchedules(), FIRST_RUN_DELAY_MS);
      this.firstRun.unref();
    }
  }

  /**
   * Reloads one after the other: one started earlier (e.g. on another
   * process's notice) never ends after a later one with the plugins of before.
   */
  private reloads: Promise<void> = Promise.resolve();

  /** Reloads plugins after an install, update or uninstall (in every process). */
  async reload(): Promise<void> {
    const run = this.reloads.then(() => this.load());
    this.reloads = run.catch(() => {});
    await run;
    this.cache.clearLocal();
  }

  private async loadOne(slug: string, version: string): Promise<LoadedPlugin> {
    const dir = path.join(this.config.plugins.path, slug);
    const plugin: LoadedPlugin = {
      slug,
      version,
      manifest: {
        slug,
        name: slug,
        version,
        apiVersion: '',
        license: 'GPL-2.0-or-later',
        permissions: [],
        capabilities: [],
      },
      dir,
      definition: null,
      status: 'loaded',
      error: null,
      types: [],
      taxonomies: [],
      fieldGroups: [],
      groupProviders: [],
      fieldTypes: [],
      optionsPages: [],
      dynamicSources: [],
      producers: [],
      services: new Map(),
      dynamicProviders: [],
      blocks: [],
      apiRoutes: [],
      publicRoutes: [],
      settings: null,
      capabilities: new Map(),
      hooks: [],
      languageProvider: null,
      exporters: [],
      erasers: [],
      trackerProviders: [],
      cookieProviders: [],
      assets: [],
      referralProviders: [],
      schedules: [],
      themeExtensions: [],
      ai: { editors: [], sections: [], tools: [] },
      stats: { calls: 0, errors: 0, totalMs: 0, lastError: null },
    };
    try {
      const { readFile } = await import('node:fs/promises');
      const manifestFile = path.join(dir, 'cleitext.plugin.json');
      if (!existsSync(manifestFile)) throw new PluginError(`Files missing in ${dir}`);
      plugin.manifest = pluginManifestSchema.parse(
        JSON.parse(await readFile(manifestFile, 'utf8')),
      );
      if (plugin.manifest.slug !== slug) throw new PluginError('Manifest slug does not match');
      if (!semver.satisfies(SDK_VERSION, plugin.manifest.apiVersion)) {
        throw new PluginError(
          `Needs plugin API ${plugin.manifest.apiVersion}; this server has ${SDK_VERSION}`,
        );
      }
      if (plugin.manifest.server) {
        const file = path.join(dir, plugin.manifest.server);
        // A new URL per load, so that a reload picks up updated code.
        const url = `${pathToFileURL(file).href}?v=${encodeURIComponent(plugin.manifest.version)}&g=${this.generation}`;
        const module = (await import(url)) as { default?: PluginDefinition };
        if (!module.default || typeof module.default.setup !== 'function') {
          throw new PluginError('The server entry must export definePlugin({ setup }) as default');
        }
        plugin.definition = module.default;
        await module.default.setup(createPluginContext(plugin, this));
      }
    } catch (error) {
      plugin.status = 'error';
      plugin.error = error instanceof Error ? error.message : String(error);
      // Nothing half-registered stays around.
      Object.assign(plugin, {
        types: [],
        taxonomies: [],
        fieldGroups: [],
        groupProviders: [],
        fieldTypes: [],
        optionsPages: [],
        dynamicSources: [],
        producers: [],
        services: new Map(),
        dynamicProviders: [],
        blocks: [],
        apiRoutes: [],
        publicRoutes: [],
        settings: null,
        hooks: [],
        languageProvider: null,
        exporters: [],
        erasers: [],
        trackerProviders: [],
        cookieProviders: [],
        assets: [],
        referralProviders: [],
        schedules: [],
        themeExtensions: [],
      });
      plugin.capabilities.clear();
      this.logger.error(`Plugin ${slug} could not be loaded: ${plugin.error}`);
    }
    return plugin;
  }

  // ---- Registration (called by plugin contexts during setup) --------------------------

  addHook(
    plugin: LoadedPlugin,
    kind: 'action' | 'filter',
    name: string,
    handler: HookRegistration['handler'],
    priority?: number,
  ): void {
    plugin.hooks.push({
      plugin: plugin.slug,
      kind,
      name,
      handler,
      priority: priority ?? DEFAULT_PRIORITY,
      order: this.hookOrder++,
    });
  }

  addPrivacyHandler(
    plugin: LoadedPlugin,
    kind: 'exporter' | 'eraser',
    handler: PersonalDataExporter | PersonalDataEraser,
  ): void {
    if (handler.id !== plugin.slug && !handler.id.startsWith(`${plugin.slug}.`)) {
      throw new PluginError(
        `Privacy ${kind} ids must start with the plugin slug ("${plugin.slug}")`,
      );
    }
    if (kind === 'exporter') plugin.exporters.push(handler as PersonalDataExporter);
    else plugin.erasers.push(handler as PersonalDataEraser);
  }

  /** Referral captures by site (plugin API 1.58), for a short while: asked on every public request. */
  private readonly captures = new Map<string, { list: SiteCapture[]; expiresAt: number }>();

  /**
   * What the plugins active on a site capture of referral links (plugin
   * API 1.58): one parameter per plugin, never the same twice (the first
   * plugin keeps it). Kept 30 seconds; a change of the `referrals` or `site`
   * cache tag forgets it at once in this process.
   */
  async referralCaptures(siteId: string): Promise<SiteCapture[]> {
    const cached = this.captures.get(siteId);
    if (cached && cached.expiresAt > Date.now()) return cached.list;
    const list: SiteCapture[] = [];
    for (const plugin of await this.activePlugins(siteId)) {
      for (const provider of plugin.referralProviders.slice(0, 1)) {
        const outcome = await this.runHook(
          { plugin: plugin.slug, name: 'referrals.capture', siteId },
          () => provider(siteId),
        );
        const capture = outcome.ok ? cleanCapture(plugin.slug, outcome.value) : null;
        if (capture && !list.some((c) => c.param === capture.param)) list.push(capture);
      }
    }
    if (this.captures.size > 5000) this.captures.clear();
    this.captures.set(siteId, { list, expiresAt: Date.now() + ACTIVE_CACHE_MS });
    return list;
  }

  /** Forgets the referral captures of a site (its settings changed). */
  forgetReferralCaptures(siteId: string): void {
    this.captures.delete(siteId);
  }

  /**
   * A conversion announced by a plugin (`ctx.conversions`, plugin API
   * 1.58): checked now, delivered to the listeners once the transaction
   * it was announced in committed (at once outside one), each listener on
   * its own with the time of a background job. Never throws: an invalid
   * one is logged and dropped.
   */
  announceConversion(
    plugin: string,
    siteId: string,
    kind: 'paid' | 'reversed',
    input: ConversionInput | ConversionReversalInput,
  ): void {
    let event;
    try {
      event =
        kind === 'paid'
          ? cleanConversion(plugin, input as ConversionInput)
          : cleanReversal(plugin, input as ConversionReversalInput);
    } catch (error) {
      this.logger.error(`Plugin ${plugin}: conversion not announced: ${describeError(error)}`);
      return;
    }
    const name = kind === 'paid' ? 'conversion.paid' : 'conversion.reversed';
    afterCommit(() => {
      void this.emit(name, event as never, siteId, undefined, { timeout: 'job' }).catch(
        (error: unknown) => this.logger.error(`Delivering ${name} failed: ${describeError(error)}`),
      );
    });
  }

  /** The trackers that the plugins active on a site add to it, with their rules. */
  async trackers(siteId: string): Promise<TrackerDeclaration[]> {
    const result: TrackerDeclaration[] = [];
    for (const plugin of await this.activePlugins(siteId)) {
      for (const provider of plugin.trackerProviders) {
        try {
          for (const tracker of await provider(siteId)) {
            if (tracker.id === plugin.slug || tracker.id.startsWith(`${plugin.slug}.`)) {
              result.push(tracker);
            }
          }
        } catch (error) {
          this.logger.error(`Trackers of ${plugin.slug} failed: ${String(error)}`);
        }
      }
    }
    return result;
  }

  /**
   * The technical cookies that the plugins active on a site declare (plugin
   * API 1.80): only names of their own (`<slug>_…`), as they may set.
   */
  async declaredCookies(siteId: string): Promise<DeclaredCookie[]> {
    const result: DeclaredCookie[] = [];
    for (const plugin of await this.activePlugins(siteId)) {
      for (const provider of plugin.cookieProviders) {
        try {
          for (const cookie of await provider(siteId)) {
            if (
              typeof cookie?.name === 'string' &&
              cookie.name.startsWith(`${plugin.slug.replace(/-/g, '_')}_`) &&
              cookie.duration &&
              cookie.purpose
            )
              result.push({ ...cookie, plugin: plugin.slug });
          }
        } catch (error) {
          this.logger.error(`Cookies of ${plugin.slug} failed: ${String(error)}`);
        }
      }
    }
    return result;
  }

  /** GDPR access request: the core's data, then each active plugin's. */
  async exportPersonalData(siteId: string, email: string) {
    const address = email.trim().toLowerCase();
    const results: { source: string; label: Label; groups: PersonalDataGroup[] }[] = [
      {
        source: 'core',
        label: { en: 'Account', it: 'Account' },
        groups: await this.pluginServices.corePersonalData(siteId, address),
      },
    ];
    for (const plugin of await this.activePlugins(siteId)) {
      for (const exporter of plugin.exporters) {
        try {
          results.push({
            source: exporter.id,
            label: exporter.label,
            groups: await exporter.export(siteId, address),
          });
        } catch (error) {
          this.logger.error(`Privacy exporter ${exporter.id} failed: ${String(error)}`);
          results.push({
            source: exporter.id,
            label: exporter.label,
            groups: [
              {
                id: `${exporter.id}.error`,
                label: { en: 'Error', it: 'Errore' },
                items: [{ error: 'This source could not be read.' }],
              },
            ],
          });
        }
      }
    }
    return results;
  }

  /** GDPR erasure request: each active plugin erases its data; accounts stay (Users). */
  async erasePersonalData(siteId: string, email: string) {
    const address = email.trim().toLowerCase();
    const account = (await this.pluginServices.corePersonalData(siteId, address)).some(
      (group) => group.id === 'core.account',
    );
    const results: ({ source: string; label: Label } & ErasureResult)[] = [
      {
        source: 'core',
        label: { en: 'Account', it: 'Account' },
        removed: 0,
        retained: account ? 1 : 0,
        messages: account
          ? ['The user account is kept: delete it from Users if it should go too.']
          : [],
      },
      {
        source: 'core.comments',
        label: { en: 'Comments and likes', it: 'Commenti e mi piace' },
        ...(await this.pluginServices.eraseCommunityData(siteId, address)),
      },
      {
        source: 'core.fields',
        label: { en: 'Profile fields', it: 'Campi del profilo' },
        ...(await this.pluginServices.eraseUserFields(siteId, address)),
      },
    ];
    for (const plugin of await this.activePlugins(siteId)) {
      for (const eraser of plugin.erasers) {
        try {
          results.push({
            source: eraser.id,
            label: eraser.label,
            ...(await eraser.erase(siteId, address)),
          });
        } catch (error) {
          this.logger.error(`Privacy eraser ${eraser.id} failed: ${String(error)}`);
          results.push({
            source: eraser.id,
            label: eraser.label,
            removed: 0,
            retained: 0,
            messages: ['This source could not be erased: try again or check the server log.'],
          });
        }
      }
    }
    return results;
  }

  addType(plugin: LoadedPlugin, definition: ContentTypeDefinition): void {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(definition.slug)) {
      throw new PluginError(`Invalid content type slug "${definition.slug}"`);
    }
    if (['page', 'article'].includes(definition.slug)) {
      throw new PluginError(`The content type "${definition.slug}" belongs to the core`);
    }
    fieldListSchema.parse(definition.fields ?? []);
    plugin.types.push(definition);
  }

  addThemeExtension(plugin: LoadedPlugin, theme: string, extension: ThemeExtension): void {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(theme)) {
      throw new PluginError(`Invalid theme slug "${theme}"`);
    }
    // Each field is checked like a plugin's; a theme's options run to hundreds, so no cap of 100.
    const settings = extension.settings ?? [];
    z.array(fieldDefinitionSchema).max(5000).parse(settings);
    if (new Set(settings.map((f) => f.name)).size !== settings.length) {
      throw new PluginError('Field names of a theme extension must be unique');
    }
    plugin.themeExtensions.push({ theme, extension });
  }

  addTaxonomy(plugin: LoadedPlugin, definition: TaxonomyDefinition): void {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(definition.slug)) {
      throw new PluginError(`Invalid taxonomy slug "${definition.slug}"`);
    }
    if (['category', 'tag'].includes(definition.slug)) {
      throw new PluginError(`The taxonomy "${definition.slug}" belongs to the core`);
    }
    fieldListSchema.parse(definition.fields ?? []);
    plugin.taxonomies.push(definition);
  }

  addFieldGroup(plugin: LoadedPlugin, definition: FieldGroupDefinition): void {
    assertPluginGroupId(plugin.slug, definition.id);
    if (definition.location !== undefined) locationRulesSchema.parse(definition.location);
    else if (!Array.isArray(definition.types)) {
      throw new PluginError(`The field group "${definition.id}" needs types or location rules`);
    }
    fieldListSchema.parse(definition.fields);
    // Added again (`ctx.fields.addGroup` at any time): the new one replaces it.
    plugin.fieldGroups = [...plugin.fieldGroups.filter((g) => g.id !== definition.id), definition];
  }

  removeFieldGroup(plugin: LoadedPlugin, id: string): void {
    plugin.fieldGroups = plugin.fieldGroups.filter((g) => g.id !== id);
  }

  addFieldType(plugin: LoadedPlugin, definition: FieldTypeDefinition): void {
    const type = String(definition?.type);
    if (!CUSTOM_FIELD_TYPE_RE.test(type) || !type.startsWith(`${plugin.slug}/`)) {
      throw new PluginError(`Field types must be named "${plugin.slug}/<name>"`);
    }
    plugin.fieldTypes = [...plugin.fieldTypes.filter((t) => t.type !== type), definition];
    // Plugins loaded after the first load (a reload swaps them all at once).
    if (this.loaded.get(plugin.slug) === plugin) registerFieldType(definition);
  }

  /** An options page of a plugin (plugin API 1.48): its slug starts with the plugin's. */
  addOptionsPage(plugin: LoadedPlugin, page: OptionsPageInput): void {
    const parsed = optionsPageSchema.safeParse(page);
    if (!parsed.success) {
      throw new PluginError(
        `The options page "${String(page?.slug)}" is not valid: ${parsed.error.issues[0]?.path.join('.') ?? ''} ${parsed.error.issues[0]?.message ?? ''}`.trim(),
      );
    }
    assertPluginGroupId(plugin.slug, parsed.data.slug, 'Options page slugs');
    const definition = parsed.data as OptionsPageInput;
    plugin.optionsPages = [
      ...plugin.optionsPages.filter((p) => p.slug !== definition.slug),
      definition,
    ];
  }

  removeOptionsPage(plugin: LoadedPlugin, slug: string): void {
    plugin.optionsPages = plugin.optionsPages.filter((p) => p.slug !== slug);
  }

  /** The options pages of the plugins active on a site (plugin API 1.48). */
  async pluginOptionsPages(siteId: string): Promise<OptionsPageView[]> {
    return (await this.activePlugins(siteId)).flatMap((plugin) =>
      plugin.optionsPages.map((page) => ({ ...page, source: `plugin:${plugin.slug}` as const })),
    );
  }

  /** A plugin offers functions under a name (plugin API 1.73). */
  addService(plugin: LoadedPlugin, name: string, functions: ServiceFunctions): void {
    if (!/^[a-z][a-z0-9-]{0,39}(\.[a-z0-9-]{1,40})?$/.test(String(name))) {
      throw new PluginError(`Service names are "<owner>" or "<owner>.<point>": ${name}`);
    }
    if (!functions || typeof functions !== 'object') {
      throw new PluginError(`The service "${name}" needs an object of functions`);
    }
    plugin.services.set(name, functions);
  }

  /**
   * The offers of a service on a site, from its active plugins: each function
   * wrapped to run isolated as the providing plugin's (a job's time at most),
   * throwing the plugin's own error to the caller.
   */
  async serviceOffers(
    siteId: string,
    name: string,
  ): Promise<{ plugin: string; service: ServiceFunctions }[]> {
    const offers: { plugin: string; service: ServiceFunctions }[] = [];
    for (const plugin of await this.activePlugins(siteId)) {
      const functions = plugin.services.get(name);
      if (!functions) continue;
      const service: ServiceFunctions = {};
      for (const [key, fn] of Object.entries(functions)) {
        if (typeof fn !== 'function') continue;
        service[key] = async (id: string, ...args: never[]) => {
          if (id !== siteId)
            throw new PluginError('A service is called for the site it was given for.');
          const outcome = await this.runHook(
            { plugin: plugin.slug, name: `service ${name}.${key}`, siteId },
            () => (fn as (siteId: string, ...rest: never[]) => unknown)(siteId, ...args),
            { timeout: 'job' },
          );
          if (!outcome.ok) {
            const reason = plugin.stats.lastError?.replace(/^service [^:]+: /, '') ?? 'see the log';
            throw new PluginError(`${name}.${key}: ${reason}`);
          }
          return outcome.value;
        };
      }
      offers.push({ plugin: plugin.slug, service });
    }
    return offers;
  }

  addProducer(plugin: LoadedPlugin, producer: ContentProducer): void {
    const id = String(producer?.id ?? '');
    if (!(id === plugin.slug || id.startsWith(`${plugin.slug}:`)) || id.length > 100) {
      throw new PluginError(`Producer ids are "${plugin.slug}" or start with "${plugin.slug}:"`);
    }
    if (typeof producer.produce !== 'function' || !String(producer.label ?? '').trim()) {
      throw new PluginError(`The producer "${id}" needs a label and produce()`);
    }
    plugin.producers = [...plugin.producers.filter((p) => p.id !== id), producer];
  }

  /** The producers of the plugins active on a site (plugin API 1.70). */
  async producers(siteId: string): Promise<ContentProducerInfo[]> {
    return (await this.activePlugins(siteId)).flatMap((plugin) =>
      plugin.producers.map((p) => ({
        id: p.id,
        label: String(p.label).slice(0, 120),
        description: String(p.description ?? '').slice(0, 500),
        plugin: plugin.slug,
      })),
    );
  }

  /**
   * One entry from a producer, with the producer's plugin isolated as for
   * hooks and up to 15 minutes (an AI writing an article takes a while).
   */
  async produce(
    siteId: string,
    producerId: string,
    request: ProduceRequest,
  ): Promise<{ entryId: string } | null> {
    for (const plugin of await this.activePlugins(siteId)) {
      const producer = plugin.producers.find((p) => p.id === producerId);
      if (!producer) continue;
      const outcome = await this.runHook(
        { plugin: plugin.slug, name: `producer ${producerId}`, siteId },
        () => producer.produce(siteId, request),
        { timeout: 'long' },
      );
      if (!outcome.ok) {
        // The plugin's own message (its last error), for the calendar that asked.
        const reason = plugin.stats.lastError?.replace(/^producer [^:]+: /, '') ?? 'see the log';
        throw new PluginError(`${producerId}: ${reason}`);
      }
      const value = outcome.value;
      if (value === null || value === undefined) return null;
      if (typeof value.entryId !== 'string') {
        throw new PluginError(`The producer ${producerId} gave no entry.`);
      }
      return { entryId: value.entryId };
    }
    throw new PluginError(`No active producer "${producerId}" on this site.`);
  }

  addDynamicSource(plugin: LoadedPlugin, source: DynamicSource): void {
    if (!String(source?.id).startsWith(`${plugin.slug}:`) || source.id.length > 200) {
      throw new PluginError(`Dynamic source ids must start with "${plugin.slug}:"`);
    }
    if (typeof source.resolve !== 'function') {
      throw new PluginError(`The dynamic source "${source.id}" needs resolve()`);
    }
    plugin.dynamicSources = [...plugin.dynamicSources.filter((s) => s.id !== source.id), source];
  }

  /**
   * Field groups of the plugins active on a site, with their rules: those
   * registered in code, then those computed for the site.
   */
  async pluginFieldGroups(siteId: string): Promise<FieldGroupView[]> {
    const result: FieldGroupView[] = [];
    for (const plugin of await this.activePlugins(siteId)) {
      for (const group of plugin.fieldGroups) result.push(pluginGroupView(plugin.slug, group));
      for (const provider of plugin.groupProviders) {
        try {
          for (const group of await provider(siteId)) {
            const parsed = fieldGroupSchema.safeParse(group);
            if (!parsed.success || !isPluginGroupId(plugin.slug, group.id)) {
              this.logger.warn(`Field group "${String(group?.id)}" of ${plugin.slug} is not valid`);
              continue;
            }
            result.push(pluginGroupView(plugin.slug, parsed.data as FieldGroupDefinition));
          }
        } catch (error) {
          this.logger.error(`Field groups of ${plugin.slug} failed: ${String(error)}`);
        }
      }
    }
    return result;
  }

  addBlock(
    plugin: LoadedPlugin,
    definition: PluginBlockDefinition<Record<string, unknown>, unknown>,
  ): void {
    if (
      !definition.type.startsWith(`${plugin.slug}/`) ||
      !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(definition.type)
    ) {
      throw new PluginError(`Block types must be named "${plugin.slug}/<name>"`);
    }
    fieldListSchema.parse(definition.attributes ?? []);
    plugin.blocks.push(definition);
  }

  addRoute(plugin: LoadedPlugin, kind: 'api', route: ApiRoute): void;
  addRoute(plugin: LoadedPlugin, kind: 'public', route: PublicRoute): void;
  addRoute(plugin: LoadedPlugin, kind: 'api' | 'public', route: ApiRoute | PublicRoute): void {
    if (!route.path.startsWith('/'))
      throw new PluginError(`Route paths start with "/": ${route.path}`);
    if (kind === 'api') {
      plugin.apiRoutes.push({ ...(route as ApiRoute), compiled: compileRoute(route.path) });
    } else {
      if (/^\/(api|admin|cl-admin|media|__preview)(\/|$)/.test(route.path)) {
        throw new PluginError(`The public path ${route.path} is reserved`);
      }
      plugin.publicRoutes.push({ ...(route as PublicRoute), compiled: compileRoute(route.path) });
    }
  }

  addAiEditor(plugin: LoadedPlugin, definition: AiEditorDefinition): void {
    if (!/^[a-z][a-z0-9_-]{0,39}$/.test(String(definition?.id)) || definition.id === 'blocks') {
      throw new PluginError(`Invalid AI editor id "${String(definition?.id)}"`);
    }
    if (typeof definition.guide !== 'string' && typeof definition.guide !== 'function') {
      throw new PluginError(`The AI editor "${definition.id}" needs a guide`);
    }
    if (plugin.ai.editors.some((e) => e.id === definition.id)) {
      throw new PluginError(`The AI editor "${definition.id}" is already registered`);
    }
    plugin.ai.editors.push(definition);
  }

  addAiSection(plugin: LoadedPlugin, section: AiContextSection): void {
    if (typeof section?.title !== 'string' || !section.title.trim()) {
      throw new PluginError('An AI context section needs a title');
    }
    if (typeof section.markdown !== 'string' && typeof section.markdown !== 'function') {
      throw new PluginError(`The AI context section "${section.title}" needs its markdown`);
    }
    plugin.ai.sections.push(section);
  }

  addAiTool(plugin: LoadedPlugin, tool: AiToolDefinition): void {
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(String(tool?.name))) {
      throw new PluginError(`Invalid AI tool name "${String(tool?.name)}"`);
    }
    if (tool.scope !== 'read' && tool.scope !== 'write') {
      throw new PluginError(`The AI tool "${tool.name}" needs the scope "read" or "write"`);
    }
    const schema = tool.inputSchema as { type?: unknown } | undefined;
    if (!schema || schema.type !== 'object') {
      throw new PluginError(`The input schema of the AI tool "${tool.name}" must be an object`);
    }
    if (typeof tool.run !== 'function' || typeof tool.description !== 'string') {
      throw new PluginError(`The AI tool "${tool.name}" needs a description and run()`);
    }
    if (plugin.ai.tools.some((t) => t.name === tool.name)) {
      throw new PluginError(`The AI tool "${tool.name}" is already registered`);
    }
    plugin.ai.tools.push(tool);
  }

  // ---- Queries ------------------------------------------------------------------------

  list(): LoadedPlugin[] {
    return [...this.loaded.values()];
  }

  get(slug: string): LoadedPlugin | undefined {
    return this.loaded.get(slug);
  }

  get pluginServices(): PluginServices {
    if (!this.services) throw new Error('Plugin services are not bound yet');
    return this.services;
  }

  /**
   * A site's theme with what its active plugins add (`ctx.themes.extend`):
   * what Customize shows and what the theme's templates get.
   */
  async effectiveTheme(siteId: string, base: ThemeDefinition): Promise<ThemeDefinition> {
    const loads = this.loads;
    const targeting = [...this.loaded.values()].flatMap((plugin) =>
      plugin.status === 'loaded'
        ? plugin.themeExtensions
            // A child theme gets the extensions of its parent too (core 0.79).
            .filter((e) => e.theme === base.slug || (!!base.parent && e.theme === base.parent))
            .map(({ extension }) => ({ plugin: plugin.slug, extension }))
        : [],
    );
    if (targeting.length === 0) return base;
    const active = await this.activeSlugs(siteId);
    const key = `${loads}|${[...active].sort().join(',')}`;
    let byKey = this.extendedThemes.get(base);
    if (!byKey) this.extendedThemes.set(base, (byKey = new Map()));
    let theme = byKey.get(key);
    if (!theme) {
      theme = extendTheme(
        base,
        targeting.filter((e) => active.has(e.plugin)),
        targeting.filter((e) => !active.has(e.plugin)),
        (message) => this.logger.warn(message),
      );
      // Only the latest combinations: a theme sees few plugin sets.
      if (byKey.size >= 32) byKey.clear();
      byKey.set(key, theme);
    }
    return theme;
  }

  /**
   * Slugs of the plugins active on a site (loaded without errors), in a
   * deterministic order: a plugin after the plugins it requires, then by slug.
   */
  async activeSlugs(siteId: string): Promise<Set<string>> {
    const cached = this.active.get(siteId);
    if (cached && cached.expiresAt > Date.now()) return cached.slugs;
    if (this.loaded.size === 0) return new Set();
    const { rows, everywhere } = await withContext(this.database.db, { siteId }, async (tx) => ({
      rows: await tx
        .select({ slug: sitePlugins.pluginSlug })
        .from(sitePlugins)
        .where(eq(sitePlugins.active, true)),
      // Network-activated and must-use plugins are active on every site (RF-PLG-15).
      everywhere: await tx
        .select({ slug: plugins.slug })
        .from(plugins)
        .where(or(eq(plugins.network, true), eq(plugins.mustUse, true))),
    }));
    // Dependencies first, then by slug: plugin assets load in a stable order.
    const slugs = new Set(
      orderPluginSlugs(
        new Set(
          [...rows, ...everywhere]
            .map((r) => r.slug)
            .filter((slug) => this.loaded.get(slug)?.status === 'loaded'),
        ),
        (slug) => Object.keys(this.loaded.get(slug)?.manifest.requires?.plugins ?? {}),
      ),
    );
    this.active.set(siteId, { slugs, expiresAt: Date.now() + ACTIVE_CACHE_MS });
    if (!this.synced.has(siteId)) {
      this.synced.add(siteId);
      // Content types follow the plugin code (e.g. after an update).
      await withContext(this.database.db, { siteId }, async (tx) => {
        for (const slug of slugs) await this.syncTypes(tx, siteId, this.loaded.get(slug)!);
      }).catch((error: unknown) => this.logger.error(`Type sync failed: ${String(error)}`));
    }
    return slugs;
  }

  /**
   * The language plugin active on a site, if any. Without one the site has
   * only its default language; with no plugin installed this costs nothing.
   */
  async languagePlugin(siteId: string): Promise<LoadedPlugin | null> {
    if (this.loaded.size === 0) return null;
    for (const plugin of this.loaded.values()) {
      if (plugin.languageProvider && (await this.activeSlugs(siteId)).has(plugin.slug)) {
        return plugin;
      }
    }
    return null;
  }

  async activePlugins(siteId: string): Promise<LoadedPlugin[]> {
    const slugs = await this.activeSlugs(siteId);
    return [...slugs].map((slug) => this.loaded.get(slug)!);
  }

  /**
   * Field definitions of a content type on a site: its own fields plus the
   * plugins' field groups that may show on its entries.
   */
  async fieldsFor(
    siteId: string,
    type: { slug: string; source: string; fieldsSchema: unknown },
  ): Promise<{ fields: FieldDefinition[]; groups: FieldGroupView[] }> {
    const active = await this.activePlugins(siteId);
    const stored = (type.fieldsSchema as { fields?: unknown } | null)?.fields;
    const parsed = fieldListSchema.safeParse(stored ?? []);
    const owner = type.source.startsWith('plugin:')
      ? active.find((p) => p.slug === type.source.slice('plugin:'.length))
      : undefined;
    const fields =
      owner?.types.find((t) => t.slug === type.slug)?.fields ?? (parsed.success ? parsed.data : []);
    const groups = (await this.pluginFieldGroups(siteId)).filter((g) =>
      mayMatchType(g.location ?? [], type.slug),
    );
    return { fields, groups };
  }

  /**
   * Plugin capabilities for a role on a site: the roles named by the plugin,
   * or roles that list the capability themselves (custom roles). Super
   * admins get them all.
   */
  capabilitiesFor(
    activeSlugs: Iterable<string>,
    roleSlug: string | null,
    isSuperAdmin: boolean,
    roleCapabilities: readonly string[] = [],
  ): string[] {
    const result: string[] = [];
    for (const slug of activeSlugs) {
      const plugin = this.loaded.get(slug);
      if (!plugin) continue;
      for (const [name, capability] of plugin.capabilities) {
        if (
          isSuperAdmin ||
          (roleSlug && capability.roles.includes(roleSlug)) ||
          roleCapabilities.includes(name)
        )
          result.push(name);
      }
    }
    return result;
  }

  /** Capabilities defined by the plugins active on a site, for the role editor. */
  capabilityCatalog(
    activeSlugs: Iterable<string>,
  ): { name: string; plugin: string; label: unknown }[] {
    const result: { name: string; plugin: string; label: unknown }[] = [];
    for (const slug of activeSlugs) {
      const plugin = this.loaded.get(slug);
      if (!plugin) continue;
      for (const [name, capability] of plugin.capabilities) {
        result.push({ name, plugin: slug, label: capability.label });
      }
    }
    return result;
  }

  // ---- Hooks --------------------------------------------------------------------------

  /** Runs action handlers of the plugins active on the site; errors are isolated. */
  async emit<K extends keyof Actions>(
    name: K,
    payload: Actions[K],
    siteId: string,
    userId?: string,
    options: HookTimeout = {},
  ): Promise<void> {
    if (this.loaded.size === 0) return;
    const context = userId ? { siteId, userId } : { siteId };
    for (const hook of await this.hooksFor(siteId, 'action', name)) {
      await this.runHook({ ...hook, siteId }, () => hook.handler(payload, context), options);
    }
  }

  /** Applies filters of the plugins active on the site, in priority order. */
  async applyFilter<K extends keyof Filters>(
    name: K,
    value: Filters[K][0],
    context: Filters[K][1],
    siteId: string,
    options: HookTimeout = {},
  ): Promise<Filters[K][0]> {
    if (this.loaded.size === 0) return value;
    let current = value;
    for (const hook of await this.hooksFor(siteId, 'filter', name)) {
      const input = current;
      const output = await this.runHook(
        { ...hook, siteId },
        () => hook.handler(input, context),
        options,
      );
      // A failing filter is skipped: the value goes on unchanged.
      if (output.ok && output.value !== undefined) current = output.value as Filters[K][0];
    }
    return current;
  }

  /**
   * Markup protecting a form (`form.challenge`, plugin API 1.38): empty
   * when no active plugin protects it.
   */
  async formChallenge(input: FormChallengeContext): Promise<string> {
    const html = await this.applyFilter('form.challenge', '', input, input.siteId);
    return typeof html === 'string' ? html : '';
  }

  /**
   * Whether a submission of a protected form may go on (`form.verify`,
   * plugin API 1.38). Only an explicit `{ ok: false }` refuses it.
   */
  async formVerify(input: FormVerifyContext): Promise<FormVerifyResult> {
    const result = await this.applyFilter('form.verify', null, input, input.siteId);
    if (!result || typeof result !== 'object') return { ok: true };
    const message =
      typeof result.message === 'string' && result.message.trim()
        ? result.message.trim().slice(0, 300)
        : undefined;
    if (result.ok === false) {
      return {
        ok: false,
        ...(message ? { message } : {}),
        // Silent: the visitor is told it went through (API 1.45).
        ...(result.silent === true ? { silent: true } : {}),
        // The visitor must solve a challenge first (API 1.45).
        ...(result.challenge === true && result.silent !== true ? { challenge: true } : {}),
      };
    }
    // Spam (API 1.45): kept aside by forms that can hold it, refused by the others.
    if (result.spam === true) {
      if (input.hold === true) return { ok: true, spam: true };
      return { ok: false, ...(message ? { message } : {}) };
    }
    return { ok: true };
  }

  /**
   * A site's email for the transport plugins (`mail.deliver`, plugin API
   * 1.60), with the time limit of background jobs: an email service's API
   * may take longer than a page's hooks. Null when none took it.
   */
  async mailDeliver(message: OutgoingMail, siteId: string): Promise<MailDeliverResult | null> {
    const result = await this.applyFilter('mail.deliver', null, { siteId, message }, siteId, {
      timeout: 'job',
    });
    return result && typeof result === 'object' ? result : null;
  }

  /**
   * A held submission released as not spam (`ctx.forms.release`, plugin API
   * 1.45): the `form.released` action, for the plugin that owns the form.
   */
  async formRelease(siteId: string, event: FormReleasedEvent): Promise<void> {
    await this.emit('form.released', event, siteId);
  }

  /**
   * Origins the admin's sign-in challenge needs (`form.sources`, plugin API
   * 1.38), for the admin's Content Security Policy: `https://` only.
   */
  async formSources(siteId: string): Promise<FormSources> {
    const sources = await this.applyFilter(
      'form.sources',
      { script: [], frame: [] },
      { siteId },
      siteId,
    );
    const clean = (list: unknown) =>
      [
        ...new Set(
          (Array.isArray(list) ? list : []).filter(
            (v): v is string =>
              typeof v === 'string' && /^https:\/\/[a-z0-9.-]+(:\d{1,5})?(\/[\w./-]*)?$/i.test(v),
          ),
        ),
      ].slice(0, 10);
    return { script: clean(sources?.script), frame: clean(sources?.frame) };
  }

  private async hooksFor(
    siteId: string,
    kind: 'action' | 'filter',
    name: string,
  ): Promise<HookRegistration[]> {
    const active = await this.activePlugins(siteId);
    return active
      .flatMap((p) => p.hooks.filter((h) => h.kind === kind && h.name === name))
      .sort((a, b) => a.priority - b.priority || a.order - b.order);
  }

  /** The time plugin code may take: interactive (default) or in a background job. */
  hookTimeout(options: HookTimeout = {}): number {
    const { hookTimeoutMs = 5_000, jobTimeoutMs = 300_000 } = this.config.plugins;
    if (options.timeout === 'long') return jobTimeoutMs * 3;
    return options.timeout === 'job' ? jobTimeoutMs : hookTimeoutMs;
  }

  /** Runs plugin code with timing, a timeout and error isolation (RF-PLG-05/06). */
  async runHook<T>(
    hook: { plugin: string; name: string; siteId?: string },
    fn: () => T | Promise<T>,
    options: HookTimeout = {},
  ): Promise<{ ok: true; value: T } | { ok: false }> {
    const plugin = this.loaded.get(hook.plugin);
    const started = performance.now();
    const limit = this.hookTimeout(options);
    // Counted in time the server was free to run it, not time it spent elsewhere.
    const deadline = hookDeadline(limit);
    try {
      const value = await Promise.race([Promise.resolve().then(fn), deadline.expired]);
      return { ok: true, value };
    } catch (error) {
      const message = describeError(error);
      if (plugin) {
        plugin.stats.errors++;
        plugin.stats.lastError = `${hook.name}: ${message}`;
      }
      this.logger.error(`Plugin ${hook.plugin}, ${hook.name}: ${message}`);
      if (hook.siteId) this.recordFailure(hook.plugin, hook.siteId, `${hook.name}: ${message}`);
      return { ok: false };
    } finally {
      deadline.clear();
      if (plugin) {
        plugin.stats.calls++;
        plugin.stats.totalMs += performance.now() - started;
      }
    }
  }

  /**
   * A plugin failing again and again on a site is deactivated there, and the
   * Dashboard says so (RF-PLG-05). One slow or broken page should not keep
   * every visit waiting for its hooks. Since 0.135.1 not when the server is
   * slow (several plugins passing their time limit together), nor a plugin
   * the site's pages are made with; the administrators get an email, and a
   * plugin turned off for being slow is tried again ten minutes later.
   */
  private recordFailure(slug: string, siteId: string, error: string): void {
    const key = `${slug}:${siteId}`;
    const now = Date.now();
    const timeout = isTimeout(error);
    if (timeout) this.timeouts.note(slug, now);
    const recent = (this.failures.get(key) ?? []).filter((t) => now - t < FAILURE_WINDOW_MS);
    recent.push(now);
    this.failures.set(key, recent);
    if (recent.length < FAILURE_LIMIT || this.disabling.has(key)) return;
    if (timeout && this.timeouts.underLoad(slug, now)) {
      // Several plugins too slow at once: the server is busy, not this plugin.
      this.failures.delete(key);
      this.logger.warn(
        `Plugin ${slug} passed its time limit on site ${siteId} while other plugins did too: the server is slow, the plugin stays on.`,
      );
      return;
    }
    this.disabling.add(key);
    void this.autoDeactivate(siteId, slug, error, timeout)
      .catch((cause: unknown) =>
        this.logger.error(`Could not deactivate ${slug}: ${describeError(cause)}`),
      )
      .finally(() => {
        this.disabling.delete(key);
        this.failures.delete(key);
      });
  }

  /** Whether the site's pages are made with the plugin's editor (a page builder). */
  private async contentUses(siteId: string, slug: string): Promise<boolean> {
    const patterns = usagePatterns(slug);
    if (patterns.length === 0) return false;
    const rows = await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .select({ id: entries.id })
        .from(entries)
        .innerJoin(revisions, eq(revisions.id, entries.currentRevisionId))
        .where(
          and(
            eq(entries.siteId, siteId),
            inArray(entries.status, ['published', 'private', 'scheduled']),
            or(...patterns.map((p) => sql`${revisions.document}::text like ${p}`)),
          ),
        )
        .limit(1),
    );
    return rows.length > 0;
  }

  private async autoDeactivate(
    siteId: string,
    slug: string,
    error: string,
    timeout: boolean,
  ): Promise<void> {
    const name = this.loaded.get(slug)?.manifest.name ?? slug;
    const key = `${slug}:${siteId}`;
    // The site's pages are made with it: off, they would all be blank.
    if (await this.contentUses(siteId, slug)) {
      this.logger.warn(
        `Plugin ${slug} keeps failing on site ${siteId}, but the site's pages are made with it: it stays on.`,
      );
      if (this.emails.allow(key)) {
        await this.notice(siteId, { plugin: slug, error, kept: true });
        await this.notifyAdmins(
          siteId,
          `${name} keeps failing`,
          [
            `${name} failed many times in a few minutes on {site}:`,
            '',
            `  ${error.slice(0, 500)}`,
            '',
            `It stays active, because the site's pages are made with it: the parts that fail are left out of the pages meanwhile.`,
            timeout
              ? 'It was too slow to answer: the server may be overloaded.'
              : 'Plugins → Installed shows its errors; an update of the plugin may fix them.',
          ].join('\n'),
        );
      }
      return;
    }
    const deactivated = await withContext(this.database.db, { siteId }, async (tx) => {
      const rows = await tx
        .update(sitePlugins)
        .set({ active: false })
        .where(
          and(
            eq(sitePlugins.siteId, siteId),
            eq(sitePlugins.pluginSlug, slug),
            eq(sitePlugins.active, true),
          ),
        )
        .returning();
      if (rows.length === 0) return false;
      await this.audit.record(tx, {
        siteId,
        userId: null,
        action: 'plugin.auto_deactivated',
        targetType: 'plugin',
        targetId: slug,
        meta: { error: error.slice(0, 500) },
        ip: null,
      });
      return true;
    });
    if (!deactivated) return;
    this.logger.warn(`Plugin ${slug} deactivated on site ${siteId} after repeated errors.`);
    await this.changed(siteId);
    // Too slow, not broken: a new try in a few minutes, at most once an hour.
    const now = Date.now();
    const retry = timeout && now - (this.retried.get(key) ?? 0) >= RETRY_COOLDOWN_MS;
    if (retry) {
      this.retries.set(key, { siteId, slug, at: now + RETRY_AFTER_MS });
      this.scheduleRetries();
    }
    await this.notice(siteId, {
      plugin: slug,
      error,
      ...(retry ? { retryAt: new Date(now + RETRY_AFTER_MS).toISOString() } : {}),
    });
    await this.notifyAdmins(
      siteId,
      `${name} was deactivated`,
      [
        `${name} failed many times in a few minutes on {site}, so it was deactivated there:`,
        '',
        `  ${error.slice(0, 500)}`,
        '',
        retry
          ? `It was too slow to answer, so it will be activated again in ${Math.round(RETRY_AFTER_MS / 60_000)} minutes.`
          : 'Activate it again from Plugins in the admin once the problem is solved.',
      ].join('\n'),
    );
  }

  /** A notice on the Dashboard (the last 20). */
  private async notice(
    siteId: string,
    item: { plugin: string; error: string; kept?: boolean; retryAt?: string },
  ): Promise<void> {
    await withContext(this.database.db, { siteId }, async (tx) => {
      const [current] = await tx
        .select({ value: settings.value })
        .from(settings)
        .where(
          and(
            eq(settings.namespace, PLUGIN_NOTICES.namespace),
            eq(settings.key, PLUGIN_NOTICES.key),
          ),
        );
      const notices = Array.isArray(current?.value) ? (current.value as unknown[]) : [];
      const value = [
        ...notices.slice(-19),
        { ...item, error: item.error.slice(0, 500), at: new Date().toISOString() },
      ];
      await tx
        .insert(settings)
        .values({ siteId, ...PLUGIN_NOTICES, value })
        .onConflictDoUpdate({
          target: [settings.siteId, settings.namespace, settings.key],
          set: { value },
        });
    });
  }

  /**
   * An email to the site's administrators (who may activate plugins) and the
   * super admins: a plugin turned off can leave the site broken, someone must
   * know at once. `{site}` in the text becomes the site's address.
   */
  private async notifyAdmins(siteId: string, subject: string, text: string): Promise<void> {
    try {
      const [domain] = await withContext(this.database.db, { siteId }, (tx) =>
        tx
          .select({ host: siteDomains.host })
          .from(siteDomains)
          .where(eq(siteDomains.siteId, siteId))
          .orderBy(desc(siteDomains.isPrimary))
          .limit(1),
      );
      const site = domain?.host ?? 'your Cleitext site';
      const ids = new Set<string>();
      for (const { id } of await this.database.db
        .select({ id: superAdmins.userId })
        .from(superAdmins)) {
        ids.add(id);
      }
      const admins = await withContext(this.database.db, { siteId }, (tx) =>
        tx
          .select({ id: siteMembers.userId })
          .from(siteMembers)
          .innerJoin(roles, eq(roles.id, siteMembers.roleId))
          .where(
            and(
              eq(siteMembers.siteId, siteId),
              sql`'activate_plugins' = any(${roles.capabilities})`,
            ),
          ),
      );
      for (const { id } of admins) ids.add(id);
      const people: string[] = [];
      for (const id of ids) {
        // Each person can read their own email (Row Level Security on users).
        const [person] = await withContext(this.database.db, { siteId, userId: id }, (tx) =>
          tx.select({ email: users.email }).from(users).where(eq(users.id, id)),
        );
        if (person) people.push(person.email);
      }
      const muted = await mutedEmails(this.database.db, people);
      const body = [
        text.replaceAll('{site}', site),
        '',
        `The Dashboard of ${site} shows it too.`,
      ].join('\n');
      for (const to of people.filter((e) => !muted.has(e.toLowerCase()))) {
        // The server's own way out: a mail plugin of the site may be what fails.
        await this.mail.send({ to, subject: `Cleitext (${site}): ${subject}`, text: body });
      }
    } catch (cause) {
      this.logger.error(`Could not email about ${subject}: ${describeError(cause)}`);
    }
  }

  private scheduleRetries(): void {
    if (this.retryTimer) return;
    this.retryTimer = setInterval(() => void this.runRetries(), 30_000);
    this.retryTimer.unref();
  }

  /** Turns on again the plugins turned off for being slow, when their time comes. */
  private async runRetries(): Promise<void> {
    const now = Date.now();
    for (const [key, retry] of this.retries) {
      if (retry.at > now) continue;
      this.retries.delete(key);
      this.retried.set(key, now);
      try {
        const reactivated = await withContext(
          this.database.db,
          { siteId: retry.siteId },
          async (tx) => {
            const rows = await tx
              .update(sitePlugins)
              .set({ active: true })
              .where(
                and(
                  eq(sitePlugins.siteId, retry.siteId),
                  eq(sitePlugins.pluginSlug, retry.slug),
                  eq(sitePlugins.active, false),
                ),
              )
              .returning();
            if (rows.length === 0) return false;
            await this.audit.record(tx, {
              siteId: retry.siteId,
              userId: null,
              action: 'plugin.auto_reactivated',
              targetType: 'plugin',
              targetId: retry.slug,
              meta: {},
              ip: null,
            });
            return true;
          },
        );
        if (reactivated) {
          this.logger.warn(`Plugin ${retry.slug} activated again on site ${retry.siteId}.`);
          await this.changed(retry.siteId);
        }
      } catch (cause) {
        this.logger.error(`Could not activate ${retry.slug} again: ${describeError(cause)}`);
      }
    }
    if (this.retries.size === 0) {
      clearInterval(this.retryTimer);
      this.retryTimer = undefined;
    }
  }

  // ---- Activation ---------------------------------------------------------------------

  /** Whether a plugin is network-activated or must-use. */
  async scope(slug: string): Promise<{ network: boolean; mustUse: boolean }> {
    const [row] = await this.database.db
      .select({ network: plugins.network, mustUse: plugins.mustUse })
      .from(plugins)
      .where(eq(plugins.slug, slug));
    return { network: row?.network ?? false, mustUse: row?.mustUse ?? false };
  }

  /**
   * Activates or deactivates a plugin on every site (super admins, RF-PLG-15).
   * Every process forgets which plugins sites have, and syncs their types.
   */
  async setNetwork(siteId: string, userId: string, slug: string, network: boolean): Promise<void> {
    const plugin = this.loaded.get(slug);
    if (!plugin) throw new PluginError(`The plugin ${slug} is not installed.`);
    if (network && plugin.status === 'error')
      throw new PluginError(`The plugin ${slug} failed to load: ${plugin.error}`);
    await withContext(this.database.db, { siteId, userId }, (tx) =>
      tx.execute(sql`select cleitext_app_set_plugin_network(${slug}, ${network})`),
    );
    // Every process reloads its plugins and drops every cached page.
    await this.database.db.execute(
      sql`select pg_notify('cleitext_cache', ${JSON.stringify({ plugins: true })})`,
    );
    this.active.clear();
    this.synced.clear();
  }

  /** Activates a plugin on a site (RF-PLG-02): dependencies, types, `onActivate`. */
  async activate(siteId: string, userId: string, slug: string): Promise<void> {
    const plugin = this.loaded.get(slug);
    if (!plugin) throw new PluginError(`The plugin ${slug} is not installed.`);
    if (plugin.status === 'error')
      throw new PluginError(`The plugin ${slug} failed to load: ${plugin.error}`);
    const active = await this.activeSlugs(siteId);
    for (const [dependency, range] of Object.entries(plugin.manifest.requires?.plugins ?? {})) {
      const loaded = this.loaded.get(dependency);
      if (!loaded || !active.has(dependency) || !semver.satisfies(loaded.version, range)) {
        throw new PluginError(`Activate ${dependency} (${range}) first: ${slug} requires it.`);
      }
    }
    // Both ways: the new plugin's conflicts, and the active ones that name it.
    for (const other of active) {
      const loaded = this.loaded.get(other);
      if (
        other !== slug &&
        (plugin.manifest.conflicts?.includes(other) || loaded?.manifest.conflicts?.includes(slug))
      ) {
        throw new PluginError(
          `Deactivate ${loaded?.manifest.name ?? other} first: it does the same work as ${plugin.manifest.name}.`,
        );
      }
    }
    const site = await this.services!.site(siteId);
    await withContext(this.database.db, { siteId, userId }, async (tx) => {
      await this.syncTypes(tx, siteId, plugin);
      await tx
        .insert(sitePlugins)
        .values({ siteId, pluginSlug: slug, active: true, activatedAt: new Date() })
        .onConflictDoUpdate({
          target: [sitePlugins.siteId, sitePlugins.pluginSlug],
          set: { active: true, activatedAt: new Date() },
        });
      // Inside the transaction: a failing `onActivate` cancels the activation.
      if (plugin.definition?.onActivate) {
        await plugin.definition.onActivate(site, createPluginContext(plugin, this));
      }
    });
    await this.changed(siteId);
    await this.emit('plugin.activated', { plugin: slug }, siteId);
  }

  /** Deactivates a plugin on a site; its data is kept. */
  async deactivate(siteId: string, userId: string, slug: string): Promise<void> {
    const plugin = this.loaded.get(slug);
    const scope = await this.scope(slug);
    if (scope.mustUse) throw new PluginError(`${slug} is a must-use plugin: it is always active.`);
    if (scope.network) {
      throw new PluginError(
        `${slug} is active on the whole network: only a super admin can change it.`,
      );
    }
    const active = await this.activeSlugs(siteId);
    const dependents = [...active].filter(
      (other) => this.loaded.get(other)?.manifest.requires?.plugins?.[slug] !== undefined,
    );
    if (dependents.length) {
      throw new PluginError(`Deactivate ${dependents.join(', ')} first: they require ${slug}.`);
    }
    if (plugin?.definition?.onDeactivate && active.has(slug)) {
      const site = await this.services!.site(siteId);
      await this.runHook({ plugin: slug, name: 'onDeactivate' }, () =>
        plugin.definition!.onDeactivate!(site, createPluginContext(plugin, this)),
      );
    }
    await withContext(this.database.db, { siteId, userId }, (tx) =>
      tx
        .update(sitePlugins)
        .set({ active: false })
        .where(and(eq(sitePlugins.siteId, siteId), eq(sitePlugins.pluginSlug, slug))),
    );
    await this.emit('plugin.deactivated', { plugin: slug }, siteId);
    await this.changed(siteId);
  }

  /** Plugin settings changed: pages of the site are rendered again. */
  async emitSettingsChange(siteId: string): Promise<void> {
    await this.cache.invalidate(siteId, ['site']);
  }

  /** Plugin set of a site changed: every process refreshes, every page goes. */
  private async changed(siteId: string): Promise<void> {
    this.active.delete(siteId);
    await this.cache.invalidate(siteId, ['site'], { sites: true });
  }

  /** Creates or updates the plugin's content types on a site. */
  private async syncTypes(
    tx: SiteTransaction,
    siteId: string,
    plugin: LoadedPlugin,
  ): Promise<void> {
    for (const type of plugin.types) {
      const [existing] = await tx
        .select()
        .from(contentTypes)
        .where(eq(contentTypes.slug, type.slug));
      const source = `plugin:${plugin.slug}`;
      if (existing && existing.source !== source) {
        throw new PluginError(
          `A content type "${type.slug}" already exists on this site (${existing.source}).`,
        );
      }
      const values = {
        name: typeof type.name === 'string' ? { en: type.name } : type.name,
        hierarchical: type.hierarchical ?? false,
        permalink: type.permalink ?? `/${type.slug}/{slug}`,
        fieldsSchema: { fields: type.fields ?? [] },
        source,
        ...(type.public === false ? { supports: ['title', 'blocks', 'revisions', 'private'] } : {}),
      };
      // A permalink changed in the settings (RF-SET-03) is kept.
      if (existing)
        await tx
          .update(contentTypes)
          .set({ ...values, permalink: existing.permalink })
          .where(eq(contentTypes.id, existing.id));
      else await tx.insert(contentTypes).values({ siteId, slug: type.slug, ...values });
    }
    for (const taxonomy of plugin.taxonomies) {
      const [existing] = await tx
        .select()
        .from(taxonomies)
        .where(eq(taxonomies.slug, taxonomy.slug));
      const source = `plugin:${plugin.slug}`;
      // One made in the admin (or imported from a site with the plugin) is taken over.
      if (existing && existing.source !== source && existing.source !== 'user') {
        throw new PluginError(
          `A taxonomy "${taxonomy.slug}" already exists on this site (${existing.source}).`,
        );
      }
      const values = {
        name: typeof taxonomy.name === 'string' ? { en: taxonomy.name } : taxonomy.name,
        hierarchical: taxonomy.hierarchical ?? false,
        contentTypes: taxonomy.types,
        fieldsSchema: { fields: taxonomy.fields ?? [] },
        source,
      };
      if (existing) await tx.update(taxonomies).set(values).where(eq(taxonomies.id, existing.id));
      else
        await tx.insert(taxonomies).values({ id: newId(), siteId, slug: taxonomy.slug, ...values });
    }
  }

  /** Label helper for API views. */
  label(value: unknown, locale = 'en'): string {
    return labelText(value as never, locale);
  }
}

/** Attributes of blocks with their own editor (plugin API 1.23): any JSON object, bounded. */
const JSON_ATTRS = z
  .record(z.string(), z.unknown())
  .refine((attrs) => JSON.stringify(attrs).length <= 65_536, {
    message: 'Block attributes are larger than 64 KB.',
  });

/** Adds a plugin block to the shared registry, so documents validate its attributes. */
function registerBlockDefinition(
  block: PluginBlockDefinition<Record<string, unknown>, unknown>,
): void {
  blockRegistry.unregister(block.type);
  blockRegistry.register({
    type: block.type,
    version: block.version ?? 1,
    title: labelText(block.title),
    category: block.category ?? 'widgets',
    attrs: block.schema === 'json' ? JSON_ATTRS : fieldsValidator(block.attributes ?? []),
    ...(block.richAttributes?.length ? { richAttributes: block.richAttributes } : {}),
    ...(block.container ? { container: true } : {}),
    ...(block.html?.length ? { htmlAttributes: block.html } : {}),
  });
}

/** Message of an error and of its causes (e.g. the database error behind a query). */
function describeError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 3; depth++) {
    parts.push(current instanceof Error ? current.message.split('\n')[0]! : String(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return parts.join(': ');
}

/** Plugin field group ids: the slug, or the slug and `-` or `_` and more. */
function isPluginGroupId(slug: string, id: string): boolean {
  return (
    typeof id === 'string' &&
    /^[a-z][a-z0-9_-]{0,63}$/.test(id) &&
    (id === slug || id.startsWith(`${slug}-`) || id.startsWith(`${slug}_`))
  );
}

function assertPluginGroupId(slug: string, id: string, what = 'Field group ids'): void {
  if (!isPluginGroupId(slug, id)) {
    throw new PluginError(`${what} must start with the plugin slug ("${slug}")`);
  }
}

/**
 * Marks the groups registered as before plugin API 1.47 (`types`, no rules):
 * their values are checked only when the entry has some, as then.
 */
export const LEGACY_GROUP = Symbol('cleitext.legacyFieldGroup');

/** A plugin's group as the admin and the core see it: rules from `types` when it has none. */
export function pluginGroupView(slug: string, group: FieldGroupDefinition): FieldGroupView {
  const view: FieldGroupView & { [LEGACY_GROUP]?: true } = {
    id: group.id,
    title: group.title,
    fields: group.fields,
    location: group.location ?? typesLocation(group.types ?? []),
    ...(group.position ? { position: group.position } : {}),
    ...(group.order !== undefined ? { order: group.order } : {}),
    ...(group.labelPlacement ? { labelPlacement: group.labelPlacement } : {}),
    ...(group.description ? { description: group.description } : {}),
    source: `plugin:${slug}`,
  };
  if (!group.location) view[LEGACY_GROUP] = true;
  return view;
}
