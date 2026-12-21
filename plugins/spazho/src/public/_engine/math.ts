/**
 * The little matrix math the engine needs: column-major 4×4, as WebGL wants.
 * © Serafino Christian. GPL-2.0-or-later.
 */
import { direction, type Vec3 } from '../../format/space.ts';

export type Mat4 = Float32Array;

export function identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function perspective(fovyDeg: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan((fovyDeg * Math.PI) / 360);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

/** The view matrix of an eye looking at yaw/pitch (format conventions). */
export function view(eye: Vec3, yaw: number, pitch: number): Mat4 {
  const z = direction(yaw, pitch).map((v) => -v) as Vec3; // camera looks down −z
  let x = cross([0, 1, 0], z);
  const lx = Math.hypot(...x) || 1;
  x = [x[0] / lx, x[1] / lx, x[2] / lx];
  const y = cross(z, x);
  const m = new Float32Array(16);
  m.set([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ]);
  return m;
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
  return o;
}

/** glTF node transform: translation, rotation (quaternion), scale → matrix. */
export function fromTRS(
  t: number[] = [0, 0, 0],
  q: number[] = [0, 0, 0, 1],
  s: number[] = [1, 1, 1],
): Mat4 {
  const [x, y, z, w] = q as [number, number, number, number];
  const m = new Float32Array(16);
  m[0] = (1 - 2 * (y * y + z * z)) * s[0]!;
  m[1] = 2 * (x * y + z * w) * s[0]!;
  m[2] = 2 * (x * z - y * w) * s[0]!;
  m[4] = 2 * (x * y - z * w) * s[1]!;
  m[5] = (1 - 2 * (x * x + z * z)) * s[1]!;
  m[6] = 2 * (y * z + x * w) * s[1]!;
  m[8] = 2 * (x * z + y * w) * s[2]!;
  m[9] = 2 * (y * z - x * w) * s[2]!;
  m[10] = (1 - 2 * (x * x + y * y)) * s[2]!;
  m[12] = t[0]!;
  m[13] = t[1]!;
  m[14] = t[2]!;
  m[15] = 1;
  return m;
}

/** A world point on screen, in CSS pixels; null when behind the eye. */
export function project(
  m: Mat4,
  p: Vec3,
  width: number,
  height: number,
): { x: number; y: number; depth: number } | null {
  const x = m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!;
  const y = m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!;
  const w = m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]!;
  if (w <= 0.05) return null;
  return { x: ((x / w) * 0.5 + 0.5) * width, y: (1 - ((y / w) * 0.5 + 0.5)) * height, depth: w };
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Shortest turn from one yaw to another, in degrees. */
export function lerpYaw(a: number, b: number, t: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return a + d * t;
}

export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
