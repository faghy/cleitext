<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/admin/public/brand/logo-dark.svg" />
    <img src="apps/admin/public/brand/logo.svg" alt="Cleitext" width="268" height="64" />
  </picture>
</p>

# Cleitext

**Un’alternativa open source a WordPress: CMS multi-sito e multilingua con sistema a plugin, scritto da zero in TypeScript.**

**Aiuta Cleitext a crescere:** hai trovato un problema? [Segnalalo](https://github.com/faghy/cleitext/issues/new?template=bug_report.yml). Ti manca una funzione? [Chiedila](https://github.com/faghy/cleitext/issues/new?template=feature_request.yml). Ogni segnalazione viene letta e presa in carico. Se il progetto ti piace, **lascia una ⭐ stella** in alto in questa pagina: aiuta altre persone a trovarlo.

> 🇬🇧 La versione di riferimento è quella inglese: [README.md](./README.md). Questa traduzione è secondaria e può essere meno aggiornata.
>
> Stato: **in produzione**: Cleitext fa già funzionare siti, negozi e blog reali, molti dei quali arrivati da WordPress. Siamo prima della 1.0: le nuove versioni escono spesso, ogni modifica passa dai test automatici prima del rilascio e gli aggiornamenti non rompono i siti né i contenuti.
> Licenza: **GPL-2.0-or-later** (come WordPress)

<p align="center"><img src="docs/images/cleitext-tour.gif" alt="Cleitext: l’account demo, la bacheca, pagine e articoli, l’editor e il sito pubblico" width="960" /></p>

## Provalo

- **Online, subito:** [demo.cleitext.com/cl-admin](https://demo.cleitext.com/cl-admin/), account `demo@cleitext.com`, password `cleitext-demo`. Tutto si azzera ogni ora.
- **Sul tuo computer, con Docker:** `git clone https://github.com/faghy/cleitext.git && cd cleitext && docker compose up`, poi apri http://localhost:8080/cl-admin/ ([dettagli](./docs/it/DOCKER.md)).
- **Su un server:** la [procedura guidata](./docs/it/DEPLOY.md), oppure il Cleitext Toolkit per Plesk.
- **Arrivi da WordPress?** Leggi [come si trasloca un sito](https://cleitext.com/it/da-wordpress): contenuti, media, utenti, menu e indirizzi.

## In sintesi

- **Stack**: TypeScript · Node.js 24 · NestJS (adapter Fastify) · Drizzle ORM · PostgreSQL
- **Admin**: React · Vite · Tailwind · shadcn/ui · TanStack
- **Editor**: **Gutenberg** (standalone) dietro un `EditorAdapter`, sostituibile in futuro. I contenuti sono salvati nel formato proprio **CXD**.
- **Sito pubblico**: temi in React SSR, senza JavaScript di default, con cache a tag
- **Estensibilità**: sistema a plugin sul modello di WordPress (hook, ciclo di vita attivazione/disinstallazione, upload e aggiornamenti automatici), con hook tipizzati e uno schema PostgreSQL dedicato per ogni plugin
- **Multi-sito**: un'unica installazione per più domini, isolati con il Row Level Security di PostgreSQL
- **Assistenti IA**: un server MCP permette di collegare ChatGPT e altri assistenti IA con OAuth e far costruire loro pagine e articoli con i blocchi dell'editor, oppure chiedere a Chriss, l'assistente di Cleitext, nella chat dell'admin con il fornitore di IA del sito
- **Privacy e GDPR** (plugin separato): banner dei cookie secondo le linee guida del Garante, con gli script bloccati fino al consenso e un registro dei consensi, pagine di privacy e cookie policy fatte di blocchi, e richieste di esportazione o cancellazione dei dati personali
- **Analytics** (plugin separato): Matomo, Google Analytics 4, Tag Manager, Meta Pixel, verifica di Search Console e Bing, con le regole privacy applicate da Privacy e GDPR
- **Catalogo**: plugin e temi ufficiali installati e aggiornati dall'admin (Plugin → Aggiungi nuovo), da un catalogo firmato con Ed25519 — [faghy/cleitext-catalog](https://github.com/faghy/cleitext-catalog)
- **Deploy**: Plesk (estensione Node.js)

## Plugin ufficiali

I plugin ufficiali sono in [`plugins/`](./plugins), ognuno con la sua guida (in italiano dove esiste). Si installano dall'admin (Plugin → Aggiungi nuovo).

### Contenuti e scrittura

- [Classic Editor](./plugins/classic-editor/README.md) — l'editor classico di WordPress (schede Visuale e Testo), con i contenuti sempre salvati come blocchi.
- [Convert Editors](./plugins/editor-convert/README.md) — sposta pagine e articoli tra l'editor a blocchi e i page builder, con un'anteprima.
- [Multilingual](./plugins/multilingual/README.md) — traduzioni di contenuti e tassonomie, indirizzi per lingua, hreflang e selettore della lingua.
- [Palinsest](./plugins/palinsest/README.it.md) — il calendario editoriale, con cadenze e slot di pubblicazione.
- [Piuma](./plugins/piuma/README.it.md) — alleggerisce le foto della libreria media, nuove ed esistenti.
- [Widgets](./plugins/widgets/README.md) — articoli recenti, commenti recenti, nuvola di tag, categorie e ricerca per pagine, sidebar e footer.

### Design e costruzione delle pagine

- [Fresco](./plugins/fresco/README.md) — page builder visuale con stili per dispositivo, colori e font globali.
- [Prisma](./plugins/prisma/README.md) — blocchi di design per l'editor a blocchi; converte i blocchi Spectra all'importazione.
- [Diorama](./plugins/diorama/README.it.md) — slider e sezioni hero veloci e accessibili.
- [Spazho](./plugins/spazho/README.it.md) — il tuo sito come un luogo da esplorare in 3D, con punti che aprono le tue pagine e il sito classico a un clic.
- [Catalog showcase](./plugins/showcase/README.md) — un blocco che mostra plugin e temi del catalogo Cleitext.
- [Maps](./plugins/maps/README.md) — un blocco Mappa da un link di Google Maps, OpenStreetMap, Bing, Apple Maps o uMap, o da un indirizzo.
- [Maintenance](./plugins/maintenance/README.md) — una pagina di manutenzione o "in arrivo" con qualsiasi tema.
- [Reklaim](./plugins/reklaim/README.md) — una barra di invito all'azione fissa in fondo allo schermo sui telefoni.

### SEO, privacy e statistiche

- [SEO](./plugins/seo/README.md) — titoli e descrizioni per la ricerca, indicizzazione, URL canonici, sitemap, card social e schema.org.
- [Vetta SEO](./plugins/vetta/README.md) — la SEO in un unico posto, con un punteggio di analisi dei contenuti, breadcrumb e robots.txt.
- [Privacy e GDPR](./plugins/privacy/README.md) — banner dei cookie con registro dei consensi (o iubenda, Cookiebot, CookieYes), pagine delle policy e richieste sui dati personali.
- [Analytics](./plugins/analytics/README.md) — Matomo, Google Analytics 4, Tag Manager, Meta Pixel, Google Ads e verifica dei motori di ricerca.

### Moduli, email e marketing

- [Forms](./plugins/forms/README.it.md) — un blocco modulo di contatto; i messaggi sono salvati e inviati per email.
- [Antispam](./plugins/antispam/README.it.md) — controlli antispam solo locali per commenti, registrazioni e moduli.
- [Captcha](./plugins/captcha/README.md) — Cloudflare Turnstile o Google reCAPTCHA su tutti i moduli del sito.
- [Zaphook](./plugins/zaphook/README.it.md) — invia i messaggi dei moduli a Zapier, Make, n8n o a qualsiasi webhook, con un registro delle consegne.
- [turboSMTP](./plugins/turbosmtp/README.it.md) — invia tutte le email del sito tramite turboSMTP.
- [NewLetter](./plugins/newletter/README.it.md) — moduli di iscrizione alla newsletter per Brevo, Mailchimp, MailerLite, Kit o ActiveCampaign.
- [Userlist](./plugins/userlist/README.it.md) — esporta gli utenti dei ruoli scelti come bozza email o file CSV.
- [Sportel](./plugins/sportel/README.it.md) — un assistente IA che risponde ai visitatori solo con le pagine, gli articoli e i prodotti del sito, con i link.
- [Click to Chat](./plugins/click-to-chat/README.md) — un pulsante e una finestra di chat WhatsApp su ogni pagina.
- [Share Buttons](./plugins/share-buttons/README.it.md) — pulsanti di condivisione per social network e fediverso, senza tracciamento.
- [Social Feed](./plugins/social-feed/README.it.md) — gli ultimi post di un account Instagram e di una Pagina Facebook, con le immagini conservate sul sito.
- [Disbigle](./plugins/disbigle/README.it.md) — annuncia i nuovi articoli nel fediverso e mostra le risposte come commenti.
- [Tandem](./plugins/tandem/README.it.md) — il tuo programma di affiliazione.
- [Dona](./plugins/dona/README.it.md) — un box per le donazioni (PayPal, Liberapay, Stripe, Ko-fi e altri).

### Negozio e prenotazioni

- [Cleishop](./plugins/shop/README.md) — vendi dal tuo sito: catalogo, carrello, checkout, ordini, spedizioni, tasse, coupon e pagamenti.
- [AvaTax](./plugins/shop-avatax/README.it.md) — add-on di Cleishop: imposte sulle vendite USA calcolate da Avalara AvaTax.
- [PDF Invoices](./plugins/shop-invoices/README.it.md) — add-on di Cleishop: fatture PDF numerate e documenti di trasporto.
- [Wishlist](./plugins/shop-wishlist/README.it.md) — add-on di Cleishop: i clienti salvano i prodotti per dopo.
- [WooCommerce Import](./plugins/shop-woo-import/README.it.md) — porta clienti e ordini di un negozio WooCommerce in Cleishop.
- [Store](./plugins/store/README.md) — il server delle licenze dei temi a pagamento del catalogo.
- [Agenda](./plugins/agenda/README.it.md) — appuntamenti online con calendario delle prenotazioni, promemoria e link per annullare o spostare.
- [DarCalend](./plugins/darcalend/README.it.md) — un calendario degli eventi: date, luoghi e organizzatori, la data in stile calendario, i prossimi eventi e la vista del mese; un'alternativa a The Events Calendar, di cui legge gli eventi negli import da WordPress.
- [Kross Booking](./plugins/kross-booking/README.md) — il widget di Kross Booking come blocco.

### Traslocare da WordPress

- [WordPress Importer](./plugins/wordpress-importer/README.md) — importa un export di WordPress, con i redirect dai vecchi indirizzi.
- [Layout Import](./plugins/layout-import/README.md) — trasforma layout a shortcode, Elementor e Fresco in blocchi nativi.
- [Shortcode Embeds](./plugins/shortcode-embeds/README.it.md) — trasforma gli shortcode `[fve]` e `[spreaker]` in embed all'importazione.

### Sicurezza e prestazioni

- [Accesso dinamico](./plugins/accesso-dinamico/README.it.md) — apre l'accesso all'admin solo dopo la visita a un indirizzo segreto.
- [Edge cache](./plugins/edge-cache/README.md) — pagine pubbliche in cache su Varnish o Cloudflare, svuotate per tag.

### Servizi di cleitext.com

Fanno funzionare i servizi di Cleitext e non sono pensati per altri siti:

- [AI Relay](./plugins/ai-relay/README.it.md) — Chriss base, l'IA gratuita di ogni sito Cleitext.
- [Push Relay](./plugins/push-relay/README.it.md) — le notifiche push dell'app di Cleitext.

**Esempio:** [Hi John](./plugins/hi-john/) — un verso di John Lennon nella bacheca, e il più piccolo esempio di plugin.

### Plugin a pagamento

Si acquistano su [cleitext.com](https://cleitext.com/it/plugin) con licenza annuale e si installano dall'admin come gli altri, dopo aver inserito la licenza. Il loro codice non è in questo repository.

- [Fresco Pro](https://cleitext.com/it/plugin/fresco-pro) — Theme Builder, popup, moduli, contenuti dinamici, loop, effetti di movimento e altri widget per Fresco.
- [Zenit Pro](https://cleitext.com/it/temi/zenit#pro) — testata fissa, mega menu, site builder, layout di blog e negozio per il tema Zenit.
- [Diorama Pro](https://cleitext.com/it/plugin/diorama-pro) — slider illimitati, caroselli, popup, timeline, parallasse e modelli premium per Diorama.
- [Multilingual Pro](https://cleitext.com/it/plugin/multilingual-pro) — tutte le lingue e tutti i siti, traduzione con DeepL e un dominio per lingua.
- [Vetta SEO Pro](https://cleitext.com/it/plugin/vetta-pro) — più parole chiave, SEO su categorie e tag, prodotti, JSON-LD personalizzato, attività locale, registro dei 404, IndexNow e llms.txt.
- [Reklaim Pro](https://cleitext.com/it/plugin/reklaim-pro) — più barre per pagina, lingua e data, anche su computer, con i clic per barra.
- [Spazho Pro](https://cleitext.com/it/plugin/spazho-pro) — di più per Spazho: un negozio e un albergo da esplorare, la pianta, i colori del tuo marchio e i pulsanti «Aggiungi al carrello» / «Prenota» sui punti.
- [Sportel Pro](https://cleitext.com/it/plugin/sportel-pro) — Sportel passa i visitatori al tuo modulo o a WhatsApp, dice lo stato degli ordini Cleishop e ti manda le domande a cui non ha saputo rispondere.
- [Campus](https://cleitext.com/it/plugin/campus) — campi personalizzati con costruttore visuale, ripetitori, contenuti flessibili, pagine di opzioni e importazione da ACF.
- [Setax](https://cleitext.com/it/plugin/setax) — filtri che incrociano tassonomie e luoghi, con una pagina per i motori di ricerca per ogni scelta.
- [Setax Map](https://cleitext.com/it/plugin/setax-map) — add-on di Setax: una mappa cliccabile dell'Italia per regioni, province e comuni.
- [Tell me more](https://cleitext.com/it/plugin/tell-me-more) — bozze di articoli per argomento dai canali YouTube, PeerTube, Vimeo e dai feed che segui.
- [Sigyl](https://cleitext.com/it/plugin/sigyl) — add-on di Cleishop: chiavi di licenza consegnate con l'ordine, attivazioni verificate con un'API firmata.
- [Gift cards](https://cleitext.com/it/plugin/gift-cards) — add-on di Cleishop: buoni regalo a importo fisso o libero, mandati via email, spesi in più ordini come mezzo di pagamento.
- [Drive](https://cleitext.com/it/plugin/drive) — la guida di un territorio (luoghi, locali, attrazioni, offerte), venduta insieme a [Drive Reviews](https://cleitext.com/it/plugin/drive) (recensioni dei visitatori con voto) e [Drive Maps](https://cleitext.com/it/plugin/drive) (mappe di tutti i punti della guida).

## Sviluppo

Requisiti: **Node.js 22+** e **pnpm 12** (`npm i -g pnpm@12`). Non serve installare PostgreSQL né usare container: un server PostgreSQL reale viene avviato dai binari embedded.

```bash
pnpm install
pnpm dev          # database locale + server e sito pubblico (http://localhost:3000) + admin (http://localhost:5173/cl-admin/)
```

Al primo avvio `pnpm dev` crea un database locale in `.cleitext-dev/`, scrive un file `.env` (vedi `.env.example`) e crea un sito **Development** che risponde su `localhost`. Accedi a http://localhost:5173/cl-admin/ con `admin@example.com` / `cleitext-admin` (solo per lo sviluppo locale). Le email vengono stampate nel log del server.

| Comando                                       | Cosa fa                                                                                                                                                                                                                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                    | Avvia database locale, server e admin con ricaricamento automatico                                                                                                                                                                                                             |
| `pnpm db:dev`                                 | Avvia solo il database locale (con le migrazioni applicate)                                                                                                                                                                                                                    |
| `pnpm test`                                   | Esegue tutti i test, ogni suite su un PostgreSQL embedded nuovo                                                                                                                                                                                                                |
| `pnpm e2e`                                    | Test nel browser dell'admin, dell'editor Gutenberg, dei plugin e del sito pubblico (Playwright; avvia `pnpm dev` se serve)                                                                                                                                                     |
| `pnpm build` / `pnpm typecheck` / `pnpm lint` | Build, controllo dei tipi, lint                                                                                                                                                                                                                                                |
| `pnpm db:generate`                            | Genera una migrazione dopo una modifica allo schema in `packages/db/src/schema`                                                                                                                                                                                                |
| `pnpm cleitext <comando>`                     | CLI: `install`, `migrate`, `site:create`, `site:list`, `site:update`, `site:archive`, `site:domain:add`, `site:locale:add`, `site:maintenance`, `user:create`, `user:reset-password`, `plugin:build`, `plugin:install`, `plugin:list`, `plugin:deactivate`, `plugin:uninstall` |

## Documentazione

| Documento                                                                             | Contenuto                                                                                             |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [`docs/it/ARCHITETTURA.md`](./docs/it/ARCHITETTURA.md) ([EN](./docs/ARCHITECTURE.md)) | Principi, stack, modello dati (DDL), multi-sito, editor, plugin, temi, sicurezza, deploy, ADR, rischi |
| [`docs/it/SPECIFICHE.md`](./docs/it/SPECIFICHE.md) ([EN](./docs/SPECIFICATIONS.md))   | Requisiti funzionali e non funzionali, API REST, SDK dei plugin, hook, formato CXD, CLI, roadmap      |
| [`docs/it/PLUGIN.md`](./docs/it/PLUGIN.md) ([EN](./docs/PLUGINS.md))                  | Sviluppare plugin: manifest, hook, tipi di contenuto, blocchi, route, tabelle proprie, pagine admin   |
| [`docs/it/TEMI.md`](./docs/it/TEMI.md) ([EN](./docs/THEMES.md))                       | Sviluppare temi: template, impostazioni, aree di blocchi, stili dell'editor                           |
| [`docs/it/FRESCO.md`](./docs/it/FRESCO.md) ([EN](./docs/FRESCO.md))                   | Fresco e Fresco Pro: page builder visuale, Theme Builder, moduli, loop, popup                         |
| [`docs/it/DEPLOY.md`](./docs/it/DEPLOY.md) ([EN](./docs/DEPLOYMENT.md))               | Installazione e aggiornamento su server (Plesk, nginx), backup                                        |
| [`docs/it/MCP.md`](./docs/it/MCP.md) ([EN](./docs/MCP.md))                            | Assistenti IA: collegarli con MCP e OAuth, i loro strumenti                                           |
| [`docs/it/PRIVACY.md`](./docs/it/PRIVACY.md) ([EN](./docs/PRIVACY.md))                | Plugin Privacy e GDPR: banner dei cookie, registro consensi, policy, richieste sui dati personali     |
| [`docs/it/ANALYTICS.md`](./docs/it/ANALYTICS.md) ([EN](./docs/ANALYTICS.md))          | Plugin Analytics: Matomo, Google Analytics, Tag Manager, Meta Pixel, motori di ricerca                |
| [`docs/it/ASVS.md`](./docs/it/ASVS.md) ([EN](./docs/ASVS.md))                         | Checklist di sicurezza OWASP ASVS e punti aperti; segnalazioni in [`SECURITY.md`](./SECURITY.md)      |

## Il principio chiave

> **WordPress come modello, non come codice. Gutenberg come editor, ma sostituibile.**

Chi viene da WordPress ritrova concetti, admin, editor a blocchi, temi e plugin. Il codice però è interamente nostro (TypeScript + PostgreSQL). Gutenberg è usato come libreria dietro un adattatore: i contenuti sono salvati in un formato proprio (CXD) e l'HTML pubblico lo genera Cleitext. Un domani si può passare a un altro editor scrivendo un nuovo adattatore, **senza migrare i dati**.

## Origine

Cleitext nasce come successore di **Cleito CMS**, un CMS privato in PHP + PostgreSQL. Ne eredita le idee che hanno funzionato (multi-sito con `site_id`, testi per lingua, menu ad albero), e il plugin `cleito-import` ne migra i contenuti.

## Licenza

Cleitext è software libero, rilasciato con licenza [GNU General Public License v2.0 o successiva](./LICENSE).

Copyright (C) 2026 Serafino Christian.
