# Installare Cleitext su Plesk

> 🇬🇧 Versione di riferimento in inglese: [docs/DEPLOYMENT.md](../DEPLOYMENT.md). Questa traduzione è secondaria e può essere meno aggiornata.

Questa guida installa Cleitext su un server gestito con Plesk, usando l'estensione **Node.js** di Plesk (Phusion Passenger). Il server riceve solo i file compilati: scaricali dalla pagina Releases, oppure compilali tu (§3).

## Installazione rapida: la procedura guidata

Il modo più semplice, come con WordPress: niente da compilare, nessun file di configurazione da scrivere.

1. **Scarica** `cleitext-<versione>.zip` dalla pagina [Releases](https://github.com/faghy/cleitext/releases). È compilato per Linux x64.
2. **Il database**: la procedura può crearlo da sola con utente e password dell'amministratore di PostgreSQL (Plesk: **Strumenti e impostazioni → Server di database → PostgreSQL**). Oppure crealo tu in Plesk (**Database → Aggiungi database**, tipo PostgreSQL, con un utente) e annota nome del database, utente e password.
3. **Carica lo zip** nella cartella del dominio (**File**, poi **Estrai file**): crea la cartella `cleitext`. La versione è solo nel nome dello zip, mai in quello della cartella.
4. **Configura Node.js** (**Siti web e domini → Node.js**) come al §6: radice dell'applicazione `/cleitext`, radice dei documenti `/cleitext/public`, file di avvio `app.js`, Node.js 22 o 24, modalità production. In **Impostazioni di hosting** fai puntare anche la radice dei documenti a `cleitext/public` e attiva **SSL/TLS** (Let's Encrypt). Poi **Abilita Node.js**.
5. **Apri il sito.** La procedura parte da `/install`:
   1. **Benvenuto**: cosa ti serve, poi **Inizia**.
   2. **Requisiti**: Node.js, cartelle scrivibili, `pg_dump` per i backup, HTTPS.
   3. **Database**, in uno dei due modi:
      - **Crealo ora** (predefinito): inserisci il nome del database e l'amministratore di PostgreSQL. La procedura crea l'utente proprietario (con il permesso di creare ruoli) e il database; l'amministratore serve solo in quel momento e non viene salvato.
      - **Esiste già**: inserisci il nome del database e il suo utente, che diventa il proprietario. Se non può creare ruoli, la pagina mostra il comando da eseguire una volta come root, per esempio:
        ```bash
        sudo -u postgres psql -c 'ALTER ROLE "example_user" CREATEROLE;'
        ```

      In entrambi i casi la procedura crea poi l'utente dell'applicazione, genera i segreti e scrive `cleitext-shared/.env` (permessi 600, accanto alla cartella `cleitext`), con le cartelle `media`, `plugins`, `themes` e `backups`.

   4. **Sito e amministratore**: nome del sito, dominio, lingua, email e password del super amministratore.
6. **Accedi** da `/cl-admin/`. I plugin ufficiali SEO e Moduli sono installati ma non attivi; Hi John è attivo, nella bacheca.

**Installa subito dopo aver abilitato Node.js**: finché la procedura non è completata, chi apre il sito per primo può completarla con un suo database e un suo amministratore. Per chiedere anche un codice di setup, imposta `CLEITEXT_SETUP_TOKEN=true` nelle variabili d'ambiente dell'applicazione Node.js prima di abilitarla: la procedura chiede allora il codice scritto nei **Log** del dominio e in `cleitext/tmp/setup-token`.

**Email**: come fa WordPress, le email (inviti, reimpostazione della password, moduli) partono senza impostazioni dal sendmail del server (Postfix su Plesk), da `no-reply@` il dominio del sito con il nome del sito. Un sito può usare un suo server SMTP (**Impostazioni → Email**), e `MAIL_URL`/`MAIL_FROM` in `cleitext-shared/.env` (§5) lo cambiano per tutto il server. Senza sendmail le email vengono solo scritte nel log: lo dicono la bacheca e `cleitext doctor`.

**Plugin e temi dal catalogo.** I super admin installano i plugin ufficiali (Multilingua, Privacy e GDPR, Analytics…) e i temi (Canvas, Pulsar…) da **Plugin → Aggiungi nuovo** e **Aspetto → Temi → Aggiungi nuovo tema**, e li aggiornano da lì o da **Aggiornamenti**. Il [catalogo di Cleitext](https://github.com/faghy/cleitext-catalog) è un indice firmato con Ed25519; ogni pacchetto viene verificato con il suo SHA-256 prima dell'installazione. `CATALOG_URL` (vuoto: spento) e `CATALOG_PUBLIC_KEY` cambiano da dove arriva.

**Multilingua**, **Privacy e GDPR** e **Analytics** non sono nel pacchetto base: installali dal catalogo, oppure scarica `cleitext-plugin-multilingual-<versione>.zip`, `cleitext-plugin-privacy-<versione>.zip` o `cleitext-plugin-analytics-<versione>.zip` dalla stessa pagina Releases e caricalo da **Plugin → Carica plugin** (vedi [PRIVACY.md](./PRIVACY.md) per il banner dei cookie e le policy).

Il resto della guida descrive l'installazione manuale e gli aggiornamenti (§8).

## 1. Requisiti

| Cosa                           | Versione / note                                                                |
| ------------------------------ | ------------------------------------------------------------------------------ |
| Plesk                          | Obsidian o successiva, con l'estensione **Node.js**                            |
| Node.js                        | 22.12 o successiva (consigliata la 24 LTS), installata dall'estensione Node.js |
| PostgreSQL                     | 16 o successiva, sullo stesso server o raggiungibile da esso                   |
| Strumenti client di PostgreSQL | `pg_dump` e `pg_restore` della stessa versione principale, per i backup        |
| Accesso SSH                    | per l'utente di sistema del dominio, con una chiave                            |

## 2. Database

Crea il database da Plesk (**Databases → Add Database**, tipo PostgreSQL) e **due utenti** su di esso:

- il **proprietario** (per esempio `cleitext_owner`), usato per le migrazioni e i comandi di amministrazione;
- l'utente dell'**applicazione** (per esempio `cleitext_app`), usato dal server in esecuzione. Non deve essere proprietario di nessuna tabella, perché la Row Level Security, che tiene separati i siti, non si applica al proprietario di una tabella.

Il proprietario deve poter creare ruoli: ogni plugin riceve un proprio ruolo PostgreSQL, che può raggiungere solo le tabelle del plugin. Plesk non offre questa opzione, quindi, come root sul server del database:

```bash
sudo -u postgres psql -c 'ALTER ROLE "cleitext_owner" CREATEROLE;'
```

Da PostgreSQL 16, `CREATEROLE` dà potere solo sui ruoli creati dal proprietario stesso.

## 3. Compilare la release

Sul tuo computer, in una copia locale del repository:

```bash
pnpm install
pnpm release        # → release/cleitext-<version>.tar.gz and .zip; inside, the folder is always cleitext/
```

L'archivio contiene:

- `app.js` (file di avvio) e `bin/cleitext` (lo strumento da riga di comando);
- il server e la CLI, con le dipendenze di produzione;
- l'amministrazione compilata, i plugin ufficiali in `plugins/` e le cartelle vuote `public/` e `tmp/` per Passenger.

I moduli nativi (`sharp`, `argon2`) vengono compilati per la piattaforma su cui esegui `pnpm release`. Compila su Linux x64 se il server è Linux x64, per esempio in CI.

## 4. Cartelle sul server

```
/var/www/vhosts/example.com/
├─ cleitext/                 → symbolic link to the current release
├─ releases/
│  └─ cleitext-0.5.0/        one folder per release (the previous ones allow a quick rollback)
└─ cleitext-shared/
   ├─ .env                   settings and secrets (outside the document root)
   ├─ media/                 uploads
   ├─ plugins/               installed plugins
   └─ backups/
```

Carica e scompatta la release:

```bash
scp release/cleitext-0.5.0.tar.gz user@example.com:releases/
ssh user@example.com
cd releases && mkdir cleitext-0.5.0 && tar -xzf cleitext-0.5.0.tar.gz -C cleitext-0.5.0 --strip-components=1 && rm cleitext-0.5.0.tar.gz
mkdir -p ../cleitext-shared/media ../cleitext-shared/plugins ../cleitext-shared/backups
ln -sfn ../../cleitext-shared/.env cleitext-0.5.0/.env
ln -sfn releases/cleitext-0.5.0 ../cleitext
```

## 5. Impostazioni: `cleitext-shared/.env`

```bash
NODE_ENV=production
DATABASE_URL=postgres://cleitext_app:…@localhost:5432/cleitext
DATABASE_ADMIN_URL=postgres://cleitext_owner:…@localhost:5432/cleitext
APP_SECRET=…                      # openssl rand -hex 32
TRUST_PROXY=true                  # dietro nginx (loopback e reti private)
# TRUST_CLOUDFLARE=true           # anche dietro Cloudflare (nuvola arancione)
MEDIA_PATH=/var/www/vhosts/example.com/cleitext-shared/media
PLUGINS_PATH=/var/www/vhosts/example.com/cleitext-shared/plugins
THEMES_PATH=/var/www/vhosts/example.com/cleitext-shared/themes
# MAIL_URL=smtp://user:password@localhost:587 # se manca: il sendmail del server
# MAIL_FROM=Example <no-reply@example.com>    # se manca: "Nome del sito" <no-reply@dominio del sito>
```

Su Plesk, `localhost:25` senza le credenziali di una casella consegna solo ai domini del server («Relay access denied»): usa `MAIL_URL=sendmail://`, che passa i messaggi al sistema di posta del server, oppure i dati SMTP di una casella.

`chmod 600 cleitext-shared/.env`. Le altre impostazioni sono elencate in [`.env.example`](../../.env.example).

**Notifiche dell'app.** Chi accede a un sito dall'app ufficiale Cleitext riceve le notifiche push dei commenti da moderare, dei messaggi dei moduli e dei nuovi ordini (sceglie quali nell'app; Profilo → App e notifiche elenca i suoi telefoni). Il sito le invia tramite il relay di cleitext.com, che custodisce le chiavi di Firebase: dal server escono solo i token dei telefoni, i testi brevi e l'indirizzo della schermata dell'admin. `CLEITEXT_PUSH_RELAY` indica un altro relay (il plugin Push Relay), e un valore vuoto spegne le notifiche.

**Chriss base, l'AI gratuita.** Admin → Chriss propone Chriss base: un clic registra il sito presso il relay di cleitext.com (il plugin AI Relay), che risponde con un modello piccolo entro un limite giornaliero per sito (20 domande per impostazione predefinita). Il relay verifica il sito su `https://<sito>/.well-known/cleitext-ai-relay`, quindi il sito deve essere raggiungibile da internet in https. I testi vanno a cleitext.com per la risposta e lì non vengono salvati. Non viene mai scelto senza quel clic; il fornitore proprio di un sito funziona come prima. `CLEITEXT_AI_RELAY` indica un altro relay (la sua base, per esempio `https://example.com/api/v1/ext/ai-relay`), e un valore vuoto nasconde la proposta. Ogni richiesta al relay è breve (la risposta è chiesta come job e letta ogni paio di secondi), quindi un proxy davanti al relay che interrompe le richieste lunghe non è un problema; le chiamate dichiarano `user-agent: Cleitext/<versione> (+https://cleitext.com)`.

### Proxy e indirizzo del visitatore

Il limite ai tentativi di accesso, i limiti di frequenza, il registro delle attività, i controlli antispam su commenti e moduli, gli indirizzi fidati del plugin Captcha e il resoconto dell'installazione usano tutti l'indirizzo del visitatore. Dietro un proxy il server vede solo il proxy, quindi legge l'indirizzo da `X-Forwarded-For` percorrendolo **da destra**: ogni proxy fidato passa la mano all'indirizzo che riporta, e il primo indirizzo che non è un proxy fidato è il visitatore. Le voci più a sinistra le scrive il visitatore e non vengono mai credute come tali.

| `TRUST_PROXY`                                               | Proxy fidati                                                                                                                                                                                                   |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `false` (predefinito)                                       | nessuno: `X-Forwarded-*` viene ignorato, il visitatore è chi si collega                                                                                                                                        |
| `true`                                                      | loopback, link-local e reti private: `127.0.0.0/8`, `::1`, `169.254.0.0/16`, `fe80::/10`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `fc00::/7`. L'nginx di Plesk, HAProxy su WireGuard |
| un numero, ad esempio `2`                                   | quel numero di passaggi, qualunque sia l'indirizzo. Solo se nessuno può raggiungere Cleitext direttamente (ascolta su `127.0.0.1`)                                                                             |
| un elenco, ad esempio `loopback,10.0.0.200,198.51.100.0/24` | esattamente questi indirizzi e reti (CIDR), e le parole chiave `loopback`, `linklocal`, `uniquelocal`                                                                                                          |

Un proxy su un indirizzo **pubblico** (un bilanciatore o un altro server raggiunto via internet) non rientra in `true`: elencalo, ad esempio `TRUST_PROXY=loopback,uniquelocal,198.51.100.20`, altrimenti il suo indirizzo viene preso per quello del visitatore.

**Dietro Cloudflare** (nuvola arancione) imposta anche `TRUST_CLOUDFLARE=true`: diventano fidate anche le reti pubblicate da Cloudflare, così con Cloudflare → HAProxy → nginx → Cleitext l'indirizzo che Cloudflare aggiunge a `X-Forwarded-For` è quello del visitatore, e un visitatore non può fingere di passare da Cloudflare scrivendo l'intestazione da sé. `CF-Connecting-IP` non viene letto. L'elenco delle reti è incluso in Cleitext (`apps/server/src/config/trust-proxy.ts`, con la sua data) e viene aggiornato nelle nuove versioni da <https://www.cloudflare.com/ips-v4> e <https://www.cloudflare.com/ips-v6>. `TRUST_CLOUDFLARE` non si può combinare con un numero di passaggi.

Le installazioni esistenti con `TRUST_PROXY=true` continuano a funzionare: il valore ora indica le reti private qui sopra invece di «qualunque proxy», e questo impedisce di falsificare la voce più a sinistra di `X-Forwarded-For`. Nella procedura guidata la casella **Dietro un proxy** scrive `TRUST_PROXY=true` e **Dietro Cloudflare** scrive `TRUST_CLOUDFLARE=true`.

## 6. Plesk: l'applicazione Node.js

In **Websites & Domains → example.com → Node.js**:

| Impostazione                                | Valore             |
| ------------------------------------------- | ------------------ |
| Versione di Node.js (Node.js version)       | 22 o 24            |
| Modalità (Application mode)                 | production         |
| Radice dell'applicazione (Application root) | `/cleitext`        |
| File di avvio (Application startup file)    | `app.js`           |
| document root (Document root)               | `/cleitext/public` |

Ogni campo si modifica a sé (clic sul valore, poi sul segno di spunta): non c'è un "Salva" generale. Non eseguire "NPM install": la release contiene già le sue dipendenze. In **Hosting settings**, fai puntare anche la document root del dominio a `cleitext/public` e attiva **SSL/TLS** (Let's Encrypt).

## 7. Prima installazione

```bash
cd /var/www/vhosts/example.com/cleitext
bin/cleitext install --domain example.com --site-name "Example" --site-slug main --locale it
```

Il comando applica le migrazioni, crea il sito e chiede email e password del super amministratore; con `--official-plugins` installa anche SEO e Moduli (non attivi) e Hi John (attivo), come la procedura guidata. Poi attiva l'applicazione in Plesk con **Enable** e apri `https://example.com/cl-admin/`.

**Oppure installa dal browser** (RF-SIT-02): con `DATABASE_ADMIN_URL` nel `.env`, attiva l'applicazione su un database vuoto (senza alcun `.env` parte invece la procedura guidata completa, vedi l'inizio di questa guida). Il server risponde solo su `/install` con un modulo per il sito e il super amministratore (con `CLEITEXT_SETUP_TOKEN=true` chiede anche un codice di setup, scritto nel log: Plesk **Log** del dominio, systemd `journalctl -u cleitext`): l'installazione esegue lo stesso comando in un processo separato, poi il server riparte in modalità normale. Il token deriva da `APP_SECRET`, quindi ogni processo mostra lo stesso.

I plugin ufficiali si installano come qualsiasi altro:

```bash
bin/cleitext plugin:install plugins/seo
bin/cleitext plugin:install plugins/forms
```

Un sito in più lingue ha bisogno del plugin **Multilingua**. Non è nel pacchetto base: `pnpm release` lo scrive in `release/cleitext-plugin-multilingual-<versione>.zip` (lo trovi anche nella pagina Releases). Caricalo da **Plugin → Carica plugin**, oppure scompattalo sul server ed esegui `bin/cleitext plugin:install <cartella>`; poi attivalo sul sito e aggiungi le lingue in **Lingue**. Un sito con una sola lingua non ne ha bisogno e non paga nulla.

**Aggiornare un sito multilingua alla 0.6 (M7).** Le lingue sono passate dal core al plugin Multilingua. La migrazione 0016 mette da parte lingue e collegamenti fra traduzioni del sito; installa e attiva il plugin e li riprende, con gli stessi indirizzi. Fino ad allora il sito mostra solo la lingua predefinita.

## 8. Aggiornamenti

**Dall'amministrazione** (da Cleitext 0.8): i super admin vedono in bacheca un avviso quando esce una nuova versione, e aggiornano da **Aggiornamenti** con un pulsante. Cleitext scarica la release da GitHub, la verifica con il suo SHA-256, fa un backup in `cleitext-shared/backups`, esegue le migrazioni del database, aggiorna i plugin ufficiali installati, **avvia la nuova versione di prova** (su una porta locale libera, senza lavori programmati) e controlla che sia pronta e che mostri la home di un sito; solo dopo passa alla nuova versione e riavvia. Il sito continua a rispondere durante l'aggiornamento; se un passo fallisce, prova compresa, resta sulla versione in uso e l'errore spiega il perché. La versione precedente viene conservata: `.cleitext-previous` accanto a una cartella `cleitext` installata con la procedura guidata, oppure la cartella precedente in `releases/`.

Se dopo un aggiornamento qualcosa non va, `cleitext rollback` torna alla versione precedente (rieseguilo per annullare). Il database resta com'è, perché le migrazioni aggiungono soltanto; per riportare indietro anche quello, ripristina il backup fatto prima dell'aggiornamento: `cleitext restore cleitext-shared/backups/before-<versione>.tar.gz`.

Ogni aggiornamento fa un backup completo; dopo un aggiornamento riuscito restano solo gli ultimi 2 backup `before-*` (core 0.132.2). Quanti tenerne si sceglie in **Aggiornamenti → Aggiornamenti automatici** (oppure **Tutti** per non cancellarli mai), o con `cleitext update --keep-backups <n>` (`0`: tutti) o `CLEITEXT_KEEP_UPDATE_BACKUPS`. I backup fatti a mano non vengono mai cancellati.

Plugin e temi funzionano allo stesso modo. Un aggiornamento dal catalogo conserva la versione precedente come `<slug>.previous`. Se la nuova versione non si carica, Cleitext rimette subito quella precedente e lo dice. A mano: `cleitext plugin:rollback <slug>` e `cleitext theme:rollback <slug>`.

Lo stesso da SSH: `bin/cleitext update` (`--check` dice solo se ce n'è uno). Gli aggiornamenti arrivano da `UPDATES_REPO` (predefinito `faghy/cleitext`); un valore vuoto spegne il controllo.

**Resoconto delle installazioni.** Come WordPress comunica a wordpress.org cosa usa un sito, circa una volta al giorno ogni sito visitato invia a cleitext.com:

- il suo indirizzo;
- la versione di Cleitext;
- il tema in uso e i temi e plugin installati, con le versioni e se sono attivi;
- un identificativo casuale del server, che raggruppa i siti di una stessa installazione.

Non viene inviato nulla su contenuti, utenti o visitatori. I manutentori usano questo registro per sapere quali versioni sono in uso prima di un rilascio, e per avvisare i siti colpiti da un aggiornamento difettoso. Ogni sito può spegnerlo in **Impostazioni → Generali → Resoconto delle installazioni**; `INSTALL_REPORT_URL` cambia la destinazione dei resoconti di tutto il server, e un valore vuoto li spegne. Il registro cancella i siti da cui non riceve nulla da 180 giorni. Segnalano solo le installazioni in produzione (`NODE_ENV=production`): sviluppo, test e la prova di un aggiornamento non lo fanno mai, e il registro ignora gli indirizzi locali e di prova (`localhost`, `.test`, `.local`, IP privati).

**Aggiornamenti automatici** (Cleitext 0.27 e successivi), come in WordPress: in **Aggiornamenti → Aggiornamenti automatici** i super amministratori scelgono, per tutto il server, se Cleitext si aggiorna da solo (**Spenti**, **Solo versioni di correzione**, come 0.26.0 → 0.26.1, o **Tutte le versioni**) e quali plugin e temi del catalogo si aggiornano da soli (**Seleziona tutti** li sceglie tutti insieme, dalla 0.95.1). Tutto è spento finché non si sceglie. Circa due volte al giorno Cleitext aggiorna i plugin e i temi scelti che funzionano con la versione installata (quelli a pagamento finché la licenza include l'aggiornamento), poi il core come sopra; i super amministratori ricevono un'email con quello che è cambiato e la pagina ne tiene lo storico. **Controlla e aggiorna ora** lo fa subito. Le scelte stanno in `auto-updates.json` accanto alla cartella dei media.

**A mano**, come prima:

```bash
# on your computer
pnpm release && scp release/cleitext-0.6.0.tar.gz user@example.com:releases/
# on the server
cd /var/www/vhosts/example.com/releases
mkdir cleitext-0.6.0 && tar -xzf cleitext-0.6.0.tar.gz -C cleitext-0.6.0 --strip-components=1
ln -sfn ../../cleitext-shared/.env cleitext-0.6.0/.env
cleitext-0.6.0/bin/cleitext backup --out ../cleitext-shared/backups/before-0.6.0.tar.gz
cleitext-0.6.0/bin/cleitext migrate
ln -sfn releases/cleitext-0.6.0 ../cleitext
touch ../cleitext/tmp/restart.txt      # or "Restart App" in Plesk
```

In un sito installato con la procedura guidata `cleitext` è una cartella normale: la prima volta spostala in `releases/` (`mkdir -p releases && mv cleitext releases/cleitext-<versione precedente>`), poi segui i passi qui sopra. Configurazione e dati sono già in `cleitext-shared`.

Negli archivi la cartella si chiama sempre `cleitext`; le cartelle con la versione in `releases/` le nomini tu scompattando, con `--strip-components=1`, solo per tenere la release precedente e poter tornare indietro. Il sito gira sempre da `cleitext`.

Per tornare indietro, fai puntare `cleitext` alla release precedente e riavvia. Se le migrazioni hanno modificato il database, ripristina il backup fatto prima dell'aggiornamento (§9).

I plugin non richiedono un riavvio: `plugin:install` e `plugin:uninstall` li ricaricano nel server in esecuzione.

## 9. Backup

```bash
bin/cleitext backup --out ../cleitext-shared/backups/cleitext-$(date +%F).tar.gz
```

Un backup contiene l'intero database (`pg_dump`), i media e i plugin installati. Pianificalo in **Tools & Settings → Scheduled Tasks** (o negli **Scheduled Tasks** del dominio), per esempio ogni notte. Copia i file anche altrove: un backup sullo stesso disco non protegge dalla perdita del server. Se `pg_dump` non è nel `PATH`, imposta `PG_BIN` sulla sua cartella (per esempio `/usr/lib/postgresql/16/bin`).

**Ripristino** (sostituisce database, media e plugin; le cartelle attuali dei media e dei plugin vengono conservate come `*.before-restore`):

```bash
bin/cleitext restore ../cleitext-shared/backups/cleitext-2026-10-10.tar.gz
touch tmp/restart.txt
```

Ogni tanto ripristina un backup su una copia di prova, per essere sicuro che i tuoi backup funzionino.

## 10. Importare contenuti

| Da                     | Comando                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| Un altro sito Cleitext | `bin/cleitext export --site main --out site.tar.gz`, poi `bin/cleitext import site.tar.gz --site main` |

Le importazioni aggiungono contenuti al sito, non li sostituiscono. Ogni importazione stampa un resoconto e può salvarlo con `--report report.json`.

**Da WordPress**: installa il plugin **WordPress Importer** da **Plugin → Aggiungi nuovo** (non è nel pacchetto base), esporta il vecchio sito con **Strumenti → Esporta → Tutti i contenuti** in WordPress, poi apri **Importa da WordPress** nell'amministrazione e carica il file. Lavora in background e alla fine mostra un resoconto; i vecchi indirizzi vengono reindirizzati a quelli nuovi. I file media vengono scaricati dal vecchio sito (solo da indirizzi pubblici), quindi tienilo online finché l'importazione non finisce. Gli indirizzi di WordPress finiscono con la barra (`/mia-pagina/`): attiva **Indirizzi con la barra finale** in **Impostazioni → Struttura dei contenuti** per mantenerli identici (il resoconto lo suggerisce). La scelta **Commenti** importa quelli approvati (predefinito), tutti oppure nessuno. Le immagini con didascalia dell'editor classico (lo shortcode `[caption]`) diventano immagini con la loro didascalia e il loro allineamento (WordPress Importer 1.37).

## 11. Più siti

Un'unica installazione serve molti siti. Fai puntare gli altri domini alla stessa applicazione (come alias del dominio in Plesk, oppure come domini la cui document root è la stessa cartella), poi:

```bash
bin/cleitext site:create --slug blog --name "Blog" --domain blog.example.com
bin/cleitext site:domain:add --site main --domain www.example.com
```

## 12. Risoluzione dei problemi

| Problema                                                      | Cosa controllare                                                                              |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| L'applicazione non si avvia                                   | Plesk → Node.js → log; un errore di configurazione viene stampato con il nome della variabile |
| `permission denied to create role`                            | al ruolo proprietario manca `CREATEROLE` (§2)                                                 |
| Ogni sito risponde "Not Found"                                | il dominio non è registrato: `bin/cleitext site:list`, `site:domain:add`                      |
| Indirizzo del client errato nei log o nei limiti di frequenza | `TRUST_PROXY=true`; `TRUST_CLOUDFLARE=true` dietro Cloudflare; elenca i proxy pubblici (§5)   |
| `pg_dump not found`                                           | installa gli strumenti client di PostgreSQL o imposta `PG_BIN`                                |
| `/health/ready` risponde 503                                  | il database non è raggiungibile o mancano delle migrazioni (`bin/cleitext migrate`)           |

## 13. Automazione (JSON)

I pannelli di hosting (l'estensione Plesk **Cleitext Toolkit**) e gli script usano Cleitext solo con i comandi `bin/cleitext … --json`, eseguiti come utente di sistema del dominio. Le regole:

- Con `--json` un comando stampa **un solo oggetto JSON** su stdout, seguito da un a capo. I messaggi di avanzamento e i log vanno su stderr.
- Se qualcosa va storto, l'oggetto è `{"error":{"code":"…","message":"…"}}` e il codice di uscita non è 0. `code` è stabile e serve ai programmi; `message` è per le persone.
- Con `--json` non ci sono mai domande. Le password arrivano da stdin (`--password-stdin`) e i comandi distruttivi vogliono `--yes`.
- Senza `--json` ogni comando stampa lo stesso testo di prima.

**Codici di errore.**

| Codice                                                                                     | Significato                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usage`                                                                                    | comando o opzione sconosciuti, oppure manca un'opzione obbligatoria                                                                                                                         |
| `not_configured`                                                                           | `DATABASE_ADMIN_URL` (o il ruolo dell'applicazione) non è impostato                                                                                                                         |
| `db_unreachable`                                                                           | il database rifiuta la connessione, la password è sbagliata o il database non esiste                                                                                                        |
| `missing_option`, `invalid_option`, `password_required`, `confirmation_required`           | i dati sono incompleti o sbagliati                                                                                                                                                          |
| `not_found`, `not_member`, `user_inactive`, `site_archived`, `no_domain`                   | `login-link`, `entry:reassign`, `user:set-role`, `user:set-locale` e i comandi dei domini                                                                                                   |
| `unknown_role`                                                                             | `user:set-role`: il sito non ha questo ruolo (il messaggio elenca quelli che ha)                                                                                                            |
| `cannot_write`                                                                             | `entry:reassign`: il ruolo del nuovo autore non può scrivere voci                                                                                                                           |
| `run_as_root`, `invalid_wxr`, `conflict`                                                   | `media:rename-imported`, `media:purge-renamed`, `entry:raw-titles`, `user:set-role`, `user:set-locale`: eseguito come root, non è un export di WordPress, un media è cambiato nel frattempo |
| `primary_domain`                                                                           | `site:domain:remove` sul dominio principale                                                                                                                                                 |
| `installed`                                                                                | `install` quando esiste già un sito                                                                                                                                                         |
| `no_previous_version`, `update_failed`                                                     | `rollback`, `update`                                                                                                                                                                        |
| `db_connect`, `db_version`, `db_createrole`, `db_owner`, `db_role_taken`, `db_app_connect` | `configure`: gli stessi problemi della procedura guidata, con il comando per risolverli                                                                                                     |
| `timeout`                                                                                  | nessuna risposta in tempo                                                                                                                                                                   |
| `failed`                                                                                   | ogni altro problema, spiegato dal messaggio                                                                                                                                                 |
| `internal`                                                                                 | un errore inatteso (un bug: segnalalo)                                                                                                                                                      |

### Stato e controlli

`cleitext status --json` [`--root <cartella>`] funziona anche con il database spento: in quel caso `db` vale `{"ok":false,"error":"…"}`.

```json
{
  "version": "0.58.0",
  "root": "/var/www/vhosts/example.com/releases/cleitext-0.58.0",
  "layout": "releases",
  "link": "/var/www/vhosts/example.com/cleitext",
  "previous": {
    "version": "0.57.0",
    "path": "/var/www/vhosts/example.com/releases/cleitext-0.57.0"
  },
  "node": "22.12.0",
  "configured": true,
  "envFile": "/var/www/vhosts/example.com/cleitext-shared/.env",
  "dataDir": "/var/www/vhosts/example.com/cleitext-shared",
  "db": {
    "ok": true,
    "postgres": "17.2",
    "database": "cleitext",
    "migrations": { "applied": 28, "expected": 28, "pending": 0 }
  },
  "installed": true,
  "sites": [
    {
      "id": "…",
      "slug": "main",
      "name": "Esempio",
      "status": "active",
      "maintenance": false,
      "locale": "it",
      "domains": [{ "host": "example.com", "primary": true, "forceHttps": true }],
      "url": "https://example.com/"
    }
  ],
  "autoUpdates": {
    "core": "patch",
    "items": [{ "type": "plugin", "slug": "seo" }],
    "lastRun": null,
    "nextRun": null
  },
  "lastUpdate": null,
  "appUrls": ["https://example.com/"]
}
```

`layout` vale `folder` (una cartella `cleitext`, come la lascia la procedura guidata) oppure `releases` (`releases/cleitext-<versione>` più il collegamento `cleitext`, §4). `previous` è la versione a cui torna `cleitext rollback`. `lastUpdate` è il file di avanzamento dell'ultimo aggiornamento del core. `appUrls` elenca prima `APP_URL`, se è impostato, poi la home di ogni sito.

`cleitext doctor --json` [`--offline`] restituisce `{"status":"ok|warn|fail","checks":[{"id","status","message","fix?"}]}`. Senza `--json` esce con 1 quando un controllo fallisce. I controlli sono:

| `id`                              | Cosa controlla                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `env_file`                        | il `.env` esiste e ha i permessi 600                                                             |
| `document_root`                   | `cleitext/public` esiste e in `httpdocs` non è rimasta la pagina predefinita (per quanto si può) |
| `setup_token`                     | non è rimasto un token di installazione in `tmp/setup-token`                                     |
| `trust_proxy`                     | `TRUST_PROXY` è impostato e non è un semplice numero di passaggi                                 |
| `database`                        | il database risponde                                                                             |
| `https`                           | `APP_URL` e gli indirizzi dei siti usano HTTPS                                                   |
| `migrations`                      | non ci sono migrazioni in sospeso                                                                |
| `installed`                       | esiste un sito, quindi l'installazione non è aperta al primo visitatore                          |
| `owner_createrole`                | il ruolo proprietario ha `CREATEROLE`, che serve ai plugin con tabelle                           |
| `pg_dump`                         | `pg_dump` c'è e la sua versione principale non è più vecchia di quella del server                |
| `disk_space`                      | nella cartella dei backup c'è spazio per un backup: database, media e plugin                     |
| `core_update`                     | una versione più recente di Cleitext (saltato con `--offline`)                                   |
| `plugin_updates`, `theme_updates` | versioni compatibili più recenti nel catalogo firmato (saltato con `--offline`)                  |

### Configurare e installare

```bash
printf '%s' "$OWNER_PASSWORD" | bin/cleitext configure --json \
  --db-host localhost --db-port 5432 --db-name example_cleitext --owner example_owner \
  [--app-role example_app] [--data-dir <cartella>] [--app-url https://example.com] \
  [--trust-proxy true] [--trust-cloudflare] [--app-secret-from <altro .env>]
```

`configure` è il passo del database della procedura guidata e usa lo stesso codice. Controlla il proprietario (PostgreSQL 16 o successivo, `CREATEROLE`, proprietario del database), crea o aggiorna il ruolo dell'applicazione (di solito `<db-name>_app`) e scrive `cleitext-shared/.env` con i permessi 600. Il file è collegato dalla cartella della release, come si aspetta `cleitext update`. La password del proprietario arriva da stdin o da `CLEITEXT_DB_OWNER_PASSWORD`. Non arriva mai da un'opzione, perché le opzioni si vedono nell'elenco dei processi.

Si può eseguire più volte. Mantiene `APP_SECRET`, la password del ruolo dell'applicazione, `TRUST_PROXY`/`TRUST_CLOUDFLARE` (se non li ripeti) e tutte le altre impostazioni del file (`MAIL_URL`, …). Se non cambia niente, il file non viene riscritto. Un file modificato resta come `.env.bak-<data>`. `--app-url` viene scritto come `APP_URL`: lo leggono `status`, `doctor` e `login-link`, mentre il server lo ignora.

Risultato: `{"envFile","envLink","dataDir","appRole","changed":true,"secret":"new|kept|copied"}`.

Poi `bin/cleitext install --json --site-name … --site-slug … --domain … --admin-email … --password-stdin [--locale it] [--official-plugins]` restituisce `{"site":{"id","slug","name","domain"},"admin","adminUrl","plugins":[{"slug","version","active"}]}`.

### Accesso con un clic

```bash
bin/cleitext login-link --json (--email <indirizzo> | --first-super-admin) [--site <slug>] [--ttl 60]
# {"url":"https://example.com/api/v1/auth/one-time?token=…","expiresAt":"…","user":"…","site":"main"}
```

Il link fa entrare nell'amministrazione di quel sito, di solito il primo sito attivo. Può crearlo solo chi esegue comandi sul server: il pannello lancia il comando come utente del dominio. Come è protetto:

- Funziona **una volta sola**, entro la sua durata: 60 secondi di solito, al massimo 300. Del token si conserva solo lo SHA-256, come per tutti gli altri token (tipo `panel_login`).
- Funziona solo sul sito per cui è stato creato, e solo per un utente attivo che può usare quel sito: un membro o un super amministratore.
- `GET /api/v1/auth/one-time?token=…` crea una sessione normale (le solite regole del cookie: `HttpOnly`, `SameSite=Lax`, `Secure` su HTTPS, senza "ricordami"). Poi porta a `/cl-admin/`. Le risposte hanno `cache-control: no-store` e `referrer-policy: no-referrer`.
- I link sbagliati o già usati contano come accessi falliti dell'indirizzo: 20 in 15 minuti lo bloccano per 15 minuti (`429`).
- Il registro attività annota `auth.login_panel`.

**Con questi link non viene chiesta l'autenticazione a due fattori**, come fa WP Toolkit con WordPress. Chi può eseguire il comando controlla già l'installazione: può leggere `.env`, il database e i segreti 2FA. Un secondo fattore non proteggerebbe niente contro di lui. Un pannello che offre il pulsante deve verificare i propri utenti come al solito.

### Altri comandi

| Comando                                                                                                                                                                                 | Risultato JSON                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `migrate`                                                                                                                                                                               | `{"applied","total","expected","appRole"}` (`applied`: le migrazioni eseguite adesso)                                                                                                                                                            |
| `update --check`                                                                                                                                                                        | `{"current","latest","available","publishedAt","url","notes"}`                                                                                                                                                                                   |
| `update [--to <v>]`                                                                                                                                                                     | `{"updated":true,"from","to","root","previous","backup"}`, oppure `{"updated":false,"from","to","current"}`                                                                                                                                      |
| `rollback`                                                                                                                                                                              | `{"from","to","root","databaseBackup"}`                                                                                                                                                                                                          |
| `site:create`                                                                                                                                                                           | il sito, come in `status`                                                                                                                                                                                                                        |
| `site:list`                                                                                                                                                                             | `{"sites":[…]}`, come in `status`                                                                                                                                                                                                                |
| `site:domain:add` / `site:domain:remove`                                                                                                                                                | `{"site","domain","primary"}` / `{"site","domain","removed":true}`                                                                                                                                                                               |
| `site:domain:replace --from <host> --to <host> [--site <slug>] [--content]`                                                                                                             | `{"site","from","to","primary","content"?}`: rinomina un dominio e mantiene se è principale e se forza HTTPS; con `--content` (core 0.96) anche gli indirizzi assoluti del vecchio dominio (e del suo `www.`) scritti nei contenuti, per tabella |
| `site:maintenance`, `site:archive`, `site:update`                                                                                                                                       | `{"site",…}`; `site:update --search-engines off` (core 0.96) chiede ai motori di ricerca di non indicizzare il sito, `on` lo permette di nuovo                                                                                                   |
| `user:create … --password-stdin`                                                                                                                                                        | `{"id","email","superAdmin","site","role"}`                                                                                                                                                                                                      |
| `user:list [--site <s>]` (0.135.3)                                                                                                                                                      | `{"users": [{"id", "email", "displayName", "username", "status", "superAdmin", "sites": [{"slug", "role"}], "sessions"}]}`                                                                                                                       |
| `user:reset-password --email <e> --password-stdin [--sign-out]`                                                                                                                         | `{"email", "signedOut"?}` (`--sign-out` dalla 0.135.3)                                                                                                                                                                                           |
| `user:sign-out --email <e>` (0.135.3)                                                                                                                                                   | `{"email", "closed"}`: le sessioni aperte chiuse                                                                                                                                                                                                 |
| `user:set-role --site <s> --email <e> --role <r> [--add]`                                                                                                                               | `{"site","email","userId","from","to","changed","added","noAdministrator"}`: `from` è null se aggiunto                                                                                                                                           |
| `user:set-locale --locale <l> --email <e>` \| `--site <s> --all`                                                                                                                        | `{"locale","site","changed":[{"email","from"}],"unchanged"}`                                                                                                                                                                                     |
| `user:set-username --email <e> --username <nome>` (`""` lo toglie)                                                                                                                      | `{"email","from","to"}`; `conflict` se ce l'ha un altro account                                                                                                                                                                                  |
| `entry:reassign --site <s> --from <u> --to <u> [--type <t>]`                                                                                                                            | `{"site","from","to","type","entries","published","media"}`: `from`/`to` sono `{"id","email"}`                                                                                                                                                   |
| `entry:raw-titles --site <s> --wxr <file> [--dry-run] [--report <file>]`                                                                                                                | `{"site","dryRun","entries":[{"wpId","slug","title","rawTitle","action","matchedBy","revisions"}],"counts","report"}`                                                                                                                            |
| `entry:fix-entities --site <s> [--all] [--dry-run] [--again]`                                                                                                                           | `{"site","dryRun","all","checked","entries":[{"id","slug","title","revisions"}],"revisions"}`                                                                                                                                                    |
| `entry:set-fields --site <s> --group <g> --values <json> --slugs <file> [--type <t>] [--parent <slug>] [--locale <l>] [--only-author <email>] [--offset <n>] [--limit <n>] [--dry-run]` | `{"site","dryRun","group","values","given","changed":[{"id","slug"}],"skipped":[{"slug","reason"}]}`                                                                                                                                             |
| `media:rename-imported --site <s> --wxr <file> [--uploads <cartella>] [--dry-run]`                                                                                                      | `{"site","dryRun","alreadyFixed","renamed","counts","skipped","unmatched","references","report",…}`: `counts.byChecksum` con `--uploads`                                                                                                         |
| `media:purge-renamed [--site <s>] [--dry-run]`                                                                                                                                          | `{"dryRun","deleted":[{"site","key"}],"waiting","kept"}`                                                                                                                                                                                         |
| `media:import-addresses --site <s> [--wxr <file>] [--folder <cartella>] [--rewrite] [--dry-run]`                                                                                        | `{"site","dryRun","added","attachments","byChecksum","folder":{"files","covered","uncovered"},"rewritten"}`                                                                                                                                      |
| `plugin:list`                                                                                                                                                                           | `{"plugins":[{"slug","name","version","apiVersion","network","mustUse","paid","activeOn":["main"]}]}`                                                                                                                                            |
| `plugin:activate <slug> --site <s>` \| `--network`                                                                                                                                      | `{"slug","site","version","alreadyActive","network"}`                                                                                                                                                                                            |
| `plugin:deactivate <slug> --site <s>` \| `--network`                                                                                                                                    | `{"slug","site","network","message"}`                                                                                                                                                                                                            |
| `plugin:install`, `plugin:rollback`, `plugin:uninstall --yes`                                                                                                                           | `{"slug","version","previousVersion","migrations"}`, `{"slug","from","to"}`, `{"slug","uninstalled"}`                                                                                                                                            |
| `theme:list`                                                                                                                                                                            | `{"themes":[{"slug","name","version","bundled"}]}`                                                                                                                                                                                               |
| `backup [--out <file>]`                                                                                                                                                                 | `{"file","bytes"}`. File predefinito: `cleitext-shared/backups/cleitext-<data>.tar.gz`                                                                                                                                                           |
| `backup:list [--dir <cartella>]`                                                                                                                                                        | `{"dir","backups":[{"name","path","bytes","createdAt","beforeVersion"}]}`, dal più recente                                                                                                                                                       |
| `backup:prune --keep <n> [--dir <cartella>]`                                                                                                                                            | `{"dir","keep","removed":[…]}`: tiene gli n più recenti, compresi quelli fatti prima degli aggiornamenti                                                                                                                                         |
| `restore <file> --yes`                                                                                                                                                                  | `{"file","createdAt","postgres","revokedRoles"}`                                                                                                                                                                                                 |

`entry:reassign` assegna tutte le voci di un utente su un sito a un altro autore, come "Attribuisci tutti i contenuti a" di WordPress quando si elimina un utente: ogni stato (bozze, in revisione, programmate, cestino) e ogni lingua. `--from` e `--to` accettano un indirizzo email o l'id di un utente. Il nuovo autore deve essere un membro attivo del sito con un ruolo che può scrivere voci (`edit_entries`). Seguono anche i media caricati dall'utente, a meno che `--type` limiti il cambio a un tipo di contenuto. Le revisioni conservano chi le ha salvate e la data di modifica non cambia. Il registro attività annota `entries.reassigned` con i conteggi e la cache delle pagine del sito viene svuotata. Prima di togliere qualcuno da un sito, eseguilo perché i suoi contenuti abbiano ancora un autore. Nell'amministrazione l'autore di una voce si cambia dal riquadro Autore dell'editor, quello di più voci dall'azione di massa **Cambia autore** (entrambi richiedono `edit_others_entries`; annotato come `entry.author_changed`).

**Revisioni vecchie.** Ogni salvataggio conserva una revisione, come in WordPress. **Impostazioni → Lettura → Revisioni da conservare per ogni voce** le limita: quando si salva una voce, le sue revisioni più vecchie delle _n_ più recenti vengono eliminate (i salvataggi automatici a parte); la revisione attuale e quella pubblicata restano sempre. 0, il valore predefinito, le conserva tutte. **Impostazioni → Revisioni vecchie** le elimina subito per tutte le voci, conservando le _n_ più recenti di ciascuna, dopo una conferma (`POST /api/v1/revisions/cleanup` con `{"keep": n, "confirm": true}`, serve `manage_settings`); il link **Elimina le revisioni vecchie** fra le revisioni di una voce lo fa solo per quella voce (`POST /api/v1/entries/:id/revisions/cleanup`, per chi può modificarla). Entrambe le azioni finiscono nel registro come `entry.revisions.cleaned` e non si possono annullare.

`plugin:activate --site` attiva il plugin come il pulsante **Attiva** dell'amministrazione. Controlla dipendenze e conflitti, crea i tipi di contenuto ed esegue `onActivate`, e il registro attività lo annota. Un plugin a pagamento richiede la licenza del sito, inserita prima nell'amministrazione. `--network` lo attiva su tutti i siti.

### Ruoli e lingua degli account migrati

Quando un sito WordPress passa a Cleitext, i suoi amministratori devono essere amministratori anche qui e gli account devono parlare la lingua del sito. Dal core 0.88 (WordPress Importer 1.34.0) lo fa l'importazione: i nuovi account ricevono la lingua dei contenuti, e i ruoli vengono dall'elenco di `wp user list --fields=user_login,user_email,roles --format=csv` (incollato in **Ruoli degli utenti di WordPress** nella pagina di caricamento, o inviato dagli script come campo di testo multipart `users`) oppure da `?admins=login1,login2`. Gli utenti si abbinano per login, poi per email; fra più ruoli vince il più potente conosciuto. Un membro che ha già un ruolo più alto lo mantiene: le importazioni alzano i ruoli, non li abbassano mai.

| Ruolo WordPress                                  | Ruolo Cleitext                                                 |
| ------------------------------------------------ | -------------------------------------------------------------- |
| administrator                                    | amministratore                                                 |
| editor, shop_manager (WooCommerce)               | editore                                                        |
| author                                           | autore                                                         |
| contributor                                      | collaboratore                                                  |
| subscriber, customer (WooCommerce)               | sottoscrittore                                                 |
| qualsiasi altro, o un utente assente dall'elenco | il ruolo scelto per gli autori importati (predefinito: autore) |

Siti importati prima, o account da sistemare a mano:

```sh
bin/cleitext user:set-role --site main --email anna@example.com --role administrator
bin/cleitext user:set-role --site main --email nuovo@example.com --role editor --add
bin/cleitext user:set-locale --email anna@example.com --locale it
bin/cleitext user:set-locale --site main --all --locale it
bin/cleitext user:set-username --email anna@example.com --username anna
```

`user:set-role` accetta i ruoli predefiniti e quelli propri del sito, e aggiunge chi non è membro solo con `--add`. Come l'API, non si ferma all'ultimo amministratore (avvisa quando il sito non ne ha più: allora solo i super admin possono gestirlo) e il registro attività annota `member.role.changed` (`via: "cli"`). `user:set-locale` imposta la lingua dell'amministrazione di un account, o di tutti i membri di un sito con `--site --all` (gli account sono condivisi dai siti a cui appartengono). Entrambi si rifiutano di girare come root. Nell'amministrazione, un amministratore cambia la lingua di un membro nel suo account (**Utenti → la persona → Lingua della bacheca**).

**Nomi utente.** Come in WordPress, si accede con l'email o con il nome utente. Il nome utente è facoltativo, unico e non distingue maiuscole e minuscole (lettere, cifre, spazi, `_ . -`, fino a 60 caratteri, mai `@`). Si imposta nel **Profilo**, dagli amministratori in **Utenti** (aggiungendo o modificando una persona), con `user:create --username` o `user:set-username`. L'importatore di WordPress dà a ogni account il suo `user_login` di WordPress, anche agli account che non ne avevano, tranne quando lo ha già un altro account (lo dice il resoconto dell'importazione) o quando è un'email.

Sui core precedenti alla 0.88, lo stesso in SQL, eseguito con la connessione del proprietario (`DATABASE_ADMIN_URL`):

```sql
BEGIN;
-- site_members ha FORCE ROW LEVEL SECURITY anche per il proprietario: prima si indica il sito.
SELECT set_config('app.site_id', (SELECT id::text FROM sites WHERE slug = '<slug>'), true);
-- Gli amministratori di WordPress (le loro email) diventano amministratori del sito.
UPDATE site_members sm
   SET role_id = (SELECT id FROM roles WHERE site_id IS NULL AND slug = 'administrator')
  FROM users u
 WHERE sm.user_id = u.id
   AND sm.site_id = (SELECT id FROM sites WHERE slug = '<slug>')
   AND u.email IN ('anna@example.com', 'bruno@example.com');
-- Tutti i membri del sito passano all'italiano.
UPDATE users SET locale = 'it'
 WHERE id IN (SELECT user_id FROM site_members
               WHERE site_id = (SELECT id FROM sites WHERE slug = '<slug>'));
COMMIT;
```

### Media dei siti importati da WordPress prima della 0.85

Dal core 0.85 i media importati conservano il nome e la cartella anno/mese di WordPress (`/media/<sito>/2015/07/foto.jpg`). I siti importati prima li hanno con un nome generato, nel mese dell'import (`/media/<sito>/2026/09/0192…e4.jpg`). `media:rename-imported` dà loro i nomi di WordPress, partendo dall'export originale del vecchio sito:

```bash
# Come utente del dominio, mai come root (i file di root rompono i backup di Plesk):
bin/cleitext media:rename-imported --site main --wxr ~/vecchio-sito.WordPress.2026-09-01.xml --dry-run
bin/cleitext media:rename-imported --site main --wxr ~/vecchio-sito.WordPress.2026-09-01.xml
# File con lo stesso nome in mesi diversi: distinti dal loro contenuto.
bin/cleitext media:rename-imported --site main --wxr ~/vecchio-sito.WordPress.2026-09-01.xml --uploads ~/vecchio-sito/wp-content/uploads --dry-run
```

- **Prima la prova.** `--dry-run` mostra ogni indirizzo che cambierebbe (vecchio → nuovo, con le varianti), i media saltati e perché, gli allegati dell'export che non si trovano sul sito, e quanti indirizzi verrebbero riscritti in ogni tabella; non scrive niente.
- **Quali media.** Ogni allegato dell'export è riconosciuto da quanto ha registrato l'import (`att:<id WordPress>`), altrimenti, per gli import più vecchi, dal nome del file (e dalla dimensione, se due hanno lo stesso nome). Con `--uploads <cartella>` (una copia di `wp-content/uploads` del vecchio sito), un allegato che non si trova dal nome, o il cui nome è condiviso da più media (`marketing.jpg` in 2015/10 e in 2015/11), viene riconosciuto dal checksum (sha256, come `media.checksum`) del suo file lì: `_wp_attached_file`, altrimenti il percorso del suo indirizzo o del guid. La cartella viene solo letta, mai scritta, e solo i file al suo interno (percorsi con `..`, percorsi assoluti e link che portano fuori sono rifiutati); il rapporto conta gli allegati trovati così (`counts.byChecksum`). Si rinominano solo i media il cui file ha ancora un nome generato: un file già rinominato, o con un nome dato a mano, viene saltato ed elencato. Se nessun media del sito ha un nome generato il comando si ferma: il sito è già a posto, e rieseguirlo non cambia niente.
- **Nomi.** Come in un nuovo import (core 0.87): il nome del file di WordPress identico, maiuscole ed estensione comprese (`Fotolia_63675623_M.jpg`, `PIATTO.JPG`; l'estensione del tipo reale solo se quella di WordPress indica un altro tipo), preso da `_wp_attached_file` (il file sul disco di WordPress, anche per anno e mese) prima dell'indirizzo e del guid; solo i caratteri diversi da `A-Z a-z 0-9 . _ - @` vengono sostituiti (`Città d'arte.jpg` → `Citta-d-arte.jpg`). Un'immagine `-scaled` conserva quel nome, e anche l'indirizzo del suo originale (`original_image`) fa redirect lì. Si aggiunge `-1`, `-2`… se il nome è già preso (distinguendo maiuscole e minuscole; `foto.jpg` prende anche `foto.png`); le varianti seguono (`foto-thumb.webp`). Ogni vecchio indirizzo di un allegato (file allegato, indirizzo, guid) fa redirect.
- **I file sono copiati, mai spostati**, e mai sopra un file esistente. I vecchi file restano per il periodo di grazia (`--grace-days`, 30 giorni di default).
- **Una transazione per il sito**: media e varianti passano ai nuovi file, i vecchi indirizzi di WordPress (`/wp-content/uploads/…`) vengono registrati perché facciano un redirect (301), e gli indirizzi nei contenuti vengono riscritti: le revisioni attuali, pubblicate e i salvataggi automatici di ogni voce, tutte le impostazioni del sito (CSS aggiuntivo, impostazioni del tema, aree di blocchi e widget, impostazioni dei plugin), menu, termini, pattern e pagine di opzioni. Le revisioni più vecchie sono storia e conservano i loro indirizzi, che continuano a funzionare grazie al redirect. Se qualcosa va storto le copie vengono rimosse e non cambia niente. Poi la cache delle pagine del sito viene svuotata e il registro attività annota `media.renamed`.
- **Rapporto.** Scritto anche in JSON accanto all'export (`<export>.media-rename-<data>.json`), o in `--report <file>`.
- **Vecchi indirizzi.** Durante il periodo di grazia i vecchi file `/media/…` sono ancora serviti. Dopo, `media:purge-renamed` (`--dry-run` elenca prima i file; senza `--site`, tutti i siti) li rimuove, e una richiesta di un vecchio indirizzo risponde 301 verso il nuovo. Se il web server serve `/media/` da solo, deve passare a Cleitext le richieste dei file mancanti, altrimenti i vecchi indirizzi danno 404 dopo la rimozione. I media nelle tabelle dei plugin (oltre alle loro impostazioni) non vengono riscritti: fanno redirect.

### Una cartella wp-content rimasta in public/

Alcune migrazioni hanno copiato `wp-content` di WordPress (o solo `uploads`) nella cartella `public/` del sito, perché i vecchi indirizzi continuassero a rispondere. `bin/cleitext doctor` la segnala (`wp_content`). `cleitext update` la porta in ogni nuova versione con collegamenti fisici (hard link), quindi non occupa spazio nuovo. I suoi file però rispondono al posto della libreria media: la cartella va tolta quando la libreria risponde per loro. `media:import-addresses` registra i 301 dei vecchi indirizzi, sia dall'export originale sia dalla cartella stessa (ogni file viene cercato nella libreria in base al contenuto). Poi elenca i file che senza la cartella darebbero 404: quelli che non sono media (il CSS di un tema, il JS di un plugin) e quelli che non sono nella libreria.

```bash
# Come utente del dominio, mai come root:
bin/cleitext media:import-addresses --site main --folder ~/cleitext/public/wp-content --wxr ~/vecchio-sito.xml --dry-run
bin/cleitext media:import-addresses --site main --folder ~/cleitext/public/wp-content --wxr ~/vecchio-sito.xml
```

Con `--rewrite` (core 0.95.8) scrive anche gli indirizzi della libreria nei contenuti, al posto dei vecchi. Vale per revisioni attuali e pubblicate e salvataggi automatici, impostazioni (CSS aggiuntivo, impostazioni del tema, aree di blocchi, impostazioni dei plugin), menu, termini, pattern e pagine di opzioni. Cambia solo gli indirizzi che il server reindirizzerebbe, sugli host del vecchio sito o del sito stesso; le revisioni più vecchie conservano i loro, che continuano a reindirizzare. `--rewrite` da solo lavora sui 301 già registrati.

Senza `--rewrite` il comando aggiunge solo dei 301. Si può rieseguire. Togli la cartella quando dice che ogni file risponde con un 301. Prima sposta quello che elenca ancora, oppure smetti di usarlo.

### Titoli per i motori di ricerca dei siti importati prima della 0.88

WordPress mostra i titoli con apostrofi tipografici e trattini lunghi (`L’ipnosi – cos’è`), ma Yoast SEO e Rank Math mettono nel `<title>` della pagina e nei tag social il titolo come è stato scritto (`L'ipnosi - cos'è`). Dal WordPress Importer 1.35.0 (core 0.88) l'import conserva quel titolo accanto ai campi SEO (`fields.seo.rawTitle`), e i plugin SEO e Vetta lo usano finché il titolo della voce è ancora quello importato. `entry:raw-titles` lo dà alle voci dei siti importati prima, partendo dall'export originale del vecchio sito:

```bash
# Come utente del dominio, mai come root:
bin/cleitext entry:raw-titles --site main --wxr ~/vecchio-sito.WordPress.2026-09-01.xml --dry-run
bin/cleitext entry:raw-titles --site main --wxr ~/vecchio-sito.WordPress.2026-09-01.xml
```

- **Prima la prova.** `--dry-run` elenca ogni articolo, pagina e altra voce dell'export: slug, titolo attuale della voce, titolo come scritto in WordPress e cosa succederebbe (`set`, `already`, `same`, `skipped:edited`, `skipped:ambiguous`, `not-found`), con i totali; non scrive nulla.
- **Quali voci.** Ogni elemento dell'export si trova da ciò che l'import ha registrato (`post:<id WordPress>`, prima i record di questo export), altrimenti, per gli import più vecchi, da slug e tipo di contenuto (`post` → `article`, `page` → `page`, i tipi personalizzati dal loro nome, come li crea l'importer); se più voci li condividono (una per lingua), dal titolo. Gli elementi di tipi di cui il sito non ha voci (i record interni di WordPress) sono ignorati.
- **Solo tipografia.** Il titolo viene conservato solo se quello della voce differisce da quello di WordPress per apostrofi, virgolette, trattini e puntini di sospensione (come li confrontano i plugin SEO): un titolo cambiato da un redattore è saltato ed elencato, così come una voce il cui titolo non ha nulla da conservare. I titoli non vengono mai modificati.
- **Cosa scrive.** `fields.seo.rawTitle`, conservando tutti gli altri campi, nella revisione corrente e in quella pubblicata della voce e nei suoi salvataggi automatici, ognuno confrontato con il proprio titolo; le revisioni più vecchie sono storia. Una sola transazione per il sito, poi la cache delle pagine del sito viene svuotata e il registro attività annota `entries.raw_titles`. Rieseguirlo non cambia nulla.
- **Report.** Scritto anche in JSON accanto all'export (`<export>.raw-titles-<data>.json`), o in `--report <file>`.

### Entità HTML nei siti importati prima della 0.146

Le importazioni prima del core 0.146 (WordPress Importer 1.47.0) decodificavano solo poche entità HTML con nome: un testo scritto in WordPress come `pi&ugrave;` o `l&rsquo;anno` restava così e le pagine mostravano `pi&ugrave;` invece di `più`. Ora le importazioni le decodificano tutte, una volta sola. `entry:fix-entities` ripara un sito importato prima:

```bash
# Come utente del dominio, mai come root:
bin/cleitext entry:fix-entities --site main --dry-run
bin/cleitext entry:fix-entities --site main
```

- **Quali contenuti.** Quelli registrati dall'importazione; `--all` li prende tutti.
- **Cosa cambia.** Il testo dei documenti (paragrafi, titoli, elenchi, citazioni, didascalie, testi alternativi e title), i titoli, gli estratti e titolo e descrizione SEO: ogni entità che termina con `;` viene decodificata una volta. I blocchi di codice, HTML personalizzato e shortcode restano come sono. Le revisioni attuale e pubblicata e i salvataggi automatici; le revisioni più vecchie sono storia. Una transazione, poi la ricerca viene aggiornata, la cache delle pagine svuotata e il registro attività segna `entries.fix_entities`.
- **Una volta.** Dopo una riparazione, un'entità rimasta in un testo è voluta (`&amp;ugrave;` in WordPress mostra `&ugrave;`): una seconda esecuzione si rifiuta senza `--again`.

### Gli stessi valori di campo su molte voci (0.148)

`entry:set-fields` imposta gli stessi valori di campo su molte voci pubblicate elencate per slug, per esempio il noindex di Vetta su migliaia di pagine:

```bash
# Come utente del dominio, mai come root:
bin/cleitext entry:set-fields --site main --group vetta --values '{"noindex":true}' \
  --slugs zone.txt --parent zone --only-author api@example.com --dry-run
bin/cleitext entry:set-fields … --offset 0 --limit 200   # un primo gruppo
bin/cleitext entry:set-fields … --values '{"noindex":false}'   # per annullare
```

- **Quali voci.** Uno slug per riga (righe vuote e commenti `#` saltati; `/zone/nome/` vale `nome`), del tipo `--type` (predefinito `page`), sotto la voce di primo livello `--parent`, nella lingua `--locale`.
- **Cosa cambia.** I valori vengono uniti al gruppo della revisione pubblicata; gli altri campi restano, `null` ne toglie uno. Una transazione, una riga di registro `entries.set_fields`, la cache delle pagine svuotata una volta.
- **Escluse, ed elencate.** Slug senza voce (`not-found`) o con più voci (`ambiguous`), voci non pubblicate, voci con una bozza in attesa (`draft-waiting`), con `--only-author` le voci la cui revisione pubblicata è di un altro account (`other-author`), e quelle che hanno già quei valori (`unchanged`).

### Copiare un sito (clone)

Un backup si può ripristinare in un altro database, con un altro nome e altri ruoli. I ruoli dei plugin portano un'etichetta del nome del database (`cleitext_plg_<slug>_<hash>`). Dopo un ripristino, `restore` crea i ruoli dei plugin del nuovo database e ridà loro i permessi. Inoltre **toglie ogni permesso ai ruoli del database di origine** (il suo ruolo dell'applicazione e i suoi ruoli dei plugin), così l'installazione originale non può raggiungere la copia. I ruoli che il ripristino ha dovuto creare solo per questo vengono di nuovo eliminati. I loro nomi sono in `revokedRoles`.

```bash
# sull'origine
bin/cleitext backup --json                      # → {"file": ".../cleitext-2026-10-21-10-00-00.tar.gz"}
# sulla copia: scompatta la release (§4), poi
printf '%s' "$OWNER_PASSWORD" | bin/cleitext configure --json --db-name copy_db --owner copy_owner \
  --app-secret-from /var/www/vhosts/example.com/cleitext-shared/.env
bin/cleitext restore /percorso/cleitext-2026-10-21-10-00-00.tar.gz --yes --json
bin/cleitext site:domain:replace --json --from example.com --to staging.example.com --content
bin/cleitext site:update --json --site main --search-engines off               # una copia di prova resta fuori dai motori di ricerca
bin/cleitext site:domain:remove --json --site main --domain www.example.com   # gli alias che la copia non serve
```

Il backup non contiene i temi installati: copia anche la cartella dei temi (`cleitext-shared/themes`, `THEMES_PATH`) dall'origine. Con `--content`, `site:domain:replace` riscrive anche gli indirizzi assoluti del vecchio dominio (`https://example.com/…`, `//www.example.com/…`) salvati nei contenuti, nei menu e nelle impostazioni; gli indirizzi relativi non cambiano.

**Prendi `APP_SECRET` dall'origine** (`--app-secret-from`). Con questo segreto sono cifrati i segreti a due fattori, la password SMTP e le chiavi di licenza: con un segreto diverso la copia non riesce a leggerli. Le licenze a pagamento sono attivate per un indirizzo: se nella copia servono i loro aggiornamenti, attiva di nuovo la chiave. Le sessioni copiate con il database restano legate ai cookie del vecchio dominio.

## 14. Una demo pubblica

Un server può essere una demo in cui chiunque entra (core 0.132). Nel suo ambiente:

```bash
CLEITEXT_DEMO=true
CLEITEXT_DEMO_LOGIN=demo@example.com      # mostrato nella pagina di accesso, con un pulsante che lo compila
CLEITEXT_DEMO_PASSWORD=demo-password-1234
```

La pagina di accesso mostra allora l'account e l'amministrazione un'etichetta **Demo**. Contenuti, impostazioni, temi e plugin già installati si possono provare; il server rifiuta (403, `code: "demo"`) caricamento di plugin e temi, installazioni dal catalogo, eliminazione di pacchetti, aggiornamenti, caricamento di media, impostazioni SMTP del sito, modifiche all'account con cui si è entrati (email, password, due fattori, passkey), inviti, modifiche alle persone e ai loro ruoli, nuovi siti e domini, e assistenti AI (MCP). Ogni email finisce nel log, qualunque siano `MAIL_URL`, il server SMTP del sito o un plugin di invio.

La demo viene azzerata da un backup, a cura del server. Prepara il sito (contenuti, tema, plugin, l'account demo come amministratore), poi fai il backup una volta e ripristinalo ogni ora con cron, come utente del dominio:

```bash
bin/cleitext backup --out ../cleitext-shared/demo.tar.gz
# crontab: ogni ora
0 * * * * cd ~/cleitext && bin/cleitext restore ../cleitext-shared/demo.tar.gz --yes && touch tmp/restart.txt
```

Tieni la demo fuori dai motori di ricerca (**Impostazioni → Lettura**) e dalle un dominio suo (per esempio `demo.example.com`).
