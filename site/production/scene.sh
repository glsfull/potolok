#!/usr/bin/env bash
# Рабочая 3D-примерочная отдельно от архива макетов.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SITE_HOST="${SITE_HOST:-natyazhnyye-potolki.ru}"
WEB_DIR="${WEB_DIR:-.}"
case "$SITE_HOST" in *[!a-z0-9.-]*|'') echo "Недопустимый SITE_HOST" >&2; exit 1 ;; esac
case "$WEB_DIR" in *[!A-Za-z0-9._/-]*|'') echo "Недопустимый WEB_DIR" >&2; exit 1 ;; esac

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
node "$HERE/build-scene.mjs" "$STAGE/potolok-v-razreze"
SCENE="$(tar czf - -C "$STAGE" potolok-v-razreze | base64 | tr -d '\n')"
{
  for v in SITE_HOST WEB_DIR SCENE; do printf '%s=%q\n' "$v" "${!v}"; done
  cat <<'REMOTE'
set -euo pipefail
cd ~
cd "$WEB_DIR"
[ -f config.php ] && grep -Fq "://$SITE_HOST/" config.php || {
  echo "В config.php нет адреса $SITE_HOST" >&2
  exit 1
}
NEW="$(mktemp -d system/storage/stage-4-scene.XXXXXXXX)"
trap 'rm -rf "$NEW"' EXIT
printf '%s' "$SCENE" | base64 -d | tar xzf - -C "$NEW"
if [ -d potolok-v-razreze ]; then
  BACKUP="$(mktemp -d system/storage/backup-scene.XXXXXXXX)"
  mv potolok-v-razreze "$BACKUP/"
  echo "Копия предыдущей примерочной: $BACKUP/potolok-v-razreze"
fi
if ! mv "$NEW/potolok-v-razreze" potolok-v-razreze; then
  if [ -n "${BACKUP:-}" ]; then mv "$BACKUP/potolok-v-razreze" .; fi
  exit 1
fi
REMOTE
} | $SSH_CMD 'bash -s'
