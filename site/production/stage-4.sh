#!/usr/bin/env bash
# После резервного копирования освобождает публичные URL макетов и чистит демо-записи.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD}"
HERE="$(cd "$(dirname "$0")" && pwd)"
export SITE_HOST="${SITE_HOST:-natyazhnyye-potolki.ru}"
origin="https://$SITE_HOST"

"$HERE/scene.sh"
scene="$(curl -fsS "$origin/potolok-v-razreze/")"
grep -Fq 'data-storefront' <<< "$scene"
module="$(curl -fsS -o /dev/null -w '%{content_type}' "$origin/potolok-v-razreze/scene/app.mjs")"
case "$module" in
  text/javascript*|application/javascript*) ;;
  *) echo "3D-сцена: неверный Content-Type модуля: $module" >&2; exit 1 ;;
esac
BACKUP=1 "$HERE/sql.sh" "$HERE/../staging/sql/remove-ocstore-demo.sql" "$HERE/sql/stage-4.sql"
MODE=potolki "$HERE/theme.sh"
home="$(curl -fsS "$origin/")"
grep -Fq 'href="potolok-v-razreze/"' <<< "$home"
if grep -Fq '/prototip/' <<< "$home"; then
  echo 'На главной остались ссылки на прототип' >&2
  exit 1
fi

WEB_DIR="${WEB_DIR:-.}"
{
  for v in SITE_HOST WEB_DIR; do printf '%s=%q\n' "$v" "${!v}"; done
  cat <<'REMOTE'
set -euo pipefail
cd ~
cd "$WEB_DIR"
[ -f config.php ] && grep -Fq "://$SITE_HOST/" config.php || {
  echo "В config.php нет адреса $SITE_HOST" >&2
  exit 1
}
umask 077
for path in prototip dizajn image/catalog/demo image/cache/catalog/demo; do
  [ -d "$path" ] || continue
  if [ -z "${archive:-}" ]; then
    archive="$(mktemp -d system/storage/backup-stage-4.XXXXXXXX)"
  fi
  mkdir -p "$archive/$(dirname "$path")"
  mv "$path" "$archive/$path"
  echo "Снят с публикации: $path (копия: $archive/$path)"
done
REMOTE
} | $SSH_CMD 'bash -s'

for path in prototip/ prototip/crm/ prototip/3d/ceiling-3d/ dizajn/ dizajn/site/design/maketi/glavnaya.html image/catalog/demo/apple_logo.jpg; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "$origin/$path")"
  case "$status" in
    404|410) ;;
    *) echo "$origin/$path: ожидался 404 или 410, получен $status" >&2; exit 1 ;;
  esac
done
