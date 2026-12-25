/**
 * Generates the «office» environment pack: scene.glb, space.json and
 * LICENSES.json in packs/office. A bright studio: a desk with a monitor, a
 * diary on its stand and a TV remote; a TV on the back wall above a
 * sideboard; a wall calendar, a filing cabinet with an open drawer, a
 * bookcase, a window with the town outside, the door.
 *
 * 2.0.0: the light is computed here by casting rays (daylight from the
 * window, the sun's patch on the floor, the ceiling panels, the desk lamp,
 * soft shadows and the dark of corners) and baked into the vertex colours;
 * wood, floor, plaster, fabric, the rug, the view and the print are textures
 * drawn from code. The pages are read in the scene on the calendar's sheet,
 * the sheet in the drawer, the monitor, the diary and the notice on the door
 * (engine 0.4.0). Nothing comes from outside.
 *
 *   node tools/packs/office.ts
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writeGlb, type MeshNode, type Primitive } from '../glb.ts';
import { validateSpace, type Space } from '../../src/format/space.ts';

const PACK_VERSION = '2.0.0';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../src/public/packs/office');

type C = [number, number, number];
type V = [number, number, number];

// Layout, in metres. The visitor enters at +z and looks towards −z.
const W = 3.2; // half width of the room
const ZB = -3.4; // back wall: window, TV
const ZF = 3.4; // front wall, behind the entrance
const CEIL = 2.85;
const WINDOW = { x: -1.55, y: 1.52, w: 2.2, h: 1.6 };
const TV = { x: 1.2, y: 1.5, w: 1.45, h: 0.816 };
const SIDEBOARD = { x: 1.2, w: 1.9, d: 0.45, h: 0.56 };
const DESK = { x: -0.75, z: -0.55, w: 1.6, d: 0.8, h: 0.75 };
const MONITOR = { x: DESK.x + 0.05, y: 1.08, z: DESK.z - 0.2, w: 0.62, h: 0.36 };
const CABINET = { x: W - 0.31, z: -0.4, w: 0.5, d: 0.62, h: 1.33 };
const CALENDAR = { z: -0.95, y: 1.5, w: 0.56, h: 0.78 };
const DOOR = { z: -2.2, w: 0.95, h: 2.12 };
const BOOKCASE = { z: 1.75, w: 1.7, d: 0.36, h: 2.05 };
const PANELS: V[] = [
  [-0.7, CEIL - 0.012, -0.8],
  [0.7, CEIL - 0.012, 1.3],
];
const LAMP_HEAD: V = [DESK.x - 0.62, DESK.h + 0.5, DESK.z - 0.18];
/** Towards the sun: low in the sky, behind the window on the left. */
const SUN = norm([-0.42, 0.52, -0.74]);

const PALETTE = {
  wall: [0.9, 0.88, 0.84] as C,
  wallBack: [0.27, 0.32, 0.46] as C, // night blue behind the TV
  ceiling: [0.96, 0.95, 0.93] as C,
  skirting: [0.94, 0.93, 0.9] as C,
  floor: [0.8, 0.62, 0.44] as C,
  oak: [0.78, 0.6, 0.42] as C,
  walnut: [0.46, 0.31, 0.21] as C,
  white: [0.93, 0.93, 0.91] as C,
  black: [0.07, 0.075, 0.085] as C,
  graphite: [0.2, 0.22, 0.25] as C,
  steel: [0.7, 0.73, 0.75] as C,
  chrome: [0.82, 0.84, 0.86] as C,
  paper: [0.97, 0.96, 0.93] as C,
  indigo: [0.4, 0.38, 0.82] as C,
  navy: [0.16, 0.2, 0.33] as C,
  cyan: [0.2, 0.72, 0.82] as C,
  red: [0.78, 0.28, 0.22] as C,
  ochre: [0.85, 0.6, 0.25] as C,
  leaf: [0.24, 0.48, 0.27] as C,
  leafLight: [0.38, 0.6, 0.32] as C,
  terracotta: [0.74, 0.44, 0.3] as C,
  curtain: [0.96, 0.94, 0.89] as C,
  books: [
    [0.2, 0.36, 0.58],
    [0.76, 0.3, 0.22],
    [0.86, 0.62, 0.26],
    [0.26, 0.48, 0.42],
    [0.9, 0.87, 0.8],
    [0.36, 0.33, 0.7],
    [0.2, 0.22, 0.26],
    [0.62, 0.68, 0.7],
  ] as C[],
};

// ---------------------------------------------------------------------------
// Vectors

function norm(v: V): V {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const lerpV = (a: V, b: V, t: number): V => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// ---------------------------------------------------------------------------
// The scene, first as faces and occluders; lit and written at the end.

type Mat =
  | 'baked'
  | 'floor'
  | 'wood'
  | 'plaster'
  | 'fabric'
  | 'rug'
  | 'outside'
  | 'art'
  | 'screen'
  | 'sheet';
const TEXTURED: Partial<Record<Mat, number>> = {
  floor: 1.6, // metres a texture spans
  wood: 0.9,
  plaster: 1.4,
  fabric: 0.22,
};

interface Face {
  p: V[];
  n: V;
  /** Normals at the corners, for round things. */
  ns?: V[];
  base: C;
  mat: Mat;
  node: string;
  emissive?: boolean;
  uv?: number[][];
  /** Largest cell when the face is split for the light. */
  cell: number;
}
const faces: Face[] = [];
const occluders: { min: V; max: V }[] = [];

interface Opts {
  mat?: Mat;
  node?: string;
  emissive?: boolean;
  /** Casts shadows (default: yes). */
  occlude?: boolean;
  cell?: number;
  /** Turn around the vertical axis through the centre, degrees. */
  rotY?: number;
  /** Turn around the x axis through the centre, degrees (a slanted lid). */
  rotX?: number;
}

function face(p: V[], n: V, base: C, o: Opts = {}, uv?: number[][], ns?: V[]) {
  faces.push({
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

/** A box; `faces` picks the visible ones (x/X: −x/+x side, y/Y, z/Z). */
function box(c: V, s: V, base: C, faces_ = 'xXyYzZ', o: Opts = {}) {
  const [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2];
  const ry = ((o.rotY ?? 0) * Math.PI) / 180;
  const rx = ((o.rotX ?? 0) * Math.PI) / 180;
  const turn = (v: V): V => {
    // x first (around the centre), then y
    let [x, y, z] = v;
    [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
    return [x, y, z];
  };
  const at = (x: number, y: number, z: number): V => add(c, turn([x, y, z]));
  const f: Record<string, [V[], V]> = {
    Z: [
      [at(-hx, -hy, hz), at(hx, -hy, hz), at(hx, hy, hz), at(-hx, hy, hz)],
      [0, 0, 1],
    ],
    z: [
      [at(hx, -hy, -hz), at(-hx, -hy, -hz), at(-hx, hy, -hz), at(hx, hy, -hz)],
      [0, 0, -1],
    ],
    X: [
      [at(hx, -hy, hz), at(hx, -hy, -hz), at(hx, hy, -hz), at(hx, hy, hz)],
      [1, 0, 0],
    ],
    x: [
      [at(-hx, -hy, -hz), at(-hx, -hy, hz), at(-hx, hy, hz), at(-hx, hy, -hz)],
      [-1, 0, 0],
    ],
    Y: [
      [at(-hx, hy, hz), at(hx, hy, hz), at(hx, hy, -hz), at(-hx, hy, -hz)],
      [0, 1, 0],
    ],
    y: [
      [at(-hx, -hy, -hz), at(hx, -hy, -hz), at(hx, -hy, hz), at(-hx, -hy, hz)],
      [0, -1, 0],
    ],
  };
  for (const k of faces_) face(f[k]![0], norm(turn(f[k]![1])), base, o);
  if (o.occlude !== false && !o.emissive) {
    const corners = [-1, 1].flatMap((a) =>
      [-1, 1].flatMap((b) => [-1, 1].map((d) => at(a * hx, b * hy, d * hz))),
    );
    occluders.push({
      min: [0, 1, 2].map((i) => Math.min(...corners.map((v) => v[i]!))) as V,
      max: [0, 1, 2].map((i) => Math.max(...corners.map((v) => v[i]!))) as V,
    });
  }
}

/**
 * A cylinder (or a cone, with `top` ≠ `r`) along `axis`, from `c` (the base
 * centre) for `h`; smooth sides, and the caps asked for.
 */
function cyl(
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
    const flip = axis === 'y'; // keep the winding facing out (not needed for culling, kept tidy)
    face(
      flip ? [pts[1]!, pts[0]!, pts[3]!, pts[2]!] : pts,
      norm(add(n0, n1)),
      base,
      { ...o, occlude: false },
      undefined,
      flip ? [n1, n0, n0, n1] : [n0, n1, n1, n0],
    );
    if (o.caps?.includes('t'))
      face([add(c, map(0, 0, h)), p(a0, rt, h), p(a1, rt, h), p(a1, rt, h)], map(0, 0, 1), base, {
        ...o,
        occlude: false,
      });
    if (o.caps?.includes('b'))
      face([c, p(a1, r, 0), p(a0, r, 0), p(a0, r, 0)], map(0, 0, -1), base, {
        ...o,
        occlude: false,
      });
  }
  if (o.occlude !== false) {
    const m = Math.max(r, rt);
    const end = add(c, map(0, 0, h));
    occluders.push({
      min: [0, 1, 2].map((i) => Math.min(c[i]!, end[i]!) - (map(m, m, 0)[i] ? m : 0)) as V,
      max: [0, 1, 2].map((i) => Math.max(c[i]!, end[i]!) + (map(m, m, 0)[i] ? m : 0)) as V,
    });
  }
}

/** A flat quad with a picture's UVs: bottom-left, bottom-right, top-right, top-left. */
function picture(c: V, right: V, up: V, w: number, h: number, base: C, o: Opts) {
  const r = mul(right, w / 2);
  const u = mul(up, h / 2);
  face(
    [sub(sub(c, r), u), sub(add(c, r), u), add(add(c, r), u), add(sub(c, r), u)],
    norm(cross(right, up)),
    base,
    { cell: o.mat === 'sheet' || o.emissive ? 10 : 0.12, ...o, occlude: false },
    [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ],
  );
}

/** A wall, floor or ceiling as one face; the light splits it in cells. */
function plane(p: V[], n: V, base: C, mat: Mat, cell = 0.2) {
  face(p, n, base, { mat, cell, occlude: false });
}

// ---------------------------------------------------------------------------
// The room

plane(
  [
    [-W, 0, ZF],
    [W, 0, ZF],
    [W, 0, ZB],
    [-W, 0, ZB],
  ],
  [0, 1, 0],
  PALETTE.floor,
  'floor',
  0.16,
);
plane(
  [
    [-W, CEIL, ZB],
    [W, CEIL, ZB],
    [W, CEIL, ZF],
    [-W, CEIL, ZF],
  ],
  [0, -1, 0],
  PALETTE.ceiling,
  'plaster',
  0.3,
);
// left wall
plane(
  [
    [-W, 0, ZF],
    [-W, 0, ZB],
    [-W, CEIL, ZB],
    [-W, CEIL, ZF],
  ],
  [1, 0, 0],
  PALETTE.wall,
  'plaster',
);
// front wall
plane(
  [
    [W, 0, ZF],
    [-W, 0, ZF],
    [-W, CEIL, ZF],
    [W, CEIL, ZF],
  ],
  [0, 0, -1],
  PALETTE.wall,
  'plaster',
);
// right wall, around the door
{
  const x = W;
  const z0 = DOOR.z - DOOR.w / 2;
  const z1 = DOOR.z + DOOR.w / 2;
  const strip = (za: number, zb: number, y0: number, y1: number) =>
    plane(
      [
        [x, y0, za],
        [x, y0, zb],
        [x, y1, zb],
        [x, y1, za],
      ],
      [-1, 0, 0],
      PALETTE.wall,
      'plaster',
    );
  strip(ZB, z0, 0, CEIL);
  strip(z0, z1, DOOR.h, CEIL);
  strip(z1, ZF, 0, CEIL);
}
// back wall, around the window
{
  const z = ZB;
  const wl = WINDOW.x - WINDOW.w / 2;
  const wr = WINDOW.x + WINDOW.w / 2;
  const wb = WINDOW.y - WINDOW.h / 2;
  const wt = WINDOW.y + WINDOW.h / 2;
  const strip = (x0: number, x1: number, y0: number, y1: number) =>
    plane(
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ],
      [0, 0, 1],
      PALETTE.wallBack,
      'plaster',
    );
  strip(-W, wl, 0, CEIL);
  strip(wl, wr, 0, wb);
  strip(wl, wr, wt, CEIL);
  strip(wr, W, 0, CEIL);
  // the reveal: the wall's thickness around the opening
  const D = 0.22;
  plane(
    [
      [wl, wb, z],
      [wl, wb, z - D],
      [wl, wt, z - D],
      [wl, wt, z],
    ],
    [1, 0, 0],
    PALETTE.wall,
    'plaster',
    0.1,
  );
  plane(
    [
      [wr, wb, z - D],
      [wr, wb, z],
      [wr, wt, z],
      [wr, wt, z - D],
    ],
    [-1, 0, 0],
    PALETTE.wall,
    'plaster',
    0.1,
  );
  plane(
    [
      [wl, wt, z],
      [wr, wt, z],
      [wr, wt, z - D],
      [wl, wt, z - D],
    ],
    [0, -1, 0],
    PALETTE.wall,
    'plaster',
    0.1,
  );
  // the view: the town, the hills and the sky, as one picture behind the glass
  picture([WINDOW.x, WINDOW.y, z - D - 0.01], [1, 0, 0], [0, 1, 0], WINDOW.w, WINDOW.h, [1, 1, 1], {
    mat: 'outside',
    emissive: true,
  });
  // frame and casements, white
  const fz = z - D + 0.04;
  for (const [cx, cy, sx, sy] of [
    [WINDOW.x, wt - 0.035, WINDOW.w, 0.07],
    [WINDOW.x, wb + 0.035, WINDOW.w, 0.07],
    [wl + 0.035, WINDOW.y, 0.07, WINDOW.h],
    [wr - 0.035, WINDOW.y, 0.07, WINDOW.h],
    [WINDOW.x, WINDOW.y, 0.06, WINDOW.h],
    [WINDOW.x, wt - 0.42, WINDOW.w, 0.05],
  ] as const)
    box([cx, cy, fz], [sx, sy, 0.06], PALETTE.white, 'ZxXyY', { cell: 0.25 });
  // handles
  for (const sx of [-0.06, 0.06])
    box([WINDOW.x + sx, WINDOW.y - 0.1, fz + 0.04], [0.02, 0.12, 0.02], PALETTE.chrome, 'ZxXY');
  // the sill, inside
  box([WINDOW.x, wb - 0.02, z + 0.06], [WINDOW.w + 0.16, 0.04, 0.3], PALETTE.white, 'YZxXy');
  box([WINDOW.x, wb - 0.02, z - D / 2], [WINDOW.w, 0.04, D], PALETTE.white, 'Y');
  // radiator under the window
  for (let i = 0; i < 16; i++)
    box([WINDOW.x - 0.6 + i * 0.08, 0.42, z + 0.07], [0.06, 0.56, 0.08], PALETTE.white, 'ZxXY', {
      cell: 0.2,
    });
  cyl([WINDOW.x - 0.68, 0.16, z + 0.07], 0.012, 1.36, PALETTE.white, { axis: 'x', seg: 8 });
  // the curtains, gathered at the sides: folds as a row of slanted panels
  for (const [x0, dir] of [
    [wl - 0.38, 1],
    [wr + 0.05, 1],
  ] as const) {
    const folds = 10;
    const fw = 0.33 / folds;
    for (let i = 0; i < folds; i++) {
      const xa = x0 + i * fw * dir;
      const xb = xa + fw * dir;
      const za = z + 0.12 + (i % 2) * 0.07;
      const zb = z + 0.12 + ((i + 1) % 2) * 0.07;
      const n = norm([-(zb - za), 0, xb - xa]);
      face(
        [
          [xa, 0.04, za],
          [xb, 0.04, zb],
          [xb, CEIL - 0.08, zb],
          [xa, CEIL - 0.08, za],
        ],
        n[2] < 0 ? mul(n, -1) : n,
        PALETTE.curtain,
        { mat: 'fabric', cell: 0.25 },
      );
    }
    occluders.push({
      min: [Math.min(x0, x0 + 0.33 * dir), 0.04, z + 0.1],
      max: [Math.max(x0, x0 + 0.33 * dir), CEIL - 0.08, z + 0.19],
    });
  }
  cyl([wl - 0.5, CEIL - 0.08, z + 0.15], 0.012, WINDOW.w + 1.0, PALETTE.graphite, {
    axis: 'x',
    seg: 8,
  });
}

// Skirting boards
box([0, 0.04, ZF - 0.008], [2 * W, 0.08, 0.016], PALETTE.skirting, 'zY', { occlude: false });
box([-W + 0.008, 0.04, 0], [0.016, 0.08, ZF - ZB], PALETTE.skirting, 'XY', { occlude: false });
box(
  [W - 0.008, 0.04, (ZF + DOOR.z + DOOR.w / 2) / 2],
  [0.016, 0.08, ZF - DOOR.z - DOOR.w / 2],
  PALETTE.skirting,
  'xY',
  { occlude: false },
);
box(
  [W - 0.008, 0.04, (ZB + DOOR.z - DOOR.w / 2) / 2],
  [0.016, 0.08, DOOR.z - DOOR.w / 2 - ZB],
  PALETTE.skirting,
  'xY',
  { occlude: false },
);
box([0, 0.04, ZB + 0.008], [2 * W, 0.08, 0.016], PALETTE.wallBack, 'ZY', { occlude: false });

// Ceiling panels: glowing, with a thin frame
for (const p of PANELS) {
  box(p, [0.6, 0.02, 0.6], [1, 0.99, 0.96], 'y', { emissive: true });
  box(add(p, [0, -0.004, 0]), [0.64, 0.02, 0.64], PALETTE.steel, 'xXzZ', { occlude: false });
}

// The rug in front of the desk
picture([DESK.x + 0.05, 0.006, 0.45], [1, 0, 0], [0, 0, -1], 2.4, 1.7, [1, 1, 1], {
  mat: 'rug',
  cell: 0.16,
});

// ---------------------------------------------------------------------------
// The desk, its things, the chairs

{
  const { x, z, w, d, h } = DESK;
  // top: oak, 3 cm, with a walnut edge
  box([x, h - 0.015, z], [w, 0.03, d], PALETTE.oak, 'YyZzxX', { mat: 'wood', cell: 0.2 });
  // a frame of black steel legs
  for (const sx of [-1, 1]) {
    const lx = x + sx * (w / 2 - 0.06);
    box([lx, (h - 0.03) / 2, z - d / 2 + 0.06], [0.04, h - 0.03, 0.04], PALETTE.black, 'xXzZ');
    box([lx, (h - 0.03) / 2, z + d / 2 - 0.06], [0.04, h - 0.03, 0.04], PALETTE.black, 'xXzZ');
    box([lx, h - 0.05, z], [0.04, 0.04, d - 0.12], PALETTE.black, 'xXy');
  }
  box([x, h - 0.05, z - d / 2 + 0.06], [w - 0.12, 0.04, 0.03], PALETTE.black, 'zZy');
  // a drawer unit on wheels, under the left side
  box([x - 0.45, 0.32, z + 0.05], [0.42, 0.58, 0.55], PALETTE.white, 'xXZY');
  for (let i = 0; i < 3; i++) {
    box([x - 0.45, 0.14 + i * 0.19, z + 0.326], [0.4, 0.004, 0.004], [0.6, 0.6, 0.6], 'Z', {
      occlude: false,
    });
    box([x - 0.45, 0.22 + i * 0.19, z + 0.33], [0.14, 0.012, 0.012], PALETTE.chrome, 'ZY', {
      occlude: false,
    });
  }

  const top = h;
  // monitor: a thin black panel on a stand
  const m = MONITOR;
  box([m.x, m.y, m.z - 0.016], [m.w + 0.024, m.h + 0.03, 0.022], PALETTE.black, 'ZzxXyY', {
    cell: 10,
  });
  box([m.x, m.y - m.h / 2 - 0.03, m.z - 0.006], [m.w + 0.024, 0.03, 0.01], PALETTE.graphite, 'Z');
  box([m.x, top + 0.18, m.z - 0.08], [0.05, 0.36, 0.03], PALETTE.graphite, 'ZzxX');
  box([m.x, top + 0.008, m.z - 0.04], [0.26, 0.016, 0.18], PALETTE.graphite, 'YZxX');
  // keyboard, mouse and its pad
  box([m.x, top + 0.01, z + 0.12], [0.44, 0.02, 0.14], [0.85, 0.85, 0.84], 'YZxX');
  for (let r = 0; r < 5; r++)
    for (let k = 0; k < 14; k++)
      box(
        [m.x - 0.195 + k * 0.03, top + 0.023, z + 0.07 + r * 0.025],
        [0.024, 0.008, 0.02],
        [0.95, 0.95, 0.94],
        'Y',
        { occlude: false },
      );
  box([m.x + 0.36, top + 0.002, z + 0.12], [0.24, 0.004, 0.2], PALETTE.navy, 'Y', {
    mat: 'fabric',
    occlude: false,
  });
  box([m.x + 0.36, top + 0.018, z + 0.12], [0.06, 0.03, 0.1], PALETTE.white, 'YZxXz', {
    rotY: -8,
  });
  // the desk lamp, on the left
  cyl([LAMP_HEAD[0], top, LAMP_HEAD[2] - 0.05], 0.08, 0.02, PALETTE.black, { caps: 't', seg: 20 });
  box(
    [LAMP_HEAD[0], top + 0.22, LAMP_HEAD[2] - 0.05],
    [0.016, 0.42, 0.016],
    PALETTE.black,
    'xXzZ',
    {
      rotX: -12,
    },
  );
  box(
    [LAMP_HEAD[0] + 0.1, top + 0.45, LAMP_HEAD[2] + 0.0],
    [0.2, 0.016, 0.016],
    PALETTE.black,
    'yYzZ',
    {
      rotY: -25,
    },
  );
  cyl([LAMP_HEAD[0] + 0.18, LAMP_HEAD[1] - 0.06, LAMP_HEAD[2] + 0.03], 0.085, 0.09, PALETTE.black, {
    top: 0.03,
    seg: 18,
  });
  cyl(
    [LAMP_HEAD[0] + 0.18, LAMP_HEAD[1] - 0.06, LAMP_HEAD[2] + 0.03],
    0.08,
    0.002,
    [1, 0.95, 0.8],
    {
      emissive: true,
      caps: 'b',
      seg: 18,
    },
  );
  // the diary, open on its stand, facing the visitor (read surface)
  {
    const cx = x - 0.5;
    const cz = z + 0.06;
    const tilt = 26; // degrees from upright
    const t = (tilt * Math.PI) / 180;
    const up: V = [0, Math.cos(t), -Math.sin(t)];
    const c: V = [cx, top + 0.035 + 0.15 * Math.cos(t), cz - 0.15 * Math.sin(t)];
    // the stand: a walnut board, its lip and its leg
    box(add(c, mul(cross([1, 0, 0], up), -0.012)), [0.46, 0.33, 0.012], PALETTE.walnut, 'ZzxXyY', {
      mat: 'wood',
      rotX: -tilt,
    });
    box([cx, top + 0.03, cz + 0.06], [0.46, 0.03, 0.03], PALETTE.walnut, 'YZxX', { mat: 'wood' });
    box([cx, top + 0.081, cz - 0.141], [0.04, 0.2, 0.015], PALETTE.walnut, 'zxXZ', { rotX: 36 });
    // the book's cover, a little larger than its pages, and the pages
    box(add(c, mul(cross([1, 0, 0], up), -0.002)), [0.44, 0.31, 0.006], PALETTE.ochre, 'ZxXyY', {
      rotX: -tilt,
      occlude: false,
    });
    picture(add(c, mul(cross([1, 0, 0], up), 0.007)), [1, 0, 0], up, 0.42, 0.29, [1, 1, 1], {
      mat: 'sheet',
      node: 'read_agenda',
    });
    // a ribbon
    box(add(c, add(mul(up, -0.16), [0.04, 0, 0.01])), [0.012, 0.05, 0.002], PALETTE.red, 'Z', {
      rotX: -10,
      occlude: false,
    });
  }
  // a mug, a pen pot, a phone, papers
  cyl([x + 0.58, top, z - 0.05], 0.04, 0.1, PALETTE.cyan, { caps: 't', seg: 18 });
  cyl([x + 0.58, top + 0.092, z - 0.05], 0.034, 0.004, [0.25, 0.16, 0.1], {
    caps: 't',
    seg: 18,
    occlude: false,
  });
  box([x + 0.625, top + 0.06, z - 0.05], [0.012, 0.05, 0.012], PALETTE.cyan, 'xXzZY', {
    occlude: false,
  });
  cyl([x - 0.2, top, z - 0.28], 0.035, 0.1, PALETTE.graphite, { caps: 't', seg: 14 });
  for (const [dx, dz, col] of [
    [-0.01, 0.0, PALETTE.indigo],
    [0.012, 0.008, PALETTE.red],
    [0.0, -0.012, PALETTE.black],
  ] as const)
    box([x - 0.2 + dx, top + 0.14, z - 0.28 + dz], [0.008, 0.1, 0.008], col, 'xXzZY', {
      rotX: dz * 300,
      occlude: false,
    });
  box([x + 0.42, top + 0.005, z - 0.27], [0.21, 0.01, 0.297], PALETTE.paper, 'YZx', { rotY: 12 });
  box([x + 0.43, top + 0.012, z - 0.26], [0.21, 0.004, 0.297], PALETTE.paper, 'YZx', { rotY: 5 });
  // the TV remote, by the keyboard (node «remote»: clicking it plays)
  {
    const o: Opts = { node: 'remote', rotY: -14, occlude: false };
    const rc: V = [x + 0.66, top + 0.011, z + 0.2];
    box(rc, [0.055, 0.022, 0.2], [0.08, 0.085, 0.09], 'YZzxX', o);
    const turn = (dx: number, dz: number): V => {
      const a = (-14 * Math.PI) / 180;
      return add(rc, [
        dx * Math.cos(a) + dz * Math.sin(a),
        0.012,
        -dx * Math.sin(a) + dz * Math.cos(a),
      ]);
    };
    box(turn(-0.015, -0.08), [0.012, 0.004, 0.012], [0.85, 0.2, 0.15], 'Y', {
      ...o,
      emissive: true,
    });
    box(turn(0, -0.035), [0.028, 0.006, 0.028], [0.13, 0.75, 0.86], 'YxXzZ', {
      ...o,
      emissive: true,
    });
    box(turn(0.003, -0.035), [0.009, 0.002, 0.011], [1, 1, 1], 'Y', { ...o, emissive: true });
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 3; k++)
        box(
          turn(-0.015 + k * 0.015, 0.01 + r * 0.017),
          [0.01, 0.004, 0.009],
          [0.45, 0.47, 0.5],
          'Y',
          o,
        );
  }
  // the chair behind the desk: seat, back, arms, a gas lift and five legs on wheels
  {
    const cx = x + 0.05;
    const cz = z - 0.68;
    const seat = 0.5;
    box([cx, seat, cz], [0.52, 0.08, 0.5], PALETTE.graphite, 'YZxXzy', { mat: 'fabric' });
    box([cx, seat + 0.36, cz - 0.27], [0.5, 0.56, 0.07], PALETTE.graphite, 'ZYxXz', {
      mat: 'fabric',
      rotX: -8,
    });
    for (const sx of [-0.28, 0.28]) {
      box([cx + sx, seat + 0.2, cz + 0.02], [0.04, 0.03, 0.32], PALETTE.black, 'YxXZ');
      box([cx + sx, seat + 0.1, cz - 0.1], [0.03, 0.2, 0.03], PALETTE.black, 'xXZ');
    }
    cyl([cx, 0.1, cz], 0.025, seat - 0.14, PALETTE.chrome, { seg: 10 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 360 + 18;
      const r = (a * Math.PI) / 180;
      box(
        [cx + Math.sin(r) * 0.15, 0.09, cz + Math.cos(r) * 0.15],
        [0.04, 0.03, 0.3],
        PALETTE.black,
        'YxXZz',
        {
          rotY: a,
        },
      );
      cyl([cx + Math.sin(r) * 0.3, 0.03, cz + Math.cos(r) * 0.3], 0.028, 0.03, PALETTE.black, {
        axis: 'x',
        seg: 8,
        occlude: false,
      });
    }
  }
  // two chairs for visitors, in front of the desk, a little turned
  for (const [sx, turnY] of [
    [-0.42, 10],
    [0.52, -10],
  ] as const) {
    const cx = x + sx;
    const cz = z + 0.95;
    const o: Opts = { rotY: turnY };
    const r = (turnY * Math.PI) / 180;
    const rel = (dx: number, dz: number): V => [
      cx + dx * Math.cos(r) + dz * Math.sin(r),
      0,
      cz - dx * Math.sin(r) + dz * Math.cos(r),
    ];
    const seat = rel(0, 0);
    box([seat[0], 0.45, seat[2]], [0.46, 0.07, 0.44], PALETTE.indigo, 'YZxXzy', {
      ...o,
      mat: 'fabric',
    });
    const back = rel(0, 0.21);
    box([back[0], 0.68, back[2]], [0.46, 0.36, 0.05], PALETTE.indigo, 'ZzYxX', {
      ...o,
      mat: 'fabric',
      rotX: 8,
    });
    for (const [dx, dz] of [
      [-0.2, -0.18],
      [0.2, -0.18],
      [-0.2, 0.18],
      [0.2, 0.18],
    ] as const) {
      const leg = rel(dx, dz);
      cyl([leg[0], 0, leg[2]], 0.012, 0.42, PALETTE.black, { seg: 8 });
    }
  }
}
// The monitor's glass (read surface): where the pages of «Sul monitor» are read
picture([MONITOR.x, MONITOR.y, MONITOR.z], [1, 0, 0], [0, 1, 0], MONITOR.w, MONITOR.h, [1, 1, 1], {
  mat: 'sheet',
  node: 'read_monitor',
  emissive: true,
});

// ---------------------------------------------------------------------------
// The sideboard and the TV on the back wall

{
  const { x, w, d, h } = SIDEBOARD;
  const z = ZB + d / 2 + 0.02;
  box([x, h / 2 + 0.1, z], [w, h - 0.2 + 0.2, d], PALETTE.walnut, 'YZxX', {
    mat: 'wood',
    cell: 0.2,
  });
  box([x, 0.06, z], [w - 0.1, 0.12, d - 0.08], PALETTE.black, 'Z');
  // four doors: a thin gap between them and a brass pull each
  for (let i = 1; i < 4; i++)
    box(
      [x - w / 2 + (i * w) / 4, h / 2 + 0.1, z + d / 2 + 0.001],
      [0.006, h - 0.24, 0.002],
      [0.15, 0.1, 0.07],
      'Z',
      {
        occlude: false,
      },
    );
  for (let i = 0; i < 4; i++)
    box(
      [x - w / 2 + ((i + 0.5) * w) / 4, h - 0.02, z + d / 2 + 0.006],
      [0.1, 0.012, 0.012],
      [0.78, 0.62, 0.32],
      'ZY',
      {
        occlude: false,
      },
    );
  // on top: books, a vase, a small plant
  const ty = h + 0.1 + 0.0;
  let bx = x + 0.45;
  for (let i = 0; i < 4; i++) {
    const bh = 0.035 + (i % 2) * 0.01;
    box(
      [bx, ty + bh / 2 + i * 0.0, z],
      [0.3 - i * 0.03, bh, 0.22 - i * 0.02],
      PALETTE.books[(i * 3) % 8]!,
      'YZxX',
      {
        rotY: i * 6 - 8,
      },
    );
    bx += 0;
    // stacked
    if (i < 3) continue;
  }
  {
    let y = ty;
    for (let i = 0; i < 4; i++) {
      const bh = 0.035 + (i % 2) * 0.012;
      box(
        [x + 0.62, y + bh / 2, z],
        [0.3 - i * 0.03, bh, 0.22 - i * 0.02],
        PALETTE.books[(i * 3 + 1) % 8]!,
        'YZxX',
        {
          rotY: i * 7 - 8,
        },
      );
      y += bh;
    }
  }
  cyl([x - 0.62, ty, z], 0.07, 0.26, PALETTE.white, { top: 0.04, caps: 't', seg: 18 });
  cyl([x - 0.62, ty + 0.26, z], 0.04, 0.05, PALETTE.white, { top: 0.05, seg: 18, occlude: false });
  plant([x - 0.3, ty, z + 0.02], 0.07, 0.09, 0.22, 10);
}
{
  // the TV, flat on the wall
  const z = ZB + 0.035;
  box([TV.x, TV.y, z], [TV.w + 0.03, TV.h + 0.03, 0.04], PALETTE.black, 'ZxXyY');
  picture([TV.x, TV.y, z + 0.024], [1, 0, 0], [0, 1, 0], TV.w, TV.h, [1, 1, 1], {
    mat: 'screen',
    node: 'slot_screen',
    emissive: true,
  });
  box([TV.x, TV.y - TV.h / 2 - 0.02, z + 0.025], [0.06, 0.006, 0.002], [0.5, 0.5, 0.5], 'Z', {
    occlude: false,
  });
}

// ---------------------------------------------------------------------------
// The left wall: calendar, a print, the bookcase

{
  // the calendar: a walnut bar, the photo above, the sheet of the month (read surface)
  const x = -W + 0.008;
  const { z, y, w, h } = CALENDAR;
  box([x + 0.004, y + h / 2 + 0.25, z], [0.012, 0.4, w], PALETTE.paper, 'X', { occlude: false });
  picture([x + 0.0115, y + h / 2 + 0.25, z], [0, 0, -1], [0, 1, 0], w - 0.04, 0.36, [1, 1, 1], {
    mat: 'art',
  });
  box([x + 0.01, y + h / 2 + 0.46, z], [0.016, 0.03, w + 0.04], PALETTE.walnut, 'XyY', {
    mat: 'wood',
  });
  box([x + 0.004, y, z], [0.008, h, w], PALETTE.paper, 'X', { occlude: false });
  picture([x + 0.012, y, z], [0, 0, -1], [0, 1, 0], w, h, [1, 1, 1], {
    mat: 'sheet',
    node: 'read_calendario',
  });
  // the ring binding along the top
  for (let i = 0; i < 9; i++)
    cyl(
      [x + 0.004, y + h / 2 + 0.035, z - w / 2 + 0.05 + i * ((w - 0.1) / 8)],
      0.008,
      0.02,
      PALETTE.steel,
      {
        axis: 'x',
        seg: 6,
        occlude: false,
      },
    );
}
{
  // a print: the town by night, in a black frame
  const x = -W + 0.02;
  box([x, 1.62, -2.45], [0.03, 0.76, 0.58], PALETTE.black, 'XyYzZ');
  picture([x + 0.016, 1.62, -2.45], [0, 0, -1], [0, 1, 0], 0.5, 0.68, [1, 1, 1], { mat: 'art' });
}
{
  // the bookcase: walnut, five shelves of books, binders and a few things
  const x = -W + BOOKCASE.d / 2;
  const { z, w, h, d } = BOOKCASE;
  box([x - d / 2 + 0.01, h / 2, z], [0.02, h, w], PALETTE.walnut, 'X', {
    mat: 'wood',
    occlude: false,
  });
  for (const sz of [-1, 1])
    box([x, h / 2, z + (sz * (w - 0.03)) / 2], [d, h, 0.03], PALETTE.walnut, 'XzZY', {
      mat: 'wood',
    });
  const shelves = 5;
  for (let s = 0; s <= shelves; s++) {
    const y = 0.06 + s * ((h - 0.08) / shelves);
    box([x, y, z], [d, 0.025, w - 0.06], PALETTE.walnut, 'YXy', { mat: 'wood' });
    if (s === shelves) break;
    let zz = z + w / 2 - 0.06;
    let k = s * 5 + 1;
    const end = z - w / 2 + 0.06;
    while (zz > end + 0.05) {
      const kind = (k * 7) % 11;
      if (kind === 3 && zz - 0.24 > end) {
        // a thing between the books: a small box, or a vase
        if (k % 2) box([x + 0.02, y + 0.07, zz - 0.1], [0.18, 0.12, 0.16], PALETTE.white, 'XYzZ');
        else
          cyl([x + 0.02, y + 0.013, zz - 0.1], 0.05, 0.16, PALETTE.terracotta, {
            caps: 't',
            seg: 14,
          });
        zz -= 0.24;
        k++;
        continue;
      }
      const binder = kind > 7;
      const t = binder ? 0.07 : 0.022 + ((k * 13) % 5) * 0.008;
      const bh = binder ? 0.31 : 0.2 + ((k * 5) % 6) * 0.022;
      const bd = binder ? 0.28 : 0.15 + ((k * 3) % 4) * 0.02;
      const lean = kind === 6 ? 12 : 0;
      box(
        [x + d / 2 - bd / 2 - 0.02, y + 0.013 + bh / 2, zz - t / 2],
        [bd, bh, t - 0.003],
        PALETTE.books[(k * 5) % 8]!,
        'XYzZ',
        { rotX: lean },
      );
      if (binder)
        box(
          [x + d / 2 - 0.019, y + 0.013 + bh * 0.62, zz - t / 2],
          [0.002, 0.05, t * 0.6],
          PALETTE.paper,
          'X',
          {
            occlude: false,
          },
        );
      zz -= t + (lean ? 0.03 : 0);
      k++;
    }
  }
}

// ---------------------------------------------------------------------------
// The right wall: filing cabinet (a drawer open, the sheet in it), clock, door

{
  const { x, z, w, d, h } = CABINET;
  box([x, h / 2, z], [d, h, w], PALETTE.steel, 'xYzZ', { cell: 0.2 });
  const dh = (h - 0.06) / 4;
  for (let i = 0; i < 3; i++) {
    const y = 0.04 + dh * (i + 0.5);
    box([x - d / 2 - 0.006, y, z], [0.012, dh - 0.012, w - 0.03], [0.74, 0.77, 0.79], 'xyY', {
      occlude: false,
    });
    box([x - d / 2 - 0.03, y + dh * 0.28, z], [0.022, 0.022, 0.2], PALETTE.chrome, 'xyYzZ', {
      occlude: false,
    });
    box([x - d / 2 - 0.013, y + dh * 0.05, z], [0.003, 0.05, 0.1], PALETTE.paper, 'x', {
      occlude: false,
    });
  }
  // the top drawer, pulled out: its front, its sides, folders in it
  const oy = 0.04 + dh * 3.5;
  const out = 0.36;
  const fx = x - d / 2 - out;
  box([fx, oy, z], [0.014, dh - 0.012, w - 0.03], [0.74, 0.77, 0.79], 'xXyYzZ');
  box([fx - 0.024, oy + dh * 0.28, z], [0.022, 0.022, 0.2], PALETTE.chrome, 'xyYzZ', {
    occlude: false,
  });
  box([fx - 0.009, oy + dh * 0.05, z], [0.003, 0.05, 0.1], PALETTE.paper, 'x', { occlude: false });
  for (const sz of [-1, 1])
    box(
      [fx + out / 2, oy - 0.02, z + sz * (w / 2 - 0.03)],
      [out, dh - 0.06, 0.01],
      [0.66, 0.69, 0.71],
      'zZY',
    );
  box([fx + out / 2, oy - dh / 2 + 0.03, z], [out, 0.01, w - 0.06], [0.5, 0.52, 0.54], 'Y');
  // hanging folders, their tabs showing
  for (let f = 0; f < 7; f++) {
    const px = fx + 0.06 + f * 0.045;
    box([px, oy + 0.02, z], [0.006, dh - 0.08, w - 0.08], PALETTE.books[(f * 3 + 2) % 8]!, 'xXY');
    box(
      [px, oy + dh / 2 - 0.02, z - 0.12 + (f % 3) * 0.1],
      [0.006, 0.03, 0.06],
      PALETTE.white,
      'xXY',
      {
        occlude: false,
      },
    );
  }
  // the sheet, pulled up from the first folder, leaning back a little (read surface)
  {
    const lean = 0; // upright, against its folder
    const up: V = [Math.sin(lean), Math.cos(lean), 0];
    const sh = 0.42;
    const c: V = [
      fx + 0.03 + Math.sin(lean) * (sh / 2),
      oy + dh / 2 + 0.006 + Math.cos(lean) * (sh / 2),
      z,
    ];
    box(add(c, [0.004, 0, 0]), [0.006, sh + 0.02, 0.32], [0.88, 0.75, 0.5], 'xXyY', {
      rotY: 0,
      occlude: false,
    });
    picture(
      add(c, mul([-Math.cos(lean), Math.sin(lean), 0], 0.003)),
      [0, 0, 1],
      up,
      0.297,
      sh,
      [1, 1, 1],
      {
        mat: 'sheet',
        node: 'read_schedario',
      },
    );
  }
  // a printer on top
  box([x, h + 0.11, z], [0.42, 0.22, 0.46], PALETTE.white, 'xYzZ');
  box([x - 0.06, h + 0.225, z], [0.24, 0.01, 0.38], PALETTE.graphite, 'Y', { occlude: false });
  box([x - 0.22, h + 0.06, z], [0.03, 0.02, 0.3], PALETTE.graphite, 'xY', { occlude: false });
}
{
  // the clock above the cabinet
  const x = W - 0.01;
  cyl([x, 2.12, CABINET.z], 0.17, 0.035, PALETTE.white, {
    axis: 'x',
    top: 0.17,
    caps: 'b',
    seg: 28,
  });
  cyl([x - 0.03, 2.12, CABINET.z], 0.15, 0.004, [0.98, 0.98, 0.97], {
    axis: 'x',
    caps: 'b',
    seg: 28,
    occlude: false,
  });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    box(
      [x - 0.036, 2.12 + Math.cos(a) * 0.13, CABINET.z + Math.sin(a) * 0.13],
      [0.003, i % 3 ? 0.012 : 0.025, 0.008],
      PALETTE.black,
      'x',
      {
        occlude: false,
        rotX: (-a * 180) / Math.PI,
      },
    );
  }
  box([x - 0.04, 2.12 + 0.04, CABINET.z + 0.02], [0.003, 0.09, 0.01], PALETTE.black, 'x', {
    rotX: -30,
    occlude: false,
  });
  box([x - 0.041, 2.12 + 0.01, CABINET.z - 0.05], [0.003, 0.11, 0.008], PALETTE.black, 'x', {
    rotX: 70,
    occlude: false,
  });
}
{
  // the door: leaf with panels, its frame, a handle, the notice (read surface)
  const x = W;
  const { z, w, h } = DOOR;
  box([x - 0.02, h / 2, z], [0.04, h, w], PALETTE.white, 'x', { cell: 0.25 });
  for (const [cy, ch] of [
    [0.62, 0.78],
    [1.55, 0.8],
  ] as const) {
    box([x - 0.045, cy, z], [0.012, ch, w - 0.26], [0.95, 0.95, 0.93], 'xyYzZ', { occlude: false });
  }
  for (const [cz, cy, sz, sy] of [
    [z - w / 2 - 0.035, h / 2, 0.07, h + 0.07],
    [z + w / 2 + 0.035, h / 2, 0.07, h + 0.07],
    [z, h + 0.035, w + 0.14, 0.07],
  ] as const)
    box([x - 0.025, cy, cz], [0.05, sy, sz], PALETTE.white, 'xzZy');
  box([x - 0.07, 1.02, z - w / 2 + 0.1], [0.06, 0.02, 0.13], PALETTE.chrome, 'xyYzZ', {
    occlude: false,
  });
  box([x - 0.05, 1.02, z - w / 2 + 0.1], [0.012, 0.16, 0.05], PALETTE.chrome, 'x', {
    occlude: false,
  });
  picture([x - 0.057, 1.52, z + 0.02], [0, 0, 1], [0, 1, 0], 0.24, 0.33, [1, 1, 1], {
    mat: 'sheet',
    node: 'read_porta',
  });
  for (const dz of [-0.1, 0.1])
    box([x - 0.06, 1.52 + 0.15, z + 0.02 + dz], [0.006, 0.014, 0.014], PALETTE.indigo, 'x', {
      occlude: false,
    });
  // the switch by the door
  box([x - 0.006, 1.1, z + w / 2 + 0.2], [0.012, 0.11, 0.08], PALETTE.white, 'xyYzZ', {
    occlude: false,
  });
  // a coat stand
  cyl([x - 0.35, 0, z + w / 2 + 0.55], 0.18, 0.02, PALETTE.black, { caps: 't', seg: 18 });
  cyl([x - 0.35, 0.02, z + w / 2 + 0.55], 0.018, 1.72, PALETTE.black, { seg: 10 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 360 + 45;
    const r = (a * Math.PI) / 180;
    box(
      [x - 0.35 + Math.sin(r) * 0.07, 1.68, z + w / 2 + 0.55 + Math.cos(r) * 0.07],
      [0.014, 0.014, 0.14],
      PALETTE.black,
      'xXyY',
      {
        rotY: a,
        rotX: 30,
        occlude: false,
      },
    );
  }
}

// Plants: a tall one in the back-left corner, one by the front-right corner
plant([-W + 0.4, 0, ZB + 0.42], 0.2, 0.17, 1.4, 30);
plant([W - 0.45, 0, ZF - 0.5], 0.18, 0.15, 1.1, 24);

/** A pot with long leaves, as bent ribbons. */
function plant(c: V, r: number, rb: number, height: number, leaves: number) {
  const potH = Math.max(0.09, r * 1.6);
  cyl(c, rb, potH, PALETTE.terracotta, { top: r, caps: '', seg: 16 });
  cyl(add(c, [0, potH - 0.02, 0]), r * 0.92, 0.001, [0.25, 0.18, 0.12], {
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
    const col = i % 3 ? PALETTE.leaf : PALETTE.leafLight;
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
      face(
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
  occluders.push({
    min: [c[0] - height * 0.25, c[1] + potH, c[2] - height * 0.25],
    max: [c[0] + height * 0.25, c[1] + potH + height * 0.6, c[2] + height * 0.25],
  });
}

// ---------------------------------------------------------------------------
// The light, by rays

/** Where a ray from `o` along `d` first meets a box, before `far`; Infinity: nothing. */
function hit(o: V, d: V, far: number): number {
  let best = far;
  for (const b of occluders) {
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
/** The room's own walls, for the dark of corners. */
function hitRoom(o: V, d: V): number {
  let t = Infinity;
  const planes: [number, number][] = [
    [0, -W],
    [0, W],
    [1, 0],
    [1, CEIL],
    [2, ZB],
    [2, ZF],
  ];
  for (const [i, v] of planes) {
    const di = d[i]!;
    if (Math.abs(di) < 1e-9) continue;
    const s = (v - o[i]!) / di;
    if (s > 1e-4 && s < t) t = s;
  }
  return t;
}

// Cosine-weighted directions around +z, spread evenly.
const AO_RAYS = 40;
const HEMI: V[] = Array.from({ length: AO_RAYS }, (_, i) => {
  const u = (i + 0.5) / AO_RAYS;
  const phi = i * 2.399963;
  const r = Math.sqrt(u);
  return [r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)];
});
// Points on the window and on each panel, for soft light.
const WINDOW_SAMPLES: V[] = [];
for (let i = 0; i < 5; i++)
  for (let j = 0; j < 4; j++)
    WINDOW_SAMPLES.push([
      WINDOW.x - WINDOW.w / 2 + ((i + 0.5) / 5) * WINDOW.w,
      WINDOW.y - WINDOW.h / 2 + ((j + 0.5) / 4) * WINDOW.h,
      ZB - 0.02,
    ]);
const PANEL_SAMPLES: V[] = PANELS.flatMap((p) =>
  [-0.15, 0.15].flatMap((dx) => [-0.15, 0.15].map((dz): V => [p[0] + dx, p[1] - 0.01, p[2] + dz])),
);

const SKY: C = [0.82, 0.9, 1.0];
const SUNC: C = [1.0, 0.86, 0.68];
const PANELC: C = [1.0, 0.97, 0.92];
const LAMPC: C = [1.0, 0.82, 0.58];
const AMB: C = [0.96, 0.92, 0.86];
const K = { amb: 0.36, sky: 2.6, sun: 1.25, panel: 7.5, lamp: 0.05 };

const lightCache = new Map<string, C>();
function lightAt(p: V, n: V): C {
  const key = `${p.map((v) => Math.round(v * 2000)).join(',')}|${n.map((v) => Math.round(v * 100)).join(',')}`;
  const cached = lightCache.get(key);
  if (cached) return cached;
  const o = add(p, mul(n, 0.004));
  // ambient, with the dark of corners and of things nearby
  const t1: V = Math.abs(n[1]) < 0.9 ? norm(cross(n, [0, 1, 0])) : norm(cross(n, [1, 0, 0]));
  const t2 = cross(n, t1);
  let open = 0;
  const FAR = 0.9;
  for (const h of HEMI) {
    const d = norm(add(add(mul(t1, h[0]), mul(t2, h[1])), mul(n, h[2])));
    const t = Math.min(hit(o, d, FAR), hitRoom(o, d) * 1.6);
    open += t >= FAR ? 1 : Math.pow(t / FAR, 0.7);
  }
  const ao = open / AO_RAYS;
  const e: C = [0, 0, 0];
  const addLight = (c: C, k: number) => {
    e[0] += c[0] * k;
    e[1] += c[1] * k;
    e[2] += c[2] * k;
  };
  addLight(AMB, K.amb * (0.25 + 0.75 * ao) * (n[1] < -0.5 ? 1.35 : 1));
  // daylight from the window's glass
  if (o[2] > ZB) {
    let sky = 0;
    const area = (WINDOW.w * WINDOW.h) / WINDOW_SAMPLES.length;
    for (const q of WINDOW_SAMPLES) {
      const v = sub(q, o);
      const dist = Math.hypot(...v);
      const d = mul(v, 1 / dist);
      const cp = dot(n, d);
      const cw = -d[2];
      if (cp <= 0 || cw <= 0) continue;
      if (hit(o, d, dist - 0.05) !== Infinity) continue;
      sky += (cp * cw * area) / (dist * dist + 0.15);
    }
    addLight(SKY, (K.sky * sky) / Math.PI);
    // the sun, through the glass
    const cs = dot(n, SUN);
    if (cs > 0) {
      const t = (ZB - 0.02 - o[2]) / SUN[2];
      const q = add(o, mul(SUN, t));
      const inside =
        Math.abs(q[0] - WINDOW.x) < WINDOW.w / 2 - 0.05 &&
        Math.abs(q[1] - WINDOW.y) < WINDOW.h / 2 - 0.05;
      if (inside && hit(o, SUN, t - 0.05) === Infinity) addLight(SUNC, K.sun * cs);
    }
  }
  // the ceiling panels
  {
    let s = 0;
    const area = 0.36 / 4;
    for (const q of PANEL_SAMPLES) {
      const v = sub(q, o);
      const dist = Math.hypot(...v);
      const d = mul(v, 1 / dist);
      const cp = dot(n, d);
      const cw = d[1];
      if (cp <= 0 || cw <= 0) continue;
      if (hit(o, d, dist - 0.03) !== Infinity) continue;
      s += (cp * cw * area) / (dist * dist + 0.05);
    }
    addLight(PANELC, (K.panel * s) / Math.PI);
  }
  // the desk lamp, pointing down
  {
    const q: V = [LAMP_HEAD[0] + 0.18, LAMP_HEAD[1] - 0.075, LAMP_HEAD[2] + 0.03];
    const v = sub(q, o);
    const dist = Math.hypot(...v);
    const d = mul(v, 1 / dist);
    const cp = dot(n, d);
    const cone = Math.max(0, d[1]);
    if (cp > 0 && cone > 0 && hit(o, d, dist - 0.06) === Infinity)
      addLight(LAMPC, (K.lamp * cp * Math.pow(cone, 3)) / (dist * dist + 0.01));
  }
  lightCache.set(key, e);
  return e;
}

const lin = (v: number) => Math.pow(v, 2.2);
/** Linear light → display value, with a soft shoulder instead of clipping. */
function tone(x: number): number {
  const y = x < 0.7 ? x : 0.7 + 0.3 * (1 - Math.exp(-(x - 0.7) / 0.3));
  return Math.pow(Math.max(0, y), 1 / 2.2);
}
function shade(base: C, p: V, n: V): C {
  const e = lightAt(p, n);
  return [tone(lin(base[0]) * e[0]), tone(lin(base[1]) * e[1]), tone(lin(base[2]) * e[2])];
}

// ---------------------------------------------------------------------------
// Writing the meshes: faces split in cells, shared vertices merged.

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

const MATERIALS: Mat[] = [
  'baked',
  'floor',
  'wood',
  'plaster',
  'fabric',
  'rug',
  'outside',
  'art',
  'screen',
  'sheet',
];
const meshes = new Map<string, Mesh>(); // `${node}/${mat}`
const meshOf = (node: string, mat: Mat) => {
  const key = `${node}/${mat}`;
  let m = meshes.get(key);
  if (!m) meshes.set(key, (m = new Mesh(mat !== 'baked')));
  return m;
};

/** World-space UVs on the face's own plane, so a texture keeps its size. */
function planar(p: V, n: V, size: number): number[] {
  const a = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  if (a[1]! >= a[0]! && a[1]! >= a[2]!) return [p[0] / size, p[2] / size];
  if (a[0]! >= a[2]!) return [p[2] / size, -p[1] / size];
  return [p[0] / size, -p[1] / size];
}

const started = Date.now();
for (const f of faces) {
  const m = meshOf(f.node, f.mat);
  const [p0, p1, p2, p3] = f.p as [V, V, V, V];
  const nu = Math.max(1, Math.ceil(Math.hypot(...sub(p1, p0)) / f.cell));
  const nv = Math.max(1, Math.ceil(Math.hypot(...sub(p3, p0)) / f.cell));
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
        c = shade(f.base, p, n);
        // pages stay readable: never darker than a sheet in the shade
        if (f.mat === 'sheet') c = c.map((v) => Math.max(v, 0.95)) as C;
      }
      let uv: number[] | undefined;
      if (f.uv) {
        const a = f.uv[0]!;
        const b = f.uv[1]!;
        const cc = f.uv[2]!;
        const d = f.uv[3]!;
        uv = [0, 1].map(
          (k) => (a[k]! * (1 - s) + b[k]! * s) * (1 - t) + (d[k]! * (1 - s) + cc[k]! * s) * t,
        );
      } else if (TEXTURED[f.mat]) uv = planar(p, f.n, TEXTURED[f.mat]!);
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

// ---------------------------------------------------------------------------
// Textures, drawn from code

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
/** Smooth value noise on a wrapping lattice. */
function noise(seed: number, period: number) {
  const r = rand(seed);
  const lattice = Array.from({ length: period * period }, () => r());
  const at = (x: number, y: number) =>
    lattice[(((y % period) + period) % period) * period + (((x % period) + period) % period)]!;
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx;
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
    return a + (b - a) * sy;
  };
}
function texture(w: number, h: number, fn: (x: number, y: number) => C): Uint8Array {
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
const q = (v: number, steps = 48) => Math.round(v * steps) / steps; // fewer shades: smaller files

/** Oak boards along u: 8 boards across, staggered joints, grain and knots. */
function floorTexture() {
  const S = 256;
  const n1 = noise(7, 8);
  const n2 = noise(11, 32);
  return texture(S, S, (x, y) => {
    const board = Math.floor(y / 32);
    const yy = y % 32;
    const offset = ((board * 97) % 8) * 32;
    const xx = (x + offset) % S;
    const joint = yy === 0 || xx === 0 || (board % 2 === 0 && xx === 128);
    const tone_ = 0.86 + ((board * 37) % 5) * 0.03;
    const grain = Math.sin((yy + n1((xx / S) * 8, board + yy / 32) * 9) * 0.9) * 0.5 + 0.5;
    const fine = n2((xx / S) * 32, (y / S) * 128);
    let v = tone_ * (0.9 + grain * 0.06 + fine * 0.05);
    if (joint) v *= 0.72;
    v = q(v);
    return [v, v * 0.97, v * 0.93];
  });
}
/** Wood grain along u. */
function woodTexture() {
  const S = 256;
  const n1 = noise(3, 8);
  const n2 = noise(5, 64);
  return texture(S, S, (x, y) => {
    const w = n1((x / S) * 8, (y / S) * 8) * 6;
    const rings = Math.sin((y / S) * Math.PI * 2 * 9 + w) * 0.5 + 0.5;
    const fine = n2((x / S) * 16, (y / S) * 64);
    const v = q(0.86 + rings * 0.08 + fine * 0.06);
    return [v, v * 0.97, v * 0.94];
  });
}
/** Plaster: a very light, even mottle. */
function plasterTexture() {
  const S = 128;
  const n1 = noise(17, 16);
  const n2 = noise(19, 64);
  return texture(S, S, (x, y) => {
    const v = q(
      0.95 +
        (n1((x / S) * 16, (y / S) * 16) - 0.5) * 0.03 +
        (n2((x / S) * 64, (y / S) * 64) - 0.5) * 0.025,
      64,
    );
    return [v, v, v];
  });
}
/** Fabric: a weave. */
function fabricTexture() {
  const S = 64;
  const n = noise(23, 16);
  return texture(S, S, (x, y) => {
    const warp = x % 4 < 2 !== y % 4 < 2 ? 0.06 : 0;
    const v = q(0.88 + warp + (n((x / S) * 16, (y / S) * 16) - 0.5) * 0.08, 32);
    return [v, v, v];
  });
}
/** The rug: cream field, indigo border, a quiet pattern of lozenges. */
function rugTexture() {
  const S = 256;
  const n = noise(29, 64);
  const cream: C = [0.9, 0.87, 0.8];
  const indigo: C = [0.32, 0.31, 0.62];
  const cyan: C = [0.35, 0.68, 0.74];
  return texture(S, Math.round(S * (1.7 / 2.4)), (x, y) => {
    const H = Math.round(S * (1.7 / 2.4));
    const u = x / S;
    const v = y / H;
    const edge = Math.min(u, 1 - u, v * (1.7 / 2.4), (1 - v) * (1.7 / 2.4));
    let c = cream;
    if (edge < 0.045) c = indigo;
    else if (edge < 0.055) c = cream;
    else if (edge < 0.07) c = cyan;
    else {
      const lx = (u * 8) % 1;
      const ly = (v * 6) % 1;
      const d = Math.abs(lx - 0.5) + Math.abs(ly - 0.5);
      if (d > 0.46 && d < 0.5) c = indigo;
      else if (d < 0.08) c = cyan;
    }
    const f = 0.92 + n(u * 64, v * 48) * 0.1;
    return [q(c[0] * f), q(c[1] * f), q(c[2] * f)];
  });
}
/** Outside: the sky, clouds, hills and the town's roofs; bright, a summer morning. */
function outsideTexture() {
  const WD = 512;
  const HT = 384;
  const cloud = noise(31, 16);
  const hill = noise(37, 8);
  const r = rand(41);
  const houses: { x0: number; x1: number; top: number; c: C; roof: C }[] = [];
  let hx = -10;
  while (hx < WD) {
    const w = 40 + r() * 70;
    const top = HT * (0.66 + r() * 0.12);
    const tones: C[] = [
      [0.93, 0.85, 0.72],
      [0.9, 0.76, 0.62],
      [0.95, 0.9, 0.82],
      [0.86, 0.7, 0.56],
    ];
    houses.push({
      x0: hx,
      x1: hx + w,
      top,
      c: tones[Math.floor(r() * 4)]!,
      roof: [0.72, 0.4, 0.3],
    });
    hx += w + r() * 6;
  }
  const trees = Array.from({ length: 14 }, () => ({
    x: r() * WD,
    y: HT * (0.72 + r() * 0.12),
    s: 14 + r() * 16,
  }));
  return texture(WD, HT, (x, y) => {
    const v = y / HT;
    // sky
    let c: C = [0.55 + v * 0.3, 0.72 + v * 0.2, 0.95 + v * 0.04];
    const cl = cloud((x / WD) * 10, (y / HT) * 5);
    if (v < 0.5 && cl > 0.58) {
      const k = Math.min(1, (cl - 0.58) * 6) * (1 - v * 1.6);
      c = [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k];
    }
    // far hills
    const hy = HT * (0.5 + hill((x / WD) * 4, 0.5) * 0.12);
    if (y > hy) c = [0.58, 0.7, 0.66];
    const hy2 = HT * (0.58 + hill((x / WD) * 6 + 3, 2) * 0.1);
    if (y > hy2) c = [0.46, 0.62, 0.46];
    // houses: walls, roofs, windows
    for (const hs of houses) {
      if (x < hs.x0 || x > hs.x1) continue;
      const mid = (hs.x0 + hs.x1) / 2;
      const roofTop = hs.top - (hs.x1 - hs.x0) * 0.28;
      const roofY = roofTop + (Math.abs(x - mid) / ((hs.x1 - hs.x0) / 2)) * (hs.top - roofTop);
      if (y >= roofY && y < hs.top) c = hs.roof;
      else if (y >= hs.top) {
        c = hs.c;
        const wx = (x - hs.x0) % 18;
        const wy = (y - hs.top) % 26;
        if (wx > 6 && wx < 13 && wy > 8 && wy < 18) c = [0.36, 0.42, 0.5];
      }
    }
    for (const t of trees) {
      const d = Math.hypot(x - t.x, (y - t.y) * 1.2);
      if (d < t.s) c = d < t.s * 0.6 ? [0.24, 0.42, 0.24] : [0.3, 0.5, 0.28];
      if (Math.abs(x - t.x) < 2 && y > t.y && y < t.y + t.s * 1.5) c = [0.35, 0.26, 0.2];
    }
    if (v > 0.95) c = [0.62, 0.6, 0.56];
    return [q(c[0], 64), q(c[1], 64), q(c[2], 64)];
  });
}
/** The print, and the calendar's photo: the lagoon of shapes in the site's colours. */
function artTexture() {
  const WD = 256;
  const HT = 256;
  return texture(WD, HT, (x, y) => {
    const u = x / WD;
    const v = y / HT;
    let c: C = [0.95, 0.93, 0.88];
    if (Math.hypot(u - 0.66, v - 0.32) < 0.16) c = [0.95, 0.62, 0.3];
    if (v > 0.55 + Math.sin(u * 7) * 0.04) c = [0.36, 0.34, 0.78];
    if (v > 0.68 + Math.sin(u * 9 + 1) * 0.03) c = [0.18, 0.62, 0.74];
    if (v > 0.82 + Math.sin(u * 5 + 2) * 0.02) c = [0.15, 0.2, 0.36];
    return [q(c[0]), q(c[1]), q(c[2])];
  });
}

// ---------------------------------------------------------------------------
// The space

const at = (x: number, y: number, z: number): [number, number, number] => [
  Math.round(x * 1000) / 1000,
  Math.round(y * 1000) / 1000,
  Math.round(z * 1000) / 1000,
];
const space: Space = {
  format: 'spazho.space',
  version: 1,
  id: 'office',
  name: { it: 'Ufficio', en: 'Office' },
  basedOn: { pack: 'office', version: PACK_VERSION },
  environment: {
    type: 'model',
    src: 'scene.glb',
    background: '#0f172a',
    accent: '#818cf8',
    warm: '#22d3ee',
    // The floor plan (Spazho Pro, 0.5.0).
    plan: {
      rooms: [
        [
          [-W, ZB],
          [W, ZB],
          [W, ZF],
          [-W, ZF],
        ],
      ],
    },
  },
  start: 'ingresso',
  viewpoints: [
    {
      id: 'ingresso',
      label: { it: 'Ingresso', en: 'Entrance' },
      position: at(0, 1.62, 2.95),
      portrait: { position: at(0, 1.62, 3.2) },
      view: { yaw: 0, pitch: -8, fov: 62 },
      links: ['scrivania'],
    },
    {
      id: 'scrivania',
      label: { it: 'Alla scrivania', en: 'At the desk' },
      position: at(DESK.x + 0.1, 1.28, 0.95),
      portrait: { position: at(DESK.x + 0.1, 1.3, 1.45) },
      view: { yaw: 6, pitch: -9, fov: 55 },
      links: ['ingresso'],
    },
  ],
  hotspots: [
    {
      id: 'calendario',
      label: { it: 'Come funziona', en: 'How it works' },
      position: at(-W + 0.06, CALENDAR.y + CALENDAR.h / 2 + 0.1, CALENDAR.z),
      from: ['ingresso'],
      suggest: 'features',
      read: { node: 'read_calendario' },
    },
    {
      id: 'schedario',
      label: { it: 'Archivio', en: 'Archive' },
      position: at(CABINET.x - CABINET.d / 2 - 0.36, 1.62, CABINET.z),
      from: ['ingresso'],
      suggest: 'x-catalog',
      read: { node: 'read_schedario' },
    },
    {
      id: 'monitor',
      label: { it: 'Sul monitor', en: 'On the monitor' },
      position: at(MONITOR.x, MONITOR.y + MONITOR.h / 2 + 0.1, MONITOR.z),
      from: ['scrivania'],
      suggest: 'x-monitor',
      read: { node: 'read_monitor' },
    },
    {
      id: 'agenda',
      label: { it: 'Agenda', en: 'Diary' },
      position: at(DESK.x - 0.5, DESK.h + 0.4, DESK.z),
      from: ['scrivania'],
      suggest: 'x-diary',
      read: { node: 'read_agenda' },
    },
    {
      id: 'porta',
      label: { it: 'Contatti', en: 'Contact' },
      position: at(W - 0.08, 1.85, DOOR.z + 0.02),
      from: ['ingresso', 'scrivania'],
      suggest: 'contact',
      read: { node: 'read_porta' },
    },
    {
      // The TV remote plays the video: shown only when the site gave one.
      id: 'telecomando',
      label: { it: '▶ Guarda il video', en: '▶ Watch the video' },
      position: at(DESK.x + 0.66, DESK.h + 0.12, DESK.z + 0.2),
      from: ['scrivania'],
      node: 'remote',
      target: { kind: 'play', slot: 'video' },
    },
  ],
  slots: [
    {
      id: 'schermo',
      node: 'slot_screen',
      kind: 'image',
      label: { it: 'Televisore sulla parete', en: 'TV on the wall' },
    },
    {
      id: 'video',
      node: 'slot_screen',
      kind: 'video',
      label: { it: 'Video sul televisore', en: 'Video on the TV' },
    },
  ],
};

const problems = validateSpace(space);
if (problems.length) throw new Error(JSON.stringify(problems, null, 2));

const TEXTURES: { name: Mat; png: Uint8Array }[] = [
  { name: 'floor', png: floorTexture() },
  { name: 'wood', png: woodTexture() },
  { name: 'plaster', png: plasterTexture() },
  { name: 'fabric', png: fabricTexture() },
  { name: 'rug', png: rugTexture() },
  { name: 'outside', png: outsideTexture() },
  { name: 'art', png: artTexture() },
];
const materials = MATERIALS.map((name) => {
  const t = TEXTURES.findIndex((x) => x.name === name);
  if (t >= 0) return { name, unlit: true, texture: t };
  if (name === 'screen')
    return { name, unlit: true, color: [0.06, 0.09, 0.16, 1] as [number, number, number, number] };
  if (name === 'sheet')
    return { name, unlit: true, color: [0.97, 0.96, 0.93, 1] as [number, number, number, number] };
  return { name, unlit: true };
});
const nodes = new Map<string, Primitive[]>();
for (const [key, mesh] of meshes) {
  const [node, mat] = key.split('/') as [string, Mat];
  if (!mesh.indices.length) continue;
  nodes.set(node, [...(nodes.get(node) ?? []), mesh.primitive(MATERIALS.indexOf(mat))]);
}
const glb = writeGlb(
  [...nodes].map(([name, primitives]): MeshNode => ({ name, primitives })),
  materials,
  TEXTURES.map((t) => ({ name: t.name, png: t.png })),
  `Spazho office pack ${PACK_VERSION}`,
);

/** JSON as the repository's Prettier writes it, so `format:check` and the sha256 agree. */
async function pretty(value: unknown): Promise<string> {
  const prettier = await import('prettier');
  const options = (await prettier.resolveConfig(OUT)) ?? {};
  return prettier.format(JSON.stringify(value), { ...options, parser: 'json' });
}

mkdirSync(OUT, { recursive: true });
const files: Record<string, Uint8Array | string> = {
  'scene.glb': glb,
  'space.json': await pretty(space),
};
if (existsSync(join(OUT, 'preview.webp')))
  files['preview.webp'] = readFileSync(join(OUT, 'preview.webp'));
const today = new Date().toISOString().slice(0, 10);
const licenses = {
  files: Object.entries(files).map(([path, data]) => ({
    path,
    license: 'GPL-2.0-or-later',
    author: 'Cleitext',
    source:
      path === 'preview.webp'
        ? 'tools/packs/preview.ts (rendered from scene.glb, no outside source)'
        : 'tools/packs/office.ts (generated, no outside source)',
    date: today,
    sha256: createHash('sha256').update(data).digest('hex'),
  })),
};
files['LICENSES.json'] = await pretty(licenses);
for (const [name, data] of Object.entries(files)) writeFileSync(join(OUT, name), data);
const br = brotliCompressSync(glb, {
  params: {
    [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
    [zlibConstants.BROTLI_PARAM_SIZE_HINT]: glb.length,
  },
});
writeFileSync(join(OUT, 'scene.glb.br'), br);
writeFileSync(join(OUT, 'scene.glb.gz'), gzipSync(glb, { level: 9 }));

const vertices = [...meshes.values()].reduce((n, m) => n + m.count, 0);
console.log(
  `office ${PACK_VERSION}: ${faces.length} faces, ${occluders.length} occluders, ${vertices} vertices, light ${seconds} s, ` +
    `textures ${(TEXTURES.reduce((n, t) => n + t.png.length, 0) / 1024).toFixed(0)} KB, ` +
    `scene.glb ${(glb.length / 1024).toFixed(0)} KB (br ${(br.length / 1024).toFixed(0)} KB)`,
);
