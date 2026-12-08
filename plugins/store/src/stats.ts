/**
 * The public count of sites running Cleitext (Store 1.7): only totals, no
 * address, for a line such as «installed on N sites» on the project's site.
 */

export interface StatsRow {
  origin: string;
  lastSeenAt: Date;
}

export interface InstallStats {
  /** Sites (other than ours and those not told apart) that reported in the last 24 hours. */
  day: number;
  /** The same, in the last 30 days. */
  month: number;
  /** When these numbers were counted (ISO). */
  updatedAt: string;
}

const DAY = 86_400_000;

/** Counts external sites seen in the last day and month. */
export function countInstalls(
  rows: readonly StatsRow[],
  external: (origin: string) => boolean,
  now: Date,
): InstallStats {
  let day = 0;
  let month = 0;
  for (const row of rows) {
    if (!external(row.origin)) continue;
    const age = now.getTime() - row.lastSeenAt.getTime();
    if (age <= 30 * DAY) month++;
    if (age <= DAY) day++;
  }
  return { day, month, updatedAt: now.toISOString() };
}
