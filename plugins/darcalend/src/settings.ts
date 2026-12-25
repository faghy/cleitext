/** DarCalend's settings (Settings → DarCalend) and the field groups they decide. */
import type { FieldDefinition, FieldGroupInput, LocationRules } from '@cleitext/plugin-sdk';
import {
  DEFAULT_EVENT_TYPES,
  DEFAULT_ORGANIZER_TYPES,
  DEFAULT_VENUE_TYPES,
  EVENT_GROUP,
  ORGANIZER_GROUP,
  VENUE_GROUP,
} from './config';

export const SETTINGS_FIELDS: FieldDefinition[] = [
  {
    name: 'eventTypes',
    type: 'text',
    maxLength: 500,
    label: { en: 'Content types of events', it: 'Tipi di contenuto degli eventi' },
    help: {
      en: 'Their entries get the event’s dates, venue and organizer. Separate them with commas; types the site does not have are skipped.',
      it: 'I loro contenuti ricevono date, luogo e organizzatore dell’evento. Separali con una virgola; i tipi che il sito non ha vengono ignorati.',
    },
    default: DEFAULT_EVENT_TYPES.join(', '),
  },
  {
    name: 'venueTypes',
    type: 'text',
    maxLength: 500,
    label: { en: 'Content types of venues', it: 'Tipi di contenuto dei luoghi' },
    default: DEFAULT_VENUE_TYPES.join(', '),
  },
  {
    name: 'organizerTypes',
    type: 'text',
    maxLength: 500,
    label: { en: 'Content types of organizers', it: 'Tipi di contenuto degli organizzatori' },
    default: DEFAULT_ORGANIZER_TYPES.join(', '),
  },
  {
    name: 'autoDetails',
    type: 'boolean',
    label: {
      en: 'Show the date and the details at the top of each event',
      it: 'Mostra la data e i dettagli in cima a ogni evento',
    },
    help: {
      en: 'Skipped on events whose page already has a DarCalend block.',
      it: 'Non succede sugli eventi la cui pagina ha già un blocco di DarCalend.',
    },
    default: true,
  },
  {
    name: 'jsonLd',
    type: 'boolean',
    label: {
      en: 'Tell search engines about the events',
      it: 'Descrivi gli eventi ai motori di ricerca',
    },
    help: {
      en: 'Adds the event’s dates and place to its page as structured data (schema.org).',
      it: 'Aggiunge alla pagina dell’evento date e luogo come dati strutturati (schema.org).',
    },
    default: true,
  },
  {
    name: 'timeFormat',
    type: 'select',
    label: { en: 'Time format', it: 'Formato dell’ora' },
    default: 'auto',
    options: [
      {
        value: 'auto',
        label: { en: 'As usual in each language', it: 'Come si usa in ogni lingua' },
      },
      { value: '24', label: { en: '24 hours (20:00)', it: '24 ore (20:00)' } },
      { value: '12', label: { en: '12 hours (8:00 PM)', it: '12 ore (8:00 PM)' } },
    ],
  },
  {
    name: 'weekStart',
    type: 'select',
    label: { en: 'Weeks start on', it: 'La settimana inizia di' },
    default: 'auto',
    options: [
      {
        value: 'auto',
        label: { en: 'As usual in each language', it: 'Come si usa in ogni lingua' },
      },
      { value: 'monday', label: { en: 'Monday', it: 'Lunedì' } },
      { value: 'sunday', label: { en: 'Sunday', it: 'Domenica' } },
    ],
  },
];

export interface Settings {
  eventTypes: string[];
  venueTypes: string[];
  organizerTypes: string[];
  autoDetails: boolean;
  jsonLd: boolean;
  timeFormat: 'auto' | '24' | '12';
  weekStart: 'auto' | 'monday' | 'sunday';
}

/** `event, tribe_events` → the slugs, checked. */
export function typeList(value: unknown, fallback: string[]): string[] {
  if (typeof value !== 'string') return fallback;
  const list = value
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z][a-z0-9_-]{0,63}$/.test(s));
  return list.length ? [...new Set(list)].slice(0, 30) : fallback;
}

export function settingsOf(values: Record<string, unknown>): Settings {
  return {
    eventTypes: typeList(values.eventTypes, DEFAULT_EVENT_TYPES),
    venueTypes: typeList(values.venueTypes, DEFAULT_VENUE_TYPES),
    organizerTypes: typeList(values.organizerTypes, DEFAULT_ORGANIZER_TYPES),
    autoDetails: values.autoDetails !== false,
    jsonLd: values.jsonLd !== false,
    timeFormat:
      values.timeFormat === '24' || values.timeFormat === '12' ? values.timeFormat : 'auto',
    weekStart:
      values.weekStart === 'monday' || values.weekStart === 'sunday' ? values.weekStart : 'auto',
  };
}

const location = (types: string[]): LocationRules =>
  types.map((value) => [{ param: 'contentType', operator: '==', value }]);

/** The event's fields. */
export function eventFieldsOf(s: Settings): FieldDefinition[] {
  const timed = { field: 'allDay', not: true } as const;
  return [
    {
      name: 'startDate',
      type: 'date',
      label: { en: 'Starts on', it: 'Inizia il' },
      translation: 'copy',
    },
    {
      name: 'startTime',
      type: 'time',
      label: { en: 'Start time', it: 'Ora di inizio' },
      showIf: timed,
      translation: 'copy',
    },
    {
      name: 'endDate',
      type: 'date',
      label: { en: 'Ends on', it: 'Finisce il' },
      help: { en: 'Empty: the same day.', it: 'Vuoto: lo stesso giorno.' },
      translation: 'copy',
    },
    {
      name: 'endTime',
      type: 'time',
      label: { en: 'End time', it: 'Ora di fine' },
      showIf: timed,
      translation: 'copy',
    },
    {
      name: 'allDay',
      type: 'boolean',
      label: { en: 'All day', it: 'Tutto il giorno' },
      default: false,
      translation: 'copy',
    },
    {
      name: 'venue',
      type: 'entry',
      types: s.venueTypes,
      label: { en: 'Venue', it: 'Luogo' },
      help: {
        en: 'Where it takes place: a venue with its address.',
        it: 'Dove si svolge: un luogo con il suo indirizzo.',
      },
      translation: 'copy',
    },
    {
      name: 'organizer',
      type: 'entry',
      types: s.organizerTypes,
      label: { en: 'Organizer', it: 'Organizzatore' },
      translation: 'copy',
    },
  ] as FieldDefinition[];
}

export const VENUE_FIELDS: FieldDefinition[] = [
  { name: 'address', type: 'text', maxLength: 300, label: { en: 'Address', it: 'Indirizzo' } },
  { name: 'city', type: 'text', maxLength: 120, label: { en: 'City', it: 'Città' } },
  {
    name: 'postalCode',
    type: 'text',
    maxLength: 20,
    label: { en: 'Postal code', it: 'CAP' },
  },
  {
    name: 'province',
    type: 'text',
    maxLength: 100,
    label: { en: 'Province or state', it: 'Provincia' },
  },
  { name: 'country', type: 'text', maxLength: 100, label: { en: 'Country', it: 'Paese' } },
  { name: 'phone', type: 'text', maxLength: 60, label: { en: 'Phone', it: 'Telefono' } },
  { name: 'website', type: 'url', label: { en: 'Website', it: 'Sito web' } },
  {
    name: 'mapUrl',
    type: 'url',
    label: { en: 'Map link', it: 'Link alla mappa' },
    help: {
      en: 'Empty: a map search of the address.',
      it: 'Vuoto: la ricerca dell’indirizzo sulla mappa.',
    },
  },
].map((f) => ({ ...f, translation: 'copy' }) as FieldDefinition);

export const ORGANIZER_FIELDS: FieldDefinition[] = [
  { name: 'phone', type: 'text', maxLength: 60, label: { en: 'Phone', it: 'Telefono' } },
  { name: 'email', type: 'text', maxLength: 200, label: { en: 'Email', it: 'Email' } },
  { name: 'website', type: 'url', label: { en: 'Website', it: 'Sito web' } },
].map((f) => ({ ...f, translation: 'copy' }) as FieldDefinition);

/** The three groups, shown on the types the settings name. */
export function groupsOf(s: Settings): FieldGroupInput[] {
  return [
    {
      id: EVENT_GROUP,
      title: { en: 'Event', it: 'Evento' },
      position: 'side',
      order: -10,
      location: location(s.eventTypes),
      fields: eventFieldsOf(s),
    },
    {
      id: VENUE_GROUP,
      title: { en: 'Venue', it: 'Luogo' },
      position: 'side',
      order: -10,
      location: location(s.venueTypes),
      fields: VENUE_FIELDS,
    },
    {
      id: ORGANIZER_GROUP,
      title: { en: 'Organizer', it: 'Organizzatore' },
      position: 'side',
      order: -10,
      location: location(s.organizerTypes),
      fields: ORGANIZER_FIELDS,
    },
  ];
}
