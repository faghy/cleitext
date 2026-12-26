# Spazho space format, version 1

One JSON document (`space.json`) describes a place a visitor can move through: where they can stand, where they can go next, what they can click, and which parts of the place a site can personalize. The same document serves three kinds of environment:

| `environment.type` | Phase | What draws the place                                       |
| ------------------ | :---: | ---------------------------------------------------------- |
| `model`            |   2   | A glTF 2.0 binary file (`.glb`) made by us or a CC0 source |
| `panorama`         |   1   | One equirectangular 360° photo per viewpoint               |
| `splat`            |   3   | A Gaussian splatting scan (reserved: no renderer yet)      |

The **engine never needs the network to understand the place**: everything it draws is named in this document, and everything it links to is resolved by the server before the page is sent.

## Packs and site spaces

- A **pack** is a `space.json` shipped with its files and a `LICENSES.json` (an environment such as `datacenter`). Its hotspots have no target yet: they carry a `suggest` role (`features`, `download`, …) that the admin uses to propose content.
- A **site space** is the same document stored by the plugin for one site, with `basedOn` naming the pack and version it came from, the targets chosen by the owner and the slot values. Updating the pack replaces geometry, viewpoints and slots definitions; targets, slot values and hidden hotspots are kept by `id`.
- A 360° tour has no pack: the site space holds its own panoramas.

## Coordinates

- Right-handed, **metres**, **+Y up**, as glTF.
- **yaw** in degrees, 0 = looking toward −Z, growing clockwise seen from above (90 = toward +X). **pitch** in degrees, −90…90, positive up. **fov** is the vertical field of view in degrees, 30…100.
- Panoramas: the centre column of the picture faces yaw 0 + `panorama.yawOffset`.
- Every hotspot has a world `position`. For a panorama it is a point in front of the viewpoint (the editor puts it 3 m away in the clicked direction), so hotspots, links and the HTML list work the same way in every environment.

## Document

```json
{
  "format": "spazho.space",
  "version": 1,
  "id": "datacenter",
  "name": { "it": "Data center", "en": "Data center" },
  "basedOn": { "pack": "datacenter", "version": "1.0.0" },
  "environment": { "type": "model", "src": "scene.glb", "background": "#0f1312" },
  "start": "ingresso",
  "viewpoints": [
    {
      "id": "ingresso",
      "label": { "it": "Ingresso", "en": "Entrance" },
      "position": [0, 1.6, 3.4],
      "view": { "yaw": 0, "pitch": -4, "fov": 60 },
      "links": ["corridoio"]
    }
  ],
  "hotspots": [
    {
      "id": "funzioni",
      "label": { "it": "Funzioni", "en": "Features" },
      "position": [-1.1, 1.5, 0.9],
      "from": ["ingresso", "corridoio"],
      "suggest": "features",
      "target": { "kind": "entry", "id": "3f6c…" }
    }
  ],
  "slots": [
    {
      "id": "schermo",
      "node": "slot_screen",
      "kind": "image",
      "label": { "it": "Schermo in fondo", "en": "Screen at the end" }
    }
  ]
}
```

### Top level

| Field         | Required | Meaning                                                       |
| ------------- | :------: | ------------------------------------------------------------- |
| `format`      |    ✅    | Always `"spazho.space"`.                                      |
| `version`     |    ✅    | Format version: `1`. A reader refuses a higher major version. |
| `id`          |    ✅    | Identifier (see Identifiers).                                 |
| `name`        |    ✅    | Text by language.                                             |
| `basedOn`     |          | `{ pack, version }` for a site space made from a pack.        |
| `environment` |    ✅    | What draws the place (below).                                 |
| `start`       |    ✅    | Id of the viewpoint where visitors arrive.                    |
| `viewpoints`  |    ✅    | 1…200 viewpoints.                                             |
| `hotspots`    |          | 0…500 hotspots.                                               |
| `slots`       |          | 0…100 personalizable parts.                                   |

### `environment`

| `type`     | Fields                                                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model`    | `src`: the `.glb` file. `background`: colour behind the model (`#rrggbb`). `accent`, `warm`: the place's colours, for its buttons and the section under it (0.2.0). `plan` (0.5.0): the floor plan, `{ "rooms": [[[x, z], …], …] }`, each room a polygon of 3 to 64 corners on the floor, in metres (at most 32 rooms); the viewer draws it with the viewpoints, from above. |
| `panorama` | No file here: each viewpoint has its own `panorama`.                                                                                                                                                                                                                                                                                                                         |
| `splat`    | `src`: the scan file. Reserved for phase 3; readers of version 1 show the HTML list instead.                                                                                                                                                                                                                                                                                 |

### Viewpoints

| Field      |    Required    | Meaning                                                                                                                                                      |
| ---------- | :------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`       |       ✅       | Identifier, also the address of the viewpoint (`…/spazio/datacenter/ingresso`).                                                                              |
| `label`    |       ✅       | Text by language: shown in the list of places and read by screen readers.                                                                                    |
| `position` |       ✅       | `[x, y, z]`, where the eye is.                                                                                                                               |
| `view`     |       ✅       | `{ yaw, pitch, fov? }`: where the visitor looks on arrival.                                                                                                  |
| `portrait` |                | `{ position }` (0.2.0): where the eye stands instead on a screen taller than wide (a phone held upright), to keep in view what the narrow picture would cut. |
| `links`    |                | Ids of the viewpoints reachable from here. Links are one-way: write both ends for a two-way passage.                                                         |
| `panorama` | for `panorama` | `{ sources: [{ src, width }], yawOffset? }`: the same photo at several widths (2048, 4096, 8192); the engine picks the one the device can afford.            |

### Hotspots

| Field      | Required | Meaning                                                                                                                                                                                                                                                  |
| ---------- | :------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       |    ✅    | Identifier, also the address of the open panel (`…/spazio/datacenter/ingresso#funzioni`).                                                                                                                                                                |
| `label`    |    ✅    | Text by language, always written on the button: no icon-only hotspots.                                                                                                                                                                                   |
| `position` |    ✅    | `[x, y, z]` of the button.                                                                                                                                                                                                                               |
| `from`     |          | Viewpoints where the button is shown; missing means every viewpoint. A `play` hotspot (the remote) is shown from every viewpoint all the same.                                                                                                           |
| `suggest`  |          | Role proposed by a pack: `home`, `features`, `download`, `docs`, `integration`, `pricing`, `contact`, `booking`, `shop`, `about`, or `x-…` for a custom one.                                                                                             |
| `target`   |          | What the button opens (below); `null` or missing in a pack. A hotspot without a target is not shown to visitors.                                                                                                                                         |
| `hidden`   |          | `true`: the owner turned it off.                                                                                                                                                                                                                         |
| `node`     |          | (0.4.0) The object of the model this point is: tapping it does what the point does (the TV remote plays the video).                                                                                                                                      |
| `read`     |          | (0.4.0) `{ node }`: a flat surface of the model (one quad, or a grid of cells, with UVs 0…1 as a picture) where the page is read: the eye moves in front of it and the page's text is drawn on it, page by page. While closed it shows the page's title. |

**Targets**

| `kind`      | Fields           | Opens                                                                                                               |
| ----------- | ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| `entry`     | `id`             | A page, post, product or any other entry of the site.                                                               |
| `term`      | `taxonomy`, `id` | A category, tag or product category.                                                                                |
| `url`       | `href`           | An `https:` or `http:` address, or a path of the site starting with `/`.                                            |
| `viewpoint` | `id`             | Moves to another viewpoint of the same space.                                                                       |
| `play`      | `slot`           | Plays or pauses the video of a `video` slot (0.2.0): a pack's remote control. Shown only when the slot has a video. |

Agenda bookings and forms are linked through the page that contains their block (`entry`). The server resolves `entry` and `term` targets into `{ title, excerpt, image, url }` when it builds the page; a target whose entry is gone or not published is dropped, never shown broken.

### Slots

Parts of a model a site personalizes without opening Blender.

| Field   | Required | Meaning                                                                                                                                                                    |
| ------- | :------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`    |    ✅    | Identifier.                                                                                                                                                                |
| `node`  |    ✅    | Name of the glTF node or material to change; by convention `slot_*` (picture) or `tint_*` (colour).                                                                        |
| `kind`  |    ✅    | `image`, `color`, `text` or `video` (0.2.0).                                                                                                                               |
| `label` |    ✅    | Text by language, for the admin.                                                                                                                                           |
| `value` |          | `image`: an address; `color`: `#rrggbb`; `text`: text by language; `video`: `{ src, poster? }`, an MP4 played on the node by a `play` target. Missing: the pack's default. |

## Rules shared by every field

- **Identifiers**: `^[a-z0-9][a-z0-9-]{0,63}$`, unique among viewpoints, among hotspots and among slots.
- **Text by language**: an object of language codes (`it`, `en`, `pt-br`) to strings, at least one not empty, at most 200 characters for labels and names.
- **Addresses of files** (`src`, image values): a relative path inside the pack (`scene.glb`, `img/screen.webp`, never `..`), a path of the site starting with `/`, or `https:`. Nothing else, so a document can never point the browser at `javascript:` or `data:`.
- **Numbers** are finite. Positions stay within ±10 000 m.
- Unknown fields are refused in version 1, so a typo never passes silently; later versions add fields with a new `version`.

## `LICENSES.json`

Every file of a pack is listed with where it comes from. A file that is not listed is not published.

```json
{
  "files": [
    {
      "path": "scene.glb",
      "license": "CC0-1.0",
      "author": "Cleitext",
      "source": "tools/packs/datacenter.ts (generated)",
      "date": "2026-12-21",
      "sha256": "…"
    }
  ]
}
```

`license` is an SPDX identifier; only `CC0-1.0` and licences of our own work are accepted in packs. For an outside source, `source` is its address and a copy of the licence page is kept next to the pack.
