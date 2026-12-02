#!/usr/bin/env bash
# Перевод установленного ocStore на natyazhnyye-potolki.ru с http:// на https:// (задача #9).
#
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" site/production/https.sh
#
# Зачем. install.sh ставит адреса http://, пока SSL не выпущен. Когда в Beget выпущен сертификат
# и включён «Редирект с HTTP на HTTPS», адреса http:// в config.php ломают сайт (02.12.2026):
#   - <base href="http://…"> на странице, открытой по https: браузер блокирует CSS и JS как
#     mixed content, витрина и админка открываются без стилей;
#   - форма входа в админку шлёт POST на http://…/admin/, Beget отвечает 301 на https, браузер
#     повторяет запрос как GET без логина и пароля — вход «не проходит».
#
# Что делает (см. site/production/server/https-remote.sh):
#   проверка, что https://SITE_HOST/ отвечает с действительным сертификатом → копии config.php и
#   admin/config.php в system/storage/backup-config/ → http://SITE_HOST/ → https://SITE_HOST/ во всех
#   адресах обоих config.php → php -l → «Использовать SSL» (config_secure=1) в настройках магазина.
# Пароли не нужны: доступ к MySQL серверная часть берёт из config.php на сервере, в окружении
# MYSQL_PWD, а не в argv. Повторный запуск ничего не меняет.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh FTP_LOGIN@LOGIN.beget.tech}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SITE_HOST="${SITE_HOST:-natyazhnyye-potolki.ru}"
WEB_DIR="${WEB_DIR:-.}"
PHP_BIN="${PHP_BIN:-/usr/local/php/cgi/7.4/bin/php}"
# 0 — не проверять сертификат перед переключением (например, если домен ещё резолвится в другое место).
TLS_CHECK="${TLS_CHECK:-1}"

case "$SITE_HOST" in *[!a-z0-9.-]*|'') echo "SITE_HOST: домен латиницей, без схемы и «/»" >&2; exit 1 ;; esac
for v in WEB_DIR PHP_BIN; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done

# 1. Без действительного сертификата https включать нельзя: админка после входа уведёт на https
#    и не откроется. curl без -k проверяет цепочку и имя в сертификате.
if [ "$TLS_CHECK" = 1 ]; then
  curl -sS -o /dev/null --max-time 30 "https://$SITE_HOST/" || {
    echo "https://$SITE_HOST/ не отвечает с действительным сертификатом — сначала выпустите SSL в Beget («Сайты → SSL-сертификаты»)" >&2
    exit 1
  }
  echo "https://$SITE_HOST/: сертификат действителен"
fi

# 2. Переключение на сервере: переменные и скрипт уходят через stdin.
{
  for v in SITE_HOST WEB_DIR PHP_BIN; do printf '%s=%q\n' "$v" "${!v}"; done
  cat "$HERE/server/https-remote.sh"
} | $SSH_CMD 'bash -s'
