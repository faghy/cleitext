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

/** Every pack the site may use: the free ones first, then those of other plugins. */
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
        seen.add(pack.id);
        out.push(pack);
      }
    } catch (error) {
      warn(`A Spazho pack source failed: ${String(error)}`);
    }
  }
  return out;
}
