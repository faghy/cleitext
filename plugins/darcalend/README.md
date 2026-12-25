# DarCalend

The official Cleitext plugin for an events calendar: an alternative to The Events Calendar for WordPress, free.

- **Events with their dates:** start and end, with times or all day, over one day or several.
- **Venues and organizers:** each with its own page; a venue has its address and a map link, an organizer their phone, email and website.
- **A date badge** like a little calendar page: the month on top, the big day number, the day of the week and the time below.
- **The details of the event** at the top of its page by themselves: when, where (with the map), who organizes it, and the **Add to calendar** buttons (a calendar file for Apple, Outlook and others, and Google Calendar).
- **A list of events**, upcoming or past, by date, with the badge, the summary and the picture if you like, and pages.
- **A month calendar** with the events of each day and arrows to the months before and after; on phones it becomes a list of the days with events.
- **Search engines** get each event's dates and place as structured data (schema.org Event).

It is not in the base package: install it from **Plugins → Add New** (catalog), or download `cleitext-plugin-darcalend-<version>.zip` from the Releases page and upload it in **Plugins → Upload Plugin**.

## How to use it

1. Activate DarCalend. The menu gets **Events**, **Venues** and **Organizers**.
2. Write an event as any other page. In the sidebar, the **Event** box asks when it starts and ends, whether it lasts all day, the venue and the organizer.
3. Publish it: its page shows the date badge and the details at the top. If you place a DarCalend block yourself, the page shows yours instead.
4. Add the **Events list** or the **Events calendar** block to any page (block editor or Fresco) to show what is coming.

An event without dates is a plain page: no badge, no details.

## Blocks

All of them are in the block editor and in Fresco (in the General group of the panel).

| Block           | Shows                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Event date      | The badge of the event shown (in a Fresco Pro loop, of each item): day of the week and time if you like, size, alignment, colors |
| Event details   | When and where, the organizer and the Add to calendar buttons                                                                    |
| Events list     | Upcoming, past or all events, how many, the summary and the picture, pages, the text when there are none                         |
| Events calendar | The month with its events, from Monday or Sunday                                                                                 |

## Sites moved from WordPress

When you import a WordPress site that used The Events Calendar, its events keep their dates, venue and organizer, and venues and organizers keep their address and contacts. DarCalend reads them during the import: activate it **before** importing. Imported events stay in the content type made by the import (`tribe_events`), which DarCalend already counts as events.

**Site imported before DarCalend was active?** Open **Import from WordPress**, choose the same export in **Update what was imported before**, press **Try** to see which events get their dates, then **Update the entries**. Nothing else is imported or changed (Cleitext 0.147 or later).

The repeat rules of recurring events (a paid feature of The Events Calendar) are not read: each imported event keeps the dates it has in the export.

## Settings

**Settings → DarCalend**:

- the content types of events, venues and organizers (already set for DarCalend's own and for those imported from The Events Calendar);
- whether the details go at the top of each event by themselves;
- whether search engines get the events' structured data;
- the time format (as usual in each language, 24 or 12 hours) and the first day of the week.

**Tools → Events calendar** shows how many events have a date and has the **Rebuild** button: use it after changing the content types in the settings, if an event is missing from a list.

## For developers

The dates are kept in the `darcalend` fields of each event (`startDate` `YYYY-MM-DD`, `startTime` `HH:MM`, `endDate`, `endTime`, `allDay`, `venue` and `organizer` as entry ids), in the site's own time: 20:00 is 20:00 where the event takes place. Venues keep theirs in `darcalend-venue` (`address`, `city`, `postalCode`, `province`, `country`, `phone`, `website`, `mapUrl`), organizers in `darcalend-organizer` (`phone`, `email`, `website`).

Other plugins order events by date through the `darcalend` service (Cleitext plugin API 1.73), where DarCalend is active:

```ts
const calendar = await ctx.services?.use<{
  order(
    siteId: string,
    options: {
      types?: string[]; // content types; every type when left out
      when?: 'upcoming' | 'past' | 'all'; // default 'upcoming'
      locale?: string;
      limit?: number; // default 10, at most 200
      offset?: number;
    },
  ): Promise<string[]>;
  dateOf(
    siteId: string,
    ids: string[],
  ): Promise<Record<string, { start: string; end: string | null; allDay: boolean }>>;
}>(siteId, 'darcalend');
const ids = await calendar?.order(siteId, { when: 'upcoming', locale: 'en', limit: 12 });
```

- `order` gives the ids of **published** events: `upcoming` are those not over yet (their end, or the end of the day for an all-day event, is still ahead in the site's time zone), soonest first; `past` those over, latest first; `all` every event by its start.
- `dateOf` gives the dates of the entries asked for, `YYYY-MM-DDTHH:MM` in the site's time; all-day events start at `00:00` and, over several days, end at `23:59` of the last one; `end` is null when the event has none. Entries without dates are left out.

The calendar file of an event is at `/darcalend/<entry id>.ics`; the month calendar reads `?dc_month=YYYY-MM`, the list's pages `?dc_page=N`.

## License

GPL-2.0-or-later. Copyright (C) 2026 Serafino Christian.

The Events Calendar is a trademark of its owner; DarCalend is not made or endorsed by them and only reads the data of its exports.
