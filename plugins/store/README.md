# Store

The official Cleitext plugin that runs the **license server of paid themes and plugins** (RF-CAT-03). It is meant for the site that sells them, such as cleitext.com, and is not in the base package. Install it from **Plugins → Upload Plugin** with `cleitext-plugin-store-<version>.zip` from the Releases page.

## What the buyer gets

- A **license key** by email: 25 characters, for example `7KQ2M-XV9RT-4HZC8-PDA3W-NEJB5`. The last character is a check character, so Cleitext spots a mistyped key before asking the server.
- The key is valid for a number of **sites** (1, 5… or no limit) and includes **updates** for some months, 12 by default.
- On each site, **Appearance → Themes → Enter license key** (or **Plugins**, for a paid plugin) activates the key once, for that site. The theme or plugin can then be activated, and its updates come from the catalog.
- The **demo**: the theme can be installed without a license and tried with **Live Preview** on the site's own pages. It cannot be activated without a license.
- After the updates end, the theme keeps working. Only new versions ask for a **renewal**. A refunded order revokes the license: sites keep the theme, but they get no more downloads.

## How it works

- Cleitext sites call the plugin at `https://<shop>/api/v1/ext/store/v1/…`. This address goes in `paid.licenseServer` in the catalog and in the theme's `theme.json`. The calls are:
  - `activate`: activates a key for a site and returns an activation token;
  - `deactivate`: frees the site's seat;
  - `status`: refreshes what the license includes;
  - `download-token`: returns a download address valid for 5 minutes.
- These routes accept calls from other servers (plugin API 1.10, `webhook: true`) and limit how many requests come from one address.
- **Keys** are found by their SHA-256, with their last 5 characters to find them in the admin. Activation tokens are stored as SHA-256 too. The full key is shown once in the admin, when the license is created, and emailed to the buyer. Since 1.4.0 it is also kept encrypted (AES-256-GCM, with a secret of the store kept encrypted by Cleitext), so the customer portal can show it again; licenses made before 1.4.0 show only their last characters there.
- **Packages** stay in the releases of a private GitHub repository: tag `theme-<slug>-<version>`, asset `cleitext-theme-<slug>-<version>.zip`. The catalog build puts them there. A download address is signed (HMAC) for one theme, one version and one license. It is checked by the store, which then redirects to GitHub's own short-lived address.
- A version **published after** the end of the license's updates is refused with _renew to update_. The release date on GitHub decides.
- **Lemon Squeezy** (merchant of record: they handle EU VAT and invoices) calls `…/v1/webhooks/lemonsqueezy`. Its signature (`X-Signature`, HMAC-SHA256 of the body) is checked.
  - `order_created`: creates the license and emails the key. A retried webhook creates nothing new.
  - A renewal variant extends the updates of the license named in the checkout's custom data.
  - `order_refunded`: revokes the license.

- **Licenses billed outside the store** (1.10): for an agency's sites whose customer gets one invoice from the hosting provider, with the domain and the hosting. When you create the license, fill in «Billed by» (e.g. DNS Bazaar), the customer and the end date, e.g. the domain's expiry. Nobody pays these licenses in the store, and the customer gets no email.
  - The reminders 30 and 7 days before the end go to the addresses in Settings → Store, «Reminders of licenses billed outside the store». They say what to invoice and to whom, with no payment link.
  - The «To invoice» box in the admin lists them. Once invoiced, «Invoiced, renew» adds 12 months.
  - The customer portal shows no renewal link for them.

## Setup

1. **Settings → Store**: the private repository (`owner/name`).
2. **Store → Setup**:
   - the GitHub token, a fine-grained token with _Contents: read_ on that repository;
   - the Lemon Squeezy signing secret.

   Both are kept encrypted.

3. **Products**: one per paid theme, with the theme's slug, the months of updates, whether the demo is offered, and the renewal checkout address.
4. **Lemon Squeezy variants**: the id of each variant, with what it sells: a new license for some sites, or a renewal.
5. In Lemon Squeezy, add a webhook to the address shown in **Setup**, with the events `order_created` and `order_refunded` and the same signing secret.
6. Point the renewal product's checkout at **Products → Renewal checkout**. The store adds `checkout[custom][license]=<id>` to it, so the renewal finds its license.

**Products** can also be **bundles** and have a list price; see [Agency licenses](#agency-licenses-bundles).

**Store** also makes licenses by hand (gifts, tests, sales elsewhere). It lists and searches licenses by email, last characters of the key or order, and can extend, revoke or restore them. It shows each license's sites and frees a seat, and lists the latest downloads, demos included.

## Agency licenses (bundles)

A **bundle** is a product whose licenses are valid for other products: one key for several themes and plugins, with one number of sites and one renewal.

- In **Products**, tick _Bundle_ and choose what it covers: **every paid product** (now and later; products ticked _Free_, such as the Toolkit for Plesk, and other bundles are never covered) or a list of products. Bundles never cover bundles.
- Sell it like any product: a Lemon Squeezy variant pointing at the bundle, or a license by hand. The months of updates and the renewal checkout are the bundle's.
- On each site the key is entered for each product, as usual (**Appearance → Themes** or **Plugins**). The site sends the key, the product's slug and its address; the store accepts the key for every product the bundle covers.
- **Seats are sites**: a site using three products of the bundle takes one seat. Each product still gets its own activation, and the seat is free when the site has deactivated all of them (or when it is freed in the admin or the portal).
- Downloads and updates of every covered product follow the bundle's updates.
- Existing licenses do not change. Nothing changes on the sites either: the protocol is the same, so every version of Cleitext that takes license keys accepts bundle keys.

## Customer portal

Customers and agencies find their licenses at **`https://<shop>/my-licenses`** (also behind a language prefix, such as `/it/my-licenses`, in English and Italian). There is no password or account:

1. They give the email address of their licenses. If licenses are linked to it, as the buyer's or as the managing agency's, the store emails a sign-in link. The page answers the same for any address, so nobody learns who has licenses. Requests are limited per IP address and per email address.
2. The link works once, for 20 minutes. Opening it shows a **Continue** button, so mail scanners that follow links do not use it up. Continuing signs in this browser for 7 days (cookie `store_portal`, HTTP-only; the session is stored as SHA-256 and deleted by **Sign out**).
3. They see each license: the product or bundle and what it covers, the key masked with **Show key**, the sites in use and allowed, the end of the updates with **Renew**, the sites using it (products, last contact) with **Free this seat**, and links to **download the latest version** of each product they may install (the highest version released before their updates end). Invoices stay with Lemon Squeezy, which emails them; the page links to the buyer's orders.

The portal pages are not cached (`cache-control: private, no-store`); a proxy cache in front of the shop must pass `/my-licenses` and requests with the `store_portal` cookie.

## Agencies and partners

- A license has a **customer** (`email`, the end client) and, optionally, an **agency** that manages it (`owner_email`). The agency manages it in the portal (key, freeing seats, downloads); the customer sees it, with its sites and downloads, but cannot show the key or free seats. Without an agency the customer manages it. **Customer and agency** in the license list changes them.
- **Store → Partners** keeps agencies and resellers: name, email (their portal account), **discount** on list prices, a **checkout code** and the **Lemon Squeezy discount code**. It shows, for each partner, its licenses (managed or bought), the sites in use and the amounts recorded. This is record keeping: no payment is processed here.
- **Licenses by hand** for a partner (as agency, or as customer) record the list price (the product's, unless given), the partner's discount and the discounted price.
- **Lemon Squeezy**: create a discount code for each partner in Lemon Squeezy (it applies the discount and handles VAT and invoices) and note it in the partner. Partner checkout links carry `checkout[custom][partner]=<code>` (the partner's checkout code): the license of such an order is managed by the partner, and the store records the order's subtotal, discount and price.

## Installations

**Store → Installations** is the registry of what Cleitext sites run. Each visited site reports it about once a day to `…/api/v1/ext/store/v1/report`: the version of Cleitext, its theme and the plugins installed on its server, with their versions and whether they are active.

Since 1.8.0 the page opens with the **summary**: sites, internal, external and to check, servers (by the name or address the reports come from), **Plesk servers with the Toolkit** (from the Toolkit's licenses, see below) and Cleitext versions. Every number is a link to the sites behind it, on a page of its own (`?show=…`, so the browser's Back returns to the summary). Lists show the domains only: a click opens a site's details (reason, versions, active plugins, server, last report) and the buttons to mark it or forget it. Below the summary, **Themes and plugins** counts the sites using each one and those that only have it installed; the name and each number open the sites. The anonymous statistics sent by the Toolkit (only the servers that turned them on) come last.

Reports from development and test addresses (`localhost`, `.test`, `.local`, private networks) are ignored. Sites can turn reporting off in **Settings → General**; a site not heard from for 180 days is deleted from the registry. **Forget** removes a site until its next report.

### Internal and external installations

Since 1.6.0 each installation is **internal** (on our own servers and domains) or **external** (every other one). **Settings → Store → Our domains and servers (hosting)** holds the list, one pattern per line:

- `*.2clic.it`: every name under 2clic.it (server1.2clic.it, a staging subdomain…), not 2clic.it itself;
- `sitoup.it`: that name only;
- `203.0.113.7` or `203.0.113.0/24`: the address (or network) of a server.

The default list is `*.2clic.it`, `2clic.it`, `*.sitoup.it`, `sitoup.it`, `*.dnsbazar.com`, `dnsbazar.com`; lines starting with `#` are comments. An installation is internal when:

1. its site's host matches a name of the list;
2. or the **server** it reports from matches: Cleitext's report names no server, so the store keeps the address the report comes from and its reverse DNS name (e.g. `server1.2clic.it`, when the server's PTR record says so), and matches the name against the names of the list and the address against the addresses;
3. or another site of the same Cleitext **installation** (same install id: one server) is internal by 1 or 2;
4. or (1.8.0) another site of the same **domain** is internal: `staging.example.it` and `prova.example.it` when `example.it` is, or the other way round.

A site can also be **marked internal or external by hand** in its card (**By site**); the mark stays across reports until **Back to the list** (or **Forget**). The overview counts internal and external sites, the **Installations** filter (All / Internal / External) narrows everything, and each site has its badge. In **Store → Licenses**, each license shows whether its sites are internal or external, and **Sites** shows it for each activation (by the registry, or by the site's host when it has not reported). The admin API takes `GET …/admin/installs?scope=internal|external` and `PUT …/admin/installs/internal` with `{ origin, internal: true | false | null }`.

**Public count (1.7.0).** `GET …/api/v1/ext/store/v1/stats` answers anyone with totals only, no address: `{ "day": 12, "month": 40, "updatedAt": "…" }`, the external sites (not internal, not unknown) that reported in the last 24 hours and the last 30 days, counted at most every 10 minutes. It is meant for a line such as «installed on N sites» on the project's site.

**Sites in production (1.8.2).** The count also has `sites`: every site in production that reported in the last 30 days, ours included (the sites run for clients are real sites), without copies for tests, staging and demos (addresses starting with `nuovo.`, `new.`, `staging.`, `test`, `dev.`, `demo.`, `tema.` and the like, or with `test` as a word). This is the number for «installed on N sites».

**Licenses for other plugins (1.9).** Other plugins of the same site ask the service `store.licenses` whether a site holds a valid license of a product: `active(siteId, productSlug, origin)` is true when the site's origin has an activation of that product that is not deactivated, under a license that is not revoked and whose year is not over. AI Relay uses it for the bigger visitors' allowance of Sportel Pro.

**Addresses that follow the site (1.8.1).** From core 0.136 a site sends its address with every license check and update download. When it differs from the activation's, the activation takes the new one: a site moved from `nuovo.example.it` to `example.it` shows its live domain, keeps its seat and is judged internal or external by it. Only public addresses count (never localhost, private networks or test names); sites with an older core send none and keep the address they were activated from.

## The owner's license, moving and merging licenses (1.8.0)

The owner's license unlocks every theme and plugin, on any number of sites, with updates and no end: a license of the product `owner`, a bundle of every product (`PUT …/admin/products/owner` with `{ "name": "Owner", "bundle": true, "covers": "all" }`, never sold), made with 0 sites (no limit) and 0 months (no end). In **Store → Licenses** the licenses are grouped by customer email, the owner's first, with the revoked ones hidden until **Show the revoked licenses**. Each license shows its seats taken (our own sites and test copies take none) and the sites it is active on.

- **Merge into the owner's license** (`POST …/admin/licenses/:id/merge` with `{ "to": "<license id>" }`) moves every site of a license made by hand, with no order, to the other one, then deletes it. The sites keep working: their activation stays, on the other license.
- `POST …/admin/licenses/:id/move` with `{ "to": "<license id>", "activationIds"?: [...] }` moves some sites (or all) to another license covering their products, within its seats, and keeps both.

**Plesk servers with the Toolkit.** `GET …/admin/toolkit-servers` lists the active activations of `cleitext-toolkit`: one per Plesk server, with the email of the license.

## Linking a license to a Cleishop order

A license made by hand (sold and billed outside the shop) can be linked afterwards to its **Cleishop order**, so the order is on record in the shop **without a new key, without an email and without an invoice**. In **Store → Licenses**, a license made by hand has **Link to a Cleishop order**:

- **Make the order in Cleishop from this license** (recommended): the store imports the order through Cleishop's `shop` service, as the WooCommerce import does: status _completed_, the license's email, the billing name, company, VAT number and tax code given, the total (the license's price when empty) and the tax in it, the date (the license's when empty), a note naming the license. An imported order sends **no email**, moves **no stock**, takes **no payment** and fires **no status change**, so PDF Invoices makes **no invoice** for it. Making it again finds the same order (one per license).
- Or give an **existing order**: its number (`123`, `#123`) or the address of its page (`…/orders?order=<id>`). By id, or by number for an imported order, it is linked at once. A number of an order that is not imported waits (_waiting for Cleishop order 123_) and is linked when that order next changes status, if its email is the license's (or its agency's); otherwise the link is refused and the order is handled as usual. A waiting link can be cancelled; it is dropped after 60 days.

Linking gives the license the order's line (`source` cleishop, `orderRef` `<orderId>:<itemId>`, the same reference a license sold by Cleishop has) and marks that line as handled. When the order is then paid or completed (again), the store finds its license and makes no other, sends no key. If the order is **refunded or cancelled**, the linked license is **revoked**, as any license sold by the shop. Only licenses made by hand can be linked; an order that already made its license is refused (revoke one of the two). The license keeps a record of the link (and of its earlier source).

The admin API: `POST …/admin/licenses/<id>/cleishop-order` with `{ "order": "123" }` or `{ "create": { "firstName", "lastName", "company", "vatNumber", "taxCode", "country", "total", "tax", "date", "number" } }`; `DELETE …/admin/order-links/<id>` cancels a waiting link.

**Recommended procedure** for an order to enter after the license:

1. Do not place the order through the checkout, nor change an order to _processing_ or _completed_ from Cleishop **before** linking it: that sells a license and emails a key (and PDF Invoices makes an invoice on those statuses).
2. In **Store → Licenses**, find the license, **Link to a Cleishop order** → **Make the order in Cleishop from this license**, give the customer's data and the amount, **Make and link the order**.
3. Check it in **Cleishop → Orders** (completed, with the store's note). Its documents show **Create the invoice**: do not click it, the invoice was made by hand. PDF Invoices has no setting to skip one order: an order changing to one of its statuses later gets an invoice.

## Public downloads

**Store → Public downloads** publishes free files of a product, such as the Cleitext Toolkit for Plesk. Choose the product, give the version (`0.6.0-1`) and upload the `.zip`.

- Anyone can download it at `https://<shop>/downloads/<product>/<file>.zip`. The store counts the downloads; nothing about the visitor is kept.
- `https://<shop>/downloads/<product>/latest.json` describes the **highest** version, not the last upload: `slug`, `name`, `version`, `file`, `url`, `size`, `sha256`, `publishedAt`. The Toolkit reads it to offer its own updates.
- A published version never changes: uploading the same version or file name again is refused. Delete it first.
- Only zip archives are accepted, with names of `a-z`, `0-9`, `.`, `-` and `_`. The SHA-256 is computed by the store and shown in the list.

## Server reports (Plesk Toolkit)

The Cleitext Toolkit for Plesk can send anonymous statistics, if its administrator turns them on (they are off by default). Once a day it calls `…/api/v1/ext/store/v1/server-report` with:

- the product (`cleitext-toolkit`) and its version;
- the panel and its version (`plesk`, `18.0.81`);
- the number of Cleitext installations the Toolkit manages;
- `server`, a SHA-256 hash of a random id made for this purpose. It cannot be linked to a license or a host name.

Nothing else is kept: no domain, address or IP. Turning the statistics off sends `{ product, server, forget: true }`, which deletes the server's row. Rows not heard from for 180 days are deleted. Reports are limited per address and checked field by field; the product must exist in **Products**.

**Store → Installations** shows them in **Plesk servers (Cleitext Toolkit)**: the number of servers and installations, by Toolkit version and by Plesk version.

## Renewals with the same product (1.6.1)

A Cleishop product sold new also renews: bought again with the license as the cart line's `ref` (the renewal link adds it), it extends that license by the product's months instead of making a new one. The renewal link (reminders, the customer portal, sites whose updates ended) points to the product of the license's own plan: e.g. the 10-site product for a 10-site license. Set the product's renewal address to Cleishop's cart link, `https://<site>/cart/add?product=<Cleishop product id>`. Separate renewal products still work as before and are preferred when they exist.

## In italiano (1.6.0)

**Siti interni ed esterni.** I siti sui nostri domini e server sono _interni_, gli altri _esterni_. L'elenco è in **Impostazioni → Store → I nostri domini e server (hosting)**, uno per riga: `*.2clic.it` (tutti i nomi sotto 2clic.it), `sitoup.it` (solo quel nome), `server*` (i nomi che iniziano così, per i server che mandano un nome corto) o `203.0.113.7` / `203.0.113.0/24` (l'indirizzo di un server). Di serie: `*.2clic.it`, `2clic.it`, `*.sitoup.it`, `sitoup.it`, `*.dnsbazar.com`, `dnsbazar.com`. Un sito è interno se corrisponde il suo dominio, o il server da cui arriva il resoconto (Cleitext non manda il nome del server: lo Store tiene l'indirizzo da cui arriva il resoconto e il suo nome DNS inverso, es. `server1.2clic.it`), o se un altro sito della stessa installazione di Cleitext (stesso install id) è interno. Finché un sito non ha mandato un resoconto con lo Store 1.6 il suo server non è noto: dalla 1.6.2 risulta **da verificare**, non esterno. Ogni sito si può anche **segnare a mano** come interno o esterno. **Store → Installazioni** conta i siti interni, esterni e da verificare, ha il filtro _Tutti / Interni / Esterni / Da verificare_ e un'etichetta su ogni sito; le licenze mostrano se i loro siti sono interni o esterni.

**Siti che non occupano posti (1.6.3).** I posti di una licenza contano solo i siti veri dei clienti. Non occupano posti: i **siti interni** (vedi sopra); gli indirizzi locali (`localhost`, `127.0.0.1`, `.test`, `.local`, `.localhost`); le **copie di prova** `staging.`, `stage.`, `dev.`, `test.` di un sito che usa la stessa licenza (es. `staging.esempio.it` accanto a `esempio.it` o `www.esempio.it`), al massimo 2 per licenza. Così una licenza da 1 sito attivata prima su `staging.esempio.it` si attiva anche su `esempio.it`, e da quel momento lo staging non conta più. Uno staging da solo, o di un altro dominio, occupa un posto come gli altri siti. Nell'area clienti questi siti hanno l'etichetta «copia di prova» o «sui nostri server».

**Collegare una licenza a un ordine Cleishop.** Per una licenza fatta a mano (venduta e fatturata fuori dal negozio), **Store → Licenze → Collega a un ordine Cleishop**:

- **Crea l'ordine in Cleishop da questa licenza** (consigliato): lo store importa l'ordine in Cleishop come _completato_, con email della licenza, nome, azienda, partita IVA, codice fiscale, totale (vuoto: il prezzo della licenza), IVA e data (vuota: quella della licenza). Un ordine importato **non manda email**, non muove il magazzino, non incassa e non cambia stato, quindi PDF Invoices **non fa la fattura**. Ripetere l'operazione ritrova lo stesso ordine.
- Oppure un **ordine esistente**: il numero (`123`) o l'indirizzo della sua pagina (`…/orders?order=<id>`). Con l'id, o con il numero di un ordine importato, il collegamento è immediato; il numero di un ordine non importato resta _in attesa_ e si collega al prossimo cambio di stato dell'ordine, se la sua email è quella della licenza (o dell'agenzia).

Dopo il collegamento la licenza prende la riga dell'ordine: quando l'ordine viene pagato o completato lo store trova la licenza e **non ne crea un'altra, né manda la chiave**. Se l'ordine viene rimborsato o annullato la licenza viene revocata. Non va fatto l'ordine dalla cassa né messo _in lavorazione_ o _completato_ prima del collegamento (creerebbe una licenza e una fattura); nella pagina dell'ordine non cliccare **Crea la fattura**. PDF Invoices non ha un modo per escludere un singolo ordine.

**Indirizzi che seguono il sito (1.8.1).** Dal core 0.136 un sito manda il suo indirizzo a ogni controllo della licenza e a ogni download di un aggiornamento. Se è diverso da quello dell'attivazione, l'attivazione prende quello nuovo: un sito passato da `nuovo.esempio.it` a `esempio.it` mostra il dominio vero, tiene il suo posto e viene giudicato interno o esterno in base a quello. Contano solo gli indirizzi pubblici (mai localhost, reti private o nomi di prova); i siti con un core più vecchio non lo mandano e tengono l'indirizzo dell'attivazione.

**Installazioni e licenze (1.8.0).** **Store → Installazioni** apre con il riepilogo: siti, interni, esterni, da verificare, server, server Plesk con il Toolkit (dalle sue licenze) e versioni di Cleitext. Ogni numero porta ai siti che conta, in una pagina a sé; gli elenchi mostrano solo i domini e un clic apre i dettagli. Un sito è interno anche quando lo è un altro sito dello stesso dominio (`staging.esempio.it` accanto a `esempio.it`). In **Store → Licenze** le licenze sono raggruppate per cliente, con prima la **licenza proprietario**: il prodotto `owner`, un pacchetto di tutti i prodotti, senza limite di siti e senza scadenza. **Unisci nella licenza proprietario** sposta i siti di una licenza fatta a mano (senza ordine) nella licenza proprietario e la cancella: i siti continuano a funzionare. Il Lemon Squeezy e i download pubblici sono in fondo alla pagina.

## Permissions

`routes:admin` (the license server, the webhook and the admin API), `routes:public` (public downloads and the customer portal), `settings:own` (settings and encrypted secrets) and `mail:send` (the keys and the portal's sign-in links). The capability `manage_store` goes to administrators.

### Rinnovi con lo stesso prodotto (1.6.1)

Un prodotto Cleishop venduto come nuovo rinnova anche: ricomprato con la licenza come `ref` della riga del carrello (il link di rinnovo la aggiunge), prolunga quella licenza dei mesi del prodotto invece di crearne una nuova. Il link di rinnovo (promemoria, portale del cliente, siti con gli aggiornamenti scaduti) porta al prodotto del piano della licenza: per esempio quello da 10 siti per una licenza da 10 siti. Come indirizzo di rinnovo del prodotto usa il link del carrello di Cleishop, `https://<sito>/cart/add?product=<id del prodotto Cleishop>`. I prodotti di rinnovo separati funzionano come prima e, se ci sono, hanno la precedenza.
