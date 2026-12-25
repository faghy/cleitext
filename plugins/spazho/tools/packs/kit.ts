/**
 * The kit the environment generators share (0.5.0): a scene made of faces
 * and the boxes that cast shadows, light computed by casting rays (daylight
 * through windows on any wall and the sun's patch, ceiling panels, spots,
 * bulbs, the dark of corners) and baked into the vertex colours, textures
 * drawn from code, and the pack written with its licences and compressed
 * copies. The office (2.0.0) was the first room made this way; the rooms of
 * Spazho Pro use this kit.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng, writeGlb, type MeshNode, type Primitive } from '../glb.ts';
import { validateSpace, type Space } from '../../src/format/space.ts';

export type C = [number, number, number];
export type V = [number, number, number];

// ---------------------------------------------------------------------------
// Vectors

export function norm(v: V): V {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const lerpV = (a: V, b: V, t: number): V => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** A colour scaled, e.g. a darker shade of a wood. */
export const tint = (c: C, k: number): C => [c[0] * k, c[1] * k, c[2] * k];
/** Rounded to the millimetre, for space.json. */
export const at = (x: number, y: number, z: number): V => [
  Math.round(x * 1000) / 1000,
  Math.round(y * 1000) / 1000,
  Math.round(z * 1000) / 1000,
];

// ---------------------------------------------------------------------------
// Lights

/** A rectangle: its centre, the unit vectors along its width and height, and its size. */
export interface Rect {
  center: V;
  right: V;
  up: V;
  w: number;
  h: number;
}

export interface Lights {
  /** The room's box: walls darken the corners. */
  bounds: { min: V; max: V };
  ambient: { color: C; k: number };
  /** Daylight through glass; `inward` points into the room. */
  windows?: {
    rect: Rect;
    inward: V;
    sky: C;
    k: number;
    /** Towards the sun (out through the glass). */
    sun?: { dir: V; color: C; k: number };
  }[];
  /** Square ceiling panels shining down. */
  panels?: { at: V; size: number; color: C; k: number }[];
  /** Spots: a cone along `dir`, sharper as `power` grows. */
  spots?: { at: V; dir: V; power: number; color: C; k: number }[];
  /** Bulbs shining all around. */
  bulbs?: { at: V; color: C; k: number }[];
}

// ---------------------------------------------------------------------------
// The scene

export interface Opts {
  mat?: string;
  node?: string;
  emissive?: boolean;
  /** Casts shadows (default: yes). */
  occlude?: boolean;
  cell?: number;
  /** Turn around the vertical axis through the centre, degrees. */
  rotY?: number;
  /** Turn around the x axis through the centre, degrees (a slanted lid). */
  rotX?: number;
  /** Turn around the z axis through the centre, degrees. */
  rotZ?: number;
}

interface Face {
  p: V[];
  n: V;
  ns?: V[];
  base: C;
  mat: string;
  node: string;
  emissive?: boolean;
  uv?: number[][];
  cell: number;
}

interface Texture {
  name: string;
  png: Uint8Array;
  /** Metres one copy of the texture spans on a face without its own UVs. */
  span?: number;
}

export class Scene {
  readonly faces: Face[] = [];
  readonly occluders: { min: V; max: V }[] = [];
  private textures: Texture[] = [];
  /** Materials drawn with a flat colour (screens, sheets of paper). */
  private flat = new Map<string, [number, number, number, number]>();
  /** Materials never darker than this (pages stay readable). */
  private floorOf = new Map<string, number>();

  texture(name: string, png: Uint8Array, span?: number) {
    this.textures.push({ name, png, span });
  }
  flatColour(name: string, rgba: [number, number, number, number], atLeast?: number) {
    this.flat.set(name, rgba);
    if (atLeast) this.floorOf.set(name, atLeast);
  }

  face(p: V[], n: V, base: C, o: Opts = {}, uv?: number[][], ns?: V[]) {
    this.faces.push({
      p,
      n,
      ns,
      base,
      mat: o.mat ?? 'baked',
      node: o.node ?? 'room',
      emissive: o.emissive,
      uv,
      cell: o.cell ?? 0.3,
    });
  }

  /** A box; `which` picks the visible faces (x/X: −x/+x side, y/Y, z/Z). */
  box(c: V, s: V, base: C, which = 'xXyYzZ', o: Opts = {}) {
    const [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2];
    const turn = turner(o);
    const at_ = (x: number, y: number, z: number): V => add(c, turn([x, y, z]));
    const f: Record<string, [V[], V]> = {
      Z: [
        [at_(-hx, -hy, hz), at_(hx, -hy, hz), at_(hx, hy, hz), at_(-hx, hy, hz)],
        [0, 0, 1],
      ],
      z: [
        [at_(hx, -hy, -hz), at_(-hx, -hy, -hz), at_(-hx, hy, -hz), at_(hx, hy, -hz)],
        [0, 0, -1],
      ],
      X: [
        [at_(hx, -hy, hz), at_(hx, -hy, -hz), at_(hx, hy, -hz), at_(hx, hy, hz)],
        [1, 0, 0],
      ],
      x: [
        [at_(-hx, -hy, -hz), at_(-hx, -hy, hz), at_(-hx, hy, hz), at_(-hx, hy, -hz)],
        [-1, 0, 0],
      ],
      Y: [
        [at_(-hx, hy, hz), at_(hx, hy, hz), at_(hx, hy, -hz), at_(-hx, hy, -hz)],
        [0, 1, 0],
      ],
      y: [
        [at_(-hx, -hy, -hz), at_(hx, -hy, -hz), at_(hx, -hy, hz), at_(-hx, -hy, hz)],
        [0, -1, 0],
      ],
    };
    for (const k of which) this.face(f[k]![0], norm(turn(f[k]![1])), base, o);
    if (o.occlude !== false && !o.emissive) {
      const corners = [-1, 1].flatMap((a) =>
        [-1, 1].flatMap((b) => [-1, 1].map((d) => at_(a * hx, b * hy, d * hz))),
      );
      this.occluders.push(boundsOf(corners));
    }
  }

  /**
   * A cylinder (a cone with `top` ≠ `r`) along `axis` from `c`, the base
   * centre, for `h`; smooth sides, and the caps asked for ('t', 'b').
   */
  cyl(
    c: V,
    r: number,
    h: number,
    base: C,
    o: Opts & { axis?: 'x' | 'y' | 'z'; seg?: number; caps?: string; top?: number } = {},
  ) {
    const seg = o.seg ?? 16;
    const rt = o.top ?? r;
    const axis = o.axis ?? 'y';
    const map = (u: number, v: number, w: number): V =>
      axis === 'y' ? [u, w, v] : axis === 'x' ? [w, u, v] : [u, v, w];
    const sideN = (a: number): V => norm(map(Math.cos(a), Math.sin(a), (r - rt) / h));
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const p = (a: number, rr: number, w: number) =>
        add(c, map(Math.cos(a) * rr, Math.sin(a) * rr, w));
      const pts = [p(a0, r, 0), p(a1, r, 0), p(a1, rt, h), p(a0, rt, h)];
      const n0 = sideN(a0);
      const n1 = sideN(a1);
      const flip = axis === 'y';
      this.face(
        flip ? [pts[1]!, pts[0]!, pts[3]!, pts[2]!] : pts,
        norm(add(n0, n1)),
        base,
        { ...o, occlude: false },
        undefined,
        flip ? [n1, n0, n0, n1] : [n0, n1, n1, n0],
      );
      if (o.caps?.includes('t'))
        this.face(
          [add(c, map(0, 0, h)), p(a0, rt, h), p(a1, rt, h), p(a1, rt, h)],
          map(0, 0, 1),
          base,
          { ...o, occlude: false },
        );
      if (o.caps?.includes('b'))
        this.face([c, p(a1, r, 0), p(a0, r, 0), p(a0, r, 0)], map(0, 0, -1), base, {
          ...o,
          occlude: false,
        });
    }
    if (o.occlude !== false) {
      const m = Math.max(r, rt);
      const end = add(c, map(0, 0, h));
      const pad = map(m, m, 0).map((v) => (v ? m : 0)) as V;
      this.occluders.push({
        min: [0, 1, 2].map((i) => Math.min(c[i]!, end[i]!) - pad[i]!) as V,
        max: [0, 1, 2].map((i) => Math.max(c[i]!, end[i]!) + pad[i]!) as V,
      });
    }
  }

  /** A flat quad with a picture's UVs (bottom-left, bottom-right, top-right, top-left). */
  picture(c: V, right: V, up: V, w: number, h: number, base: C, o: Opts = {}, uv?: number[][]) {
    const r = mul(right, w / 2);
    const u = mul(up, h / 2);
    this.face(
      [sub(sub(c, r), u), sub(add(c, r), u), add(add(c, r), u), add(sub(c, r), u)],
      norm(cross(right, up)),
      base,
      { cell: this.flat.has(o.mat ?? '') || o.emissive ? 10 : 0.12, ...o, occlude: false },
      uv ?? [
        [0, 1],
        [1, 1],
        [1, 0],
        [0, 0],
      ],
    );
  }

  /** A wall, floor or ceiling as one face; the light splits it in cells. */
  plane(p: V[], n: V, base: C, mat: string, cell = 0.2, node = 'room') {
    this.face(p, n, base, { mat, cell, occlude: false, node });
  }

  /** A pot with long leaves, as bent ribbons. */
  plant(
    c: V,
    r: number,
    rb: number,
    height: number,
    leaves: number,
    colours: { pot: C; soil: C; leaf: C; leafLight: C },
  ) {
    const potH = Math.max(0.09, r * 1.6);
    this.cyl(c, rb, potH, colours.pot, { top: r, caps: '', seg: 16 });
    this.cyl(add(c, [0, potH - 0.02, 0]), r * 0.92, 0.001, colours.soil, {
      caps: 't',
      seg: 16,
      occlude: false,
    });
    const top = add(c, [0, potH - 0.02, 0]);
    for (let i = 0; i < leaves; i++) {
      const a = i * 2.399963 + 0.3; // golden angle
      const len = height * (0.45 + 0.55 * (((i * 37) % 11) / 11));
      const rise = 0.55 + 0.4 * (((i * 13) % 7) / 7);
      const dir: V = norm([Math.cos(a), rise * 2.2, Math.sin(a)]);
      const side: V = norm(cross(dir, [0, 1, 0]));
      const wid = 0.035 + 0.02 * ((i * 7) % 3);
      const col = i % 3 ? colours.leaf : colours.leafLight;
      const steps = 4;
      for (let s = 0; s < steps; s++) {
        const p0 = s / steps;
        const p1 = (s + 1) / steps;
        const bend = (t: number): V =>
          add(add(top, mul(dir, len * t)), [
            Math.cos(a) * len * t * t * 0.5,
            -len * t * t * 0.35,
            Math.sin(a) * len * t * t * 0.5,
          ]);
        const ww = (t: number) => wid * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08));
        const a0 = bend(p0);
        const a1 = bend(p1);
        const n = norm(cross(side, sub(a1, a0)));
        this.face(
          [
            sub(a0, mul(side, ww(p0))),
            add(a0, mul(side, ww(p0))),
            add(a1, mul(side, ww(p1))),
            sub(a1, mul(side, ww(p1))),
          ],
          n[1] < 0 ? mul(n, -1) : n,
          col,
          { occlude: false, cell: 1 },
        );
      }
    }
    // the foliage shades a little, around the stem: a box no wider than the pot,
    // so walls behind show no square shadow
    this.occluders.push({
      min: [c[0] - r, c[1] + potH, c[2] - r],
      max: [c[0] + r, c[1] + potH + height * 0.45, c[2] + r],
    });
  }

  // -------------------------------------------------------------------------
  // The light

  private hit(o: V, d: V, far: number): number {
    let best = far;
    for (const b of this.occluders) {
      let t0 = 0;
      let t1 = best;
      let ok = true;
      for (let i = 0; i < 3; i++) {
        const di = d[i]!;
        const oi = o[i]!;
        if (Math.abs(di) < 1e-9) {
          if (oi < b.min[i]! || oi > b.max[i]!) {
            ok = false;
            break;
          }
          continue;
        }
        let a = (b.min[i]! - oi) / di;
        let c = (b.max[i]! - oi) / di;
        if (a > c) [a, c] = [c, a];
        if (a > t0) t0 = a;
        if (c < t1) t1 = c;
        if (t0 > t1) {
          ok = false;
          break;
        }
      }
      if (ok && t0 < best) best = t0;
    }
    return best < far ? best : Infinity;
  }

  private lightAt(L: Lights, cache: Map<string, C>, p: V, n: V): C {
    const key = `${p.map((v) => Math.round(v * 2000)).join(',')}|${n.map((v) => Math.round(v * 100)).join(',')}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const o = add(p, mul(n, 0.004));
    const t1: V = Math.abs(n[1]) < 0.9 ? norm(cross(n, [0, 1, 0])) : norm(cross(n, [1, 0, 0]));
    const t2 = cross(n, t1);
    let open = 0;
    const FAR = 0.9;
    for (const h of HEMI) {
      const d = norm(add(add(mul(t1, h[0]), mul(t2, h[1])), mul(n, h[2])));
      const t = Math.min(this.hit(o, d, FAR), hitBox(L.bounds, o, d) * 1.6);
      open += t >= FAR ? 1 : Math.pow(t / FAR, 0.7);
    }
    const ao = open / HEMI.length;
    const e: C = [0, 0, 0];
    const light = (c: C, k: number) => {
      e[0] += c[0] * k;
      e[1] += c[1] * k;
      e[2] += c[2] * k;
    };
    light(L.ambient.color, L.ambient.k * (0.25 + 0.75 * ao) * (n[1] < -0.5 ? 1.35 : 1));
    for (const w of L.windows ?? []) {
      if (dot(sub(o, w.rect.center), w.inward) <= 0) continue;
      let sky = 0;
      const samples = rectSamples(w.rect, 5, 4);
      const area = (w.rect.w * w.rect.h) / samples.length;
      for (const q of samples) {
        const v = sub(q, o);
        const dist = Math.hypot(...v);
        const d = mul(v, 1 / dist);
        const cp = dot(n, d);
        const cw = -dot(d, w.inward);
        if (cp <= 0 || cw <= 0) continue;
        if (this.hit(o, d, dist - 0.05) !== Infinity) continue;
        sky += (cp * cw * area) / (dist * dist + 0.15);
      }
      light(w.sky, (w.k * sky) / Math.PI);
      const sun = w.sun;
      if (sun) {
        const cs = dot(n, sun.dir);
        const along = dot(sun.dir, w.inward);
        if (cs > 0 && along < 0) {
          const t = dot(sub(w.rect.center, o), w.inward) / along;
          const q = sub(add(o, mul(sun.dir, t)), w.rect.center);
          const inside =
            Math.abs(dot(q, w.rect.right)) < w.rect.w / 2 - 0.05 &&
            Math.abs(dot(q, w.rect.up)) < w.rect.h / 2 - 0.05;
          if (inside && this.hit(o, sun.dir, t - 0.05) === Infinity) light(sun.color, sun.k * cs);
        }
      }
    }
    for (const pn of L.panels ?? []) {
      let s = 0;
      const half = pn.size / 4;
      const area = (pn.size * pn.size) / 4;
      for (const dx of [-half, half])
        for (const dz of [-half, half]) {
          const q: V = [pn.at[0] + dx, pn.at[1] - 0.01, pn.at[2] + dz];
          const v = sub(q, o);
          const dist = Math.hypot(...v);
          const d = mul(v, 1 / dist);
          const cp = dot(n, d);
          const cw = d[1];
          if (cp <= 0 || cw <= 0) continue;
          if (this.hit(o, d, dist - 0.03) !== Infinity) continue;
          s += (cp * cw * area) / (dist * dist + 0.05);
        }
      light(pn.color, (pn.k * s) / Math.PI);
    }
    for (const sp of L.spots ?? []) {
      const v = sub(sp.at, o);
      const dist = Math.hypot(...v);
      const d = mul(v, 1 / dist);
      const cp = dot(n, d);
      const cone = -dot(d, sp.dir);
      if (cp > 0 && cone > 0 && this.hit(o, d, dist - 0.06) === Infinity)
        light(sp.color, (sp.k * cp * Math.pow(cone, sp.power)) / (dist * dist + 0.05));
    }
    for (const b of L.bulbs ?? []) {
      const v = sub(b.at, o);
      const dist = Math.hypot(...v);
      const d = mul(v, 1 / dist);
      const cp = dot(n, d);
      if (cp > 0 && this.hit(o, d, dist - 0.08) === Infinity)
        light(b.color, (b.k * cp) / (dist * dist + 0.08));
    }
    cache.set(key, e);
    return e;
  }

  // -------------------------------------------------------------------------
  // Writing

  /**
   * Lights the faces, writes scene.glb, space.json, LICENSES.json and the
   * compressed copies in `out`, and says what it made.
   */
  async write(o: {
    out: string;
    id: string;
    version: string;
    space: Space;
    lights: Lights;
    /** The generator, for LICENSES.json, e.g. «tools/packs/shop.ts». */
    source: string;
    license: string;
  }) {
    const problems = validateSpace(o.space);
    if (problems.length) throw new Error(JSON.stringify(problems, null, 2));
    const started = Date.now();
    const cache = new Map<string, C>();
    const textured = new Map(this.textures.map((t) => [t.name, t]));
    const meshes = new Map<string, Mesh>();
    const meshOf = (node: string, mat: string) => {
      const key = `${node}/${mat}`;
      let m = meshes.get(key);
      if (!m) meshes.set(key, (m = new Mesh(mat !== 'baked')));
      return m;
    };
    for (const f of this.faces) {
      const m = meshOf(f.node, f.mat);
      const [p0, p1, p2, p3] = f.p as [V, V, V, V];
      const nu = Math.max(1, Math.ceil(Math.hypot(...sub(p1, p0)) / f.cell));
      const nv = Math.max(1, Math.ceil(Math.hypot(...sub(p3, p0)) / f.cell));
      const span = textured.get(f.mat)?.span;
      const atLeast = this.floorOf.get(f.mat);
      const grid: number[][] = [];
      for (let j = 0; j <= nv; j++) {
        const row: number[] = [];
        for (let i = 0; i <= nu; i++) {
          const s = i / nu;
          const t = j / nv;
          const p = lerpV(lerpV(p0, p1, s), lerpV(p3, p2, s), t);
          const n = f.ns
            ? norm(lerpV(lerpV(f.ns[0]!, f.ns[1]!, s), lerpV(f.ns[3]!, f.ns[2]!, s), t))
            : f.n;
          let c: C;
          if (f.emissive) c = f.base;
          else {
            const e = this.lightAt(o.lights, cache, p, n);
            c = [
              tone(lin(f.base[0]) * e[0]),
              tone(lin(f.base[1]) * e[1]),
              tone(lin(f.base[2]) * e[2]),
            ];
            if (atLeast) c = c.map((v) => Math.max(v, atLeast)) as C;
          }
          let uv: number[] | undefined;
          if (f.uv) {
            const [a, b, cc, d] = f.uv as [number[], number[], number[], number[]];
            uv = [0, 1].map(
              (k) => (a[k]! * (1 - s) + b[k]! * s) * (1 - t) + (d[k]! * (1 - s) + cc[k]! * s) * t,
            );
          } else if (span) uv = planar(p, f.n, span);
          row.push(m.vertex(p, c, uv));
        }
        grid.push(row);
      }
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++) {
          const a = grid[j]![i]!;
          const b = grid[j]![i + 1]!;
          const c = grid[j + 1]![i + 1]!;
          const d = grid[j + 1]![i]!;
          if (a === b || b === c) m.indices.push(a, c, d);
          else m.indices.push(a, b, c, a, c, d);
        }
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    const names = [...new Set(['baked', ...this.faces.map((f) => f.mat)])];
    const images = this.textures.filter((t) => names.includes(t.name));
    const materials = names.map((name) => {
      const t = images.findIndex((x) => x.name === name);
      if (t >= 0) return { name, unlit: true, texture: t };
      const flat = this.flat.get(name);
      if (flat) return { name, unlit: true, color: flat };
      return { name, unlit: true };
    });
    const nodes = new Map<string, Primitive[]>();
    for (const [key, mesh] of meshes) {
      const [node, mat] = key.split('/') as [string, string];
      if (!mesh.indices.length) continue;
      nodes.set(node, [...(nodes.get(node) ?? []), mesh.primitive(names.indexOf(mat))]);
    }
    const glb = writeGlb(
      [...nodes].map(([name, primitives]): MeshNode => ({ name, primitives })),
      materials,
      images.map((t) => ({ name: t.name, png: t.png })),
      `Spazho ${o.id} pack ${o.version}`,
    );

    const pretty = async (value: unknown) => {
      const prettier = await import('prettier');
      const options = (await prettier.resolveConfig(join(o.out, 'space.json'))) ?? {};
      return prettier.format(JSON.stringify(value), { ...options, parser: 'json' });
    };
    mkdirSync(o.out, { recursive: true });
    const files: Record<string, Uint8Array | string> = {
      'scene.glb': glb,
      'space.json': await pretty(o.space),
    };
    if (existsSync(join(o.out, 'preview.webp')))
      files['preview.webp'] = readFileSync(join(o.out, 'preview.webp'));
    const today = new Date().toISOString().slice(0, 10);
    files['LICENSES.json'] = await pretty({
      files: Object.entries(files).map(([path, data]) => ({
        path,
        license: o.license,
        author: 'Cleitext',
        source:
          path === 'preview.webp'
            ? 'tools/packs/preview.ts (rendered from scene.glb, no outside source)'
            : `${o.source} (generated, no outside source)`,
        date: today,
        sha256: createHash('sha256').update(data).digest('hex'),
      })),
    });
    for (const [name, data] of Object.entries(files)) writeFileSync(join(o.out, name), data);
    const br = brotliCompressSync(glb, {
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
        [zlibConstants.BROTLI_PARAM_SIZE_HINT]: glb.length,
      },
    });
    writeFileSync(join(o.out, 'scene.glb.br'), br);
    writeFileSync(join(o.out, 'scene.glb.gz'), gzipSync(glb, { level: 9 }));
    const vertices = [...meshes.values()].reduce((n, m) => n + m.count, 0);
    const summary =
      `${o.id} ${o.version}: ${this.faces.length} faces, ${this.occluders.length} occluders, ` +
      `${vertices} vertices, light ${seconds} s, ` +
      `textures ${(images.reduce((n, t) => n + t.png.length, 0) / 1024).toFixed(0)} KB, ` +
      `scene.glb ${(glb.length / 1024).toFixed(0)} KB (br ${(br.length / 1024).toFixed(0)} KB)`;
    console.log(summary);
    return { glb: glb.length, br: br.length, vertices };
  }
}

function turner(o: Opts) {
  const ry = ((o.rotY ?? 0) * Math.PI) / 180;
  const rx = ((o.rotX ?? 0) * Math.PI) / 180;
  const rz = ((o.rotZ ?? 0) * Math.PI) / 180;
  return (v: V): V => {
    // x first (around the centre), then z, then y
    let [x, y, z] = v;
    [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
    return [x, y, z];
  };
}

function boundsOf(points: V[]) {
  return {
    min: [0, 1, 2].map((i) => Math.min(...points.map((v) => v[i]!))) as V,
    max: [0, 1, 2].map((i) => Math.max(...points.map((v) => v[i]!))) as V,
  };
}

/** Where a ray from inside the room's box meets its walls. */
function hitBox(b: { min: V; max: V }, o: V, d: V): number {
  let t = Infinity;
  for (let i = 0; i < 3; i++) {
    const di = d[i]!;
    if (Math.abs(di) < 1e-9) continue;
    for (const v of [b.min[i]!, b.max[i]!]) {
      const s = (v - o[i]!) / di;
      if (s > 1e-4 && s < t) t = s;
    }
  }
  return t;
}

function rectSamples(r: Rect, nx: number, ny: number): V[] {
  const out: V[] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++)
      out.push(
        add(
          r.center,
          add(mul(r.right, ((i + 0.5) / nx - 0.5) * r.w), mul(r.up, ((j + 0.5) / ny - 0.5) * r.h)),
        ),
      );
  return out;
}

// Cosine-weighted directions around +z, spread evenly.
const HEMI: V[] = Array.from({ length: 40 }, (_, i) => {
  const u = (i + 0.5) / 40;
  const phi = i * 2.399963;
  const r = Math.sqrt(u);
  return [r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)];
});

const lin = (v: number) => Math.pow(v, 2.2);
/** Linear light → display value, with a soft shoulder instead of clipping. */
function tone(x: number): number {
  const y = x < 0.7 ? x : 0.7 + 0.3 * (1 - Math.exp(-(x - 0.7) / 0.3));
  return Math.pow(Math.max(0, y), 1 / 2.2);
}

/** World-space UVs on the face's own plane, so a texture keeps its size. */
function planar(p: V, n: V, size: number): number[] {
  const a = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  if (a[1]! >= a[0]! && a[1]! >= a[2]!) return [p[0] / size, p[2] / size];
  if (a[0]! >= a[2]!) return [p[2] / size, -p[1] / size];
  return [p[0] / size, -p[1] / size];
}

class Mesh {
  positions: number[] = [];
  colors: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  private seen = new Map<string, number>();
  readonly withUv: boolean;
  constructor(withUv: boolean) {
    this.withUv = withUv;
  }
  vertex(p: V, c: C, uv?: number[]): number {
    const cb = c.map((v) => Math.round(Math.pow(Math.min(Math.max(v, 0), 1), 2.2) * 255));
    const key = `${p.map((v) => Math.round(v * 1e4)).join(',')}|${cb.join(',')}|${uv ? uv.map((v) => Math.round(v * 1e4)).join(',') : ''}`;
    const found = this.seen.get(key);
    if (found !== undefined) return found;
    const i = this.positions.length / 3;
    this.positions.push(...p);
    this.colors.push(cb[0]!, cb[1]!, cb[2]!, 255);
    if (this.withUv) this.uvs.push(...(uv ?? [0, 0]));
    this.seen.set(key, i);
    return i;
  }
  get count() {
    return this.positions.length / 3;
  }
  primitive(material: number): Primitive {
    const n = this.count;
    return {
      positions: new Float32Array(this.positions),
      colors: new Uint8Array(this.colors),
      uvs: this.withUv ? new Float32Array(this.uvs) : undefined,
      indices: n > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices),
      material,
    };
  }
}

// ---------------------------------------------------------------------------
// Textures, drawn from code

export function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
/** Smooth value noise on a wrapping lattice. */
export function noise(seed: number, period: number) {
  const r = rand(seed);
  const lattice = Array.from({ length: period * period }, () => r());
  const at_ = (x: number, y: number) =>
    lattice[(((y % period) + period) % period) * period + (((x % period) + period) % period)]!;
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = at_(xi, yi) + (at_(xi + 1, yi) - at_(xi, yi)) * sx;
    const b = at_(xi, yi + 1) + (at_(xi + 1, yi + 1) - at_(xi, yi + 1)) * sx;
    return a + (b - a) * sy;
  };
}
/** A picture `w`×`h` from a function of the pixel, as a PNG. */
export function drawTexture(w: number, h: number, fn: (x: number, y: number) => C): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const o = (y * w + x) * 4;
      px[o] = Math.round(Math.min(Math.max(r, 0), 1) * 255);
      px[o + 1] = Math.round(Math.min(Math.max(g, 0), 1) * 255);
      px[o + 2] = Math.round(Math.min(Math.max(b, 0), 1) * 255);
      px[o + 3] = 255;
    }
  return encodePng(w, h, px);
}
/** Fewer shades: smaller files. */
export const q = (v: number, steps = 48) => Math.round(v * steps) / steps;

/** Plaster: a very light, even mottle (white: tint the face). */
export function plasterTexture(seed = 17) {
  const S = 128;
  const n1 = noise(seed, 16);
  const n2 = noise(seed + 2, 64);
  return drawTexture(S, S, (x, y) => {
    const v = q(
      0.95 +
        (n1((x / S) * 16, (y / S) * 16) - 0.5) * 0.03 +
        (n2((x / S) * 64, (y / S) * 64) - 0.5) * 0.025,
      64,
    );
    return [v, v, v];
  });
}
/** Wood grain along u. */
export function woodTexture(seed = 3) {
  const S = 256;
  const n1 = noise(seed, 8);
  const n2 = noise(seed + 2, 64);
  return drawTexture(S, S, (x, y) => {
    const w = n1((x / S) * 8, (y / S) * 8) * 6;
    const rings = Math.sin((y / S) * Math.PI * 2 * 9 + w) * 0.5 + 0.5;
    const fine = n2((x / S) * 16, (y / S) * 64);
    const v = q(0.86 + rings * 0.08 + fine * 0.06);
    return [v, v * 0.97, v * 0.94];
  });
}
/** Fabric: a weave. */
export function fabricTexture(seed = 23) {
  const S = 64;
  const n = noise(seed, 16);
  return drawTexture(S, S, (x, y) => {
    const warp = x % 4 < 2 !== y % 4 < 2 ? 0.06 : 0;
    const v = q(0.88 + warp + (n((x / S) * 16, (y / S) * 16) - 0.5) * 0.08, 32);
    return [v, v, v];
  });
}
