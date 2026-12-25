/**
 * What visitors see: the calendar badge, the event's details, the list of
 * events and the month calendar. Server-rendered, no script; class names
 * start with `dc-` and the look comes from `public/darcalend.css`.
 */
import type { CSSProperties, ReactNode } from 'react';
import { eventsByDay, monthTitle, weekdayHeaders, type MonthGrid } from './model/calendar';
import {
  allDayText,
  badgeParts,
  dayParts,
  lang,
  monthShort,
  rangeText,
  timeText,
  weekdayShort,
  type EventDates,
  type TimeFormat,
} from './model/dates';
import { mapLink, placeLine, type Organizer, type Place } from './model/links';

const WORDS = {
  en: {
    when: 'When',
    where: 'Where',
    organizer: 'Organizer',
    map: 'Map',
    addToCalendar: 'Add to calendar',
    google: 'Google Calendar',
    noUpcoming: 'No upcoming events.',
    noPast: 'No past events.',
    noEvents: 'No events.',
    noEventsMonth: 'No events this month.',
    previousMonth: 'Previous month',
    nextMonth: 'Next month',
    newer: 'Newer events',
    older: 'Older events',
    previous: 'Previous',
    next: 'Next',
    events: 'Events',
  },
  it: {
    when: 'Quando',
    where: 'Dove',
    organizer: 'Organizzatore',
    map: 'Mappa',
    addToCalendar: 'Aggiungi al calendario',
    google: 'Google Calendar',
    noUpcoming: 'Nessun evento in programma.',
    noPast: 'Nessun evento passato.',
    noEvents: 'Nessun evento.',
    noEventsMonth: 'Nessun evento questo mese.',
    previousMonth: 'Mese precedente',
    nextMonth: 'Mese successivo',
    newer: 'Eventi più recenti',
    older: 'Eventi precedenti',
    previous: 'Precedenti',
    next: 'Successivi',
    events: 'Eventi',
  },
};

export type Words = (typeof WORDS)['en'];
export const words = (locale: string): Words => (lang(locale) === 'it' ? WORDS.it : WORDS.en);

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const color = (value: unknown): string | undefined =>
  typeof value === 'string' && COLOR_RE.test(value) ? value : undefined;

export interface BadgeStyle {
  accent?: string;
  background?: string;
  textColor?: string;
  size?: string;
  align?: string;
}

/** CSS variables of a badge's colors (only valid colors get through). */
export function badgeVars(style: BadgeStyle): CSSProperties {
  const vars: Record<string, string> = {};
  const accent = color(style.accent);
  const background = color(style.background);
  const text = color(style.textColor);
  if (accent) vars['--dc-accent'] = accent;
  if (background) vars['--dc-bg'] = background;
  if (text) vars['--dc-text'] = text;
  return vars as CSSProperties;
}

const sizeOf = (value: unknown) => (value === 's' || value === 'l' ? value : 'm');
const alignOf = (value: unknown) => (value === 'center' || value === 'right' ? value : 'left');

export interface BadgeProps {
  dates: EventDates | null;
  locale: string;
  format: TimeFormat;
  showWeekday?: boolean;
  /** The year under the day (1.0.1), e.g. for lists that go back years. */
  showYear?: boolean;
  showTime?: boolean;
  style?: BadgeStyle;
}

/** The calendar-style square; nothing at all for an entry without dates. */
export function Badge({
  dates,
  locale,
  format,
  showWeekday,
  showYear,
  showTime,
  style = {},
}: BadgeProps) {
  if (!dates) return null;
  const parts = badgeParts(dates, locale, format);
  const size = sizeOf(style.size);
  return (
    <time
      className={`dc-badge dc-badge--${size}${parts.multiDay ? ' dc-badge--range' : ''}`}
      dateTime={dates.allDay ? dates.start.slice(0, 10) : dates.start}
      style={badgeVars(style)}
    >
      <span className="dc-badge__month">{parts.month}</span>
      <span className="dc-badge__day">{parts.day}</span>
      {showWeekday && !parts.multiDay ? (
        <span className="dc-badge__weekday">{parts.weekday}</span>
      ) : null}
      {showYear ? <span className="dc-badge__year">{parts.year}</span> : null}
      {showTime && parts.time ? <span className="dc-badge__time">{parts.time}</span> : null}
    </time>
  );
}

export function BadgeBlock(props: BadgeProps) {
  if (!props.dates) return null;
  return (
    <div className={`dc-align dc-align--${alignOf(props.style?.align)}`}>
      <Badge {...props} />
    </div>
  );
}

export interface DetailsData {
  dates: EventDates;
  place: Place | null;
  organizer: Organizer | null;
  icsUrl: string;
  googleUrl: string;
}

export interface DetailsOptions {
  badge: boolean;
  calendarLinks: boolean;
  style?: BadgeStyle;
}

function Sep() {
  return (
    <span className="dc-sep" aria-hidden="true">
      {' '}
      ·{' '}
    </span>
  );
}

function join(parts: ReactNode[]): ReactNode[] {
  const out: ReactNode[] = [];
  parts.forEach((part, i) => {
    if (i) out.push(<Sep key={`s${i}`} />);
    out.push(part);
  });
  return out;
}

/** Date and time, venue, organizer and «Add to calendar». */
export function Details({
  data,
  locale,
  format,
  options,
}: {
  data: DetailsData;
  locale: string;
  format: TimeFormat;
  options: DetailsOptions;
}) {
  const w = words(locale);
  const { dates, place, organizer } = data;
  const range = rangeText(dates, locale, format);
  const map = place ? mapLink(place) : '';
  const contacts: ReactNode[] = [];
  if (organizer?.phone)
    contacts.push(
      <a key="p" href={`tel:${organizer.phone.replace(/[^\d+]/g, '')}`}>
        {organizer.phone}
      </a>,
    );
  if (organizer?.email)
    contacts.push(
      <a key="e" href={`mailto:${organizer.email}`}>
        {organizer.email}
      </a>,
    );
  if (organizer?.website)
    contacts.push(
      <a key="w" href={organizer.website} rel="noopener">
        {organizer.website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
      </a>,
    );
  return (
    <div className="dc-details" style={badgeVars(options.style ?? {})}>
      {options.badge ? (
        <Badge dates={dates} locale={locale} format={format} showWeekday showTime={false} />
      ) : null}
      <dl className="dc-details__list">
        <div className="dc-details__row">
          <dt>{w.when}</dt>
          <dd>
            {range}
            {dates.allDay ? (
              <>
                <Sep />
                {allDayText(locale)}
              </>
            ) : null}
          </dd>
        </div>
        {place ? (
          <div className="dc-details__row">
            <dt>{w.where}</dt>
            <dd>
              {place.url ? <a href={place.url}>{place.name}</a> : <strong>{place.name}</strong>}
              {placeLine(place) ? (
                <>
                  <br />
                  <span className="dc-details__address">{placeLine(place)}</span>
                </>
              ) : null}
              {map ? (
                <>
                  <Sep />
                  <a href={map} rel="noopener" target="_blank">
                    {w.map}
                  </a>
                </>
              ) : null}
            </dd>
          </div>
        ) : null}
        {organizer ? (
          <div className="dc-details__row">
            <dt>{w.organizer}</dt>
            <dd>
              {organizer.url ? (
                <a href={organizer.url}>{organizer.name}</a>
              ) : (
                <strong>{organizer.name}</strong>
              )}
              {contacts.length ? (
                <>
                  <br />
                  {join(contacts)}
                </>
              ) : null}
            </dd>
          </div>
        ) : null}
        {options.calendarLinks ? (
          <div className="dc-details__row dc-details__add">
            <dt className="dc-sr">{w.addToCalendar}</dt>
            <dd>
              <a href={data.icsUrl} download className="dc-button">
                {w.addToCalendar}
              </a>{' '}
              <a href={data.googleUrl} rel="noopener" target="_blank" className="dc-button">
                {w.google}
              </a>
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

export interface ListItem {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  image: { url: string; alt: string; width: number | null; height: number | null } | null;
  dates: EventDates;
  placeName: string;
}

export interface ListOptions {
  showExcerpt: boolean;
  showImage: boolean;
  emptyText: string;
  when: 'upcoming' | 'past' | 'all';
  style?: BadgeStyle;
}

export interface Pager {
  prevUrl: string | null;
  nextUrl: string | null;
}

export function EventList({
  items,
  locale,
  format,
  options,
  pager,
}: {
  items: ListItem[];
  locale: string;
  format: TimeFormat;
  options: ListOptions;
  pager: Pager;
}) {
  const w = words(locale);
  if (!items.length) {
    const fallback =
      options.when === 'past' ? w.noPast : options.when === 'all' ? w.noEvents : w.noUpcoming;
    return <p className="dc-empty">{options.emptyText || fallback}</p>;
  }
  return (
    <div className="dc-list" style={badgeVars(options.style ?? {})}>
      <ul className="dc-list__items">
        {items.map((item) => (
          <li key={item.id} className="dc-card">
            <Badge dates={item.dates} locale={locale} format={format} style={options.style} />
            <div className="dc-card__body">
              <h3 className="dc-card__title">
                <a href={item.url}>{item.title}</a>
              </h3>
              <p className="dc-card__when">
                {rangeText(item.dates, locale, format, 'short')}
                {item.placeName ? (
                  <>
                    <Sep />
                    {item.placeName}
                  </>
                ) : null}
              </p>
              {options.showExcerpt && item.excerpt ? (
                <p className="dc-card__excerpt">{item.excerpt}</p>
              ) : null}
            </div>
            {options.showImage && item.image ? (
              <a href={item.url} className="dc-card__image" tabIndex={-1} aria-hidden="true">
                <img
                  src={item.image.url}
                  alt={item.image.alt}
                  loading="lazy"
                  {...(item.image.width ? { width: item.image.width } : {})}
                  {...(item.image.height ? { height: item.image.height } : {})}
                />
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      {pager.prevUrl || pager.nextUrl ? (
        <nav className="dc-pager" aria-label={w.events}>
          {pager.prevUrl ? (
            <a href={pager.prevUrl} rel="prev">
              ← {w.previous}
            </a>
          ) : (
            <span />
          )}
          {pager.nextUrl ? (
            <a href={pager.nextUrl} rel="next">
              {w.next} →
            </a>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

export interface CalendarItem {
  id: string;
  title: string;
  url: string;
  dates: EventDates;
}

export interface CalendarData {
  month: { year: number; month: number };
  grid: MonthGrid;
  items: CalendarItem[];
  weekStart: 0 | 1;
  prevUrl: string;
  nextUrl: string;
  today: string;
}

function CellEvent({ item, day, format }: { item: CalendarItem; day: string; format: TimeFormat }) {
  const starts = item.dates.start.slice(0, 10) === day;
  return (
    <li>
      <a href={item.url} className="dc-cal__event">
        {!item.dates.allDay && starts ? (
          <span className="dc-cal__time">{timeText(item.dates.start, format)} </span>
        ) : null}
        {item.title}
      </a>
    </li>
  );
}

/** The month grid, with a list of the days with events for narrow screens. */
export function MonthCalendar({
  data,
  locale,
  format,
}: {
  data: CalendarData;
  locale: string;
  format: TimeFormat;
}) {
  const w = words(locale);
  const { grid } = data;
  const byDay = eventsByDay(data.items, grid.from, grid.to);
  const title = monthTitle(locale, data.month);
  const days = [...byDay.keys()]
    .filter(
      (d) =>
        Number(d.slice(5, 7)) === data.month.month && Number(d.slice(0, 4)) === data.month.year,
    )
    .sort();
  return (
    <div className="dc-cal">
      <div className="dc-cal__head">
        <a className="dc-cal__nav" href={data.prevUrl} rel="nofollow" aria-label={w.previousMonth}>
          ‹
        </a>
        <h2 className="dc-cal__title">{title}</h2>
        <a className="dc-cal__nav" href={data.nextUrl} rel="nofollow" aria-label={w.nextMonth}>
          ›
        </a>
      </div>
      <table className="dc-cal__grid">
        <caption className="dc-sr">{title}</caption>
        <thead>
          <tr>
            {weekdayHeaders(locale, data.weekStart).map((name, i) => (
              <th key={i} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.weeks.map((week) => (
            <tr key={week[0]!.date}>
              {week.map((cell) => {
                const list = byDay.get(cell.date) ?? [];
                const classes = ['dc-cal__day'];
                if (!cell.inMonth) classes.push('dc-cal__day--out');
                if (cell.date === data.today) classes.push('dc-cal__day--today');
                if (list.length) classes.push('dc-cal__day--busy');
                return (
                  <td key={cell.date} className={classes.join(' ')}>
                    <span className="dc-cal__num">{cell.day}</span>
                    {list.length ? (
                      <ul>
                        {list.map((item) => (
                          <CellEvent key={item.id} item={item} day={cell.date} format={format} />
                        ))}
                      </ul>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dc-cal__list">
        {days.length ? (
          <ol>
            {days.map((day) => {
              const p = dayParts(day);
              return (
                <li key={day} className={day === data.today ? 'dc-cal__day--today' : undefined}>
                  <span className="dc-cal__date">
                    {weekdayShort(locale, p.weekday)} {p.day}{' '}
                    {monthShort(locale, p.month).toLowerCase()}
                  </span>
                  <ul>
                    {(byDay.get(day) ?? []).map((item) => (
                      <CellEvent key={item.id} item={item} day={day} format={format} />
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="dc-empty">{w.noEventsMonth}</p>
        )}
      </div>
    </div>
  );
}
