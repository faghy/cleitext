# Spazho

🇮🇹 [Leggi in italiano](./README.it.md)

Your site as a **place to explore in 3D**: a room your visitors walk through, with points that open your pages. Under the 3D there is always an ordinary page with the same places and links, so the classic site is one click away, and search engines, screen readers and slow phones get everything too. It is free and not in the base package: install it from **Plugins → Add New** (catalog). It needs Cleitext with plugin API 1.69 or later.

## What it does

- **An environment for your site.** Choose it in **3D space** in the admin menu. Spazho has two: the **data center**, a server room with an aisle between two rows of racks and a screen at the end, for software, online services and hosting; and (0.3.0) the **office**, a bright room with a desk and its monitor, a TV on the wall, a calendar, a filing cabinet, a diary and the door, for practices, consultants and business services. Since 0.4.0 the office is more lifelike: daylight from the window, soft shadows, wood, fabrics and the town outside. More environments will come with Spazho Pro.
- **Points that open your pages.** Each point of the environment opens **a page of the site** or **an address**, with the text of the button you choose («Go to GitHub»). You can rename each point; a point that opens nothing is hidden.
- **Pages are read in the room (0.4.0).** Each point has its object: the calendar, the sheet in the filing cabinet's drawer, the monitor, the diary, the notice on the door; in the data center the sheets on the racks and by the screen. The object shows the page's title; tapping it (or the point) brings the view close until the sheet fills the screen (0.4.2), as when leaning over a page, and the page opens over the whole window (0.4.1), in large type, with its links working (an email, another page), **Open the page** for the classic site and **Close**.
- **Your picture in the room.** The data center's screen (the TV, in the office) shows a picture of your media library, or, until you choose one, your site's name and what it is.
- **Its own address for every place.** The space lives at `/3d`, and each place at `/3d/<place>` (`/3d/corridoio#download` opens the aisle with the Download point open): links you can share.
- **Moves with the site (0.1.2).** `cleitext export` and `import` carry Spazho's settings: the pages each point opens and the screen's picture follow the site's pages and media to their new ids.
- **Visitors understand at once (0.2.0).** With **What the site is**, two or three lines, the place's screen shows it and the page writes it at the top. Since 0.4.0 the 3D opens ready to explore, with no announcement in the middle; screen readers hear the description when it opens.
- **A video on the screen, with a remote (0.2.0).** Choose a short, silent MP4: the room has a TV remote, a real object with **▶ Watch the video** on it, reachable from every place (0.4.1). On Play the view moves in front of the screen and the video fills the window, the browser's full screen where it allows it (a phone turns sideways); **Pause** and **Leave the video** at the bottom, fading while it plays, and at the end the view goes back where it was. It downloads only when the visitor presses Play. On the page the same video is a normal video, with the cover you choose and its text (WebVTT captions or a description) for those who cannot see it; screen readers read the captions in the 3D too.
- **A page that looks like the 3D (0.2.0).** Under the 3D the section has the place's colours on any theme: a picture of the place with **Explore in 3D**, the points as cards, and the places.
- **On any page.** The **Space in 3D (Spazho)** block puts the same section on a page, for example the home page.
- **Opens by itself, when it should.** With **Open the 3D by itself** on, the 3D opens as the page loads, but only when the device can draw it (WebGL2), the visitor has not turned on «reduce motion» or the data saver, and has not chosen the classic site before (a preference kept in their browser, no cookie, no tracking). Otherwise a button **Explore in 3D**. **Classic site**, always at the top, closes it.

## Light and accessible

- On a page with the space, visitors download **one script of about 0.7 KB** (compressed). The engine (about 15 KB compressed) and the environment (50 KB for the data center, 145 KB for the office) arrive only when the 3D opens.
- **Compressed (0.1.1).** The model is sent with brotli or gzip, as the visitor's browser accepts: the data center weighs 47 KB with brotli (96 KB with gzip) instead of 352 KB.
- **Ready compressed (0.1.3).** The pack ships its model already compressed, so the server never compresses it while a visitor waits.
- The engine is **our own**: WebGL2 and glTF, no outside library. It draws only when something moves.
- The points are **real buttons**, reached with Tab; the arrow keys turn the view (Shift for wider steps), Esc closes a panel and then the 3D, and the focus goes back where it was. With «reduce motion» the moves between places are instant.
- The page under the 3D is ordinary HTML in your theme, indexed by search engines: **What you will find** with the links and their excerpts, and **Places**.

## Spazho Pro

**Spazho Pro** (a separate, paid plugin, €59 a year + VAT for 3 sites) adds, on the sites where it is active (Spazho 0.5.0 or later):

- two more environments: the **shop** (a window on the street, full shelves, a display table, clothes, a fitting room, the till) and the **hotel** (the lobby with the reception, the key rack and a lounge, and through the door a room with a sea view);
- the **floor plan**: a **Map** button shows the place from above, with where you are and where you look; tap a place to go there;
- **your brand's colours**: the points, the action buttons and the walls the environment lets you paint;
- a second button on each point, beside **Open the page**: **Add to cart** (a Cleishop product), **Book** (the page with Agenda's calendar) or another page, in the 3D, on the page read in the room and in the list under it;
- the **visitors' paths**: places reached, points opened, buttons pressed, the most taken paths, videos played, in the last 30 days, at the bottom of **3D space**. Only counts: no cookie, nothing about the visitor is kept.

## For developers

- The space is a JSON document, the format `spazho.space` 1, described in [docs/FORMAT.md](./docs/FORMAT.md): viewpoints, hotspots with their targets (an entry, a term, an address, another viewpoint), and slots (pictures, colors, texts on named nodes of the model).
- An environment ("pack") is a folder with `space.json`, `scene.glb` and `LICENSES.json`, the origin and license of every file. The data center is drawn by code, `tools/packs/datacenter.ts` (`pnpm packs`), with its light baked in the vertex colors: no outside asset.
- Other plugins add packs through the server API on `globalThis[Symbol.for('cleitext.spazho')]`: `packs.push(() => Pack[])` (`src/catalog.ts`). Packs with `tier: 'pro'` are offered only on the sites where the service `spazho.pro` is active (0.5.0).
- The service `spazho.pro` (0.5.0, `SpazhoProService` in `src/catalog.ts`) adds fields to the environment's form (names starting `p_`, saved with it), prepares the colours, the buttons, the floor plan and the paths of a space, keeps the steps the viewer sends to `POST /spazho/track` (at most 20 per request, 30 requests a minute per address, ids of the pack only) and gives their counts to the admin. Spazho checks again everything it receives.
- The model is served by the plugin at `/spazho/packs/<pack>/<version>/<file>.glb`, cached for a year.

© Serafino Christian. GPL-2.0-or-later.
