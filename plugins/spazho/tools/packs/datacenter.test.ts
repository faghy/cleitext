import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGlb } from '../../src/public/_engine/gltf.ts';
import { validateSpace, type Space } from '../../src/format/space.ts';
import { QuadBuilder, writeGlb } from '../glb.ts';

const PACKS = join(dirname(fileURLToPath(import.meta.url)), '../../src/public/packs');
const read = (f: string, pack = 'datacenter') => readFileSync(join(PACKS, pack, f));

test('our GLB writer and our reader agree', () => {
  const b = new QuadBuilder();
  b.quad(
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    [
      [1, 1, 1],
      [0.5, 0.5, 0.5],
      [0, 0, 0],
      [1, 0, 0],
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  );
  const glb = writeGlb(
    [{ name: 'slot_test', primitives: [b.primitive(0, true)] }],
    [{ name: 'm', unlit: true, color: [1, 0.5, 0.25, 1] }],
    [],
    'test',
  );
  const model = parseGlb(
    glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer,
  );
  assert.equal(model.primitives.length, 1);
  const p = model.primitives[0]!;
  assert.equal(p.node, 'slot_test');
  assert.deepEqual(Array.from(p.positions), [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  assert.deepEqual(Array.from(p.indices!), [0, 1, 2, 0, 2, 3]);
  assert.equal(p.colors![0], 1);
  assert.ok(Math.abs(p.colors![4]! - Math.pow(0.5, 2.2)) < 0.01, 'colours are stored linear');
  assert.deepEqual(Array.from(p.uvs!), [0, 0, 1, 0, 1, 1, 0, 1]);
  assert.equal(model.materials[0]!.unlit, true);
  assert.deepEqual(model.materials[0]!.color, [1, 0.5, 0.25, 1]);
});

test('the reader refuses broken files', () => {
  assert.throws(() => parseGlb(new ArrayBuffer(8)), /Not a GLB/);
  const glb = new Uint8Array(read('scene.glb'));
  const cut = glb.slice(0, 2000).buffer;
  new DataView(cut).setUint32(8, 2000, true);
  assert.throws(() => parseGlb(cut));
});

for (const id of ['datacenter', 'office']) {
  test(`the ${id} pack is valid and its licences match the files`, () => {
    const space = JSON.parse(read('space.json', id).toString()) as Space;
    assert.deepEqual(validateSpace(space), []);
    assert.equal(space.environment.type, 'model');
    const licenses = JSON.parse(read('LICENSES.json', id).toString()) as {
      files: { path: string; sha256: string; license: string }[];
    };
    const listed = licenses.files.map((f) => f.path).sort();
    assert.deepEqual(listed, ['preview.webp', 'scene.glb', 'space.json']);
    for (const f of licenses.files)
      assert.equal(createHash('sha256').update(read(f.path, id)).digest('hex'), f.sha256, f.path);
  });

  test(`the ${id} model has the nodes its space names, and stays light`, () => {
    const glb = read('scene.glb', id);
    assert.ok(glb.length < 600 * 1024, `scene.glb is ${glb.length} bytes`);
    const model = parseGlb(
      glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length) as ArrayBuffer,
    );
    const space = JSON.parse(read('space.json', id).toString()) as Space;
    const nodes = new Set(model.primitives.map((p) => p.node));
    for (const slot of space.slots ?? []) assert.ok(nodes.has(slot.node), slot.node);
    // the objects to click and the surfaces where pages are read (0.4.0)
    for (const h of space.hotspots ?? []) {
      if (h.node) assert.ok(nodes.has(h.node), h.node);
      if (h.read) assert.ok(nodes.has(h.read.node), h.read.node);
    }
    assert.ok(
      space.hotspots?.some((h) => h.target?.kind === 'play' && h.node),
      'a remote',
    );
    assert.ok(model.images.length >= 1 && model.images.every((i) => i.mime === 'image/png'));
  });

  test(`the ${id} pack ships its model compressed, the same bytes once decompressed`, () => {
    const glb = read('scene.glb', id);
    const br = read('scene.glb.br', id);
    const gz = read('scene.glb.gz', id);
    assert.ok(brotliDecompressSync(br).equals(glb));
    assert.ok(gunzipSync(gz).equals(glb));
    // the office's light and textures weigh more than the data centre's
    const limit = id === 'office' ? 200 : 64;
    assert.ok(br.length < limit * 1024, `scene.glb.br is ${br.length} bytes`);
  });
}
