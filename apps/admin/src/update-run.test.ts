import { describe, expect, it } from 'vitest';
import { compareVersions, waitingForNewVersion } from './update-run';

describe('update run', () => {
  it('compares versions by number', () => {
    expect(compareVersions('0.141.2', '0.139.0')).toBeGreaterThan(0);
    expect(compareVersions('0.99.9', '0.100.0')).toBeLessThan(0);
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0);
  });
  it('waits only while the server runs an older version', () => {
    const run = { state: 'done', to: '0.139.0' };
    expect(waitingForNewVersion(run, '0.138.2')).toBe(true);
    expect(waitingForNewVersion(run, '0.139.0')).toBe(false);
    // Updated since in another way (Toolkit, CLI): the old card goes away.
    expect(waitingForNewVersion(run, '0.141.2')).toBe(false);
    expect(waitingForNewVersion({ state: 'failed', to: '0.139.0' }, '0.138.2')).toBe(false);
    expect(waitingForNewVersion(run, undefined)).toBe(false);
  });
});
