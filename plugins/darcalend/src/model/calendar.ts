/** The month calendar: which month, its weeks, and the events of each day. */
import { lang, monthLong, nextDay, weekdayShort, type EventDates } from './dates';

export interface Month {
  year: number;
  month: number;
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** `?dc_month=2026-04`, or the month of `today` (`YYYY-MM-DD…`). */
export function parseMonth(param: unknown, today: string): Month {
  const m = typeof param === 'string' ? /^(\d{4})-(\d{2})$/.exec(param.trim()) : null;
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (year >= 1900 && year <= 2200 && month >= 1 && month <= 12) return { year, month };
  }
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}

export const monthParam = ({ year, month }: Month): string => `${pad(year, 4)}-${pad(month)}`;

export function shiftMonth({ year, month }: Month, delta: number): Month {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** 0: weeks start on Sunday (English), 1: on Monday (Italian and most of Europe). */
export function weekStartFor(locale: string, setting?: string): 0 | 1 {
  if (setting === 'sunday') return 0;
  if (setting === 'monday') return 1;
  const l = locale.toLowerCase();
  return l === 'en' || l === 'en-us' || l === 'en-ca' || lang(l) === 'ja' || l === 'pt-br' ? 0 : 1;
}

/** Short day names in the order of the grid's columns. */
export function weekdayHeaders(locale: string, weekStart: 0 | 1): string[] {
  return Array.from({ length: 7 }, (_, i) => weekdayShort(locale, (i + weekStart) % 7));
}

/** `Aprile 2026`, `April 2026`. */
export function monthTitle(locale: string, { year, month }: Month): string {
  const name = monthLong(locale, month);
  return `${name.charAt(0).toLocaleUpperCase(locale)}${name.slice(1)} ${year}`;
}

export interface DayCell {
  /** `YYYY-MM-DD`. */
  date: string;
  day: number;
  inMonth: boolean;
}

export interface MonthGrid {
  weeks: DayCell[][];
  /** First and last day shown (other months' days at the edges included). */
  from: string;
  to: string;
}

/** The weeks of a month, whole weeks from the first column's weekday. */
export function monthGrid({ year, month }: Month, weekStart: 0 | 1): MonthGrid {
  const first = Date.UTC(year, month - 1, 1);
  const lead = (new Date(first).getUTCDay() - weekStart + 7) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  const weeks: DayCell[][] = [];
  for (let i = 0; i < cells; i++) {
    const d = new Date(first + (i - lead) * 86_400_000);
    const cell: DayCell = {
      date: d.toISOString().slice(0, 10),
      day: d.getUTCDate(),
      inMonth: d.getUTCMonth() === month - 1,
    };
    if (i % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1]!.push(cell);
  }
  return {
    weeks,
    from: weeks[0]![0]!.date,
    to: weeks[weeks.length - 1]![6]!.date,
  };
}

/** Events by day (`YYYY-MM-DD`), an event of several days on each of them within `from`–`to`. */
export function eventsByDay<T extends { dates: EventDates }>(
  events: T[],
  from: string,
  to: string,
): Map<string, T[]> {
  const days = new Map<string, T[]>();
  for (const event of events) {
    const first = event.dates.start.slice(0, 10);
    const last = (event.dates.end ?? event.dates.start).slice(0, 10);
    let day = first < from ? from : first;
    const end = last > to ? to : last;
    for (let guard = 0; day <= end && guard < 400; guard++) {
      const list = days.get(day) ?? [];
      list.push(event);
      days.set(day, list);
      day = nextDay(day);
    }
  }
  for (const list of days.values()) list.sort((a, b) => a.dates.start.localeCompare(b.dates.start));
  return days;
}
