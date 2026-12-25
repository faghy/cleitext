/**
 * «Add to calendar»: the iCalendar file (RFC 5545) and the Google Calendar
 * link of an event, and its schema.org data for search engines.
 */
import { nextDay, wallToUtc, wallWithOffset, type EventDates } from './dates';

export interface Place {
  name: string;
  address: string;
  city: string;
  postalCode: string;
  province: string;
  country: string;
  url?: string;
  mapUrl?: string;
}

export interface Organizer {
  name: string;
  phone: string;
  email: string;
  website: string;
  url?: string;
}

export interface EventInfo {
  id: string;
  title: string;
  /** Absolute address of the event's page. */
  url: string;
  description?: string;
  image?: string;
  dates: EventDates;
  place?: Place | null;
  organizer?: Organizer | null;
}

/** One line of the address: «Via Roma 1, 17100 Savona SV, Italia». */
export function placeLine(place: Place): string {
  const town = [place.postalCode, place.city, place.province].filter(Boolean).join(' ');
  return [place.address, town, place.country].filter(Boolean).join(', ');
}

/** The map link: the venue's own, or a search of its address. */
export function mapLink(place: Place): string {
  if (place.mapUrl && /^https?:\/\//i.test(place.mapUrl)) return place.mapUrl;
  const query = [place.name, placeLine(place)].filter(Boolean).join(', ');
  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : '';
}

const compact = (wall: string) => wall.replace(/[-:]/g, '').slice(0, 13) + '00';
const utcStamp = (ms: number) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const ymd = (wall: string) => wall.slice(0, 10).replace(/-/g, '');

/** The end to give calendars: an hour after a start without end. */
function endOf(dates: EventDates): string {
  if (dates.end) return dates.end;
  const ms = Date.parse(`${dates.start}:00Z`) + 3_600_000;
  return new Date(ms).toISOString().slice(0, 16);
}

/** Google Calendar's «Add event» page, in the site's time zone. */
export function googleLink(event: EventInfo, timeZone: string): string {
  const { dates } = event;
  const span = dates.allDay
    ? `${ymd(dates.start)}/${ymd(nextDay((dates.end ?? dates.start).slice(0, 10)))}`
    : `${compact(dates.start)}/${compact(endOf(dates))}`;
  const params = new URLSearchParams({ action: 'TEMPLATE', text: event.title, dates: span });
  if (!dates.allDay) params.set('ctz', timeZone);
  const details = [event.description, event.url].filter(Boolean).join('\n\n');
  if (details) params.set('details', details.slice(0, 1000));
  if (event.place)
    params.set('location', [event.place.name, placeLine(event.place)].filter(Boolean).join(', '));
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function icsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Lines of at most 75 octets, continued with a space. */
function fold(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (bytes + size > (out.length ? 74 : 75)) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}

/** The calendar file of one event; times in UTC, all-day events as dates. */
export function buildIcs(
  event: EventInfo,
  timeZone: string,
  host: string,
  now = Date.now(),
): string {
  const { dates } = event;
  const when = dates.allDay
    ? [
        `DTSTART;VALUE=DATE:${ymd(dates.start)}`,
        `DTEND;VALUE=DATE:${ymd(nextDay((dates.end ?? dates.start).slice(0, 10)))}`,
      ]
    : [
        `DTSTART:${utcStamp(wallToUtc(dates.start, timeZone))}`,
        `DTEND:${utcStamp(wallToUtc(endOf(dates), timeZone))}`,
      ];
  const location = event.place
    ? [event.place.name, placeLine(event.place)].filter(Boolean).join(', ')
    : '';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cleitext//DarCalend//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@${host || 'darcalend'}`,
    `DTSTAMP:${utcStamp(now)}`,
    ...when,
    `SUMMARY:${icsText(event.title)}`,
    ...(event.description ? [`DESCRIPTION:${icsText(event.description)}`] : []),
    ...(location ? [`LOCATION:${icsText(location)}`] : []),
    ...(event.url ? [`URL:${event.url}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** schema.org `Event`, for search engines. */
export function eventJsonLd(event: EventInfo, timeZone: string): Record<string, unknown> {
  const { dates } = event;
  const at = (wall: string) => (dates.allDay ? wall.slice(0, 10) : wallWithOffset(wall, timeZone));
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    url: event.url,
    startDate: at(dates.start),
    eventStatus: 'https://schema.org/EventScheduled',
  };
  if (dates.end) data.endDate = at(dates.end);
  if (event.description) data.description = event.description;
  if (event.image) data.image = [event.image];
  if (event.place) {
    data.eventAttendanceMode = 'https://schema.org/OfflineEventAttendanceMode';
    data.location = {
      '@type': 'Place',
      name: event.place.name,
      ...(event.place.url ? { url: event.place.url } : {}),
      address: {
        '@type': 'PostalAddress',
        ...(event.place.address ? { streetAddress: event.place.address } : {}),
        ...(event.place.city ? { addressLocality: event.place.city } : {}),
        ...(event.place.province ? { addressRegion: event.place.province } : {}),
        ...(event.place.postalCode ? { postalCode: event.place.postalCode } : {}),
        ...(event.place.country ? { addressCountry: event.place.country } : {}),
      },
    };
  }
  if (event.organizer) {
    data.organizer = {
      '@type': 'Organization',
      name: event.organizer.name,
      ...(event.organizer.website || event.organizer.url
        ? { url: event.organizer.website || event.organizer.url }
        : {}),
      ...(event.organizer.email ? { email: event.organizer.email } : {}),
      ...(event.organizer.phone ? { telephone: event.organizer.phone } : {}),
    };
  }
  return data;
}
