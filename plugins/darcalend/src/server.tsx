import {
  defineBlock,
  definePlugin,
  type BlockLoadContext,
  type CxdBlock,
  type EntryEvent,
  type FieldDefinition,
  type PluginContext,
  type PluginEntry,
} from '@cleitext/plugin-sdk';
import {
  BADGE,
  CALENDAR,
  DETAILS,
  EVENT_GROUP,
  LIST,
  MONTH_PARAM,
  ORGANIZER_GROUP,
  OWN_EVENT,
  OWN_ORGANIZER,
  OWN_VENUE,
  PAGE_PARAM,
  SLUG,
  VENUE_GROUP,
} from './config';
import { monthGrid, monthParam, parseMonth, shiftMonth, weekStartFor } from './model/calendar';
import {
  dateProblems,
  datesOf,
  eventFields,
  nextDay,
  problemText,
  timeFormatFor,
  wallNow,
  type EventDates,
  type TimeFormat,
} from './model/dates';
import {
  buildIcs,
  eventJsonLd,
  googleLink,
  type EventInfo,
  type Organizer,
  type Place,
} from './model/links';
import { addTecValues, realValue } from './model/wxr';
import {
  BadgeBlock,
  Details,
  EventList,
  MonthCalendar,
  type BadgeStyle,
  type CalendarData,
  type DetailsData,
  type ListItem,
} from './render';
import { datesById, filterFor, orderIds, rowOf, syncEntry, type OrderOptions } from './service';
import { groupsOf, SETTINGS_FIELDS, settingsOf, typeList, type Settings } from './settings';
import { isUuid, sqlStore, type EventStore } from './store';

/**
 * DarCalend: an events calendar. Events are entries of the content types the
 * settings name (the plugin's own «Events», or those imported from The Events
 * Calendar), with a `darcalend` field group for their dates, venue and
 * organizer. A copy of the dates in the plugin's table orders them by date
 * for the blocks and for other plugins (`darcalend` service).
 */

const STYLE_FIELDS: FieldDefinition[] = [
  {
    name: 'accent',
    type: 'color',
    label: { en: 'Accent color', it: 'Colore principale' },
    help: {
      en: 'The top of the badge and the buttons.',
      it: 'La testata del riquadro e i pulsanti.',
    },
  },
];

const BADGE_FIELDS: FieldDefinition[] = [
  {
    name: 'showWeekday',
    type: 'boolean',
    label: { en: 'Show the day of the week', it: 'Mostra il giorno della settimana' },
    default: true,
  },
  {
    name: 'showYear',
    type: 'boolean',
    label: { en: 'Show the year', it: 'Mostra l’anno' },
    default: false,
  },
  {
    name: 'showTime',
    type: 'boolean',
    label: { en: 'Show the time', it: 'Mostra l’orario' },
    default: true,
  },
  {
    name: 'size',
    type: 'select',
    label: { en: 'Size', it: 'Dimensione' },
    default: 'm',
    options: [
      { value: 's', label: { en: 'Small', it: 'Piccola' } },
      { value: 'm', label: { en: 'Medium', it: 'Media' } },
      { value: 'l', label: { en: 'Large', it: 'Grande' } },
    ],
  },
  {
    name: 'align',
    type: 'choice',
    display: 'buttons',
    label: { en: 'Alignment', it: 'Allineamento' },
    default: 'left',
    options: [
      { value: 'left', label: { en: 'Left', it: 'Sinistra' } },
      { value: 'center', label: { en: 'Center', it: 'Centro' } },
      { value: 'right', label: { en: 'Right', it: 'Destra' } },
    ],
  },
  ...STYLE_FIELDS,
  {
    name: 'background',
    type: 'color',
    label: { en: 'Background', it: 'Sfondo' },
  },
  {
    name: 'textColor',
    type: 'color',
    label: { en: 'Text color', it: 'Colore del testo' },
  },
] as FieldDefinition[];

const TYPES_FIELD: FieldDefinition = {
  name: 'types',
  type: 'text',
  maxLength: 300,
  label: { en: 'Content types', it: 'Tipi di contenuto' },
  help: {
    en: 'Empty: those of Settings → DarCalend. Several: separate them with commas.',
    it: 'Vuoto: quelli di Impostazioni → DarCalend. Più di uno: separali con una virgola.',
  },
};

const LIST_FIELDS: FieldDefinition[] = [
  {
    name: 'when',
    type: 'select',
    label: { en: 'Events', it: 'Eventi' },
    default: 'upcoming',
    options: [
      { value: 'upcoming', label: { en: 'Upcoming', it: 'In programma' } },
      { value: 'past', label: { en: 'Past', it: 'Passati' } },
      { value: 'all', label: { en: 'All', it: 'Tutti' } },
    ],
  },
  {
    name: 'limit',
    type: 'number',
    label: { en: 'How many', it: 'Quanti' },
    min: 1,
    max: 50,
    default: 5,
  },
  TYPES_FIELD,
  {
    name: 'showExcerpt',
    type: 'boolean',
    label: { en: 'Show the summary', it: 'Mostra il riassunto' },
    default: true,
  },
  {
    name: 'showImage',
    type: 'boolean',
    label: { en: 'Show the featured image', it: 'Mostra l’immagine in evidenza' },
    default: false,
  },
  {
    name: 'pagination',
    type: 'boolean',
    label: { en: 'Links to more pages', it: 'Link alle altre pagine' },
    default: false,
  },
  {
    name: 'emptyText',
    type: 'text',
    maxLength: 200,
    label: { en: 'Text when there are no events', it: 'Testo quando non ci sono eventi' },
  },
  ...STYLE_FIELDS,
] as FieldDefinition[];

const CALENDAR_FIELDS: FieldDefinition[] = [
  TYPES_FIELD,
  {
    name: 'weekStart',
    type: 'select',
    label: { en: 'Weeks start on', it: 'La settimana inizia di' },
    default: 'auto',
    options: [
      { value: 'auto', label: { en: 'As in the settings', it: 'Come nelle impostazioni' } },
      { value: 'monday', label: { en: 'Monday', it: 'Lunedì' } },
      { value: 'sunday', label: { en: 'Sunday', it: 'Domenica' } },
    ],
  },
  ...STYLE_FIELDS,
] as FieldDefinition[];

interface BadgeAttrs extends BadgeStyle {
  showWeekday?: boolean;
  showYear?: boolean;
  showTime?: boolean;
}
interface DetailsAttrs {
  badge?: boolean;
  calendarLinks?: boolean;
  accent?: string;
}
interface ListAttrs {
  when?: string;
  limit?: number;
  types?: string;
  showExcerpt?: boolean;
  showImage?: boolean;
  pagination?: boolean;
  emptyText?: string;
  accent?: string;
}
interface CalendarAttrs {
  types?: string;
  weekStart?: string;
  accent?: string;
}

/** How long after a whole site changed (an import) its events are read again. */
const CATCH_UP_MS = 15_000;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const plain = (value: unknown, max = 300): string => {
  const text = str(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** A sample for editors' previews of pages that have no event dates. */
function sampleDates(today: string): EventDates {
  return { start: `${today}T20:00`, end: `${today}T23:00`, allDay: false };
}

/** Caches what blocks and hooks read on every page, for a few seconds. */
function cached<T>(ttl: number, load: (siteId: string) => Promise<T>) {
  const values = new Map<string, { at: number; value: Promise<T> }>();
  return (siteId: string): Promise<T> => {
    const hit = values.get(siteId);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = load(siteId).catch((error: unknown) => {
      values.delete(siteId);
      throw error;
    });
    values.set(siteId, { at: Date.now(), value });
    return value;
  };
}

export interface Runtime {
  store: EventStore;
  settings(siteId: string): Promise<Settings>;
  timeZone(siteId: string): Promise<string>;
  defaultLocale(siteId: string): Promise<string>;
}

function runtimeOf(ctx: PluginContext): Runtime {
  const site = cached(60_000, (siteId) => ctx.site(siteId));
  return {
    store: sqlStore(ctx),
    settings: cached(10_000, async (siteId) => settingsOf(await ctx.settings.get(siteId))),
    timeZone: async (siteId) => (await site(siteId)).timezone || 'UTC',
    defaultLocale: async (siteId) => (await site(siteId)).defaultLocale || 'en',
  };
}

/**
 * Writes the rows of the events of the event types (idempotent). `fresh`
 * empties the table first (the Rebuild button), so rows of entries no
 * longer events go too.
 */
export async function rebuild(
  ctx: PluginContext,
  rt: Runtime,
  siteId: string,
  fresh = true,
): Promise<number> {
  const s = await rt.settings(siteId);
  if (fresh) await rt.store.clear(siteId);
  let count = 0;
  for (const type of s.eventTypes) {
    for (let offset = 0; offset < 100_000; offset += 200) {
      let entries: PluginEntry[];
      try {
        entries = await ctx.content.find(siteId, { type, status: 'any', limit: 200, offset });
      } catch {
        break; // A type the site does not have.
      }
      const rows = entries.map(rowOf).filter((r) => r !== null);
      await rt.store.putMany(siteId, rows);
      count += rows.length;
      if (entries.length < 200) break;
    }
  }
  return count;
}

function placeOf(entry: PluginEntry | null): Place | null {
  if (!entry || entry.status !== 'published') return null;
  const f = eventFields(entry.fields?.[VENUE_GROUP]) as Record<string, unknown>;
  return {
    name: entry.title,
    url: entry.url || undefined,
    address: str(f.address),
    city: str(f.city),
    postalCode: str(f.postalCode),
    // Values imported before 1.0.1 may still be a menu's «Select a State:».
    province: realValue(str(f.province)),
    country: realValue(str(f.country)),
    mapUrl: str(f.mapUrl),
  };
}

function organizerOf(entry: PluginEntry | null): Organizer | null {
  if (!entry || entry.status !== 'published') return null;
  const f = eventFields(entry.fields?.[ORGANIZER_GROUP]) as Record<string, unknown>;
  return {
    name: entry.title,
    url: entry.url || undefined,
    phone: str(f.phone),
    email: str(f.email),
    website: /^https?:\/\//i.test(str(f.website)) ? str(f.website) : '',
  };
}

/** The address with the site's origin, when known. */
const absolute = (url: string, origin: string | undefined) => {
  try {
    return origin ? new URL(url, origin).toString() : url;
  } catch {
    return url;
  }
};

const originOf = (url: string | null | undefined): string | undefined => {
  try {
    return url ? new URL(url).origin : undefined;
  } catch {
    return undefined;
  }
};

/** A query string with one parameter changed, for links to the same page. */
function withParam(params: Record<string, string> | undefined, name: string, value: string | null) {
  const query = new URLSearchParams(params ?? {});
  if (value === null) query.delete(name);
  else query.set(name, value);
  const text = query.toString();
  return text ? `?${text}` : '?';
}

export default definePlugin({
  setup(ctx) {
    const rt = runtimeOf(ctx);
    const { store } = rt;
    const format = async (siteId: string, locale: string): Promise<TimeFormat> =>
      timeFormatFor(locale, (await rt.settings(siteId)).timeFormat);
    const now = async (siteId: string) => wallNow(await rt.timeZone(siteId));
    const entryOf = async (siteId: string, id: unknown) =>
      isUuid(id) ? ctx.content.get(siteId, id) : null;

    ctx.settings.define(SETTINGS_FIELDS, { title: { en: 'DarCalend', it: 'DarCalend' } });

    // The plugin's own types. Their slugs are its own, so activating it never
    // clashes with an `event` type the site already has.
    ctx.content.registerType({
      slug: OWN_EVENT,
      name: { en: 'Events', it: 'Eventi' },
      permalink: '/event/{slug}',
    });
    ctx.content.registerType({
      slug: OWN_VENUE,
      name: { en: 'Venues', it: 'Luoghi' },
      permalink: '/venue/{slug}',
    });
    ctx.content.registerType({
      slug: OWN_ORGANIZER,
      name: { en: 'Organizers', it: 'Organizzatori' },
      permalink: '/organizer/{slug}',
    });

    // The fields of events, venues and organizers, on the types the settings name.
    ctx.fields.provideGroups(async (siteId) => groupsOf(await rt.settings(siteId)));

    // Dates in the right order.
    ctx.hooks.filter('entry.validate', async (errors, { siteId, fields }) => {
      if (!(EVENT_GROUP in fields)) return errors;
      const problems = dateProblems(fields[EVENT_GROUP]);
      if (!problems.length) return errors;
      const locale = await rt.defaultLocale(siteId);
      return [
        ...errors,
        ...problems.map((p) => ({
          path: `fields.${EVENT_GROUP}.${p.path}`,
          message: problemText(p.problem, locale),
        })),
      ];
    });

    // The table follows the entries.
    const sync = ({ entry }: { entry: EntryEvent }) => syncEntry(store, entry.siteId, entry);
    ctx.hooks.on('entry.created', sync);
    ctx.hooks.on('entry.saved', sync);
    ctx.hooks.on('entry.published', sync);
    ctx.hooks.on('entry.unpublished', sync);
    ctx.hooks.on('entry.trashed', sync);
    ctx.hooks.on('entry.copied', sync);
    ctx.hooks.on('entry.deleted', ({ entry }) => store.remove(entry.siteId, entry.id));

    // Imports write entries without entry actions, then refresh the whole site:
    // a little later, the rows of events not in the table yet are written.
    const waiting = new Map<string, ReturnType<typeof setTimeout>>();
    ctx.hooks.on('cache.invalidated', ({ tags }, { siteId }) => {
      if (!tags.includes('site')) return;
      clearTimeout(waiting.get(siteId));
      const timer = setTimeout(() => {
        waiting.delete(siteId);
        rebuild(ctx, rt, siteId, false).catch((error: unknown) =>
          ctx.log.warn('DarCalend: the events could not be brought up to date', {
            error: String(error),
          }),
        );
      }, CATCH_UP_MS);
      timer.unref?.();
      waiting.set(siteId, timer);
    });

    // The Events Calendar's dates, venues and organizers in WordPress imports.
    ctx.hooks.filter('import.wxrMeta', (result, { items }) => addTecValues(result, items));

    // For other plugins, e.g. Fresco Pro's loop ordered by the event's date.
    ctx.services.provide(SLUG, {
      order: async (siteId: string, options: OrderOptions) =>
        orderIds(store, siteId, options ?? {}, await now(siteId)),
      dateOf: (siteId: string, ids: string[]) => datesById(store, siteId, ids),
    });

    /** The entry a block shows (a loop's item inside a loop) and its dates. */
    async function shownEntry(context: BlockLoadContext) {
      const page = context.page.entry;
      const id = context.entry?.id ?? page?.id;
      if (!id) return null;
      if (page && page.id === id)
        return { id, fields: page.fields, dates: datesOf(page.fields?.[EVENT_GROUP]) };
      const dates = (await datesById(store, context.siteId, [id]))[id] ?? null;
      return { id, fields: null as Record<string, unknown> | null, dates };
    }

    ctx.blocks.register(
      defineBlock<BadgeAttrs, { dates: EventDates | null; format: TimeFormat; today: string }>({
        type: BADGE,
        title: { en: 'Event date', it: 'Data dell’evento' },
        description: {
          en: 'The event’s date as a little calendar page: month, day, weekday and time.',
          it: 'La data dell’evento come un foglietto di calendario: mese, giorno, giorno della settimana e ora.',
        },
        icon: 'calendar',
        category: 'widgets',
        attributes: BADGE_FIELDS,
        async load(_attrs, context) {
          const shown = await shownEntry(context);
          return {
            dates: shown?.dates ?? null,
            format: await format(context.siteId, context.locale),
            today: (await now(context.siteId)).slice(0, 10),
          };
        },
        // Editors' previews of a page without dates show a sample; visitors see nothing.
        render: ({ attrs, data, context }) => (
          <BadgeBlock
            dates={data.dates ?? (context.preview ? sampleDates(data.today) : null)}
            locale={context.locale}
            format={data.format}
            showWeekday={attrs.showWeekday !== false}
            showYear={attrs.showYear === true}
            showTime={attrs.showTime !== false}
            style={attrs}
          />
        ),
      }),
    );

    ctx.blocks.register(
      defineBlock<DetailsAttrs, { details: DetailsData | null; format: TimeFormat; today: string }>(
        {
          type: DETAILS,
          title: { en: 'Event details', it: 'Dettagli dell’evento' },
          description: {
            en: 'When and where, the organizer, and the buttons to add the event to a calendar.',
            it: 'Quando e dove, l’organizzatore e i pulsanti per aggiungere l’evento a un calendario.',
          },
          icon: 'calendar-alt',
          category: 'widgets',
          attributes: [
            {
              name: 'badge',
              type: 'boolean',
              label: { en: 'Show the date badge', it: 'Mostra il foglietto con la data' },
              default: true,
            },
            {
              name: 'calendarLinks',
              type: 'boolean',
              label: { en: 'Show «Add to calendar»', it: 'Mostra «Aggiungi al calendario»' },
              default: true,
            },
            ...STYLE_FIELDS,
          ] as FieldDefinition[],
          async load(_attrs, context) {
            const fmt = await format(context.siteId, context.locale);
            const shown = await shownEntry(context);
            const today = (await now(context.siteId)).slice(0, 10);
            if (!shown?.dates) return { details: null, format: fmt, today };
            let fields = shown.fields;
            let title = context.page.entry?.id === shown.id ? context.page.entry.title : '';
            let url = context.page.entry?.id === shown.id ? context.page.entry.url : '';
            let excerpt = context.page.entry?.id === shown.id ? context.page.entry.excerpt : '';
            if (!fields) {
              const entry = await ctx.content.get(context.siteId, shown.id);
              fields = entry?.fields ?? {};
              title = entry?.title ?? '';
              url = entry?.url ?? '';
              excerpt = str(entry?.excerpt);
            }
            const f = eventFields(fields[EVENT_GROUP]);
            if (isUuid(f.venue)) context.tag(`entry:${f.venue}`);
            if (isUuid(f.organizer)) context.tag(`entry:${f.organizer}`);
            const [venue, organizer, timeZone] = await Promise.all([
              entryOf(context.siteId, f.venue),
              entryOf(context.siteId, f.organizer),
              rt.timeZone(context.siteId),
            ]);
            const place = placeOf(venue);
            const info: EventInfo = {
              id: shown.id,
              title,
              url: absolute(url, context.page.site.origin),
              description: plain(excerpt),
              dates: shown.dates,
              place,
            };
            return {
              details: {
                dates: shown.dates,
                place,
                organizer: organizerOf(organizer),
                icsUrl: `/${SLUG}/${shown.id}.ics`,
                googleUrl: googleLink(info, timeZone),
              },
              format: fmt,
              today,
            };
          },
          render: ({ attrs, data, context }) => {
            const details =
              data.details ??
              (context.preview
                ? {
                    dates: sampleDates(data.today),
                    place: null,
                    organizer: null,
                    icsUrl: '#',
                    googleUrl: '#',
                  }
                : null);
            return details ? (
              <Details
                data={details}
                locale={context.locale}
                format={data.format}
                options={{
                  badge: attrs.badge !== false,
                  calendarLinks: attrs.calendarLinks !== false,
                  style: { accent: attrs.accent },
                }}
              />
            ) : null;
          },
        },
      ),
    );

    ctx.blocks.register(
      defineBlock<
        ListAttrs,
        { items: ListItem[]; format: TimeFormat; prevUrl: string | null; nextUrl: string | null }
      >({
        type: LIST,
        title: { en: 'Events list', it: 'Elenco eventi' },
        description: {
          en: 'Upcoming or past events, by date.',
          it: 'Gli eventi in programma o passati, in ordine di data.',
        },
        icon: 'list-view',
        category: 'widgets',
        attributes: LIST_FIELDS,
        async load(attrs, context) {
          const s = await rt.settings(context.siteId);
          const types = typeList(attrs.types, s.eventTypes);
          for (const type of types) context.tag(`type:${type}`);
          const limit = Math.min(50, Math.max(1, Math.floor(Number(attrs.limit) || 5)));
          const page = attrs.pagination
            ? Math.min(
                1000,
                Math.max(1, Math.floor(Number(context.page.params?.[PAGE_PARAM]) || 1)),
              )
            : 1;
          const when = attrs.when === 'past' || attrs.when === 'all' ? attrs.when : 'upcoming';
          const filter = filterFor(
            { types, when, locale: context.locale, limit, offset: (page - 1) * limit },
            await now(context.siteId),
          );
          const rows = await store.select(context.siteId, filter);
          const total = attrs.pagination ? await store.count(context.siteId, filter) : rows.length;
          const { entries } = rows.length
            ? await context.query({ ids: rows.map((r) => r.entryId), limit: rows.length })
            : { entries: [] };
          const byId = new Map(entries.map((e) => [e.id, e]));
          const venueIds = [
            ...new Set(
              entries
                .map((e) => eventFields(e.fields?.[EVENT_GROUP]).venue)
                .filter((id): id is string => isUuid(id)),
            ),
          ];
          const venues = venueIds.length
            ? await ctx.content.find(context.siteId, { ids: venueIds, limit: venueIds.length })
            : [];
          const venueName = new Map(venues.map((v) => [v.id, v.title]));
          const items: ListItem[] = [];
          for (const row of rows) {
            const entry = byId.get(row.entryId);
            if (!entry) continue;
            const image = entry.featuredImage ?? entry.image;
            const variant = image?.variants
              ?.filter((v) => v.width >= 400)
              .sort((a, b) => a.width - b.width)[0];
            items.push({
              id: entry.id,
              title: entry.title,
              url: entry.url,
              excerpt: plain(entry.excerpt, 240),
              image: image
                ? {
                    url: variant?.url ?? image.url,
                    alt: image.alt,
                    width: variant?.width ?? image.width,
                    height: variant?.height ?? image.height,
                  }
                : null,
              dates: { start: row.start, end: row.end, allDay: row.allDay },
              placeName: venueName.get(str(eventFields(entry.fields?.[EVENT_GROUP]).venue)) ?? '',
            });
          }
          const params = context.page.params;
          return {
            items,
            format: timeFormatFor(context.locale, s.timeFormat),
            prevUrl:
              attrs.pagination && page > 1
                ? withParam(params, PAGE_PARAM, page > 2 ? String(page - 1) : null)
                : null,
            nextUrl:
              attrs.pagination && page * limit < total
                ? withParam(params, PAGE_PARAM, String(page + 1))
                : null,
          };
        },
        render: ({ attrs, data, context }) => (
          <EventList
            items={data.items}
            locale={context.locale}
            format={data.format}
            options={{
              showExcerpt: attrs.showExcerpt !== false,
              showImage: attrs.showImage === true,
              emptyText: str(attrs.emptyText).trim(),
              when: attrs.when === 'past' || attrs.when === 'all' ? attrs.when : 'upcoming',
              style: { accent: attrs.accent },
            }}
            pager={{ prevUrl: data.prevUrl, nextUrl: data.nextUrl }}
          />
        ),
      }),
    );

    ctx.blocks.register(
      defineBlock<CalendarAttrs, { calendar: CalendarData; format: TimeFormat }>({
        type: CALENDAR,
        title: { en: 'Events calendar', it: 'Calendario eventi' },
        description: {
          en: 'A month calendar with the events of each day, and links to the months before and after.',
          it: 'Un calendario del mese con gli eventi di ogni giorno e i link ai mesi prima e dopo.',
        },
        icon: 'calendar-alt',
        category: 'widgets',
        attributes: CALENDAR_FIELDS,
        async load(attrs, context) {
          const s = await rt.settings(context.siteId);
          const types = typeList(attrs.types, s.eventTypes);
          for (const type of types) context.tag(`type:${type}`);
          const today = (await now(context.siteId)).slice(0, 10);
          const month = parseMonth(context.page.params?.[MONTH_PARAM], today);
          const weekStart = weekStartFor(
            context.locale,
            attrs.weekStart && attrs.weekStart !== 'auto' ? attrs.weekStart : s.weekStart,
          );
          const grid = monthGrid(month, weekStart);
          const rows = await store.select(context.siteId, {
            types,
            locale: context.locale,
            notOverAt: `${grid.from}T00:00`,
            startsBefore: `${nextDay(grid.to)}T00:00`,
            order: 'asc',
            limit: 200,
            offset: 0,
          });
          const entries = [];
          for (let i = 0; i < rows.length; i += 100) {
            const ids = rows.slice(i, i + 100).map((r) => r.entryId);
            entries.push(...(await context.query({ ids, limit: ids.length })).entries);
          }
          const byId = new Map(entries.map((e) => [e.id, e]));
          const items = rows.flatMap((row) => {
            const entry = byId.get(row.entryId);
            return entry
              ? [
                  {
                    id: entry.id,
                    title: entry.title,
                    url: entry.url,
                    dates: { start: row.start, end: row.end, allDay: row.allDay },
                  },
                ]
              : [];
          });
          const params = context.page.params;
          return {
            calendar: {
              month,
              grid,
              items,
              weekStart,
              today,
              prevUrl: withParam(params, MONTH_PARAM, monthParam(shiftMonth(month, -1))),
              nextUrl: withParam(params, MONTH_PARAM, monthParam(shiftMonth(month, 1))),
            },
            format: timeFormatFor(context.locale, s.timeFormat),
          };
        },
        render: ({ attrs, data, context }) => (
          <div style={{ ...(attrs.accent ? { ['--dc-accent' as string]: attrs.accent } : {}) }}>
            <MonthCalendar data={data.calendar} locale={context.locale} format={data.format} />
          </div>
        ),
      }),
    );

    ctx.assets.enqueue({
      file: 'darcalend.css',
      when: (context) => Boolean(context.editorFrame) || context.html.includes('class="dc-'),
    });

    // The date and the details at the top of each event, unless placed by hand.
    ctx.hooks.filter('render.blocks', async (blocks, context) => {
      const s = await rt.settings(context.siteId);
      if (!s.autoDetails || !s.eventTypes.includes(context.entry.type)) return blocks;
      if (!datesOf(context.entry.fields?.[EVENT_GROUP])) return blocks;
      if (JSON.stringify(blocks).includes(`"${SLUG}/`)) return blocks;
      const details: CxdBlock = {
        id: 'dc-auto-details',
        type: DETAILS,
        v: 1,
        attrs: { badge: true, calendarLinks: true },
      };
      return [details, ...blocks];
    });

    /** What structured data and the calendar file say of an event. */
    async function infoOf(
      siteId: string,
      entry: {
        id: string;
        title: string;
        url: string;
        excerpt?: string | null;
        fields: Record<string, unknown>;
      },
      origin: string | undefined,
      image?: string,
    ): Promise<{ info: EventInfo; organizer: Organizer | null } | null> {
      const dates = datesOf(entry.fields?.[EVENT_GROUP]);
      if (!dates) return null;
      const f = eventFields(entry.fields[EVENT_GROUP]);
      const [venue, organizer] = await Promise.all([
        entryOf(siteId, f.venue),
        entryOf(siteId, f.organizer),
      ]);
      const org = organizerOf(organizer);
      return {
        info: {
          id: entry.id,
          title: entry.title,
          url: absolute(entry.url, origin),
          description: plain(entry.excerpt),
          ...(image ? { image } : {}),
          dates,
          place: placeOf(venue),
          organizer: org,
        },
        organizer: org,
      };
    }

    // schema.org Event for search engines.
    ctx.hooks.filter('render.head', async (head, context) => {
      const entry = context.entry;
      if (context.route !== 'entry' || !entry) return head;
      const s = await rt.settings(context.siteId);
      if (!s.jsonLd || !s.eventTypes.includes(entry.type)) return head;
      const f = eventFields(entry.fields?.[EVENT_GROUP]);
      if (isUuid(f.venue)) context.tag(`entry:${f.venue}`);
      if (isUuid(f.organizer)) context.tag(`entry:${f.organizer}`);
      const found = await infoOf(
        context.siteId,
        entry,
        originOf(head.canonical),
        entry.featuredImage?.url ?? entry.image?.url,
      );
      if (!found) return head;
      const data = eventJsonLd(found.info, await rt.timeZone(context.siteId));
      if (head.canonical) data.url = head.canonical;
      return { ...head, tags: [...(head.tags ?? []), { tag: 'json-ld', data }] };
    });

    // «Add to calendar»: the event's calendar file.
    ctx.routes.public({
      method: 'GET',
      path: `/${SLUG}/:id.ics`,
      async handler(request) {
        const id = request.params.id;
        if (!isUuid(id)) return null;
        const entry = await ctx.content.get(request.siteId, id);
        if (!entry || entry.status !== 'published') return null;
        const found = await infoOf(request.siteId, entry, request.origin);
        if (!found) return null;
        const host = request.origin ? new URL(request.origin).host : '';
        const name = (entry.slug || 'event').replace(/[^a-z0-9-]/gi, '').slice(0, 60) || 'event';
        return {
          body: buildIcs(found.info, await rt.timeZone(request.siteId), host),
          contentType: 'text/calendar; charset=utf-8',
          headers: { 'content-disposition': `attachment; filename="${name}.ics"` },
          cacheTags: [`entry:${id}`],
        };
      },
    });

    // Settings → DarCalend's page: how many events, and «Rebuild».
    ctx.routes.api({
      method: 'GET',
      path: '/status',
      capability: 'manage_settings',
      async handler(request) {
        const s = await rt.settings(request.siteId);
        const events = await store.count(request.siteId, { publishedOnly: false });
        const published = await store.count(request.siteId, {});
        return { body: { events, published, types: s.eventTypes } };
      },
    });
    ctx.routes.api({
      method: 'POST',
      path: '/rebuild',
      capability: 'manage_settings',
      timeout: 'job',
      async handler(request) {
        const events = await rebuild(ctx, rt, request.siteId);
        const s = await rt.settings(request.siteId);
        await ctx.cache.invalidate(
          request.siteId,
          s.eventTypes.map((t) => `type:${t}`),
        );
        return { body: { events } };
      },
    });

    ctx.ai?.addContext({
      title: 'DarCalend (events)',
      markdown: () =>
        'Events keep their dates in the `darcalend` fields (startDate YYYY-MM-DD, startTime HH:MM, endDate, endTime, allDay, venue, organizer: entry ids). Show them with the blocks darcalend/date-badge, darcalend/details, darcalend/list (when: upcoming|past|all, limit) and darcalend/calendar; never write event dates as plain text.',
    });
  },

  async onActivate(site, ctx) {
    // Events already on the site (e.g. imported before) get their row.
    try {
      await rebuild(ctx, runtimeOf(ctx), site.id);
    } catch (error) {
      ctx.log.warn('DarCalend: the events could not be read yet; use Rebuild in its settings.', {
        error: String(error),
      });
    }
  },
});
