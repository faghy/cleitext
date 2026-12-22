/**
 * Generates the «office» environment pack: scene.glb, space.json and
 * LICENSES.json in packs/office. A small, bright studio: a desk with a monitor
 * and a diary, a wall calendar, a filing cabinet, a bookcase, a window and the
 * door. Everything is drawn from code here, with the light baked into the
 * vertex colours, so the pack has no outside source.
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
import { encodePng, QuadBuilder, writeGlb } from '../glb.ts';
import { validateSpace, type Space } from '../../src/format/space.ts';

const PACK_VERSION = '1.0.0';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../src/public/packs/office');

type C = [number, number, number];
type V = [number, number, number];

// Layout, in metres. The visitor enters at +z and looks towards -z.
const W = 3.0; // half width of the room
const ZB = -3.2; // back wall (window, door)
const ZF = 3.4; // front wall, behind the entrance
const CEIL = 2.9;
const DESK = { z: -1.0, w: 1.9, d: 0.85, h: 0.76 };
const MONITOR = { y: 1.17, w: 1.04, h: 0.585, z: DESK.z - 0.12 };
const CABINET = { x: W - 0.33, z: -0.6, w: 0.62, d: 0.6, h: 1.32 };
const CALENDAR = { z: -0.9, y: 1.62, w: 0.78, h: 0.92 };
const DOOR = { x: 1.85, w: 0.95, h: 2.12 };
const WINDOW = { x: -1.25, y: 1.55, w: 2.0, h: 1.5 };

const PALETTE = {
  wall: [0.9, 0.86, 0.79] as C,
  wallBack: [0.25, 0.3, 0.46] as C, // a night-blue wall behind the desk
  skirting: [0.32, 0.27, 0.22] as C,
  ceiling: [0.95, 0.94, 0.91] as C,
  floor: [0.66, 0.46, 0.3] as C,
  wood: [0.55, 0.37, 0.22] as C,
  woodDark: [0.36, 0.24, 0.15] as C,
  metal: [0.3, 0.33, 0.35] as C,
  steel: [0.62, 0.66, 0.68] as C,
  paper: [0.97, 0.96, 0.92] as C,
  ink: [0.16, 0.2, 0.26] as C,
  red: [0.78, 0.3, 0.2] as C,
  ochre: [0.83, 0.56, 0.2] as C,
  indigo: [0.36, 0.33, 0.86] as C,
  cyan: [0.2, 0.74, 0.84] as C,
  bezel: [0.08, 0.09, 0.1] as C,
  sky: [0.78, 0.9, 0.97] as C,
  frame: [0.96, 0.96, 0.95] as C,
  lamp: [1.0, 0.97, 0.88] as C,
  plant: [0.27, 0.5, 0.3] as C,
  pot: [0.72, 0.42, 0.28] as C,
  binders: [
    [0.18, 0.4, 0.6],
    [0.78, 0.3, 0.2],
    [0.83, 0.56, 0.2],
    [0.25, 0.5, 0.42],
    [0.88, 0.85, 0.78],
  ] as C[],
};

// ---------------------------------------------------------------------------
// Baked light: daylight from the window (back left), the ceiling lamp, a soft
// darkening near the floor and in the corners. Warm, not dramatic.

const L = norm([-0.35, 0.9, -0.45]);
function norm(v: V): V {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

function bake(base: C, p: V, n: V): C {
  const dif = Math.max(n[0] * L[0] + n[1] * L[1] + n[2] * L[2], 0);
  // the window's pool of light
  const wx = p[0] - WINDOW.x,
    wz = p[2] - ZB;
  const win = Math.exp(-(wx * wx * 0.18 + wz * wz * 0.12));
  // the lamp above the desk
  const lx = p[0],
    lz = p[2] - DESK.z,
    ly = CEIL - p[1];
  const lamp = 1 / (1 + (lx * lx + lz * lz + ly * ly) * 0.18);
  const ao = 0.62 + 0.38 * smooth(0, 0.7, p[1]);
  const corner = 0.86 + 0.14 * smooth(W, W - 0.9, Math.abs(p[0]));
  const k = (0.5 + 0.28 * dif + 0.32 * win + 0.3 * lamp) * ao * corner;
  return [
    Math.min(base[0] * k + 0.03 * win, 1),
    Math.min(base[1] * k + 0.035 * win, 1),
    Math.min(base[2] * k + 0.045 * win, 1),
  ];
}
const glow = (c: C): C => [
  Math.min(c[0] * 1.08, 1),
  Math.min(c[1] * 1.08, 1),
  Math.min(c[2] * 1.08, 1),
];

// ---------------------------------------------------------------------------
// Geometry

const solid = new QuadBuilder(); // vertex colours only
const floor = new QuadBuilder(); // floor boards, textured
const screen = new QuadBuilder(); // the personalizable monitor

function quad(b: QuadBuilder, p: V[], n: V, base: C, emissive = false, uv?: number[][]) {
  b.quad(
    p,
    p.map((v) => (emissive ? glow(base) : bake(base, v, n))),
    uv,
  );
}

/** A box; `faces` picks the visible ones (x/X: −x/+x side, y/Y, z/Z), to keep the file small. */
function box(c: V, s: V, base: C, faces = 'xXyYzZ', emissive = false) {
  const [x0, x1] = [c[0] - s[0] / 2, c[0] + s[0] / 2];
  const [y0, y1] = [c[1] - s[1] / 2, c[1] + s[1] / 2];
  const [z0, z1] = [c[2] - s[2] / 2, c[2] + s[2] / 2];
  const f: Record<string, [V[], V]> = {
    Z: [
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, 1],
    ],
    z: [
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      [0, 0, -1],
    ],
    X: [
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      [1, 0, 0],
    ],
    x: [
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      [-1, 0, 0],
    ],
    Y: [
      [
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      [0, 1, 0],
    ],
    y: [
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      [0, -1, 0],
    ],
  };
  for (const k of faces) quad(solid, f[k]![0], f[k]![1], base, emissive);
}

/** A wall or ceiling split in cells, so the baked light has enough vertices. */
function grid(origin: V, du: V, dv: V, nu: number, nv: number, n: V, base: C, b = solid) {
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const at = (a: number, c: number): V => [
        origin[0] + du[0] * a + dv[0] * c,
        origin[1] + du[1] * a + dv[1] * c,
        origin[2] + du[2] * a + dv[2] * c,
      ];
      const uv =
        b === floor
          ? [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ]
          : undefined;
      quad(b, [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], n, base, false, uv);
    }
}
const cells = (len: number, size = 0.5) => Math.max(1, Math.round(len / size));

// Floor: boards (the texture repeats on each 1 m cell)
grid(
  [-W, 0, ZF],
  [1, 0, 0],
  [0, 0, -(ZF - ZB) / cells(ZF - ZB, 1)],
  2 * W,
  cells(ZF - ZB, 1),
  [0, 1, 0],
  PALETTE.floor,
  floor,
);
// Ceiling
grid(
  [-W, CEIL, ZB],
  [(2 * W) / cells(2 * W), 0, 0],
  [0, 0, (ZF - ZB) / cells(ZF - ZB)],
  cells(2 * W),
  cells(ZF - ZB),
  [0, -1, 0],
  PALETTE.ceiling,
);
// Side walls and the front one
grid(
  [-W, 0, ZF],
  [0, 0, -(ZF - ZB) / cells(ZF - ZB)],
  [0, CEIL / cells(CEIL), 0],
  cells(ZF - ZB),
  cells(CEIL),
  [1, 0, 0],
  PALETTE.wall,
);
grid(
  [W, 0, ZB],
  [0, 0, (ZF - ZB) / cells(ZF - ZB)],
  [0, CEIL / cells(CEIL), 0],
  cells(ZF - ZB),
  cells(CEIL),
  [-1, 0, 0],
  PALETTE.wall,
);
grid(
  [W, 0, ZF],
  [-(2 * W) / cells(2 * W), 0, 0],
  [0, CEIL / cells(CEIL), 0],
  cells(2 * W),
  cells(CEIL),
  [0, 0, -1],
  PALETTE.wall,
);

// Back wall, with holes for the window and the door: drawn as strips around them.
{
  const z = ZB;
  const n: V = [0, 0, 1];
  const wl = WINDOW.x - WINDOW.w / 2,
    wr = WINDOW.x + WINDOW.w / 2,
    wb = WINDOW.y - WINDOW.h / 2,
    wt = WINDOW.y + WINDOW.h / 2;
  const dl = DOOR.x - DOOR.w / 2,
    dr = DOOR.x + DOOR.w / 2;
  const strip = (x0: number, x1: number, y0: number, y1: number) =>
    grid(
      [x0, y0, z],
      [(x1 - x0) / cells(x1 - x0), 0, 0],
      [0, (y1 - y0) / cells(y1 - y0), 0],
      cells(x1 - x0),
      cells(y1 - y0),
      n,
      PALETTE.wallBack,
    );
  strip(-W, wl, 0, CEIL);
  strip(wl, wr, 0, wb);
  strip(wl, wr, wt, CEIL);
  strip(wr, dl, 0, CEIL);
  strip(dl, dr, DOOR.h, CEIL);
  strip(dr, W, 0, CEIL);
  // window: sky, frame and the cross of the casement
  box([WINDOW.x, WINDOW.y, z - 0.02], [WINDOW.w, WINDOW.h, 0.02], PALETTE.sky, 'Z', true);
  for (const [cx, cy, sx, sy] of [
    [WINDOW.x, wt, WINDOW.w + 0.1, 0.07],
    [WINDOW.x, wb, WINDOW.w + 0.1, 0.07],
    [wl, WINDOW.y, 0.07, WINDOW.h],
    [wr, WINDOW.y, 0.07, WINDOW.h],
    [WINDOW.x, WINDOW.y, 0.05, WINDOW.h],
    [WINDOW.x, WINDOW.y + 0.15, WINDOW.w, 0.045],
  ] as const)
    box([cx, cy, z + 0.03], [sx, sy, 0.07], PALETTE.frame, 'ZxXyY');
  box([WINDOW.x, wb - 0.04, z + 0.1], [WINDOW.w + 0.2, 0.04, 0.22], PALETTE.frame, 'YZ'); // sill
  // a few roofs and a hill seen through the window, flat and low
  box([WINDOW.x - 0.45, wb + 0.18, z - 0.005], [0.6, 0.36, 0.004], [0.86, 0.66, 0.5], 'Z', true);
  box([WINDOW.x + 0.4, wb + 0.13, z - 0.005], [0.7, 0.26, 0.004], [0.74, 0.55, 0.45], 'Z', true);
  // door: leaf, frame, handle
  box([DOOR.x, DOOR.h / 2, z + 0.02], [DOOR.w, DOOR.h, 0.04], PALETTE.wood, 'Z');
  for (const [cx, cy, sx, sy] of [
    [dl - 0.03, DOOR.h / 2, 0.06, DOOR.h + 0.06],
    [dr + 0.03, DOOR.h / 2, 0.06, DOOR.h + 0.06],
    [DOOR.x, DOOR.h + 0.03, DOOR.w + 0.12, 0.06],
  ] as const)
    box([cx, cy, z + 0.04], [sx, sy, 0.08], PALETTE.woodDark, 'ZxX');
  box([DOOR.x, 1.55, z + 0.045], [DOOR.w - 0.25, 0.55, 0.01], [0.62, 0.43, 0.27], 'Z'); // panel
  box([DOOR.x, 0.6, z + 0.045], [DOOR.w - 0.25, 0.7, 0.01], [0.62, 0.43, 0.27], 'Z');
  box([dr - 0.12, 1.02, z + 0.08], [0.13, 0.03, 0.05], PALETTE.steel, 'ZyYxX');
  // a little sign by the door
  box([dl - 0.3, 1.5, z + 0.01], [0.26, 0.16, 0.015], PALETTE.paper, 'Z');
  box([dl - 0.3, 1.52, z + 0.02], [0.18, 0.025, 0.005], PALETTE.ink, 'Z');
  box([dl - 0.3, 1.47, z + 0.02], [0.12, 0.02, 0.005], PALETTE.cyan, 'Z');
}

// Skirting boards
box([0, 0.05, ZF - 0.01], [2 * W, 0.1, 0.02], PALETTE.skirting, 'z');
box([-W + 0.01, 0.05, (ZF + ZB) / 2], [0.02, 0.1, ZF - ZB], PALETTE.skirting, 'X');
box([W - 0.01, 0.05, (ZF + ZB) / 2], [0.02, 0.1, ZF - ZB], PALETTE.skirting, 'x');

// Ceiling lamp above the desk
box([0, CEIL - 0.03, DESK.z + 0.2], [1.3, 0.04, 0.32], PALETTE.lamp, 'yxXzZ', true);

// The desk: top, legs, a modesty panel; the visitor stands in front of it
{
  const top = DESK.h;
  box([0, top - 0.02, DESK.z], [DESK.w, 0.04, DESK.d], PALETTE.wood, 'YZxXz');
  for (const sx of [-1, 1])
    box(
      [sx * (DESK.w / 2 - 0.05), (top - 0.04) / 2, DESK.z],
      [0.05, top - 0.04, DESK.d - 0.06],
      PALETTE.woodDark,
      'xXZ',
    );
  box([0, top / 2 + 0.05, DESK.z - 0.1], [DESK.w - 0.12, top - 0.25, 0.03], PALETTE.woodDark, 'Z');
  // monitor on a stand, facing the visitor
  box([0, top + 0.01, MONITOR.z], [0.3, 0.02, 0.2], PALETTE.bezel, 'YZxX');
  box([0, top + 0.16, MONITOR.z - 0.04], [0.06, 0.3, 0.04], PALETTE.bezel, 'ZxX');
  box(
    [0, MONITOR.y, MONITOR.z - 0.03],
    [MONITOR.w + 0.05, MONITOR.h + 0.05, 0.04],
    PALETTE.bezel,
    'ZxXyYz',
  );
  // keyboard and mouse
  box([0, top + 0.012, DESK.z + 0.22], [0.48, 0.024, 0.15], [0.86, 0.86, 0.84], 'YZxX');
  for (let r = 0; r < 4; r++)
    box([0, top + 0.026, DESK.z + 0.17 + r * 0.033], [0.42, 0.006, 0.02], [0.7, 0.7, 0.69], 'Y');
  box([0.36, top + 0.015, DESK.z + 0.22], [0.06, 0.03, 0.1], [0.86, 0.86, 0.84], 'YZxX');
  // the diary: a closed ochre book with a ribbon, and a pen
  const ax = -0.6,
    az = DESK.z + 0.12;
  box([ax, top + 0.022, az], [0.3, 0.044, 0.38], PALETTE.ochre, 'YZxXz');
  box([ax + 0.005, top + 0.022, az], [0.29, 0.034, 0.37], PALETTE.paper, 'Z');
  box([ax + 0.06, top + 0.045, az - 0.02], [0.025, 0.002, 0.4], PALETTE.red, 'YZ');
  box([ax + 0.2, top + 0.008, az + 0.08], [0.012, 0.012, 0.16], PALETTE.ink, 'YxX');
  // a mug and a small plant
  box([0.72, top + 0.05, DESK.z + 0.05], [0.08, 0.1, 0.08], PALETTE.cyan, 'YZxXz');
  box([-0.82, top + 0.06, DESK.z - 0.28], [0.12, 0.12, 0.12], PALETTE.pot, 'YZxX');
  box([-0.82, top + 0.2, DESK.z - 0.28], [0.2, 0.16, 0.18], PALETTE.plant, 'YZxXz');
  // the chair behind the desk
  box([0, 0.48, DESK.z - 0.75], [0.5, 0.07, 0.48], [0.2, 0.24, 0.27], 'YZxX');
  box([0, 0.95, DESK.z - 0.98], [0.48, 0.6, 0.06], [0.2, 0.24, 0.27], 'ZYxX');
  box([0, 0.24, DESK.z - 0.75], [0.06, 0.44, 0.06], PALETTE.metal, 'ZxX');
  // two chairs for visitors, in front of the desk
  for (const sx of [-0.68, 0.68]) {
    box([sx, 0.46, DESK.z + 0.8], [0.44, 0.05, 0.42], PALETTE.indigo, 'YZxXz');
    box([sx, 0.7, DESK.z + 1.0], [0.44, 0.42, 0.04], PALETTE.indigo, 'ZYxXz');
    for (const [dx, dz] of [
      [-0.19, -0.18],
      [0.19, -0.18],
      [-0.19, 0.18],
      [0.19, 0.18],
    ] as const)
      box([sx + dx, 0.22, DESK.z + 0.8 + dz], [0.03, 0.44, 0.03], PALETTE.metal, 'ZxXz');
  }
}
// The monitor's screen: the slot surface
{
  const z = MONITOR.z - 0.005;
  const [x0, x1, y0, y1] = [
    -MONITOR.w / 2,
    MONITOR.w / 2,
    MONITOR.y - MONITOR.h / 2,
    MONITOR.y + MONITOR.h / 2,
  ];
  screen.quad(
    [
      [x0, y0, z],
      [x1, y0, z],
      [x1, y1, z],
      [x0, y1, z],
    ],
    [
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
    ],
    [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ],
  );
}

// The wall calendar, on the left wall: a page with the month's grid, some days marked
{
  const x = -W + 0.012;
  const { z, y, w, h } = CALENDAR;
  box([x, y, z], [0.02, h, w], PALETTE.paper, 'X');
  box([x + 0.012, y + h / 2 - 0.09, z], [0.004, 0.16, w], PALETTE.indigo, 'X'); // header band
  box([x + 0.016, y + h / 2 - 0.09, z], [0.002, 0.04, w * 0.45], PALETTE.paper, 'X'); // month name
  box([x + 0.02, y + h / 2 + 0.02, z], [0.03, 0.04, 0.02], PALETTE.metal, 'XyY'); // nail
  const cols = 7,
    rows = 5,
    gw = (w - 0.1) / cols,
    gh = (h - 0.3) / rows;
  const marked: Record<string, C> = {
    '1,2': PALETTE.red,
    '3,4': PALETTE.ochre,
    '4,1': PALETTE.red,
    '2,5': PALETTE.indigo,
  };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const cz = z + w / 2 - 0.05 - (c + 0.5) * gw;
      const cy = y + h / 2 - 0.22 - (r + 0.5) * gh;
      const m = marked[`${r},${c}`];
      box([x + 0.012, cy, cz], [0.004, gh - 0.025, gw - 0.025], m ?? [0.9, 0.89, 0.85], 'X');
      if (!m)
        box(
          [x + 0.016, cy + gh / 2 - 0.035, cz + gw / 2 - 0.035],
          [0.002, 0.02, 0.03],
          [0.55, 0.56, 0.58],
          'X',
        );
    }
}

// The bookcase on the left wall, nearer the entrance, with binders
{
  const x = -W + 0.2,
    z = 1.2,
    w = 1.6,
    h = 2.0;
  box([x, h / 2, z], [0.4, h, w], PALETTE.wood, 'XY');
  for (let s = 0; s < 5; s++) {
    const y = 0.08 + s * 0.46;
    box([x + 0.01, y, z], [0.38, 0.03, w - 0.04], PALETTE.woodDark, 'YX');
    if (s === 4) break;
    let zz = z + w / 2 - 0.08;
    let k = s * 3;
    while (zz > z - w / 2 + 0.12) {
      const t = 0.06 + ((k * 7) % 3) * 0.015;
      const bh = 0.3 + ((k * 5) % 4) * 0.02;
      box(
        [x + 0.02, y + 0.015 + bh / 2, zz - t / 2],
        [0.3, bh, t - 0.006],
        PALETTE.binders[k % 5]!,
        'XYzZ',
      );
      zz -= t + (k % 6 === 5 ? 0.12 : 0);
      k++;
    }
  }
}

// The filing cabinet on the right wall: four drawers with handles and label slots
{
  const { x, z, w, d, h } = CABINET;
  box([x, h / 2, z], [d, h, w], PALETTE.steel, 'xYzZ');
  for (let i = 0; i < 4; i++) {
    const y = 0.17 + i * 0.315;
    box([x - d / 2 - 0.005, y, z], [0.012, 0.28, w - 0.05], [0.68, 0.72, 0.74], 'x');
    box([x - d / 2 - 0.02, y + 0.05, z], [0.02, 0.025, 0.22], PALETTE.metal, 'xyY');
    box([x - d / 2 - 0.013, y - 0.03, z], [0.004, 0.05, 0.1], PALETTE.paper, 'x');
  }
  // one drawer half open, folders showing
  const oy = 0.17 + 2 * 0.315;
  box([x - d / 2 - 0.15, oy, z], [0.3, 0.27, w - 0.07], [0.68, 0.72, 0.74], 'xzZ');
  box([x - d / 2 - 0.31, oy + 0.05, z], [0.02, 0.025, 0.22], PALETTE.metal, 'xyY');
  for (let f = 0; f < 6; f++)
    box(
      [x - d / 2 - 0.05 - f * 0.045, oy + 0.14, z],
      [0.012, 0.1, w - 0.12],
      PALETTE.binders[(f + 2) % 5]!,
      'xXY',
    );
  // a plant on top
  box([x, h + 0.1, z], [0.2, 0.2, 0.2], PALETTE.pot, 'xYzZ');
  box([x, h + 0.33, z], [0.34, 0.3, 0.34], PALETTE.plant, 'xYzZ');
}

// A clock on the right wall, above the cabinet
{
  const x = W - 0.012,
    y = 2.25,
    z = CABINET.z;
  box([x, y, z], [0.02, 0.32, 0.32], PALETTE.paper, 'x');
  box([x - 0.012, y + 0.05, z], [0.004, 0.1, 0.018], PALETTE.ink, 'x');
  box([x - 0.014, y, z - 0.04], [0.004, 0.018, 0.08], PALETTE.ink, 'x');
}

// ---------------------------------------------------------------------------
// Floor texture, 128×128: warm boards, tinted by the vertex colour.

function floorTexture(): Uint8Array {
  const S = 128;
  const px = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const board = Math.floor(x / 16);
      const joint = x % 16 === 0 || (y + board * 37) % 128 === 0;
      const grain = 0.5 + 0.5 * Math.sin((y + board * 11) * 0.35 + Math.sin(x * 0.9) * 1.5);
      const shade = 0.88 + ((board * 29) % 7) * 0.02 + grain * 0.05;
      const v = joint ? 150 : Math.round(230 * shade);
      const o = (y * S + x) * 4;
      px[o] = Math.min(v, 255);
      px[o + 1] = Math.min(Math.round(v * 0.97), 255);
      px[o + 2] = Math.min(Math.round(v * 0.93), 255);
      px[o + 3] = 255;
    }
  return encodePng(S, S, px);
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
  },
  start: 'ingresso',
  viewpoints: [
    {
      id: 'ingresso',
      label: { it: 'Ingresso', en: 'Entrance' },
      position: at(0, 1.62, 2.9),
      portrait: { position: at(0, 1.62, 3.2) },
      view: { yaw: 0, pitch: -7, fov: 62 },
      links: ['scrivania'],
    },
    {
      id: 'scrivania',
      label: { it: 'Alla scrivania', en: 'At the desk' },
      position: at(0, 1.32, 0.8),
      portrait: { position: at(0, 1.35, 1.35) },
      view: { yaw: 0, pitch: -3, fov: 52 },
      links: ['ingresso'],
    },
  ],
  hotspots: [
    {
      id: 'calendario',
      label: { it: 'Come funziona', en: 'How it works' },
      position: at(-W + 0.05, CALENDAR.y + 0.1, CALENDAR.z),
      from: ['ingresso'],
      suggest: 'features',
    },
    {
      id: 'schedario',
      label: { it: 'Archivio', en: 'Archive' },
      position: at(CABINET.x - CABINET.d / 2 - 0.05, 1.0, CABINET.z),
      from: ['ingresso'],
      suggest: 'x-catalog',
    },
    {
      id: 'monitor',
      label: { it: 'Sul monitor', en: 'On the monitor' },
      position: at(0, MONITOR.y + MONITOR.h / 2 + 0.12, MONITOR.z),
      from: ['scrivania'],
      suggest: 'x-monitor',
    },
    {
      id: 'agenda',
      label: { it: 'Agenda', en: 'Diary' },
      position: at(-0.6, DESK.h + 0.12, DESK.z + 0.12),
      from: ['scrivania'],
      suggest: 'x-diary',
    },
    {
      id: 'porta',
      label: { it: 'Contatti', en: 'Contact' },
      position: at(DOOR.x, 1.45, ZB + 0.1),
      from: ['ingresso', 'scrivania'],
      suggest: 'contact',
    },
    {
      // The keyboard plays the monitor's video: shown only when the site gave one.
      id: 'tastiera',
      label: { it: '▶ Guarda il video', en: '▶ Watch the video' },
      position: at(0.25, DESK.h + 0.1, DESK.z + 0.25),
      from: ['scrivania'],
      target: { kind: 'play', slot: 'video' },
    },
  ],
  slots: [
    {
      id: 'schermo',
      node: 'slot_screen',
      kind: 'image',
      label: { it: 'Monitor sulla scrivania', en: 'Monitor on the desk' },
    },
    {
      id: 'video',
      node: 'slot_screen',
      kind: 'video',
      label: { it: 'Video sul monitor', en: 'Video on the monitor' },
    },
  ],
};

const problems = validateSpace(space);
if (problems.length) throw new Error(JSON.stringify(problems, null, 2));

const glb = writeGlb(
  [
    { name: 'room', primitives: [solid.primitive(0)] },
    { name: 'floor', primitives: [floor.primitive(1, true)] },
    { name: 'slot_screen', primitives: [screen.primitive(2, true)] },
  ],
  [
    { name: 'baked', unlit: true },
    { name: 'floor', unlit: true, texture: 0 },
    { name: 'slot_screen', unlit: true, color: [0.06, 0.09, 0.16, 1] },
  ],
  [{ name: 'floor', png: floorTexture() }],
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
writeFileSync(
  join(OUT, 'scene.glb.br'),
  brotliCompressSync(glb, {
    params: {
      [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
      [zlibConstants.BROTLI_PARAM_SIZE_HINT]: glb.length,
    },
  }),
);
writeFileSync(join(OUT, 'scene.glb.gz'), gzipSync(glb, { level: 9 }));

console.log(
  `office ${PACK_VERSION}: ${solid.count + floor.count + screen.count} vertices, scene.glb ${(glb.length / 1024).toFixed(0)} KB`,
);
