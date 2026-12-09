#!/usr/bin/env bash
# Выкладка staging этапа 2 на Beget по SSH (tar поверх ssh). Ставится поверх стенда,
# установленного site/staging/install.sh:
#
#   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" site/staging/deploy.sh            # тема, 3D-сцена и очистка демо
#   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" WITH_SQL=1 site/staging/deploy.sh # + таблицы np_*
#
# Что выкладывается:
#   site/staging/theme/potolki → $WEB_DIR/catalog/view/theme/potolki (дочерняя тема ocStore);
#   3D-примерочная              → $WEB_DIR/potolok-v-razreze/;
#   WITH_SQL=1: site/staging/sql/np-schema.sql и np-seed.sql — в базу $DB_NAME, префикс oc_
#               в именах таблиц заменяется на $DB_PREFIX (таблицы старого сайта не трогаются);
#   затем очищается кэш ocStore ($STORAGE_DIR/cache) — Twig и настройки перечитываются.
#
# Прошлая версия темы, сцены и снятые с публикации макеты сохраняются вне веб-корня.
# HTML и PHP стенда закрыты Basic-auth (.htaccess стенда); статику (css, js, картинки) nginx
# Beget отдаёт сам, минуя Apache, — в ней не должно быть ничего закрытого (см. README).
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh LOGIN@LOGIN.beget.tech}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"

WEB_DIR="${WEB_DIR:-public_html/staging}"
DB_NAME="${DB_NAME:-dmzacksc_oc6}"
DB_PREFIX="${DB_PREFIX:-stg_}"
MY_CNF="${MY_CNF:-.np-my.cnf}"
STORAGE_DIR="${STORAGE_DIR:-staging-storage}"
WITH_SQL="${WITH_SQL:-0}"

[[ "$DB_PREFIX" =~ ^[a-z][a-z0-9_]*_$ ]] || { echo "DB_PREFIX: латиница и «_» на конце" >&2; exit 1; }
case "$DB_PREFIX" in oc_|potolki_) echo "DB_PREFIX: укажите префикс стенда" >&2; exit 1 ;; esac
case "$WITH_SQL" in 0|1) ;; *) echo "WITH_SQL — 0 или 1" >&2; exit 1 ;; esac
for v in WEB_DIR DB_NAME MY_CNF STORAGE_DIR; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done

STAGE="$(mktemp -d)"
ARCHIVE="$(mktemp)"
trap 'rm -rf "$STAGE" "$ARCHIVE"' EXIT
mkdir -p "$STAGE/theme" "$STAGE/sql"
cp -R "$HERE/theme/potolki" "$STAGE/theme/potolki"
# Версии статики («?v=ХЕШ»), как на боевом.
command -v node >/dev/null || { echo "нужен node (версии статики: stamp-assets.mjs)" >&2; exit 1; }
node "$ROOT/site/production/stamp-assets.mjs" "$STAGE/theme/potolki"
node "$ROOT/site/production/build-scene.mjs" "$STAGE/potolok-v-razreze"
sed "s/\`oc_/\`$DB_PREFIX/g" "$HERE/sql/remove-ocstore-demo.sql" > "$STAGE/sql/remove-ocstore-demo.sql"
sed "s/\`oc_/\`$DB_PREFIX/g" "$ROOT/site/production/sql/stage-4.sql" > "$STAGE/sql/stage-4.sql"
if [ "$WITH_SQL" = 1 ]; then
  for f in np-schema.sql np-seed.sql; do
    # Только имена таблиц в обратных кавычках: `oc_np_…` → `stg_np_…`.
    sed "s/\`oc_/\`$DB_PREFIX/g" "$HERE/sql/$f" > "$STAGE/sql/$f"
  done
fi
tar czf "$ARCHIVE" -C "$STAGE" .
echo "архив: $(wc -c < "$ARCHIVE") байт"

$SSH_CMD "cd ~ && cat > .staging-deploy.tgz" < "$ARCHIVE"

{
  for v in WEB_DIR DB_NAME DB_PREFIX MY_CNF STORAGE_DIR WITH_SQL; do
    printf '%s=%q\n' "$v" "${!v}"
  done
  cat <<'REMOTE'
set -euo pipefail
cd ~
if ! [ -f "$WEB_DIR/config.php" ] ||
   ! grep -Fxq "define('DB_PREFIX', '$DB_PREFIX');" "$WEB_DIR/config.php" ||
   ! grep -Fxq "define('DB_DATABASE', '$DB_NAME');" "$WEB_DIR/config.php"; then
  echo "База или префикс не совпадают с $WEB_DIR/config.php стенда" >&2
  exit 1
fi

NEW="$(mktemp -d .staging-new.XXXXXXXX)"
trap 'rm -rf "$NEW" .staging-deploy.tgz' EXIT
tar xzf .staging-deploy.tgz -C "$NEW"
mysql=(mysql --defaults-file="$MY_CNF" --default-character-set=utf8mb4 "$DB_NAME")
marker="$STORAGE_DIR/.stage-4-stock-cleaned"
if [ ! -f "$marker" ]; then
  mapfile -t tables < <("${mysql[@]}" -N -B -e "SELECT table_name FROM information_schema.tables
    WHERE table_schema=DATABASE() AND LEFT(table_name, ${#DB_PREFIX})='$DB_PREFIX' ORDER BY table_name")
  [ "${#tables[@]}" -gt 0 ] || { echo "В базе нет таблиц $DB_PREFIX" >&2; exit 1; }
  backup="$(mktemp "$STORAGE_DIR/stage-4-db.XXXXXXXX.sql.gz")"
  mysqldump --defaults-file="$MY_CNF" --default-character-set=utf8mb4 --single-transaction "$DB_NAME" "${tables[@]}" |
    gzip > "$backup"
  echo "Копия базы стенда: $backup"
  "${mysql[@]}" < "$NEW/sql/remove-ocstore-demo.sql"
  touch "$marker"
fi
if [ "$WITH_SQL" = 1 ]; then
  for f in np-schema.sql np-seed.sql; do
    "${mysql[@]}" < "$NEW/sql/$f"
    echo "SQL: $f — применён"
  done
fi
has_leads="$("${mysql[@]}" -N -e "SELECT COUNT(*) FROM information_schema.tables
  WHERE table_schema=DATABASE() AND table_name='${DB_PREFIX}np_lead'")"
if [ "$has_leads" = 1 ]; then
  "${mysql[@]}" < "$NEW/sql/stage-4.sql"
fi
rm -rf .staging-prev
mkdir -p .staging-prev
THEME="$WEB_DIR/catalog/view/theme/potolki"
if [ -d "$THEME" ]; then mv "$THEME" .staging-prev/theme-potolki; fi
mv "$NEW/theme/potolki" "$THEME"
if [ -d "$WEB_DIR/potolok-v-razreze" ]; then mv "$WEB_DIR/potolok-v-razreze" .staging-prev/; fi
mv "$NEW/potolok-v-razreze" "$WEB_DIR/"
for path in prototip dizajn image/catalog/demo image/cache/catalog/demo; do
  [ -d "$WEB_DIR/$path" ] || continue
  if [ -z "${archive:-}" ]; then
    mkdir -p .staging-archive
    archive="$(mktemp -d .staging-archive/stage-4.XXXXXXXX)"
  fi
  mkdir -p "$archive/$(dirname "$path")"
  mv "$WEB_DIR/$path" "$archive/$path"
done
find "$STORAGE_DIR/cache" -mindepth 1 -maxdepth 1 ! -name index.html -exec rm -rf {} +
echo 'Выложено'
ls "$WEB_DIR/catalog/view/theme" "$WEB_DIR/potolok-v-razreze"
REMOTE
} | $SSH_CMD 'bash -s'
