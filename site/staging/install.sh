#!/usr/bin/env bash
# Однократная установка staging ocStore 3.0.3.7 на Beget (этап 2, ТЗ 2.7.1).
#
#   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" site/staging/install.sh
#
# До запуска на сервере должны быть:
#   - распакованный дистрибутив ocStore 3.0.3.7 (каталог upload) в SRC_DIR;
#     архив: https://github.com/ocStore/ocStore/archive/refs/tags/v3.0.3.7.zip (sha256 — в README);
#     в архиве тега пустые system/storage/vendor/*: перед установкой в каталоге дистрибутива
#     mv upload/system/storage/vendor/composer/installed.json ../installed.json.orig &&
#     composer-php7.4 install --no-dev --no-scripts --no-autoloader (пакеты — по composer.lock);
#   - ~/.np-my.cnf (chmod 600) с секцией [client]: user, password, host — доступ к MySQL.
#
# Что делает (см. site/staging/server/install-remote.sh):
#   дамп базы → копия ocStore в public_html/staging → установщик ocStore с префиксом stg_ →
#   storage вне веб-корня, админка по нестандартному пути → Basic-auth и .htaccess →
#   ЧПУ, дочерняя тема naketano → доступы в ~/staging-access.txt (chmod 600, только на сервере).
# Повторный запуск ничего не ломает: если каталог или таблицы stg_* уже есть, скрипт выходит.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh LOGIN@LOGIN.beget.tech}"
HERE="$(cd "$(dirname "$0")" && pwd)"

SRC_DIR="${SRC_DIR:-np-src/x/ocStore-3.0.3.7/upload}"
WEB_DIR="${WEB_DIR:-public_html/staging}"
HTTP_SERVER="${HTTP_SERVER:-https://naketano.ru/staging/}"
REWRITE_BASE="${REWRITE_BASE:-/staging/}"
DB_NAME="${DB_NAME:-dmzacksc_oc6}"
DB_PREFIX="${DB_PREFIX:-stg_}"
PHP_BIN="${PHP_BIN:-/usr/local/php/cgi/7.4/bin/php}"
MY_CNF="${MY_CNF:-.np-my.cnf}"
# Путь админки генерируется и в репозиторий не попадает (ТЗ 2.2.6): он есть только
# в файле доступов на сервере.
ADMIN_DIR="${ADMIN_DIR:-panel-$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')}"
ADMIN_USER="${ADMIN_USER:-np-admin}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@naketano.ru}"
BASIC_USER="${BASIC_USER:-np}"
STORAGE_DIR="${STORAGE_DIR:-staging-storage}"
ACCESS_FILE="${ACCESS_FILE:-staging-access.txt}"
HTPASSWD_FILE="${HTPASSWD_FILE:-.htpasswd-staging}"

case "$HTTP_SERVER" in https://*/) ;; *) echo "HTTP_SERVER: https://…/" >&2; exit 1 ;; esac
case "$DB_PREFIX" in [a-z]*_) ;; *) echo "DB_PREFIX: латиница и «_» на конце" >&2; exit 1 ;; esac
[ "$DB_PREFIX" = oc_ ] && { echo "префикс oc_ занят таблицами старого сайта" >&2; exit 1; }
for v in SRC_DIR WEB_DIR REWRITE_BASE DB_NAME ADMIN_DIR ADMIN_USER BASIC_USER STORAGE_DIR ACCESS_FILE HTPASSWD_FILE; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done

NP_FILES_B64="$(tar czf - -C "$HERE/server/files" . | base64 | tr -d '\n')"
{
  for v in SRC_DIR WEB_DIR HTTP_SERVER REWRITE_BASE DB_NAME DB_PREFIX PHP_BIN MY_CNF ADMIN_DIR \
           ADMIN_USER ADMIN_EMAIL BASIC_USER STORAGE_DIR ACCESS_FILE HTPASSWD_FILE NP_FILES_B64; do
    printf '%s=%q\n' "$v" "${!v}"
  done
  cat "$HERE/server/install-remote.sh"
} | $SSH_CMD 'bash -s'
