#!/usr/bin/env bash
# Дизайн-система и макеты этапа 3 (задача #19, флажок F3) — на боевой домен, в /dizajn/:
#
#   SSH_CMD=… site/production/dizajn.sh            # выложить → https://natyazhnyye-potolki.ru/dizajn/
#   SSH_CMD=… REMOVE=1 site/production/dizajn.sh   # убрать /dizajn/ (перед запуском сайта)
#
# Зачем: заказчик смотрит и утверждает брендбук, UI-кит, 11 макетов, состояния, motion и стиль 3D
# в браузере — по ссылке, без сервера на своём компьютере (как прототипы этапа 2 в /prototip/).
#
# Страницы ссылаются на соседние каталоги репозитория: шрифт и фото темы (site/staging/theme/potolki),
# серые прототипы (site/prototypes), 3D-сцену (examples/ceiling-3d) и отчёты (docs/stage-3/*.md).
# Поэтому внутри /dizajn/ повторяется кусок дерева репозитория с теми же относительными путями,
# а /dizajn/index.html ведёт на входную страницу этапа — /dizajn/site/design/.
#
# Не индексируется: в каждой странице <meta name="robots" content="noindex, nofollow">
# (проверяет site/design/tests/design.test.mjs), в .htaccess — X-Robots-Tag, до запуска весь домен
# закрыт robots.txt «Disallow: /». Перед открытием сайта /dizajn/ убирают (REMOVE=1). Внешних хостов нет.
# Прошлая версия — в system/storage/backup-dizajn/. Доступ — по SSH-ключу или SSH_ASKPASS, как у theme.sh.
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
  D="$STAGE/dizajn"
  mkdir -p "$D/site/staging/theme" "$D/examples/ceiling-3d" "$D/examples/calculator" "$D/docs/stage-1" "$D/docs/stage-3" "$D/docs/screenshots"
  # Дизайн-система и макеты — без генераторов и тестов (они нужны только в репозитории)
  cp -R "$ROOT/site/design" "$D/site/design"
  rm -rf "$D/site/design/tests" "$D/site/design/"build-*.mjs
  # Серые прототипы (ссылка «серый прототип» на каждом макете) и их картинки
  cp -R "$ROOT/site/prototypes" "$D/site/prototypes"
  rm -rf "$D/site/prototypes/tests"
  # Шрифт Manrope и фото темы potolki — те же файлы, что на витрине
  cp -R "$ROOT/site/staging/theme/potolki" "$D/site/staging/theme/potolki"
  # 3D-сцена «Потолок в разрезе» (стиль 3D, F3 п. 4) и калькулятор, который она импортирует
  for f in index.html style.css app.mjs scene.mjs room3d.mjs scene-config.json; do
    cp "$ROOT/examples/ceiling-3d/$f" "$D/examples/ceiling-3d/$f"
  done
  cp -R "$ROOT/examples/ceiling-3d/vendor" "$ROOT/examples/ceiling-3d/posters" "$ROOT/examples/ceiling-3d/photos" "$D/examples/ceiling-3d/"
  cp "$ROOT/examples/calculator/calculator.mjs" "$D/examples/calculator/calculator.mjs"
  # Отчёты этапа, на которые ссылаются страницы (браузер покажет Markdown текстом)
  cp "$ROOT"/docs/stage-3/*.md "$D/docs/stage-3/"
  cp "$ROOT/docs/stage-1/logotip.md" "$D/docs/stage-1/"
  cp "$ROOT/docs/screenshots/stage-3-3d-stil-tochki.png" "$D/docs/screenshots/"
  cp "$ROOT"/docs/screenshots/issue-19-*.webp "$D/docs/screenshots/"
  cat > "$D/index.html" <<'HTML'
<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">
<meta http-equiv="refresh" content="0; url=site/design/"><title>Дизайн-система — этап 3</title></head>
<body><a href="site/design/">Дизайн-система и макеты этапа 3</a></body></html>
HTML
  # .mjs, .webm и .md Beget может отдать без нужного типа: модуль не запустится, видео и отчёт скачаются файлом.
  cat > "$D/.htaccess" <<'HTACCESS'
DirectoryIndex index.html
Options -Indexes
AddType text/javascript .mjs
AddType video/webm .webm
AddType image/webp .webp
AddType "text/plain; charset=utf-8" .md
<IfModule mod_headers.c>
Header set X-Robots-Tag "noindex, nofollow"
<FilesMatch "\.html$">
Header set Cache-Control "no-cache"
</FilesMatch>
</IfModule>
HTACCESS
  # Версии статики «?v=ХЕШ» — как у /prototip/: nginx Beget кэширует .css/.js/.mjs на неделю.
  command -v node >/dev/null || { echo "нужен node (версии статики: stamp-assets.mjs)" >&2; exit 1; }
  node "$HERE/stamp-assets.mjs" "$D"
fi
DIZ_B64=""
[ "$REMOVE" = 1 ] || DIZ_B64="$(tar czf - -C "$STAGE" dizajn | base64 | tr -d '\n')"

{
  for v in SITE_HOST WEB_DIR REMOVE DIZ_B64; do printf '%s=%q\n' "$v" "${!v}"; done
  cat <<'REMOTE'
set -euo pipefail
cd ~
cd "$WEB_DIR"
fail() { echo "$*" >&2; exit 1; }
[ -f config.php ] || fail "нет config.php — ocStore не установлен"
grep -q "'https\?://$SITE_HOST/" config.php || fail "в config.php нет адресов $SITE_HOST — это другой сайт"
ts="$(date +%Y%m%d-%H%M%S)"
mkdir -p system/storage/backup-dizajn
if [ -d dizajn ]; then
  mv dizajn "system/storage/backup-dizajn/dizajn.$ts"
  echo "прошлая версия: system/storage/backup-dizajn/dizajn.$ts"
fi
if [ "$REMOVE" = 1 ]; then
  echo "дизайн-система убрана с https://$SITE_HOST/dizajn/"
else
  NEW="system/storage/.dizajn-new"
  rm -rf "$NEW"
  mkdir -p "$NEW"
  printf '%s' "$DIZ_B64" | base64 -d | tar xzf - -C "$NEW"
  mv "$NEW/dizajn" dizajn
  rmdir "$NEW"
  echo "дизайн-система выложена: https://$SITE_HOST/dizajn/ ($(find dizajn/site/design -name '*.html' | wc -l) страниц)"
fi
REMOTE
} | $SSH_CMD 'bash -s'

# Проверка снаружи: страницы открываются (или уже нет), заголовок X-Robots-Tag на месте.
if command -v curl > /dev/null; then
  for path in dizajn/ dizajn/site/design/ dizajn/site/design/maketi/glavnaya.html dizajn/site/design/brendbuk.html; do
    code="$(curl -s -o /dev/null -w '%{http_code}' "https://$SITE_HOST/$path" || true)"
    echo "https://$SITE_HOST/$path: $code"
  done
fi
