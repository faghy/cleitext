import { describe, expect, it } from 'vitest';
import {
  isTimeout,
  LOAD_WINDOW_MS,
  Throttle,
  TimeoutLedger,
  usagePatterns,
} from '../src/plugins/plugin-watchdog.js';
import { spread, SPREAD_MS } from '../src/updates/auto-updates.service.js';

describe('the plugin watchdog (0.135.1)', () => {
  it('tells a time limit from a bug', () => {
    expect(isTimeout('render.html: timed out after 5000 ms')).toBe(true);
    expect(isTimeout('test hook: boom')).toBe(false);
  });

  it('takes time limits passed by several plugins together for load', () => {
    const ledger = new TimeoutLedger();
    ledger.note('fresco', 1000);
    expect(ledger.underLoad('fresco', 2000)).toBe(false);
    ledger.note('privacy', 3000);
    expect(ledger.underLoad('fresco', 4000)).toBe(true);
    expect(ledger.underLoad('fresco', 3000 + LOAD_WINDOW_MS)).toBe(false);
  });

  it('sends at most one email per plugin and site in a while', () => {
    const throttle = new Throttle(1000);
    expect(throttle.allow('fresco:a', 0)).toBe(true);
    expect(throttle.allow('fresco:a', 500)).toBe(false);
    expect(throttle.allow('fresco:b', 500)).toBe(true);
    expect(throttle.allow('fresco:a', 1500)).toBe(true);
  });

  it("finds documents made with a plugin's editor, and nothing for odd slugs", () => {
    expect(usagePatterns('fresco')).toEqual(['%"editor": {"id": "fresco"%']);
    expect(usagePatterns('a%b')).toEqual([]);
  });

  it('spreads automatic updates over three hours', () => {
    expect(spread(() => 0)).toBe(0);
    expect(spread(() => 0.999999)).toBeLessThan(SPREAD_MS);
    expect(SPREAD_MS).toBe(3 * 60 * 60 * 1000);
  });
});
