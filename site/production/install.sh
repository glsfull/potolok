#!/usr/bin/env bash
# Однократная установка чистого ocStore 3.0.3.7 на боевой домен natyazhnyye-potolki.ru (задача #9).
# Шаблон (Unishop2) заказчик ставит сам через админку, поэтому здесь только движок,
# штатная тема default и штатная админка /admin/.
#
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" \
#   SRC_DIR=/путь/к/ocStore-3.0.3.7/upload \
#   DB_NAME=… DB_USER=… DB_PASSWORD=… \
#   ADMIN_USER=… ADMIN_PASS=… ADMIN_EMAIL=… \
#     site/production/install.sh
#
# SRC_DIR — каталог upload дистрибутива ocStore 3.0.3.7 с восстановленными vendor-пакетами
# (как его подготовить — site/production/README.md, раздел «Установка с нуля»).
# Пароли MySQL и админа берутся из окружения и уходят на сервер через stdin ssh, а не в argv:
# в репозиторий, в командную строку сервера и в файлы вне config.php они не попадают.
#
# Что делает (см. site/production/server/install-remote.sh):
#   копия дистрибутива во временный каталог сайта → проверки (в каталоге только заглушка Beget,
#   таблиц с префиксом DB_PREFIX нет) → установщик ocStore (адрес SITE_SCHEME://SITE_HOST/) →
#   права 640 на config.php → штатный .htaccess (ЧПУ, запрет служебных файлов) → robots.txt «Disallow: /» до запуска →
#   название магазина, ошибки PHP только в журнал → временный каталог удаляется.
# Повторный запуск ничего не ломает: если config.php или таблицы DB_PREFIX* уже есть, скрипт выходит.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh FTP_LOGIN@LOGIN.beget.tech}"
: "${SRC_DIR:?задайте SRC_DIR — каталог upload дистрибутива ocStore 3.0.3.7}"
: "${DB_NAME:?}" "${DB_USER:?}" "${DB_PASSWORD:?задайте DB_PASSWORD в окружении}"
: "${ADMIN_USER:?}" "${ADMIN_PASS:?задайте ADMIN_PASS в окружении}" "${ADMIN_EMAIL:?}"
HERE="$(cd "$(dirname "$0")" && pwd)"

SITE_HOST="${SITE_HOST:-natyazhnyye-potolki.ru}"
# Схема адреса в config.php: http, пока в Beget не выпущен SSL (иначе админка после входа уводит
# на https и не открывается). Когда SSL выпущен и в Beget включён редирект на HTTPS, адреса http://
# ломают сайт (стили и вход в админку): ставьте SITE_SCHEME=https или после установки запустите https.sh.
SITE_SCHEME="${SITE_SCHEME:-http}"
# Каталог сайта относительно домашнего каталога SSH-аккаунта. У FTP-аккаунта сайта на Beget
# домашний каталог и есть public_html, выше него писать нельзя.
WEB_DIR="${WEB_DIR:-.}"
DB_HOST="${DB_HOST:-localhost}"
# Префикс отличается от oc_ и stg_: в той же базе могут лежать таблицы старого сайта и staging.
DB_PREFIX="${DB_PREFIX:-potolki_}"
PHP_BIN="${PHP_BIN:-/usr/local/php/cgi/7.4/bin/php}"
STORE_NAME="${STORE_NAME:-Натяжные потолки}"
PKG_DIR="${PKG_DIR:-.np-install}"

case "$SITE_HOST" in *[!a-z0-9.-]*|'') echo "SITE_HOST: домен латиницей, без схемы и «/»" >&2; exit 1 ;; esac
case "$SITE_SCHEME" in http|https) ;; *) echo "SITE_SCHEME: http или https" >&2; exit 1 ;; esac
case "$DB_PREFIX" in [a-z]*_) ;; *) echo "DB_PREFIX: латиница и «_» на конце" >&2; exit 1 ;; esac
case "$DB_PREFIX" in oc_|stg_) echo "префикс $DB_PREFIX занят (oc_ — старый сайт, stg_ — staging)" >&2; exit 1 ;; esac
for v in WEB_DIR DB_HOST DB_NAME DB_USER ADMIN_USER PHP_BIN PKG_DIR; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done
case "$PKG_DIR" in .np-*) ;; *) echo "PKG_DIR: временный каталог должен начинаться с .np-" >&2; exit 1 ;; esac
case "$ADMIN_EMAIL" in *@*.*) ;; *) echo "ADMIN_EMAIL: нужен адрес почты" >&2; exit 1 ;; esac
# Название попадает в SQL как строка: кавычки и обратная косая черта не допускаются.
case "$STORE_NAME" in *[\'\"\`\\]*|'') echo "STORE_NAME: без кавычек и «\\»" >&2; exit 1 ;; esac
[ -f "$SRC_DIR/index.php" ] && [ -f "$SRC_DIR/install/cli_install.php" ] || {
  echo "в $SRC_DIR нет index.php и install/cli_install.php — это не каталог upload ocStore" >&2; exit 1; }
[ -f "$SRC_DIR/system/storage/vendor/react/promise/src/functions_include.php" ] || {
  echo "в $SRC_DIR не хватает vendor-пакетов (см. README, «Установка с нуля»)" >&2; exit 1; }

# 1. Дистрибутив и обёртка установщика — во временный каталог на сервере.
echo "копирую дистрибутив на сервер…"
tar czf - -C "$SRC_DIR" . | $SSH_CMD "cd ~ && cd $WEB_DIR && rm -rf $PKG_DIR && mkdir -m 700 $PKG_DIR $PKG_DIR/upload && tar xzf - -C $PKG_DIR/upload"
NP_WRAPPER_B64="$(base64 < "$HERE/../staging/server/files/install/np-cli-install.php" | tr -d '\n')"

# 2. Установка: переменные (включая пароли) и скрипт уходят через stdin.
{
  for v in SITE_HOST SITE_SCHEME WEB_DIR DB_HOST DB_NAME DB_USER DB_PASSWORD DB_PREFIX ADMIN_USER ADMIN_PASS \
           ADMIN_EMAIL PHP_BIN STORE_NAME PKG_DIR NP_WRAPPER_B64; do
    printf '%s=%q\n' "$v" "${!v}"
  done
  cat "$HERE/server/install-remote.sh"
} | $SSH_CMD 'bash -s'
