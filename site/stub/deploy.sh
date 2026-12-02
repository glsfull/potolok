#!/usr/bin/env bash
# Выкладка заглушки на Beget по SSH (tar поверх ssh, rsync на своей машине не нужен).
#
#   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" BASE_URL=https://natyazhnyye-potolki.ru/ site/stub/deploy.sh
#   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" BASE_URL=https://naketano.ru/ STAND=1 site/stub/deploy.sh
#
# SSH_CMD   — команда, которой последним аргументом передаётся команда для сервера.
# BASE_URL  — адрес сайта со слешем на конце; попадает в config.php, если его ещё нет.
# STAND=1   — тестовый стенд: noindex на всех страницах, robots.txt «Disallow: /», без sitemap.xml.
# SITE_DIR  — каталог сайта от домашнего каталога SSH-пользователя (по умолчанию «.»:
#             у пользователя сайта на Beget домашний каталог и есть каталог сайта).
#
# Что делает:
#   1. Пакует public_html и private (без private/config.php и private/storage).
#   2. Распаковывает на сервере в .deploy-new, переносит туда config.php, storage
#      и файлы подтверждения Яндекса и Google (yandex_*.html, google*.html).
#   3. Если config.php на сервере нет — создаёт минимальный (base_url, адрес отправителя,
#      noindex для стенда). Секреты (MySQL, Telegram) вписываются в него вручную.
#   4. Меняет каталоги местами. Прошлая версия остаётся в .deploy-prev/ (вне веб-корня);
#      откат — вернуть оттуда public_html и private (storage перенести обратно).
#      Каталоги public_html/staging и public_html/stand-* (этап 2) переносятся в новую
#      версию без изменений: их выкладывает site/staging/deploy.sh.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh LOGIN@LOGIN.beget.tech}"
: "${BASE_URL:?задайте BASE_URL, например: https://natyazhnyye-potolki.ru/}"
STAND="${STAND:-0}"
SITE_DIR="${SITE_DIR:-.}"

case "$BASE_URL" in
  https://*/) ;;
  *) echo "BASE_URL должен начинаться с https:// и заканчиваться слешем" >&2; exit 1 ;;
esac
HOST="${BASE_URL#https://}"
HOST="${HOST%%/*}"
case "$HOST" in
  *[!a-z0-9.-]*|'') echo "в BASE_URL неверное имя хоста: $HOST" >&2; exit 1 ;;
esac
case "$STAND" in 0|1) ;; *) echo "STAND — 0 или 1" >&2; exit 1 ;; esac
NOINDEX=false
[ "$STAND" = 1 ] && NOINDEX=true

STUB_DIR="$(cd "$(dirname "$0")" && pwd)"
ARCHIVE="$(mktemp)"
trap 'rm -f "$ARCHIVE"' EXIT
tar czf "$ARCHIVE" -C "$STUB_DIR" \
  --exclude=private/config.php --exclude=private/storage \
  public_html private
echo "архив: $(wc -c < "$ARCHIVE") байт"

$SSH_CMD "cd '$SITE_DIR' && cat > .deploy.tgz" < "$ARCHIVE"

$SSH_CMD "set -e
cd '$SITE_DIR'
rm -rf .deploy-new
mkdir .deploy-new
tar xzf .deploy.tgz -C .deploy-new
rm -f .deploy.tgz
NEW=.deploy-new
for f in public_html/yandex_*.html public_html/google*.html; do
  if [ -f \"\$f\" ]; then cp -p \"\$f\" \$NEW/public_html/; fi
done
if [ -f private/config.php ]; then
  cp -p private/config.php \$NEW/private/config.php
else
  cat > \$NEW/private/config.php <<'PHP'
<?php
// Создан site/stub/deploy.sh. Секреты (MySQL, Telegram) — по образцу config.sample.php.
return [
    'base_url' => '$BASE_URL',
    'noindex'  => $NOINDEX,
    'mail'     => ['from' => 'no-reply@$HOST'],
];
PHP
fi
# На Beget права раздаются через ACL: группа в mode — это маска ACL. 640 даёт веб-серверу
# чтение config.php, 770 — запись в storage; посторонним доступа нет (other::---).
chmod 640 \$NEW/private/config.php
if [ -d private/storage ]; then mv private/storage \$NEW/private/storage; else mkdir \$NEW/private/storage; fi
chmod 770 \$NEW/private/storage
if [ '$STAND' = 1 ]; then
  printf 'User-agent: *\nDisallow: /\n' > \$NEW/public_html/robots.txt
  rm -f \$NEW/public_html/sitemap.xml
fi
# Стенды этапа 2 (staging ocStore и прототипы) живут в веб-корне, но выкладываются
# своими скриптами (site/staging/deploy.sh): переносим их в новую версию как есть.
for d in public_html/staging public_html/stand-*; do
  if [ -d \"\$d\" ]; then mv \"\$d\" \$NEW/public_html/; fi
done
rm -rf .deploy-prev
mkdir .deploy-prev
if [ -d public_html ]; then mv public_html .deploy-prev/; fi
if [ -d private ]; then mv private .deploy-prev/; fi
mv \$NEW/public_html \$NEW/private .
rmdir \$NEW
echo 'выложено:'; ls -la public_html private | head -40"
