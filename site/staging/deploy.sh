#!/usr/bin/env bash
# Выкладка staging этапа 2 на Beget по SSH (tar поверх ssh). Ставится поверх стенда,
# установленного site/staging/install.sh:
#
#   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" site/staging/deploy.sh            # тема + прототипы
#   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" WITH_SQL=1 site/staging/deploy.sh # + таблицы np_*
#
# Что выкладывается:
#   site/staging/theme/potolki → $WEB_DIR/catalog/view/theme/potolki (дочерняя тема ocStore);
#   site/prototypes             → $WEB_DIR/prototip/ (серые прототипы и экраны CRM);
#   WITH_SQL=1: site/staging/sql/np-schema.sql и np-seed.sql — в базу $DB_NAME, префикс oc_
#               в именах таблиц заменяется на $DB_PREFIX (таблицы старого сайта не трогаются);
#   затем очищается кэш ocStore ($STORAGE_DIR/cache) — Twig и настройки перечитываются.
#
# Прошлая версия темы и прототипов остаётся в ~/.staging-prev/ (вне веб-корня) для отката.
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

case "$DB_PREFIX" in [a-z]*_) ;; *) echo "DB_PREFIX: латиница и «_» на конце" >&2; exit 1 ;; esac
[ "$DB_PREFIX" = oc_ ] && { echo "префикс oc_ занят таблицами старого сайта" >&2; exit 1; }
case "$WITH_SQL" in 0|1) ;; *) echo "WITH_SQL — 0 или 1" >&2; exit 1 ;; esac
for v in WEB_DIR DB_NAME MY_CNF STORAGE_DIR; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done

STAGE="$(mktemp -d)"
ARCHIVE="$(mktemp)"
trap 'rm -rf "$STAGE" "$ARCHIVE"' EXIT
mkdir -p "$STAGE/theme" "$STAGE/sql"
cp -R "$HERE/theme/potolki" "$STAGE/theme/potolki"
# Прототипы — без тестов: на стенд идёт только то, что открывается в браузере.
cp -R "$ROOT/site/prototypes" "$STAGE/prototip"
rm -rf "$STAGE/prototip/tests"
# В корне стенда DirectoryIndex — index.php; для /prototip/ и /prototip/crm/ нужен index.html.
# Basic-auth наследуется из .htaccess стенда.
printf 'DirectoryIndex index.html\nOptions -Indexes\n' > "$STAGE/prototip/.htaccess"
# Версии статики («?v=ХЕШ»), как на боевом: theme.sh и prototypes.sh (site/production/stamp-assets.mjs).
command -v node >/dev/null || { echo "нужен node (версии статики: stamp-assets.mjs)" >&2; exit 1; }
node "$ROOT/site/production/stamp-assets.mjs" "$STAGE/theme/potolki"
node "$ROOT/site/production/stamp-assets.mjs" "$STAGE/prototip"
if [ "$WITH_SQL" = 1 ]; then
  for f in np-schema.sql np-seed.sql; do
    # Только имена таблиц в обратных кавычках: `oc_np_…` → `stg_np_…`.
    sed "s/\`oc_/\`$DB_PREFIX/g" "$HERE/sql/$f" > "$STAGE/sql/$f"
  done
fi
tar czf "$ARCHIVE" -C "$STAGE" .
echo "архив: $(wc -c < "$ARCHIVE") байт"

$SSH_CMD "cat > .staging-deploy.tgz" < "$ARCHIVE"

$SSH_CMD "set -euo pipefail
[ -f '$WEB_DIR/config.php' ] || { echo 'стенд не установлен: нет $WEB_DIR/config.php (site/staging/install.sh)' >&2; exit 1; }
rm -rf .staging-new
mkdir .staging-new
tar xzf .staging-deploy.tgz -C .staging-new
rm -f .staging-deploy.tgz
if [ '$WITH_SQL' = 1 ]; then
  for f in np-schema.sql np-seed.sql; do
    mysql --defaults-file='$MY_CNF' '$DB_NAME' < .staging-new/sql/\$f
    echo \"SQL: \$f — применён\"
  done
  mysql --defaults-file='$MY_CNF' -N -e \"SELECT table_name, table_rows FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_name LIKE '${DB_PREFIX}np%' ORDER BY table_name\"
fi
rm -rf .staging-prev
mkdir -p .staging-prev
THEME='$WEB_DIR/catalog/view/theme/potolki'
if [ -d \"\$THEME\" ]; then mv \"\$THEME\" .staging-prev/theme-potolki; fi
mv .staging-new/theme/potolki \"\$THEME\"
if [ -d '$WEB_DIR/prototip' ]; then mv '$WEB_DIR/prototip' .staging-prev/prototip; fi
mv .staging-new/prototip '$WEB_DIR/prototip'
rm -rf .staging-new
find '$STORAGE_DIR/cache' -mindepth 1 -maxdepth 1 ! -name index.html -exec rm -rf {} +
echo 'выложено:'; ls '$WEB_DIR/catalog/view/theme' '$WEB_DIR/prototip'"
