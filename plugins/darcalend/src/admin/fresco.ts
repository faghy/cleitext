/**
 * DarCalend's blocks as Fresco elements of their own (in the panel's
 * General group), with Fresco's controls. The page draws them with the
 * plugin's blocks, which have the same types; the canvas shows the server's
 * drawing. Fresco's API is on `globalThis` once Fresco has loaded: admin
 * entries load in parallel, so the elements wait in its queue when
 * DarCalend comes first.
 */
import type { ReactNode } from 'react';
import { BADGE, CALENDAR, DETAILS, LIST } from '../config';

interface FrescoNode {
  id: string;
  type: string;
  v: number;
  attrs: Record<string, unknown>;
}

interface FrescoApi {
  registerElement(definition: unknown): void;
}

const KEY = Symbol.for('cleitext.fresco');
const QUEUE = Symbol.for('cleitext.fresco.queue');

function onFresco(callback: (api: FrescoApi) => void): void {
  const holder = globalThis as unknown as Record<symbol, unknown>;
  const api = holder[KEY] as FrescoApi | undefined;
  if (api) {
    callback(api);
    return;
  }
  const queue = (holder[QUEUE] as ((api: FrescoApi) => void)[] | undefined) ?? [];
  queue.push(callback);
  holder[QUEUE] = queue;
}

export const CALENDAR_ICON =
  'M8 3v3 M16 3v3 M4 8h16 M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z';
const BADGE_ICON =
  'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M4 9h16 M10 14h4';
const DETAILS_ICON =
  'M8 3v3 M16 3v3 M4 8h16 M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M8 12h8 M8 16h5';
const LIST_ICON = 'M9 6h11 M9 12h11 M9 18h11 M4 5h2v2H4z M4 11h2v2H4z M4 17h2v2H4z';

type Control = Record<string, unknown>;

const content = (
  name: string,
  type: string,
  label: string,
  section: string,
  extra: Control = {},
) => ({
  name,
  type,
  label,
  tab: 'content',
  section,
  noCss: true,
  ...extra,
});
const style = (name: string, type: string, label: string, extra: Control = {}) => ({
  name,
  type,
  label,
  tab: 'style',
  section: 'Colors',
  noCss: true,
  ...extra,
});

const ACCENT = style('accent', 'color', 'Accent color');

const TYPES = content('types', 'text', 'Content types', 'Events', {
  help: 'Empty: those of Settings → DarCalend.',
});

const render = ({
  node,
  context,
}: {
  node: FrescoNode;
  context: { editing: boolean; pluginBlock?: (block: FrescoNode) => ReactNode };
}) => (context.editing ? (context.pluginBlock?.(node) ?? null) : null);

const element = (
  type: string,
  title: string,
  icon: string,
  keywords: string[],
  controls: Control[],
  attrs: Record<string, unknown>,
) => ({
  type,
  title,
  icon,
  category: 'general',
  keywords: ['event', 'events', 'calendar', 'evento', 'eventi', 'calendario', ...keywords],
  controls,
  create: () => ({ type, v: 1, attrs }),
  render,
});

export function registerFrescoElements(): void {
  onFresco((fresco) => {
    try {
      fresco.registerElement(
        element(
          BADGE,
          'Event date',
          BADGE_ICON,
          ['date', 'badge', 'data'],
          [
            content('showWeekday', 'switch', 'Show the day of the week', 'Date'),
            content('showYear', 'switch', 'Show the year', 'Date'),
            content('showTime', 'switch', 'Show the time', 'Date'),
            content('size', 'select', 'Size', 'Date', {
              options: [
                { value: 's', label: 'Small' },
                { value: 'm', label: 'Medium' },
                { value: 'l', label: 'Large' },
              ],
            }),
            content('align', 'select', 'Alignment', 'Date', {
              options: [
                { value: 'left', label: 'Left' },
                { value: 'center', label: 'Center' },
                { value: 'right', label: 'Right' },
              ],
            }),
            ACCENT,
            style('background', 'color', 'Background'),
            style('textColor', 'color', 'Text color'),
          ],
          { showWeekday: true, showTime: true, size: 'm', align: 'left' },
        ),
      );
      fresco.registerElement(
        element(
          DETAILS,
          'Event details',
          DETAILS_ICON,
          ['details', 'venue', 'dettagli', 'luogo'],
          [
            content('badge', 'switch', 'Show the date badge', 'Details'),
            content('calendarLinks', 'switch', 'Show «Add to calendar»', 'Details'),
            ACCENT,
          ],
          { badge: true, calendarLinks: true },
        ),
      );
      fresco.registerElement(
        element(
          LIST,
          'Events list',
          LIST_ICON,
          ['list', 'upcoming', 'elenco', 'prossimi'],
          [
            content('when', 'select', 'Events', 'Events', {
              options: [
                { value: 'upcoming', label: 'Upcoming' },
                { value: 'past', label: 'Past' },
                { value: 'all', label: 'All' },
              ],
            }),
            content('limit', 'number', 'How many', 'Events', { min: 1, max: 50 }),
            TYPES,
            content('showExcerpt', 'switch', 'Show the summary', 'Events'),
            content('showImage', 'switch', 'Show the featured image', 'Events'),
            content('pagination', 'switch', 'Links to more pages', 'Events'),
            content('emptyText', 'text', 'Text when there are no events', 'Events'),
            ACCENT,
          ],
          { when: 'upcoming', limit: 5, showExcerpt: true, showImage: false, pagination: false },
        ),
      );
      fresco.registerElement(
        element(
          CALENDAR,
          'Events calendar',
          CALENDAR_ICON,
          ['month', 'mese'],
          [
            TYPES,
            content('weekStart', 'select', 'Weeks start on', 'Events', {
              options: [
                { value: 'auto', label: 'As in the settings' },
                { value: 'monday', label: 'Monday' },
                { value: 'sunday', label: 'Sunday' },
              ],
            }),
            ACCENT,
          ],
          { weekStart: 'auto' },
        ),
      );
    } catch (error) {
      console.error('DarCalend: the Fresco elements could not be added', error);
    }
  });
}
