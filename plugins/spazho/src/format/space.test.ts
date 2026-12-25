/* eslint-disable @typescript-eslint/no-explicit-any -- the tests break documents on purpose */
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  direction,
  hotspotsFrom,
  isSafeHref,
  isSafeSrc,
  parseSpace,
  pointAt,
  textIn,
  validateSpace,
  yawPitch,
  type Space,
} from './space.ts';

function sample(): Space {
  return {
    format: 'spazho.space',
    version: 1,
    id: 'datacenter',
    name: { it: 'Data center', en: 'Data center' },
    basedOn: { pack: 'datacenter', version: '1.0.0' },
    environment: { type: 'model', src: 'scene.glb', background: '#0f1312' },
    start: 'ingresso',
    viewpoints: [
      {
        id: 'ingresso',
        label: { it: 'Ingresso' },
        position: [0, 1.6, 3.4],
        view: { yaw: 0, pitch: -4, fov: 60 },
        links: ['corridoio'],
      },
      {
        id: 'corridoio',
        label: { it: 'Corridoio' },
        position: [0, 1.6, -2],
        view: { yaw: 0, pitch: 0 },
        links: ['ingresso'],
      },
    ],
    hotspots: [
      {
        id: 'funzioni',
        label: { it: 'Funzioni' },
        position: [-1.1, 1.5, 0.9],
        suggest: 'features',
        target: { kind: 'entry', id: 'abc' },
      },
      {
        id: 'download',
        label: { it: 'Download' },
        position: [1.1, 1, -2.8],
        from: ['corridoio'],
        suggest: 'download',
      },
    ],
    slots: [{ id: 'schermo', node: 'slot_screen', kind: 'image', label: { it: 'Schermo' } }],
  };
}

const paths = (doc: unknown) => validateSpace(doc).map((p) => p.path);

test('a complete document is valid', () => {
  assert.deepEqual(validateSpace(sample()), []);
  assert.equal(parseSpace(sample()).id, 'datacenter');
});

test('a panorama space needs a photo for every viewpoint', () => {
  const doc = sample() as any;
  doc.environment = { type: 'panorama' };
  assert.ok(paths(doc).includes('viewpoints[0].panorama'));
  for (const vp of doc.viewpoints)
    vp.panorama = { sources: [{ src: '/media/s/2026/12/hall-4096.webp', width: 4096 }] };
  assert.deepEqual(validateSpace(doc), []);
  doc.viewpoints[1].panorama.sources[0].width = 4096.5;
  assert.ok(paths(doc).includes('viewpoints[1].panorama.sources[0].width'));
});

test('panoramas are refused in model spaces', () => {
  const doc = sample() as any;
  doc.viewpoints[0].panorama = { sources: [{ src: 'a.webp', width: 2048 }] };
  assert.ok(paths(doc).includes('viewpoints[0].panorama'));
});

test('links, start and from must name existing viewpoints', () => {
  const doc = sample() as any;
  doc.start = 'cantina';
  doc.viewpoints[0].links = ['cantina', 'ingresso'];
  doc.hotspots[1].from = ['soffitta'];
  const p = paths(doc);
  assert.ok(p.includes('start'));
  assert.ok(p.includes('viewpoints[0].links[0]'));
  assert.ok(p.includes('viewpoints[0].links[1]'), 'self link');
  assert.ok(p.includes('hotspots[1].from[0]'));
});

test('ids are checked and unique', () => {
  const doc = sample() as any;
  doc.viewpoints[1].id = 'ingresso';
  doc.hotspots[0].id = 'Funzioni!';
  const p = paths(doc);
  assert.ok(p.includes('viewpoints[1].id'));
  assert.ok(p.includes('hotspots[0].id'));
});

test('unknown fields and wrong versions are refused', () => {
  const doc = sample() as any;
  doc.colour = 'red';
  doc.viewpoints[0].view.zoom = 2;
  const p = paths(doc);
  assert.ok(p.includes('colour'));
  assert.ok(p.includes('viewpoints[0].view.zoom'));
  assert.deepEqual(paths({ ...sample(), version: 2 }), ['version']);
  assert.deepEqual(paths([]), ['']);
});

test('numbers must be finite and in range', () => {
  const doc = sample() as any;
  doc.viewpoints[0].position = [0, Number.NaN, 1e9];
  doc.viewpoints[0].view.pitch = 120;
  doc.viewpoints[0].view.fov = 10;
  const p = paths(doc);
  for (const x of [
    'viewpoints[0].position[1]',
    'viewpoints[0].position[2]',
    'viewpoints[0].view.pitch',
    'viewpoints[0].view.fov',
  ])
    assert.ok(p.includes(x), x);
});

test('text needs at least one language and valid codes', () => {
  const doc = sample() as any;
  doc.name = { it: '  ' };
  doc.viewpoints[0].label = { Italiano: 'Ingresso' };
  doc.hotspots[0].label = { it: 'x'.repeat(201) };
  const p = paths(doc);
  assert.ok(p.includes('name'));
  assert.ok(p.includes('viewpoints[0].label.Italiano'));
  assert.ok(p.includes('hotspots[0].label.it'));
});

test('targets', () => {
  const doc = sample() as any;
  const ok = [
    { kind: 'entry', id: 'abc' },
    { kind: 'term', taxonomy: 'product_cat', id: 't1' },
    { kind: 'url', href: 'https://github.com/faghy/fondak' },
    { kind: 'url', href: '/docs' },
    { kind: 'viewpoint', id: 'corridoio' },
  ];
  for (const target of ok) {
    doc.hotspots[0].target = target;
    assert.deepEqual(validateSpace(doc), [], JSON.stringify(target));
  }
  const bad = [
    { kind: 'url', href: 'javascript:alert(1)' },
    { kind: 'url', href: '//evil.example/x' },
    { kind: 'viewpoint', id: 'cantina' },
    { kind: 'page', id: 'x' },
    { kind: 'entry', id: 'x', extra: 1 },
  ];
  for (const target of bad) {
    doc.hotspots[0].target = target;
    assert.ok(validateSpace(doc).length > 0, JSON.stringify(target));
  }
});

test('roles: known ones or x-…', () => {
  const doc = sample() as any;
  doc.hotspots[0].suggest = 'x-console';
  assert.deepEqual(validateSpace(doc), []);
  doc.hotspots[0].suggest = 'shopping';
  assert.ok(paths(doc).includes('hotspots[0].suggest'));
});

test('slots', () => {
  const doc = sample() as any;
  doc.slots.push({
    id: 'muri',
    node: 'tint_wall',
    kind: 'color',
    label: { it: 'Muri' },
    value: '#0e6e68',
  });
  doc.slots.push({
    id: 'motto',
    node: 'slot_motto',
    kind: 'text',
    label: { it: 'Motto' },
    value: { it: 'Ciao' },
  });
  assert.deepEqual(validateSpace(doc), []);
  doc.slots[1].value = 'verde';
  doc.slots[0].value = 'data:image/png;base64,AAAA';
  const p = paths(doc);
  assert.ok(p.includes('slots[1].value'));
  assert.ok(p.includes('slots[0].value'));
});

test('a point can name its object and the surface where its page is read (0.4.0)', () => {
  const doc = sample() as any;
  doc.hotspots[0].node = 'cabinet';
  doc.hotspots[0].read = { node: 'read_funzioni' };
  assert.deepEqual(validateSpace(doc), []);
  doc.hotspots[0].node = '../x';
  doc.hotspots[0].read = { node: 'read funzioni', size: 2 };
  const p = paths(doc);
  assert.ok(p.includes('hotspots[0].node'));
  assert.ok(p.includes('hotspots[0].read.node'));
  assert.ok(p.includes('hotspots[0].read.size'));
  doc.hotspots[0].read = 'read_funzioni';
  assert.ok(paths(doc).includes('hotspots[0].read'));
});

test('safe file addresses', () => {
  for (const s of [
    'scene.glb',
    'img/screen.webp',
    '/media/site/2026/12/a.webp',
    'https://cdn.example/a.glb',
  ])
    assert.ok(isSafeSrc(s), s);
  for (const s of [
    '../secret',
    'a/../../b',
    'javascript:alert(1)',
    'data:text/html,x',
    'http://x/a.glb',
    '//x/a',
    '',
    'a\\b',
    './a',
  ])
    assert.ok(!isSafeSrc(s), s);
  assert.ok(isSafeHref('http://example.com'));
  assert.ok(!isSafeHref('mailto:a@b.c'));
});

test('parseSpace throws with the problems', () => {
  assert.throws(() => parseSpace({ format: 'x' }), /Invalid Spazho space: format/);
});

test('direction and yawPitch agree with the conventions', () => {
  const close = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);
  assert.ok(close(direction(0, 0), [0, 0, -1]), 'yaw 0 looks toward -Z');
  assert.ok(close(direction(90, 0), [1, 0, 0]), 'yaw 90 looks toward +X');
  assert.ok(close(direction(0, 90), [0, 1, 0]));
  for (const [yaw, pitch] of [
    [30, 10],
    [-120, -45],
    [179, 0],
  ]) {
    const back = yawPitch(direction(yaw!, pitch!));
    assert.ok(Math.abs(back.yaw - yaw!) < 1e-9 && Math.abs(back.pitch - pitch!) < 1e-9);
  }
  assert.ok(close(pointAt([0, 1.6, 0], 90, 0, 3), [3, 1.6, 0]));
});

test('textIn falls back sensibly', () => {
  assert.equal(textIn({ it: 'Ingresso', en: 'Entrance' }, 'en-GB'), 'Entrance');
  assert.equal(textIn({ it: 'Ingresso', en: ' ' }, 'en'), 'Ingresso');
  assert.equal(textIn(undefined, 'it'), '');
});

test('visitors only see hotspots with a target, not hidden, from the right place', () => {
  const s = sample();
  assert.deepEqual(
    hotspotsFrom(s, 'ingresso').map((h) => h.id),
    ['funzioni'],
  );
  s.hotspots![1]!.target = { kind: 'url', href: '/download' };
  assert.deepEqual(
    hotspotsFrom(s, 'ingresso').map((h) => h.id),
    ['funzioni'],
  );
  assert.deepEqual(
    hotspotsFrom(s, 'corridoio').map((h) => h.id),
    ['funzioni', 'download'],
  );
  s.hotspots![0]!.hidden = true;
  assert.deepEqual(
    hotspotsFrom(s, 'corridoio').map((h) => h.id),
    ['download'],
  );
});

{
  const base = () => ({
    format: 'spazho.space',
    version: 1,
    id: 'x',
    name: { it: 'X' },
    environment: {
      type: 'model',
      src: 'scene.glb',
      plan: {
        rooms: [
          [
            [0, 0],
            [4, 0],
            [4, 3],
            [0, 3],
          ],
        ],
      },
    },
    start: 'a',
    viewpoints: [
      { id: 'a', label: { it: 'A' }, position: [1, 1.6, 1], view: { yaw: 0, pitch: 0 } },
    ],
  });
  test('floor plan (0.5.0): accepts rooms as polygons of [x, z] corners', () => {
    assert.deepEqual(validateSpace(base()), []);
  });
  test('floor plan (0.5.0): refuses rooms with too few corners or bad ones', () => {
    const doc = base();
    doc.environment.plan.rooms = [
      [
        [0, 0],
        [1, 0],
      ],
      [
        [0, 0],
        [1, 'a' as never],
        [1, 1],
      ],
    ] as never;
    assert.deepEqual(
      validateSpace(doc).map((p) => p.path),
      ['environment.plan.rooms[0]', 'environment.plan.rooms[1][1]'],
    );
  });
}
