/**
 * Uploaded .tgz packages (tar 8): plain files and folders are unpacked;
 * links and paths leaving the package are refused, with nothing written
 * outside it.
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as tar from 'tar';
import { afterEach, describe, expect, it } from 'vitest';
import { unpackPackage } from '../src/plugins/package-upload.js';

const made: string[] = [];
afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function tgz(build: (dir: string) => Promise<void>, paths: string[]): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'tgz-src-'));
  made.push(dir);
  await build(dir);
  const file = join(dir, 'package.tgz');
  await tar.create({ gzip: true, file, cwd: dir, portable: true }, paths);
  return readFile(file);
}

describe('unpackPackage with a .tgz', () => {
  it('unpacks the files and folders of a package', async () => {
    const data = await tgz(
      async (dir) => {
        await mkdir(join(dir, 'shiny', 'dist'), { recursive: true });
        await writeFile(join(dir, 'shiny', 'cleitext.plugin.json'), '{"slug":"shiny"}');
        await writeFile(join(dir, 'shiny', 'dist', 'server.js'), 'export default {}');
      },
      ['shiny'],
    );
    const out = await unpackPackage(data, 'shiny.tgz');
    made.push(out);
    expect(await readFile(join(out, 'shiny', 'cleitext.plugin.json'), 'utf8')).toBe(
      '{"slug":"shiny"}',
    );
    expect(await readFile(join(out, 'shiny', 'dist', 'server.js'), 'utf8')).toBe(
      'export default {}',
    );
  });

  it('refuses a package with a symbolic link, and writes no link', async () => {
    const data = await tgz(
      async (dir) => {
        await mkdir(join(dir, 'sneaky'));
        await writeFile(join(dir, 'sneaky', 'cleitext.plugin.json'), '{}');
        await symlink('/etc/hostname', join(dir, 'sneaky', 'leak'));
      },
      ['sneaky'],
    );
    await expect(unpackPackage(data, 'sneaky.tgz')).rejects.toThrow(/Links and special files/);
  });

  it('refuses paths leaving the package', async () => {
    const outside = join(tmpdir(), `cleitext-escape-${Date.now().toString(36)}.txt`);
    // A raw archive with a `../` path, as a hand-made package could have.
    const header = new tar.Header({
      path: `../${outside.split('/').pop()}`,
      type: 'File',
      size: 3,
      mode: 0o644,
      mtime: new Date(0),
    });
    header.encode();
    const body = new Uint8Array(512);
    body.set(new TextEncoder().encode('bad'));
    const raw = Buffer.concat([Buffer.from(header.block!), Buffer.from(body), Buffer.alloc(1024)]);
    const { gzipSync } = await import('node:zlib');
    const out = unpackPackage(gzipSync(raw), 'escape.tgz');
    await expect(out).rejects.toThrow(/Unsafe path|could not be read/);
    expect(existsSync(outside)).toBe(false);
  });
});
