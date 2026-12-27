import { createDatabase } from '@cleitext/db';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inject } from 'vitest';
import { loadConfig } from '../src/config/config.js';
import { poolOptions } from '../src/database/database.module.js';
import { ownerDatabase } from './helpers.js';

// Many sites on one PostgreSQL ran out of connections: idle ones are closed (0.149.1).
describe('unused database connections', () => {
  const owner = ownerDatabase();
  afterAll(() => owner.close());

  it('are closed after DATABASE_IDLE_SECONDS (60 by default, 0 keeps them)', () => {
    const base = { DATABASE_URL: inject('appUrl'), MEDIA_PATH: '/tmp', PLUGINS_PATH: '/tmp' };
    expect(poolOptions(loadConfig(base))).toEqual({ max: 10, idleTimeout: 60 });
    expect(
      poolOptions(loadConfig({ ...base, DATABASE_POOL_MAX: '3', DATABASE_IDLE_SECONDS: '0' })),
    ).toEqual({ max: 3, idleTimeout: 0 });
  });

  it('leave PostgreSQL once the time has passed', async () => {
    const app = createDatabase(inject('appUrl'), { max: 2, idleTimeout: 1 });
    try {
      const [row] = await app.db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      const open = async () =>
        Number(
          (
            await owner.db.execute<{ n: number }>(
              sql`select count(*)::int as n from pg_stat_activity where pid = ${row!.pid}`,
            )
          )[0]!.n,
        );
      expect(await open()).toBe(1);
      await vi.waitFor(async () => expect(await open()).toBe(0), { timeout: 5_000, interval: 250 });
    } finally {
      await app.close();
    }
  });
});
