import { createHash } from 'node:crypto';
import type { CxdDocument } from '@cleitext/blocks';
import {
  apiTokens,
  auditLog,
  comments,
  contentTypes,
  entries,
  entryLikes,
  entryTerms,
  inTransaction,
  media,
  mediaVariants,
  menus,
  mutedEmails,
  pluginSites,
  redirects,
  revisions,
  roles,
  settings,
  sessions,
  siteMembers,
  sites,
  superAdmins,
  taxonomies,
  terms,
  transactionFor,
  users,
  withContext,
  type DatabaseClient,
  type SiteTransaction,
} from '@cleitext/db';
import {
  pluginSchemaName,
  type CopyOptions,
  type NewEntryInput,
  type EntryQuery,
  type LanguageUsage,
  type PluginEntry,
  type PluginSite,
  type PluginTerm,
  type PendingLanguages,
  type ImportReport,
  type PersonalDataGroup,
  type EncodedPicture,
  type MediaPage,
  type PictureEncodeOptions,
  type PictureInfo,
  type PluginMedia,
  type PluginUser,
  type UserQuery,
  type PluginComment,
  type PluginTransaction,
  type RouteRequest,
  type TermQuery,
  type TranslationLink,
  type DocumentImportOptions,
} from '@cleitext/plugin-sdk';
import {
  mayMatchType,
  type FieldGroupInput,
  type FieldGroupView,
  type FieldObject,
  type LocationScreen,
  type OptionsPageInput,
  type OptionsPageView,
  fieldDefaults,
  fieldsValidator,
  type FieldDefinition,
  type FieldValues,
} from '@cleitext/shared';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, isNotNull, like, lt, ne, or, sql } from 'drizzle-orm';
import { CommentsService } from '../community/comments.service.js';
import { fetchPublic, sendPublic } from '../common/public-fetch.js';
import type { AuthContext } from '../common/request-context.js';
import { seal, unseal } from '../common/secrets.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { IdentityService } from '../auth/identity.service.js';
import { EntriesService } from '../content/entries.service.js';
import { defaultLocaleIn, LanguagesService, PENDING } from '../content/languages.service.js';
import { TermsService } from '../content/terms.service.js';
import { DATABASE, PLUGIN_DATABASE } from '../database/database.module.js';
import { MailService, type MailMessage } from '../mail/mail.service.js';
import { MediaService } from '../media/media.service.js';
import { PageCacheService } from '../public/page-cache.service.js';
import { importedMediaAddress } from '../public/imported-media.js';
import {
  isPublished,
  isTypeAvailable,
  loadSiteData,
  trailingSlashIn,
} from '../public/site-data.js';
import { importDocument } from '../transfer/importer.js';
import { avatarUrl } from '../profile/avatar.js';
import { blockRegistry } from '../content/block-registry.js';
import { sanitizeDocument } from '../content/html-sanitize.js';
import { transferDocumentSchema } from '../transfer/model.js';
import type { PluginServices } from './plugin-context.js';
import type { DynamicContext, DynamicSourceInfo } from '@cleitext/plugin-sdk';
import { DynamicSourcesService } from '../fields/dynamic-sources.service.js';
import { FieldGroupsService } from '../fields/field-groups.service.js';
import { UserFieldsService } from '../fields/user-fields.service.js';
import { OptionsPagesService } from '../fields/options-pages.service.js';
import { withPluginCssClasses, withThemeImport } from '../transfer/theme-import.js';
import { emptyWxrMetaResult, withWxrMeta } from '../transfer/wxr-meta.js';
import { refreshImportedFields, type RefreshFieldsReport } from '../transfer/refresh-fields.js';
import { phpMetaValue, phpUnserialize } from '@cleitext/plugin-sdk';
import { PluginHost, type LoadedPlugin } from './plugin-host.service.js';
import { PushService, type PushNotice } from '../push/push.service.js';
import { ChatService } from '../mcp/chat.service.js';
import type {
  AiChatInput,
  AiChatResult,
  AiCompleteInput,
  AiCompleteResult,
  PluginRedirect,
} from '@cleitext/plugin-sdk';
import { themeDirectories, themeFor } from '../public/themes.js';
import { readThemeFile, themeFiles } from '../themes/theme-files.js';
import { detectType, RESIZABLE, SOCIAL_VARIANT, socialImageNeeded } from '../media/media-types.js';
import sharp from 'sharp';

/** Core services exposed to plugins through their context facades. */
/** Plugin hooks called by an import: a background job, with its longer time limit (core 0.82). */
const JOB = { timeout: 'job' } as const;

@Injectable()
export class PluginServicesProvider implements PluginServices {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseClient,
    @Inject(PLUGIN_DATABASE) private readonly pluginDatabase: DatabaseClient,
    private readonly host: PluginHost,
    private readonly cache: PageCacheService,
    private readonly mail: MailService,
    private readonly languages: LanguagesService,
    private readonly entriesService: EntriesService,
    private readonly termsService: TermsService,
    private readonly identity: IdentityService,
    private readonly media: MediaService,
    private readonly commentsService: CommentsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly fieldGroupsService: FieldGroupsService,
    private readonly userFieldsService: UserFieldsService,
    private readonly dynamicService: DynamicSourcesService,
    private readonly optionsService: OptionsPagesService,
    private readonly chat: ChatService,
    private readonly push: PushService,
  ) {
    host.bind(this);
    // The site's emails reach the transport plugins (plugin API 1.60).
    mail.useDeliverer((message, siteId) => host.mailDeliver(message, siteId));
  }

  // ---- AI (plugin API 1.64) ------------------------------------------------------------

  aiComplete(siteId: string, input: AiCompleteInput): Promise<AiCompleteResult> {
    return this.chat.generate(siteId, input);
  }

  /** One round with tools (plugin API 1.79). */
  aiChat(siteId: string, input: AiChatInput): Promise<AiChatResult> {
    return this.chat.round(siteId, input);
  }

  // ---- Options pages (plugin API 1.48) --------------------------------------------------

  optionsPages(siteId: string): Promise<OptionsPageView[]> {
    return this.optionsService.pages(siteId);
  }

  siteOptionsPages(siteId: string): Promise<OptionsPageInput[]> {
    return this.optionsService.listSite(siteId);
  }

  saveSiteOptionsPage(siteId: string, page: unknown): Promise<OptionsPageInput> {
    return this.optionsService.saveSite(siteId, page);
  }

  removeSiteOptionsPage(siteId: string, slug: string): Promise<void> {
    return this.optionsService.removeSite(siteId, slug);
  }

  options(siteId: string, page: string, locale?: string): Promise<FieldValues> {
    return this.optionsService.values(siteId, page, locale);
  }

  updateOptions(
    siteId: string,
    page: string,
    values: FieldValues,
    locale?: string,
  ): Promise<FieldValues> {
    return this.optionsService.save(siteId, page, values, locale ? { locale } : {});
  }

  // ---- Custom fields (plugin API 1.47) --------------------------------------------------

  fieldGroups(siteId: string, object?: FieldObject): Promise<FieldGroupView[]> {
    return this.fieldGroupsService.groups(siteId, object);
  }

  blockFields(
    siteId: string,
    block: string,
  ): Promise<{ fields: FieldDefinition[]; groups: FieldGroupView[] }> {
    return this.fieldGroupsService.blockFields(siteId, block);
  }

  // ---- The site's theme (plugin API 1.49) -------------------------------------------------

  private async themeSlug(siteId: string): Promise<string | null> {
    const [row] = await withContext(this.database.db, { siteId }, (tx) =>
      tx.select({ theme: sites.themeSlug }).from(sites).where(eq(sites.id, siteId)),
    );
    return themeFor(row?.theme).slug;
  }

  async activeTheme(
    siteId: string,
  ): Promise<{ slug: string; name: string; version: string; parent?: string }> {
    const theme = themeFor(await this.themeSlug(siteId));
    return {
      slug: theme.slug,
      name: theme.name,
      version: theme.version,
      // A child theme (plugin API 1.50): the theme it is built on.
      ...(theme.parent ? { parent: theme.parent } : {}),
    };
  }

  /** A child theme's files over its parent's, by path (plugin API 1.50). */
  async themeFiles(siteId: string, dir: string): Promise<string[]> {
    const names = new Set<string>();
    for (const root of themeDirectories(await this.themeSlug(siteId))) {
      for (const name of await themeFiles(root, dir)) names.add(name);
    }
    return [...names].sort().slice(0, 200);
  }

  async themeFile(siteId: string, file: string): Promise<string | null> {
    for (const root of themeDirectories(await this.themeSlug(siteId))) {
      const text = await readThemeFile(root, file);
      if (text !== null) return text;
    }
    return null;
  }

  matchingFieldGroups(siteId: string, screen: LocationScreen): Promise<FieldGroupView[]> {
    return this.fieldGroupsService.matching(siteId, screen);
  }

  siteFieldGroups(siteId: string): Promise<FieldGroupInput[]> {
    return this.fieldGroupsService.listSite(siteId);
  }

  saveSiteFieldGroup(siteId: string, group: unknown): Promise<FieldGroupInput> {
    return this.fieldGroupsService.saveSite(siteId, group);
  }

  removeSiteFieldGroup(siteId: string, id: string): Promise<void> {
    return this.fieldGroupsService.removeSite(siteId, id);
  }

  updateTermFields(siteId: string, id: string, values: FieldValues): Promise<void> {
    return this.termsService.updateTermFields(siteId, id, values);
  }

  userFields(siteId: string, id: string): Promise<FieldValues> {
    return this.userFieldsService.values(siteId, id);
  }

  async updateUserFields(siteId: string, id: string, values: FieldValues): Promise<void> {
    await this.userFieldsService.save(siteId, null, id, values, 'edit');
  }

  dynamicSources(siteId: string): Promise<DynamicSourceInfo[]> {
    return this.dynamicService.sources(siteId);
  }

  resolveDynamic(siteId: string, id: string, context: DynamicContext): Promise<unknown> {
    return this.dynamicService.resolve(siteId, id, context);
  }

  async pluginSites(slug: string): Promise<string[]> {
    const pairs = await pluginSites(this.database.db);
    return [...new Set(pairs.filter((p) => p.slug === slug).map((p) => p.siteId))];
  }

  async site(siteId: string): Promise<PluginSite> {
    const { site, trailingSlash, timezone, ipMonths } = await withContext(
      this.database.db,
      { siteId },
      async (tx) => {
        const [row] = await tx.select().from(sites).where(eq(sites.id, siteId));
        const core = async (key: string) =>
          (
            await tx
              .select({ value: settings.value })
              .from(settings)
              .where(and(eq(settings.namespace, 'core'), eq(settings.key, key)))
          )[0]?.value;
        return {
          site: row,
          trailingSlash: await trailingSlashIn(tx),
          timezone: await core('timezone'),
          ipMonths: await core('commentIpMonths'),
        };
      },
    );
    const defaultLocale = site?.defaultLocale ?? 'en';
    return {
      id: siteId,
      name: site?.name ?? '',
      defaultLocale,
      locales: (await this.languages.locales(siteId, defaultLocale)).map((l) => l.code),
      trailingSlash,
      // The zone of Settings → General, as the admin shows it (core 0.81).
      timezone: typeof timezone === 'string' && timezone ? timezone : (site?.timezone ?? 'UTC'),
      // How long comments keep their IP address (core 0.131), for privacy policies.
      commentIpMonths:
        typeof ipMonths === 'number' && Number.isInteger(ipMonths) && ipMonths >= 0 ? ipMonths : 12,
    };
  }

  /** The user a plugin acts for: their permissions apply to what it does. */
  private async actor(siteId: string, userId: string): Promise<AuthContext> {
    const auth = await this.identity.load(siteId, userId, '');
    if (!auth) throw new ForbiddenException('That user cannot act on this site.');
    return auth;
  }

  private async siteData(tx: SiteTransaction, siteId: string) {
    const locales = await this.languages.locales(siteId, await defaultLocaleIn(tx, siteId));
    return loadSiteData(tx, await this.host.activeSlugs(siteId), locales);
  }

  /** A draft written by a plugin, as a user would save it (plugin API 1.70). */
  async createEntry(
    siteId: string,
    input: NewEntryInput,
    options: { userId: string },
  ): Promise<PluginEntry> {
    const auth = await this.actor(siteId, options.userId);
    const view = await this.entriesService.create(
      siteId,
      auth,
      {
        type: input.type,
        title: input.title,
        ...(input.locale ? { locale: input.locale } : {}),
        ...(input.excerpt !== undefined ? { excerpt: input.excerpt } : {}),
        ...(input.document !== undefined ? { document: input.document } : {}),
        ...(input.fields !== undefined ? { fields: input.fields } : {}),
        ...(input.featuredMediaId !== undefined ? { featuredMediaId: input.featuredMediaId } : {}),
      },
      '',
    );
    // Terms as the editor assigns them (plugin API 1.71): its checks, its rights.
    if (input.terms && Object.keys(input.terms).length) {
      await this.entriesService.update(siteId, auth, view.id, { terms: input.terms }, '');
    }
    const [entry] = await this.findEntries(siteId, { ids: [view.id], status: 'any', limit: 1 });
    return entry!;
  }

  /** Published now, or scheduled when `at` is in the future (plugin API 1.70). */
  async publishEntry(
    siteId: string,
    id: string,
    options: { userId: string; at?: string },
  ): Promise<PluginEntry> {
    const auth = await this.actor(siteId, options.userId);
    const at = options.at ? new Date(options.at) : null;
    if (at && at.getTime() > Date.now() + 60_000) {
      await this.entriesService.schedule(siteId, auth, id, at, '');
    } else {
      await this.entriesService.publish(siteId, auth, id, '');
    }
    const [entry] = await this.findEntries(siteId, { ids: [id], status: 'any', limit: 1 });
    return entry!;
  }

  /** Back to draft, as the editor's Unpublish (plugin API 1.83). */
  async unpublishEntry(
    siteId: string,
    id: string,
    options: { userId: string },
  ): Promise<PluginEntry> {
    const auth = await this.actor(siteId, options.userId);
    await this.entriesService.unpublish(siteId, auth, id, '');
    const [entry] = await this.findEntries(siteId, { ids: [id], status: 'any', limit: 1 });
    return entry!;
  }

  // ---- Redirects (plugin API 1.83) -------------------------------------------------------

  async setRedirect(siteId: string, redirect: PluginRedirect): Promise<void> {
    await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .insert(redirects)
        .values({ siteId, fromPath: redirect.from, toPath: redirect.to, status: redirect.status })
        .onConflictDoUpdate({
          target: [redirects.siteId, redirects.fromPath],
          set: { toPath: redirect.to, status: redirect.status },
        }),
    );
    await this.cache.invalidate(siteId, ['site']);
  }

  async removeRedirect(siteId: string, from: string): Promise<boolean> {
    const rows = await withContext(this.database.db, { siteId }, (tx) =>
      tx.delete(redirects).where(eq(redirects.fromPath, from)).returning({ id: redirects.id }),
    );
    if (rows.length > 0) await this.cache.invalidate(siteId, ['site']);
    return rows.length > 0;
  }

  async getRedirect(siteId: string, from: string): Promise<PluginRedirect | null> {
    const [row] = await withContext(this.database.db, { siteId }, (tx) =>
      tx.select().from(redirects).where(eq(redirects.fromPath, from)),
    );
    if (!row || row.status === 410) return null;
    return { from: row.fromPath, to: row.toPath, status: row.status as PluginRedirect['status'] };
  }

  async copyEntry(siteId: string, id: string, options: CopyOptions): Promise<PluginEntry> {
    const auth = await this.actor(siteId, options.userId);
    const source = await this.entriesService.get(siteId, auth, id);
    const copy = await this.entriesService.copyToLocale(
      siteId,
      auth,
      id,
      options.locale ?? source.locale,
      '',
    );
    const [entry] = await this.findEntries(siteId, { ids: [copy.id], status: 'any', limit: 1 });
    return entry!;
  }

  async entryTranslations(siteId: string, id: string): Promise<TranslationLink[]> {
    const links = await this.languages.translations(siteId, 'entry', [id]);
    return (links.get(id) ?? []).map((l) => ({ id: l.id, locale: l.locale }));
  }

  async updateFields(
    siteId: string,
    id: string,
    values: FieldValues,
    options: { userId: string },
  ): Promise<void> {
    const auth = await this.actor(siteId, options.userId);
    const entry = await this.entriesService.get(siteId, auth, id);
    const current = (entry.revision?.fields ?? {}) as FieldValues;
    const merged: FieldValues = { ...current };
    for (const [key, value] of Object.entries(values)) {
      // Field groups are objects: only the given fields of a group change.
      merged[key] =
        isPlainObject(value) && isPlainObject(current[key])
          ? { ...(current[key] as FieldValues), ...value }
          : value;
    }
    await this.entriesService.update(siteId, auth, id, { fields: merged }, '');
  }

  async updateEntry(
    siteId: string,
    id: string,
    changes: { title?: string; excerpt?: string | null; document?: unknown; fields?: FieldValues },
    options: { userId: string },
  ): Promise<void> {
    const auth = await this.actor(siteId, options.userId);
    await this.entriesService.update(
      siteId,
      auth,
      id,
      {
        ...(changes.title !== undefined ? { title: changes.title } : {}),
        ...(changes.excerpt !== undefined ? { excerpt: changes.excerpt } : {}),
        ...(changes.document !== undefined ? { document: changes.document } : {}),
        ...(changes.fields !== undefined ? { fields: changes.fields } : {}),
      },
      '',
    );
  }

  async revisionOf(
    siteId: string,
    id: string,
  ): Promise<{
    title: string;
    excerpt: string | null;
    document: unknown;
    fields: FieldValues;
  } | null> {
    const row = await withContext(this.database.db, { siteId }, async (tx) => {
      const [found] = await tx
        .select({ revision: revisions })
        .from(entries)
        .innerJoin(revisions, eq(revisions.id, entries.currentRevisionId))
        .where(and(eq(entries.id, id), ne(entries.status, 'trashed')));
      return found?.revision;
    });
    if (!row) return null;
    return {
      title: row.title,
      excerpt: row.excerpt ?? null,
      document: row.document,
      fields: (row.fields as FieldValues) ?? {},
    };
  }

  seal(value: string): unknown {
    return seal(this.config.appSecret, value);
  }

  unseal(sealed: unknown): string | null {
    return unseal(this.config.appSecret, sealed);
  }

  fieldsOf(
    siteId: string,
    type: string,
  ): Promise<{ fields: FieldDefinition[]; groups: { id: string; fields: FieldDefinition[] }[] }> {
    return withContext(this.database.db, { siteId }, async (tx) => {
      const [row] = await tx.select().from(contentTypes).where(eq(contentTypes.slug, type));
      if (!row) return { fields: [], groups: [] };
      const { fields } = await this.host.fieldsFor(siteId, row);
      // Every group that may show on the type: the owners', the plugins'.
      const groups = (await this.fieldGroupsService.groups(siteId, 'entry')).filter(
        (g) => g.storage !== 'document' && mayMatchType(g.location ?? [], row.slug),
      );
      return { fields, groups: groups.map((g) => ({ id: g.id, fields: g.fields })) };
    });
  }

  findTerms(siteId: string, query: TermQuery): Promise<PluginTerm[]> {
    return withContext(this.database.db, { siteId }, async (tx) => {
      const data = await this.siteData(tx, siteId);
      const rows = await tx
        .select({ term: terms, taxonomy: taxonomies.slug })
        .from(terms)
        .innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
        .where(
          and(
            ...(query.taxonomy ? [eq(taxonomies.slug, query.taxonomy)] : []),
            ...(query.locale ? [eq(terms.locale, query.locale)] : []),
            ...(query.ids?.length ? [inArray(terms.id, query.ids)] : []),
          ),
        )
        .orderBy(asc(terms.position), asc(terms.name))
        .limit(Math.min(Math.max(query.limit ?? 100, 1), 500));
      // Published entries of each term (a tag cloud, a category list).
      const counts = new Map<string, number>();
      if (query.withCounts && rows.length > 0) {
        const found = await tx
          .select({ termId: entryTerms.termId, n: count() })
          .from(entryTerms)
          .innerJoin(entries, eq(entries.id, entryTerms.entryId))
          .where(
            and(
              inArray(
                entryTerms.termId,
                rows.map((r) => r.term.id),
              ),
              eq(entries.status, 'published'),
              isNotNull(entries.publishedRevisionId),
            ),
          )
          .groupBy(entryTerms.termId);
        for (const row of found) counts.set(row.termId, Number(row.n));
      }
      return rows.map(({ term, taxonomy }) => ({
        id: term.id,
        taxonomy,
        locale: term.locale,
        slug: term.slug,
        name: term.name,
        parentId: term.parentId,
        url: data.urls.term(taxonomy, term.slug, term.locale),
        description: term.description,
        fields: term.fields as FieldValues,
        position: term.position,
        ...(query.withCounts ? { count: counts.get(term.id) ?? 0 } : {}),
      }));
    });
  }

  async copyTerm(
    siteId: string,
    id: string,
    options: CopyOptions & { name?: string; slug?: string; parentId?: string | null },
  ): Promise<PluginTerm> {
    const auth = await this.actor(siteId, options.userId);
    const [source] = await this.findTerms(siteId, { ids: [id], limit: 1 });
    if (!source) throw new BadRequestException('Term not found.');
    const copy = await this.termsService.copyToLocale(siteId, auth, id, {
      locale: options.locale ?? source.locale,
      name: options.name,
      ...(options.slug ? { slug: options.slug } : {}),
      parentId: options.parentId ?? null,
    });
    const [term] = await this.findTerms(siteId, { ids: [copy.id], limit: 1 });
    return term!;
  }

  languageUsage(siteId: string): Promise<Record<string, LanguageUsage>> {
    return withContext(this.database.db, { siteId }, async (tx) => {
      const usage: Record<string, LanguageUsage> = {};
      const add = (rows: { locale: string; n: number }[], key: keyof LanguageUsage) => {
        for (const { locale, n } of rows)
          (usage[locale] ??= { entries: 0, terms: 0, menus: 0 })[key] = n;
      };
      const count = sql<number>`count(*)::int`;
      add(
        await tx
          .select({ locale: entries.locale, n: count })
          .from(entries)
          .where(ne(entries.status, 'trashed'))
          .groupBy(entries.locale),
        'entries',
      );
      add(
        await tx.select({ locale: terms.locale, n: count }).from(terms).groupBy(terms.locale),
        'terms',
      );
      add(
        await tx.select({ locale: menus.locale, n: count }).from(menus).groupBy(menus.locale),
        'menus',
      );
      return usage;
    });
  }

  async setDefaultLocale(siteId: string, code: string): Promise<void> {
    await withContext(this.database.db, { siteId }, async (tx) => {
      const current = await defaultLocaleIn(tx, siteId);
      if (!(await this.languages.allowed(siteId, current, code))) {
        throw new BadRequestException(`The language "${code}" is not one of the site's languages.`);
      }
      await tx.execute(sql`select cleitext_app_set_default_locale(${code})`);
    });
    await this.languagesChanged(siteId);
  }

  /** Every process drops its cached languages and pages of the site. */
  languagesChanged(siteId: string): Promise<void> {
    return this.cache.invalidate(siteId, ['site'], { sites: true });
  }

  async pendingLanguages(siteId: string): Promise<PendingLanguages | null> {
    const [row] = await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .select({ value: settings.value })
        .from(settings)
        .where(and(eq(settings.namespace, PENDING.namespace), eq(settings.key, PENDING.key))),
    );
    return (row?.value as PendingLanguages | undefined) ?? null;
  }

  async clearPendingLanguages(siteId: string): Promise<void> {
    await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .delete(settings)
        .where(and(eq(settings.namespace, PENDING.namespace), eq(settings.key, PENDING.key))),
    );
  }

  async storageGet(plugin: LoadedPlugin, siteId: string, key: string): Promise<unknown> {
    const [row] = await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .select({ value: settings.value })
        .from(settings)
        .where(
          and(eq(settings.namespace, `plugin:${plugin.slug}`), eq(settings.key, storageKey(key))),
        ),
    );
    return row?.value ?? null;
  }

  async storageSet(
    plugin: LoadedPlugin,
    siteId: string,
    key: string,
    value: unknown,
  ): Promise<void> {
    await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .insert(settings)
        .values({ siteId, namespace: `plugin:${plugin.slug}`, key: storageKey(key), value })
        .onConflictDoUpdate({
          target: [settings.siteId, settings.namespace, settings.key],
          set: { value },
        }),
    );
  }

  async storageDelete(plugin: LoadedPlugin, siteId: string, key: string): Promise<void> {
    await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .delete(settings)
        .where(
          and(eq(settings.namespace, `plugin:${plugin.slug}`), eq(settings.key, storageKey(key))),
        ),
    );
  }

  /**
   * What the core keeps about an email on a site (GDPR access request): the
   * account, if it can use the site, its sessions, tokens and recent activity.
   */
  async corePersonalData(siteId: string, email: string): Promise<PersonalDataGroup[]> {
    // Users are visible to the site only when they are its members (RLS).
    const found = await withContext(this.database.db, { siteId }, async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.email, email));
      if (!user) return null;
      const [member] = await tx
        .select({ roleId: siteMembers.roleId })
        .from(siteMembers)
        .where(and(eq(siteMembers.siteId, siteId), eq(siteMembers.userId, user.id)));
      if (!member) return null;
      const [admin] = await tx.select().from(superAdmins).where(eq(superAdmins.userId, user.id));
      return {
        user,
        admin: Boolean(admin),
        sessionRows: await tx.select().from(sessions).where(eq(sessions.userId, user.id)),
        tokens: await tx.select().from(apiTokens).where(eq(apiTokens.userId, user.id)),
        activity: await tx
          .select()
          .from(auditLog)
          .where(and(eq(auditLog.siteId, siteId), eq(auditLog.userId, user.id)))
          .orderBy(desc(auditLog.createdAt))
          .limit(1000),
      };
    });
    const community = await this.communityPersonalData(siteId, email, found?.user.id ?? null);
    if (!found) return community;
    const { user, admin, sessionRows, tokens, activity } = found;
    const date = (value: Date | null) => value?.toISOString() ?? null;
    return [
      {
        id: 'core.account',
        label: { en: 'Account', it: 'Account' },
        items: [
          {
            email: user.email,
            name: user.displayName,
            language: user.locale,
            created: date(user.createdAt),
            lastSignIn: date(user.lastLoginAt),
            twoFactor: Boolean(user.totpConfirmedAt),
            superAdmin: admin,
            bio: user.bio || null,
            website: user.website,
            authorPage: user.slug,
          },
        ],
      },
      {
        id: 'core.sessions',
        label: { en: 'Sessions', it: 'Sessioni' },
        items: sessionRows.map((row) => ({
          ip: row.ip,
          browser: row.userAgent,
          lastSeen: date(row.lastSeenAt),
          expires: date(row.expiresAt),
        })),
      },
      {
        id: 'core.tokens',
        label: {
          en: 'API tokens and connected assistants',
          it: 'Token API e assistenti collegati',
        },
        items: tokens.map((row) => ({
          name: row.name,
          created: date(row.createdAt),
          lastUsed: date(row.lastUsedAt),
        })),
      },
      {
        id: 'core.activity',
        label: { en: 'Activity on the site', it: 'Attività sul sito' },
        items: activity.map((row) => ({
          action: row.action,
          target: row.targetType ? `${row.targetType} ${row.targetId ?? ''}`.trim() : null,
          ip: row.ip,
          date: date(row.createdAt),
        })),
      },
      ...community,
      ...(await this.userFieldsPersonalData(siteId, email)),
    ];
  }

  /** The values of the site's user fields of an address's account (plugin API 1.47). */
  private async userFieldsPersonalData(
    siteId: string,
    email: string,
  ): Promise<PersonalDataGroup[]> {
    const values = await this.userFieldsService.forEmail(siteId, email);
    return values
      ? [
          {
            id: 'core.fields',
            label: { en: 'Profile fields', it: 'Campi del profilo' },
            // One line per group (or field), its values as JSON.
            items: [
              Object.fromEntries(
                Object.entries(values).map(([key, value]) => [
                  key,
                  value === null || ['string', 'number', 'boolean'].includes(typeof value)
                    ? (value as string | number | boolean | null)
                    : JSON.stringify(value),
                ]),
              ),
            ],
          },
        ]
      : [];
  }

  /** Erases the site's user field values of an address (plugin API 1.47). */
  async eraseUserFields(
    siteId: string,
    email: string,
  ): Promise<{ removed: number; retained: number }> {
    return { removed: await this.userFieldsService.eraseEmail(siteId, email), retained: 0 };
  }

  /** Comments written with an email address or by its account, and its likes (RF-COM). */
  private async communityPersonalData(
    siteId: string,
    email: string,
    userId: string | null,
  ): Promise<PersonalDataGroup[]> {
    const { rows, likes } = await withContext(this.database.db, { siteId }, async (tx) => ({
      rows: await tx
        .select({ comment: comments, entryTitle: entries.title })
        .from(comments)
        .innerJoin(entries, eq(entries.id, comments.entryId))
        .where(
          userId
            ? or(eq(comments.authorEmail, email), eq(comments.userId, userId))
            : eq(comments.authorEmail, email),
        )
        .orderBy(asc(comments.createdAt)),
      likes: userId
        ? await tx
            .select({ entryTitle: entries.title, createdAt: entryLikes.createdAt })
            .from(entryLikes)
            .innerJoin(entries, eq(entries.id, entryLikes.entryId))
            .where(eq(entryLikes.liker, `user:${userId}`))
        : [],
    }));
    const groups: PersonalDataGroup[] = [];
    if (rows.length > 0) {
      groups.push({
        id: 'core.comments',
        label: { en: 'Comments', it: 'Commenti' },
        items: rows.map(({ comment, entryTitle }) => ({
          on: entryTitle,
          name: comment.authorName,
          email: comment.authorEmail,
          website: comment.authorUrl,
          content: comment.content,
          status: comment.status,
          ip: comment.ip,
          browser: comment.userAgent,
          date: comment.createdAt.toISOString(),
        })),
      });
    }
    if (likes.length > 0) {
      groups.push({
        id: 'core.likes',
        label: { en: 'Likes', it: 'Mi piace' },
        items: likes.map((l) => ({ on: l.entryTitle, date: l.createdAt.toISOString() })),
      });
    }
    return groups;
  }

  /**
   * Erasure request (art. 17): comments are anonymized as WordPress does
   * (their text stays, without name, email, website and address), likes go.
   */
  async eraseCommunityData(
    siteId: string,
    email: string,
  ): Promise<{ removed: number; retained: number; messages?: string[] }> {
    return withContext(this.database.db, { siteId }, async (tx) => {
      const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
      const changed = await tx
        .update(comments)
        .set({
          authorName: 'Anonymous',
          authorEmail: '',
          authorUrl: null,
          ip: null,
          userAgent: null,
          userId: null,
          notifyReplies: false,
          updatedAt: new Date(),
        })
        .where(
          user
            ? or(eq(comments.authorEmail, email), eq(comments.userId, user.id))
            : eq(comments.authorEmail, email),
        )
        .returning({ entryId: comments.entryId });
      const liked = user
        ? await tx
            .delete(entryLikes)
            .where(eq(entryLikes.liker, `user:${user.id}`))
            .returning({ entryId: entryLikes.entryId })
        : [];
      // Like counts follow.
      for (const entryId of new Set(liked.map((l) => l.entryId))) {
        await tx
          .update(entries)
          .set({
            likeCount: sql`(SELECT count(*) FROM entry_likes WHERE entry_id = ${entryId})::int`,
          })
          .where(eq(entries.id, entryId));
      }
      const touched = [...new Set([...changed, ...liked].map((r) => r.entryId))];
      if (touched.length > 0) {
        await this.cache.invalidate(siteId, [...touched.map((id) => `entry:${id}`), 'comments']);
      }
      return {
        removed: changed.length + liked.length,
        retained: 0,
        ...(changed.length > 0
          ? { messages: [`${changed.length} comment(s) anonymized; their text stays on the site.`] }
          : {}),
      };
    });
  }

  /**
   * Field values of entries imported before (plugin API 1.87): the active
   * plugins read the export's meta (`import.wxrMeta`) and what they return
   * is written onto the entries the earlier import of the same source
   * created; nothing is imported. Plugins hear `entry.saved` for each
   * changed entry, so their own tables follow.
   */
  async refreshFields(
    siteId: string,
    input: unknown,
    options: {
      userId: string;
      wxrMeta: NonNullable<DocumentImportOptions['wxrMeta']>;
      groups?: string[];
      dryRun?: boolean;
    },
  ): Promise<RefreshFieldsReport> {
    const auth = await this.identity.load(siteId, options.userId, '');
    if (!auth || !auth.capabilities.includes('edit_others_entries'))
      throw new ForbiddenException('This user cannot change the entries of others.');
    const parsed = transferDocumentSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        `Not a valid transfer document: ${parsed.error.issues[0]?.path.join('.') || 'root'} ${parsed.error.issues[0]?.message ?? ''}`.trim(),
      );
    }
    const defaultLocale = await withContext(this.database.db, { siteId }, (tx) =>
      defaultLocaleIn(tx, siteId),
    );
    const meta = options.wxrMeta;
    const result = await this.host.applyFilter(
      'import.wxrMeta',
      emptyWxrMetaResult(),
      {
        siteId,
        locale: parsed.data.entries[0]?.locale ?? defaultLocale,
        items: Array.isArray(meta.items) ? meta.items : [],
        terms: Array.isArray(meta.terms) ? meta.terms : [],
        options: meta.options ?? null,
        authors: Array.isArray(meta.authors) ? meta.authors : [],
        types: recordOfStrings(meta.types),
        taxonomies: recordOfStrings(meta.taxonomies),
        unserialize: phpUnserialize,
        metaValue: phpMetaValue,
      },
      siteId,
      JOB,
    );
    const report = await refreshImportedFields(this.database.db, {
      siteId,
      document: parsed.data,
      values: (result.entries ?? {}) as Record<string, unknown>,
      groups: options.groups,
      dryRun: options.dryRun,
      userId: options.userId,
    });
    if (report.dryRun || report.changed.length === 0) return report;
    await this.cache.invalidate(siteId, ['site']);
    // As after a save from the editor: plugins keeping copies (tables, indexes) follow.
    for (const changed of report.changed) {
      const [entry] = await this.findEntries(siteId, {
        ids: [changed.id],
        status: 'any',
        limit: 1,
      });
      if (!entry) continue;
      await this.host.emit(
        'entry.saved',
        {
          entry: {
            id: entry.id,
            siteId,
            type: entry.type,
            locale: entry.locale,
            slug: entry.slug,
            title: entry.title,
            status: entry.status,
            fields: (entry.fields ?? {}) as Record<string, unknown>,
          },
        },
        siteId,
        options.userId,
        JOB,
      );
    }
    return report;
  }

  /**
   * A transfer document built by an import plugin (plugin API 1.8), e.g. from
   * a WordPress export uploaded in the admin. Unlike the CLI, media files are
   * only downloaded from public addresses: the file comes from a browser, so
   * it must not reach the server's own network or its disk.
   */
  async importDocument(
    siteId: string,
    input: unknown,
    options: DocumentImportOptions,
  ): Promise<ImportReport> {
    const auth = await this.identity.load(siteId, options.userId, '');
    if (!auth) throw new ForbiddenException('This user cannot import into the site.');
    const parsed = transferDocumentSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        `Not a valid transfer document: ${parsed.error.issues[0]?.path.join('.') || 'root'} ${parsed.error.issues[0]?.message ?? ''}`.trim(),
      );
    }
    const defaultLocale = await withContext(this.database.db, { siteId }, (tx) =>
      defaultLocaleIn(tx, siteId),
    );
    const locales = await this.languages.locales(siteId, defaultLocale);
    const codes = new Set(locales.map((l) => l.code));
    const unknown = [
      ...new Set([...parsed.data.entries, ...parsed.data.terms].map((r) => r.locale)),
    ].filter((code) => !codes.has(code));
    if (unknown.length > 0) {
      throw new BadRequestException(`The site has no language "${unknown.join('", "')}".`);
    }
    // A WordPress export's meta (plugin API 1.48): active plugins make field
    // values, groups, options pages and options of it, added to the document.
    const wxrWarnings = options.wxrMeta
      ? withWxrMeta(
          parsed.data,
          await this.host.applyFilter(
            'import.wxrMeta',
            emptyWxrMetaResult(),
            {
              siteId,
              locale: parsed.data.entries[0]?.locale ?? defaultLocale,
              items: Array.isArray(options.wxrMeta.items) ? options.wxrMeta.items : [],
              terms: Array.isArray(options.wxrMeta.terms) ? options.wxrMeta.terms : [],
              options: options.wxrMeta.options ?? null,
              // Authors and the slugs given to custom types (plugin API 1.49).
              authors: Array.isArray(options.wxrMeta.authors) ? options.wxrMeta.authors : [],
              types: recordOfStrings(options.wxrMeta.types),
              taxonomies: recordOfStrings(options.wxrMeta.taxonomies),
              unserialize: phpUnserialize,
              metaValue: phpMetaValue,
            },
            siteId,
            JOB,
          ),
        )
      : [];
    // The active theme's page options and class names of a WordPress import (core 0.82).
    wxrWarnings.push(
      ...withThemeImport(parsed.data, themeFor(await this.themeSlug(siteId)), options.wxrMeta),
    );
    // Class names the active plugins render under their own names (plugin API 1.53).
    if (parsed.data.source.kind === 'wordpress' && parsed.data.site.additionalCss?.site) {
      const classes = await this.host.applyFilter(
        'import.cssClasses',
        {} as Record<string, string>,
        { siteId },
        siteId,
        JOB,
      );
      wxrWarnings.push(...withPluginCssClasses(parsed.data, classes));
    }
    const report = await importDocument(parsed.data, {
      db: this.database.db,
      // WordPress blocks without an equivalent: active plugins may convert them.
      importBlock: (block) =>
        this.host.applyFilter('import.block', null, { siteId, ...block }, siteId, JOB),
      // Shortcodes standing alone: active plugins may turn them into their blocks.
      importShortcode: (shortcode) =>
        this.host.applyFilter('import.shortcode', null, { siteId, ...shortcode }, siteId, JOB),
      // Settings meant for plugins (e.g. a page builder's kit): the active ones take theirs.
      importPluginData: (input) =>
        this.host.applyFilter(
          'import.pluginData',
          null,
          { siteId, userId: options.userId, ...input },
          siteId,
          JOB,
        ),
      siteId,
      asUserId: options.userId,
      // As when saving from the editor: raw HTML only for those who may publish it.
      ...(auth.capabilities.includes('unfiltered_html')
        ? {}
        : {
            sanitize: (document: CxdDocument) =>
              sanitizeDocument(document, (type) => blockRegistry.get(type)?.htmlAttributes),
          }),
      media: this.media,
      cache: this.cache,
      readFile: async (file) => {
        if (!/^https?:\/\//i.test(file)) throw new Error('not a web address');
        const { data } = await fetchPublic(file, {
          maxBytes: this.config.media.maxBytes,
          timeoutMs: 60_000,
          allowHttp: true,
          userAgent: 'Cleitext-Importer/1.0',
        });
        return data;
      },
      activePlugins: await this.host.activeSlugs(siteId),
      locales,
      onLanguagesPending: () => this.host.emit('languages.pending', {}, siteId, undefined, JOB),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      ...(options.onCounts ? { onCounts: options.onCounts } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    report.warnings.unshift(...wxrWarnings);
    return report;
  }

  async findComments(
    siteId: string,
    query: {
      entryId?: string;
      type?: string;
      status?: PluginComment['status'] | 'any';
      userId?: string;
      authorEmail?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<PluginComment[]> {
    const uuid = /^[0-9a-f-]{36}$/i;
    if ((query.entryId && !uuid.test(query.entryId)) || (query.userId && !uuid.test(query.userId)))
      return [];
    const status = query.status ?? 'approved';
    const rows = await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .select()
        .from(comments)
        .where(
          and(
            query.entryId ? eq(comments.entryId, query.entryId) : undefined,
            query.type ? eq(comments.type, query.type) : undefined,
            status === 'any' ? undefined : eq(comments.status, status),
            query.userId ? eq(comments.userId, query.userId) : undefined,
            query.authorEmail
              ? eq(comments.authorEmail, query.authorEmail.trim().toLowerCase())
              : undefined,
          ),
        )
        .orderBy(desc(comments.createdAt))
        .limit(Math.min(Math.max(query.limit ?? 100, 1), 1000))
        .offset(Math.max(query.offset ?? 0, 0)),
    );
    return rows.map((r) => ({
      id: r.id,
      entryId: r.entryId,
      parentId: r.parentId,
      type: r.type,
      status: r.status,
      userId: r.userId,
      authorName: r.authorName,
      content: r.content,
      meta: r.meta,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async postComment(
    request: RouteRequest,
    input: {
      entryId: string;
      type: string;
      content: string;
      meta?: Record<string, unknown>;
      authorName?: string;
      authorEmail?: string;
    },
  ): Promise<{ id: string; status: PluginComment['status'] }> {
    const who = request.user
      ? await withContext(this.database.db, { siteId: request.siteId }, async (tx) => {
          const [user] = await tx
            .select({ email: users.email })
            .from(users)
            .where(eq(users.id, request.user!.id));
          return user
            ? {
                userId: request.user!.id,
                displayName: request.user!.displayName,
                email: user.email,
                capabilities: request.user!.capabilities,
              }
            : null;
        })
      : null;
    try {
      return await this.commentsService.post(
        request.siteId,
        {
          entryId: input.entryId,
          content: input.content,
          ...(input.authorName !== undefined ? { authorName: input.authorName } : {}),
          ...(input.authorEmail !== undefined ? { authorEmail: input.authorEmail } : {}),
        },
        who,
        {
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
          locale: request.locale,
          origin: request.origin,
        },
        { type: input.type, meta: input.meta ?? {}, anyEntry: true },
      );
    } catch (error) {
      // The visitor's message, as the core says it, with its status.
      if (error instanceof HttpException)
        throw Object.assign(new Error(error.message), { status: error.getStatus() });
      throw error;
    }
  }

  async setCommentStatus(
    siteId: string,
    ids: string[],
    status: PluginComment['status'],
    options: { origin: string; plugin: string; userId?: string },
  ): Promise<number> {
    const auth = options.userId ? await this.actor(siteId, options.userId) : null;
    return this.commentsService.setStatus(
      siteId,
      auth,
      ids,
      status,
      options.origin,
      options.plugin,
    );
  }

  async removeComments(
    siteId: string,
    ids: string[],
    options: { plugin: string; userId?: string },
  ): Promise<number> {
    const auth = options.userId ? await this.actor(siteId, options.userId) : null;
    return this.commentsService.remove(siteId, auth, ids, options.plugin);
  }

  async httpSend(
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
  ): Promise<{ status: number; type: string; text: string; base64?: string; location?: string }> {
    const res = await sendPublic(request.url, {
      method: request.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      ...(request.headers ? { headers: request.headers } : {}),
      ...(request.body !== undefined ? { body: request.body } : {}),
      // Files (fonts, images) may be larger than API answers.
      maxBytes: request.binary ? 5 * 1024 * 1024 : 1024 * 1024,
      timeoutMs: request.timeoutMs,
      userAgent: request.userAgent ?? `Cleitext-Plugin/${plugin.slug}`,
    });
    const location = res.location ? { location: res.location } : {};
    if (request.binary)
      return {
        status: res.status,
        type: res.type,
        text: '',
        base64: res.data.toString('base64'),
        ...location,
      };
    return { status: res.status, type: res.type, text: res.data.toString('utf8'), ...location };
  }

  /** A file from a public address into the site's library (plugin API 1.30). */
  async mediaFromUrl(
    plugin: LoadedPlugin,
    siteId: string,
    url: string,
    options: { userId: string; alt?: string; filename?: string },
  ): Promise<PluginMedia> {
    if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) addresses can be downloaded.');
    const file = await fetchPublic(url, {
      maxBytes: this.config.media.maxBytes,
      timeoutMs: 60_000,
      allowHttp: true,
      userAgent: `Cleitext-Plugin/${plugin.slug}`,
    });
    const name =
      options.filename ??
      decodeURIComponent(file.url.pathname.split('/').pop() ?? '').replace(/[^\w.-]+/g, '-');
    // As that person uploading it: their permissions apply.
    const auth = await this.actor(siteId, options.userId);
    if (!auth.capabilities.includes('upload_media'))
      throw new ForbiddenException('That user cannot add files to the media library.');
    const view = await this.media.upload(
      siteId,
      auth,
      { filename: name.slice(0, 120) || 'file', data: file.data },
      '127.0.0.1',
    );
    if (options.alt) {
      const locale = await withContext(this.database.db, { siteId }, (tx) =>
        defaultLocaleIn(tx, siteId),
      );
      await this.media.update(siteId, auth, view.id, {
        alt: { [locale]: options.alt.slice(0, 500) },
      });
    }
    const item = await this.mediaItem(siteId, view.id);
    if (!item) throw new Error('The file could not be added.');
    return item;
  }

  /** Library addresses of imported files by their old paths (plugin API 1.61). */
  async importedMediaUrls(
    siteId: string,
    paths: readonly string[],
  ): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    await withContext(this.database.db, { siteId }, async (tx) => {
      for (const raw of paths) {
        // An address of the old site, or a path: its path, decoded.
        let path: string;
        try {
          path = decodeURIComponent(
            raw.replace(/^(?:https?:)?\/\/[^/]+/i, '').replace(/[?#].*$/, ''),
          );
        } catch {
          continue;
        }
        const found = await importedMediaAddress(tx, path);
        if (found) out[raw] = found;
      }
    });
    return out;
  }

  async mediaItem(siteId: string, id: string): Promise<PluginMedia | null> {
    const [row, variants] = await withContext(this.database.db, { siteId }, async (tx) => {
      const [found] = await tx.select().from(media).where(eq(media.id, id));
      const rows = found
        ? await tx.select().from(mediaVariants).where(eq(mediaVariants.mediaId, id))
        : [];
      return [found, rows] as const;
    });
    return row
      ? {
          id: row.id,
          url: `/media/${row.storageKey}`,
          mime: row.mime,
          width: row.width,
          height: row.height,
          alt: (row.alt as Record<string, string>) ?? {},
          title: (row.title as Record<string, string>) ?? {},
          caption: (row.caption as Record<string, string>) ?? {},
          description: (row.description as Record<string, string>) ?? {},
          social: this.socialOf(siteId, row, variants),
          sizeBytes: row.sizeBytes,
          filename: row.filename,
        }
      : null;
  }

  /** A page of the media library, newest first (`ctx.media.find`, plugin API 1.82). */
  async mediaFind(
    siteId: string,
    query: { kind?: 'image'; limit: number; cursor: string | null },
  ): Promise<MediaPage> {
    const after = query.cursor ? decodeMediaCursor(query.cursor) : null;
    const rows = await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .select({ id: media.id, createdAt: media.createdAt })
        .from(media)
        .where(
          and(
            query.kind === 'image' ? like(media.mime, 'image/%') : undefined,
            after
              ? or(
                  lt(media.createdAt, after.createdAt),
                  and(eq(media.createdAt, after.createdAt), lt(media.id, after.id)),
                )
              : undefined,
          ),
        )
        .orderBy(desc(media.createdAt), desc(media.id))
        .limit(query.limit + 1),
    );
    const page = rows.slice(0, query.limit);
    const items = (await Promise.all(page.map((r) => this.mediaItem(siteId, r.id)))).filter(
      (m): m is PluginMedia => m !== null,
    );
    const last = page.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? Buffer.from(JSON.stringify([last.createdAt.toISOString(), last.id])).toString(
              'base64url',
            )
          : null,
    };
  }

  mediaRead(siteId: string, id: string): Promise<Buffer | null> {
    return this.media.readOriginal(siteId, id);
  }

  /** `ctx.media.inspect` (plugin API 1.82). */
  async pictureInfo(data: Buffer): Promise<PictureInfo | null> {
    const mime = await detectType(data);
    if (!mime || !RESIZABLE.has(mime)) return null;
    try {
      const meta = await sharp(data).metadata();
      const turned = (meta.orientation ?? 1) >= 5;
      const stats = meta.hasAlpha ? await sharp(data).stats() : null;
      return {
        mime: mime as PictureInfo['mime'],
        width: (turned ? meta.height : meta.width) ?? 0,
        height: (turned ? meta.width : meta.height) ?? 0,
        transparent: Boolean(stats && !stats.isOpaque),
        pages: meta.pages ?? 1,
      };
    } catch {
      return null;
    }
  }

  /** `ctx.media.encode` (plugin API 1.82). */
  async encodePicture(data: Buffer, options: PictureEncodeOptions): Promise<EncodedPicture> {
    const info = await this.pictureInfo(data);
    if (!info) throw new TypeError('Not a JPEG, PNG, WebP or AVIF picture.');
    const size = (n: unknown) =>
      typeof n === 'number' && Number.isFinite(n) && n >= 1
        ? Math.min(Math.trunc(n), 20000)
        : undefined;
    const quality = Math.min(Math.max(Math.trunc(Number(options.quality ?? 82)) || 82, 1), 100);
    const format =
      !options.format || options.format === 'same'
        ? (info.mime.slice(6) as 'jpeg' | 'png' | 'webp' | 'avif')
        : options.format;
    if (!['jpeg', 'png', 'webp', 'avif'].includes(format)) throw new TypeError('Unknown format.');
    const maxWidth = size(options.maxWidth);
    const maxHeight = size(options.maxHeight);
    let pipeline = sharp(data).rotate().keepIccProfile();
    if (maxWidth || maxHeight)
      pipeline = pipeline.resize({
        ...(maxWidth ? { width: maxWidth } : {}),
        ...(maxHeight ? { height: maxHeight } : {}),
        fit: 'inside',
        withoutEnlargement: true,
      });
    if (format === 'jpeg')
      pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true });
    else if (format === 'png')
      pipeline = pipeline.png({ compressionLevel: 9, adaptiveFiltering: true });
    else if (format === 'webp') pipeline = pipeline.webp({ quality });
    else pipeline = pipeline.avif({ quality: Math.round(quality * 0.7), effort: 4 });
    const { data: output, info: out } = await pipeline.toBuffer({ resolveWithObject: true });
    return {
      data: output,
      mime: `image/${format}` as PictureInfo['mime'],
      width: out.width,
      height: out.height,
    };
  }

  async mediaReplace(siteId: string, id: string, data: Buffer): Promise<PluginMedia> {
    await this.media.replaceOriginal(siteId, id, data);
    return (await this.mediaItem(siteId, id))!;
  }

  /** The picture for link previews (plugin API 1.81): see MediaService.ensureSocialImage. */
  private socialOf(
    siteId: string,
    row: typeof media.$inferSelect,
    variants: (typeof mediaVariants.$inferSelect)[],
  ): PluginMedia['social'] {
    if (!row.mime.startsWith('image/')) return undefined;
    const own = variants.find((v) => v.variant === SOCIAL_VARIANT);
    const heavy = socialImageNeeded(row);
    this.media.ensureSocialImage(siteId, { id: row.id, mime: row.mime, social: own, heavy });
    const pick =
      own ??
      (heavy
        ? variants
            .filter((v) => v.format === 'webp' && v.width <= 1280)
            .sort((a, b) => b.width - a.width)[0]
        : undefined);
    return pick
      ? { url: `/media/${pick.storageKey}`, width: pick.width, height: pick.height }
      : { url: `/media/${row.storageKey}`, width: row.width, height: row.height };
  }

  /**
   * Active members of a site (`ctx.users`, plugin API 1.42). Row-level
   * security keeps the query to the site's own members; addresses are given
   * (and searched) only when confirmed.
   */
  async findUsers(
    siteId: string,
    query: Required<Pick<UserQuery, 'limit' | 'offset'>> & Omit<UserQuery, 'limit' | 'offset'>,
  ): Promise<PluginUser[]> {
    if (query.ids?.length === 0 || query.limit === 0) return [];
    return withContext(this.database.db, { siteId }, async (tx) => {
      const verified = isNotNull(users.emailVerifiedAt);
      const words = (query.search ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
      const conditions = [
        eq(siteMembers.siteId, siteId),
        eq(users.status, 'active'),
        ...(query.ids ? [inArray(users.id, query.ids)] : []),
        ...(query.role ? [eq(roles.slug, query.role)] : []),
        ...words.map((word) => {
          const pattern = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
          return or(
            sql`${users.displayName} ilike ${pattern}`,
            and(verified, sql`${users.email}::text ilike ${pattern}`),
          )!;
        }),
      ];
      const rows = await tx
        .select({
          id: users.id,
          displayName: users.displayName,
          email: users.email,
          emailVerifiedAt: users.emailVerifiedAt,
          avatarKey: users.avatarKey,
          role: roles.slug,
        })
        .from(siteMembers)
        .innerJoin(users, eq(users.id, siteMembers.userId))
        .innerJoin(roles, eq(roles.id, siteMembers.roleId))
        .where(and(...conditions))
        .orderBy(asc(users.displayName), asc(users.id))
        .limit(query.limit)
        .offset(query.offset);
      const [avatars] = await tx
        .select({ value: settings.value })
        .from(settings)
        .where(and(eq(settings.namespace, 'core'), eq(settings.key, 'avatars')));
      const gravatar = avatars?.value === 'gravatar';
      return rows.map((row) => {
        const email = row.emailVerifiedAt ? row.email : null;
        return {
          id: row.id,
          displayName: row.displayName,
          email,
          avatarUrl:
            avatarUrl(row.avatarKey) ??
            (gravatar
              ? `https://www.gravatar.com/avatar/${createHash('md5')
                  .update(row.email.trim().toLowerCase())
                  .digest('hex')}?s=88&d=mp`
              : null),
          role: row.role,
        };
      });
    });
  }

  /** The front page and its translations: their address is the home of their language. */
  private async frontPageIds(siteId: string): Promise<Set<string>> {
    const [row] = await withContext(this.database.db, { siteId }, (tx) =>
      tx
        .select({ value: settings.value })
        .from(settings)
        .where(and(eq(settings.namespace, 'core'), eq(settings.key, 'frontPage'))),
    );
    const id = typeof row?.value === 'string' ? row.value : '';
    if (!id) return new Set();
    const links = await this.languages.translations(siteId, 'entry', [id]);
    return new Set([id, ...(links.get(id) ?? []).map((l) => l.id)]);
  }

  async findEntries(siteId: string, query: EntryQuery): Promise<PluginEntry[]> {
    const active = await this.host.activeSlugs(siteId);
    const front = await this.frontPageIds(siteId);
    return withContext(this.database.db, { siteId }, async (tx) => {
      const data = await loadSiteData(
        tx,
        active,
        await this.languages.locales(siteId, await defaultLocaleIn(tx, siteId)),
      );
      // Types of the site and of active plugins, private ones included (no address).
      const typeRows = await tx
        .select({
          slug: contentTypes.slug,
          source: contentTypes.source,
          supports: contentTypes.supports,
        })
        .from(contentTypes);
      const visible = new Set(
        typeRows.filter((t) => isTypeAvailable(t.source, active)).map((t) => t.slug),
      );
      const privateTypes = new Set(
        typeRows.filter((t) => t.supports.includes('private')).map((t) => t.slug),
      );
      if (query.type && !visible.has(query.type)) return [];
      const published = (query.status ?? 'published') === 'published';
      const conditions = [
        published ? isPublished : ne(entries.status, 'trashed'),
        inArray(entries.typeSlug, [...visible]),
        ...(query.type ? [eq(entries.typeSlug, query.type)] : []),
        ...(query.locale ? [eq(entries.locale, query.locale)] : []),
        ...(query.ids?.length ? [inArray(entries.id, query.ids)] : []),
      ];
      const rows = await tx
        .select({
          row: entries,
          title: revisions.title,
          fields: revisions.fields,
          document: revisions.document,
          featuredMediaId: revisions.featuredMediaId,
          excerpt: revisions.excerpt,
        })
        .from(entries)
        .innerJoin(
          revisions,
          eq(revisions.id, published ? entries.publishedRevisionId : entries.currentRevisionId),
        )
        .where(and(...conditions))
        // The id last: the same order every time, so pages (offset) neither skip nor repeat.
        .orderBy(desc(entries.publishedAt), desc(entries.createdAt), desc(entries.id))
        .limit(Math.min(Math.max(query.limit ?? 50, 1), 200))
        .offset(
          Number.isSafeInteger(query.offset) ? Math.min(Math.max(query.offset!, 0), 1_000_000) : 0,
        );
      const termRows =
        rows.length > 0
          ? await tx
              .select({
                entryId: entryTerms.entryId,
                termId: entryTerms.termId,
                taxonomy: taxonomies.slug,
              })
              .from(entryTerms)
              .innerJoin(terms, eq(terms.id, entryTerms.termId))
              .innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
              .where(
                inArray(
                  entryTerms.entryId,
                  rows.map((r) => r.row.id),
                ),
              )
              .orderBy(asc(entryTerms.position))
          : [];
      const termsOf = new Map<string, Record<string, string[]>>();
      for (const t of termRows) {
        const own = termsOf.get(t.entryId) ?? {};
        (own[t.taxonomy] ??= []).push(t.termId);
        termsOf.set(t.entryId, own);
      }
      return rows.map(({ row, title, fields, document, featuredMediaId, excerpt }) => ({
        id: row.id,
        type: row.typeSlug,
        locale: row.locale,
        slug: row.slug,
        title,
        status: row.status,
        url: privateTypes.has(row.typeSlug)
          ? ''
          : front.has(row.id)
            ? data.urls.home(row.locale)
            : data.urls.entry(row),
        parentId: row.parentId ?? null,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        fields: (fields as FieldValues) ?? {},
        terms: termsOf.get(row.id) ?? {},
        featuredMediaId: featuredMediaId ?? null,
        position: row.position,
        excerpt: excerpt ?? null,
        ...(query.withDocument ? { document: document as PluginEntry['document'] } : {}),
      }));
    });
  }

  settings(plugin: LoadedPlugin, siteId: string): Promise<FieldValues> {
    return withContext(this.database.db, { siteId }, async (tx) => {
      const definition = plugin.settings?.fields ?? [];
      const values: FieldValues = fieldDefaults(definition);
      const rows = await tx
        .select()
        .from(settings)
        .where(eq(settings.namespace, `plugin:${plugin.slug}`));
      const validator = fieldsValidator(definition);
      const known = new Set(definition.map((f) => f.name));
      for (const row of rows) {
        // Storage values share the namespace.
        if (!known.has(row.key)) continue;
        const candidate = { ...values, [row.key]: row.value };
        if (validator.safeParse(candidate).success) values[row.key] = row.value;
      }
      return values;
    });
  }

  /**
   * A transaction as the plugin's own PostgreSQL role: it only sees its
   * `plg_<slug>` schema, and Row Level Security limits rows to the site.
   * It has a connection of the plugin pool, taken only while holding one of
   * the main pool (the request's, or one opened here): always in that order,
   * so the two pools never wait on each other. Inside a transaction of the
   * same plugin and site it runs in a savepoint of that one.
   */
  transaction<T>(
    plugin: LoadedPlugin,
    siteId: string,
    fn: (tx: PluginTransaction) => Promise<T>,
  ): Promise<T> {
    const schema = pluginSchemaName(plugin.slug);
    const run = async (): Promise<T> => {
      const role = await this.roleOf(plugin.slug, siteId);
      return transactionFor(
        this.pluginDatabase.db,
        { siteId, role },
        async (tx) => {
          await tx.execute(
            sql`select set_config('app.site_id', ${siteId}, true), set_config('search_path', ${`${schema}, public`}, true)`,
          );
          await tx.execute(sql.raw(`SET LOCAL ROLE "${role.replaceAll('"', '""')}"`));
        },
        (tx) => revocable(tx, fn),
      );
    };
    return inTransaction(this.database.db, { siteId })
      ? run()
      : withContext(this.database.db, { siteId }, run);
  }

  private async roleOf(slug: string, siteId: string): Promise<string> {
    let role = this.roles.get(slug);
    if (!role) {
      const [row] = await withContext(this.database.db, { siteId }, (tx) =>
        tx.execute<{ role: string }>(sql`select cleitext_plugin_role(${slug}) as role`),
      );
      role = row!.role;
      this.roles.set(slug, role);
    }
    return role;
  }

  /** Plugin role names, from the database (migration 0017); they never change at runtime. */
  private readonly roles = new Map<string, string>();

  invalidate(siteId: string, tags: string[]): Promise<void> {
    return this.cache.invalidate(siteId, tags);
  }

  sendMail(message: MailMessage, siteId?: string): Promise<void> {
    return this.mail.send(message, siteId);
  }

  /** The addresses (lower case) of people who turned their notification emails off. */
  mutedEmails(emails: string[]): Promise<Set<string>> {
    return mutedEmails(this.database.db, emails);
  }

  pushNotify(siteId: string, notification: PushNotice): void {
    void this.push.notify(siteId, notification);
  }
}

/**
 * The plugin's handle on its transaction stops working when the transaction
 * ends: its connection then serves other requests, as other roles.
 */
async function revocable<T>(
  tx: SiteTransaction,
  fn: (tx: PluginTransaction) => Promise<T>,
): Promise<T> {
  const { proxy, revoke } = Proxy.revocable(tx, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
  try {
    return await fn(proxy as unknown as PluginTransaction);
  } finally {
    revoke();
  }
}

/**
 * Storage keys live next to the plugin settings (one row per setting key):
 * a prefix keeps them apart.
 */
function storageKey(key: string): string {
  if (!/^[a-zA-Z0-9_.:-]{1,100}$/.test(key)) throw new TypeError(`Invalid storage key: ${key}`);
  return `storage:${key}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A record of strings from a plugin's input (anything else left out). */
function recordOfStrings(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

/** `[createdAt, id]` of the last item of a media page. */
function decodeMediaCursor(cursor: string): { createdAt: Date; id: string } | null {
  try {
    const [createdAt, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as [
      string,
      string,
    ];
    const date = new Date(createdAt);
    return Number.isNaN(date.getTime()) || typeof id !== 'string' ? null : { createdAt: date, id };
  } catch {
    return null;
  }
}
