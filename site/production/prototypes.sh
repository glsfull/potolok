#!/usr/bin/env bash
# Серые прототипы 11 страниц и 4 экранов CRM и 3D-сцена (этап 2) — на боевой домен, в /prototip/:
#
#   SSH_CMD=… site/production/prototypes.sh            # выложить site/prototypes → $WEB_DIR/prototip
#   SSH_CMD=… REMOVE=1 site/production/prototypes.sh   # убрать /prototip/ (перед запуском сайта)
#
# Зачем на боевом: заказчик смотрит прототипы рядом с живым каркасом витрины, без Basic-auth стенда.
# Прототипы не индексируются: в каждой странице <meta name="robots" content="noindex, nofollow">
# (проверяет site/production/tests/prototypes.test.mjs), в .htaccess — X-Robots-Tag, а до запуска
# весь домен закрыт robots.txt «Disallow: /». Перед открытием сайта для поиска /prototip/ убирают
# (REMOVE=1). Прототипы — статика без форм отправки и без внешних хостов.
#
# Прошлая версия — в system/storage/backup-prototip/ (из веба закрыт system/.htaccess). Пароль не нужен:
# доступ по SSH-ключу или SSH_ASKPASS, как у theme.sh.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh FTP_LOGIN@LOGIN.beget.tech}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SITE_HOST="${SITE_HOST:-natyazhnyye-potolki.ru}"
WEB_DIR="${WEB_DIR:-.}"
REMOVE="${REMOVE:-0}"

case "$SITE_HOST" in *[!a-z0-9.-]*|'') echo "SITE_HOST: домен латиницей, без схемы и «/»" >&2; exit 1 ;; esac
case "$WEB_DIR" in *[!A-Za-z0-9._/-]*|'') echo "WEB_DIR: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
case "$REMOVE" in 0|1) ;; *) echo "REMOVE — 0 или 1" >&2; exit 1 ;; esac

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
if [ "$REMOVE" = 0 ]; then
  # Как site/staging/deploy.sh: прототипы без тестов; в корне сайта DirectoryIndex — index.php.
  cp -R "$ROOT/site/prototypes" "$STAGE/prototip"
  rm -rf "$STAGE/prototip/tests"
  # 3D-сцена «Потолок в разрезе» (раскадровка, ТЗ 2.6.11) — живой прототип рядом с серыми страницами:
  # /prototip/3d/ceiling-3d/. Пути импорта те же, что в репозитории (../calculator/calculator.mjs).
  # Three.js — своя копия в vendor/three/ (MIT, LICENSE рядом): никаких CDN и чужих хостов (152-ФЗ);
  # posters/ — кадры шагов для 2D-варианта (телефоны без WebGL, ?mode=2d, «меньше движения»);
  # photos/ — реалистичные фото шагов для фото-режима по умолчанию (открытые лицензии, авторы —
  # catalog/view/theme/potolki/image/photo/credits.html; собирает experiments/build_photos.py).
  mkdir -p "$STAGE/prototip/3d/ceiling-3d" "$STAGE/prototip/3d/calculator"
  for f in index.html style.css app.mjs scene.mjs room3d.mjs scene-config.json; do
    cp "$ROOT/examples/ceiling-3d/$f" "$STAGE/prototip/3d/ceiling-3d/$f"
  done
  cp -R "$ROOT/examples/ceiling-3d/vendor" "$ROOT/examples/ceiling-3d/posters" "$ROOT/examples/ceiling-3d/photos" "$STAGE/prototip/3d/ceiling-3d/"
  cp "$ROOT/examples/calculator/calculator.mjs" "$STAGE/prototip/3d/calculator/calculator.mjs"
  # .mjs Beget отдаёт без Content-Type, а модульный скрипт браузер без JS-типа не запустит.
  cat > "$STAGE/prototip/.htaccess" <<'HTACCESS'
DirectoryIndex index.html
Options -Indexes
AddType text/javascript .mjs
<IfModule mod_headers.c>
Header set X-Robots-Tag "noindex, nofollow"
<FilesMatch "\.html$">
Header set Cache-Control "no-cache"
</FilesMatch>
</IfModule>
HTACCESS
  # Версии статики: «?v=ХЕШ» в ссылках страниц и в импортах модулей (site/production/stamp-assets.mjs).
  # .css/.mjs nginx Beget кэширует на неделю; без версии 3D-страница брала новый app.mjs со старым
  # style.css — подписи точек без стилей, «всё накладывается». Страницы .html — «no-cache».
  command -v node >/dev/null || { echo "нужен node (версии статики: stamp-assets.mjs)" >&2; exit 1; }
  node "$HERE/stamp-assets.mjs" "$STAGE/prototip"
fi
PROTO_B64=""
[ "$REMOVE" = 1 ] || PROTO_B64="$(tar czf - -C "$STAGE" prototip | base64 | tr -d '\n')"

{
  for v in SITE_HOST WEB_DIR REMOVE PROTO_B64; do printf '%s=%q\n' "$v" "${!v}"; done
  cat <<'REMOTE'
set -euo pipefail
cd ~
cd "$WEB_DIR"
fail() { echo "$*" >&2; exit 1; }
[ -f config.php ] || fail "нет config.php — ocStore не установлен"
grep -q "'https\?://$SITE_HOST/" config.php || fail "в config.php нет адресов $SITE_HOST — это другой сайт"
ts="$(date +%Y%m%d-%H%M%S)"
mkdir -p system/storage/backup-prototip
if [ -d prototip ]; then
  mv prototip "system/storage/backup-prototip/prototip.$ts"
  echo "прошлая версия: system/storage/backup-prototip/prototip.$ts"
fi
if [ "$REMOVE" = 1 ]; then
  echo "прототипы убраны с https://$SITE_HOST/prototip/"
else
  NEW="system/storage/.prototip-new"
  rm -rf "$NEW"
  mkdir -p "$NEW"
  printf '%s' "$PROTO_B64" | base64 -d | tar xzf - -C "$NEW"
  mv "$NEW/prototip" prototip
  rmdir "$NEW"
  echo "прототипы выложены: https://$SITE_HOST/prototip/ ($(find prototip -name '*.html' | wc -l) страниц)"
fi
REMOTE
} | $SSH_CMD 'bash -s'

# Проверка снаружи: страницы открываются (или уже нет), заголовок X-Robots-Tag на месте.
if command -v curl > /dev/null; then
  for path in prototip/ prototip/crm/ prototip/glavnaya.html prototip/3d/ceiling-3d/; do
    code="$(curl -s -o /dev/null -w '%{http_code}' "https://$SITE_HOST/$path" || true)"
    echo "https://$SITE_HOST/$path: $code"
  done
fi
