/**
 * Shape dividers of containers: shapes at the top or bottom edge, filled
 * with a color. Each is drawn for the top edge: the colored part hangs from
 * the top of the box (the bottom edge turns it upside down). The "negative"
 * variant fills the other side of the line. Some shapes have layers of
 * different opacity instead of one path.
 */

export interface Shape {
  label: string;
  path: string;
  negative?: string;
  /** Several paths with their opacity (drawn instead of `path`). */
  layers?: { d: string; opacity: number }[];
  /** Default `0 0 1000 100`. */
  viewBox?: string;
  /** `preserveAspectRatio`; default `none` (stretched to the width). */
  aspect?: string;
}

type Point = [number, number];

const r1 = (n: number) => Math.round(n * 10) / 10;
const pt = (p: Point) => `${r1(p[0])},${r1(p[1])}`;

/** A line through the points, left to right, as path commands (after its `M`). */
const polyline = (points: Point[]) => points.map((p, i) => `${i ? 'L' : 'M'}${pt(p)}`).join('');

/** A smooth line through the points (Catmull-Rom as cubic Béziers), left to right. */
function smooth(points: Point[]): string {
  let d = `M${pt(points[0]!)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(i - 1, 0)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(i + 2, points.length - 1)]!;
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
  }
  return d;
}

/**
 * The two fills of a line drawn from x = 0 to x = 1000: above it (the
 * shape) and below it down to `height` (its negative).
 */
function fills(line: string, height = 100) {
  return { path: `${line}V0H0Z`, negative: `${line}V${height}H0Z` };
}

/** A pseudo-random sequence (always the same), for irregular shapes. */
function wobble(seed: number) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

// ---- The new shapes ----------------------------------------------------------------------

const mountains: Shape = {
  label: 'Mountains',
  path: '',
  layers: [
    {
      opacity: 0.33,
      d: `${smooth([
        [0, 62],
        [140, 74],
        [290, 44],
        [460, 88],
        [640, 22],
        [800, 70],
        [1000, 56],
      ])}V0H0Z`,
    },
    {
      opacity: 0.66,
      d: `${smooth([
        [0, 44],
        [170, 58],
        [350, 26],
        [520, 70],
        [700, 18],
        [860, 52],
        [1000, 38],
      ])}V0H0Z`,
    },
    {
      opacity: 1,
      d: `${smooth([
        [0, 26],
        [190, 40],
        [390, 12],
        [570, 46],
        [760, 10],
        [900, 34],
        [1000, 20],
      ])}V0H0Z`,
    },
  ],
};

/** Drips hanging from a band, rounded at the end, of different lengths. */
function dropsLine(): string {
  const random = wobble(7);
  let d = 'M0,10';
  let x = 0;
  while (x < 1000) {
    const gap = 14 + random() * 22;
    const width = 10 + random() * 14;
    const depth = 22 + random() * 72;
    const start = Math.min(x + gap, 1000);
    d += `L${r1(start)},10`;
    if (start + width >= 1000) break;
    d += `C${r1(start + 1)},${r1(depth * 0.55)} ${r1(start - 2)},${r1(depth)} ${r1(start + width / 2)},${r1(depth)}`;
    d += `C${r1(start + width + 2)},${r1(depth)} ${r1(start + width - 1)},${r1(depth * 0.55)} ${r1(start + width)},10`;
    x = start + width;
  }
  return `${d}L1000,10`;
}

/** Small even teeth. */
function zigzagLine(): string {
  const points: Point[] = [[0, 0.4]];
  for (let x = 0; x < 1000; x += 6.25) {
    points.push([x + 3.125, 3.2], [x + 6.25, 0.4]);
  }
  return polyline(points);
}

/** A sine-like ripple repeated along the edge. */
function ripplesLine(): string {
  let d = 'M0,2';
  for (let x = 0; x < 1000; x += 10) d += `Q${x + 2.5},3.9 ${x + 5},2T${x + 10},2`;
  return d;
}

const drops = fills(dropsLine());
// Proportions as in the shapes of sites made with Elementor, so imported dividers look the same (2.15.2).
const pyramids = {
  ...fills(
    polyline([
      [0, 4],
      [334, 98],
      [643, 27],
      [762, 44],
      [1000, 4],
    ]),
  ),
  // The negative's line sits a little higher.
  negative: `${polyline([
    [0, 1],
    [334, 94],
    [643, 24],
    [762, 41],
    [1000, 1],
  ])}V100H0Z`,
};
const triangleAsym = {
  ...fills(
    polyline([
      [0, 6],
      [738, 99],
      [1000, 6],
    ]),
  ),
  negative: `${polyline([
    [0, 0],
    [738, 95],
    [1000, 0],
  ])}V100H0Z`,
};
const book = fills('M0,98C230,100 440,44 500,3C560,44 770,100 1000,98');
const split = fills('M0,3H476C490,3 500,9 500,19C500,9 510,3 524,3H1000', 20);
const arrow = fills('M0,0H486L500,14L514,0H1000', 14);
const zigzag = fills(zigzagLine(), 3.6);
const ripples = fills(ripplesLine(), 4);

/** A smooth wave across the width: its mean depth, height, number of crests and phase. */
function wave(depth: number, height: number, crests: number, phase: number): string {
  const points: Point[] = [];
  for (let x = 0; x <= 1000; x += 50) {
    points.push([x, depth + height * Math.sin((x / 1000) * crests * 2 * Math.PI + phase)]);
  }
  return `${smooth(points)}V0H0Z`;
}

export const SHAPES: Record<string, Shape> = {
  // The first five, as they always were.
  tilt: { label: 'Tilt', path: 'M0,6V0h1000v100L0,6z' },
  triangle: {
    label: 'Triangle',
    path: 'M500,98.9L0,6.1V0h1000v6.1L500,98.9z',
    negative: 'M500.2,94.7L0,0v100h1000V0L500.2,94.7z',
  },
  curve: {
    label: 'Curve',
    path: 'M1000,4.3V0H0v4.3C0.9,23.1,126.7,99.2,500,100S1000,22.7,1000,4.3z',
    negative: 'M500,97C126.7,96.3,0.8,19.8,0,0v100l1000,0V1C1000,19.4,873.3,97.8,500,97z',
  },
  'curve-asymmetrical': {
    label: 'Curve, asymmetrical',
    path: 'M0,0c0,0,0,6,0,6.7c0,18,240.2,93.6,615.2,92.6C989.8,98.5,1000,25,1000,6.7c0-0.7,0-6.7,0-6.7H0z',
    negative: 'M615.2,96.7C240.2,97.8,0,18.9,0,0v100h1000V0C1000,19.2,989.8,96,615.2,96.7z',
  },
  waves: {
    label: 'Waves',
    path: 'M421.9,6.5c22.6-2.5,51.5,0.4,75.5,5.3c23.6,4.9,70.9,23.5,100.5,35.7c75.8,32.2,133.7,44.5,192.6,49.7c23.6,2.1,48.7,3.5,103.4-2.5c54.7-6,106.2-25.6,106.2-25.6V0H0v30.3c0,0,72,32.6,158.4,30.5c39.2-0.7,92.8-6.7,134-22.4c21.2-8.1,52.2-18.2,79.7-24.2C399.3,7.9,411.6,7.5,421.9,6.5z',
  },
  mountains,
  drops: { label: 'Drops', ...drops, aspect: 'xMidYMax slice' },
  // Puffs of different sizes, as Elementor's "Clouds" divider (its GPL SVG paths, 2.17.5), so
  // imported dividers look the same; not stretched, cut at the sides on narrow screens.
  clouds: {
    label: 'Clouds',
    path: 'M0 0v6.7c1.9-.8 4.7-1.4 8.5-1 9.5 1.1 11.1 6 11.1 6s2.1-.7 4.3-.2c2.1.5 2.8 2.6 2.8 2.6s.2-.5 1.4-.7c1.2-.2 1.7.2 1.7.2s0-2.1 1.9-2.8c1.9-.7 3.6.7 3.6.7s.7-2.9 3.1-4.1 4.7 0 4.7 0 1.2-.5 2.4 0 1.7 1.4 1.7 1.4h1.4c.7 0 1.2.7 1.2.7s.8-1.8 4-2.2c3.5-.4 5.3 2.4 6.2 4.4.4-.4 1-.7 1.8-.9 2.8-.7 4 .7 4 .7s1.7-5 11.1-6c9.5-1.1 12.3 3.9 12.3 3.9s1.2-4.8 5.7-5.7c4.5-.9 6.8 1.8 6.8 1.8s.6-.6 1.5-.9c.9-.2 1.9-.2 1.9-.2s5.2-6.4 12.6-3.3c7.3 3.1 4.7 9 4.7 9s1.9-.9 4 0 2.8 2.4 2.8 2.4 1.9-1.2 4.5-1.2 4.3 1.2 4.3 1.2.2-1 1.4-1.7 2.1-.7 2.1-.7-.5-3.1 2.1-5.5 5.7-1.4 5.7-1.4 1.5-2.3 4.2-1.1c2.7 1.2 1.7 5.2 1.7 5.2s.3-.1 1.3.5c.5.4.8.8.9 1.1.5-1.4 2.4-5.8 8.4-4 7.1 2.1 3.5 8.9 3.5 8.9s.8-.4 2 0 1.1 1.1 1.1 1.1 1.1-1.1 2.3-1.1 2.1.5 2.1.5 1.9-3.6 6.2-1.2 1.9 6.4 1.9 6.4 2.6-2.4 7.4 0c3.4 1.7 3.9 4.9 3.9 4.9s3.3-6.9 10.4-7.9 11.5 2.6 11.5 2.6.8 0 1.2.2c.4.2.9.9.9.9s4.4-3.1 8.3.2c1.9 1.7 1.5 5 1.5 5s.3-1.1 1.6-1.4c1.3-.3 2.3.2 2.3.2s-.1-1.2.5-1.9 1.9-.9 1.9-.9-4.7-9.3 4.4-13.4c5.6-2.5 9.2.9 9.2.9s5-6.2 15.9-6.2 16.1 8.1 16.1 8.1.7-.2 1.6-.4V0H0z',
    negative:
      'M265.8 3.5c-10.9 0-15.9 6.2-15.9 6.2s-3.6-3.5-9.2-.9c-9.1 4.1-4.4 13.4-4.4 13.4s-1.2.2-1.9.9c-.6.7-.5 1.9-.5 1.9s-1-.5-2.3-.2c-1.3.3-1.6 1.4-1.6 1.4s.4-3.4-1.5-5c-3.9-3.4-8.3-.2-8.3-.2s-.6-.7-.9-.9c-.4-.2-1.2-.2-1.2-.2s-4.4-3.6-11.5-2.6-10.4 7.9-10.4 7.9-.5-3.3-3.9-4.9c-4.8-2.4-7.4 0-7.4 0s2.4-4.1-1.9-6.4-6.2 1.2-6.2 1.2-.9-.5-2.1-.5-2.3 1.1-2.3 1.1.1-.7-1.1-1.1c-1.2-.4-2 0-2 0s3.6-6.8-3.5-8.9c-6-1.8-7.9 2.6-8.4 4-.1-.3-.4-.7-.9-1.1-1-.7-1.3-.5-1.3-.5s1-4-1.7-5.2c-2.7-1.2-4.2 1.1-4.2 1.1s-3.1-1-5.7 1.4-2.1 5.5-2.1 5.5-.9 0-2.1.7-1.4 1.7-1.4 1.7-1.7-1.2-4.3-1.2c-2.6 0-4.5 1.2-4.5 1.2s-.7-1.5-2.8-2.4c-2.1-.9-4 0-4 0s2.6-5.9-4.7-9c-7.3-3.1-12.6 3.3-12.6 3.3s-.9 0-1.9.2c-.9.2-1.5.9-1.5.9S99.4 3 94.9 3.9c-4.5.9-5.7 5.7-5.7 5.7s-2.8-5-12.3-3.9-11.1 6-11.1 6-1.2-1.4-4-.7c-.8.2-1.3.5-1.8.9-.9-2.1-2.7-4.9-6.2-4.4-3.2.4-4 2.2-4 2.2s-.5-.7-1.2-.7h-1.4s-.5-.9-1.7-1.4-2.4 0-2.4 0-2.4-1.2-4.7 0-3.1 4.1-3.1 4.1-1.7-1.4-3.6-.7c-1.9.7-1.9 2.8-1.9 2.8s-.5-.5-1.7-.2c-1.2.2-1.4.7-1.4.7s-.7-2.3-2.8-2.8c-2.1-.5-4.3.2-4.3.2s-1.7-5-11.1-6c-3.8-.4-6.6.2-8.5 1v21.2h283.5V11.1c-.9.2-1.6.4-1.6.4s-5.2-8-16.1-8z',
    viewBox: '0 0 283.5 27.8',
    aspect: 'xMidYMax slice',
  },
  zigzag: { label: 'Zigzag', path: zigzag.path, viewBox: '0 0 1000 3.6' },
  pyramids: { label: 'Pyramids', ...pyramids },
  'triangle-asymmetrical': { label: 'Triangle, asymmetrical', ...triangleAsym },
  // A full band to 53% on the right, a half-opacity band to 53% across the width, and a
  // light triangle down to the bottom on the left (2.15.2).
  'opacity-tilt': {
    label: 'Tilt, layered',
    path: '',
    layers: [
      { opacity: 1, d: 'M0,0H1000V52.7Z' },
      { opacity: 0.5, d: 'M0,0H1000V52.7H0Z' },
      { opacity: 0.25, d: 'M0,0H1000V52.7L0,99.2Z' },
    ],
  },
  'opacity-fan': {
    label: 'Fan, layered',
    path: '',
    layers: [
      { opacity: 0.33, d: 'M0,0V95.9L500,20.9L1000,95.9V0Z' },
      { opacity: 0.33, d: 'M0,0V64.3L500,20.4L1000,64.3V0Z' },
      { opacity: 0.33, d: 'M0,0V32.7L500,20.4L1000,32.7V0Z' },
      { opacity: 1, d: 'M0,0V6.1L500,20.4L1000,6.1V0Z' },
    ],
  },
  'wave-brush': {
    label: 'Brush stroke',
    path: `${smooth([
      [0, 38],
      [70, 52],
      [140, 44],
      [220, 62],
      [300, 30],
      [380, 40],
      [470, 84],
      [560, 90],
      [640, 56],
      [710, 40],
      [790, 54],
      [870, 34],
      [940, 50],
      [1000, 30],
    ])}V0H0Z`,
  },
  'waves-pattern': {
    label: 'Ripples',
    path: ripples.path,
    viewBox: '0 0 1000 4',
    aspect: 'xMidYMin slice',
  },
  // Fresco 2.11: overlapping waves of different opacity (as Divi's "waves" dividers).
  'waves-layered': {
    label: 'Waves, layered',
    path: '',
    layers: [
      { opacity: 0.3, d: wave(70, 22, 1.5, 0.6) },
      { opacity: 0.5, d: wave(52, 20, 1.2, 2.4) },
      { opacity: 1, d: wave(30, 14, 1, 4.2) },
    ],
  },
  book: { label: 'Book', ...book },
  split: { label: 'Split', ...split, viewBox: '0 0 1000 20' },
  arrow: { label: 'Arrow', ...arrow, viewBox: '0 0 1000 14' },
};

export const SHAPE_OPTIONS = [
  { value: '', label: 'None' },
  ...Object.entries(SHAPES).map(([value, shape]) => ({ value, label: shape.label })),
  // An SVG file of one's own (e.g. a theme's shape imported from Elementor), drawn in the color.
  { value: 'custom', label: 'Custom (SVG file)' },
];
