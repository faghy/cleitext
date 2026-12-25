import type { WxrMetaItem, WxrMetaResult } from '@cleitext/plugin-sdk';
import { describe, expect, it } from 'vitest';
import { addTecValues, eventValues, realValue, venueValues } from '../src/model/wxr';

const item = (over: Partial<WxrMetaItem>): WxrMetaItem => ({
  ref: 'post:1',
  id: 1,
  type: 'post',
  status: 'publish',
  name: 'x',
  title: 'X',
  content: '',
  excerpt: '',
  parent: 0,
  menuOrder: 0,
  imported: true,
  meta: {},
  ...over,
});

const empty = (): WxrMetaResult => ({
  entries: { 'post:99': { other: { kept: true } } },
  terms: {},
  fieldGroups: [],
  optionsPages: [],
  options: [],
  warnings: [],
});

// An invented export: one concert, one festival over three days, a venue and an organizer.
const ITEMS: WxrMetaItem[] = [
  item({
    ref: 'post:10',
    id: 10,
    type: 'tribe_events',
    title: 'Jazz in the square',
    meta: {
      _EventStartDate: '2026-04-10 20:00:00',
      _EventEndDate: '2026-04-10 23:30:00',
      _EventVenueID: '20',
      _EventOrganizerID: '30',
    },
  }),
  item({
    ref: 'post:11',
    id: 11,
    type: 'tribe_events',
    title: 'Spring festival',
    meta: {
      _EventStartDate: '2026-05-01 00:00:00',
      _EventEndDate: '2026-05-03 23:59:59',
      _EventAllDay: 'yes',
      _EventVenueID: '0',
    },
  }),
  item({ ref: 'post:12', id: 12, type: 'tribe_events', meta: { _EventStartDate: 'soon' } }),
  item({
    ref: 'post:20',
    id: 20,
    type: 'tribe_venue',
    title: 'Example Hall',
    meta: {
      _VenueAddress: 'Via Esempio 1',
      _VenueCity: 'Savona',
      _VenueZip: '17100',
      _VenueCountry: 'Italia',
      _VenueURL: 'not a link',
    },
  }),
  item({
    ref: 'post:30',
    id: 30,
    type: 'tribe_organizer',
    title: 'Example Music Club',
    meta: {
      _OrganizerPhone: '+39 000 000000',
      _OrganizerEmail: 'info@example.com',
      _OrganizerWebsite: 'https://example.com',
    },
  }),
  item({
    ref: 'post:13',
    id: 13,
    type: 'tribe_events',
    imported: false,
    meta: { _EventStartDate: '2026-04-10 20:00:00' },
  }),
];

describe('The Events Calendar import', () => {
  it('maps events, venues and organizers to the fields', () => {
    const result = addTecValues(empty(), ITEMS);
    expect(result.entries['post:10']).toEqual({
      darcalend: {
        startDate: '2026-04-10',
        startTime: '20:00',
        endDate: '2026-04-10',
        endTime: '23:30',
        allDay: false,
        venue: { $entry: 'post:20' },
        organizer: { $entry: 'post:30' },
      },
    });
    expect(result.entries['post:11']).toEqual({
      darcalend: {
        startDate: '2026-05-01',
        startTime: null,
        endDate: '2026-05-03',
        endTime: null,
        allDay: true,
        venue: null,
        organizer: null,
      },
    });
    expect(result.entries['post:20']).toEqual({
      'darcalend-venue': {
        address: 'Via Esempio 1',
        city: 'Savona',
        postalCode: '17100',
        province: null,
        country: 'Italia',
        phone: null,
        website: null,
        mapUrl: null,
      },
    });
    expect(result.entries['post:30']).toEqual({
      'darcalend-organizer': {
        phone: '+39 000 000000',
        email: 'info@example.com',
        website: 'https://example.com',
      },
    });
    // No usable date, or not imported: nothing.
    expect(result.entries['post:12']).toBeUndefined();
    expect(result.entries['post:13']).toBeUndefined();
    // Other plugins' values stay.
    expect(result.entries['post:99']).toEqual({ other: { kept: true } });
  });

  it('is pure and gives the same result when run again', () => {
    const input = empty();
    const first = addTecValues(input, ITEMS);
    expect(input.entries['post:10']).toBeUndefined();
    expect(addTecValues(first, ITEMS)).toEqual(first);
    expect(addTecValues(empty(), [])).toEqual(empty());
  });

  it('keeps an event without end as a start only', () => {
    expect(eventValues({ _EventStartDate: '2026-06-02 18:00:00' })).toMatchObject({
      startDate: '2026-06-02',
      startTime: '18:00',
      endDate: null,
      endTime: null,
      allDay: false,
    });
    expect(
      eventValues({ _EventStartDate: '2026-06-02 18:00:00', _EventEndDate: '2026-06-02 18:00:00' }),
    ).toMatchObject({ endDate: null, endTime: null });
  });
});

describe('menus left unchosen (1.0.1)', () => {
  it('drops «Select a State:» and the like', () => {
    expect(realValue('Seleziona uno Stato:')).toBe('');
    expect(realValue('Select a Country:')).toBe('');
    expect(realValue('SV')).toBe('SV');
    expect(
      venueValues({
        _VenueZip: '17100',
        _VenueStateProvince: 'Seleziona uno Stato:',
        _VenueCountry: 'Italy',
      }),
    ).toMatchObject({ postalCode: '17100', province: null, country: 'Italy' });
  });
});
