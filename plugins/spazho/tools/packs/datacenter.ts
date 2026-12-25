/**
 * Generates the «datacenter» environment pack: scene.glb, space.json and
 * LICENSES.json in packs/datacenter. Everything is drawn from code here, with
 * the light baked into the vertex colours, so the pack has no outside source.
 *
 *   node tools/packs/datacenter.ts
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

const PACK_VERSION = '1.2.0';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../src/public/packs/datacenter');

type C = [number, number, number];
type V = [number, number, number];

// Layout, in metres.
const AISLE = 1.1; // half width of the cold aisle
const RACK_W = 0.62;
const RACK_H = 2.1;
const RACK_D = 1.0;
const RACKS = 16;
const Z0 = 1.5; // first rack edge
const ZEND = Z0 - RACKS * RACK_W - 1.6; // end wall
const ZBACK = 4.6; // wall behind the entrance
const ROOM = 3.0; // half width of the room
const CEIL = 3.2;
// 1.1.0: a bigger screen (16:9), readable from the end of the aisle, and a stand with the remote.
const SCREEN = { y: 1.72, w: 3.6, h: 2.025 };
const REMOTE = { x: 0.9, z: ZEND + 1.2, top: 0.95 };

/** A rectangle on the floor, its corners rounded to the centimetre. */
const rect = (x0: number, z0: number, x1: number, z1: number): [number, number][] =>
  (
    [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ] as [number, number][]
  ).map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]);

const PALETTE = {
  rack: [0.13, 0.16, 0.16] as C,
  frame: [0.09, 0.11, 0.11] as C,
  unit: [0.22, 0.27, 0.27] as C,
  top: [0.08, 0.1, 0.1] as C,
  tray: [0.76, 0.35, 0.17] as C, // terracotta
  floor: [0.44, 0.47, 0.47] as C,
  ceiling: [0.1, 0.12, 0.13] as C,
  wall: [0.15, 0.18, 0.18] as C,
  light: [0.85, 0.95, 0.95] as C,
  bezel: [0.05, 0.06, 0.06] as C,
  leds: [
    [0.3, 0.74, 0.68],
    [0.55, 0.95, 0.85],
    [0.76, 0.35, 0.17],
  ] as C[],
};

// ---------------------------------------------------------------------------
// Baked light: a soft key light, the glow of the aisle and a darkening near the floor.

const L = norm([0.25, 1.0, 0.45]);
function norm(v: V): V {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

function bake(base: C, p: V, n: V, floor = false): C {
  const dif = Math.max(n[0] * L[0] + n[1] * L[1] + n[2] * L[2], 0);
  const aisle = Math.exp(-Math.abs(p[0]) * 0.9);
  const ao = 0.55 + 0.45 * smooth(0, 0.9, p[1]);
  // the far end and the corners of the room are darker
  const depth = 0.75 + 0.25 * smooth(ZEND, Z0, p[2]);
  const k = (0.35 + 0.35 * dif + 0.55 * aisle) * ao * depth;
  const out: C = [
    base[0] * k + 0.04 * aisle,
    base[1] * k + 0.1 * aisle,
    base[2] * k + 0.09 * aisle,
  ];
  if (floor) {
    // reflection of the ceiling strips on the glossy tiles
    const strip = Math.exp(-Math.abs(p[0]) * 3.5) * (0.6 + 0.4 * Math.sin(p[2] * 1.65 + 1.2));
    out[0] += 0.18 * strip;
    out[1] += 0.22 * strip;
    out[2] += 0.26 * strip;
  }
  return out;
}
const glow = (c: C): C => [
  Math.min(c[0] * 1.6, 1),
  Math.min(c[1] * 1.6, 1),
  Math.min(c[2] * 1.6, 1),
];

// ---------------------------------------------------------------------------
// Geometry

const solid = new QuadBuilder(); // vertex colours only
const floor = new QuadBuilder(); // floor tiles, textured
const screen = new QuadBuilder(); // the personalizable screen
const remoteParts = new QuadBuilder(); // the TV remote on the stand (1.2.0): its own node, to click it
/** The sheets where the pages are read in the scene (1.2.0), one node each. */
const sheets = new Map<string, QuadBuilder>();

/**
 * A sheet: a flat quad facing `n` ('x+', 'x-', 'z+'), corners bottom-left,
 * bottom-right, top-right, top-left, UVs as a picture (engine 0.4.0 reads
 * the page on it), with a dark holder behind it.
 */
function sheet(id: string, c: V, facing: 'x+' | 'x-' | 'z+', w: number, h: number) {
  const b = new QuadBuilder();
  const right: V = facing === 'x+' ? [0, 0, -1] : facing === 'x-' ? [0, 0, 1] : [1, 0, 0];
  const n: V = facing === 'x+' ? [1, 0, 0] : facing === 'x-' ? [-1, 0, 0] : [0, 0, 1];
  const at = (dx: number, dy: number): V => [
    c[0] + right[0] * dx + n[0] * 0.012,
    c[1] + dy,
    c[2] + right[2] * dx + n[2] * 0.012,
  ];
  b.quad(
    [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)],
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
  sheets.set(id, b);
  // the holder: a dark plate a little larger, and a clip on top
  const plate: V = [Math.abs(n[0]) ? 0.01 : w + 0.06, h + 0.06, Math.abs(n[2]) ? 0.01 : w + 0.06];
  const face = facing === 'x+' ? 'X' : facing === 'x-' ? 'x' : 'Z';
  box([c[0] + n[0] * 0.004, c[1], c[2] + n[2] * 0.004], plate, PALETTE.bezel, face);
  box(
    [c[0] + n[0] * 0.016, c[1] + h / 2 + 0.01, c[2] + n[2] * 0.016],
    [Math.abs(n[0]) ? 0.02 : 0.12, 0.035, Math.abs(n[2]) ? 0.02 : 0.12],
    PALETTE.tray,
    face + 'Y',
    true,
  );
}

function quad(
  b: QuadBuilder,
  p: V[],
  n: V,
  base: C,
  emissive = false,
  uv?: number[][],
  isFloor = false,
) {
  b.quad(
    p,
    p.map((v) => (emissive ? glow(base) : bake(base, v, n, isFloor))),
    uv,
  );
}

/** A box; `faces` picks the visible ones, to keep the file small. */
/** Where box() draws: the room, or (for a while) the remote's own node. */
let solidTarget = solid;

function box(c: V, s: V, base: C, faces = 'xXyYzZ', emissive = false) {
  const [x0, x1] = [c[0] - s[0] / 2, c[0] + s[0] / 2];
  const [y0, y1] = [c[1] - s[1] / 2, c[1] + s[1] / 2];
  const [z0, z1] = [c[2] - s[2] / 2, c[2] + s[2] / 2];
  if (faces.includes('Z'))
    quad(
      solidTarget,
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, 1],
      base,
      emissive,
    );
  if (faces.includes('z'))
    quad(
      solidTarget,
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      [0, 0, -1],
      base,
      emissive,
    );
  if (faces.includes('X'))
    quad(
      solidTarget,
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      [1, 0, 0],
      base,
      emissive,
    );
  if (faces.includes('x'))
    quad(
      solidTarget,
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      [-1, 0, 0],
      base,
      emissive,
    );
  if (faces.includes('Y'))
    quad(
      solidTarget,
      [
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      [0, 1, 0],
      base,
      emissive,
    );
  if (faces.includes('y'))
    quad(
      solidTarget,
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      [0, -1, 0],
      base,
      emissive,
    );
}

/** A surface split in cells, so the baked light has enough vertices. */
function grid(
  b: QuadBuilder,
  origin: V,
  du: V,
  dv: V,
  nu: number,
  nv: number,
  n: V,
  base: C,
  uvOf?: (i: number, j: number) => number[][],
  isFloor = false,
) {
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const at = (a: number, c: number): V => [
        origin[0] + du[0] * a + dv[0] * c,
        origin[1] + du[1] * a + dv[1] * c,
        origin[2] + du[2] * a + dv[2] * c,
      ];
      quad(
        b,
        [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)],
        n,
        base,
        false,
        uvOf?.(i, j),
        isFloor,
      );
    }
}

// Fixed pseudo-random numbers: the same scene every time.
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

for (const side of [-1, 1]) {
  const aisleFace = side < 0 ? 'X' : 'x';
  for (let i = 0; i < RACKS; i++) {
    const z = Z0 - RACK_W / 2 - i * RACK_W;
    const cx = side * (AISLE + RACK_D / 2);
    box(
      [cx, RACK_H / 2, z],
      [RACK_D, RACK_H, RACK_W - 0.02],
      PALETTE.rack,
      aisleFace + 'Yz' + (i === 0 ? 'Z' : ''),
    );
    const fx = side * (AISLE - 0.005);
    box([fx, RACK_H / 2, z], [0.02, RACK_H, RACK_W - 0.02], PALETTE.frame, aisleFace);
    let y = 0.12;
    while (y < RACK_H - 0.15) {
      const u = rnd() < 0.7 ? 0.045 : 0.09;
      if (rnd() < 0.85) {
        box(
          [fx - side * 0.012, y + u / 2, z],
          [0.02, u - 0.008, RACK_W - 0.1],
          PALETTE.unit,
          aisleFace + 'Y',
        );
        const leds = 1 + Math.floor(rnd() * 3);
        for (let k = 0; k < leds; k++) {
          const c = PALETTE.leds[rnd() < 0.7 ? 0 : rnd() < 0.6 ? 1 : 2]!;
          box(
            [fx - side * 0.024, y + u / 2, z - side * (0.2 - k * 0.035)],
            [0.01, 0.012, 0.018],
            c,
            aisleFace,
            true,
          );
        }
      }
      y += u;
    }
    box([cx, RACK_H + 0.02, z], [RACK_D, 0.04, RACK_W - 0.02], PALETTE.top, 'Y' + aisleFace);
  }
  // cable tray above each row
  box(
    [side * (AISLE + 0.5), 2.55, Z0 - (RACKS * RACK_W) / 2],
    [0.35, 0.06, RACKS * RACK_W],
    PALETTE.tray,
    'yxXZ',
  );
}

// Floor: 60 cm tiles; the cold aisle has perforated ones (right half of the texture).
const TILE = 0.6;
const nx = Math.round((2 * ROOM) / TILE);
const nz = Math.ceil((ZBACK - ZEND) / TILE);
grid(
  floor,
  [-ROOM, 0, ZBACK],
  [TILE, 0, 0],
  [0, 0, -TILE],
  nx,
  nz,
  [0, 1, 0],
  PALETTE.floor,
  (i) => {
    const perforated = Math.abs(-ROOM + (i + 0.5) * TILE) < AISLE - 0.2;
    const u0 = perforated ? 0.5 : 0;
    return [
      [u0, 0],
      [u0 + 0.5, 0],
      [u0 + 0.5, 1],
      [u0, 1],
    ];
  },
  true,
);
// Ceiling, walls
const cells = (len: number) => Math.max(1, Math.round(len / 0.6));
grid(
  solid,
  [-ROOM, CEIL, ZEND],
  [(2 * ROOM) / cells(2 * ROOM), 0, 0],
  [0, 0, (ZBACK - ZEND) / cells(ZBACK - ZEND)],
  cells(2 * ROOM),
  cells(ZBACK - ZEND),
  [0, -1, 0],
  PALETTE.ceiling,
);
grid(
  solid,
  [-ROOM, 0, ZEND],
  [(2 * ROOM) / cells(2 * ROOM), 0, 0],
  [0, CEIL / cells(CEIL), 0],
  cells(2 * ROOM),
  cells(CEIL),
  [0, 0, 1],
  PALETTE.wall,
);
grid(
  solid,
  [ROOM, 0, ZBACK],
  [-(2 * ROOM) / cells(2 * ROOM), 0, 0],
  [0, CEIL / cells(CEIL), 0],
  cells(2 * ROOM),
  cells(CEIL),
  [0, 0, -1],
  PALETTE.wall,
);
grid(
  solid,
  [-ROOM, 0, ZBACK],
  [0, 0, -(ZBACK - ZEND) / cells(ZBACK - ZEND)],
  [0, CEIL / cells(CEIL), 0],
  cells(ZBACK - ZEND),
  cells(CEIL),
  [1, 0, 0],
  PALETTE.wall,
);
grid(
  solid,
  [ROOM, 0, ZEND],
  [0, 0, (ZBACK - ZEND) / cells(ZBACK - ZEND)],
  [0, CEIL / cells(CEIL), 0],
  cells(ZBACK - ZEND),
  cells(CEIL),
  [-1, 0, 0],
  PALETTE.wall,
);
// Light strips above the aisle
for (let i = 0; i < 7; i++)
  box([0, CEIL - 0.05, 2.6 - i * 1.9], [0.18, 0.04, 1.2], PALETTE.light, 'y', true);
// Screen on the end wall: bezel, then the slot surface
box([0, SCREEN.y, ZEND + 0.05], [SCREEN.w + 0.12, SCREEN.h + 0.12, 0.08], PALETTE.bezel, 'ZxXyY');
{
  const z = ZEND + 0.095;
  const [x0, x1, y0, y1] = [
    -SCREEN.w / 2,
    SCREEN.w / 2,
    SCREEN.y - SCREEN.h / 2,
    SCREEN.y + SCREEN.h / 2,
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

// The stand with the remote control, in front of the screen, to the right of the aisle
box([REMOTE.x, REMOTE.top / 2, REMOTE.z], [0.1, REMOTE.top, 0.1], PALETTE.frame, 'xXzZ');
box([REMOTE.x, 0.015, REMOTE.z], [0.3, 0.03, 0.3], PALETTE.frame, 'xXzZy');
box([REMOTE.x, REMOTE.top + 0.02, REMOTE.z], [0.3, 0.04, 0.3], PALETTE.bezel, 'xXzZy');
{
  // A TV remote (1.2.0), lying on the stand, its buttons towards the ceiling: a little
  // larger than a real one, to be seen from the screen's place.
  const into = (c: V, sz: V, col: C, faces = 'xXzZY', emissive = false) => {
    const keep = solidTarget;
    solidTarget = remoteParts;
    box(c, sz, col, faces, emissive);
    solidTarget = keep;
  };
  const x = REMOTE.x;
  const z = REMOTE.z;
  const y = REMOTE.top + 0.04;
  const L = 0.27; // length, along z
  into([x, y + 0.016, z], [0.075, 0.032, L], [0.07, 0.075, 0.08]);
  into([x, y + 0.033, z], [0.065, 0.003, L - 0.012], [0.12, 0.13, 0.14], 'Y');
  const top = y + 0.036;
  // power, red, at the far end
  into(
    [x - 0.018, top, z - L / 2 + 0.025],
    [0.016, 0.006, 0.016],
    [0.8, 0.15, 0.12],
    'xXzZY',
    true,
  );
  // the play button: large, in the warm colour, glowing
  into([x, top + 0.002, z - 0.045], [0.036, 0.01, 0.036], PALETTE.tray, 'xXzZY', true);
  into([x + 0.004, top + 0.0075, z - 0.045], [0.012, 0.002, 0.014], [1, 1, 1], 'Y', true);
  // the ring of arrows around it
  for (const [dx, dz] of [
    [0, -0.032],
    [0, 0.032],
    [-0.028, 0],
    [0.028, 0],
  ] as const)
    into([x + dx, top, z - 0.045 + dz], [0.014, 0.005, 0.012], [0.3, 0.32, 0.34]);
  // numbers, 3 × 4
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 3; col++)
      into(
        [x - 0.02 + col * 0.02, top, z + 0.02 + row * 0.022],
        [0.014, 0.004, 0.012],
        [0.42, 0.45, 0.47],
      );
  // volume and channel, in the accent colour
  into([x - 0.025, top, z - 0.1], [0.01, 0.004, 0.03], PALETTE.leds[0]!, 'xXzZY', true);
  into([x + 0.025, top, z - 0.1], [0.01, 0.004, 0.03], PALETTE.leds[0]!, 'xXzZY', true);
}

// The sheets with the pages (1.2.0): on the racks by each point, and by the screen.
sheet('funzioni', [-AISLE + 0.05, 1.38, 0.9], 'x+', 0.5, 0.68);
sheet('estensioni', [AISLE - 0.05, 1.3, 0.3], 'x-', 0.5, 0.68);
sheet('integrazioni', [-AISLE + 0.05, 1.3, -3.2], 'x+', 0.5, 0.68);
sheet('download', [AISLE - 0.05, 1.3, -4.4], 'x-', 0.5, 0.68);
sheet('documentazione', [-2.35, 1.55, ZEND + 0.02], 'z+', 0.78, 1.04);

// ---------------------------------------------------------------------------
// Floor texture, 256×128: plain tile | perforated tile. Grey, tinted by the vertex colour.

function floorTexture(): Uint8Array {
  const W = 256,
    H = 128;
  const px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const lx = x % 128,
        perforated = x >= 128;
      let v = 235;
      if (lx < 3 || lx > 124 || y < 3 || y > 124)
        v = 120; // grout
      else if (lx < 6 || lx > 121 || y < 6 || y > 121)
        v = 250; // bevel
      else if (perforated) {
        const cx = ((lx - 6) % 10) - 5,
          cy = ((y - 6) % 10) - 5;
        if (cx * cx + cy * cy < 7) v = 150;
      }
      const o = (y * W + x) * 4;
      px[o] = px[o + 1] = px[o + 2] = v;
      px[o + 3] = 255;
    }
  return encodePng(W, H, px);
}

// ---------------------------------------------------------------------------
// The space

const at = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
const space: Space = {
  format: 'spazho.space',
  version: 1,
  id: 'datacenter',
  name: { it: 'Data center', en: 'Data center' },
  basedOn: { pack: 'datacenter', version: PACK_VERSION },
  environment: {
    type: 'model',
    src: 'scene.glb',
    background: '#0f1312',
    accent: '#4cbcae',
    warm: '#c25a2c',
    // The floor plan (Spazho Pro, 0.5.0): the room and the two rows of racks.
    plan: {
      rooms: [
        rect(-ROOM, ZEND, ROOM, ZBACK),
        rect(-AISLE - RACK_D, Z0 - RACKS * RACK_W, -AISLE, Z0),
        rect(AISLE, Z0 - RACKS * RACK_W, AISLE + RACK_D, Z0),
      ],
    },
  },
  start: 'ingresso',
  viewpoints: [
    {
      id: 'ingresso',
      label: { it: 'Ingresso', en: 'Entrance' },
      position: at(-0.15, 1.65, 3.4),
      view: { yaw: 0, pitch: -4, fov: 58 },
      links: ['corridoio'],
    },
    {
      id: 'corridoio',
      label: { it: 'Corridoio', en: 'Aisle' },
      position: at(0, 1.6, -1.8),
      view: { yaw: 0, pitch: -3, fov: 60 },
      links: ['ingresso', 'schermo'],
    },
    {
      id: 'schermo',
      label: { it: 'Davanti allo schermo', en: 'In front of the screen' },
      position: at(0, 1.6, ZEND + 3.0),
      // A phone held upright sees a narrow slice: it stands back to see the whole screen.
      portrait: { position: at(0, 1.6, ZEND + 4.6) },
      view: { yaw: 0, pitch: 0, fov: 56 },
      links: ['corridoio'],
    },
  ],
  hotspots: [
    {
      id: 'funzioni',
      read: { node: 'read_funzioni' },
      label: { it: 'Funzioni', en: 'Features' },
      position: at(-AISLE, 1.82, 0.9),
      from: ['ingresso'],
      suggest: 'features',
    },
    {
      id: 'estensioni',
      read: { node: 'read_estensioni' },
      label: { it: 'Estensioni', en: 'Extensions' },
      position: at(AISLE, 1.74, 0.3),
      from: ['ingresso'],
      suggest: 'x-extensions',
    },
    {
      id: 'integrazioni',
      read: { node: 'read_integrazioni' },
      label: { it: 'Integrazioni', en: 'Integrations' },
      position: at(-AISLE, 1.74, -3.2),
      from: ['ingresso', 'corridoio'],
      suggest: 'integration',
    },
    {
      id: 'download',
      read: { node: 'read_download' },
      label: { it: 'Download', en: 'Download' },
      position: at(AISLE, 1.74, -4.4),
      from: ['ingresso', 'corridoio'],
      suggest: 'download',
    },
    {
      id: 'documentazione',
      read: { node: 'read_documentazione' },
      label: { it: 'Documentazione', en: 'Documentation' },
      position: at(-2.35, 2.17, ZEND + 0.1),
      suggest: 'docs',
    },
    {
      // The remote: shown only when the site gave the screen a video.
      id: 'telecomando',
      node: 'remote',
      label: { it: '▶ Guarda il video', en: '▶ Watch the video' },
      position: at(REMOTE.x, 1.1, REMOTE.z - 0.05),
      from: ['schermo'],
      target: { kind: 'play', slot: 'video' },
    },
  ],
  slots: [
    {
      id: 'schermo',
      node: 'slot_screen',
      kind: 'image',
      label: { it: 'Schermo in fondo', en: 'Screen at the end' },
    },
    {
      id: 'video',
      node: 'slot_screen',
      kind: 'video',
      label: { it: 'Video sullo schermo', en: 'Video on the screen' },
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
    { name: 'remote', primitives: [remoteParts.primitive(0)] },
    ...[...sheets].map(([id, b]) => ({ name: `read_${id}`, primitives: [b.primitive(3, true)] })),
  ],
  [
    { name: 'baked', unlit: true },
    { name: 'floor', unlit: true, texture: 0 },
    { name: 'slot_screen', unlit: true, color: [0.012, 0.16, 0.14, 1] },
    { name: 'sheet', unlit: true, color: [0.93, 0.92, 0.88, 1] },
  ],
  [{ name: 'floor', png: floorTexture() }],
  `Spazho datacenter pack ${PACK_VERSION}`,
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
// The still of the place for the classic page, rendered from scene.glb by tools/packs/preview.ts.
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
        : 'tools/packs/datacenter.ts (generated, no outside source)',
    date: today,
    sha256: createHash('sha256').update(data).digest('hex'),
  })),
};
files['LICENSES.json'] = await pretty(licenses);
for (const [name, data] of Object.entries(files)) writeFileSync(join(OUT, name), data);
// The model's compressed forms, so the server never compresses while a visitor waits (0.1.3).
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
  `datacenter ${PACK_VERSION}: ${solid.count + floor.count + screen.count + remoteParts.count} vertices, scene.glb ${(glb.length / 1024).toFixed(0)} KB`,
);
