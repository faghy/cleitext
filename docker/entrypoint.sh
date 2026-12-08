#!/bin/sh
# Starts Cleitext in Docker: waits for PostgreSQL, applies the migrations, installs
# the first site and its super admin the first time, then runs the server.
set -eu

: "${DATABASE_URL:?set DATABASE_URL (application role)}"
: "${DATABASE_ADMIN_URL:?set DATABASE_ADMIN_URL (owner role)}"

# The secret for signed links, made once and kept in the volume.
if [ -z "${APP_SECRET:-}" ]; then
  if [ ! -s /data/app-secret ]; then
    node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" > /data/app-secret
    chmod 600 /data/app-secret
  fi
  APP_SECRET="$(cat /data/app-secret)"
  export APP_SECRET
fi
mkdir -p "$MEDIA_PATH" "$PLUGINS_PATH" "$THEMES_PATH"

echo "Cleitext $(cat VERSION): waiting for the database…"
i=0
until pg_isready -q -d "$DATABASE_ADMIN_URL"; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || { echo "The database did not answer." >&2; exit 1; }
  sleep 1
done

if [ ! -e /data/installed ]; then
  CLEITEXT_ADMIN_PASSWORD="${CLEITEXT_ADMIN_PASSWORD:?set CLEITEXT_ADMIN_PASSWORD (at least 12 characters)}" \
    bin/cleitext install \
      --site-slug main \
      --site-name "${CLEITEXT_SITE_NAME:-My site}" \
      --domain "${CLEITEXT_DOMAIN:-localhost}" \
      --locale "${CLEITEXT_LOCALE:-en}" \
      --admin-email "${CLEITEXT_ADMIN_EMAIL:-admin@example.com}" \
      --no-https \
      --official-plugins
  touch /data/installed
else
  bin/cleitext migrate
fi

exec node app.js
