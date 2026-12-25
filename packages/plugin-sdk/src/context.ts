import type { CxdBlock, CxdDocument } from '@cleitext/blocks';
import type { TransferDocumentInput } from '@cleitext/blocks/transfer';
import type {
  FieldDefinition,
  FieldGroupInput,
  FieldGroupView,
  FieldObject,
  FieldTypeDefinition,
  FieldValueKind,
  FieldValues,
  Label,
  LocationScreen,
  MenuItemField,
  OptionsPageInput,
  OptionsPageView,
  ZoneItem,
} from '@cleitext/shared';
import type { PgQueryResultHKT, PgTransaction } from 'drizzle-orm/pg-core';
import type { ReactNode } from 'react';
import type {
  EntryAuthor,
  HeadTag,
  Pagination,
  PublicEntry,
  PublicEntrySummary,
  ThemeDefinition,
  ThemeSettingsSection,
} from '@cleitext/theme-sdk';
import type {
  ConversionInput,
  ConversionReversalInput,
  FormChallengeContext,
  FormVerifyContext,
  FormVerifyResult,
  FormReleasedEvent,
  HookApi,
  RenderHookContext,
  WxrMetaInput,
} from './hooks.js';

/** A site, as plugins see it. */
export interface PluginSite {
  id: string;
  name: string;
  defaultLocale: string;
  /** Content languages, the default first (only the default without a language plugin). */
  locales: string[];
  /**
   * Public addresses end with a slash (`/about/`, the core `trailingSlash`
   * setting; plugin API 1.37). Missing on older cores.
   */
  trailingSlash?: boolean;
  /**
   * The site's time zone (Settings → General), e.g. `Europe/Rome`; `UTC`
   * when none is set (core 0.81). Missing on older cores.
   */
  timezone?: string;
  /**
   * Months after which comments (reviews too) lose their IP address and
   * browser, 0 never (Settings → Discussion; core 0.131). Missing on older cores.
   */
  commentIpMonths?: number;
}

export interface PluginLogger {
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

// ---- Content ------------------------------------------------------------------------

/** A content type added by a plugin, like WordPress's `register_post_type`. */
export interface ContentTypeDefinition {
  /** e.g. `event`. Unique on the site. */
  slug: string;
  /** Plural label, e.g. `{ en: 'Events', it: 'Eventi' }`. */
  name: Label;
  hierarchical?: boolean;
  /** Public address pattern: `{slug}`, `{path}`, `{year}`, `{month}`. Default `/<type>/{slug}`. */
  permalink?: string;
  /** Custom fields, edited in the entry sidebar and stored with the entry. */
  fields?: FieldDefinition[];
  /**
   * `false`: entries have no public address and stay out of sitemaps,
   * search and the admin sidebar (e.g. templates the plugin uses itself).
   */
  public?: boolean;
}

/**
 * A taxonomy added by a plugin, like WordPress's `register_taxonomy`
 * (plugin API 1.13): its archives are at `/<slug>/<term>`, and it is hidden
 * while the plugin is not active.
 */
export interface TaxonomyDefinition {
  /** e.g. `brand`. Unique on the site; also the first segment of its archives. */
  slug: string;
  /** Plural label, e.g. `{ en: 'Brands', it: 'Marchi' }`. */
  name: Label;
  /** Terms have parents (like categories). */
  hierarchical?: boolean;
  /** Content types whose entries take these terms. */
  types: string[];
  /** Custom fields of each term (e.g. an image), edited with the term. */
  fields?: FieldDefinition[];
}

/**
 * Extra fields on existing content types, stored under `fields[<id>]`.
 * Since plugin API 1.47 it may also have `location` rules and the other
 * settings of `ctx.fields.addGroup` (then `types` may be left out).
 */
export interface FieldGroupDefinition extends Partial<
  Omit<FieldGroupInput, 'id' | 'title' | 'fields'>
> {
  /** Key of the stored values; must start with the plugin slug, e.g. `seo`. */
  id: string;
  title: Label;
  /** Content types that show the group; `'*'` for all of them (API 1.24). */
  types?: string[];
  fields: FieldDefinition[];
}

export interface PluginEntry {
  id: string;
  type: string;
  locale: string;
  slug: string;
  title: string;
  status: string;
  /** Public address (also for drafts, where it is the future address). */
  url: string;
  /** Parent entry of hierarchical types (pages), or null. */
  parentId: string | null;
  publishedAt: string | null;
  fields: FieldValues;
  /** Ids of its terms by taxonomy slug (plugin API 1.13). */
  terms: Record<string, string[]>;
  /** Its featured image (plugin API 1.13). */
  featuredMediaId: string | null;
  /** Manual order among entries of its type (WordPress's `menu_order`; plugin API 1.74). */
  position?: number;
  /** Its short summary (a product's short description; plugin API 1.74). */
  excerpt?: string | null;
  /** The block document (with `withDocument` in the query): the published one, or the latest. */
  document?: CxdDocument;
}

export interface EntryQuery {
  type?: string;
  locale?: string;
  /** Only published entries unless `any` (default `published`). */
  status?: 'published' | 'any';
  ids?: string[];
  /** Default 50, at most 200. */
  limit?: number;
  /**
   * Entries to skip (plugin API 1.86), for the next page: `offset: 200`
   * after a first `limit: 200`. The order is always the same (newest first).
   */
  offset?: number;
  /** Also return each entry's block document. */
  withDocument?: boolean;
}

/** A taxonomy term, as plugins see it. */
export interface PluginTerm {
  id: string;
  /** Taxonomy slug, e.g. `category`. */
  taxonomy: string;
  locale: string;
  slug: string;
  name: string;
  parentId: string | null;
  /** Public address of the term archive. */
  url: string;
  description: string | null;
  /** Values of the taxonomy's custom fields (plugin API 1.13). */
  fields: FieldValues;
  /** Manual order among siblings (plugin API 1.13). */
  position: number;
  /** Published entries with the term, with `withCounts` (plugin API 1.22). */
  count?: number;
}

export interface TermQuery {
  taxonomy?: string;
  locale?: string;
  ids?: string[];
  /** Default 100, at most 500. */
  limit?: number;
  /** Also count the published entries of each term (plugin API 1.22), e.g. for a tag cloud. */
  withCounts?: boolean;
}

/** Options of a copy made on behalf of a user, whose permissions apply. */
export interface CopyOptions {
  /** The user doing it (e.g. `request.user.id`): their rights are checked and audited. */
  userId: string;
  /** Language of the copy; the source's when omitted. */
  locale?: string;
}

/** A new entry written by a plugin (plugin API 1.70): a draft until it is published. */
export interface NewEntryInput {
  /** Content type, e.g. `article`. */
  type: string;
  title: string;
  /** Language; the site's default when omitted. */
  locale?: string;
  excerpt?: string | null;
  /** A block document (`{ schema: 1, blocks }`), checked as the editor's. */
  document?: unknown;
  fields?: FieldValues;
  /**
   * Terms by taxonomy (plugin API 1.71): ids of existing terms, or `{ name }`
   * to use or create one by name, as the editor does (e.g. `{ category: [id] }`).
   */
  terms?: Record<string, (string | { name: string })[]>;
  /** The featured image, a media id of the library (plugin API 1.71). */
  featuredMediaId?: string | null;
}

/**
 * What a producer is asked for (plugin API 1.70): one entry for a slot of an
 * editorial calendar, written as `userId`.
 */
export interface ProduceRequest {
  userId: string;
  /** When the entry is meant to come out (ISO date). */
  slotAt: string;
  /** Content type wanted; the producer's choice when omitted. */
  type?: string;
  /** Language wanted; the site's default when omitted. */
  locale?: string;
}

/**
 * A service that writes entries on request (plugin API 1.70), e.g. Tell me
 * more's articles from the channels a site follows. A calendar plugin lists
 * them with `producers` and asks one for each slot with `produce`.
 */
export interface ContentProducer {
  /** `<plugin slug>` or `<plugin slug>:<name>`. */
  id: string;
  label: string;
  description?: string;
  /** Writes one draft and gives its id; null when there is nothing to write now. */
  produce(siteId: string, request: ProduceRequest): Promise<{ entryId: string } | null>;
}

/** A producer as other plugins see it. */
export interface ContentProducerInfo {
  id: string;
  label: string;
  description: string;
  /** The plugin that provides it. */
  plugin: string;
}

export interface ContentApi {
  /** Adds a content type to the sites where the plugin is active (needs `content:write`). */
  registerType(definition: ContentTypeDefinition): void;
  /** Adds a taxonomy to the sites where the plugin is active (needs `content:write`). */
  registerTaxonomy(definition: TaxonomyDefinition): void;
  /** Adds fields to existing content types (needs `content:write`). */
  registerFieldGroup(definition: FieldGroupDefinition): void;
  /** Reads entries of a site, newest first (needs `content:read`). */
  find(siteId: string, query?: EntryQuery): Promise<PluginEntry[]>;
  get(siteId: string, id: string): Promise<PluginEntry | null>;
  /**
   * The other versions of an entry in other languages, from the site's
   * language plugin; none without one (plugin API 1.21, needs `content:read`).
   */
  translations(siteId: string, id: string): Promise<TranslationLink[]>;
  /**
   * Copies an entry as a new draft, with its content, fields, excerpt and
   * featured image, e.g. into another language (needs `content:write`).
   * The parent becomes the parent's copy in that language, when there is one.
   */
  copy(siteId: string, id: string, options: CopyOptions): Promise<PluginEntry>;
  /**
   * Saves new values of some custom fields of an entry, as a new revision by
   * the given user (needs `content:write`). Other fields keep their values.
   */
  updateFields(
    siteId: string,
    id: string,
    values: FieldValues,
    options: { userId: string },
  ): Promise<void>;
  /**
   * Saves a new revision of an entry with a new title, excerpt, block
   * document and/or custom fields, as the given user (needs `content:write`).
   * The document is validated like one saved from the editor.
   */
  update(
    siteId: string,
    id: string,
    changes: { title?: string; excerpt?: string | null; document?: unknown; fields?: FieldValues },
    options: { userId: string },
  ): Promise<void>;
  /** The latest saved version of an entry: title, excerpt, document and fields (needs `content:read`). */
  revision(
    siteId: string,
    id: string,
  ): Promise<{
    title: string;
    excerpt: string | null;
    document: unknown;
    fields: FieldValues;
  } | null>;
  /** Custom fields of a content type on the site: its own and the plugin field groups. */
  fields(
    siteId: string,
    type: string,
  ): Promise<{ fields: FieldDefinition[]; groups: { id: string; fields: FieldDefinition[] }[] }>;
  /**
   * Creates an entry as a draft, as the given user (plugin API 1.70, needs
   * `content:write`): their rights are checked and the document is validated
   * as one saved from the editor. Missing on older cores.
   */
  create?(siteId: string, input: NewEntryInput, options: { userId: string }): Promise<PluginEntry>;
  /**
   * Publishes an entry as the given user, or schedules it when `at` is in the
   * future (plugin API 1.70, needs `content:publish`); the user must be
   * allowed to publish it. Missing on older cores.
   */
  publish?(
    siteId: string,
    id: string,
    options: { userId: string; at?: string },
  ): Promise<PluginEntry>;
  /**
   * Takes a published or scheduled entry back to draft, as the given user
   * (plugin API 1.83, needs `content:publish`), as the editor's Unpublish
   * does: its address then answers 404 (or the site's redirect for it).
   * Missing on older cores.
   */
  unpublish?(siteId: string, id: string, options: { userId: string }): Promise<PluginEntry>;
  /** Offers a producer of entries to calendar plugins (plugin API 1.70, needs `content:write`). */
  registerProducer?(producer: ContentProducer): void;
  /** The producers of the plugins active on a site (plugin API 1.70, needs `content:write`). */
  producers?(siteId: string): Promise<ContentProducerInfo[]>;
  /**
   * Asks a producer for one entry (plugin API 1.70, needs `content:write`),
   * with up to 15 minutes to write it; null when it had nothing to write.
   * Throws when the producer is unknown, inactive or fails.
   */
  produce?(
    siteId: string,
    producerId: string,
    request: ProduceRequest,
  ): Promise<{ entryId: string } | null>;
}

/** Functions a plugin offers to others: each takes the site id first. */
export type ServiceFunctions = Record<string, (siteId: string, ...args: never[]) => unknown>;

/**
 * Services between plugins (plugin API 1.73). A plugin offers functions under
 * a name: its own (`shop`) for what it alone does, or an extension point that
 * another plugin calls (`shop.taxes`, which Cleishop asks for a tax quote).
 * Other plugins use them only where the providing plugin is active on the
 * site. Each call runs isolated as a hook of the providing plugin (a job's
 * time at most) and throws its error to the caller.
 */
export interface ServicesApi {
  /** Offers functions under a name: `<owner>` or `<owner>.<point>` (lowercase, digits, -). */
  provide(name: string, functions: ServiceFunctions): void;
  /** The service of the first plugin active on the site that offers it; null when none. */
  use<T extends ServiceFunctions = ServiceFunctions>(
    siteId: string,
    name: string,
  ): Promise<T | null>;
  /** Every active plugin's offer under a name (extension points), with the plugin's slug. */
  all<T extends ServiceFunctions = ServiceFunctions>(
    siteId: string,
    name: string,
  ): Promise<{ plugin: string; service: T }[]>;
}

export interface TermsApi {
  /** Reads terms of a site (needs `content:read`). */
  find(siteId: string, query?: TermQuery): Promise<PluginTerm[]>;
  /**
   * Saves new values of some fields of a term (plugin API 1.47, needs
   * `content:write`): the taxonomy's own fields and field groups
   * (`{ <group id>: { ... } }`), checked like the admin's. Others keep theirs.
   */
  updateFields?(siteId: string, id: string, values: FieldValues): Promise<void>;
  /**
   * Copies a term, e.g. into another language (needs `content:write`).
   * `parentId` is the parent of the copy, in the copy's language; `slug`
   * (plugin API 1.72) its own address, otherwise made from `name`.
   */
  copy(
    siteId: string,
    id: string,
    options: CopyOptions & { name?: string; slug?: string; parentId?: string | null },
  ): Promise<PluginTerm>;
}

// ---- Languages ----------------------------------------------------------------------

/** A language of a site's content. */
export interface ContentLocale {
  /** e.g. `it`, `en`, `pt-BR`. */
  code: string;
  /** e.g. `Italiano`. */
  name: string;
  /** Address prefix: `''` for the default language, e.g. `/en` for the others. */
  prefix: string;
  isDefault: boolean;
  /**
   * A domain of its own, e.g. `example.de`, instead of a prefix. It must be
   * one of the site's domains (not the primary one); others are ignored.
   */
  host?: string;
}

export type TranslatableKind = 'entry' | 'term';

/** Another version of an item, in another language. */
export interface TranslationLink {
  id: string;
  locale: string;
}

/**
 * What a language plugin tells the core. Without one, a site has only its
 * default language, and the core does no multilingual work at all.
 */
export interface LanguageProvider {
  /** The site's languages. The core puts the default first and gives it no prefix. */
  locales(siteId: string): ContentLocale[] | Promise<ContentLocale[]>;
  /** For each id, the other items of its translation group. Ids without any may be left out. */
  translations(
    siteId: string,
    kind: TranslatableKind,
    ids: string[],
  ): Record<string, TranslationLink[]> | Promise<Record<string, TranslationLink[]>>;
  /**
   * Optional, for lists in a language other than the default one (home,
   * posts page, search, feeds): `null` lists only that language's entries;
   * an array also lists the default language's entries, except those
   * translated into it (the ids given: entries with a version in `locale`).
   */
  fallback?(siteId: string, locale: string): string[] | null | Promise<string[] | null>;
  /**
   * The site's language switcher (plugin API 1.54; ignored by older cores):
   * a block of the plugin that themes show where they place
   * `<LanguageSwitcher>` of `@cleitext/theme-sdk`, instead of drawing their
   * own. Register it with `wrapper: false`: it is rendered inside the page
   * and gets the theme's wishes as attributes (`placement`, e.g. `header`,
   * `hint` with the look the theme suggests, `className`). Its `load` runs
   * once per page; `context.page.locales` has the languages.
   */
  switcher?: { block: string };
}

export interface LanguageUsage {
  entries: number;
  terms: number;
  menus: number;
}

/**
 * Languages and translation links the core holds for a language plugin:
 * from before M7, or from an imported site. Groups are opaque ids shared by
 * the items that translate each other.
 */
export interface PendingLanguages {
  locales: {
    code: string;
    name: string;
    isDefault?: boolean;
    position?: number;
    urlPrefix?: string | null;
  }[];
  entries: { id: string; group: string }[];
  terms: { id: string; group: string }[];
}

export interface LanguagesApi {
  /** Makes the plugin the language provider of the sites where it is active (needs `languages`). */
  provide(provider: LanguageProvider): void;
  /** Entries, terms and menus in each language that has any (needs `languages`). */
  usage(siteId: string): Promise<Record<string, LanguageUsage>>;
  /** The site's default language, kept by the core (needs `languages`). */
  defaultLocale(siteId: string): Promise<string>;
  /** Changes the site's default language, which must be one of its languages (needs `languages`). */
  setDefault(siteId: string, code: string): Promise<void>;
  /** Drops the core's cached languages of a site after they change (needs `languages`). */
  changed(siteId: string): Promise<void>;
  /** Language data waiting for a plugin; the action `languages.pending` says when some arrives. */
  pending(siteId: string): Promise<PendingLanguages | null>;
  /** Forgets the pending data once taken over. */
  clearPending(siteId: string): Promise<void>;
}

/**
 * Secrets of the plugin per site, e.g. an API key (needs `settings:own`).
 * Encrypted in the database with a key derived from the server's APP_SECRET.
 */
/**
 * Work done again and again (plugin API 1.18), e.g. cancelling unpaid
 * orders: `ctx.schedule.every('cancel-unpaid', 15, async (siteId) => …)`.
 * The handler runs for each site where the plugin is active, about every
 * `minutes` (at least 1), in every server process: it must be harmless when
 * two run at once.
 */
export interface ScheduleApi {
  every(name: string, minutes: number, handler: (siteId: string) => Promise<void> | void): void;
}

/** A comment as plugins see it (plugin API 1.19). */
export interface PluginComment {
  id: string;
  entryId: string;
  parentId: string | null;
  /** `comment`, or a plugin's own type such as `review`. */
  type: string;
  status: 'pending' | 'approved' | 'spam' | 'trash';
  userId: string | null;
  authorName: string;
  /** Plain text. */
  content: string;
  /** The plugin's data, e.g. `{ rating: 5 }`. */
  meta: Record<string, unknown>;
  createdAt: string;
}

/**
 * Comments of a site (needs `comments`, plugin API 1.19): reviews, questions…
 * Plugins post comments of their own type for the visitor of a request, with
 * the core's moderation, spam checks, limits and notifications. Comments of
 * other types than `comment` never appear in the entries' comment threads.
 */
export interface CommentsApi {
  find(
    siteId: string,
    query: {
      entryId?: string;
      type?: string;
      /** Default `approved`. */
      status?: PluginComment['status'] | 'any';
      userId?: string;
      authorEmail?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<PluginComment[]>;
  /**
   * Posts a comment of the plugin's type for the visitor of `request` (signed
   * in or a guest with name and email). The entry must be published; whether
   * it takes comments is the plugin's call. Fails with an error whose message
   * the visitor can read (in their language) and a `status` (400, 403, 429).
   */
  post(
    request: RouteRequest,
    input: {
      entryId: string;
      type: string;
      content: string;
      meta?: Record<string, unknown>;
      authorName?: string;
      authorEmail?: string;
    },
  ): Promise<{ id: string; status: PluginComment['status'] }>;
  /**
   * Moves comments of any type to a status (plugin API 1.45), as the
   * moderation screen does: counts, the page cache, the `comment.status`
   * action and the emails follow. With `userId` the plugin acts for that
   * person, who must be able to moderate comments; without it, for itself
   * (e.g. a scheduled task). `origin` (`https://example.com`) makes the
   * links of the emails. Gives how many comments it found.
   */
  setStatus(
    siteId: string,
    input: {
      ids: string[];
      status: PluginComment['status'];
      origin: string;
      userId?: string;
    },
  ): Promise<number>;
  /**
   * Deletes comments for good (plugin API 1.45): only those in the spam or
   * the trash, at most 500 at a time; replies move up a level. Gives how
   * many were deleted.
   */
  remove(siteId: string, input: { ids: string[]; userId?: string }): Promise<number>;
}

/** A redirect of the site (plugin API 1.83). */
export interface PluginRedirect {
  /** A path of the site, starting with `/`. */
  from: string;
  /** A path of the site or a full `http(s)` address. */
  to: string;
  status: 301 | 302 | 307 | 308;
}

/**
 * The site's redirects (plugin API 1.83, needs `redirects`), the same as
 * Settings → Redirects: like those, they apply before the site's pages, e.g.
 * from an entry taken back to draft to the page that replaces it. Missing on
 * older cores: call it as `ctx.redirects?.set(...)`.
 */
export interface RedirectsApi {
  /** Adds the redirect, or replaces the one from the same path. */
  set(
    siteId: string,
    redirect: { from: string; to: string; status?: 301 | 302 | 307 | 308 },
  ): Promise<void>;
  /** Removes the redirect from that path; false when there was none. */
  remove(siteId: string, from: string): Promise<boolean>;
  /** The redirect from that path, or null. */
  get(siteId: string, from: string): Promise<PluginRedirect | null>;
}

export interface SecretsApi {
  set(siteId: string, name: string, value: string): Promise<void>;
  /** The value, or null when unset (or APP_SECRET changed). */
  get(siteId: string, name: string): Promise<string | null>;
  delete(siteId: string, name: string): Promise<void>;
}

/**
 * Small values of the plugin per site, e.g. a migration marker (needs
 * `settings:own`). Stored next to the plugin settings.
 */
export interface StorageApi {
  get<T = unknown>(siteId: string, key: string): Promise<T | null>;
  set(siteId: string, key: string, value: unknown): Promise<void>;
  delete(siteId: string, key: string): Promise<void>;
}

// ---- Media --------------------------------------------------------------------------

/** An item of the media library, as plugins see it. */
export interface PluginMedia {
  id: string;
  /** Public path, e.g. `/media/…`. */
  url: string;
  mime: string;
  width: number | null;
  height: number | null;
  /** Alternative text by language. */
  alt: Record<string, string>;
  /** Title by language (plugin API 1.77). */
  title?: Record<string, string>;
  /** Caption by language (plugin API 1.77). */
  caption?: Record<string, string>;
  /** Description by language (plugin API 1.77). */
  description?: Record<string, string>;
  /**
   * The picture for link previews (plugin API 1.81): a light JPEG made for
   * them, or the original when light enough (WhatsApp skips large files).
   * Missing on older cores and for files that are not images.
   */
  social?: { url: string; width: number | null; height: number | null };
  /** Size of the original in bytes (plugin API 1.82). */
  sizeBytes?: number;
  /** Name of the file as uploaded (plugin API 1.82). */
  filename?: string;
}

/** `ctx.media.inspect` (plugin API 1.82). */
export interface PictureInfo {
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';
  width: number;
  height: number;
  /** Has an alpha channel with transparent pixels. */
  transparent: boolean;
  /** Frames (more than 1: an animation). */
  pages: number;
}

/** `ctx.media.encode` (plugin API 1.82). */
export interface PictureEncodeOptions {
  maxWidth?: number;
  maxHeight?: number;
  format?: 'same' | 'jpeg' | 'png' | 'webp' | 'avif';
  quality?: number;
}

export interface EncodedPicture {
  data: Buffer;
  mime: PictureInfo['mime'];
  width: number;
  height: number;
}

/** A page of the media library (`ctx.media.find`, plugin API 1.82), newest first. */
export interface MediaPage {
  items: PluginMedia[];
  /** Give it back as `cursor` for the next page; null on the last one. */
  nextCursor: string | null;
}

export interface MediaApi {
  /** One item of the site's media library (needs `media:read`). */
  get(siteId: string, id: string): Promise<PluginMedia | null>;
  /**
   * Downloads a picture or a document from a public address into the site's
   * library, as uploaded by `userId` (needs `media:write`, plugin API 1.30).
   * Only public http(s) addresses, as large as uploads may be; a file already
   * in the library is reused. Throws when the address cannot be read or the
   * file is not allowed.
   */
  fromUrl(
    siteId: string,
    url: string,
    options: { userId: string; alt?: string; filename?: string },
  ): Promise<PluginMedia>;
  /**
   * The library addresses of files an import brought from another site, by
   * their old paths (`/wp-content/uploads/2015/07/photo.jpg`, also resized
   * copies and WebP copies), so that content points to the library at once
   * instead of through the old address's redirect (needs `media:read`,
   * plugin API 1.61). Paths with no such file are left out; at most 1000.
   */
  importedUrls(siteId: string, paths: readonly string[]): Promise<Record<string, string>>;
  /**
   * Items of the media library, newest first, a page at a time (needs
   * `media:read`, plugin API 1.82): `kind: 'image'` for pictures only,
   * `limit` up to 100 (default 50).
   */
  find?(
    siteId: string,
    query?: { kind?: 'image'; limit?: number; cursor?: string | null },
  ): Promise<MediaPage>;
  /** The original file of an item (needs `media:read`, plugin API 1.82); null when missing. */
  read?(siteId: string, id: string): Promise<Buffer | null>;
  /**
   * Replaces the original of a picture with a lighter file of the same
   * picture and the same type (needs `media:write`, plugin API 1.82): its
   * address does not change, so pages keep working; the resized copies
   * stay. Refused when the type differs or the file is not a picture.
   * Returns the item as it is now.
   */
  replace?(siteId: string, id: string, data: Buffer): Promise<PluginMedia>;
  /**
   * What a picture is (plugin API 1.82, needs `media:read`): its type, size
   * in pixels (turned upright), whether it has transparent pixels, its
   * orientation. Null when the data is not a JPEG, PNG, WebP or AVIF picture.
   */
  inspect?(data: Buffer): Promise<PictureInfo | null>;
  /**
   * Encodes a picture again with the core's image library (plugin API 1.82,
   * needs `media:write`): turned upright, made smaller to fit `maxWidth` /
   * `maxHeight` (never larger), then saved as `format` (`same`: its own
   * type) with `quality` 1–100 (lossy types; PNG stays lossless).
   * Metadata is not copied; the color profile is kept.
   */
  encode?(data: Buffer, options: PictureEncodeOptions): Promise<EncodedPicture>;
}

/**
 * A member of a site as plugins see it (plugin API 1.42), e.g. to mention
 * people in notes and email them.
 */
export interface PluginUser {
  id: string;
  displayName: string;
  /**
   * The address only when its owner confirmed it (a confirmed sign-up, an
   * accepted invitation or a password reset by email); null otherwise.
   */
  email: string | null;
  /** The profile picture, or Gravatar when the site uses it; null for initials. */
  avatarUrl: string | null;
  /** The slug of the person's role on the site, e.g. `editor`. */
  role: string;
}

/** What `ctx.users.find` looks for (plugin API 1.42). */
export interface UserQuery {
  /** Words of the name, or of a confirmed address (case-insensitive). */
  search?: string;
  /** Only these people (at most 100 ids). */
  ids?: string[];
  /** Only people with this role slug. */
  role?: string;
  /** Default 20, at most 100. */
  limit?: number;
  offset?: number;
}

/**
 * The site's members, read-only (needs `users:read`, plugin API 1.42). Only
 * active accounts of the site, sorted by name; missing on older cores, so
 * call it as `ctx.users?.find(...)` there.
 */
export interface UsersApi {
  find(siteId: string, query?: UserQuery): Promise<PluginUser[]>;
  /** One member of the site; null for anyone else. */
  get(siteId: string, id: string): Promise<PluginUser | null>;
  /**
   * The person's values of the site's user fields (plugin API 1.47), by
   * group: `{ <group id>: { ... } }`.
   */
  fields?(siteId: string, id: string): Promise<FieldValues>;
  /**
   * Saves new values of some user fields (plugin API 1.47, also needs
   * `content:write`), checked against the groups shown for the person.
   * Other values are kept.
   */
  updateFields?(siteId: string, id: string, values: FieldValues): Promise<void>;
}

// ---- Fields (plugin API 1.47) -------------------------------------------------------------

/**
 * Custom fields (plugin API 1.47): field types, field groups with location
 * rules, and the groups of the site's owners. Missing on older cores: call
 * it as `ctx.fields?.addGroup(...)` there.
 */
export interface FieldsApi {
  /**
   * A field type of the plugin, named `<slug>/<name>` (e.g. `campus/gallery`):
   * its settings, how values are checked, formatted for templates, indexed
   * and exported. The admin draws it with the component given in
   * `defineAdminPlugin({ fieldTypes })`. While the plugin is not active,
   * values are kept and shown read-only. No permission needed.
   */
  registerType(definition: FieldTypeDefinition): void;
  /**
   * A field group shown where its `location` rules match, on the sites where
   * the plugin is active (needs `content:write`). Its id starts with the
   * plugin slug; adding it again replaces it. It can be called at any time.
   */
  addGroup(group: FieldGroupInput): void;
  /** Removes a group added with `addGroup`. */
  removeGroup(id: string): void;
  /**
   * Groups computed for each site, e.g. from the plugin's own data (needs
   * `content:write`): called whenever groups are needed, so keep it fast
   * (cache what it reads). Ids start with the plugin slug.
   */
  provideGroups(provider: (siteId: string) => FieldGroupInput[] | Promise<FieldGroupInput[]>): void;
  /**
   * Every group of a site for an object (all objects when omitted): the
   * owners', the plugins' and the theme's, with their rules (needs `content:read`).
   */
  groups(siteId: string, object?: FieldObject): Promise<FieldGroupView[]>;
  /** The groups whose rules match what is edited, in order (needs `content:read`). */
  matching(siteId: string, screen: LocationScreen): Promise<FieldGroupView[]>;
  /**
   * The groups of the site's owners (stored by the core, also edited with
   * the REST API `/field-groups`): read, saved and deleted by a visual
   * builder (needs `content:write`). Saving checks the group like the API.
   */
  siteGroups: {
    list(siteId: string): Promise<FieldGroupInput[]>;
    save(siteId: string, group: FieldGroupInput): Promise<FieldGroupInput>;
    remove(siteId: string, id: string): Promise<void>;
  };
  /**
   * An options page of the plugin (plugin API 1.48; missing on older cores,
   * call it as `ctx.fields.addOptionsPage?.(…)`), on the sites where the
   * plugin is active: a page of the admin menu (or under `parent`) with a
   * save button, showing its own `fields` and the field groups whose
   * `optionsPage` rule names it. Its slug starts with the plugin slug;
   * adding it again replaces it. Needs `content:write`.
   */
  addOptionsPage?(page: OptionsPageInput): void;
  removeOptionsPage?(slug: string): void;
  /** Every options page of a site: the owners', the plugins', the theme's (needs `content:read`). */
  optionsPages?(siteId: string): Promise<OptionsPageView[]>;
  /**
   * The options pages of the site's owners (stored by the core, also edited
   * with the REST API `/options-pages`), for a visual builder (needs `content:write`).
   */
  siteOptionsPages?: {
    list(siteId: string): Promise<OptionsPageInput[]>;
    save(siteId: string, page: OptionsPageInput): Promise<OptionsPageInput>;
    remove(siteId: string, slug: string): Promise<void>;
  };
  /**
   * The values of an options page, as stored (own fields at the top, each
   * group's under its id), in a language (default: the site's default one;
   * other languages give their translations of translatable fields). Needs
   * `content:read`.
   */
  options?(siteId: string, page: string, options?: { locale?: string }): Promise<FieldValues>;
  /**
   * The fields of a plugin block (plugin API 1.49; missing on older cores):
   * those of the groups whose `block` rule names it (e.g. `myplugin/hero`),
   * in order, the first of a name winning. The block editor shows them with
   * `useBlockFields(name)` of the admin SDK. Needs `content:read`.
   */
  blockFields?(
    siteId: string,
    block: string,
  ): Promise<{ fields: FieldDefinition[]; groups: FieldGroupView[] }>;
  /**
   * Saves new values of an options page (needs `content:write`), checked like
   * the admin's; other values are kept. In a language other than the
   * default one, only translatable fields are saved, for that language.
   */
  updateOptions?(
    siteId: string,
    page: string,
    values: FieldValues,
    options?: { locale?: string },
  ): Promise<FieldValues>;
}

// ---- Dynamic data (plugin API 1.47) ---------------------------------------------------

/** What is shown, for a dynamic source: the page, or a given entry, term or person. */
export interface DynamicContext {
  locale: string;
  /** The page being rendered, as blocks see it. */
  page?: BlockPage;
  /** An entry (default: the page's). */
  entry?: { id: string };
  /** A term (default: the archive's). */
  term?: { id: string };
  /** A person (default: the author of the archive, or of the entry shown). */
  user?: { id: string };
  /** The row of a list shown (Field rows, plugin API 1.48): `row.field:<name>` reads it. */
  row?: Record<string, unknown>;
}

/**
 * A value pages can show in place of a fixed one: Fresco's dynamic tags,
 * block bindings and themes read the same sources. The core's are the
 * entry's (`entry.title`, `entry.url`, `entry.excerpt`, `entry.date`,
 * `entry.featuredImage`), the term's (`term.name`, `term.description`,
 * `term.url`), the site's (`site.title`, `site.tagline`, `site.url`) and
 * every custom field: `entry.field:<name>` (or `<group>.<name>`),
 * `term.field:…`, `user.field:…`; since plugin API 1.48 options pages'
 * (`option.field:<page>.<name>`, `<page>.<group>.<name>`) and list rows'
 * (`row.field:<name>`).
 */
export interface DynamicSource {
  /** Unique; a plugin's start with its slug and `:` (e.g. `shop:price`). */
  id: string;
  label: Label;
  /** Heading of pickers, e.g. `Entry`, `Fields`. */
  group?: Label;
  /** What the value is (pickers offer media sources to image controls…). */
  type: FieldValueKind;
  /**
   * Lists (plugin API 1.48): what each row is, for the Field rows block —
   * rows of fields (their `row.field:<name>` sources in `rows`), or related
   * entries, terms or members.
   */
  rowKind?: 'fields' | 'entry' | 'term' | 'user';
  rows?: Omit<DynamicSource, 'resolve'>[];
  /**
   * Resolved but left out of the lists of pickers (plugin API 1.49), e.g. an
   * old id kept for content that still uses it.
   */
  hidden?: boolean;
  /** The value, formatted as `useField` gives it; undefined when there is none. */
  resolve(context: DynamicContext & { siteId: string }): unknown;
}

/** A source as pickers list it. */
export type DynamicSourceInfo = Omit<DynamicSource, 'resolve'>;

/** Dynamic data sources (plugin API 1.47). No permission needed. */
export interface DynamicApi {
  /** A source on the sites where the plugin is active. */
  registerSource(source: DynamicSource): void;
  /** Sources computed for each site, e.g. from the plugin's data. */
  registerProvider(provider: (siteId: string) => DynamicSource[] | Promise<DynamicSource[]>): void;
  /** The sources of a site: the core's, its fields', then the plugins'. */
  sources(siteId: string): Promise<DynamicSourceInfo[]>;
  /** The value of a source; undefined when it has none (or the source is unknown). */
  resolve(siteId: string, id: string, context: DynamicContext): Promise<unknown>;
}

// ---- Blocks -------------------------------------------------------------------------

/** The page being rendered, for blocks that show its data (a theme builder's widgets). */
export interface BlockPage {
  route: 'entry' | 'archive' | 'search' | '404' | 'maintenance';
  site: {
    title: string;
    tagline: string;
    home: string;
    /** The logo chosen in the theme's settings (plugin API 1.41), when there is one. */
    logo?: BlockPageLogo;
    /**
     * The site's address as the visitor reached it, e.g. `https://example.com`
     * (plugin API 1.62; missing on older cores): to write full addresses, such
     * as the page's own in share links (`new URL(entry.url, origin)`).
     */
    origin?: string;
  };
  /**
   * The signed-in visitor (plugin API 1.41), missing for everyone else. Pages
   * of signed-in visitors are never cached, so blocks may show it (a "Hello,
   * Ann" or an avatar); for visitors who are not signed in the same page is
   * cached and shared, so show nothing personal without it.
   */
  user?: BlockPageUser;
  /** Query parameters of the address (plugin API 1.11), e.g. a loop's page number. */
  params?: Record<string, string>;
  /**
   * The site's languages with the address of this page in each (plugin API
   * 1.54), as themes get them in `page.locales`: missing on older cores and
   * on sites with one language.
   */
  locales?: BlockLocale[];
  /** Entry pages: the entry shown. */
  entry?: PublicEntry;
  /** Archives (and the latest posts on the home page). */
  archive?: {
    title: string;
    description?: string;
    term?: { taxonomy: string; slug: string; name: string; description: string | null };
    contentType?: string;
    /** Author archives (plugin API 1.12). */
    author?: EntryAuthor & { slug: string };
    entries: PublicEntrySummary[];
    pagination: Pagination;
    /**
     * Archives of plugin pages (plugin API 1.20): the plugin's own listing,
     * to show where an archive's entries go. `entries` is then empty.
     */
    html?: string;
  };
  /** Search results. */
  search?: { query: string; entries: PublicEntrySummary[]; pagination: Pagination };
}

/** A language of the site as blocks see it (plugin API 1.54). */
export interface BlockLocale {
  /** e.g. `it`, `pt-BR`. */
  code: string;
  /** The name the site gives it, e.g. `Italiano`. */
  name: string;
  /** This page in that language, or the language's home page when it has no translation. */
  url: string;
  /** The language of the page. */
  current: boolean;
  /** `url` is this page's translation (or this page), not the language's home page. */
  translated: boolean;
}

/** The site's logo as blocks see it (plugin API 1.41). */
export interface BlockPageLogo {
  /** The media file's id. */
  id: string;
  url: string;
  width: number | null;
  height: number | null;
  /** Its alternative text, or the site title. */
  alt: string;
}

/** The signed-in visitor as blocks see it (plugin API 1.41). */
export interface BlockPageUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  email?: string;
  /** Their role on the site, e.g. `{ slug: 'editor', name: 'Editor' }`; null for none. */
  role: { slug: string; name: string } | null;
}

/** Published entries for a listing (loops, related posts), like `WP_Query`. */
export interface PublicQuery {
  /** Content types; all public ones when left out. */
  type?: string | string[];
  /** Entries with at least one of these terms. */
  terms?: { taxonomy: string; slugs: string[] };
  ids?: string[];
  exclude?: string[];
  /** Newest first by default; `order` is the manual order of the admin (plugin API 1.31). */
  orderBy?: 'date' | 'title' | 'modified' | 'random' | 'order';
  order?: 'asc' | 'desc';
  /** Default 10, at most 100. */
  limit?: number;
  offset?: number;
}

export interface BlockLoadContext {
  siteId: string;
  locale: string;
  /**
   * Published entries of the site in the page's language, as themes get
   * them (plugin API 1.11). The page refreshes when entries of those types
   * change. `total` counts all matches, for pagination.
   */
  query(query: PublicQuery): Promise<{ entries: PublicEntry[]; total: number }>;
  /** The page being rendered. */
  page: BlockPage;
  /** The entry being rendered, if any. */
  entry?: { id: string; type: string };
  /** Adds a page-cache tag, e.g. `type:event`, so the page refreshes with that data. */
  tag(tag: string): void;
  /**
   * The visitor is signed in (plugin API 1.38), e.g. for
   * `ctx.forms.challenge`. Their pages are never cached.
   */
  signedIn?: boolean;
  /**
   * The block being loaded, with the blocks it holds (plugin API 1.76;
   * missing on older cores): a container can decide from what is inside it,
   * e.g. hide itself when a list it holds has nothing to show. Read only.
   */
  block?: Readonly<CxdBlock>;
  /**
   * Media of the library by id, as `context.media` gives them in `render`
   * (resized variants, focal point, alternative text in the page's
   * language), for media named by the plugin's own data rather than by the
   * block's attributes (plugin API 1.46; missing on older cores). Unknown
   * ids are left out; at most 200 ids.
   */
  loadMedia?(ids: string[]): Promise<ReadonlyMap<string, BlockMedia>>;
  /**
   * Renders blocks as the page would (plugin API 1.49; missing on older
   * cores): core blocks, plugin blocks, bindings and the Field and Field
   * rows blocks, resolved against the page and `scope`, e.g. a template of
   * the plugin shown with its own data as the row (`row.field:<name>`).
   * Gives the HTML to place in `render` (with `dangerouslySetInnerHTML`);
   * the CSS of the blocks goes to the page. Blocks are checked as saved
   * documents are; nested calls stop after a few levels.
   */
  renderBlocks?(blocks: CxdBlock[], options?: RenderBlocksOptions): Promise<string>;
}

/** What `renderBlocks` resolves bindings against (plugin API 1.49). */
export interface RenderBlocksOptions {
  /**
   * The row shown: `row.field:<name>` sources read it. Values as templates
   * get them (formatted, e.g. a media field's `{ id, url, alt… }`).
   */
  row?: Record<string, unknown>;
  /** The definitions of the row's fields: what each value is (an image, rich text, rows…). */
  fields?: FieldDefinition[];
  /** An entry, term or person instead of the page's. */
  entry?: { id: string };
  term?: { id: string };
  user?: { id: string };
}

export interface BlockRenderContext {
  siteId: string;
  locale: string;
  /** The page being rendered. */
  page: BlockPage;
  /** Media preloaded for the page (those listed by `media`), by id. */
  media: ReadonlyMap<string, BlockMedia>;
  /** The site's menus in the page's language, by theme location (e.g. `primary`). */
  menus: Readonly<Record<string, BlockMenuItem[]>>;
  /**
   * Rendered for an editor's preview of the block (`POST /blocks/preview`,
   * e.g. in Fresco's canvas), not for a page (plugin API 1.36): a block that
   * shows nothing until its script runs can show a placeholder instead.
   */
  preview?: boolean;
}

/** A menu item as blocks see it. */
export interface BlockMenuItem {
  id: string;
  label: string;
  url: string;
  target?: '_blank';
  /** Points to the current page or one of its ancestors. */
  current: boolean;
  children: BlockMenuItem[];
}

/** A media file as blocks see it: the original and its resized variants. */
export interface BlockMedia {
  id: string;
  url: string;
  mime: string;
  width: number | null;
  height: number | null;
  alt: string;
  /** Title in the page's language, empty when unset (plugin API 1.77). */
  title?: string;
  variants: { variant: string; format: string; url: string; width: number; height: number }[];
  focalPoint?: { x: number; y: number } | null;
}

/**
 * A block contributed by a plugin. Its attributes are described with the
 * field DSL: every editor builds the editing form from them, so the block
 * does not depend on a particular editor.
 */
export interface PluginBlockDefinition<A extends object = FieldValues, D = undefined> {
  /** `<plugin-slug>/<name>`, e.g. `events/upcoming`. */
  type: string;
  title: Label;
  description?: Label;
  /** Dashicon name shown in the editor, e.g. `calendar`. */
  icon?: string;
  category?: 'text' | 'media' | 'design' | 'widgets' | 'embed';
  /** Attribute schema version, for future migrations. Default 1. */
  version?: number;
  attributes?: FieldDefinition[];
  /**
   * `json` (plugin API 1.23): a block with its own editor, registered by the
   * plugin's `editor` entry with `registerBlockType`. Its attributes are any
   * JSON object (at most 64 KB), as the editor saves them, instead of
   * `attributes` fields; `render` must accept whatever it finds.
   */
  schema?: 'fields' | 'json';
  /**
   * Attributes edited as rich text (`RichText` in the editor), stored as CXD
   * inline nodes: render them with `inlineToHtml` (plugin API 1.23).
   */
  richAttributes?: string[];
  /** Loads data before rendering (rendering itself is synchronous). */
  load?(attrs: A, context: BlockLoadContext): Promise<D>;
  /**
   * Server-side render for the public site. No client JavaScript. Container
   * blocks get their rendered `children` to place.
   */
  render(props: {
    attrs: A;
    data: D;
    block: CxdBlock;
    context: BlockRenderContext;
    children?: ReactNode;
    /** Container blocks: each child rendered on its own (to wrap them one by one). */
    items?: ReactNode[];
  }): ReactNode;
  /**
   * The block holds other blocks (`block.children`), rendered by Cleitext
   * and passed to `render` as `children`. Such blocks, and those with
   * `wrapper: false`, render inside the page: `render` must not throw.
   */
  container?: boolean;
  /**
   * Without the `<div class="wp-block-<plugin>-<name>">` wrapper (e.g. for
   * flex and grid layouts). Default true, except for containers.
   */
  wrapper?: boolean;
  /**
   * Attributes holding raw HTML. When the author cannot publish unfiltered
   * HTML, they are cleaned on save, like the Custom HTML block.
   */
  html?: string[];
  /** Media ids used by an instance, preloaded into `context.media`. */
  media?(attrs: A): string[];
  /**
   * CSS for one instance (e.g. its own colors and sizes, scoped by its id).
   * The CSS of all instances on a page goes into one `<style>` in `<head>`.
   */
  css?(props: { attrs: A; block: CxdBlock; context: BlockRenderContext }): string;
}

export interface BlockApi {
  /** Needs the `blocks` permission. */
  register<A extends object, D>(definition: PluginBlockDefinition<A, D>): void;
}

// ---- Routes -------------------------------------------------------------------------

export interface RouteRequest {
  siteId: string;
  method: string;
  path: string;
  params: Record<string, string>;
  /** Query parameters; the last one when a name repeats. */
  query: Record<string, string>;
  /** Every value of each query parameter (plugin API 1.17), e.g. `?brand=a&brand=b`. */
  queryAll: Record<string, string[]>;
  /** Parsed JSON or form body. */
  body: unknown;
  /** The body as received (JSON and forms), e.g. to check a webhook signature. */
  rawBody: Buffer | null;
  ip: string;
  /** Signed-in user, if any. */
  user: { id: string; displayName: string; capabilities: string[] } | null;
  headers: Record<string, string | undefined>;
  /**
   * The plugin's own cookies (plugin API 1.14): only those named
   * `<slug>_…`, e.g. `shop_cart`. Others (the session among them) are never given.
   */
  cookies: Record<string, string>;
  /**
   * The referral codes the visitor came with (plugin API 1.58; missing on
   * older cores), by the slug of the plugin that captured them
   * (`ctx.referrals.capture`), e.g. `{ tandem: 'anna' }`: read from the
   * first-party cookies set with the visitor's consent. Keep them with an
   * order or a booking and give them to `ctx.conversions.paid`.
   */
  referrals?: Record<string, string>;
  /** The site's address as the visitor reached it, e.g. `https://example.com` (plugin API 1.16). */
  origin: string;
  /**
   * Public routes: the language of the address (plugin API 1.14). A route
   * `/cart` also answers `/it/cart` on a site with Italian, with `it` here.
   */
  locale: string;
  /**
   * The `file` field of a multipart/form-data request (the admin's `uploadFile`),
   * within the server's upload limit; null when the request has none.
   * Since plugin API 1.52 the file is received before the handler starts, so
   * a slow upload does not count against the handler's time limit.
   */
  file(): Promise<UploadedFile | null>;
}

export interface UploadedFile {
  filename: string;
  mime: string;
  data: Buffer;
  /**
   * The text fields sent with the file in the same form (plugin API 1.56),
   * by name, e.g. the WordPress Importer's `users`. Absent when there were none.
   */
  fields?: Record<string, string>;
}

export interface RouteResponse {
  status?: number;
  /** A string or a Buffer (plugin API 1.10) is sent as is; anything else as JSON. */
  body?: unknown;
  contentType?: string;
  headers?: Record<string, string>;
  /**
   * Public GET routes: cache tags; the response is cached when set, a `page`
   * too (plugin API 1.17) for visitors who are not signed in.
   */
  cacheTags?: string[];
  /**
   * Cookies to set (plugin API 1.14): names must start with `<slug>_`. They
   * are HTTP-only, `SameSite=Lax` and secure on HTTPS; `maxAge` 0 deletes one.
   */
  cookies?: { name: string; value: string; maxAge?: number }[];
  /**
   * Public routes: a page of the site in the active theme (plugin API 1.14),
   * like a cart or a checkout, with `html` as its content (the plugin's own
   * markup, trusted). Not cached unless it has `cacheTags`; `noindex` for
   * search engines unless `index` is set.
   */
  page?: PluginPageContent;
}

export interface PluginPageContent {
  title: string;
  html: string;
  /** Meta description. */
  description?: string;
  /** Shown in search engines (plugin API 1.17), e.g. a shop's catalog. */
  index?: boolean;
  /** Extra tags for the page's head, e.g. structured data (plugin API 1.17). */
  head?: HeadTag[];
  /**
   * The page lists entries like an archive (plugin API 1.20), e.g. a shop's
   * catalog or one of its categories. Hooks see it as an archive of that
   * term or content type, so theme builders apply their archive templates;
   * blocks find `html` in `page.archive`.
   */
  archive?: {
    term?: { taxonomy: string; slug: string; name: string; description?: string | null };
    /** The content type listed, e.g. `product`. */
    type?: string;
  };
}

export type RouteHandler = (request: RouteRequest) => Promise<RouteResponse> | RouteResponse;
/**
 * A public route's handler (`ctx.routes.public`): `null` leaves the address
 * to the site, as if the route did not match (plugin API 1.69), e.g. a
 * `/:key.txt` route that only answers its own key.
 */
export type PublicRouteHandler = (
  request: RouteRequest,
) => Promise<RouteResponse | null> | RouteResponse | null;

export interface ApiRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Path under `/api/v1/ext/<slug>`, with `:params`, e.g. `/forms/:id/entries`. */
  path: string;
  /** Capability required; omit with `public: true` for anonymous calls. */
  capability?: string;
  /** Anonymous access (e.g. a form submission); the request origin is still checked. */
  public?: boolean;
  /**
   * Called by other servers (payment webhooks, license clients; plugin API
   * 1.10): anonymous, no origin check, no session even with a cookie. The
   * handler must authenticate the caller itself, e.g. with a signature over
   * `rawBody`, or with the `authorization` header, which these routes get
   * (plugin API 1.79; other routes never see it).
   */
  webhook?: boolean;
  /**
   * How long the handler may take (plugin API 1.79): `interactive` (the
   * default, 5 seconds) or `job` (the time of a background job, 5 minutes),
   * for a route that waits on a slow service, e.g. an AI answer. Missing on
   * older cores, where every route has the interactive time.
   */
  timeout?: 'interactive' | 'job';
  handler: RouteHandler;
}

export interface PublicRoute {
  method: 'GET' | 'POST';
  /**
   * Path on the public site, e.g. `/events.ics`. Matched before permalinks,
   * fixed paths before those with parameters. `:param` takes a whole segment;
   * `:param.ext` only one ending in `.ext`, given without it (`/:key.txt`,
   * plugin API 1.69).
   */
  path: string;
  handler: PublicRouteHandler;
}

export interface RouteApi {
  /** REST endpoint for the admin or integrations (needs `routes:admin`). */
  api(route: ApiRoute): void;
  /** Address on the public site (needs `routes:public`). */
  public(route: PublicRoute): void;
}

// ---- Settings, access, data, cache, mail --------------------------------------------

export interface SettingsApi {
  /**
   * Declares the plugin settings (needs `settings:own`). The admin shows a
   * form under Settings, stored per site in the `plugin:<slug>` namespace.
   */
  define(fields: FieldDefinition[], options?: { title?: Label; capability?: string }): void;
  /** Values for a site, with the defaults. */
  get(siteId: string): Promise<FieldValues>;
}

export interface AccessApi {
  /** A capability granted to the given roles, e.g. `['administrator', 'editor']`. */
  defineCapability(name: string, options: { label: Label; roles: string[] }): void;
}

/**
 * The plugin's own database schema (`plg_<slug>`), with a PostgreSQL role
 * that cannot see core tables. Row Level Security limits rows to the site.
 */
export interface PluginDatabase {
  transaction<T>(siteId: string, fn: (tx: PluginTransaction) => Promise<T>): Promise<T>;
}

/** A Drizzle transaction; build queries with `drizzle-orm` (shared with the host). */
export type PluginTransaction = PgTransaction<PgQueryResultHKT, Record<string, never>>;

export interface CacheApi {
  /** Drops cached pages showing these tags (e.g. `type:event`) on the site. */
  invalidate(siteId: string, tags: string[]): Promise<void>;
}

/** A file attached to an email (plugin API 1.41), from memory. */
export interface MailAttachment {
  /** Shown to the recipient; folders and line breaks are removed. */
  filename: string;
  /** The bytes (a `Buffer` works), or text written as UTF-8. */
  content: Uint8Array | string;
  /** E.g. `application/pdf`; `application/octet-stream` when missing or invalid. */
  contentType?: string;
}

/**
 * An email (needs `mail:send`). Addresses are a string (several separated by
 * commas) or a list, each a bare address or `Name <address>`; an address with
 * a line break or that is not valid makes `send` fail (header injection).
 * Subject and sender name are kept on one line. Limits (plugin API 1.41): 50
 * recipients in To, Cc and Bcc together, 10 attachments of 20 MB together,
 * 2,000,000 characters for `text` and for `html`.
 */
export interface MailMessage {
  to: string | string[];
  subject: string;
  text: string;
  /** An HTML version (plugin API 1.16), with `text` for clients without HTML. */
  html?: string;
  replyTo?: string;
  /** With it, the site's own SMTP settings are used when it has them. */
  siteId?: string;
  /**
   * The sender's address (plugin API 1.41), in place of the site's. Mail
   * servers may refuse or flag addresses of other domains (SPF, DMARC):
   * prefer `replyTo` for the visitor's address.
   */
  from?: string;
  /** The sender's name (plugin API 1.41); alone, it goes with the site's address. */
  fromName?: string;
  /** Copies (plugin API 1.41). */
  cc?: string | string[];
  /** Hidden copies (plugin API 1.41): recipients do not see them. */
  bcc?: string | string[];
  /** Files (plugin API 1.41), never read from disk or an address. */
  attachments?: MailAttachment[];
  /**
   * A notice (plugin API 1.75), e.g. a new form submission or order for the
   * staff: not sent to people who turned notifications off in their profile.
   * Leave it out for what a person asked for (receipts, confirmations).
   */
  notification?: boolean;
}

export interface MailApi {
  /**
   * Sends an email (needs `mail:send`). Before plugin API 1.41, only `to`,
   * `subject`, `text`, `html`, `replyTo` and `siteId` are official.
   */
  send(message: MailMessage): Promise<void>;
}

/**
 * A push notification for the official app (plugin API 1.78), e.g. a new
 * form message or order. It goes to the phones of the people who chose the
 * event in the app and have its capability on the site.
 */
export interface PushNotification {
  /**
   * One of the events the core knows, sent by its own plugin:
   * `form.message` (Forms, people with `manage_forms`) and `shop.order`
   * (Cleishop, people with `manage_shop`).
   */
  event: string;
  /** The object it is about, e.g. the message's or the order's id. */
  id: string;
  /**
   * Short texts (title 120 characters, body 400), each person reads them in
   * their language: give `{ en, it }` (English is used for the others).
   */
  title: Label;
  body: Label;
  /** The admin screen it opens, e.g. `adminUrl('/ext/shop/orders?order=<id>')`. */
  adminPath: string;
}

export interface PushApi {
  /**
   * Sends a notification to the app (plugin API 1.78; missing on older
   * cores: call it as `ctx.push?.notify(...)`). It returns at once and the
   * notification leaves in the background; it never throws for delivery
   * problems, only for an event the plugin does not send.
   */
  notify(siteId: string, notification: PushNotification): void;
}

/**
 * Requests to other services (webhooks, mailing lists, chat notifications).
 * Needs `network` (plugin API 1.11). Only public https addresses: the
 * server's own network cannot be reached, redirects are not followed and
 * answers are limited to 1 MB.
 */
export interface HttpApi {
  send(request: {
    url: string;
    /** POST when left out. */
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    headers?: Record<string, string>;
    body?: string;
    /** 10 seconds when left out, 30 at most. */
    timeoutMs?: number;
    /**
     * A file rather than text (plugin API 1.36): the answer's bytes come as
     * `base64`, up to 5 MB, and `text` is empty.
     */
    binary?: boolean;
    /**
     * The `User-Agent` sent (plugin API 1.44; printable ASCII, 200 characters
     * at most), e.g. a browser's to be given the files a browser gets.
     * `Cleitext-Plugin/<slug>` when left out, or on older cores.
     */
    userAgent?: string;
  }): Promise<{
    status: number;
    type: string;
    text: string;
    base64?: string;
    /**
     * Where a redirect (3xx) points, absolute (plugin API 1.64). Redirects are
     * not followed: the plugin decides, e.g. a feed that moved to `https://`.
     */
    location?: string;
  }>;
}

// ---- Import -------------------------------------------------------------------------

/** What an import did: counts by kind, and what was adapted or left out. */
export interface ImportReport {
  created: Record<string, number>;
  skipped: Record<string, number>;
  /** Not blocking: something was adapted or left out. */
  warnings: string[];
  /** Blocking for that record: it was not imported. */
  errors: string[];
  /** The account of each user of the document, by its `ref`: created or found (core 0.100). */
  users?: Record<string, string>;
}

/**
 * Where an import is (plugin API 1.52): the step it is on and, for media and
 * entries, how many are done out of how many.
 */
export interface ImportProgress {
  phase: 'structure' | 'media' | 'entries' | 'menus' | 'finishing';
  /** Records of the current phase done so far. */
  done: number;
  /** Records of the current phase in all. */
  total: number;
  media: { done: number; total: number };
  entries: { done: number; total: number };
}

export interface DocumentImportOptions {
  /** Existing user recorded as author of the import (the person who started it). */
  userId: string;
  /** A message now and then (`Media 26/250`). */
  onProgress?(message: string): void;
  /** The counts so far, after every media file and entry (plugin API 1.52). */
  onCounts?(progress: ImportProgress): void;
  /**
   * Stops the import between two records (plugin API 1.52): it then rejects
   * with an `AbortError`; what was imported so far is kept.
   */
  signal?: AbortSignal;
  /**
   * The meta of a WordPress export (plugin API 1.48; ignored by older
   * cores): given to the active plugins through `import.wxrMeta`, whose
   * field values, field groups, options pages and options are added to the
   * document before it is imported.
   */
  wxrMeta?: WxrMetaInput;
}

export interface TransferApi {
  /**
   * Imports a transfer document (`@cleitext/blocks/transfer`, built by the
   * plugin from another system's export) into a site (needs `import`):
   * entries, media, terms, menus, users and redirects. Its languages must be
   * languages of the site. Media files are downloaded from public http(s)
   * addresses only. Existing records are kept. It can take minutes: run it
   * outside the request. The plugin hooks it calls (`import.block`,
   * `import.wxrMeta`…) have the server's background-job time limit (plugin
   * API 1.52), not the 5 seconds of interactive code. Records already
   * imported from the same source (`document.source`) are recognised by
   * their `ref` (core 0.82), so importing a file again adds only what is new.
   */
  importDocument(
    siteId: string,
    document: TransferDocumentInput,
    options: DocumentImportOptions,
  ): Promise<ImportReport>;
  /**
   * Field values of entries imported before (plugin API 1.87, needs
   * `import`; absent on older cores): the active plugins read the export's
   * meta (`import.wxrMeta`) and what they return is written onto the
   * entries the earlier import of the same source (`document.source`)
   * created, found by their refs. Nothing is imported or created; only the
   * returned groups (or `groups`) change, field by field, on the current
   * and published revisions. `dryRun` reports and changes nothing. Plugins
   * hear `entry.saved` for each changed entry.
   */
  refreshFields?(
    siteId: string,
    document: TransferDocumentInput,
    options: RefreshFieldsOptions,
  ): Promise<RefreshFieldsReport>;
}

export interface RefreshFieldsOptions {
  /** The person who started it, recorded in the audit log; needs `edit_others_entries`. */
  userId: string;
  /** The export's meta, as for `importDocument`. */
  wxrMeta: WxrMetaInput;
  /** Only these field groups (e.g. `['darcalend']`); all the plugins returned when absent. */
  groups?: string[];
  dryRun?: boolean;
}

export interface RefreshFieldsReport {
  dryRun: boolean;
  /** Sets of values the plugins made of the export. */
  given: number;
  /** Entries found and changed (or that would be). */
  changed: { id: string; ref: string; type: string; title: string; groups: string[] }[];
  /** Entries found whose values were the same already. */
  unchanged: number;
  /** Values for records the site has no entry of. */
  missing: { ref: string; type: string; title: string }[];
  warnings: string[];
}

// ---- Privacy ------------------------------------------------------------------------

/**
 * Personal data of a person, found by email, in one place: rows of name
 * and value pairs, e.g. one row per message sent through a form.
 */
export interface PersonalDataGroup {
  /** e.g. `forms.submissions`. */
  id: string;
  label: Label;
  items: Record<string, string | number | boolean | null>[];
}

/** Finds the personal data a plugin keeps about an email address (GDPR art. 15 and 20). */
export interface PersonalDataExporter {
  /** Starts with the plugin slug, e.g. `forms`. */
  id: string;
  label: Label;
  export(siteId: string, email: string): Promise<PersonalDataGroup[]>;
}

export interface ErasureResult {
  /** Items deleted or anonymized. */
  removed: number;
  /** Items kept, e.g. for a legal obligation; say why in `messages`. */
  retained: number;
  messages?: string[];
}

/** Erases or anonymizes the personal data a plugin keeps about an email address (art. 17). */
export interface PersonalDataEraser {
  id: string;
  label: Label;
  erase(siteId: string, email: string): Promise<ErasureResult>;
}

/**
 * A service that tracks visitors (analytics, ads, pixels), declared by the
 * plugin that adds it, so that the privacy plugin can ask for consent, list
 * its cookies and describe it in the policies.
 */
export interface TrackerDeclaration {
  /** Starts with the plugin slug, e.g. `analytics.ga4`. */
  id: string;
  /** e.g. `Google Analytics 4`. */
  name: string;
  /** Who runs it, e.g. `Google Ireland Ltd`. */
  provider: string;
  category: 'preferences' | 'statistics' | 'marketing';
  /** False when it may run without consent, e.g. anonymous analytics without cookies. */
  requiresConsent: boolean;
  cookies: { name: string; duration: string; purpose: Label }[];
  /** What it does with the data, for the privacy policy (one or two sentences). */
  purpose: Label;
  /** Data may go outside the European Economic Area. */
  transfersOutsideEu?: boolean;
  /** The provider's privacy policy. */
  privacyPolicyUrl?: string;
  /** Uses Google tags: Google Consent Mode v2 should be on. */
  googleConsentMode?: boolean;
}

/**
 * A technical cookie that a plugin sets (plugin API 1.80): needed for what
 * the visitor asked (a cart, a sign-in), so no consent is asked. The privacy
 * plugin lists it in the cookie policy.
 */
export interface CookieDeclaration {
  /** The cookie's name: the plugin's own, `<slug>_…` (e.g. `shop_cart`). */
  name: string;
  /** How long it lasts, e.g. `{ en: '7 days', it: '7 giorni' }`. */
  duration: Label;
  /** What it is for, one sentence. */
  purpose: Label;
}

/** A declared cookie, with the plugin that sets it. */
export interface DeclaredCookie extends CookieDeclaration {
  plugin: string;
}

/**
 * How a plugin captures referral links on a site (`ctx.referrals.capture`,
 * plugin API 1.58).
 */
export interface ReferralCapture {
  /** The query parameter, e.g. `ref` for `https://site/?ref=anna`. */
  param: string;
  /**
   * The consent category the referral cookie needs (Privacy & GDPR): it is
   * set only after the visitor accepts it. Without a consent banner on the
   * site nothing is stored.
   */
  category: 'preferences' | 'statistics' | 'marketing';
  /** How long the cookie lasts, in days (1–365). */
  days: number;
  /** `last`: a new link replaces the code (default); `first`: the first one stays. */
  model?: 'first' | 'last';
}

/** Referral links (plugin API 1.58). */
export interface ReferralsApi {
  /**
   * Captures `?<param>=<code>` on every public page of the sites where the
   * plugin is active and returns a capture. The parameter never reaches the
   * page cache (pages are cached and shown without it); a small script of
   * the page removes it from the address bar, sends a `referral.visit` and,
   * with the visitor's consent to `category`, keeps the code in a
   * first-party cookie (`cx_ref_<slug>`) that routes read as
   * `request.referrals[<slug>]`. Return null to capture nothing on a site.
   * When the answer changes, invalidate the `referrals` cache tag.
   */
  capture(
    provider: (siteId: string) => ReferralCapture | null | Promise<ReferralCapture | null>,
  ): void;
}

/** Paid conversions announced by the plugin (plugin API 1.58). */
export interface ConversionsApi {
  /**
   * Announces a paid conversion of the plugin (`conversion.paid`, its slug
   * as `source`). Call it when it happens, inside or after the transaction
   * that records it: listeners run once that transaction committed (never
   * if it rolled back), outside it, each on its own. It never throws: an
   * invalid conversion is logged and dropped.
   */
  paid(siteId: string, conversion: ConversionInput): void;
  /** Announces a refund or a cancellation (`conversion.reversed`), likewise. */
  reversed(siteId: string, reversal: ConversionReversalInput): void;
}

export interface PrivacyApi {
  /**
   * Declares the trackers the plugin adds to a site, given its settings
   * (no permission needed). Plugins that load tracking scripts should.
   */
  declareTrackers(
    provider: (siteId: string) => TrackerDeclaration[] | Promise<TrackerDeclaration[]>,
  ): void;
  /** The trackers declared by the plugins active on a site (needs `privacy`). */
  trackers(siteId: string): Promise<TrackerDeclaration[]>;
  /**
   * Declares the technical cookies the plugin sets on a site (plugin API 1.80;
   * missing on older cores; no permission needed). Names must start with the
   * plugin's slug and `_`, as the cookies plugins may set.
   */
  declareCookies?(
    provider: (siteId: string) => CookieDeclaration[] | Promise<CookieDeclaration[]>,
  ): void;
  /** The technical cookies declared by the plugins active on a site (plugin API 1.80, needs `privacy`). */
  cookies?(siteId: string): Promise<DeclaredCookie[]>;
  /** Any plugin keeping personal data should register one; no permission needed. */
  registerExporter(exporter: PersonalDataExporter): void;
  registerEraser(eraser: PersonalDataEraser): void;
  /**
   * The personal data about an email on a site, from the core (account,
   * sessions, activity) and from the plugins active there (needs `privacy`).
   */
  exportPersonalData(
    siteId: string,
    email: string,
  ): Promise<{ source: string; label: Label; groups: PersonalDataGroup[] }[]>;
  /** Runs the erasers of the plugins active on the site (needs `privacy`). */
  erasePersonalData(
    siteId: string,
    email: string,
  ): Promise<({ source: string; label: Label } & ErasureResult)[]>;
}

// ---- Plugin -------------------------------------------------------------------------

/** A file of the plugin's `public` folder added to public pages. */
export interface PublicAsset {
  /** Path inside the `public` folder: `.js`/`.mjs` scripts, `.css` styles. */
  file: string;
  /**
   * Pages that get it (all when omitted), e.g. only those using the
   * plugin's blocks: `({ html }) => html.includes('my-widget')`.
   */
  when?: (context: RenderHookContext & { html: string }) => boolean | Promise<boolean>;
}

export interface AssetsApi {
  /** Address of a file of the `public` folder, with the version (cached for a year). */
  url(file: string): string;
  /**
   * Adds a script (before `</body>`, deferred; `.mjs` as a module) or a
   * stylesheet (in `<head>`) to public pages. Needs `theme:hooks`.
   */
  enqueue(asset: PublicAsset): void;
}

/**
 * What a plugin adds to a theme's options (plugin API 1.32), e.g. a "Pro"
 * add-on: shown in Appearance → Customize and given to the theme's templates
 * like the theme's own settings, only on sites where the plugin is active.
 * Names and ids already used by the theme are ignored.
 */
export interface ThemeExtension {
  /** More settings, as a theme's `settings` (`section`, `tab`, `showIf`, zones…). */
  settings?: FieldDefinition[];
  /** More sections of the options panel; `parent` may name one of the theme's. */
  settingsSections?: ThemeSettingsSection[];
  /** More ready-made sets of settings (skins). */
  presets?: NonNullable<ThemeDefinition['presets']>;
  /** More elements for the theme's zones fields (header or footer builder), by field name. */
  zoneItems?: Record<string, ZoneItem[]>;
  /** More block areas, e.g. `{ 'top-bar': 'Top bar' }`, rendered by the theme by name. */
  areas?: Record<string, string>;
  /** What the added areas show until they are edited. */
  areaDefaults?: Record<string, CxdDocument>;
  /**
   * More options of menu items, as a theme's `menuItemFields` (plugin API
   * 1.34), e.g. a mega menu. Values stay stored while the plugin is inactive.
   */
  menuItemFields?: MenuItemField[];
}

export interface ThemesApi {
  /**
   * Extends the options of a theme, by slug (needs `theme:hooks`, plugin API
   * 1.32). Call it in `setup`; it applies while the theme, or a child theme
   * of it (plugin API 1.50), is a site's theme and the plugin is active there. Values of the added settings are kept
   * when the plugin is deactivated, but no longer reach the theme.
   */
  extend(theme: string, extension: ThemeExtension): void;
  /**
   * The theme a site uses (plugin API 1.49; missing on older cores). No
   * permission needed. For a child theme (plugin API 1.50), `parent` is the
   * slug of the theme it is built on.
   */
  active?(
    siteId: string,
  ): Promise<{ slug: string; name: string; version: string; parent?: string }>;
  /**
   * Names of the files of a folder of the site's theme (plugin API 1.49),
   * e.g. `files(siteId, 'campus-json')`; `[]` when it has none (or the theme
   * has no folder, as the bundled Aurora). At most 200, no sub-folders.
   */
  files?(siteId: string, dir: string): Promise<string[]>;
  /**
   * A text file of the site's theme, by its path inside the theme's folder
   * (plugin API 1.49; a child theme's file, else its parent's, since 1.50), e.g. `campus-json/group_hero.json`; null when there is
   * none. Paths may not leave the folder; files over 1 MB are not read.
   */
  readFile?(siteId: string, path: string): Promise<string | null>;
}

/**
 * Bot protection of forms (plugin API 1.38), for plugins with forms of their
 * own: they ask the plugins that protect forms (the `form.challenge` and
 * `form.verify` filters, e.g. the Captcha plugin) instead of each having
 * its own captcha. Without such a plugin nothing changes: the challenge is
 * empty and every submission passes. No permission needed.
 *
 * In the browser, a form sent with JavaScript calls
 * `await window.cleitextChallenge?.prepare(form)` before reading its fields
 * (invisible captchas get their token then) and
 * `window.cleitextChallenge?.reset(form)` after a refused submission, since
 * tokens work once. Markup added after the page loaded (`innerHTML`) needs
 * its `<script>` elements created again, or `window.cleitextChallenge?.render(root)`.
 */
export interface FormsApi {
  /**
   * Markup to place inside the form, before its submit button: empty when
   * no plugin protects this form. Pages of guests may be cached, so it
   * depends only on the site, the form, the language and `signedIn`.
   */
  challenge(input: FormChallengeContext): Promise<string>;
  /**
   * Whether a submission may go on; `{ ok: false, message }` refuses it,
   * with a message for the visitor in `locale`. Always `{ ok: true }`
   * without a protection plugin.
   */
  verify(input: FormVerifyContext): Promise<FormVerifyResult>;
  /**
   * Releases a submission kept aside as spam (plugin API 1.45, needs
   * `forms:protect`): the `form.released` action reaches the plugin that
   * owns the form, which delivers it. For protection plugins that keep
   * held submissions, when someone marks one as not spam.
   */
  release(input: { siteId: string } & FormReleasedEvent): Promise<void>;
}

// ---- AI (plugin API 1.40) ---------------------------------------------------------------

/** Who an AI assistant works for, when a plugin converts, validates or runs a tool. */
export interface AiContext {
  siteId: string;
  /** The person the assistant acts as. */
  userId: string;
  /** Language of the entry being written (the site's default language otherwise). */
  locale: string;
  /** Content type of the entry, when there is one. */
  type?: string;
}

/** What a validation gives back: the document to save, or what is wrong for the assistant. */
export type AiValidation = { document: CxdDocument } | { errors: string[] };

/**
 * An editor that AI assistants can write with (plugin API 1.40), e.g. a page
 * builder. Assistants of the site (MCP and the admin chat) then keep pages
 * in this editor instead of turning them into block editor pages, read its
 * guide, and send either blocks (converted with `fromBlocks`) or documents
 * in the editor's own format (checked with `validate`).
 */
export interface AiEditorDefinition {
  /** `document.editor.id` of its documents, as the admin editor's `id`. */
  id: string;
  title: string;
  /** Content types it can edit (all when omitted). */
  types?: string[];
  /**
   * How to write documents of this editor, in Markdown: the format, the main
   * elements and their settings, an example. Keep it short: assistants read
   * it before every page. A function gets the site (e.g. its global colors).
   */
  guide: string | ((context: AiContext) => string | Promise<string>);
  /**
   * Block editor blocks (core and plugin blocks, CXD) as a document of this
   * editor, with `editor: { id }`. Without it, assistants must send
   * documents in the editor's format.
   */
  fromBlocks?: (blocks: CxdBlock[], context: AiContext) => CxdDocument | Promise<CxdDocument>;
  /** A document of this editor as blocks, for assistants that ask to read it as blocks. */
  toBlocks?: (document: CxdDocument, context: AiContext) => CxdBlock[] | Promise<CxdBlock[]>;
  /**
   * Checks a document an assistant wrote in this editor's format (its
   * `blocks`, and `editor.data` kept from the page): the cleaned document,
   * or the problems. Without it, assistants cannot send such documents.
   * The core validates and sanitizes blocks afterwards as for every save.
   */
  validate?: (document: CxdDocument, context: AiContext) => AiValidation | Promise<AiValidation>;
}

/** A section added to the guide AI assistants read before writing (plugin API 1.40). */
export interface AiContextSection {
  title: string;
  /** Markdown; a function gets the site, e.g. to describe its settings. */
  markdown: string | ((context: Omit<AiContext, 'type'>) => string | Promise<string>);
}

/** What a plugin tool gets: the person, and the site's REST API as them. */
export interface AiToolContext extends Omit<AiContext, 'type'> {
  /** The REST API of the site (`/api/v1` + `path`), with the person's permissions. */
  api(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }>;
}

/**
 * A tool AI assistants can call (plugin API 1.40), named `<plugin>_<name>`
 * for them (dashes become underscores). It runs as the person the assistant
 * acts for; `write` tools need a connection that may write.
 */
export interface AiToolDefinition {
  /** Lowercase letters, digits and `_`, e.g. `list_products`. */
  name: string;
  title: string;
  description: string;
  scope: 'read' | 'write';
  /** A JSON schema of type `object`: assistants get it as it is. */
  inputSchema: Record<string, unknown>;
  /** A capability the person needs, e.g. `manage_shop`. */
  capability?: string;
  /**
   * The answer, as text or JSON. Throw an error whose message the assistant
   * can act on (it gets the message of errors with `expose: true`, a
   * generic one otherwise).
   */
  run(args: Record<string, unknown>, context: AiToolContext): unknown;
}

/** Cleitext's AI assistants (plugin API 1.40): what plugins teach them. No permission needed. */
export interface AiApi {
  /** An editor assistants can write with (one per `id`). */
  registerEditor(definition: AiEditorDefinition): void;
  /** A section of the guide, e.g. how the plugin's blocks or fields are used. */
  addContext(section: AiContextSection): void;
  /** A tool of the plugin. */
  registerTool(definition: AiToolDefinition): void;
  /**
   * A text from the site's AI provider (plugin API 1.64, needs `ai`): the
   * provider set for Chriss (any OpenAI-compatible service), whose key the
   * plugin never sees. Throws when the site has no provider or it fails.
   * Missing on older cores.
   */
  complete?(siteId: string, input: AiCompleteInput): Promise<AiCompleteResult>;
  /**
   * One round of a conversation with tools (plugin API 1.79, needs `ai`):
   * the site's AI provider gets the messages and the tools in the chat
   * completions format and answers with text or with tool calls, which the
   * plugin runs itself. As `complete`, the provider's key stays the core's.
   * Throws when the site has no provider or it fails. Missing on older cores.
   */
  chat?(siteId: string, input: AiChatInput): Promise<AiChatResult>;
}

/** A call to a tool, in the chat completions format (plugin API 1.79). */
export interface AiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

/** A message of `ctx.ai.chat`, in the chat completions format (plugin API 1.79). */
export type AiChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: AiToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/** A tool the model may call (plugin API 1.79): a JSON schema of its arguments. */
export interface AiChatTool {
  type: 'function';
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

export interface AiChatInput {
  /** Up to 400 messages. */
  messages: AiChatMessage[];
  /** Up to 128 tools. */
  tools?: AiChatTool[];
  /** `auto` when left out. */
  toolChoice?: 'auto' | 'none' | 'required';
  /** At most this many tokens in the answer (32 000 at most). */
  maxTokens?: number;
  /** 0 to 2; the provider's default when left out. */
  temperature?: number;
  /**
   * Who the conversation is for (plugin API 1.85): `visitors` for a chat with
   * the public site's visitors, e.g. a customer-service assistant. With
   * Chriss base, such conversations are answered at once by a fast model of
   * cleitext.com's relay, within a daily allowance of their own (not the
   * administrators' one); with the site's own AI service nothing changes.
   * Left out: the administrators' assistant. Ignored by older cores.
   */
  purpose?: 'visitors';
}

export interface AiChatResult {
  /** The answer: a text, tool calls, or both. */
  message: { role: 'assistant'; content: string | null; tool_calls?: AiToolCall[] };
  /** `stop`, `tool_calls`, `length`…, as the provider says. */
  finishReason?: string;
  /** The model that answered. */
  model: string;
  /** Tokens used, when the provider says. */
  usage: { input: number; output: number } | null;
}

export interface AiCompleteInput {
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  /** At most this many tokens in the answer. */
  maxTokens?: number;
  /** 0 to 2; the provider's default when left out. */
  temperature?: number;
  /**
   * Another model of the same provider (plugin API 1.67), e.g. a cheaper one
   * for long texts; the site's model when left out, or on older cores.
   */
  model?: string;
}

export interface AiCompleteResult {
  text: string;
  /** The model that answered. */
  model: string;
  /** Tokens used, when the provider says. */
  usage: { input: number; output: number } | null;
  /**
   * Why the answer ended, as the provider says (plugin API 1.68): `stop`, or
   * `length` when it was cut at `maxTokens`. Missing on older cores.
   */
  finishReason?: string;
}

export interface PluginContext {
  readonly plugin: { slug: string; version: string };
  /**
   * The plugin API this core implements, e.g. `1.42.0` (plugin API 1.41;
   * missing on older cores), to use newer features only where they exist.
   */
  readonly apiVersion: string;
  /** A site's name and languages (plugin API 1.16), e.g. for emails sent outside a request. */
  site(siteId: string): Promise<PluginSite>;
  /**
   * The ids of the sites where the plugin is active, the oldest site first
   * (plugin API 1.59; missing on older cores), e.g. for a free version
   * limited to one site of the installation.
   */
  activeSites?(): Promise<string[]>;
  readonly assets: AssetsApi;
  /** Adds settings, sections and areas to a theme (plugin API 1.32). */
  readonly themes: ThemesApi;
  readonly log: PluginLogger;
  readonly hooks: HookApi;
  readonly content: ContentApi;
  readonly terms: TermsApi;
  readonly languages: LanguagesApi;
  readonly storage: StorageApi;
  readonly secrets: SecretsApi;
  /** The site's redirects (plugin API 1.83, needs `redirects`); missing on older cores. */
  readonly redirects?: RedirectsApi;
  readonly schedule: ScheduleApi;
  /**
   * Services between plugins (plugin API 1.73): functions a plugin offers to
   * others, e.g. Cleishop's orders for an invoices plugin. Missing on older
   * cores: call it as `ctx.services?.use(...)`.
   */
  readonly services: ServicesApi;
  readonly comments: CommentsApi;
  readonly blocks: BlockApi;
  readonly routes: RouteApi;
  readonly settings: SettingsApi;
  readonly access: AccessApi;
  readonly db: PluginDatabase;
  readonly cache: CacheApi;
  readonly mail: MailApi;
  /**
   * Push notifications of the official app (plugin API 1.78). Missing on
   * older cores: call it as `ctx.push?.notify(...)`.
   */
  readonly push: PushApi;
  readonly http: HttpApi;
  readonly media: MediaApi;
  /** The site's members, read-only (plugin API 1.42, needs `users:read`). */
  readonly users: UsersApi;
  /** Field types, field groups with location rules (plugin API 1.47). */
  readonly fields: FieldsApi;
  /** Dynamic data sources shared by page builders, blocks and themes (plugin API 1.47). */
  readonly dynamic: DynamicApi;
  readonly privacy: PrivacyApi;
  readonly transfer: TransferApi;
  /** Bot protection of the plugin's own forms (plugin API 1.38). */
  readonly forms: FormsApi;
  /**
   * Guides, editors and tools for the site's AI assistants (plugin API 1.40).
   * Missing on older cores: call it as `ctx.ai?.registerEditor(...)`.
   */
  readonly ai: AiApi;
  /**
   * Paid conversions: orders, bookings, licenses, leads (plugin API 1.58).
   * Missing on older cores: call it as `ctx.conversions?.paid(...)`.
   */
  readonly conversions: ConversionsApi;
  /** Referral links on the public site (plugin API 1.58; missing on older cores). */
  readonly referrals: ReferralsApi;
}

export interface PluginDefinition {
  /** Runs once when the server starts: register hooks, types, blocks, routes. */
  setup(context: PluginContext): void | Promise<void>;
  /** Runs when the plugin is activated on a site. */
  onActivate?(site: PluginSite, context: PluginContext): void | Promise<void>;
  /** Runs when the plugin is deactivated on a site. Data is kept. */
  onDeactivate?(site: PluginSite, context: PluginContext): void | Promise<void>;
  /** Runs before the plugin's schema and settings are removed. */
  onUninstall?(context: {
    plugin: { slug: string; version: string };
    log: PluginLogger;
  }): void | Promise<void>;
}
