/**
 * The Spazho space format, version 1 (docs/FORMAT.md): types, validation and
 * the geometry helpers that every environment shares.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */

export const FORMAT = 'spazho.space';
export const VERSION = 1;

export type Vec3 = [number, number, number];
export type Text = Record<string, string>;

export interface View {
  yaw: number;
  pitch: number;
  fov?: number;
}

export interface PanoramaSource {
  src: string;
  width: number;
}

export interface Viewpoint {
  id: string;
  label: Text;
  position: Vec3;
  view: View;
  links?: string[];
  panorama?: { sources: PanoramaSource[]; yawOffset?: number };
  /** Where the eye stands on a screen taller than wide (0.2.0), to see what matters. */
  portrait?: { position: Vec3 };
}

export type Target =
  | { kind: 'entry'; id: string }
  | { kind: 'term'; taxonomy: string; id: string }
  | { kind: 'url'; href: string }
  | { kind: 'viewpoint'; id: string }
  /** Plays or pauses the video of a slot (a pack's remote control, 0.2.0). */
  | { kind: 'play'; slot: string };

export interface Hotspot {
  id: string;
  label: Text;
  position: Vec3;
  from?: string[];
  suggest?: string;
  target?: Target | null;
  hidden?: boolean;
  /** The object in the model this point is (0.4.0): clicking it does what the point does. */
  node?: string;
  /**
   * Where the page is read in the scene (0.4.0): a flat surface of the model
   * (a quad with UVs 0…1, e.g. a calendar's page). The eye moves in front of
   * it and the page's text is drawn on it; while closed it shows the title.
   */
  read?: { node: string };
}

/** The value of a `video` slot: an MP4 and the picture shown before it plays. */
export interface VideoValue {
  src: string;
  poster?: string;
}
export interface Slot {
  id: string;
  node: string;
  kind: 'image' | 'color' | 'text' | 'video';
  label: Text;
  value?: string | Text | VideoValue;
}

export type Environment =
  | {
      type: 'model';
      src: string;
      background?: string;
      /** The place's colours, for its buttons and the section under it (0.2.0). */
      accent?: string;
      warm?: string;
      /** The floor plan (0.5.0): each room's outline on the floor, as [x, z] corners in metres. */
      plan?: Plan;
    }
  | { type: 'panorama' }
  | { type: 'splat'; src: string };

/** A floor plan seen from above (0.5.0): rooms as polygons of [x, z] corners. */
export interface Plan {
  rooms: [number, number][][];
}

export interface Space {
  format: typeof FORMAT;
  version: number;
  id: string;
  name: Text;
  basedOn?: { pack: string; version: string };
  environment: Environment;
  start: string;
  viewpoints: Viewpoint[];
  hotspots?: Hotspot[];
  slots?: Slot[];
}

export interface Problem {
  /** Where, as a JSON path: `viewpoints[2].links[0]`. */
  path: string;
  message: string;
}

export const LIMITS = {
  viewpoints: 200,
  hotspots: 500,
  slots: 100,
  text: 200,
  coordinate: 10_000,
  rooms: 32,
  corners: 64,
};
export const ROLES = [
  'home',
  'features',
  'download',
  'docs',
  'integration',
  'pricing',
  'contact',
  'booking',
  'shop',
  'about',
] as const;

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const LANG = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const SLOT_NODE = /^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A file address is safe when it is a relative path inside the pack, a path of
 * the site or an https address: never `..`, `javascript:`, `data:` or another host
 * over plain http.
 */
/** Control characters (U+0000–U+001F) or a backslash, which browsers read as a slash. */
function hasControlOrBackslash(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x5c) return true;
  }
  return false;
}

export function isSafeSrc(src: unknown): src is string {
  if (typeof src !== 'string' || src.length === 0 || src.length > 2000) return false;
  if (hasControlOrBackslash(src)) return false;
  if (src.startsWith('https://')) {
    try {
      return new URL(src).protocol === 'https:';
    } catch {
      return false;
    }
  }
  if (src.startsWith('//')) return false;
  const path = src.split(/[?#]/)[0]!;
  if (path.split('/').some((part) => part === '..' || part === '.')) return false;
  if (src.startsWith('/')) return true;
  return /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(path) && !/^[a-z][a-z0-9+.-]*:/i.test(src);
}

/** Link targets also accept plain http addresses of other sites. */
export function isSafeHref(href: unknown): href is string {
  if (typeof href !== 'string' || href.length === 0 || href.length > 2000) return false;
  if (hasControlOrBackslash(href)) return false;
  if (href.startsWith('/')) return !href.startsWith('//');
  try {
    const url = new URL(href);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

class Checker {
  problems: Problem[] = [];

  add(path: string, message: string) {
    this.problems.push({ path, message });
  }

  /** Refuses fields the format does not know, so typos never pass silently. */
  known(value: Record<string, unknown>, path: string, fields: string[]) {
    for (const key of Object.keys(value))
      if (!fields.includes(key)) this.add(join(path, key), 'unknown field');
  }

  id(value: unknown, path: string): value is string {
    if (typeof value !== 'string' || !ID.test(value)) {
      this.add(path, 'must be an identifier: lowercase letters, digits and hyphens, at most 64');
      return false;
    }
    return true;
  }

  text(value: unknown, path: string) {
    if (!isObject(value)) return this.add(path, 'must be text by language, e.g. { "it": "…" }');
    let filled = 0;
    for (const [lang, s] of Object.entries(value)) {
      if (!LANG.test(lang)) this.add(join(path, lang), 'not a language code');
      else if (typeof s !== 'string') this.add(join(path, lang), 'must be a string');
      else if (s.length > LIMITS.text)
        this.add(join(path, lang), `longer than ${LIMITS.text} characters`);
      else if (s.trim()) filled++;
    }
    if (!filled) this.add(path, 'needs the text in at least one language');
  }

  number(value: unknown, path: string, min: number, max: number): value is number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      this.add(path, `must be a number from ${min} to ${max}`);
      return false;
    }
    return true;
  }

  vec3(value: unknown, path: string) {
    if (!Array.isArray(value) || value.length !== 3)
      return this.add(path, 'must be [x, y, z] in metres');
    value.forEach((n, i) => this.number(n, `${path}[${i}]`, -LIMITS.coordinate, LIMITS.coordinate));
  }

  list(value: unknown, path: string, max: number): unknown[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      this.add(path, 'must be a list');
      return [];
    }
    if (value.length > max) this.add(path, `at most ${max} items`);
    return value;
  }

  unique(ids: (string | undefined)[], path: string, what: string) {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (id === undefined) return;
      if (seen.has(id)) this.add(`${path}[${i}].id`, `another ${what} has the id "${id}"`);
      seen.add(id);
    });
  }
}

function join(path: string, key: string) {
  return path ? `${path}.${key}` : key;
}

/**
 * Checks a document against version 1 of the format. Returns every problem
 * found (an empty list when the document is valid), never throws.
 */
export function validateSpace(doc: unknown): Problem[] {
  const c = new Checker();
  if (!isObject(doc)) {
    c.add('', 'must be a JSON object');
    return c.problems;
  }
  c.known(doc, '', [
    'format',
    'version',
    'id',
    'name',
    'basedOn',
    'environment',
    'start',
    'viewpoints',
    'hotspots',
    'slots',
  ]);
  if (doc.format !== FORMAT) c.add('format', `must be "${FORMAT}"`);
  if (doc.version !== VERSION) {
    c.add('version', `this reader knows version ${VERSION}`);
    return c.problems;
  }
  c.id(doc.id, 'id');
  c.text(doc.name, 'name');

  if (doc.basedOn !== undefined) {
    const b = doc.basedOn;
    if (!isObject(b)) c.add('basedOn', 'must be { pack, version }');
    else {
      c.known(b, 'basedOn', ['pack', 'version']);
      c.id(b.pack, 'basedOn.pack');
      if (typeof b.version !== 'string' || !VERSION_RE.test(b.version))
        c.add('basedOn.version', 'must be a version such as 1.0.0');
    }
  }

  const env = doc.environment;
  let type: string | undefined;
  if (!isObject(env)) c.add('environment', 'must be an object with a type');
  else {
    type = env.type as string;
    if (type === 'model') {
      c.known(env, 'environment', ['type', 'src', 'background', 'accent', 'warm', 'plan']);
      if (!isSafeSrc(env.src)) c.add('environment.src', 'must be a safe file address');
      for (const name of ['background', 'accent', 'warm'])
        if (env[name] !== undefined && (typeof env[name] !== 'string' || !COLOR.test(env[name])))
          c.add(`environment.${name}`, 'must be a colour such as #0f1312');
      if (env.plan !== undefined) {
        const plan = env.plan;
        if (!isObject(plan)) c.add('environment.plan', 'must be { rooms }');
        else {
          c.known(plan, 'environment.plan', ['rooms']);
          const rooms = c.list(plan.rooms, 'environment.plan.rooms', LIMITS.rooms);
          rooms.forEach((room, i) => {
            const p = `environment.plan.rooms[${i}]`;
            const corners = c.list(room, p, LIMITS.corners);
            if (Array.isArray(room) && room.length < 3) c.add(p, 'needs at least three corners');
            corners.forEach((corner, j) => {
              const ok =
                Array.isArray(corner) &&
                corner.length === 2 &&
                corner.every(
                  (n) =>
                    typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= LIMITS.coordinate,
                );
              if (!ok) c.add(`${p}[${j}]`, 'must be [x, z] in metres');
            });
          });
        }
      }
    } else if (type === 'panorama') {
      c.known(env, 'environment', ['type']);
    } else if (type === 'splat') {
      c.known(env, 'environment', ['type', 'src']);
      if (!isSafeSrc(env.src)) c.add('environment.src', 'must be a safe file address');
    } else c.add('environment.type', 'must be model, panorama or splat');
  }

  // Viewpoints
  if (!Array.isArray(doc.viewpoints) || doc.viewpoints.length === 0)
    c.add('viewpoints', 'needs at least one viewpoint');
  const viewpoints = c.list(doc.viewpoints, 'viewpoints', LIMITS.viewpoints);
  const vpIds = new Set<string>();
  viewpoints.forEach((vp) => {
    if (isObject(vp) && typeof vp.id === 'string') vpIds.add(vp.id);
  });
  viewpoints.forEach((vp, i) => {
    const p = `viewpoints[${i}]`;
    if (!isObject(vp)) return c.add(p, 'must be an object');
    c.known(vp, p, ['id', 'label', 'position', 'view', 'links', 'panorama', 'portrait']);
    if (vp.portrait !== undefined) {
      if (!isObject(vp.portrait)) c.add(`${p}.portrait`, 'must be { position }');
      else {
        c.known(vp.portrait, `${p}.portrait`, ['position']);
        c.vec3(vp.portrait.position, `${p}.portrait.position`);
      }
    }
    c.id(vp.id, `${p}.id`);
    c.text(vp.label, `${p}.label`);
    c.vec3(vp.position, `${p}.position`);
    if (!isObject(vp.view)) c.add(`${p}.view`, 'must be { yaw, pitch, fov? }');
    else {
      c.known(vp.view, `${p}.view`, ['yaw', 'pitch', 'fov']);
      c.number(vp.view.yaw, `${p}.view.yaw`, -360, 360);
      c.number(vp.view.pitch, `${p}.view.pitch`, -90, 90);
      if (vp.view.fov !== undefined) c.number(vp.view.fov, `${p}.view.fov`, 30, 100);
    }
    c.list(vp.links, `${p}.links`, LIMITS.viewpoints).forEach((link, j) => {
      const lp = `${p}.links[${j}]`;
      if (!c.id(link, lp)) return;
      if (!vpIds.has(link)) c.add(lp, `no viewpoint has the id "${link}"`);
      else if (link === vp.id) c.add(lp, 'a viewpoint cannot link to itself');
    });
    if (type === 'panorama') {
      const pano = vp.panorama;
      if (!isObject(pano))
        c.add(`${p}.panorama`, 'a panorama space needs a photo for every viewpoint');
      else {
        c.known(pano, `${p}.panorama`, ['sources', 'yawOffset']);
        const sources = c.list(pano.sources, `${p}.panorama.sources`, 8);
        if (sources.length === 0) c.add(`${p}.panorama.sources`, 'needs at least one photo');
        sources.forEach((s, j) => {
          const sp = `${p}.panorama.sources[${j}]`;
          if (!isObject(s)) return c.add(sp, 'must be { src, width }');
          c.known(s, sp, ['src', 'width']);
          if (!isSafeSrc(s.src)) c.add(`${sp}.src`, 'must be a safe file address');
          if (c.number(s.width, `${sp}.width`, 256, 32768) && !Number.isInteger(s.width))
            c.add(`${sp}.width`, 'must be a whole number of pixels');
        });
        if (pano.yawOffset !== undefined)
          c.number(pano.yawOffset, `${p}.panorama.yawOffset`, -360, 360);
      }
    } else if (vp.panorama !== undefined) c.add(`${p}.panorama`, 'only for panorama spaces');
  });
  c.unique(
    viewpoints.map((vp) => (isObject(vp) && typeof vp.id === 'string' ? vp.id : undefined)),
    'viewpoints',
    'viewpoint',
  );
  if (c.id(doc.start, 'start') && !vpIds.has(doc.start as string))
    c.add('start', `no viewpoint has the id "${doc.start}"`);

  const videoSlots = new Set<string>();
  for (const s of Array.isArray(doc.slots) ? doc.slots : [])
    if (isObject(s) && s.kind === 'video' && typeof s.id === 'string') videoSlots.add(s.id);
  // Hotspots
  const hotspots = c.list(doc.hotspots, 'hotspots', LIMITS.hotspots);
  hotspots.forEach((h, i) => {
    const p = `hotspots[${i}]`;
    if (!isObject(h)) return c.add(p, 'must be an object');
    c.known(h, p, [
      'id',
      'label',
      'position',
      'from',
      'suggest',
      'target',
      'hidden',
      'node',
      'read',
    ]);
    if (h.node !== undefined && !(typeof h.node === 'string' && SLOT_NODE.test(h.node)))
      c.add(`${p}.node`, 'must be the name of a node of the model');
    if (h.read !== undefined) {
      if (!isObject(h.read)) c.add(`${p}.read`, 'must be an object');
      else {
        c.known(h.read, `${p}.read`, ['node']);
        if (!(typeof h.read.node === 'string' && SLOT_NODE.test(h.read.node)))
          c.add(`${p}.read.node`, 'must be the name of a node of the model');
      }
    }
    c.id(h.id, `${p}.id`);
    c.text(h.label, `${p}.label`);
    c.vec3(h.position, `${p}.position`);
    c.list(h.from, `${p}.from`, LIMITS.viewpoints).forEach((v, j) => {
      if (c.id(v, `${p}.from[${j}]`) && !vpIds.has(v as string))
        c.add(`${p}.from[${j}]`, `no viewpoint has the id "${v}"`);
    });
    if (
      h.suggest !== undefined &&
      !(ROLES as readonly unknown[]).includes(h.suggest) &&
      !(typeof h.suggest === 'string' && /^x-[a-z0-9-]{1,40}$/.test(h.suggest))
    )
      c.add(`${p}.suggest`, `must be one of ${ROLES.join(', ')} or x-…`);
    if (h.hidden !== undefined && typeof h.hidden !== 'boolean')
      c.add(`${p}.hidden`, 'must be true or false');
    if (h.target !== undefined && h.target !== null)
      checkTarget(c, h.target, `${p}.target`, vpIds, videoSlots);
  });
  c.unique(
    hotspots.map((h) => (isObject(h) && typeof h.id === 'string' ? h.id : undefined)),
    'hotspots',
    'hotspot',
  );

  // Slots
  const slots = c.list(doc.slots, 'slots', LIMITS.slots);
  slots.forEach((s, i) => {
    const p = `slots[${i}]`;
    if (!isObject(s)) return c.add(p, 'must be an object');
    c.known(s, p, ['id', 'node', 'kind', 'label', 'value']);
    c.id(s.id, `${p}.id`);
    if (typeof s.node !== 'string' || !SLOT_NODE.test(s.node))
      c.add(`${p}.node`, 'must be a glTF node name');
    c.text(s.label, `${p}.label`);
    if (s.kind === 'image') {
      if (s.value !== undefined && !isSafeSrc(s.value))
        c.add(`${p}.value`, 'must be a safe file address');
    } else if (s.kind === 'color') {
      if (s.value !== undefined && (typeof s.value !== 'string' || !COLOR.test(s.value)))
        c.add(`${p}.value`, 'must be a colour such as #0e6e68');
    } else if (s.kind === 'text') {
      if (s.value !== undefined) c.text(s.value, `${p}.value`);
    } else if (s.kind === 'video') {
      const v = s.value;
      if (v !== undefined) {
        if (!isObject(v)) c.add(`${p}.value`, 'must be { src, poster? }');
        else {
          c.known(v, `${p}.value`, ['src', 'poster']);
          if (!isSafeSrc(v.src)) c.add(`${p}.value.src`, 'must be a safe file address');
          if (v.poster !== undefined && !isSafeSrc(v.poster))
            c.add(`${p}.value.poster`, 'must be a safe file address');
        }
      }
    } else c.add(`${p}.kind`, 'must be image, color, text or video');
  });
  c.unique(
    slots.map((s) => (isObject(s) && typeof s.id === 'string' ? s.id : undefined)),
    'slots',
    'slot',
  );

  return c.problems;
}

function checkTarget(
  c: Checker,
  t: unknown,
  p: string,
  vpIds: Set<string>,
  videoSlots: Set<string>,
) {
  if (!isObject(t)) return c.add(p, 'must be an object with a kind');
  switch (t.kind) {
    case 'entry':
      c.known(t, p, ['kind', 'id']);
      if (typeof t.id !== 'string' || !t.id || t.id.length > 100)
        c.add(`${p}.id`, 'must be the id of an entry');
      break;
    case 'term':
      c.known(t, p, ['kind', 'taxonomy', 'id']);
      if (typeof t.taxonomy !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(t.taxonomy))
        c.add(`${p}.taxonomy`, 'must be a taxonomy name');
      if (typeof t.id !== 'string' || !t.id || t.id.length > 100)
        c.add(`${p}.id`, 'must be the id of a term');
      break;
    case 'url':
      c.known(t, p, ['kind', 'href']);
      if (!isSafeHref(t.href))
        c.add(`${p}.href`, 'must be an http(s) address or a path of the site');
      break;
    case 'viewpoint':
      c.known(t, p, ['kind', 'id']);
      if (c.id(t.id, `${p}.id`) && !vpIds.has(t.id as string))
        c.add(`${p}.id`, `no viewpoint has the id "${t.id}"`);
      break;
    case 'play':
      c.known(t, p, ['kind', 'slot']);
      if (c.id(t.slot, `${p}.slot`) && !videoSlots.has(t.slot as string))
        c.add(`${p}.slot`, `no video slot has the id "${t.slot}"`);
      break;
    default:
      c.add(`${p}.kind`, 'must be entry, term, url, viewpoint or play');
  }
}

/** The document as a Space, or an error listing what is wrong. */
export function parseSpace(doc: unknown): Space {
  const problems = validateSpace(doc);
  if (problems.length) {
    const list = problems
      .slice(0, 10)
      .map((p) => `${p.path || '(document)'}: ${p.message}`)
      .join('; ');
    throw new Error(`Invalid Spazho space: ${list}${problems.length > 10 ? '; …' : ''}`);
  }
  return doc as Space;
}

// ---------------------------------------------------------------------------
// Geometry shared by every environment

const RAD = Math.PI / 180;

/** Unit vector of a yaw/pitch (degrees): yaw 0 looks toward −Z, 90 toward +X. */
export function direction(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch * RAD);
  return [Math.sin(yaw * RAD) * cp, Math.sin(pitch * RAD), -Math.cos(yaw * RAD) * cp];
}

/** Yaw/pitch (degrees) of a direction; yaw in (−180, 180]. */
export function yawPitch(dir: Vec3): { yaw: number; pitch: number } {
  const [x, y, z] = dir;
  const len = Math.hypot(x, y, z) || 1;
  return {
    yaw: Math.atan2(x, -z) / RAD,
    pitch: Math.asin(Math.max(-1, Math.min(1, y / len))) / RAD,
  };
}

/** The point `distance` metres from `from`, looking at yaw/pitch: hotspots of panoramas. */
export function pointAt(from: Vec3, yaw: number, pitch: number, distance = 3): Vec3 {
  const d = direction(yaw, pitch);
  return [from[0] + d[0] * distance, from[1] + d[1] * distance, from[2] + d[2] * distance];
}

/** Text in the visitor's language, falling back to the first filled one. */
export function textIn(text: Text | undefined, locale: string): string {
  if (!text) return '';
  const base = locale.split('-')[0]!;
  return (
    text[locale]?.trim() ||
    text[base]?.trim() ||
    Object.values(text)
      .find((s) => s.trim())
      ?.trim() ||
    ''
  );
}

/** Hotspots a visitor sees from a viewpoint: with a target, not hidden, in `from`. */
export function hotspotsFrom(space: Space, viewpointId: string): Hotspot[] {
  return (space.hotspots ?? []).filter(
    (h) => h.target && !h.hidden && (!h.from || h.from.includes(viewpointId)),
  );
}
