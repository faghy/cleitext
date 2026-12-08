/** Backups taken before updates: only the newest stay after a successful update (core 0.132.2). */
import { mkdtemp, readdir, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pruneUpdateBackups, updateBackupsToKeep } from '../src/backup.js';

describe('pruneUpdateBackups', () => {
  it('keeps the newest backups taken before updates, and every backup taken by hand', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cleitext-backups-'));
    const files = [
      'before-0.130.0.tar.gz',
      'before-0.131.0.tar.gz',
      'cleitext-2026-12-01.tar.gz',
      'before-0.132.0.tar.gz',
      'before-0.132.1.tar.gz',
    ];
    for (const [i, name] of files.entries()) {
      const file = path.join(dir, name);
      await writeFile(file, 'x');
      const when = new Date(Date.UTC(2026, 11, 1 + i));
      await utimes(file, when, when);
    }
    const removed = await pruneUpdateBackups(dir, 2);
    expect(removed.map((f) => f.name).sort()).toEqual([
      'before-0.130.0.tar.gz',
      'before-0.131.0.tar.gz',
    ]);
    expect((await readdir(dir)).sort()).toEqual([
      'before-0.132.0.tar.gz',
      'before-0.132.1.tar.gz',
      'cleitext-2026-12-01.tar.gz',
    ]);
  });
});

describe('updateBackupsToKeep', () => {
  it('is 2 by default, takes a whole number, refuses the rest', () => {
    expect(updateBackupsToKeep(undefined)).toBe(2);
    expect(updateBackupsToKeep('')).toBe(2);
    expect(updateBackupsToKeep('5')).toBe(5);
    expect(updateBackupsToKeep('0')).toBe(0);
    expect(() => updateBackupsToKeep('two')).toThrow(/whole number/);
  });
});
