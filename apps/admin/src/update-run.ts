// Copyright (C) 2026 Serafino Christian
// SPDX-License-Identifier: GPL-2.0-or-later

/** Compares two versions like 0.141.2 (a pre-release suffix is ignored): <0, 0 or >0. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v
      .replace(/^v/, '')
      .split(/[-+]/)[0]!
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * A finished update from the admin waits for the server to answer with its version.
 * Only while the server still runs an OLDER version: once it runs that version or a
 * newer one (updated since by the Toolkit, the CLI or automatic updates), the old
 * run is over and its «reload» card must go away.
 */
export function waitingForNewVersion(
  run: { state: string; to: string } | null | undefined,
  current: string | undefined,
): boolean {
  return !!run && run.state === 'done' && !!current && compareVersions(current, run.to) < 0;
}
