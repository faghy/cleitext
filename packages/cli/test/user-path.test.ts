/**
 * Paths typed on the command line are read from the shell's folder, also
 * when it is a link (`site/cleitext` → `releases/0.147.1`). No database.
 */
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { shellCwd, userPath, userPathOf } from '../src/user-path.js';

let base: string;
let release: string;
let link: string;

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'cleitext-user-path-')));
  release = path.join(base, 'releases', '0.147.1');
  link = path.join(base, 'cleitext');
  await mkdir(release, { recursive: true });
  await mkdir(path.join(base, 'backups'));
  await writeFile(path.join(base, 'backups', 'site.tar.gz'), '');
  await symlink(release, link);
});

afterAll(() => rm(base, { recursive: true, force: true }));

describe('paths given to the CLI', () => {
  it('are read from the linked folder the shell is in', () => {
    const cwd = shellCwd({ PWD: link }, release);
    expect(cwd).toBe(link);
    expect(userPath('../backups/site.tar.gz', cwd)).toBe(path.join(base, 'backups', 'site.tar.gz'));
    expect(userPath('backups/site.tar.gz', shellCwd({ PWD: base }, base))).toBe(
      path.join(base, 'backups', 'site.tar.gz'),
    );
  });

  it('use the real folder when PWD is elsewhere, relative, missing or gone', () => {
    expect(shellCwd({ PWD: base }, release)).toBe(release);
    expect(shellCwd({ PWD: 'cleitext' }, release)).toBe(release);
    expect(shellCwd({}, release)).toBe(release);
    expect(shellCwd({ PWD: path.join(base, 'nowhere') }, release)).toBe(release);
  });

  it('keep absolute paths and empty options as they are', () => {
    expect(userPath('/srv/backups/a.tar.gz', link)).toBe('/srv/backups/a.tar.gz');
    expect(userPathOf(undefined)).toBeUndefined();
    expect(userPathOf('')).toBe('');
  });
});
