<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/admin/public/brand/logo-dark.svg" />
    <img src="apps/admin/public/brand/logo.svg" alt="Cleitext" width="268" height="64" />
  </picture>
</p>

# Cleitext

**An open-source alternative to WordPress: a multi-site, multilingual CMS with a plugin system, written from scratch in TypeScript.**

**Help Cleitext grow:** found a bug? [Report it](https://github.com/faghy/cleitext/issues/new?template=bug_report.yml). Missing a feature? [Ask for it](https://github.com/faghy/cleitext/issues/new?template=feature_request.yml). Every issue is read and taken care of. If you like the project, **leave a ⭐ star** at the top of this page: it helps others find it.

> Status: **in production** — Cleitext runs real websites, shops and blogs, many of them moved over from WordPress. It is still before 1.0: new versions come out often, every change goes through the automated tests before release, and updates keep sites and content working.
> License: **GPL-2.0-or-later** (same as WordPress) · 🇮🇹 [Leggi in italiano](./README.it.md)

<p align="center"><img src="docs/images/cleitext-tour.gif" alt="Cleitext: the demo account, the dashboard, pages and posts, the editor and the public site" width="960" /></p>

## Try it

- **Online, right now:** [demo.cleitext.com/cl-admin](https://demo.cleitext.com/cl-admin/), account `demo@cleitext.com`, password `cleitext-demo`. Everything is reset every hour.
- **On your computer, with Docker:** `git clone https://github.com/faghy/cleitext.git && cd cleitext && docker compose up`, then open http://localhost:8080/cl-admin/ ([details](./docs/DOCKER.md)).
- **On a server:** the [setup wizard](./docs/DEPLOYMENT.md), or the Cleitext Toolkit for Plesk.
- **Coming from WordPress?** See [how a site moves over](https://cleitext.com/from-wordpress): content, media, users, menus and addresses.

## At a glance

- **Stack**: TypeScript · Node.js 24 · NestJS (Fastify adapter) · Drizzle ORM · PostgreSQL
- **Admin**: React · Vite · Tailwind · shadcn/ui · TanStack
- **Editor**: **Gutenberg** (standalone) behind an `EditorAdapter`, replaceable in the future. Content is stored in Cleitext's own format, **CXD**.
- **Public site**: React SSR themes, no JavaScript by default, tag-based page cache
- **Extensibility**: a plugin system modeled on WordPress (hooks, activation/uninstall lifecycle, upload and auto-updates), with typed hooks and a dedicated PostgreSQL schema per plugin
- **Multi-site**: one installation serves many domains, isolated with PostgreSQL Row Level Security
- **AI assistants**: an MCP server lets people connect ChatGPT and other AI assistants with OAuth and have them build pages and posts with the blocks of the editor, or ask Chriss, the Cleitext assistant, in the chat of the admin with the site's own AI provider
- **Privacy & GDPR** (separate plugin): cookie banner following the Italian Garante's guidelines, with scripts held until consent and a consent log, privacy and cookie policy pages made of blocks, and requests to export or erase personal data
- **Analytics** (separate plugin): Matomo, Google Analytics 4, Tag Manager, Meta Pixel, Search Console and Bing verification, with their privacy rules applied by Privacy & GDPR
- **Catalog**: official plugins and themes installed and updated from the admin (Plugins → Add New), from a catalog signed with Ed25519 — [faghy/cleitext-catalog](https://github.com/faghy/cleitext-catalog)
- **Deployment**: Plesk (Node.js extension)

## Official plugins

The official plugins live in [`plugins/`](./plugins), each with its own guide. Install them from the admin (Plugins → Add New).

### Content and editing

- [Classic Editor](./plugins/classic-editor/README.md) — the classic WordPress editor (Visual and Text tabs), with content still saved as blocks.
- [Convert Editors](./plugins/editor-convert/README.md) — moves pages and posts between the block editor and page builders, with a preview.
- [Multilingual](./plugins/multilingual/README.md) — translations of content and taxonomies, language addresses, hreflang and a language switcher.
- [Palinsest](./plugins/palinsest/README.md) — an editorial calendar with publishing cadences and slots.
- [Piuma](./plugins/piuma/README.md) — makes the photos of the media library lighter, new and existing ones.
- [Widgets](./plugins/widgets/README.md) — recent posts, recent comments, tag cloud, categories and search for pages, sidebars and footers.

### Design and page building

- [Fresco](./plugins/fresco/README.md) — a visual page builder with styles per device and global colors and fonts.
- [Prisma](./plugins/prisma/README.md) — design blocks for the block editor; converts Spectra blocks on import.
- [Diorama](./plugins/diorama/README.md) — fast, accessible sliders and hero sections.
- [Spazho](./plugins/spazho/README.md) — your site as a place to explore in 3D, with points that open your pages and the classic site one click away.
- [Catalog showcase](./plugins/showcase/README.md) — a block that shows the plugins and themes of the Cleitext catalog.
- [Maps](./plugins/maps/README.md) — a Map block from a Google Maps, OpenStreetMap, Bing, Apple Maps or uMap link, or from an address.
- [Maintenance](./plugins/maintenance/README.md) — a maintenance or "coming soon" page with any theme.
- [Reklaim](./plugins/reklaim/README.md) — a call-to-action bar fixed at the bottom of the screen on phones.

### SEO, privacy and analytics

- [SEO](./plugins/seo/README.md) — search titles and descriptions, indexing, canonical URLs, sitemaps, social cards and schema.org.
- [Vetta SEO](./plugins/vetta/README.md) — SEO in one place, with a content analysis score, breadcrumbs and robots.txt.
- [Privacy & GDPR](./plugins/privacy/README.md) — cookie banner with a consent log (or iubenda, Cookiebot, CookieYes), policy pages and personal data requests.
- [Analytics](./plugins/analytics/README.md) — Matomo, Google Analytics 4, Tag Manager, Meta Pixel, Google Ads and search engine verification.

### Forms, email and marketing

- [Forms](./plugins/forms/README.md) — a contact form block; messages are stored and sent by email.
- [Antispam](./plugins/antispam/README.md) — local-only spam checks for comments, sign-ups and forms.
- [Captcha](./plugins/captcha/README.md) — Cloudflare Turnstile or Google reCAPTCHA on every form of the site.
- [Zaphook](./plugins/zaphook/README.md) — sends form messages to Zapier, Make, n8n or any webhook, with a delivery log.
- [turboSMTP](./plugins/turbosmtp/README.md) — sends every email of the site through turboSMTP.
- [NewLetter](./plugins/newletter/README.md) — newsletter signup forms for Brevo, Mailchimp, MailerLite, Kit or ActiveCampaign.
- [Userlist](./plugins/userlist/README.md) — exports the users of chosen roles as an email draft or a CSV file.
- [Sportel](./plugins/sportel/README.md) — an AI assistant that answers your visitors only from your site's pages, posts and products, with links to them.
- [Click to Chat](./plugins/click-to-chat/README.md) — a WhatsApp button and chat window on every page.
- [Share Buttons](./plugins/share-buttons/README.md) — share buttons for social networks and the fediverse, with no tracking.
- [Social Feed](./plugins/social-feed/README.md) — the latest posts of an Instagram account and a Facebook Page, with the pictures kept on the site.
- [Disbigle](./plugins/disbigle/README.md) — announces new articles on the fediverse and shows the replies as comments.
- [Tandem](./plugins/tandem/README.md) — your own affiliate program.
- [Dona](./plugins/dona/README.md) — a donations box (PayPal, Liberapay, Stripe, Ko-fi and more).

### Shop and bookings

- [Cleishop](./plugins/shop/README.md) — sell from your site: catalog, cart, checkout, orders, shipping, taxes, coupons and payments.
- [AvaTax](./plugins/shop-avatax/README.md) — Cleishop add-on: US sales taxes worked out by Avalara AvaTax.
- [PDF Invoices](./plugins/shop-invoices/README.md) — Cleishop add-on: numbered PDF invoices and packing slips.
- [Wishlist](./plugins/shop-wishlist/README.md) — Cleishop add-on: customers save products for later.
- [WooCommerce Import](./plugins/shop-woo-import/README.md) — moves a WooCommerce shop's customers and orders into Cleishop.
- [Store](./plugins/store/README.md) — the license server of the paid catalog themes.
- [Agenda](./plugins/agenda/README.md) — online appointments with a booking calendar, reminders and links to cancel or move.
- [DarCalend](./plugins/darcalend/README.md) — an events calendar: dates, venues and organizers, a calendar-style date, upcoming events and a month view; an alternative to The Events Calendar, whose events it reads from WordPress imports.
- [Kross Booking](./plugins/kross-booking/README.md) — the Kross Booking widget as a block.

### Moving from WordPress

- [WordPress Importer](./plugins/wordpress-importer/README.md) — imports a WordPress export, with redirects from the old addresses.
- [Layout Import](./plugins/layout-import/README.md) — turns shortcode, Elementor and Fresco layouts into native blocks.
- [Shortcode Embeds](./plugins/shortcode-embeds/README.md) — turns `[fve]` and `[spreaker]` shortcodes into embeds on import.

### Security and performance

- [Accesso dinamico](./plugins/accesso-dinamico/README.md) — opens the admin sign-in only after a visit to a secret address.
- [Edge cache](./plugins/edge-cache/README.md) — public pages cached by Varnish or Cloudflare and purged by tag.

### Services of cleitext.com

These run Cleitext's own services and are not meant for other sites:

- [AI Relay](./plugins/ai-relay/README.md) — Chriss base, the free AI of every Cleitext site.
- [Push Relay](./plugins/push-relay/README.md) — the push notifications of the Cleitext app.

**Example:** [Hi John](./plugins/hi-john/) — a line by John Lennon on the dashboard, and the smallest example of a plugin.

### Paid plugins

Sold on [cleitext.com](https://cleitext.com/plugins) with a yearly licence; they install from the admin like the others, once the licence is entered. Their code is not in this repository.

- [Fresco Pro](https://cleitext.com/plugins/fresco-pro) — Theme Builder, popups, forms, dynamic content, loops, motion effects and more widgets for Fresco.
- [Zenit Pro](https://cleitext.com/themes/zenit#pro) — sticky header, mega menu, site builder, blog and shop layouts for the Zenit theme.
- [Diorama Pro](https://cleitext.com/plugins/diorama-pro) — unlimited sliders, carousels, popups, timeline, parallax and premium templates for Diorama.
- [Multilingual Pro](https://cleitext.com/plugins/multilingual-pro) — every language and every site, DeepL translation and a domain per language.
- [Vetta SEO Pro](https://cleitext.com/plugins/vetta-pro) — more keywords, SEO on categories and tags, products, your own JSON-LD, local business, 404 log, IndexNow and llms.txt.
- [Reklaim Pro](https://cleitext.com/plugins/reklaim-pro) — more bars by page, language and date, on computers too, with clicks per bar.
- [Spazho Pro](https://cleitext.com/plugins/spazho-pro) — more for Spazho: a shop and a hotel to explore, the floor plan, your brand's colours and «Add to cart» / «Book» buttons on the points.
- [Sportel Pro](https://cleitext.com/plugins/sportel-pro) — Sportel hands visitors to your form or WhatsApp, tells Cleishop orders, and mails the questions it could not answer.
- [Campus](https://cleitext.com/plugins/campus) — custom fields with a visual builder, repeaters, flexible content, options pages and an ACF importer.
- [Setax](https://cleitext.com/plugins/setax) — filters crossing your taxonomies and places, each choice with its own page for search engines.
- [Setax Map](https://cleitext.com/plugins/setax-map) — add-on of Setax: a clickable map of Italy by regions, provinces and towns.
- [Tell me more](https://cleitext.com/plugins/tell-me-more) — article drafts by topic from the YouTube, PeerTube, Vimeo channels and feeds you follow.
- [Sigyl](https://cleitext.com/plugins/sigyl) — add-on of Cleishop: license keys delivered with the order, activations checked through a signed API.
- [Gift cards](https://cleitext.com/plugins/gift-cards) — add-on of Cleishop: gift cards of fixed or free amounts, sent by email, spent over several orders as a way to pay.
- [Drive](https://cleitext.com/plugins/drive) — a guide to a territory (places, venues, attractions, deals), sold together with [Drive Reviews](https://cleitext.com/plugins/drive) (visitors' reviews with ratings) and [Drive Maps](https://cleitext.com/plugins/drive) (maps of every point of the guide).

## Development

Requirements: **Node.js 22+** and **pnpm 12** (`npm i -g pnpm@12`). No PostgreSQL installation and no containers are needed: a real PostgreSQL server is started from embedded binaries.

```bash
pnpm install
pnpm dev          # local database + server and public site (http://localhost:3000) + admin (http://localhost:5173/cl-admin/)
```

On first start, `pnpm dev` creates a local database in `.cleitext-dev/`, writes a `.env` file (see `.env.example`) and creates a **Development** site answering on `localhost`. Sign in at http://localhost:5173/cl-admin/ with `admin@example.com` / `cleitext-admin` (local development only). Emails are printed in the server log.

| Command                                       | What it does                                                                                                                                                                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                    | Starts the local database, the server and the admin with hot reload                                                                                                                                                                                                            |
| `pnpm db:dev`                                 | Starts only the local database (migrations applied)                                                                                                                                                                                                                            |
| `pnpm test`                                   | Runs all tests, each suite on a fresh embedded PostgreSQL                                                                                                                                                                                                                      |
| `pnpm e2e`                                    | Browser tests of the admin, the Gutenberg editor, plugins and the public site (Playwright; starts `pnpm dev` if needed)                                                                                                                                                        |
| `pnpm build` / `pnpm typecheck` / `pnpm lint` | Build, type checks, lint                                                                                                                                                                                                                                                       |
| `pnpm db:generate`                            | Generates a migration after a schema change in `packages/db/src/schema`                                                                                                                                                                                                        |
| `pnpm cleitext <command>`                     | CLI: `install`, `migrate`, `site:create`, `site:list`, `site:update`, `site:archive`, `site:domain:add`, `site:locale:add`, `site:maintenance`, `user:create`, `user:reset-password`, `plugin:build`, `plugin:install`, `plugin:list`, `plugin:deactivate`, `plugin:uninstall` |

| Package                        | Purpose                                                                                                              |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `apps/server`                  | NestJS + Fastify server: sites, authentication, users, content, media, taxonomies, menus, public site and page cache |
| `apps/admin`                   | Admin SPA (React, Vite, Tailwind)                                                                                    |
| `packages/db`                  | Drizzle schema, migrations, Row Level Security, site context helpers                                                 |
| `packages/shared`              | Capabilities, default roles and API schemas shared by server and admin                                               |
| `packages/blocks`              | Cleitext Document (CXD) format, rich-text conversion, core block definitions                                         |
| `packages/editor-core`         | `EditorAdapter` contract between the admin and a block editor                                                        |
| `packages/editor-gutenberg`    | Gutenberg adapter (the only package allowed to import `@wordpress/*`)                                                |
| `packages/renderer`            | Server-side HTML rendering of CXD blocks (React, no client JavaScript)                                               |
| `packages/theme-sdk`           | Theme contract, template hierarchy and helpers for themes                                                            |
| `packages/plugin-sdk`          | Plugin API: manifest, `definePlugin`, `defineBlock`, typed hooks, context                                            |
| `packages/admin-sdk`           | Admin toolkit shared with plugin admin pages: API client, UI components, generated forms                             |
| `plugins/seo`, `plugins/forms` | Official plugins                                                                                                     |
| `examples/plugin-events`       | Example plugin, built only from the plugin guide                                                                     |
| `themes/aurora`                | Default theme                                                                                                        |
| `packages/cli`                 | `cleitext` command-line tool (owner connection)                                                                      |
| `packages/testing`             | Embedded PostgreSQL and database provisioning for tests                                                              |
| `tools/dev-db`                 | Persistent local PostgreSQL for development                                                                          |

## Documentation

| Document                                             | Contents                                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)     | Principles, stack, data model (DDL), multi-site, editor, plugins, themes, security, deployment, ADRs, risks |
| [`docs/SPECIFICATIONS.md`](./docs/SPECIFICATIONS.md) | Functional and non-functional requirements, REST API, plugin SDK, hooks, CXD format, CLI, roadmap           |
| [`docs/PLUGINS.md`](./docs/PLUGINS.md)               | Developing plugins: manifest, hooks, content types, blocks, routes, own tables, admin pages                 |
| [`docs/THEMES.md`](./docs/THEMES.md)                 | Developing themes: templates, settings, block areas, editor styles                                          |
| [`docs/FRESCO.md`](./docs/FRESCO.md)                 | Fresco and Fresco Pro: the visual page builder, Theme Builder, forms, loops, popups                         |
| [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md)         | Installing and updating on a server (Plesk, nginx), backups                                                 |
| [`docs/MCP.md`](./docs/MCP.md)                       | AI assistants: connecting them through MCP and OAuth, their tools                                           |
| [`docs/PRIVACY.md`](./docs/PRIVACY.md)               | Privacy & GDPR plugin: cookie banner, consent log, policies, personal data requests                         |
| [`docs/ANALYTICS.md`](./docs/ANALYTICS.md)           | Analytics plugin: Matomo, Google Analytics, Tag Manager, Meta Pixel, search engines                         |
| [`docs/ASVS.md`](./docs/ASVS.md)                     | OWASP ASVS security checklist, open items; vulnerability reports in [`SECURITY.md`](./SECURITY.md)          |

Italian translations live in [`docs/it/`](./docs/it/). English is the reference version.

## Key principle

> **WordPress as a model, not as code. Gutenberg as the editor, but replaceable.**

WordPress users will feel at home: same concepts, a familiar admin, the block editor, themes and plugins. The code, however, is entirely our own (TypeScript + PostgreSQL). Gutenberg is used as a library behind an adapter: content is saved in our own format (CXD) and the public HTML is rendered by Cleitext. Switching to a different editor later means writing a new adapter, **with no data migration**.

## Origin

Cleitext is the successor of **Cleito CMS**, a private PHP + PostgreSQL CMS. It keeps the ideas that worked there (multi-site with `site_id`, per-language content, tree menus), and the `cleito-import` plugin migrates its content.

## License

Cleitext is free software, released under the [GNU General Public License v2.0 or later](./LICENSE).

Copyright (C) 2026 Serafino Christian.
