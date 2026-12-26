/**
 * Spazho's catalog of environments ("packs"): the free ones shipped in
 * `public/packs/<id>/`, and those other plugins add (Spazho Pro) through the
 * server API kept on `globalThis` under `Symbol.for('cleitext.spazho')`, set
 * up again whenever plugins reload. Spazho Pro requires Spazho, so it loads
 * after it and finds the API in its own `setup`.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { FieldDefinition, FieldValues } from '@cleitext/plugin-sdk';
import { parseSpace, type Space, type Text } from './format/space.ts';

export interface Pack {
  id: string;
  version: string;
  /** Free packs ship with Spazho; Pro packs come with Spazho Pro. */
  tier: 'free' | 'pro';
  name: Text;
  description: Text;
  /** The space as the pack draws it: viewpoints, hotspots without targets, slots. */
  space: Space;
  /** Folder of the pack's files on the server (scene.glb, LICENSES.json…). */
  dir: string;
  /** The still of the place for the classic page (`preview.webp`, 0.2.0), when the pack has one. */
  preview?: string;
}

export interface SpazhoServerApi {
  version: 1;
  /** Packs added by other plugins: the first with a given id wins over later ones. */
  packs: (() => Pack[])[];
  /** The address of the Spazho Pro page shown in the invitation. */
  upgradeUrl: string;
}

/** The service Spazho Pro offers on the sites where it is active (0.5.0). */
export const PRO_SERVICE = 'spazho.pro';

/** A button beside «Open the page» on a point (0.5.0): add to cart, book… */
export interface ProAction {
  label: string;
  /** An address of the site or https; or `entry`, a page of the site Spazho resolves. */
  href?: string;
  entry?: string;
}

/** What Spazho Pro changes in a site's space when it is shown (0.5.0). */
export interface ProPrepared {
  /** Colours by slot id (`color` slots), and the place's own colours. */
  colors?: Record<string, string>;
  accent?: string;
  warm?: string;
  /** Buttons by hotspot id. */
  actions?: Record<string, ProAction>;
  /** The floor plan of the place, to move around from above. */
  plan?: boolean;
  /** Counts the visitors' paths: places, points and buttons, without cookies. */
  track?: boolean;
}

/** One step of a visitor, as the viewer sends it: no cookie, no id, no address. */
export interface TrackEvent {
  /** `v` a place reached (from `from`), `h` a point opened, `a` a point's button, `p` the video played. */
  kind: 'v' | 'h' | 'a' | 'p';
  pack: string;
  id: string;
  from?: string;
}

export interface ProStats {
  days: number;
  /** By id: how many times, in the last `days` days. */
  places: Record<string, number>;
  points: Record<string, number>;
  actions: Record<string, number>;
  /** `from>to`: how many times. */
  paths: Record<string, number>;
  plays: number;
}

/**
 * The functions of `spazho.pro` (each takes the site id first, plain data
 * in and out). Fields are added to the pack's form and saved with it, with
 * names starting `p_`; `prepare` reads them back.
 */
export type SpazhoProService = {
  fields(
    siteId: string,
    pack: { id: string; tier: 'free' | 'pro'; space: Space },
  ): FieldDefinition[];
  /** `space` is the pack's own (hotspots without the site's targets). */
  prepare(
    siteId: string,
    input: { pack: string; space: Space; values: FieldValues; locale: string; prefix: string },
  ): Promise<ProPrepared>;
  track(siteId: string, events: TrackEvent[]): Promise<void>;
  stats(siteId: string, pack: string): Promise<ProStats>;
};

const KEY = Symbol.for('cleitext.spazho');

export function installServerApi(): SpazhoServerApi {
  const api: SpazhoServerApi = {
    version: 1,
    packs: [],
    upgradeUrl: 'https://cleitext.com/plugins/spazho-pro',
  };
  (globalThis as unknown as Record<symbol, unknown>)[KEY] = api;
  return api;
}

/** The free packs: what each ships, besides its space.json. */
const FREE: { id: string; description: Text }[] = [
  {
    id: 'datacenter',
    description: {
      it: 'Una sala server con un corridoio fra due file di armadi e uno schermo in fondo: per software, servizi online, hosting.',
      en: 'A server room with an aisle between two rows of racks and a screen at the end: for software, online services, hosting.',
    },
  },
  {
    id: 'office',
    description: {
      it: 'Uno studio luminoso e realistico con scrivania, monitor, televisore, calendario, schedario, agenda e porta: per studi, consulenti, servizi alle aziende.',
      en: 'A bright, lifelike office with a desk, a monitor, a TV, a calendar, a filing cabinet, a diary and the door: for practices, consultants, business services.',
    },
  },
];

/** Reads the free packs from `root` (`public/packs`). A broken pack is left out and reported. */
export function freePacks(root: string, warn: (message: string) => void = () => {}): Pack[] {
  const packs: Pack[] = [];
  for (const { id, description } of FREE) {
    const dir = path.join(root, id);
    try {
      const space = parseSpace(JSON.parse(readFileSync(path.join(dir, 'space.json'), 'utf8')));
      packs.push({
        id,
        version: space.basedOn?.version ?? '1.0.0',
        tier: 'free',
        name: space.name,
        description,
        space,
        dir,
        ...(existsSync(path.join(dir, 'preview.webp')) ? { preview: 'preview.webp' } : {}),
      });
    } catch (error) {
      warn(`Spazho pack ${id} cannot be read: ${String(error)}`);
    }
  }
  return packs;
}

/** Spaces of other plugins' packs, checked once each (0.5.0): null when not valid. */
const checked = new WeakMap<object, Space | null>();
function checkedSpace(space: unknown): Space | null {
  if (!space || typeof space !== 'object') return null;
  if (!checked.has(space)) {
    try {
      checked.set(space, parseSpace(space));
    } catch {
      checked.set(space, null);
    }
  }
  return checked.get(space) ?? null;
}

/**
 * Every pack the site may use: the free ones first, then those of other
 * plugins, whose spaces are checked with the format's rules (0.5.0).
 */
export function allPacks(
  free: Pack[],
  api: SpazhoServerApi,
  warn: (message: string) => void = () => {},
): Pack[] {
  const seen = new Set(free.map((p) => p.id));
  const out = [...free];
  for (const source of api.packs) {
    try {
      for (const pack of source()) {
        if (seen.has(pack.id)) continue;
        const space = checkedSpace(pack.space);
        if (!space) {
          warn(`Spazho pack ${String(pack.id)} is not a valid space: left out.`);
          continue;
        }
        seen.add(pack.id);
        out.push(space === pack.space ? pack : { ...pack, space });
      }
    } catch (error) {
      warn(`A Spazho pack source failed: ${String(error)}`);
    }
  }
  return out;
}
