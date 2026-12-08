import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AdminController } from './admin/admin.controller.js';
import { UpdatesController } from './updates/updates.controller.js';
import { CatalogController } from './catalog/catalog.controller.js';
import { CatalogService } from './catalog/catalog.service.js';
import { InstallReportService } from './catalog/install-report.service.js';
import { LicensesController, PluginLicensesController } from './catalog/licenses.controller.js';
import { LicensesService } from './catalog/licenses.service.js';
import { McpController } from './mcp/mcp.controller.js';
import { AssistantsController } from './mcp/assistants.controller.js';
import { AiRelayController } from './mcp/ai-relay.controller.js';
import { ChatController } from './mcp/chat.controller.js';
import { ChatService } from './mcp/chat.service.js';
import { OAuthController } from './mcp/oauth.controller.js';
import { OAuthService } from './mcp/oauth.service.js';
import { AutoUpdatesService } from './updates/auto-updates.service.js';
import { UpdatesService } from './updates/updates.service.js';
import { AuditService } from './audit/audit.service.js';
import { AuthController } from './auth/auth.controller.js';
import { DemoController } from './auth/demo.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { IdentityService } from './auth/identity.service.js';
import { TwoFactorService } from './auth/two-factor.service.js';
import { PasskeyService } from './auth/passkey.service.js';
import { ApiTokenService } from './auth/api-token.service.js';
import { TokensController } from './auth/tokens.controller.js';
import { LoginThrottleService } from './auth/login-throttle.service.js';
import { SessionService, UserTokenService } from './auth/session.service.js';
import { ProblemDetailsFilter } from './common/problem.js';
import { EntriesController } from './content/entries.controller.js';
import { EntryStatesService } from './content/entry-states.service.js';
import { OEmbedController } from './content/oembed.controller.js';
import { StructureController } from './content/structure.controller.js';
import { StructureService } from './content/structure.service.js';
import { LocksService } from './content/locks.service.js';
import { PatternsController } from './content/patterns.controller.js';
import { PatternsService } from './content/patterns.service.js';
import { ThemesController } from './themes/themes.controller.js';
import { RedirectsController } from './settings/redirects.controller.js';
import { SearchController } from './admin/search.controller.js';
import { ThemesService } from './themes/themes.service.js';
import { EntriesService } from './content/entries.service.js';
import { SchedulerService } from './content/scheduler.service.js';
import { TermsController } from './content/terms.controller.js';
import { TermsService } from './content/terms.service.js';
import { LanguagesService } from './content/languages.service.js';
import { APP_CONFIG, type AppConfig } from './config/config.js';
import { AccountsService } from './community/accounts.service.js';
import { CommunityPublic } from './community/community-public.js';
import { CommentsController } from './community/comments.controller.js';
import { CommentsService } from './community/comments.service.js';
import { LikesService } from './community/likes.service.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { MailService } from './mail/mail.service.js';
import { MediaController } from './media/media.controller.js';
import { MediaService } from './media/media.service.js';
import { MenusController } from './menus/menus.controller.js';
import { MenusService } from './menus/menus.service.js';
import { PluginHost } from './plugins/plugin-host.service.js';
import { PluginRoutes } from './plugins/plugin-routes.js';
import { PluginServicesProvider } from './plugins/plugin-services.service.js';
import { PluginsController } from './plugins/plugins.controller.js';
import { ProfileController } from './profile/profile.controller.js';
import { PushController } from './push/push.controller.js';
import { PushService } from './push/push.service.js';
import { TwoFactorController } from './profile/two-factor.controller.js';
import { PasskeysController } from './profile/passkeys.controller.js';
import { PageCacheService } from './public/page-cache.service.js';
import { PublicService } from './public/public.service.js';
import { WebFontsService } from './public/web-fonts.service.js';
import { MailSettingsController } from './settings/mail-settings.controller.js';
import { SitesController } from './settings/sites.controller.js';
import { SettingsController } from './settings/settings.controller.js';
import { SettingsService } from './settings/settings.service.js';
import { SiteResolverService } from './tenancy/site-resolver.service.js';
import { UsersController } from './users/users.controller.js';
import { RolesController } from './users/roles.controller.js';
import { RolesService } from './users/roles.service.js';
import { UsersService } from './users/users.service.js';
import { DynamicSourcesService } from './fields/dynamic-sources.service.js';
import { FieldGroupsController } from './fields/field-groups.controller.js';
import { FieldGroupsService } from './fields/field-groups.service.js';
import { FieldValuesService } from './fields/field-values.service.js';
import { UserFieldsService } from './fields/user-fields.service.js';
import { BindingsService } from './fields/bindings.service.js';
import { FieldPickersService } from './fields/field-pickers.service.js';
import { OptionsPagesController } from './fields/options-pages.controller.js';
import { OptionsPagesService } from './fields/options-pages.service.js';

@Global()
@Module({})
class ConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.logLevel,
            // Readable logs in development; JSON everywhere else.
            transport:
              config.env === 'development'
                ? { target: 'pino-pretty', options: { singleLine: true } }
                : undefined,
            redact: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-csrf-token"]',
            ],
            autoLogging: {
              ignore: (req) => req.url?.startsWith('/health/') ?? false,
            },
          },
        }),
        DatabaseModule,
      ],
      controllers: [
        HealthController,
        AdminController,
        AuthController,
        DemoController,
        UsersController,
        RolesController,
        ProfileController,
        TwoFactorController,
        PasskeysController,
        TokensController,
        PushController,
        OEmbedController,
        StructureController,
        ThemesController,
        RedirectsController,
        SearchController,
        PatternsController,
        EntriesController,
        MediaController,
        TermsController,
        SettingsController,
        MailSettingsController,
        SitesController,
        MenusController,
        PluginsController,
        UpdatesController,
        CatalogController,
        PluginLicensesController,
        LicensesController,
        McpController,
        OAuthController,
        AssistantsController,
        ChatController,
        AiRelayController,
        CommentsController,
        FieldGroupsController,
        OptionsPagesController,
      ],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
        AuditService,
        AuthService,
        EntriesService,
        EntryStatesService,
        IdentityService,
        TwoFactorService,
        PasskeyService,
        ApiTokenService,
        RolesService,
        StructureService,
        LocksService,
        PatternsService,
        ThemesService,
        UpdatesService,
        AutoUpdatesService,
        CatalogService,
        InstallReportService,
        LicensesService,
        OAuthService,
        ChatService,
        LoginThrottleService,
        MailService,
        MediaService,
        MenusService,
        PageCacheService,
        PluginHost,
        PluginRoutes,
        PluginServicesProvider,
        PublicService,
        PushService,
        WebFontsService,
        SchedulerService,
        SettingsService,
        SessionService,
        SiteResolverService,
        TermsService,
        LanguagesService,
        UserTokenService,
        UsersService,
        AccountsService,
        CommunityPublic,
        CommentsService,
        LikesService,
        FieldGroupsService,
        FieldValuesService,
        UserFieldsService,
        DynamicSourcesService,
        OptionsPagesService,
        BindingsService,
        FieldPickersService,
      ],
    };
  }
}
