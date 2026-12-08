# Trying Cleitext with Docker

> 🇮🇹 [Leggi in italiano](./it/DOCKER.md)

To see Cleitext on your computer in a few minutes, with [Docker](https://docs.docker.com/get-docker/):

```bash
git clone https://github.com/faghy/cleitext.git
cd cleitext
docker compose up
```

When the log says the server is listening, open **http://localhost:8080/cl-admin/** and sign in as `admin@example.com` with the password `change-me-please`. The site is at **http://localhost:8080/**.

What it does:

- builds an image from the **latest release** published on GitHub (the same files a server gets), with Node.js 24;
- starts PostgreSQL 17 with the two roles Cleitext needs (owner and application, see [DEPLOYMENT.md](./DEPLOYMENT.md) §2);
- the first time, installs a site and its super admin, with the official SEO, Forms and Hi John plugins; then applies the migrations of each new version;
- keeps the database and the uploaded files in two Docker volumes, so the site stays when you stop it (`Ctrl+C`, then `docker compose up` again).

Settings, in `docker-compose.yml`: the super admin (`CLEITEXT_ADMIN_EMAIL`, `CLEITEXT_ADMIN_PASSWORD`, at least 12 characters), the site's name and language (`CLEITEXT_SITE_NAME`, `CLEITEXT_LOCALE`, e.g. `it`), the port (`8080:3000`). They count only the first time: after that, change them in the admin. Emails are written to the log (`MAIL_URL: log://`).

- **A newer version:** `docker compose build --pull --no-cache && docker compose up`.
- **A given version:** set `CLEITEXT_VERSION` in `docker-compose.yml` (e.g. `0.131.0`).
- **Start again from scratch:** `docker compose down -v` (it deletes the site and its database).

This setup is for trying Cleitext out: the passwords are in the file and the site runs without HTTPS. For a real site, follow [DEPLOYMENT.md](./DEPLOYMENT.md) (Plesk, nginx), or the Cleitext Toolkit for Plesk.
