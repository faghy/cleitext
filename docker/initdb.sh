#!/bin/sh
# Run once by the postgres image on an empty volume: the owner role (it creates the
# plugins' roles), the application role (Row Level Security applies to it) and the
# database. Passwords come from docker-compose.yml.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" \
  -v owner_pw="$CLEITEXT_OWNER_PASSWORD" -v app_pw="$CLEITEXT_APP_PASSWORD" <<'SQL'
CREATE ROLE cleitext_owner LOGIN CREATEROLE PASSWORD :'owner_pw';
CREATE ROLE cleitext_app LOGIN PASSWORD :'app_pw';
CREATE DATABASE cleitext OWNER cleitext_owner;
SQL
