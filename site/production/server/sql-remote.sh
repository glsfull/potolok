# Выполняется на сервере Beget: site/production/sql.sh передаёт этот файл в «bash -s»,
# предварив его строками VAR=значение. Вручную не запускать.
#
# Применяет файлы .sql из архива SQL_B64 к базе ocStore из config.php: `oc_ → `<DB_PREFIX>,
# перед этим — копия таблиц с префиксом (BACKUP=1) в <DIR_STORAGE>/backup-db/, если пользователь SSH
# может туда писать. На боевом сайте storage вынесен из public_html и закрыт ACL: доступ есть только
# у владельца и веб-пользователя, а у SSH-пользователя сайта — нет. Тогда копия — в
# system/storage/backup-db/ (из веба закрыт system/.htaccess; в каталоге свой .htaccess, права 700/600).
# После — очистка кэша данных ocStore (<DIR_CACHE>/cache.*), если он доступен: список языков витрина
# берёт из кэша, а правка базы в обход админки его не сбрасывает. Недоступен — кэш истечёт сам
# (cache_expire в system/config/default.php — 3600 с). Кэш шаблонов (подкаталоги) не трогается.
set -euo pipefail

: "${SITE_HOST:?}" "${WEB_DIR:?}" "${PHP_BIN:?}" "${BACKUP:?}" "${SQL_B64:?}"

cd ~
cd "$WEB_DIR"
fail() { echo "$*" >&2; exit 1; }
[ -f config.php ] || fail "нет config.php — ocStore не установлен"
grep -q "'https\?://$SITE_HOST/" config.php || fail "в config.php нет адресов $SITE_HOST — это другой сайт"

eval "$("$PHP_BIN" -r 'include "config.php";
  foreach (["DB_HOSTNAME", "DB_USERNAME", "DB_DATABASE", "DB_PREFIX", "DB_PASSWORD"] as $k) echo $k, "=", escapeshellarg(constant($k)), "\n";
  $storage = defined("DIR_STORAGE") ? DIR_STORAGE : getcwd() . "/system/storage/";
  echo "DIR_STORAGE=", escapeshellarg(rtrim($storage, "/") . "/"), "\n";
  echo "DIR_CACHE=", escapeshellarg(rtrim(defined("DIR_CACHE") ? DIR_CACHE : $storage . "cache/", "/") . "/"), "\n";')"
export MYSQL_PWD="$DB_PASSWORD"
case "$DB_PREFIX" in *[!A-Za-z0-9_]*|'') fail "DB_PREFIX в config.php: ожидались латиница, цифры и «_»" ;; esac

WORK="system/storage/.sql-apply"
rm -rf "$WORK"
mkdir -p "$WORK"
trap 'rm -rf "$WORK"' EXIT
printf '%s' "$SQL_B64" | base64 -d | tar xzf - -C "$WORK"

if [ "$BACKUP" = 1 ]; then
  LIKE="$(printf '%s' "$DB_PREFIX" | sed 's/_/\\\\_/g')%"
  TABLES="$(mysql -N -B -h "$DB_HOSTNAME" -u "$DB_USERNAME" "$DB_DATABASE" \
    -e "SELECT table_name FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name LIKE '$LIKE' ORDER BY table_name")"
  [ -n "$TABLES" ] || fail "в базе нет таблиц с префиксом $DB_PREFIX"
  if [ -d "$DIR_STORAGE" ] && [ -w "$DIR_STORAGE" ] && [ -x "$DIR_STORAGE" ]; then
    DEST="${DIR_STORAGE}backup-db"
  else
    DEST="system/storage/backup-db"
  fi
  mkdir -p "$DEST"
  chmod 700 "$DEST"
  [ -f "$DEST/.htaccess" ] || printf '%s\n' 'Order Deny,Allow' 'Deny from all' > "$DEST/.htaccess"
  OUT="$DEST/${DB_PREFIX%_}-before-sql-$(date +%Y%m%d-%H%M%S).sql.gz"
  umask 077
  # shellcheck disable=SC2086 # список таблиц — по словам
  mysqldump --single-transaction --default-character-set=utf8mb4 -h "$DB_HOSTNAME" -u "$DB_USERNAME" "$DB_DATABASE" $TABLES | gzip > "$OUT"
  echo "копия базы: $OUT ($(printf '%s\n' "$TABLES" | wc -l) таблиц)"
fi

for f in "$WORK"/sql/*.sql; do
  sed "s/\`oc_/\`$DB_PREFIX/g" "$f" | mysql --default-character-set=utf8mb4 -h "$DB_HOSTNAME" -u "$DB_USERNAME" "$DB_DATABASE" \
    || fail "SQL: $(basename "$f") — ошибка, следующие файлы не применены"
  echo "SQL: $(basename "$f") — применён"
done

# Кэш данных ocStore: файлы cache.<ключ>.<срок> прямо в DIR_CACHE (не в подкаталогах).
if [ -d "$DIR_CACHE" ] && [ -w "$DIR_CACHE" ] && [ -x "$DIR_CACHE" ]; then
  n=0
  for c in "${DIR_CACHE}"cache.*; do
    [ -f "$c" ] || continue
    rm -f "$c" && n=$((n + 1))
  done
  echo "кэш данных ocStore очищен: $n файлов"
else
  echo "кэш данных ocStore ($DIR_CACHE) пользователю SSH недоступен: список языков витрина обновит"
  echo "сама в течение часа (cache_expire 3600 с); настройки и модули макетов кэш не держит — они уже на витрине"
fi
