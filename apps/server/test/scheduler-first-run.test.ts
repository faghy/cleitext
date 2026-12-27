import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIRST_RUN_DELAY_MS, PluginHost } from '../src/plugins/plugin-host.service.js';
import { startTestApp } from './helpers.js';

// Hosts that stop idle processes within a minute never reached the first tick (0.149.0).
describe('scheduled tasks after start-up', () => {
  let app: NestFastifyApplication;
  const runs = vi.spyOn(PluginHost.prototype, 'runSchedules');

  beforeAll(async () => {
    app = await startTestApp({ env: { SCHEDULER_INTERVAL_SECONDS: '60' } });
  });

  afterAll(async () => {
    runs.mockRestore();
    await app.close();
  });

  it('runs a first pass a few seconds after the plugins load, not after the interval', async () => {
    expect(runs).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(runs).toHaveBeenCalledTimes(1), {
      timeout: FIRST_RUN_DELAY_MS + 3_000,
      interval: 200,
    });
  }, 15_000);
});
