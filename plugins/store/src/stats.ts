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
  /**
   * Sites in production that reported in the last 30 days (Store 1.8.2),
   * ours included (the sites we run for clients are real sites), without
   * copies for tests, staging and demos.
   */
  sites: number;
  /** When these numbers were counted (ISO). */
  updatedAt: string;
}

const DAY = 86_400_000;

/** The first word of a copy's address: `nuovo.example.it`, `staging.example.com`, `demo.…`. */
const COPY_LABEL = /^(nuovo|new|staging|stage|test|dev|demo|tema|preview|beta)/;

/** Whether a site's address is a site in production, not a copy for tests or a demo. */
export function isProductionOrigin(origin: string): boolean {
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  const labels = host.replace(/^www\./, '').split('.');
  if (labels.length < 2 || COPY_LABEL.test(labels[0]!)) return false;
  return !labels.some((label) => /(^|-)test($|-)/.test(label));
}

/**
 * Counts external sites seen in the last day and month, and the sites in
 * production (`known`: ours or external, not those not told apart).
 */
export function countInstalls(
  rows: readonly StatsRow[],
  external: (origin: string) => boolean,
  now: Date,
  known: (origin: string) => boolean = external,
): InstallStats {
  let day = 0;
  let month = 0;
  const sites = new Set<string>();
  for (const row of rows) {
    const age = now.getTime() - row.lastSeenAt.getTime();
    if (age <= 30 * DAY && known(row.origin) && isProductionOrigin(row.origin)) {
      sites.add(new URL(row.origin).hostname.toLowerCase().replace(/^www\./, ''));
    }
    if (!external(row.origin)) continue;
    if (age <= 30 * DAY) month++;
    if (age <= DAY) day++;
  }
  return { day, month, sites: sites.size, updatedAt: now.toISOString() };
}
