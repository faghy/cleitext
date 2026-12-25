/**
 * Event dates: what the `darcalend` fields hold, read safely, checked and
 * written for people. Dates and times are the event's wall time (the site's
 * time zone), never converted: «20:00 in Rome» stays 20:00 whoever reads it.
 */

/** The values of the `darcalend` field group, as stored with the entry. */
export interface EventFields {
  startDate?: string | null;
  startTime?: string | null;
  endDate?: string | null;
  endTime?: string | null;
  allDay?: boolean | null;
  venue?: string | null;
  organizer?: string | null;
}

/**
 * An event's dates: `start` and `end` as `YYYY-MM-DDTHH:MM` wall time.
 * All-day events start at 00:00 and, when they last more days, end at 23:59
 * of their last day. `end` is null when none was given (or it is the start).
 */
export interface EventDates {
  start: string;
  end: string | null;
  allDay: boolean;
}

export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** A real calendar date (`2026-02-30` is not). */
export function validDate(value: unknown): value is string {
  const m = DATE_RE.exec(str(value));
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1;
}

function time(value: unknown): string | null {
  const m = TIME_RE.exec(str(value));
  return m ? `${m[1]}:${m[2]}` : null;
}

/** The group's values, whatever was stored. */
export function eventFields(value: unknown): EventFields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as EventFields) : {};
}

/**
 * The dates of an entry's `darcalend` values, or null when it has no start
 * date: such an entry is no event, and shows no badge and no details.
 * A start without a time is an all-day event.
 */
export function datesOf(value: unknown): EventDates | null {
  const f = eventFields(value);
  if (!validDate(f.startDate)) return null;
  const startDate = str(f.startDate);
  const startTime = time(f.startTime);
  const allDay = f.allDay === true || !startTime;
  const endDate = validDate(f.endDate) ? str(f.endDate) : null;
  if (allDay) {
    const end = endDate && endDate > startDate ? `${endDate}T23:59` : null;
    return { start: `${startDate}T00:00`, end, allDay: true };
  }
  const endTime = time(f.endTime);
  const start = `${startDate}T${startTime}`;
  let end: string | null = null;
  if (endDate && endDate !== startDate) end = `${endDate}T${endTime ?? '23:59'}`;
  else if (endTime) end = `${startDate}T${endTime}`;
  return { start, end: end === start ? null : end, allDay: false };
}

/** What is wrong with the dates typed in the editor (no message: see `problemText`). */
export type DateProblem = {
  path: 'startDate' | 'endDate' | 'endTime';
  problem: 'no-start' | 'end-before-start';
};

export function dateProblems(value: unknown): DateProblem[] {
  const f = eventFields(value);
  const hasStart = Boolean(str(f.startDate));
  if (!hasStart) {
    return str(f.endDate) || str(f.endTime) || str(f.startTime)
      ? [{ path: 'startDate', problem: 'no-start' }]
      : [];
  }
  const dates = datesOf(f);
  if (!dates) return [];
  const startDate = str(f.startDate);
  const endDate = validDate(f.endDate) ? str(f.endDate) : null;
  if (endDate && endDate < startDate) return [{ path: 'endDate', problem: 'end-before-start' }];
  if (!dates.allDay && (!endDate || endDate === startDate)) {
    const endTime = time(f.endTime);
    if (endTime && `${startDate}T${endTime}` < dates.start)
      return [{ path: 'endTime', problem: 'end-before-start' }];
  }
  return [];
}

export function problemText(problem: DateProblem['problem'], locale: string): string {
  const it = locale.startsWith('it');
  if (problem === 'no-start')
    return it ? 'Indica anche la data di inizio.' : 'Set the start date too.';
  return it ? 'La fine non può venire prima dell’inizio.' : 'The end cannot come before the start.';
}

// ---- Time zones ---------------------------------------------------------------------

function zoneParts(ms: number, timeZone: string): number[] {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return zoneParts(ms, 'UTC');
  }
  const parts: Record<string, number> = {};
  for (const p of format.formatToParts(new Date(ms))) parts[p.type] = Number(p.value);
  return [
    parts.year ?? 1970,
    parts.month ?? 1,
    parts.day ?? 1,
    (parts.hour ?? 0) % 24,
    parts.minute ?? 0,
    parts.second ?? 0,
  ];
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** The wall time now in a time zone, `YYYY-MM-DDTHH:MM`. */
export function wallNow(timeZone: string, now: Date = new Date()): string {
  const [y, mo, d, h, mi] = zoneParts(now.getTime(), timeZone);
  return `${pad(y!, 4)}-${pad(mo!)}-${pad(d!)}T${pad(h!)}:${pad(mi!)}`;
}

function wallMs(wall: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(wall);
  if (!m) return NaN;
  return Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4] ?? 0),
    Number(m[5] ?? 0),
  );
}

/** The instant of a wall time in a time zone (ms since 1970). */
export function wallToUtc(wall: string, timeZone: string): number {
  const guess = wallMs(wall);
  const offsetAt = (ms: number) => {
    const [y, mo, d, h, mi, s] = zoneParts(ms, timeZone);
    return Date.UTC(y!, mo! - 1, d!, h!, mi!, s!) - ms;
  };
  const first = guess - offsetAt(guess);
  return guess - offsetAt(first);
}

/** A wall time with its offset, `2026-04-10T20:00:00+02:00`, for structured data. */
export function wallWithOffset(wall: string, timeZone: string): string {
  const utc = wallToUtc(wall, timeZone);
  const minutes = Math.round((wallMs(wall) - utc) / 60_000);
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${wall.slice(0, 16)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

// ---- Words --------------------------------------------------------------------------

const MONTHS_SHORT: Record<string, string[]> = {
  it: ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'],
  en: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
};
const MONTHS_LONG: Record<string, string[]> = {
  it: [
    'gennaio',
    'febbraio',
    'marzo',
    'aprile',
    'maggio',
    'giugno',
    'luglio',
    'agosto',
    'settembre',
    'ottobre',
    'novembre',
    'dicembre',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
};
/** Sunday first. */
const WEEKDAYS_SHORT: Record<string, string[]> = {
  it: ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};
const WEEKDAYS_LONG: Record<string, string[]> = {
  it: ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

/** `it-IT` → `it`; languages other than Italian and English get Intl's words. */
export const lang = (locale: string): string => locale.toLowerCase().split(/[-_]/)[0] ?? 'en';

function intlWord(locale: string, ms: number, options: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(ms));
  } catch {
    return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(new Date(ms));
  }
}

/** Month 1–12 as on a calendar badge: `APR`, `MAG`. */
export function monthShort(locale: string, month: number): string {
  const table = MONTHS_SHORT[lang(locale)];
  if (table) return table[month - 1] ?? '';
  return intlWord(locale, Date.UTC(2026, month - 1, 15), { month: 'short' })
    .replace(/\.$/, '')
    .toLocaleUpperCase(locale);
}

export function monthLong(locale: string, month: number): string {
  return (
    MONTHS_LONG[lang(locale)]?.[month - 1] ??
    intlWord(locale, Date.UTC(2026, month - 1, 15), { month: 'long' })
  );
}

/** Weekday 0 (Sunday) – 6, short. */
export function weekdayShort(locale: string, weekday: number): string {
  return (
    WEEKDAYS_SHORT[lang(locale)]?.[weekday] ??
    intlWord(locale, Date.UTC(2026, 1, 1 + weekday), { weekday: 'short' })
  );
}

export function weekdayLong(locale: string, weekday: number): string {
  return (
    WEEKDAYS_LONG[lang(locale)]?.[weekday] ??
    intlWord(locale, Date.UTC(2026, 1, 1 + weekday), { weekday: 'long' })
  );
}

export interface DayParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
}

export function dayParts(wall: string): DayParts {
  const ms = wallMs(wall);
  const d = new Date(ms);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: d.getUTCDay(),
  };
}

export type TimeFormat = '24' | '12';

/** The clock a language reads: 12 hours in English, 24 elsewhere, unless the setting says. */
export function timeFormatFor(locale: string, setting: string | undefined): TimeFormat {
  if (setting === '12' || setting === '24') return setting;
  return lang(locale) === 'en' ? '12' : '24';
}

/** `20:00`, or `8:00 PM`. */
export function timeText(wall: string, format: TimeFormat): string {
  const hh = Number(wall.slice(11, 13));
  const mm = wall.slice(14, 16);
  if (format === '24') return `${pad(hh)}:${mm}`;
  return `${hh % 12 || 12}:${mm} ${hh < 12 ? 'AM' : 'PM'}`;
}

/** `sabato 11 aprile 2026`, `Saturday, April 11, 2026`. */
export function longDate(locale: string, wall: string): string {
  const p = dayParts(wall);
  switch (lang(locale)) {
    case 'it':
      return `${weekdayLong(locale, p.weekday)} ${p.day} ${monthLong(locale, p.month)} ${p.year}`;
    case 'en':
      return `${weekdayLong(locale, p.weekday)}, ${monthLong(locale, p.month)} ${p.day}, ${p.year}`;
    default:
      return intlWord(locale, wallMs(wall), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
  }
}

/** `11 apr 2026` / `Apr 11, 2026`, for cards. */
export function shortDate(locale: string, wall: string): string {
  const p = dayParts(wall);
  const month = monthShort(locale, p.month);
  const nice =
    lang(locale) === 'en' ? month[0] + month.slice(1).toLowerCase() : month.toLowerCase();
  return lang(locale) === 'en' ? `${nice} ${p.day}, ${p.year}` : `${p.day} ${nice} ${p.year}`;
}

const WORDS = {
  it: { allDay: 'Tutto il giorno' },
  en: { allDay: 'All day' },
};

export function allDayText(locale: string): string {
  return (lang(locale) === 'it' ? WORDS.it : WORDS.en).allDay;
}

const sameDay = (a: string, b: string) => a.slice(0, 10) === b.slice(0, 10);

/**
 * The dates in words, for the details box: «sabato 11 aprile 2026, 20:00 –
 * 23:00», «Saturday, April 11, 2026 – Monday, April 13, 2026».
 */
export function rangeText(
  dates: EventDates,
  locale: string,
  format: TimeFormat,
  style: 'long' | 'short' = 'long',
): string {
  const day = (wall: string) =>
    style === 'long' ? longDate(locale, wall) : shortDate(locale, wall);
  const { start, end, allDay } = dates;
  if (allDay) {
    if (!end || sameDay(start, end)) return day(start);
    return `${day(start)} – ${day(end)}`;
  }
  if (!end) return `${day(start)}, ${timeText(start, format)}`;
  if (sameDay(start, end))
    return `${day(start)}, ${timeText(start, format)} – ${timeText(end, format)}`;
  return `${day(start)}, ${timeText(start, format)} – ${day(end)}, ${timeText(end, format)}`;
}

/** What a calendar badge shows. */
export interface BadgeParts {
  month: string;
  day: string;
  weekday: string;
  year: string;
  time: string;
  multiDay: boolean;
}

export function badgeParts(dates: EventDates, locale: string, format: TimeFormat): BadgeParts {
  const s = dayParts(dates.start);
  const multiDay = Boolean(dates.end && !sameDay(dates.start, dates.end));
  let month = monthShort(locale, s.month);
  let day = String(s.day);
  if (multiDay && dates.end) {
    const e = dayParts(dates.end);
    if (e.month !== s.month || e.year !== s.year) month = `${month}–${monthShort(locale, e.month)}`;
    day = `${s.day}–${e.day}`;
  }
  const time = dates.allDay
    ? multiDay
      ? ''
      : allDayText(locale)
    : dates.end && !multiDay
      ? `${timeText(dates.start, format)}–${timeText(dates.end, format)}`
      : timeText(dates.start, format);
  const e = dates.end ? dayParts(dates.end) : s;
  const year = multiDay && e.year !== s.year ? `${s.year}–${e.year}` : String(s.year);
  return { month, day, weekday: weekdayShort(locale, s.weekday), year, time, multiDay };
}

/** `2026-04-10T20:00` → `2026-04-10 20:00:00`, for the table. */
export const toSql = (wall: string): string => `${wall.slice(0, 10)} ${wall.slice(11, 16)}:00`;

/** A value of the table back to wall time. */
export function fromSql(value: string | Date | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 16);
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(value);
  return m ? `${m[1]}T${m[2]}` : null;
}

/** The day after a `YYYY-MM-DD`. */
export function nextDay(ymd: string): string {
  const d = new Date(wallMs(ymd) + 86_400_000);
  return d.toISOString().slice(0, 10);
}
