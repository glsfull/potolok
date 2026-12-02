# Выполняется на сервере Beget: site/staging/install.sh передаёт этот файл в «bash -s»,
# предварив его строками VAR=значение. Вручную не запускать.
#
# Ставит ocStore в $WEB_DIR (каталог внутри веб-корня), таблицы — с префиксом $DB_PREFIX
# в существующей базе (таблицы старого сайта с префиксом oc_ не затрагиваются:
# установщик ocStore переписывает префикс во всех DROP/CREATE/INSERT дампа).
# Пароли генерируются здесь же и сохраняются только на сервере, в $ACCESS_FILE (chmod 600).
set -euo pipefail

: "${SRC_DIR:?}" "${WEB_DIR:?}" "${HTTP_SERVER:?}" "${DB_NAME:?}" "${DB_PREFIX:?}"
: "${PHP_BIN:?}" "${MY_CNF:?}" "${ADMIN_DIR:?}" "${ADMIN_USER:?}" "${ADMIN_EMAIL:?}"
: "${NP_FILES_B64:?}" "${BASIC_USER:?}" "${STORAGE_DIR:?}" "${ACCESS_FILE:?}" "${HTPASSWD_FILE:?}" "${REWRITE_BASE:?}"

cd ~
HOME_DIR="$(pwd -P)"
# В архиве тега GitHub каталоги system/storage/vendor/* пустые (пакеты не закоммичены),
# без них ocStore падает на автозагрузке. Восполняются из composer.lock дистрибутива.
if [ ! -f "$SRC_DIR/system/storage/vendor/react/promise/src/functions_include.php" ]; then
  echo "в $SRC_DIR не хватает vendor-пакетов; в каталоге дистрибутива (над upload) выполните:" >&2
  echo "  mv upload/system/storage/vendor/composer/installed.json ../installed.json.orig" >&2
  echo "  composer-php7.4 install --no-dev --no-scripts --no-autoloader --no-interaction" >&2
  exit 1
fi
if [ -e "$WEB_DIR" ]; then
  echo "каталог $WEB_DIR уже есть — установка не повторяется (удалите его вручную, если нужно)" >&2
  exit 1
fi
EXISTING=$(mysql --defaults-file="$MY_CNF" -N -e \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_name LIKE '${DB_PREFIX//_/\\_}%'")
if [ "$EXISTING" != 0 ]; then
  echo "в базе $DB_NAME уже есть таблицы $DB_PREFIX* ($EXISTING шт.) — установка не повторяется" >&2
  exit 1
fi

# 1. Резервная копия базы до установки (вне веб-корня).
mkdir -p backups
chmod 700 backups
DUMP="backups/$DB_NAME-before-staging-$(date +%Y%m%d-%H%M%S).sql.gz"
mysqldump --defaults-file="$MY_CNF" --single-transaction --no-tablespaces "$DB_NAME" | gzip > "$DUMP"
chmod 600 "$DUMP"
echo "дамп базы: $DUMP ($(wc -c < "$DUMP") байт)"

# 2. Файлы ocStore.
cp -r "$SRC_DIR" "$WEB_DIR"
# Обёртка установщика и шаблон .htaccess из репозитория (site/staging/server/files).
echo "$NP_FILES_B64" | base64 -d | tar xz -C "$WEB_DIR"
gen() { "$PHP_BIN" -r 'echo rtrim(strtr(base64_encode(random_bytes(18)), "+/", "-_"), "=");'; }
ADMIN_PASS="$(gen)"
BASIC_PASS="$(gen)"

# 3. Установщик ocStore: пароли MySQL и админа передаются через окружение, а не в argv.
ADMIN_PASS="$ADMIN_PASS" DB_NAME="$DB_NAME" DB_PREFIX="$DB_PREFIX" MY_CNF="$MY_CNF" \
ADMIN_USER="$ADMIN_USER" ADMIN_EMAIL="$ADMIN_EMAIL" HTTP_SERVER="$HTTP_SERVER" \
  "$PHP_BIN" -d memory_limit=256M "$WEB_DIR/install/np-cli-install.php"
rm -rf "$WEB_DIR/install" "$WEB_DIR/php.ini"

# 4. system/storage — вне веб-корня (ТЗ 2.2.6), админка — по нестандартному пути.
mv "$WEB_DIR/system/storage" "$STORAGE_DIR"
mv "$WEB_DIR/admin" "$WEB_DIR/$ADMIN_DIR"
"$PHP_BIN" -r '
  [$_, $web, $admin, $storage, $http] = $argv;
  foreach (["$web/config.php", "$web/$admin/config.php"] as $f) {
    $s = file_get_contents($f);
    $s = preg_replace("#define\(\x27DIR_STORAGE\x27, [^;]+;#", "define(\x27DIR_STORAGE\x27, \x27$storage/\x27);", $s, 1, $n);
    if ($n !== 1) { fwrite(STDERR, "DIR_STORAGE не найден в $f\n"); exit(1); }
    if (strpos($f, "/$admin/") !== false) {
      $s = str_replace(["$web/admin/", "{$http}admin/"], ["$web/$admin/", "$http$admin/"], $s);
    }
    file_put_contents($f, $s);
  }' "$HOME_DIR/$WEB_DIR" "$ADMIN_DIR" "$HOME_DIR/$STORAGE_DIR" "$HTTP_SERVER"
chmod 640 "$WEB_DIR/config.php" "$WEB_DIR/$ADMIN_DIR/config.php"
chmod 770 "$STORAGE_DIR"

# 5. Basic-auth на весь стенд, .htaccess из шаблона.
"$PHP_BIN" -r 'echo $argv[1], ":", password_hash($argv[2], PASSWORD_BCRYPT), "\n";' "$BASIC_USER" "$BASIC_PASS" > "$HTPASSWD_FILE"
chmod 640 "$HTPASSWD_FILE"
sed -e "s#__REWRITE_BASE__#$REWRITE_BASE#g" -e "s#__HTPASSWD__#$HOME_DIR/$HTPASSWD_FILE#g" \
  "$WEB_DIR/np-htaccess.tpl" > "$WEB_DIR/.htaccess"
rm -f "$WEB_DIR/np-htaccess.tpl" "$WEB_DIR/.htaccess.txt"
printf 'User-agent: *\nDisallow: /\n' > "$WEB_DIR/robots.txt"

# 6. ЧПУ, тема по умолчанию — дочерняя potolki, сайт не индексируется.
mysql --defaults-file="$MY_CNF" "$DB_NAME" <<SQL
UPDATE \`${DB_PREFIX}setting\` SET value='1' WHERE \`key\`='config_seo_url';
UPDATE \`${DB_PREFIX}setting\` SET value='potolki' WHERE \`key\`='theme_default_directory';
UPDATE \`${DB_PREFIX}setting\` SET value='Натяжные потолки — staging' WHERE \`key\` IN ('config_name','config_meta_title');
SQL

# 7. Доступы — только на сервере (файловый менеджер Beget: каталог сайта, файл ниже).
umask 077
cat > "$ACCESS_FILE" <<TXT
Staging ocStore 3.0.3.7 — доступы (файл создан site/staging/install.sh $(date +%F)).
Файл не публикуется: он лежит вне веб-корня, права 600. В GitHub пароли не попадают.

Стенд:     $HTTP_SERVER
Basic-auth (окно браузера перед сайтом): $BASIC_USER / $BASIC_PASS
Админка:   ${HTTP_SERVER}$ADMIN_DIR/
Логин админки: $ADMIN_USER / $ADMIN_PASS

База: $DB_NAME, префикс таблиц $DB_PREFIX (таблицы старого сайта oc_* не тронуты).
Резервная копия базы до установки: ~/$DUMP
TXT
chmod 600 "$ACCESS_FILE"
echo "готово: $HTTP_SERVER (доступы — в ~/$ACCESS_FILE)"
