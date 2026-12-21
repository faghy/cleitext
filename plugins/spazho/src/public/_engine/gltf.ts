/**
 * Reads glTF 2.0 binary files (GLB): meshes, node transforms, vertex colours,
 * texture coordinates, normals and simple materials (base colour, texture,
 * emissive, KHR_materials_unlit). Enough for Spazho environments; anything it
 * does not know (skins, animations, morph targets) is ignored, and a malformed
 * file throws instead of drawing garbage.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import { fromTRS, identity, multiply, type Mat4 } from './math.ts';

export interface Primitive {
  node: string;
  matrix: Mat4;
  positions: Float32Array;
  normals: Float32Array | null;
  colors: Float32Array | null; // rgba, linear
  uvs: Float32Array | null;
  indices: Uint16Array | Uint32Array | null;
  material: number;
}

export interface Material {
  name: string;
  color: [number, number, number, number];
  texture: number | null; // index into images
  emissive: [number, number, number];
  unlit: boolean;
}

export interface Model {
  primitives: Primitive[];
  materials: Material[];
  images: { mime: string; bytes: Uint8Array }[];
}

const MAX_VERTICES = 2_000_000;
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const SIZES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

export function parseGlb(data: ArrayBuffer): Model {
  const dv = new DataView(data);
  if (data.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67)
    throw new Error('Not a GLB file');
  if (dv.getUint32(4, true) !== 2) throw new Error('Only glTF 2.0 is supported');
  let offset = 12;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- outside JSON, checked field by field below
  let json: any = null;
  let bin: Uint8Array | null = null;
  while (offset + 8 <= data.byteLength) {
    const length = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > data.byteLength) throw new Error('Truncated GLB chunk');
    if (type === 0x4e4f534a)
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, start, length)));
    else if (type === 0x004e4942 && !bin) bin = new Uint8Array(data, start, length);
    offset = start + length;
  }
  if (!json) throw new Error('GLB without JSON');
  const buffer = bin;

  const viewBytes = (index: number): Uint8Array => {
    const bv = json.bufferViews?.[index];
    if (!bv || bv.buffer !== 0 || !buffer) throw new Error(`Unsupported bufferView ${index}`);
    const start = bv.byteOffset ?? 0;
    if (start + bv.byteLength > buffer.length) throw new Error(`bufferView ${index} out of range`);
    return buffer.subarray(start, start + bv.byteLength);
  };

  /** Any accessor → Float32Array (normalized integers become 0…1 / −1…1). */
  const readFloat = (index: number): { data: Float32Array; size: number } => {
    const a = json.accessors?.[index];
    if (!a || a.bufferView === undefined || a.sparse)
      throw new Error(`Unsupported accessor ${index}`);
    const size = COMPONENTS[a.type];
    const bytes = SIZES[a.componentType];
    if (!size || !bytes) throw new Error(`Unsupported accessor type ${index}`);
    if (a.count > MAX_VERTICES * 3) throw new Error('Model too large');
    const raw = viewBytes(a.bufferView);
    const stride = json.bufferViews[a.bufferView].byteStride || size * bytes;
    const base = a.byteOffset ?? 0;
    if (a.count > 0 && base + stride * (a.count - 1) + size * bytes > raw.length)
      throw new Error(`accessor ${index} out of range`);
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const out = new Float32Array(a.count * size);
    const norm = a.normalized === true;
    for (let i = 0; i < a.count; i++)
      for (let c = 0; c < size; c++) {
        const o = base + i * stride + c * bytes;
        let x: number;
        switch (a.componentType) {
          case 5126:
            x = v.getFloat32(o, true);
            break;
          case 5121:
            x = v.getUint8(o);
            if (norm) x /= 255;
            break;
          case 5123:
            x = v.getUint16(o, true);
            if (norm) x /= 65535;
            break;
          case 5120:
            x = v.getInt8(o);
            if (norm) x = Math.max(x / 127, -1);
            break;
          case 5122:
            x = v.getInt16(o, true);
            if (norm) x = Math.max(x / 32767, -1);
            break;
          default:
            x = v.getUint32(o, true);
        }
        out[i * size + c] = x;
      }
    return { data: out, size };
  };

  const readIndices = (index: number, vertices: number): Uint16Array | Uint32Array => {
    const a = json.accessors?.[index];
    if (!a || a.type !== 'SCALAR' || a.bufferView === undefined)
      throw new Error(`Bad indices ${index}`);
    const raw = viewBytes(a.bufferView);
    const base = a.byteOffset ?? 0;
    let out: Uint16Array | Uint32Array;
    if (a.componentType === 5121) out = Uint16Array.from(raw.subarray(base, base + a.count));
    else if (a.componentType === 5123)
      out = new Uint16Array(raw.slice(base, base + a.count * 2).buffer);
    else if (a.componentType === 5125)
      out = new Uint32Array(raw.slice(base, base + a.count * 4).buffer);
    else throw new Error(`Bad index type ${index}`);
    if (out.length !== a.count) throw new Error(`indices ${index} out of range`);
    for (let i = 0; i < out.length; i++)
      if (out[i]! >= vertices) throw new Error(`index out of range in ${index}`);
    return out;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- outside JSON
  const materials: Material[] = (json.materials ?? []).map((m: Record<string, any>) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const tex = pbr.baseColorTexture?.index;
    return {
      name: String(m.name ?? ''),
      color: (pbr.baseColorFactor ?? [1, 1, 1, 1]).slice(0, 4),
      texture: tex !== undefined ? (json.textures?.[tex]?.source ?? null) : null,
      emissive: (m.emissiveFactor ?? [0, 0, 0]).slice(0, 3),
      unlit: Boolean(m.extensions?.KHR_materials_unlit),
    };
  });
  const defaultMaterial = materials.length;
  materials.push({
    name: '',
    color: [1, 1, 1, 1],
    texture: null,
    emissive: [0, 0, 0],
    unlit: false,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- outside JSON
  const images = (json.images ?? []).map((img: Record<string, any>) => {
    if (img.bufferView === undefined) throw new Error('Only images inside the GLB are supported');
    return { mime: String(img.mimeType ?? 'image/png'), bytes: viewBytes(img.bufferView) };
  });

  const primitives: Primitive[] = [];
  let vertices = 0;
  const visit = (index: number, parent: Mat4, depth: number) => {
    const node = json.nodes?.[index];
    if (!node || depth > 64) return;
    const local = node.matrix
      ? Float32Array.from(node.matrix)
      : fromTRS(node.translation, node.rotation, node.scale);
    const world = multiply(parent, local);
    const mesh = node.mesh !== undefined ? json.meshes?.[node.mesh] : null;
    for (const p of mesh?.primitives ?? []) {
      if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined) continue;
      const positions = readFloat(p.attributes.POSITION);
      if (positions.size !== 3) throw new Error('POSITION must be VEC3');
      const count = positions.data.length / 3;
      vertices += count;
      if (vertices > MAX_VERTICES) throw new Error('Model too large');
      let colors: Float32Array | null = null;
      if (p.attributes.COLOR_0 !== undefined) {
        const c = readFloat(p.attributes.COLOR_0);
        if (c.size === 4) colors = c.data;
        else {
          colors = new Float32Array(count * 4);
          for (let i = 0; i < count; i++)
            colors.set([c.data[i * 3]!, c.data[i * 3 + 1]!, c.data[i * 3 + 2]!, 1], i * 4);
        }
      }
      primitives.push({
        node: String(node.name ?? ''),
        matrix: world,
        positions: positions.data,
        normals: p.attributes.NORMAL !== undefined ? readFloat(p.attributes.NORMAL).data : null,
        colors,
        uvs: p.attributes.TEXCOORD_0 !== undefined ? readFloat(p.attributes.TEXCOORD_0).data : null,
        indices: p.indices !== undefined ? readIndices(p.indices, count) : null,
        material: p.material ?? defaultMaterial,
      });
    }
    for (const child of node.children ?? []) visit(child, world, depth + 1);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  for (const n of scene?.nodes ?? []) visit(n, identity(), 0);
  return { primitives, materials, images };
}
