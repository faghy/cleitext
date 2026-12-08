# Provare Cleitext con Docker

> 🇬🇧 [Read in English](../DOCKER.md)

Per vedere Cleitext sul tuo computer in pochi minuti, con [Docker](https://docs.docker.com/get-docker/):

```bash
git clone https://github.com/faghy/cleitext.git
cd cleitext
docker compose up
```

Quando il log dice che il server è in ascolto, apri **http://localhost:8080/cl-admin/** ed entra come `admin@example.com` con la password `change-me-please`. Il sito è su **http://localhost:8080/**.

Cosa fa:

- costruisce un'immagine dall'**ultima release** pubblicata su GitHub (gli stessi file che riceve un server), con Node.js 24;
- avvia PostgreSQL 17 con i due ruoli che servono a Cleitext (proprietario e applicazione, vedi [DEPLOY.md](./DEPLOY.md));
- la prima volta installa un sito e il suo super admin, con i plugin ufficiali SEO, Forms e Hi John; poi applica le migrazioni di ogni nuova versione;
- tiene database e file caricati in due volumi Docker, così il sito resta quando lo fermi (`Ctrl+C`, poi di nuovo `docker compose up`).

Impostazioni, in `docker-compose.yml`: il super admin (`CLEITEXT_ADMIN_EMAIL`, `CLEITEXT_ADMIN_PASSWORD`, almeno 12 caratteri), nome e lingua del sito (`CLEITEXT_SITE_NAME`, `CLEITEXT_LOCALE`, per esempio `it`), la porta (`8080:3000`). Valgono solo la prima volta: dopo si cambiano dall'amministrazione. Le email finiscono nel log (`MAIL_URL: log://`).

- **Una versione più nuova:** `docker compose build --pull --no-cache && docker compose up`.
- **Una versione precisa:** imposta `CLEITEXT_VERSION` in `docker-compose.yml` (per esempio `0.131.0`).
- **Ripartire da zero:** `docker compose down -v` (cancella il sito e il suo database).

Questa installazione serve a provare Cleitext: le password sono nel file e il sito gira senza HTTPS. Per un sito vero segui [DEPLOY.md](./DEPLOY.md) (Plesk, nginx), oppure il Cleitext Toolkit per Plesk.
