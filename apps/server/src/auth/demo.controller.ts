import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from '../common/decorators.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

/**
 * Whether this server is a public demo (core 0.132), and the shared account
 * the sign-in page offers. Nothing on a server that is not a demo.
 */
@Controller('auth')
export class DemoController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Public()
  @Get('demo')
  demo(): { demo: boolean; login: string | null; password: string | null } {
    const { enabled, login, password } = this.config.demo;
    return enabled ? { demo: true, login, password } : { demo: false, login: null, password: null };
  }
}
