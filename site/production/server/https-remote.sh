# Выполняется на сервере Beget: site/production/https.sh передаёт этот файл в «bash -s»,
# предварив его строками VAR=значение. Вручную не запускать.
#
# Переводит адреса установленного ocStore с http://$SITE_HOST/ на https://$SITE_HOST/ и включает
# config_secure. Ничего, кроме адресов этого домена в config.php и admin/config.php и одной
# настройки магазина, не меняет.
set -euo pipefail

: "${SITE_HOST:?}" "${WEB_DIR:?}" "${PHP_BIN:?}"

cd ~
cd "$WEB_DIR"
fail() { echo "$*" >&2; exit 1; }
[ -f config.php ] && [ -f admin/config.php ] || fail "нет config.php или admin/config.php — ocStore не установлен"
grep -q "'https\?://$SITE_HOST/" config.php || fail "в config.php нет адресов $SITE_HOST — это другой сайт"

# 1. Адреса. Копии делаются только если есть что менять, и лежат в system/storage: туда закрыт
#    доступ из веба штатным .htaccess ocStore.
if grep -q "'http://$SITE_HOST/" config.php admin/config.php; then
  ts=$(date +%Y%m%d-%H%M%S)
  mkdir -p system/storage/backup-config
  chmod 700 system/storage/backup-config
  cp -p config.php "system/storage/backup-config/config.php.$ts.bak"
  cp -p admin/config.php "system/storage/backup-config/admin-config.php.$ts.bak"
  chmod 600 system/storage/backup-config/*.bak
  # sed -i пишет файл заново, права 640 сохраняются.
  sed -i "s#'http://$SITE_HOST/#'https://$SITE_HOST/#" config.php admin/config.php
  echo "адреса переведены на https://$SITE_HOST/, копии: system/storage/backup-config/*.$ts.bak"
else
  echo "адреса уже https://$SITE_HOST/"
fi
for f in config.php admin/config.php; do
  "$PHP_BIN" -l "$f" > /dev/null || fail "$f: ошибка синтаксиса после замены, верните копию из system/storage/backup-config/"
done
# grep -c при нуле совпадений выходит с кодом 1, поэтому «|| true».
LEFT=$(cat config.php admin/config.php | grep -c "'http://$SITE_HOST/" || true)
[ "$LEFT" = 0 ] || fail "остались адреса http://$SITE_HOST/: $LEFT"

# 2. «Система → Настройки → Сервер → Использовать SSL». Доступ к MySQL — из config.php,
#    пароль только в окружении.
eval "$("$PHP_BIN" -r 'include "config.php";
  foreach (["DB_HOSTNAME", "DB_USERNAME", "DB_DATABASE", "DB_PREFIX", "DB_PASSWORD"] as $k) echo $k, "=", escapeshellarg(constant($k)), "\n";')"
export MYSQL_PWD="$DB_PASSWORD"
case "$DB_PREFIX" in *[!A-Za-z0-9_]*|'') fail "DB_PREFIX в config.php: ожидались латиница, цифры и «_»" ;; esac
mysql --default-character-set=utf8 -h "$DB_HOSTNAME" -u "$DB_USERNAME" "$DB_DATABASE" <<SQL
UPDATE \`${DB_PREFIX}setting\` SET value='1' WHERE store_id=0 AND \`code\`='config' AND \`key\`='config_secure';
SQL

grep -h "define('HTTPS\?_\(SERVER\|CATALOG\)'" config.php admin/config.php
echo "готово: https://$SITE_HOST/ (админка: https://$SITE_HOST/admin/)"
