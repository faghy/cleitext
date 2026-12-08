import { readFileSync } from 'node:fs';

/** Backups taken before updates kept by default after a successful one (core 0.132.2). */
export const DEFAULT_KEEP_BACKUPS = 2;

/** The backups to keep, as chosen on the Updates page (in the file of the automatic updates). */
export function keepBackupsIn(file: string): number {
  try {
    const value = (JSON.parse(readFileSync(file, 'utf8')) as { keepBackups?: unknown }).keepBackups;
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
      ? value
      : DEFAULT_KEEP_BACKUPS;
  } catch {
    return DEFAULT_KEEP_BACKUPS;
  }
}
