#!/bin/bash
# POSEIDON ASTRO · veritabanı ilk kurulumunda bir kez çalışır (postgres imajı /docker-entrypoint-initdb.d).
# API süper kullanıcıyla bağlanmaz (Codex incelemesi): yalnızca kendi veritabanının sahibi olan, süper kullanıcı olmayan,
# veritabanı ve rol oluşturamayan "poseidon_app" rolü açılır. Migration'lar (tablo, dizin) bu rolle çalışır.
set -euo pipefail
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD gerekli}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_pw="$APP_DB_PASSWORD" -v db="$POSTGRES_DB" <<'SQL'
CREATE ROLE poseidon_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_pw';
ALTER DATABASE :"db" OWNER TO poseidon_app;
ALTER SCHEMA public OWNER TO poseidon_app;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO poseidon_app;
SQL
