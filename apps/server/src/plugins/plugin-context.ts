import {
  PluginPermissionError,
  SDK_VERSION,
  type CopyOptions,
  type NewEntryInput,
  type LanguageUsage,
  type PendingLanguages,
  type ImportReport,
  type RefreshFieldsReport,
  type PersonalDataGroup,
  type PluginContext,
  type EncodedPicture,
  type MediaPage,
  type PictureEncodeOptions,
  type PictureInfo,
  type PluginMedia,
  type PluginUser,
  type UserQuery,
  type CommentsApi,
  type PluginComment,
  type RouteRequest,
  type PluginEntry,
  type PluginRedirect,
  type PluginLogger,
  type PluginPermission,
  type PluginSite,
  type PluginTerm,
  type PluginTransaction,
  type EntryQuery,
  type TermQuery,
  type TranslationLink,
  type DocumentImportOptions,
  type DynamicContext,
  type DynamicSourceInfo,
  type AiChatInput,
  type AiChatResult,
  type AiCompleteInput,
  type AiCompleteResult,
} from '@cleitext/plugin-sdk';
import { PUSH_EVENTS } from '@cleitext/shared';
import type {
  FieldDefinition,
  FieldGroupInput,
  FieldGroupView,
  FieldObject,
  FieldValues,
  LocationScreen,
  OptionsPageInput,
  OptionsPageView,
} from '@cleitext/shared';
import { Logger } from '@nestjs/common';
import type { LoadedPlugin, PluginHost } from './plugin-host.service.js';
import { pluginAssetUrl } from './plugin-assets.js';
import type { MailMessage } from '../mail/mail.service.js';
import { pluginMail } from '../mail/plugin-mail.js';
import type { PushNotice } from '../push/push.service.js';

/** What plugin contexts need from the core, implemented by `PluginServices`. */
export interface PluginServices {
  /** A text from the site's AI provider (plugin API 1.64). */
  aiComplete(siteId: string, input: AiCompleteInput): Promise<AiCompleteResult>;
  aiChat(siteId: string, input: AiChatInput): Promise<AiChatResult>;
  /** Custom fields (plugin API 1.47). */
  fieldGroups(siteId: string, object?: FieldObject): Promise<FieldGroupView[]>;
  /** The fields of a plugin block (plugin API 1.49). */
  blockFields(
    siteId: string,
    block: string,
  ): Promise<{ fields: FieldDefinition[]; groups: FieldGroupView[] }>;
  /** The site's theme and its files (plugin API 1.49). */
  activeTheme(
    siteId: string,
  ): Promise<{ slug: string; name: string; version: string; parent?: string }>;
  themeFiles(siteId: string, dir: string): Promise<string[]>;
  themeFile(siteId: string, path: string): Promise<string | null>;
  matchingFieldGroups(siteId: string, screen: LocationScreen): Promise<FieldGroupView[]>;
  siteFieldGroups(siteId: string): Promise<FieldGroupInput[]>;
  saveSiteFieldGroup(siteId: string, group: unknown): Promise<FieldGroupInput>;
  removeSiteFieldGroup(siteId: string, id: string): Promise<void>;
  updateTermFields(siteId: string, id: string, values: FieldValues): Promise<void>;
  userFields(siteId: string, id: string): Promise<FieldValues>;
  updateUserFields(siteId: string, id: string, values: FieldValues): Promise<void>;
  dynamicSources(siteId: string): Promise<DynamicSourceInfo[]>;
  eraseUserFields(siteId: string, email: string): Promise<{ removed: number; retained: number }>;
  resolveDynamic(siteId: string, id: string, context: DynamicContext): Promise<unknown>;
  /** Options pages (plugin API 1.48). */
  optionsPages(siteId: string): Promise<OptionsPageView[]>;
  siteOptionsPages(siteId: string): Promise<OptionsPageInput[]>;
  saveSiteOptionsPage(siteId: string, page: unknown): Promise<OptionsPageInput>;
  removeSiteOptionsPage(siteId: string, slug: string): Promise<void>;
  options(siteId: string, page: string, locale?: string): Promise<FieldValues>;
  updateOptions(
    siteId: string,
    page: string,
    values: FieldValues,
    locale?: string,
  ): Promise<FieldValues>;
  site(siteId: string): Promise<PluginSite>;
  /** The sites where a plugin is active, the oldest first (plugin API 1.59). */
  pluginSites(slug: string): Promise<string[]>;
  findEntries(siteId: string, query: EntryQuery): Promise<PluginEntry[]>;
  copyEntry(siteId: string, id: string, options: CopyOptions): Promise<PluginEntry>;
  /** A new draft, and publishing or scheduling (plugin API 1.70). */
  createEntry(
    siteId: string,
    input: NewEntryInput,
    options: { userId: string },
  ): Promise<PluginEntry>;
  publishEntry(
    siteId: string,
    id: string,
    options: { userId: string; at?: string },
  ): Promise<PluginEntry>;
  /** Back to draft (plugin API 1.83). */
  unpublishEntry(siteId: string, id: string, options: { userId: string }): Promise<PluginEntry>;
  /** The site's redirects (plugin API 1.83). */
  setRedirect(siteId: string, redirect: PluginRedirect): Promise<void>;
  removeRedirect(siteId: string, from: string): Promise<boolean>;
  getRedirect(siteId: string, from: string): Promise<PluginRedirect | null>;
  entryTranslations(siteId: string, id: string): Promise<TranslationLink[]>;
  updateFields(
    siteId: string,
    id: string,
    values: FieldValues,
    options: { userId: string },
  ): Promise<void>;
  fieldsOf(
    siteId: string,
    type: string,
  ): Promise<{ fields: FieldDefinition[]; groups: { id: string; fields: FieldDefinition[] }[] }>;
  updateEntry(
    siteId: string,
    id: string,
    changes: { title?: string; excerpt?: string | null; document?: unknown; fields?: FieldValues },
    options: { userId: string },
  ): Promise<void>;
  revisionOf(
    siteId: string,
    id: string,
  ): Promise<{
    title: string;
    excerpt: string | null;
    document: unknown;
    fields: FieldValues;
  } | null>;
  findTerms(siteId: string, query: TermQuery): Promise<PluginTerm[]>;
  copyTerm(
    siteId: string,
    id: string,
    options: CopyOptions & { name?: string; slug?: string; parentId?: string | null },
  ): Promise<PluginTerm>;
  languageUsage(siteId: string): Promise<Record<string, LanguageUsage>>;
  setDefaultLocale(siteId: string, code: string): Promise<void>;
  languagesChanged(siteId: string): Promise<void>;
  pendingLanguages(siteId: string): Promise<PendingLanguages | null>;
  clearPendingLanguages(siteId: string): Promise<void>;
  storageGet(plugin: LoadedPlugin, siteId: string, key: string): Promise<unknown>;
  storageSet(plugin: LoadedPlugin, siteId: string, key: string, value: unknown): Promise<void>;
  storageDelete(plugin: LoadedPlugin, siteId: string, key: string): Promise<void>;
  /** AES-256-GCM with a key from APP_SECRET (common/secrets.ts). */
  seal(value: string): unknown;
  unseal(sealed: unknown): string | null;
  settings(plugin: LoadedPlugin, siteId: string): Promise<FieldValues>;
  transaction<T>(
    plugin: LoadedPlugin,
    siteId: string,
    fn: (tx: PluginTransaction) => Promise<T>,
  ): Promise<T>;
  invalidate(siteId: string, tags: string[]): Promise<void>;
  /** A message checked by `pluginMail` (plugin API 1.41). */
  sendMail(message: MailMessage, siteId?: string): Promise<void>;
  /** Addresses (lower case) of people who turned notification emails off (plugin API 1.75). */
  mutedEmails(emails: string[]): Promise<Set<string>>;
  /** A push notification of the app, sent in the background (plugin API 1.78). */
  pushNotify(siteId: string, notification: PushNotice): void;
  mediaItem(siteId: string, id: string): Promise<PluginMedia | null>;
  mediaFind(
    siteId: string,
    query: { kind?: 'image'; limit: number; cursor: string | null },
  ): Promise<MediaPage>;
  mediaRead(siteId: string, id: string): Promise<Buffer | null>;
  mediaReplace(siteId: string, id: string, data: Buffer): Promise<PluginMedia>;
  pictureInfo(data: Buffer): Promise<PictureInfo | null>;
  encodePicture(data: Buffer, options: PictureEncodeOptions): Promise<EncodedPicture>;
  /** Library addresses of imported files by their old paths (plugin API 1.61). */
  importedMediaUrls(siteId: string, paths: readonly string[]): Promise<Record<string, string>>;
  /** Active members of a site (`ctx.users`, plugin API 1.42); the query is checked. */
  findUsers(
    siteId: string,
    query: Required<Pick<UserQuery, 'limit' | 'offset'>> & Omit<UserQuery, 'limit' | 'offset'>,
  ): Promise<PluginUser[]>;
  mediaFromUrl(
    plugin: LoadedPlugin,
    siteId: string,
    url: string,
    options: { userId: string; alt?: string; filename?: string },
  ): Promise<PluginMedia>;
  findComments(siteId: string, query: Parameters<CommentsApi['find']>[1]): Promise<PluginComment[]>;
  postComment(
    request: RouteRequest,
    input: Parameters<CommentsApi['post']>[1],
  ): Promise<{ id: string; status: PluginComment['status'] }>;
  /** `ctx.comments.setStatus` (API 1.45): for a user, or for the plugin itself. */
  setCommentStatus(
    siteId: string,
    ids: string[],
    status: PluginComment['status'],
    options: { origin: string; plugin: string; userId?: string },
  ): Promise<number>;
  /** `ctx.comments.remove` (API 1.45): spam and trash only. */
  removeComments(
    siteId: string,
    ids: string[],
    options: { plugin: string; userId?: string },
  ): Promise<number>;
  /** A request to a public address for a plugin (`ctx.http.send`); tests replace it. */
  httpSend(
    plugin: LoadedPlugin,
    request: {
      url: string;
      method: string;
      headers?: Record<string, string>;
      body?: string;
      timeoutMs: number;
      binary?: boolean;
      userAgent?: string;
    },
  ): Promise<{ status: number; type: string; text: string; base64?: string; location?: string }>;
  /** What the core keeps about an email on a site: account, sessions, activity. */
  corePersonalData(siteId: string, email: string): Promise<PersonalDataGroup[]>;
  /** Anonymizes the comments and removes the likes of an email (art. 17). */
  eraseCommunityData(
    siteId: string,
    email: string,
  ): Promise<{ removed: number; retained: number; messages?: string[] }>;
  importDocument(
    siteId: string,
    document: unknown,
    options: DocumentImportOptions,
  ): Promise<ImportReport>;
  refreshFields(
    siteId: string,
    document: unknown,
    options: {
      userId: string;
      wxrMeta: NonNullable<DocumentImportOptions['wxrMeta']>;
      groups?: string[];
      dryRun?: boolean;
    },
  ): Promise<RefreshFieldsReport>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertSiteId(siteId: string): void {
  if (!UUID_RE.test(siteId)) throw new TypeError(`Invalid site id: ${siteId}`);
}

export function pluginLogger(slug: string): PluginLogger {
  const logger = new Logger(`plugin:${slug}`);
  const format = (message: string, data?: Record<string, unknown>) =>
    data ? `${message} ${JSON.stringify(data)}` : message;
  return {
    debug: (message, data) => logger.debug(format(message, data)),
    info: (message, data) => logger.log(format(message, data)),
    warn: (message, data) => logger.warn(format(message, data)),
    error: (message, data) => logger.error(format(message, data)),
  };
}

/** A `ctx.users.find` query, checked: bounded limit, valid ids, plain strings. */
export function userQuery(
  query: UserQuery,
): Required<Pick<UserQuery, 'limit' | 'offset'>> & Omit<UserQuery, 'limit' | 'offset'> {
  const integer = (value: unknown, fallback: number, max: number) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), max) : fallback;
  };
  const result: Required<Pick<UserQuery, 'limit' | 'offset'>> &
    Omit<UserQuery, 'limit' | 'offset'> = {
    limit: query.limit === undefined ? 20 : integer(query.limit, 20, 100),
    offset: query.offset === undefined ? 0 : integer(query.offset, 0, 100_000),
  };
  if (query.search !== undefined && query.search !== null) {
    const search = String(query.search).trim().slice(0, 100);
    if (search) result.search = search;
  }
  if (query.role !== undefined && query.role !== null) result.role = String(query.role);
  if (query.ids !== undefined) {
    if (!Array.isArray(query.ids)) throw new TypeError('`ids` must be a list of user ids.');
    if (query.ids.length > 100) throw new TypeError('At most 100 ids.');
    // Ids that cannot exist find nobody.
    result.ids = query.ids.filter((id) => typeof id === 'string' && UUID_RE.test(id));
  }
  return result;
}

/** Comment ids given by a plugin: valid ones only, at most 500. */
function commentIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) throw new TypeError('`ids` must be a list of comment ids.');
  return ids.filter((id): id is string => typeof id === 'string' && UUID_RE.test(id)).slice(0, 500);
}

/** The common part of the inputs of `ctx.forms`, checked. */
function formInput<T extends { siteId: string; form: string; locale: string; signedIn: boolean }>(
  input: T,
): T {
  if (typeof input.form !== 'string' || !/^[a-z0-9][\w./-]{0,119}$/i.test(input.form)) {
    throw new TypeError('Invalid form id: use `<plugin slug>/<form>`.');
  }
  return { ...input, locale: String(input.locale ?? ''), signedIn: input.signedIn === true };
}

/**
 * The `ctx` object a plugin receives. Each facade checks the permissions
 * declared in the manifest (docs/SPECIFICATIONS.md §7.3).
 */
export function createPluginContext(plugin: LoadedPlugin, host: PluginHost): PluginContext {
  const require = (permission: PluginPermission) => {
    if (!plugin.manifest.permissions.includes(permission)) {
      throw new PluginPermissionError(plugin.slug, permission);
    }
  };
  const services = () => host.pluginServices;
  const secretKey = (name: string) => `secret.${name}`;
  const sealValue = (value: string) => services().seal(value);
  const unsealValue = (sealed: unknown) => (sealed === null ? null : services().unseal(sealed));

  return {
    plugin: { slug: plugin.slug, version: plugin.version },
    apiVersion: SDK_VERSION,
    site(siteId) {
      assertSiteId(siteId);
      return services().site(siteId);
    },
    activeSites() {
      return services().pluginSites(plugin.slug);
    },
    log: pluginLogger(plugin.slug),

    hooks: {
      on(name, handler, options) {
        host.addHook(plugin, 'action', name, handler as never, options?.priority);
      },
      filter(name, handler, options) {
        if (name.startsWith('render.') || name.startsWith('theme.') || name.startsWith('cache.'))
          require('theme:hooks');
        if (name.startsWith('site.')) require('languages');
        if (name.startsWith('form.')) require('forms:protect');
        // Every email of the site (plugin API 1.60).
        if (name.startsWith('mail.')) require('mail:transport');
        // Pictures being uploaded (plugin API 1.82).
        if (name.startsWith('media.')) require('media:write');
        // The meta of WordPress exports (plugin API 1.48).
        if (name === 'import.wxrMeta') require('import');
        host.addHook(plugin, 'filter', name, handler as never, options?.priority);
      },
      async emit(name, payload, context) {
        if (!String(name).startsWith(`${plugin.slug}.`)) {
          throw new Error(`Plugins can only emit their own actions ("${plugin.slug}.*")`);
        }
        await host.emit(name, payload, context.siteId);
      },
    },

    content: {
      registerType(definition) {
        require('content:write');
        host.addType(plugin, definition);
      },
      registerTaxonomy(definition) {
        require('content:write');
        host.addTaxonomy(plugin, definition);
      },
      registerFieldGroup(definition) {
        require('content:write');
        host.addFieldGroup(plugin, definition);
      },
      async find(siteId, query = {}) {
        require('content:read');
        assertSiteId(siteId);
        return services().findEntries(siteId, query);
      },
      async copy(siteId, id, options) {
        require('content:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(id) || !UUID_RE.test(options.userId)) throw new TypeError('Invalid id');
        return services().copyEntry(siteId, id, options);
      },
      async translations(siteId, id) {
        require('content:read');
        assertSiteId(siteId);
        if (!UUID_RE.test(id)) throw new TypeError('Invalid id');
        return services().entryTranslations(siteId, id);
      },
      async updateFields(siteId, id, values, options) {
        require('content:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(id) || !UUID_RE.test(options.userId)) throw new TypeError('Invalid id');
        return services().updateFields(siteId, id, values, options);
      },
      async fields(siteId, type) {
        require('content:read');
        assertSiteId(siteId);
        return services().fieldsOf(siteId, type);
      },
      async update(siteId, id, changes, options) {
        require('content:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(id) || !UUID_RE.test(options.userId)) throw new TypeError('Invalid id');
        return services().updateEntry(siteId, id, changes, options);
      },
      async revision(siteId, id) {
        require('content:read');
        assertSiteId(siteId);
        if (!UUID_RE.test(id)) return null;
        return services().revisionOf(siteId, id);
      },
      async create(siteId, input, options) {
        require('content:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(options?.userId ?? '')) throw new TypeError('Invalid user id');
        if (!input || typeof input.type !== 'string' || typeof input.title !== 'string') {
          throw new TypeError('An entry needs a type and a title');
        }
        return services().createEntry(siteId, input, { userId: options.userId });
      },
      async publish(siteId, id, options) {
        require('content:publish');
        assertSiteId(siteId);
        if (!UUID_RE.test(id) || !UUID_RE.test(options?.userId ?? '')) {
          throw new TypeError('Invalid id');
        }
        if (options.at !== undefined && Number.isNaN(Date.parse(options.at))) {
          throw new TypeError('Invalid date');
        }
        return services().publishEntry(siteId, id, options);
      },
      async unpublish(siteId, id, options) {
        require('content:publish');
        assertSiteId(siteId);
        if (!UUID_RE.test(id) || !UUID_RE.test(options?.userId ?? '')) {
          throw new TypeError('Invalid id');
        }
        return services().unpublishEntry(siteId, id, { userId: options.userId });
      },
      registerProducer(producer) {
        require('content:write');
        host.addProducer(plugin, producer);
      },
      async producers(siteId) {
        require('content:write');
        assertSiteId(siteId);
        return host.producers(siteId);
      },
      async produce(siteId, producerId, request) {
        require('content:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(request?.userId ?? '')) throw new TypeError('Invalid user id');
        return host.produce(siteId, String(producerId), {
          userId: request.userId,
          slotAt: String(request.slotAt ?? new Date().toISOString()),
          ...(request.type ? { type: String(request.type) } : {}),
          ...(request.locale ? { locale: String(request.locale) } : {}),
        });
      },
      async get(siteId, id) {
        require('content:read');
        assertSiteId(siteId);
        if (!UUID_RE.test(id)) return null;
        const [entry] = await services().findEntries(siteId, {
          ids: [id],
          status: 'any',
          limit: 1,
        });
        return entry ?? null;
      },
    },

    terms: {
      async find(siteId, query = {}) {
        require('content:read');
        assertSiteId(siteId);
        return services().findTerms(siteId, query);
      },
      async copy(siteId, id, options) {
        require('content:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(id) || !UUID_RE.test(options.userId)) throw new TypeError('Invalid id');
        return services().copyTerm(siteId, id, options);
      },
      async updateFields(siteId, id, values) {
        require('content:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(id)) throw new TypeError('Invalid id');
        return services().updateTermFields(siteId, id, values);
      },
    },

    languages: {
      provide(provider) {
        require('languages');
        if (
          typeof provider?.locales !== 'function' ||
          typeof provider.translations !== 'function'
        ) {
          throw new TypeError('A language provider needs locales() and translations()');
        }
        plugin.languageProvider = provider;
      },
      async defaultLocale(siteId) {
        require('languages');
        assertSiteId(siteId);
        return (await services().site(siteId)).defaultLocale;
      },
      async usage(siteId) {
        require('languages');
        assertSiteId(siteId);
        return services().languageUsage(siteId);
      },
      async setDefault(siteId, code) {
        require('languages');
        assertSiteId(siteId);
        return services().setDefaultLocale(siteId, code);
      },
      async changed(siteId) {
        require('languages');
        assertSiteId(siteId);
        return services().languagesChanged(siteId);
      },
      async pending(siteId) {
        require('languages');
        assertSiteId(siteId);
        return services().pendingLanguages(siteId);
      },
      async clearPending(siteId) {
        require('languages');
        assertSiteId(siteId);
        return services().clearPendingLanguages(siteId);
      },
    },

    redirects: {
      async set(siteId, redirect) {
        require('redirects');
        assertSiteId(siteId);
        return services().setRedirect(siteId, checkRedirect(redirect));
      },
      async remove(siteId, from) {
        require('redirects');
        assertSiteId(siteId);
        return services().removeRedirect(siteId, checkRedirectPath(from));
      },
      async get(siteId, from) {
        require('redirects');
        assertSiteId(siteId);
        return services().getRedirect(siteId, checkRedirectPath(from));
      },
    },

    secrets: {
      async set(siteId, name, value) {
        require('settings:own');
        assertSiteId(siteId);
        return services().storageSet(plugin, siteId, secretKey(name), sealValue(value));
      },
      async get(siteId, name) {
        require('settings:own');
        assertSiteId(siteId);
        return unsealValue(await services().storageGet(plugin, siteId, secretKey(name)));
      },
      async delete(siteId, name) {
        require('settings:own');
        assertSiteId(siteId);
        return services().storageDelete(plugin, siteId, secretKey(name));
      },
    },

    storage: {
      async get(siteId, key) {
        require('settings:own');
        assertSiteId(siteId);
        return (await services().storageGet(plugin, siteId, key)) as never;
      },
      async set(siteId, key, value) {
        require('settings:own');
        assertSiteId(siteId);
        return services().storageSet(plugin, siteId, key, value);
      },
      async delete(siteId, key) {
        require('settings:own');
        assertSiteId(siteId);
        return services().storageDelete(plugin, siteId, key);
      },
    },

    assets: {
      url(file) {
        return pluginAssetUrl(plugin.slug, plugin.version, file);
      },
      enqueue(asset) {
        require('theme:hooks');
        if (!plugin.manifest.public) {
          throw new Error('Assets need a "public" folder in cleitext.plugin.json.');
        }
        if (!/\.(m?js|css)$/.test(asset.file)) {
          throw new Error(`Only .js, .mjs and .css files can be added to pages: ${asset.file}`);
        }
        plugin.assets.push(asset);
      },
    },

    themes: {
      extend(theme, extension) {
        require('theme:hooks');
        host.addThemeExtension(plugin, theme, extension);
      },
      async active(siteId) {
        assertSiteId(siteId);
        return services().activeTheme(siteId);
      },
      async files(siteId, dir) {
        assertSiteId(siteId);
        return services().themeFiles(siteId, String(dir ?? ''));
      },
      async readFile(siteId, file) {
        assertSiteId(siteId);
        return services().themeFile(siteId, String(file ?? ''));
      },
    },

    blocks: {
      register(definition) {
        require('blocks');
        host.addBlock(plugin, definition as never);
      },
    },

    routes: {
      api(route) {
        require('routes:admin');
        host.addRoute(plugin, 'api', route);
      },
      public(route) {
        require('routes:public');
        host.addRoute(plugin, 'public', route);
      },
    },

    settings: {
      define(fields: FieldDefinition[], options) {
        require('settings:own');
        plugin.settings = {
          fields,
          ...(options?.title !== undefined ? { title: options.title } : {}),
          ...(options?.capability ? { capability: options.capability } : {}),
        };
      },
      async get(siteId) {
        require('settings:own');
        assertSiteId(siteId);
        return services().settings(plugin, siteId);
      },
    },

    access: {
      defineCapability(name, options) {
        if (!plugin.manifest.capabilities.includes(name)) {
          throw new Error(`Declare the capability "${name}" in cleitext.plugin.json`);
        }
        plugin.capabilities.set(name, { label: options.label, roles: options.roles });
      },
    },

    db: {
      transaction(siteId, fn) {
        assertSiteId(siteId);
        return services().transaction(plugin, siteId, fn);
      },
    },

    cache: {
      invalidate(siteId, tags) {
        assertSiteId(siteId);
        return services().invalidate(siteId, tags);
      },
    },

    mail: {
      async send(message) {
        require('mail:send');
        const { siteId, notification, ...rest } = message;
        const built = pluginMail(rest);
        // A notice (plugin API 1.75): not to people who turned notifications off.
        if (notification === true) {
          const list = (value: string | string[] | undefined) =>
            (Array.isArray(value) ? value : value ? value.split(',') : []).map((a) => a.trim());
          const muted = await services().mutedEmails([
            ...list(built.to),
            ...list(built.cc),
            ...list(built.bcc),
          ]);
          if (muted.size > 0) {
            const keep = (value: string | string[] | undefined) =>
              list(value).filter((a) => !muted.has(a.toLowerCase()));
            const to = keep(built.to);
            if (to.length === 0) return;
            built.to = to.join(', ');
            if (built.cc) built.cc = keep(built.cc);
            if (built.bcc) built.bcc = keep(built.bcc);
          }
        }
        return services().sendMail(built, siteId);
      },
    },

    push: {
      notify(siteId, notification) {
        assertSiteId(siteId);
        // Only the events the core knows, each sent by its own plugin.
        const spec = PUSH_EVENTS.find((e) => e.id === notification?.event);
        if (!spec || spec.plugin !== plugin.slug) {
          throw new Error(
            `The push event "${String(notification?.event)}" is not sent by ${plugin.slug}.`,
          );
        }
        services().pushNotify(siteId, {
          event: spec.id,
          id: String(notification.id ?? ''),
          title: notification.title,
          body: notification.body,
          adminPath: String(notification.adminPath ?? ''),
        });
      },
    },

    http: {
      async send(request) {
        require('network');
        return services().httpSend(plugin, {
          url: request.url,
          method: request.method ?? 'POST',
          ...(request.headers ? { headers: request.headers } : {}),
          ...(request.body !== undefined ? { body: request.body } : {}),
          timeoutMs: Math.min(Math.max(request.timeoutMs ?? 10_000, 1000), 30_000),
          ...(request.binary ? { binary: true } : {}),
          // A browser's, e.g. to be given the files a browser gets (plugin API 1.44).
          ...(typeof request.userAgent === 'string' &&
          /^[\x20-\x7e]{1,200}$/.test(request.userAgent)
            ? { userAgent: request.userAgent }
            : {}),
        });
      },
    },

    media: {
      async get(siteId, id) {
        require('media:read');
        assertSiteId(siteId);
        if (!UUID_RE.test(id)) return null;
        return services().mediaItem(siteId, id);
      },
      async fromUrl(siteId, url, options) {
        require('media:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(options.userId)) throw new Error('A user id is needed.');
        return services().mediaFromUrl(plugin, siteId, url, options);
      },
      async importedUrls(siteId, paths) {
        require('media:read');
        assertSiteId(siteId);
        if (!Array.isArray(paths)) throw new TypeError('A list of paths is needed.');
        const wanted = [...new Set(paths.filter((p): p is string => typeof p === 'string'))];
        if (wanted.length > 1000) throw new RangeError('At most 1000 paths.');
        return services().importedMediaUrls(siteId, wanted);
      },
      async find(siteId, query = {}) {
        require('media:read');
        assertSiteId(siteId);
        const limit = Math.min(Math.max(Math.trunc(Number(query.limit ?? 50)) || 50, 1), 100);
        return services().mediaFind(siteId, {
          ...(query.kind === 'image' ? { kind: 'image' as const } : {}),
          limit,
          cursor: typeof query.cursor === 'string' ? query.cursor : null,
        });
      },
      async read(siteId, id) {
        require('media:read');
        assertSiteId(siteId);
        if (!UUID_RE.test(id)) return null;
        return services().mediaRead(siteId, id);
      },
      async replace(siteId, id, data) {
        require('media:write');
        assertSiteId(siteId);
        if (!UUID_RE.test(id)) throw new Error('Unknown media item.');
        if (!Buffer.isBuffer(data)) throw new TypeError('The new file is needed, as a Buffer.');
        return services().mediaReplace(siteId, id, data);
      },
      async inspect(data) {
        require('media:read');
        if (!Buffer.isBuffer(data)) throw new TypeError('A picture is needed, as a Buffer.');
        return services().pictureInfo(data);
      },
      async encode(data, options) {
        require('media:write');
        if (!Buffer.isBuffer(data)) throw new TypeError('A picture is needed, as a Buffer.');
        return services().encodePicture(data, options ?? {});
      },
    },

    users: {
      async find(siteId, query = {}) {
        require('users:read');
        assertSiteId(siteId);
        return services().findUsers(siteId, userQuery(query));
      },
      async get(siteId, id) {
        require('users:read');
        assertSiteId(siteId);
        if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
        const [user] = await services().findUsers(siteId, { ids: [id], limit: 1, offset: 0 });
        return user ?? null;
      },
      async fields(siteId, id) {
        require('users:read');
        assertSiteId(siteId);
        if (typeof id !== 'string' || !UUID_RE.test(id)) throw new TypeError('Invalid id');
        return services().userFields(siteId, id);
      },
      async updateFields(siteId, id, values) {
        require('users:read');
        require('content:write');
        assertSiteId(siteId);
        if (typeof id !== 'string' || !UUID_RE.test(id)) throw new TypeError('Invalid id');
        return services().updateUserFields(siteId, id, values);
      },
    },

    fields: {
      registerType(definition) {
        host.addFieldType(plugin, definition);
      },
      addGroup(group) {
        require('content:write');
        host.addFieldGroup(plugin, group);
      },
      removeGroup(id) {
        host.removeFieldGroup(plugin, id);
      },
      provideGroups(provider) {
        require('content:write');
        if (typeof provider !== 'function') throw new TypeError('provideGroups needs a function');
        plugin.groupProviders.push(provider);
      },
      async groups(siteId, object) {
        require('content:read');
        assertSiteId(siteId);
        return services().fieldGroups(siteId, object);
      },
      async matching(siteId, screen) {
        require('content:read');
        assertSiteId(siteId);
        return services().matchingFieldGroups(siteId, screen);
      },
      addOptionsPage(page) {
        require('content:write');
        host.addOptionsPage(plugin, page);
      },
      removeOptionsPage(slug) {
        host.removeOptionsPage(plugin, slug);
      },
      async optionsPages(siteId) {
        require('content:read');
        assertSiteId(siteId);
        return services().optionsPages(siteId);
      },
      siteOptionsPages: {
        async list(siteId) {
          require('content:write');
          assertSiteId(siteId);
          return services().siteOptionsPages(siteId);
        },
        async save(siteId, page) {
          require('content:write');
          assertSiteId(siteId);
          return services().saveSiteOptionsPage(siteId, page);
        },
        async remove(siteId, slug) {
          require('content:write');
          assertSiteId(siteId);
          return services().removeSiteOptionsPage(siteId, String(slug));
        },
      },
      async blockFields(siteId, block) {
        require('content:read');
        assertSiteId(siteId);
        return services().blockFields(siteId, String(block ?? ''));
      },
      async options(siteId, page, options) {
        require('content:read');
        assertSiteId(siteId);
        return services().options(siteId, String(page), options?.locale);
      },
      async updateOptions(siteId, page, values, options) {
        require('content:write');
        assertSiteId(siteId);
        return services().updateOptions(siteId, String(page), values, options?.locale);
      },
      siteGroups: {
        async list(siteId) {
          require('content:write');
          assertSiteId(siteId);
          return services().siteFieldGroups(siteId);
        },
        async save(siteId, group) {
          require('content:write');
          assertSiteId(siteId);
          return services().saveSiteFieldGroup(siteId, group);
        },
        async remove(siteId, id) {
          require('content:write');
          assertSiteId(siteId);
          return services().removeSiteFieldGroup(siteId, id);
        },
      },
    },

    dynamic: {
      registerSource(source) {
        host.addDynamicSource(plugin, source);
      },
      registerProvider(provider) {
        if (typeof provider !== 'function')
          throw new TypeError('registerProvider needs a function');
        plugin.dynamicProviders.push(provider);
      },
      async sources(siteId) {
        assertSiteId(siteId);
        return services().dynamicSources(siteId);
      },
      async resolve(siteId, id, context) {
        assertSiteId(siteId);
        return services().resolveDynamic(siteId, String(id), context ?? { locale: '' });
      },
    },

    comments: {
      async find(siteId, query) {
        require('comments');
        assertSiteId(siteId);
        return services().findComments(siteId, query);
      },
      async post(request, input) {
        require('comments');
        assertSiteId(request.siteId);
        if (!/^[a-z][a-z0-9-]{0,39}$/.test(input.type) || input.type === 'comment')
          throw new Error(`Plugins post comments of their own type, not "${input.type}"`);
        return services().postComment(request, input);
      },
      async setStatus(siteId, input) {
        require('comments');
        assertSiteId(siteId);
        if (!['pending', 'approved', 'spam', 'trash'].includes(input.status))
          throw new TypeError(`Invalid comment status: ${String(input.status)}`);
        let origin: string;
        try {
          origin = new URL(String(input.origin)).origin;
        } catch {
          throw new TypeError('`origin` must be an address such as https://example.com.');
        }
        if (!/^https?:/.test(origin)) throw new TypeError('`origin` must be http or https.');
        return services().setCommentStatus(siteId, commentIds(input.ids), input.status, {
          origin,
          plugin: plugin.slug,
          ...(input.userId ? { userId: String(input.userId) } : {}),
        });
      },
      async remove(siteId, input) {
        require('comments');
        assertSiteId(siteId);
        return services().removeComments(siteId, commentIds(input.ids), {
          plugin: plugin.slug,
          ...(input.userId ? { userId: String(input.userId) } : {}),
        });
      },
    },

    schedule: {
      every(name, minutes, handler) {
        if (!/^[a-z0-9-]{1,60}$/.test(name)) throw new Error(`Invalid task name: ${name}`);
        if (plugin.schedules.some((t) => t.name === name))
          throw new Error(`Task ${name} is already scheduled`);
        if (typeof handler !== 'function') throw new Error('A scheduled task needs a handler');
        plugin.schedules.push({ name, minutes: Math.max(1, Math.floor(minutes) || 1), handler });
      },
    },

    services: {
      provide(name, functions) {
        host.addService(plugin, name, functions);
      },
      async use(siteId, name) {
        assertSiteId(siteId);
        const offers = await host.serviceOffers(siteId, String(name));
        return (offers[0]?.service ?? null) as never;
      },
      async all(siteId, name) {
        assertSiteId(siteId);
        return (await host.serviceOffers(siteId, String(name))) as never;
      },
    },

    privacy: {
      declareTrackers(provider) {
        plugin.trackerProviders.push(provider);
      },
      async trackers(siteId) {
        require('privacy');
        assertSiteId(siteId);
        return host.trackers(siteId);
      },
      declareCookies(provider) {
        plugin.cookieProviders.push(provider);
      },
      async cookies(siteId) {
        require('privacy');
        assertSiteId(siteId);
        return host.declaredCookies(siteId);
      },
      registerExporter(exporter) {
        host.addPrivacyHandler(plugin, 'exporter', exporter);
      },
      registerEraser(eraser) {
        host.addPrivacyHandler(plugin, 'eraser', eraser);
      },
      async exportPersonalData(siteId, email) {
        require('privacy');
        assertSiteId(siteId);
        return host.exportPersonalData(siteId, email);
      },
      async erasePersonalData(siteId, email) {
        require('privacy');
        assertSiteId(siteId);
        return host.erasePersonalData(siteId, email);
      },
    },

    forms: {
      async challenge(input) {
        assertSiteId(input.siteId);
        return host.formChallenge(formInput(input));
      },
      async verify(input) {
        assertSiteId(input.siteId);
        return host.formVerify({
          ...formInput(input),
          fields: input.fields && typeof input.fields === 'object' ? input.fields : {},
          ip: String(input.ip ?? ''),
          ...(input.host ? { host: String(input.host) } : {}),
          ...(input.hold === true ? { hold: true } : {}),
        });
      },
      async release(input) {
        require('forms:protect');
        assertSiteId(input.siteId);
        const { form } = formInput({ ...input, signedIn: false });
        await host.formRelease(input.siteId, {
          form,
          locale: String(input.locale ?? ''),
          fields: input.fields && typeof input.fields === 'object' ? { ...input.fields } : {},
        });
      },
    },

    ai: {
      registerEditor(definition) {
        host.addAiEditor(plugin, definition);
      },
      addContext(section) {
        host.addAiSection(plugin, section);
      },
      registerTool(definition) {
        host.addAiTool(plugin, definition);
      },
      async complete(siteId, input) {
        require('ai');
        assertSiteId(siteId);
        const messages = (Array.isArray(input?.messages) ? input.messages : [])
          .filter(
            (m) =>
              m &&
              ['system', 'user', 'assistant'].includes(m.role) &&
              typeof m.content === 'string',
          )
          .slice(0, 50)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 200_000) }));
        if (messages.length === 0) throw new Error('ctx.ai.complete: give at least one message.');
        const model =
          typeof input.model === 'string' && /^[\w.:/@-]{1,100}$/.test(input.model.trim())
            ? input.model.trim()
            : undefined;
        const maxTokens = Number(input.maxTokens);
        const temperature = Number(input.temperature);
        return services().aiComplete(siteId, {
          messages,
          ...(model ? { model } : {}),
          ...(Number.isFinite(maxTokens) && maxTokens > 0
            ? { maxTokens: Math.min(Math.round(maxTokens), 32_000) }
            : {}),
          ...(Number.isFinite(temperature)
            ? { temperature: Math.min(Math.max(temperature, 0), 2) }
            : {}),
        });
      },
      async chat(siteId, input) {
        require('ai');
        assertSiteId(siteId);
        return services().aiChat(siteId, chatInput(input));
      },
    },

    conversions: {
      paid(siteId, conversion) {
        try {
          assertSiteId(siteId);
        } catch (error) {
          pluginLogger(plugin.slug).error(String(error));
          return;
        }
        host.announceConversion(plugin.slug, siteId, 'paid', conversion);
      },
      reversed(siteId, reversal) {
        try {
          assertSiteId(siteId);
        } catch (error) {
          pluginLogger(plugin.slug).error(String(error));
          return;
        }
        host.announceConversion(plugin.slug, siteId, 'reversed', reversal);
      },
    },

    referrals: {
      capture(provider) {
        if (typeof provider !== 'function') throw new TypeError('capture needs a function');
        if (plugin.referralProviders.length > 0)
          throw new Error('A plugin captures one referral parameter: call capture once.');
        plugin.referralProviders.push(provider);
      },
    },

    transfer: {
      async importDocument(siteId, document, options) {
        require('import');
        assertSiteId(siteId);
        if (!UUID_RE.test(options.userId)) throw new TypeError('Invalid user id.');
        return services().importDocument(siteId, document, options);
      },
      async refreshFields(siteId, document, options) {
        require('import');
        assertSiteId(siteId);
        if (!UUID_RE.test(options.userId)) throw new TypeError('Invalid user id.');
        if (!options.wxrMeta || typeof options.wxrMeta !== 'object')
          throw new TypeError('refreshFields needs the export meta (wxrMeta).');
        return services().refreshFields(siteId, document, {
          userId: options.userId,
          wxrMeta: options.wxrMeta,
          ...(Array.isArray(options.groups)
            ? { groups: options.groups.filter((g) => typeof g === 'string').slice(0, 50) }
            : {}),
          ...(options.dryRun ? { dryRun: true } : {}),
        });
      },
    },
  };
}

/**
 * The input of `ctx.ai.chat` (plugin API 1.79), checked: messages and tools
 * in the chat completions format, nothing else sent to the provider.
 */
export function chatInput(input: AiChatInput): AiChatInput {
  const text = (value: unknown, max: number) =>
    typeof value === 'string' ? value.slice(0, max) : '';
  const raw = Array.isArray(input?.messages) ? input.messages.slice(-400) : [];
  const messages: AiChatInput['messages'] = [];
  for (const m of raw as unknown as Record<string, unknown>[]) {
    if (!m || typeof m !== 'object') continue;
    if (m.role === 'system' || m.role === 'user') {
      if (typeof m.content === 'string')
        messages.push({ role: m.role, content: text(m.content, 200_000) });
    } else if (m.role === 'assistant') {
      const calls = Array.isArray(m.tool_calls)
        ? (m.tool_calls as Record<string, unknown>[])
            .filter(
              (c) =>
                c &&
                typeof c.id === 'string' &&
                typeof (c.function as { name?: unknown } | undefined)?.name === 'string',
            )
            .slice(0, 64)
            .map((c) => {
              const fn = c.function as { name: string; arguments?: unknown };
              return {
                id: text(c.id, 200),
                type: 'function' as const,
                function: { name: text(fn.name, 200), arguments: text(fn.arguments, 200_000) },
              };
            })
        : [];
      messages.push({
        role: 'assistant',
        content: typeof m.content === 'string' ? text(m.content, 200_000) : null,
        ...(calls.length > 0 ? { tool_calls: calls } : {}),
      });
    } else if (m.role === 'tool' && typeof m.tool_call_id === 'string') {
      messages.push({
        role: 'tool',
        tool_call_id: text(m.tool_call_id, 200),
        content: text(m.content, 200_000),
      });
    }
  }
  if (messages.length === 0) throw new Error('ctx.ai.chat: give at least one message.');
  const tools = (Array.isArray(input.tools) ? input.tools : [])
    .filter(
      (t) =>
        t &&
        t.type === 'function' &&
        typeof t.function?.name === 'string' &&
        /^[\w-]{1,64}$/.test(t.function.name),
    )
    .slice(0, 128)
    .map((t) => ({
      type: 'function' as const,
      function: {
        name: t.function.name,
        ...(typeof t.function.description === 'string'
          ? { description: t.function.description.slice(0, 4000) }
          : {}),
        ...(t.function.parameters && typeof t.function.parameters === 'object'
          ? { parameters: t.function.parameters }
          : {}),
      },
    }));
  const maxTokens = Number(input.maxTokens);
  const temperature = Number(input.temperature);
  return {
    messages,
    ...(tools.length > 0 ? { tools } : {}),
    ...(input.toolChoice && ['auto', 'none', 'required'].includes(input.toolChoice)
      ? { toolChoice: input.toolChoice }
      : {}),
    ...(input.purpose === 'visitors' ? { purpose: 'visitors' as const } : {}),
    ...(Number.isFinite(maxTokens) && maxTokens > 0
      ? { maxTokens: Math.min(Math.round(maxTokens), 32_000) }
      : {}),
    ...(input.temperature !== undefined && Number.isFinite(temperature)
      ? { temperature: Math.min(Math.max(temperature, 0), 2) }
      : {}),
  };
}

/** A path of the site for a redirect (plugin API 1.83). */
function checkRedirectPath(from: unknown): string {
  if (typeof from !== 'string' || !/^\/(?!\/)/.test(from.trim()) || from.length > 2000) {
    throw new TypeError('A redirect starts from a path of the site, such as /old-page');
  }
  return from.trim();
}

function checkRedirect(redirect: unknown): PluginRedirect {
  const r = (redirect ?? {}) as { from?: unknown; to?: unknown; status?: unknown };
  const from = checkRedirectPath(r.from);
  const to = typeof r.to === 'string' ? r.to.trim() : '';
  if (!to || to.length > 2000 || !(/^\/(?!\/)/.test(to) || /^https?:\/\/[^\s]+$/i.test(to))) {
    throw new TypeError('A redirect goes to a path of the site or an http(s) address');
  }
  const status = r.status ?? 301;
  if (status !== 301 && status !== 302 && status !== 307 && status !== 308) {
    throw new TypeError('A redirect status is 301, 302, 307 or 308');
  }
  if (to === from) throw new TypeError('A redirect cannot lead to itself');
  return { from, to, status };
}
