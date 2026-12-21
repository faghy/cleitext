/**
 * A small glTF 2.0 binary (GLB) writer and PNG encoder, enough for the
 * environment packs Spazho generates itself. No dependency: zlib comes with Node.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import { crc32, deflateSync } from 'node:zlib';

export interface Primitive {
  positions: Float32Array; // xyz
  colors?: Uint8Array; // rgba, linear, normalized
  uvs?: Float32Array; // st
  indices: Uint16Array | Uint32Array;
  material: number;
}

export interface MeshNode {
  name: string;
  primitives: Primitive[];
}

export interface Material {
  name: string;
  color?: [number, number, number, number];
  texture?: number; // index into images
  unlit?: boolean;
  emissive?: [number, number, number];
}

export interface ImageData {
  name: string;
  png: Uint8Array;
}

/** RGBA pixels → PNG (8 bit, no filter). */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ];
  return concat(parts);
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Writes a GLB with one node per mesh, all at the origin. */
export function writeGlb(
  nodes: MeshNode[],
  materials: Material[],
  images: ImageData[],
  generator: string,
): Uint8Array {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const bufferViews: object[] = [];
  const accessors: object[] = [];

  const view = (bytes: Uint8Array, target?: number) => {
    while (length % 4) {
      chunks.push(new Uint8Array(1));
      length++;
    }
    bufferViews.push({
      buffer: 0,
      byteOffset: length,
      byteLength: bytes.length,
      ...(target ? { target } : {}),
    });
    chunks.push(bytes);
    length += bytes.length;
    return bufferViews.length - 1;
  };
  const accessor = (data: object) => {
    accessors.push(data);
    return accessors.length - 1;
  };
  const bytesOf = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

  const meshes = nodes.map((node) => ({
    name: node.name,
    primitives: node.primitives.map((p) => {
      const count = p.positions.length / 3;
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.positions.length; i++) {
        min[i % 3] = Math.min(min[i % 3]!, p.positions[i]!);
        max[i % 3] = Math.max(max[i % 3]!, p.positions[i]!);
      }
      const attributes: Record<string, number> = {
        POSITION: accessor({
          bufferView: view(bytesOf(p.positions), 34962),
          componentType: 5126,
          count,
          type: 'VEC3',
          min,
          max,
        }),
      };
      if (p.colors)
        attributes.COLOR_0 = accessor({
          bufferView: view(bytesOf(p.colors), 34962),
          componentType: 5121,
          normalized: true,
          count,
          type: 'VEC4',
        });
      if (p.uvs)
        attributes.TEXCOORD_0 = accessor({
          bufferView: view(bytesOf(p.uvs), 34962),
          componentType: 5126,
          count,
          type: 'VEC2',
        });
      const indices = accessor({
        bufferView: view(bytesOf(p.indices), 34963),
        componentType: p.indices instanceof Uint16Array ? 5123 : 5125,
        count: p.indices.length,
        type: 'SCALAR',
      });
      return { attributes, indices, material: p.material, mode: 4 };
    }),
  }));

  const imageViews = images.map((img) => view(img.png));
  const json = {
    asset: { version: '2.0', generator, copyright: '© Serafino Christian' },
    extensionsUsed: materials.some((m) => m.unlit) ? ['KHR_materials_unlit'] : undefined,
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((n, i) => ({ name: n.name, mesh: i })),
    meshes,
    materials: materials.map((m) => ({
      name: m.name,
      pbrMetallicRoughness: {
        baseColorFactor: m.color ?? [1, 1, 1, 1],
        ...(m.texture !== undefined ? { baseColorTexture: { index: m.texture } } : {}),
        metallicFactor: 0,
        roughnessFactor: 1,
      },
      ...(m.emissive ? { emissiveFactor: m.emissive } : {}),
      ...(m.unlit ? { extensions: { KHR_materials_unlit: {} } } : {}),
    })),
    textures: images.length ? images.map((_, i) => ({ source: i, sampler: 0 })) : undefined,
    samplers: images.length
      ? [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]
      : undefined,
    images: images.length
      ? images.map((img, i) => ({
          name: img.name,
          bufferView: imageViews[i],
          mimeType: 'image/png',
        }))
      : undefined,
    accessors,
    bufferViews,
    buffers: [{ byteLength: 0 }],
  };
  while (length % 4) {
    chunks.push(new Uint8Array(1));
    length++;
  }
  json.buffers[0]!.byteLength = length;
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (jsonBytes.length % 4)) % 4;
  jsonBytes = concat([jsonBytes, new TextEncoder().encode(' '.repeat(pad))]);
  const bin = concat(chunks);

  const header = new Uint8Array(12);
  const total = 12 + 8 + jsonBytes.length + 8 + bin.length;
  const hv = new DataView(header.buffer);
  hv.setUint32(0, 0x46546c67, true); // glTF
  hv.setUint32(4, 2, true);
  hv.setUint32(8, total, true);
  const chunkHeader = (len: number, type: number) => {
    const h = new Uint8Array(8);
    const dv = new DataView(h.buffer);
    dv.setUint32(0, len, true);
    dv.setUint32(4, type, true);
    return h;
  };
  return concat([
    header,
    chunkHeader(jsonBytes.length, 0x4e4f534a),
    jsonBytes,
    chunkHeader(bin.length, 0x004e4942),
    bin,
  ]);
}

/**
 * Collects quads into one primitive. Colours are given in display terms (what
 * the eye should see) and stored linear, as glTF wants.
 */
export class QuadBuilder {
  positions: number[] = [];
  colors: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];

  quad(p: number[][], colors: number[][], uv?: number[][]) {
    const base = this.positions.length / 3;
    for (let i = 0; i < 4; i++) {
      this.positions.push(...p[i]!);
      const c = colors[i]!;
      this.colors.push(toByte(c[0]!), toByte(c[1]!), toByte(c[2]!), 255);
      if (uv) this.uvs.push(...uv[i]!);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  get count() {
    return this.positions.length / 3;
  }

  primitive(material: number, withUv = false): Primitive {
    const n = this.count;
    return {
      positions: new Float32Array(this.positions),
      colors: new Uint8Array(this.colors),
      uvs: withUv ? new Float32Array(this.uvs) : undefined,
      indices: n > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices),
      material,
    };
  }
}

/** Display value 0…1 → linear byte. */
function toByte(display: number) {
  const linear = Math.pow(Math.min(Math.max(display, 0), 1), 2.2);
  return Math.round(linear * 255);
}
