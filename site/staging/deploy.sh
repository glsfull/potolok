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
ENABLE_LEAD_QUEUE="${ENABLE_LEAD_QUEUE:-0}"
QUEUE_SCHEDULER="${QUEUE_SCHEDULER:-crontab}"
WITH_CRM_PDF="${WITH_CRM_PDF:-0}"

[[ "$DB_PREFIX" =~ ^[a-z][a-z0-9_]*_$ ]] || { echo "DB_PREFIX: латиница и «_» на конце" >&2; exit 1; }
case "$DB_PREFIX" in oc_|potolki_) echo "DB_PREFIX: укажите префикс стенда" >&2; exit 1 ;; esac
case "$WITH_SQL" in 0|1) ;; *) echo "WITH_SQL — 0 или 1" >&2; exit 1 ;; esac
case "$ENABLE_LEAD_QUEUE:$WITH_SQL" in 0:*|1:1) ;; *) echo "ENABLE_LEAD_QUEUE=1 требует WITH_SQL=1" >&2; exit 1 ;; esac
case "$QUEUE_SCHEDULER" in crontab|external) ;; *) echo "QUEUE_SCHEDULER — crontab или external" >&2; exit 1 ;; esac
case "$WITH_CRM_PDF:$WITH_SQL" in 0:*|1:1) ;; *) echo "WITH_CRM_PDF=1 требует WITH_SQL=1" >&2; exit 1 ;; esac
for v in WEB_DIR DB_NAME MY_CNF STORAGE_DIR; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done

STAGE="$(mktemp -d)"
ARCHIVE="$(mktemp)"
trap 'rm -rf "$STAGE" "$ARCHIVE"' EXIT
mkdir -p "$STAGE/theme" "$STAGE/sql"
cp -R "$HERE/theme/potolki" "$STAGE/theme/potolki"
cp -R "$HERE/ocstore" "$STAGE/ocstore"
cp "$HERE/server/lead-worker.php" "$STAGE/lead-worker.php"
if [ "$WITH_CRM_PDF" = 1 ]; then
  mkdir "$STAGE/crm-pdf"
  cp "$HERE/server/composer.json" "$HERE/server/composer.lock" "$STAGE/crm-pdf/"
fi
# Версии статики («?v=ХЕШ»), как на боевом.
command -v node >/dev/null || { echo "нужен node (версии статики: stamp-assets.mjs)" >&2; exit 1; }
node "$ROOT/site/production/stamp-assets.mjs" "$STAGE/theme/potolki"
node "$ROOT/site/production/build-scene.mjs" "$STAGE/potolok-v-razreze" --staging
sed "s/\`oc_/\`$DB_PREFIX/g" "$HERE/sql/remove-ocstore-demo.sql" > "$STAGE/sql/remove-ocstore-demo.sql"
sed "s/\`oc_/\`$DB_PREFIX/g" "$ROOT/site/production/sql/stage-4.sql" > "$STAGE/sql/stage-4.sql"
if [ "$WITH_SQL" = 1 ]; then
  for f in np-schema.sql np-seed.sql np-calc-prices.sql np-blog-routes.sql np-blog.sql np-seo.sql np-search.sql np-sitemap.sql np-redirect.sql np-metro.sql np-reviews.sql np-portfolio.sql np-promo.sql np-landing.sql np-crm-stages.sql; do
    # Только имена таблиц в обратных кавычках: `oc_np_…` → `stg_np_…`.
    sed "s/\`oc_/\`$DB_PREFIX/g" "$HERE/sql/$f" > "$STAGE/sql/$f"
  done
  node "$HERE/sql/build-metro.mjs" | sed "s/\`oc_/\`$DB_PREFIX/g" > "$STAGE/sql/np-metro-stations.sql"
  node "$HERE/sql/build-keywords.mjs" | sed "s/\`oc_/\`$DB_PREFIX/g" > "$STAGE/sql/np-keywords.sql"
  for f in potolki-frame.sql potolki-pages.sql; do
    sed "s/\`oc_/\`$DB_PREFIX/g" "$ROOT/site/production/sql/$f" > "$STAGE/sql/$f"
  done
fi
tar czf "$ARCHIVE" -C "$STAGE" .
echo "архив: $(wc -c < "$ARCHIVE") байт"

$SSH_CMD "cd ~ && cat > .staging-deploy.tgz" < "$ARCHIVE"

{
  for v in WEB_DIR DB_NAME DB_PREFIX MY_CNF STORAGE_DIR WITH_SQL ENABLE_LEAD_QUEUE QUEUE_SCHEDULER WITH_CRM_PDF; do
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
theme_next=''
scene_next=''
pdf_next=''
cleanup() {
  rm -rf "$NEW" .staging-deploy.tgz
  if [ -n "$theme_next" ]; then rm -rf "$theme_next"; fi
  if [ -n "$scene_next" ]; then rm -rf "$scene_next"; fi
  if [ -n "$pdf_next" ]; then rm -rf "$pdf_next"; fi
}
trap cleanup EXIT
tar xzf .staging-deploy.tgz -C "$NEW"
if [ "$ENABLE_LEAD_QUEUE" = 1 ]; then
  grep -Eiq '^AuthType[[:space:]]+Basic([[:space:]]|$)' "$WEB_DIR/.htaccess" || { echo 'Очередь включается только на закрытом staging' >&2; exit 1; }
  if [ "$QUEUE_SCHEDULER" = crontab ]; then
    command -v crontab >/dev/null || { echo 'Установите crontab или выберите QUEUE_SCHEDULER=external для планировщика хостинга' >&2; exit 1; }
  fi
fi
PHP_BIN="$(command -v php7.4 || command -v php)"
if [ "$WITH_CRM_PDF" = 1 ] && ! {
  [ -f "$STORAGE_DIR/np-crm-pdf/vendor/autoload.php" ] &&
  cmp -s "$NEW/crm-pdf/composer.lock" "$STORAGE_DIR/np-crm-pdf/composer.lock"
}; then
  storage_real="$(realpath "$STORAGE_DIR")"
  web_real="$(realpath "$WEB_DIR")"
  case "$storage_real/" in "$web_real/"*) echo 'Хранилище PDF должно быть вне веб-корня' >&2; exit 1 ;; esac
  composer_path="$(command -v composer)" || { echo 'Для WITH_CRM_PDF=1 нужен Composer' >&2; exit 1; }
  pdf_next="$(mktemp -d "$STORAGE_DIR/.np-crm-pdf.XXXXXXXX")"
  cp "$NEW/crm-pdf/composer.json" "$NEW/crm-pdf/composer.lock" "$pdf_next/"
  COMPOSER_MEMORY_LIMIT=160M "$composer_path" install --working-dir="$pdf_next" \
    --no-dev --no-interaction --no-plugins --no-scripts --no-progress --prefer-dist
  "$PHP_BIN" -r 'require $argv[1]; exit(class_exists("Dompdf\\Dompdf") ? 0 : 1);' "$pdf_next/vendor/autoload.php"
  if [ -d "$STORAGE_DIR/np-crm-pdf" ]; then
    mv "$STORAGE_DIR/np-crm-pdf" "$pdf_next/previous"
  fi
  if ! mv "$pdf_next" "$STORAGE_DIR/np-crm-pdf"; then
    if [ -d "$pdf_next/previous" ]; then mv "$pdf_next/previous" "$STORAGE_DIR/np-crm-pdf"; fi
    exit 1
  fi
  rm -rf "$STORAGE_DIR/np-crm-pdf/previous"
fi
find "$NEW/ocstore" -type f -name '*.php' -print0 | xargs -0 -n1 "$PHP_BIN" -l
"$PHP_BIN" -l "$NEW/lead-worker.php" > /dev/null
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
  for f in np-schema.sql np-seed.sql np-calc-prices.sql; do
    "${mysql[@]}" < "$NEW/sql/$f"
    echo "SQL: $f — применён"
  done
  if [ ! -f "$STORAGE_DIR/.stage-4-blog-innodb" ]; then
    {
      echo "SET SESSION sql_mode = '';"
      for table in article article_description article_to_store seo_url; do
        printf 'ALTER TABLE `%s%s` ENGINE=InnoDB;\n' "$DB_PREFIX" "$table"
      done
    } | "${mysql[@]}"
    touch "$STORAGE_DIR/.stage-4-blog-innodb"
  fi
  "${mysql[@]}" < "$NEW/sql/np-blog-routes.sql"
  "${mysql[@]}" < "$NEW/sql/np-blog.sql"
  "${mysql[@]}" < "$NEW/sql/np-seo.sql"
  "${mysql[@]}" < "$NEW/sql/np-search.sql"
  "${mysql[@]}" < "$NEW/sql/np-sitemap.sql"
  "${mysql[@]}" < "$NEW/sql/np-redirect.sql"
  "${mysql[@]}" < "$NEW/sql/np-metro-stations.sql"
  "${mysql[@]}" < "$NEW/sql/np-keywords.sql"
  "${mysql[@]}" < "$NEW/sql/np-metro.sql"
  "${mysql[@]}" < "$NEW/sql/np-reviews.sql"
  "${mysql[@]}" < "$NEW/sql/np-portfolio.sql"
  "${mysql[@]}" < "$NEW/sql/np-promo.sql"
  "${mysql[@]}" < "$NEW/sql/np-landing.sql"
  "${mysql[@]}" < "$NEW/sql/np-crm-stages.sql"
  if [ ! -f "$STORAGE_DIR/.stage-4-approved-pages" ]; then
    for f in potolki-frame.sql potolki-pages.sql; do
      "${mysql[@]}" < "$NEW/sql/$f"
      echo "SQL: $f — применён"
    done
    touch "$STORAGE_DIR/.stage-4-approved-pages"
  fi
fi
has_leads="$("${mysql[@]}" -N -e "SELECT COUNT(*) FROM information_schema.tables
  WHERE table_schema=DATABASE() AND table_name='${DB_PREFIX}np_lead'")"
if [ "$has_leads" = 1 ]; then
  "${mysql[@]}" < "$NEW/sql/stage-4.sql"
fi
rm -rf .staging-prev
mkdir -p .staging-prev
admin=''
for candidate in "$WEB_DIR"/panel-* "$WEB_DIR"/admin; do
  if [ -f "$candidate/config.php" ]; then admin="$candidate"; break; fi
done
while IFS= read -r f; do
  from="$NEW/ocstore/$f"
  dest="$WEB_DIR/$f"
  if [[ "$f" == admin/* ]]; then
    [ -n "$admin" ] || continue
    dest="$admin/${f#admin/}"
  fi
  if [ -f "$dest" ]; then
    mkdir -p ".staging-prev/ocstore/$(dirname "$f")"
    cp -p "$dest" ".staging-prev/ocstore/$f"
  fi
  install -D -m 644 "$from" "$dest"
done < <(cd "$NEW/ocstore" && find . -type f -printf '%P\n')
install -m 600 "$NEW/lead-worker.php" "$STORAGE_DIR/np-lead-worker.php"
if [ -f "$WEB_DIR/.htaccess" ] && ! grep -Fxq '# Защита ответов CRM от кеширования' "$WEB_DIR/.htaccess"; then
  cp -p "$WEB_DIR/.htaccess" ".staging-prev/htaccess-before-crm"
  cat >> "$WEB_DIR/.htaccess" <<'APACHE'

# Защита ответов CRM от кеширования
<IfModule mod_headers.c>
  Header always set Cache-Control "private, no-store" "expr=%{QUERY_STRING} =~ m#(^|&)route=extension(?:/|%2[fF])module(?:/|%2[fF])np_crm(/|%2[fF]|&|$)#"
</IfModule>
APACHE
fi
if [ -f "$WEB_DIR/.htaccess" ] && ! grep -Fxq '# Защита ответов Telegram от кеширования' "$WEB_DIR/.htaccess"; then
  cp -p "$WEB_DIR/.htaccess" ".staging-prev/htaccess-before-telegram"
  cat >> "$WEB_DIR/.htaccess" <<'APACHE'

# Защита ответов Telegram от кеширования
<IfModule mod_headers.c>
  Header always set Cache-Control "private, no-store" "expr=%{QUERY_STRING} =~ m#(^|&)route=api(?:/|%2[fF])np(?:/|%2[fF])telegram(?:&|$)#"
</IfModule>
APACHE
fi
if [ "$ENABLE_LEAD_QUEUE" = 1 ]; then
  comment="# potolok-lead-queue $DB_PREFIX"
  php_path="$(realpath "$PHP_BIN")"
  worker="$(realpath "$STORAGE_DIR/np-lead-worker.php")"
  site="$(realpath "$WEB_DIR")"
  log="$(realpath "$STORAGE_DIR")/np-lead-queue.log"
  for path in "$php_path" "$worker" "$site" "$log"; do
    [[ "$path" =~ ^[A-Za-z0-9._/-]+$ ]] || { echo 'Недопустимый путь для записи в crontab' >&2; exit 1; }
  done
  command="$php_path $worker $site >> $log 2>&1"
  if [ "$QUEUE_SCHEDULER" = crontab ]; then
    if ! LC_ALL=C crontab -l > "$NEW/crontab" 2> "$NEW/cron-error"; then
      grep -qi 'no crontab for' "$NEW/cron-error" || { cat "$NEW/cron-error" >&2; exit 1; }
    fi
    awk -v marker="$comment" 'substr($0, length($0) - length(marker) + 1) != marker' "$NEW/crontab" > "$NEW/crontab.next"
    printf '* * * * * %s %s\n' "$command" "$comment" >> "$NEW/crontab.next"
    crontab "$NEW/crontab.next"
  else
    printf 'Планировщик хостинга, команда на каждую минуту: %s\n' "$command"
  fi
  "${mysql[@]}" <<SQL
INSERT INTO \`${DB_PREFIX}setting\` (store_id, code, \`key\`, value, serialized)
SELECT 0, 'np_lead', 'np_lead_queue_status', '1', 0
WHERE NOT EXISTS (SELECT 1 FROM \`${DB_PREFIX}setting\` WHERE store_id = 0 AND \`key\` = 'np_lead_queue_status');
UPDATE \`${DB_PREFIX}setting\` SET value = '1' WHERE store_id = 0 AND \`key\` = 'np_lead_queue_status';
SQL
  "$PHP_BIN" "$worker" "$site"
fi
THEME="$WEB_DIR/catalog/view/theme/potolki"
SCENE="$WEB_DIR/potolok-v-razreze"
# Новые файлы наследуют ACL каталога сайта. Перенос распакованного архива
# через mv оставил бы ACL домашнего каталога, где у пользователя витрины нет доступа.
theme_next="$(mktemp -d "$(dirname "$THEME")/.potolki-next.XXXXXXXX")"
scene_next="$(mktemp -d "$WEB_DIR/.scene-next.XXXXXXXX")"
prepare_tree() {
  local source="$1" target="$2"
  find "$source" -type d -exec chmod 755 {} +
  find "$source" -type f -exec chmod 644 {} +
  (umask 022; cp -R --no-preserve=mode "$source/." "$target/")
  chmod 755 "$target"
}
prepare_tree "$NEW/theme/potolki" "$theme_next"
prepare_tree "$NEW/potolok-v-razreze" "$scene_next"
if [ -d "$THEME" ]; then mv "$THEME" .staging-prev/theme-potolki; fi
if [ -d "$SCENE" ]; then mv "$SCENE" .staging-prev/; fi
mv "$theme_next" "$THEME"
mv "$scene_next" "$SCENE"
# ocStore использует штатный контроллер default и выбирает дочернюю тему по отдельной настройке.
"${mysql[@]}" <<SQL
UPDATE \`${DB_PREFIX}setting\` SET value = 'default' WHERE store_id = 0 AND \`key\` = 'config_theme';
UPDATE \`${DB_PREFIX}setting\` SET value = 'potolki' WHERE store_id = 0 AND \`key\` = 'theme_default_directory';
SQL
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
