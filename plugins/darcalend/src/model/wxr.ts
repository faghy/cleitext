/**
 * The Events Calendar's data in a WordPress export (`import.wxrMeta`): the
 * dates, venue and organizer of each event (`tribe_events`), the address of
 * each venue (`tribe_venue`) and the contacts of each organizer
 * (`tribe_organizer`), as DarCalend's fields.
 *
 * Pure and idempotent: the same export always gives the same values, so the
 * core can run it again on entries imported before to refresh their fields.
 */
import type { WxrMetaItem, WxrMetaResult } from '@cleitext/plugin-sdk';
import { EVENT_GROUP, ORGANIZER_GROUP, VENUE_GROUP } from '../config';
import { validDate } from './dates';

export const TEC_EVENT = 'tribe_events';
export const TEC_VENUE = 'tribe_venue';
export const TEC_ORGANIZER = 'tribe_organizer';

/** `2026-04-10 20:00:00` → date and time. */
function split(value: string | undefined): { date: string; time: string } | null {
  const m = /^\s*(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(value ?? '');
  if (!m || !validDate(m[1])) return null;
  return { date: m[1]!, time: m[2] ? `${m[2]}:${m[3]}` : '' };
}

const text = (value: string | undefined, max = 300): string =>
  (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const yes = (value: string | undefined): boolean =>
  ['yes', '1', 'true', 'on'].includes((value ?? '').trim().toLowerCase());

/** A post id of the meta (`12`), when it is one. */
function postId(value: string | undefined): number | null {
  const n = Number((value ?? '').trim());
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** DarCalend's values of an event, or null when it has no start date. */
export function eventValues(meta: Record<string, string>): Record<string, unknown> | null {
  const start = split(meta._EventStartDate);
  if (!start) return null;
  const end = split(meta._EventEndDate);
  const allDay = yes(meta._EventAllDay) || !start.time;
  const values: Record<string, unknown> = {
    startDate: start.date,
    startTime: allDay ? null : start.time,
    endDate: end && end.date !== start.date ? end.date : null,
    endTime:
      !allDay && end?.time && !(end.date === start.date && end.time === start.time)
        ? end.time
        : null,
    allDay,
    venue: null,
    organizer: null,
  };
  // The end date of an event on one day is the start's.
  if (!allDay && values.endTime && !values.endDate) values.endDate = start.date;
  const venue = postId(meta._EventVenueID);
  const organizer = postId(meta._EventOrganizerID);
  if (venue) values.venue = { $entry: `post:${venue}` };
  if (organizer) values.organizer = { $entry: `post:${organizer}` };
  return values;
}

/** Empty texts as null: an optional field without a value. */
function orNull(values: Record<string, string>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(values)) out[key] = value || null;
  return out;
}

/**
 * A value of a menu left unchosen, as The Events Calendar saves it
 * («Select a State:», «Seleziona uno Stato:»): no value (1.0.1).
 */
export function realValue(value: string): string {
  const v = value.trim();
  return v.endsWith(':') ||
    /^(select|seleziona|scegli|choose|sélectionnez|selecciona|wählen|kies)\b/i.test(v)
    ? ''
    : v;
}

export function venueValues(meta: Record<string, string>): Record<string, string | null> {
  const province = realValue(
    text(meta._VenueStateProvince || meta._VenueProvince || meta._VenueState, 100),
  );
  return orNull({
    address: text(meta._VenueAddress),
    city: text(meta._VenueCity, 120),
    postalCode: text(meta._VenueZip, 20),
    province,
    country: realValue(text(meta._VenueCountry, 100)),
    phone: text(meta._VenuePhone, 60),
    website: /^https?:\/\//i.test(text(meta._VenueURL)) ? text(meta._VenueURL, 500) : '',
    mapUrl: '',
  });
}

export function organizerValues(meta: Record<string, string>): Record<string, string | null> {
  const email = text(meta._OrganizerEmail, 200);
  const website = text(meta._OrganizerWebsite, 500);
  return orNull({
    phone: text(meta._OrganizerPhone, 60),
    email: /^[^\s@]+@[^\s@]+$/.test(email) ? email : '',
    website: /^https?:\/\//i.test(website) ? website : '',
  });
}

/** Adds the values of The Events Calendar's items to an `import.wxrMeta` result. */
export function addTecValues(result: WxrMetaResult, items: WxrMetaItem[]): WxrMetaResult {
  let entries: WxrMetaResult['entries'] | null = null;
  const set = (ref: string, group: string, values: Record<string, unknown>) => {
    entries ??= { ...result.entries };
    entries[ref] = { ...(result.entries[ref] ?? {}), [group]: values };
  };
  for (const item of items) {
    if (!item.imported) continue;
    if (item.type === TEC_EVENT) {
      const values = eventValues(item.meta);
      if (values) set(item.ref, EVENT_GROUP, values);
    } else if (item.type === TEC_VENUE) set(item.ref, VENUE_GROUP, venueValues(item.meta));
    else if (item.type === TEC_ORGANIZER)
      set(item.ref, ORGANIZER_GROUP, organizerValues(item.meta));
  }
  return entries ? { ...result, entries } : result;
}
