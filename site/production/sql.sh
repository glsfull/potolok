#!/usr/bin/env bash
# SQL из репозитория — в базу боевого сайта natyazhnyye-potolki.ru (задача #9, этап 2).
#
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" site/production/sql.sh FILE.sql [FILE.sql …]
#
# Примеры:
#   site/production/sql.sh site/production/sql/naketano-frame.sql                  # витрина: контакты, главная
#   site/production/sql.sh site/staging/sql/np-schema.sql site/staging/sql/np-seed.sql   # таблицы np_*
#
# Файлы пишутся со штатным префиксом ocStore: имена таблиц только в обратных кавычках (`oc_…`).
# Скрипт меняет `oc_ на префикс из config.php сервера (на боевом — potolki_) одной заменой, как
# site/staging/deploy.sh для стенда. Перед применением — копия всех таблиц с этим префиксом
# (mysqldump | gzip → <DIR_STORAGE из config.php>/backup-db/, на боевом — вне public_html; BACKUP=0 —
# без копии). Файлы применяются по порядку, на первой ошибке скрипт останавливается. После всех файлов
# очищается кэш данных ocStore (DIR_CACHE/cache.*): иначе витрина до часа показывает старые настройки
# и языки. Пароль к MySQL сервер берёт из config.php и передаёт в
# окружении (MYSQL_PWD), а не в argv. Запускать повторно можно, если сами файлы идемпотентны
# (np-schema — CREATE TABLE IF NOT EXISTS, np-seed — ON DUPLICATE KEY UPDATE, naketano-frame — UPDATE/DELETE).
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh FTP_LOGIN@LOGIN.beget.tech}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SITE_HOST="${SITE_HOST:-natyazhnyye-potolki.ru}"
WEB_DIR="${WEB_DIR:-.}"
PHP_BIN="${PHP_BIN:-/usr/local/php/cgi/7.4/bin/php}"
BACKUP="${BACKUP:-1}"

[ $# -gt 0 ] || { echo "укажите файлы .sql: site/production/sql.sh FILE.sql …" >&2; exit 1; }
case "$SITE_HOST" in *[!a-z0-9.-]*|'') echo "SITE_HOST: домен латиницей, без схемы и «/»" >&2; exit 1 ;; esac
for v in WEB_DIR PHP_BIN; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done
case "$BACKUP" in 0|1) ;; *) echo "BACKUP — 0 или 1" >&2; exit 1 ;; esac

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir "$STAGE/sql"
i=0
for f in "$@"; do
  [ -f "$f" ] || { echo "нет файла $f" >&2; exit 1; }
  case "$f" in *.sql) ;; *) echo "$f: ожидался файл .sql" >&2; exit 1 ;; esac
  i=$((i + 1))
  # Порядок применения — по номеру в имени; имя файла — только латиница, цифры, «-», «_».
  name="$(basename "$f" .sql)"
  name="$(printf '%s' "$name" | tr -c 'A-Za-z0-9_-' '_')"
  cp "$f" "$STAGE/sql/$(printf '%02d' "$i")-$name.sql"
done
SQL_B64="$(tar czf - -C "$STAGE" sql | base64 | tr -d '\n')"

{
  for v in SITE_HOST WEB_DIR PHP_BIN BACKUP SQL_B64; do printf '%s=%q\n' "$v" "${!v}"; done
  cat "$HERE/server/sql-remote.sh"
} | $SSH_CMD 'bash -s'
