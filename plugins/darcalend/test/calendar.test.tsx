import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  eventsByDay,
  monthGrid,
  monthParam,
  monthTitle,
  parseMonth,
  shiftMonth,
  weekStartFor,
  weekdayHeaders,
} from '../src/model/calendar';
import { datesOf } from '../src/model/dates';
import { MonthCalendar } from '../src/render';

describe('month calendar', () => {
  it('lays out April 2026 from Monday in Italian, from Sunday in English', () => {
    const it_ = monthGrid({ year: 2026, month: 4 }, weekStartFor('it'));
    expect(it_.weeks).toHaveLength(5);
    expect(it_.from).toBe('2026-03-30');
    expect(it_.to).toBe('2026-05-03');
    expect(it_.weeks[0]!.map((c) => c.day)).toEqual([30, 31, 1, 2, 3, 4, 5]);
    expect(it_.weeks[0]![0]!.inMonth).toBe(false);
    expect(it_.weeks[0]![2]!.inMonth).toBe(true);
    const en = monthGrid({ year: 2026, month: 4 }, weekStartFor('en'));
    expect(en.from).toBe('2026-03-29');
    expect(en.to).toBe('2026-05-02');
    expect(weekdayHeaders('it', 1)).toEqual(['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom']);
    expect(weekdayHeaders('en', 0)[0]).toBe('Sun');
    // February 2027 starts on a Monday: exactly four weeks.
    expect(monthGrid({ year: 2027, month: 2 }, 1).weeks).toHaveLength(4);
  });

  it('names the months in Italian and reads the address', () => {
    const names = Array.from({ length: 12 }, (_, i) =>
      monthTitle('it', { year: 2026, month: i + 1 }),
    );
    expect(names).toEqual([
      'Gennaio 2026',
      'Febbraio 2026',
      'Marzo 2026',
      'Aprile 2026',
      'Maggio 2026',
      'Giugno 2026',
      'Luglio 2026',
      'Agosto 2026',
      'Settembre 2026',
      'Ottobre 2026',
      'Novembre 2026',
      'Dicembre 2026',
    ]);
    expect(monthTitle('en', { year: 2026, month: 4 })).toBe('April 2026');
    expect(parseMonth('2026-04', '2025-01-01')).toEqual({ year: 2026, month: 4 });
    expect(parseMonth('2026-13', '2025-07-09')).toEqual({ year: 2025, month: 7 });
    expect(parseMonth('<script>', '2025-07-09')).toEqual({ year: 2025, month: 7 });
    expect(monthParam(shiftMonth({ year: 2026, month: 12 }, 1))).toBe('2027-01');
    expect(monthParam(shiftMonth({ year: 2026, month: 1 }, -1))).toBe('2025-12');
  });

  it('puts events on each of their days and renders the grid and the list', () => {
    const items = [
      {
        id: 'a',
        title: 'Jazz',
        url: '/event/jazz',
        dates: datesOf({ startDate: '2026-04-10', startTime: '20:00' })!,
      },
      {
        id: 'b',
        title: 'Festival',
        url: '/event/festival',
        dates: datesOf({ startDate: '2026-04-29', endDate: '2026-05-05', allDay: true })!,
      },
    ];
    const grid = monthGrid({ year: 2026, month: 4 }, 1);
    const days = eventsByDay(items, grid.from, grid.to);
    expect(days.get('2026-04-10')?.map((e) => e.id)).toEqual(['a']);
    expect([...days.keys()].filter((d) => days.get(d)!.some((e) => e.id === 'b'))).toEqual([
      '2026-04-29',
      '2026-04-30',
      '2026-05-01',
      '2026-05-02',
      '2026-05-03',
    ]);
    const html = renderToStaticMarkup(
      <MonthCalendar
        data={{
          month: { year: 2026, month: 4 },
          grid,
          items,
          weekStart: 1,
          today: '2026-04-10',
          prevUrl: '?dc_month=2026-03',
          nextUrl: '?dc_month=2026-05',
        }}
        locale="it"
        format="24"
      />,
    );
    expect(html).toContain('<h2 class="dc-cal__title">Aprile 2026</h2>');
    expect(html).toContain('href="?dc_month=2026-03"');
    expect(html).toContain('dc-cal__day--today');
    expect(html).toContain('<span class="dc-cal__time">20:00 </span>Jazz');
    expect(html).toContain('<span class="dc-cal__date">ven 10 apr</span>');
    // The narrow list keeps the month's own days only.
    expect(html).not.toContain('dc-cal__date">ven 1 mag');
  });

  it('says so when the month has no events', () => {
    const html = renderToStaticMarkup(
      <MonthCalendar
        data={{
          month: { year: 2026, month: 4 },
          grid: monthGrid({ year: 2026, month: 4 }, 0),
          items: [],
          weekStart: 0,
          today: '2026-01-01',
          prevUrl: '?',
          nextUrl: '?',
        }}
        locale="en"
        format="12"
      />,
    );
    expect(html).toContain('No events this month.');
    expect(html).toContain('<th scope="col">Sun</th>');
  });
});
