/** Names shared by the server and the admin. */
export const SLUG = 'darcalend';
export const NAME = 'DarCalend';

/** Field groups: values under `fields.darcalend`, `fields['darcalend-venue']`… */
export const EVENT_GROUP = 'darcalend';
export const VENUE_GROUP = 'darcalend-venue';
export const ORGANIZER_GROUP = 'darcalend-organizer';

/**
 * The plugin's own content types. Their slugs are the plugin's, so they never
 * clash with a type the site already has (an `event` made in Content structure
 * or imported); their addresses are the usual ones.
 */
export const OWN_EVENT = 'darcalend-event';
export const OWN_VENUE = 'darcalend-venue';
export const OWN_ORGANIZER = 'darcalend-organizer';

/** Types read as events, venues and organizers unless the settings say otherwise. */
export const DEFAULT_EVENT_TYPES = [
  OWN_EVENT,
  'event',
  'events',
  'evento',
  'eventi',
  'tribe_events',
];
export const DEFAULT_VENUE_TYPES = [OWN_VENUE, 'venue', 'tribe_venue'];
export const DEFAULT_ORGANIZER_TYPES = [OWN_ORGANIZER, 'organizer', 'tribe_organizer'];

/** Blocks. */
export const BADGE = `${SLUG}/date-badge`;
export const DETAILS = `${SLUG}/details`;
export const LIST = `${SLUG}/list`;
export const CALENDAR = `${SLUG}/calendar`;

/** Query parameters of the month calendar and of the list's pages. */
export const MONTH_PARAM = 'dc_month';
export const PAGE_PARAM = 'dc_page';
