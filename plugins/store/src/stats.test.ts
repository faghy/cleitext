import { describe, expect, it } from 'vitest';
import { countInstalls } from './stats';

describe('countInstalls', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  it('counts external sites seen in the last day and month, and nothing else', () => {
    const rows = [
      { origin: 'https://a.example', lastSeenAt: ago(0.5) },
      { origin: 'https://b.example', lastSeenAt: ago(3) },
      { origin: 'https://c.example', lastSeenAt: ago(40) },
      { origin: 'https://ours.example', lastSeenAt: ago(0.1) },
    ];
    const stats = countInstalls(rows, (origin) => origin !== 'https://ours.example', now);
    expect(stats).toEqual({ day: 1, month: 2, updatedAt: now.toISOString() });
    expect(JSON.stringify(stats)).not.toContain('example');
  });
});
