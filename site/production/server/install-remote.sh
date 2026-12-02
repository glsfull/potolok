# Выполняется на сервере Beget: site/production/install.sh передаёт этот файл в «bash -s»,
# предварив его строками VAR=значение. Вручную не запускать.
#
# Ставит ocStore из $PKG_DIR/upload в каталог сайта $WEB_DIR. Таблицы — с префиксом $DB_PREFIX:
# установщик ocStore переписывает префикс во всех DROP/CREATE/INSERT дампа, поэтому таблицы
# с другими префиксами в той же базе не затрагиваются.
set -euo pipefail

: "${SITE_HOST:?}" "${SITE_SCHEME:?}" "${WEB_DIR:?}" "${DB_HOST:?}" "${DB_NAME:?}" "${DB_USER:?}" "${DB_PASSWORD:?}"
: "${DB_PREFIX:?}" "${ADMIN_USER:?}" "${ADMIN_PASS:?}" "${ADMIN_EMAIL:?}" "${PHP_BIN:?}"
: "${STORE_NAME:?}" "${PKG_DIR:?}" "${NP_WRAPPER_B64:?}"

cd ~
cd "$WEB_DIR"
SITE_DIR="$(pwd -P)"
fail() { echo "$*" >&2; exit 1; }
# Временный каталог с дистрибутивом удаляется при любом исходе.
trap 'rm -rf "$SITE_DIR/$PKG_DIR"' EXIT
# Пароль MySQL — через окружение: в списке процессов его не видно, файл не создаётся.
export MYSQL_PWD="$DB_PASSWORD"
sql() { mysql --default-character-set=utf8 -h "$DB_HOST" -u "$DB_USER" "$@"; }

# 1. Проверки: ставим только в пустой каталог, где лежит лишь заглушка Beget.
[ -f "$PKG_DIR/upload/index.php" ] || fail "нет дистрибутива в $PKG_DIR/upload"
[ -f "$PKG_DIR/upload/system/storage/vendor/react/promise/src/functions_include.php" ] ||
  fail "в дистрибутиве не хватает vendor-пакетов"
[ -e config.php ] && fail "config.php уже есть — ocStore установлен, повторная установка не делается"
if [ -e index.php ] && ! grep -q 'Новый сайт успешно создан' index.php; then
  fail "index.php — не заглушка Beget; в каталоге чужой сайт, установка остановлена"
fi
for f in $(ls -A); do
  case "$f" in cgi-bin|index.php|"$PKG_DIR") ;; *) fail "в каталоге сайта есть $f — ожидалась только заглушка Beget" ;; esac
done
"$PHP_BIN" -v | head -1
EXISTING=$(sql -N -e \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_name LIKE '${DB_PREFIX//_/\\_}%'")
[ "$EXISTING" = 0 ] || fail "в базе $DB_NAME уже есть таблицы $DB_PREFIX* ($EXISTING шт.) — установка не повторяется"

# 2. Файлы ocStore вместо заглушки Beget («Новый сайт успешно создан»).
rm -f index.php
# Переносим содержимое, а не «cp -a upload/. .»: на Beget каталог сайта принадлежит root,
# и cp -a падает на попытке выставить время самому каталогу «.» (Operation not permitted).
find "$PKG_DIR/upload" -mindepth 1 -maxdepth 1 -exec mv -t . {} +
echo "$NP_WRAPPER_B64" | base64 -d > install/np-cli-install.php

# 3. Установщик ocStore: пароли MySQL и админа — через окружение, а не в argv.
DB_HOST="$DB_HOST" DB_USER="$DB_USER" DB_PASSWORD="$DB_PASSWORD" DB_NAME="$DB_NAME" DB_PREFIX="$DB_PREFIX" \
ADMIN_USER="$ADMIN_USER" ADMIN_PASS="$ADMIN_PASS" ADMIN_EMAIL="$ADMIN_EMAIL" HTTP_SERVER="$SITE_SCHEME://$SITE_HOST/" \
  "$PHP_BIN" -d memory_limit=256M install/np-cli-install.php
rm -rf install php.ini

# 4. Установщик, как и веб-установщик ocStore (install/controller/install/step_3.php), пишет один
# адрес $SITE_SCHEME://$SITE_HOST/ и в HTTP_*, и в HTTPS_*. https нельзя ставить до выпуска SSL:
# админка строит защищённые ссылки от HTTPS_SERVER, и после входа уводит на https://…/admin/.
# Переход на https после выпуска сертификата — site/production/README.md.
chmod 640 config.php admin/config.php

# 5. Штатный .htaccess ocStore: ЧПУ, запрет .twig/.ini/.log/.txt и system/storage.
mv .htaccess.txt .htaccess
# До запуска сайт не индексируется: в базе демо-товары ocStore. Штатный robots.txt — в дистрибутиве.
printf '# До запуска сайта. При запуске вернуть штатный robots.txt ocStore (site/production/README.md).\nUser-agent: *\nDisallow: /\n' > robots.txt

# 6. Название магазина и имя администратора вместо «John Doe» установщика. Ошибки PHP — только
# в журнал (system/storage/logs/error.log), без вывода на страницы: на боевом сайте Notice
# виджетов ocStore (например «Домовой» на рабочем столе админки) не должны попадать в HTML.
sql "$DB_NAME" <<SQL
UPDATE \`${DB_PREFIX}setting\` SET value='$STORE_NAME' WHERE store_id=0 AND \`key\` IN ('config_name','config_meta_title');
UPDATE \`${DB_PREFIX}setting\` SET value='0' WHERE store_id=0 AND \`key\`='config_error_display';
UPDATE \`${DB_PREFIX}setting\` SET value='1' WHERE store_id=0 AND \`key\`='config_error_log';
UPDATE \`${DB_PREFIX}user\` SET firstname='$ADMIN_USER', lastname='' WHERE user_id=1;
SQL

TABLES=$(sql -N -e \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_name LIKE '${DB_PREFIX//_/\\_}%'")
echo "готово: $SITE_SCHEME://$SITE_HOST/ (админка: $SITE_SCHEME://$SITE_HOST/admin/, логин $ADMIN_USER), таблиц $DB_PREFIX*: $TABLES"
