import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { datesOf, rangeText, wallNow, wallToUtc, wallWithOffset } from '../src/model/dates';
import { buildIcs, googleLink } from '../src/model/links';
import { Badge, BadgeBlock, Details } from '../src/render';

const badge = (fields: unknown, locale = 'it', props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    <Badge
      dates={datesOf(fields)}
      locale={locale}
      format={locale === 'it' ? '24' : '12'}
      showWeekday
      showTime
      {...props}
    />,
  );

describe('date badge', () => {
  it('shows the year when asked (1.0.1)', () => {
    expect(badge({ startDate: '2024-04-10' })).not.toContain('dc-badge__year');
    expect(badge({ startDate: '2024-04-10' }, 'it', { showYear: true })).toContain(
      '<span class="dc-badge__year">2024</span>',
    );
    expect(
      badge({ startDate: '2024-12-30', endDate: '2025-01-02' }, 'it', { showYear: true }),
    ).toContain('>2024–2025<');
  });

  it('shows month, day, weekday and time of one day', () => {
    const html = badge({ startDate: '2026-04-10', startTime: '20:00', endTime: '23:00' });
    expect(html).toContain('<span class="dc-badge__month">APR</span>');
    expect(html).toContain('<span class="dc-badge__day">10</span>');
    expect(html).toContain('<span class="dc-badge__weekday">ven</span>');
    expect(html).toContain('<span class="dc-badge__time">20:00–23:00</span>');
    expect(html.toLowerCase()).toContain('datetime="2026-04-10t20:00"');
    const en = badge({ startDate: '2026-04-10', startTime: '20:00' }, 'en');
    expect(en).toContain('>APR<');
    expect(en).toContain('>Fri<');
    expect(en).toContain('>8:00 PM<');
  });

  it('shows a range over several days and months', () => {
    const html = badge({
      startDate: '2026-05-30',
      startTime: '10:00',
      endDate: '2026-06-02',
      endTime: '18:00',
    });
    expect(html).toContain('dc-badge--range');
    expect(html).toContain('>MAG–GIU<');
    expect(html).toContain('>30–2<');
    expect(html).not.toContain('dc-badge__weekday');
    const same = badge({ startDate: '2026-08-10', endDate: '2026-08-12', allDay: true });
    expect(same).toContain('>AGO<');
    expect(same).toContain('>10–12<');
    expect(same).not.toContain('dc-badge__time');
  });

  it('says «all day» for an all-day event, also without a time', () => {
    expect(badge({ startDate: '2026-12-25', allDay: true })).toContain('>Tutto il giorno<');
    expect(badge({ startDate: '2026-12-25', startTime: '10:00', allDay: true })).toContain(
      '>Tutto il giorno<',
    );
    expect(badge({ startDate: '2026-12-25' }, 'en')).toContain('>All day<');
  });

  it('shows nothing without event dates (never the publication date)', () => {
    expect(badge(undefined)).toBe('');
    expect(badge({})).toBe('');
    expect(badge({ startDate: '', startTime: '20:00' })).toBe('');
    expect(badge({ startDate: '2026-02-30' })).toBe('');
    expect(renderToStaticMarkup(<BadgeBlock dates={null} locale="it" format="24" />)).toBe('');
  });

  it('takes only valid colors', () => {
    const html = badge({ startDate: '2026-04-10' }, 'it', {
      style: { accent: '#123456', background: 'red;}body{', size: 'l' },
    });
    expect(html).toContain('--dc-accent:#123456');
    expect(html).not.toContain('red;');
    expect(html).toContain('dc-badge--l');
  });
});

describe('details', () => {
  it('writes dates in words, with venue, organizer and calendar links', () => {
    const dates = datesOf({ startDate: '2026-04-10', startTime: '20:00', endTime: '23:00' })!;
    expect(rangeText(dates, 'it', '24')).toBe('venerdì 10 aprile 2026, 20:00 – 23:00');
    expect(rangeText(dates, 'en', '12')).toBe('Friday, April 10, 2026, 8:00 PM – 11:00 PM');
    const days = datesOf({ startDate: '2026-05-01', endDate: '2026-05-03', allDay: true })!;
    expect(rangeText(days, 'it', '24')).toBe('venerdì 1 maggio 2026 – domenica 3 maggio 2026');
    const html = renderToStaticMarkup(
      <Details
        data={{
          dates,
          place: {
            name: 'Example Hall',
            address: 'Via Esempio 1',
            city: 'Savona',
            postalCode: '17100',
            province: 'SV',
            country: 'Italia',
          },
          organizer: {
            name: 'Example Club',
            phone: '+39 000 0000',
            email: 'info@example.com',
            website: '',
          },
          icsUrl: '/darcalend/x.ics',
          googleUrl: 'https://calendar.google.com/x',
        }}
        locale="it"
        format="24"
        options={{ badge: true, calendarLinks: true }}
      />,
    );
    expect(html).toContain('Quando');
    expect(html).toContain('Via Esempio 1, 17100 Savona SV, Italia');
    expect(html).toContain('href="https://www.google.com/maps/search/?api=1&amp;query=');
    expect(html).toContain('href="tel:+390000000"');
    expect(html).toContain('Aggiungi al calendario');
    expect(html).toContain('dc-badge');
  });
});

describe('time zones and calendar files', () => {
  it('turns wall time into instants of the site’s zone', () => {
    expect(new Date(wallToUtc('2026-04-10T20:00', 'Europe/Rome')).toISOString()).toBe(
      '2026-04-10T18:00:00.000Z',
    );
    expect(new Date(wallToUtc('2026-01-10T20:00', 'Europe/Rome')).toISOString()).toBe(
      '2026-01-10T19:00:00.000Z',
    );
    expect(wallWithOffset('2026-04-10T20:00', 'Europe/Rome')).toBe('2026-04-10T20:00:00+02:00');
    expect(wallNow('UTC', new Date('2026-04-10T18:05:00Z'))).toBe('2026-04-10T18:05');
    expect(wallNow('Not/AZone', new Date('2026-04-10T18:05:00Z'))).toBe('2026-04-10T18:05');
  });

  it('writes the .ics file and the Google link', () => {
    const event = {
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Jazz, in the square',
      url: 'https://example.com/event/jazz',
      dates: datesOf({ startDate: '2026-04-10', startTime: '20:00', endTime: '23:00' })!,
    };
    const ics = buildIcs(event, 'Europe/Rome', 'example.com', Date.UTC(2026, 0, 1));
    expect(ics).toContain('DTSTART:20260410T180000Z\r\n');
    expect(ics).toContain('DTEND:20260410T210000Z\r\n');
    expect(ics).toContain('SUMMARY:Jazz\\, in the square');
    const allDay = buildIcs(
      {
        ...event,
        dates: datesOf({ startDate: '2026-05-01', endDate: '2026-05-03', allDay: true })!,
      },
      'Europe/Rome',
      'example.com',
    );
    expect(allDay).toContain('DTSTART;VALUE=DATE:20260501');
    expect(allDay).toContain('DTEND;VALUE=DATE:20260504');
    const google = new URL(googleLink(event, 'Europe/Rome'));
    expect(google.searchParams.get('dates')).toBe('20260410T200000/20260410T230000');
    expect(google.searchParams.get('ctz')).toBe('Europe/Rome');
  });
});
