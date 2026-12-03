# Выполняется на сервере Beget: site/production/theme.sh передаёт этот файл в «bash -s»,
# предварив его строками VAR=значение. Вручную не запускать.
#
# Переключает тему витрины ocStore: MODE=potolki — default + дочерняя тема potolki,
# MODE=unishop2 — обратно на Unishop2, MODE=status — только показывает состояние.
# Меняет только каталог catalog/view/theme/potolki, PHP-файлы из site/staging/ocstore/ (свои файлы
# np/*: приём заявок), прежний каталог темы naketano (уходит в резерв) и настройки config_theme
# и theme_default_*.
set -euo pipefail

: "${MODE:?}" "${SITE_HOST:?}" "${WEB_DIR:?}" "${PHP_BIN:?}"
THEME_B64="${THEME_B64:-}"
OCSTORE_B64="${OCSTORE_B64:-}"

cd ~
cd "$WEB_DIR"
fail() { echo "$*" >&2; exit 1; }
[ -f config.php ] || fail "нет config.php — ocStore не установлен"
grep -q "'https\?://$SITE_HOST/" config.php || fail "в config.php нет адресов $SITE_HOST — это другой сайт"

# Доступ к MySQL — из config.php, пароль только в окружении.
eval "$("$PHP_BIN" -r 'include "config.php";
  foreach (["DB_HOSTNAME", "DB_USERNAME", "DB_DATABASE", "DB_PREFIX", "DB_PASSWORD"] as $k) echo $k, "=", escapeshellarg(constant($k)), "\n";')"
export MYSQL_PWD="$DB_PASSWORD"
case "$DB_PREFIX" in *[!A-Za-z0-9_]*|'') fail "DB_PREFIX в config.php: ожидались латиница, цифры и «_»" ;; esac
S="\`${DB_PREFIX}setting\`"
sql() { mysql --default-character-set=utf8 -N -B -h "$DB_HOSTNAME" -u "$DB_USERNAME" "$DB_DATABASE"; }

# Состояние. Ключ лицензии Unishop2 (theme_unishop2_key) не читается и не выводится.
SETTINGS="$(sql <<SQL
SELECT \`code\`, \`key\`, value FROM $S WHERE store_id=0 AND (\`key\`='config_theme' OR \`code\` IN ('theme_default','theme_unishop2')) AND \`key\`<>'theme_unishop2_key' ORDER BY \`code\`, \`key\`;
SQL
)"
MODS="$(sql <<SQL
SELECT \`code\`, status FROM \`${DB_PREFIX}modification\` WHERE \`code\` LIKE 'UniShop2%' ORDER BY \`code\`;
SQL
)"
UNI_TABLE="$(sql <<SQL
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='${DB_PREFIX}uni_setting';
SQL
)"
get() { printf '%s\n' "$SETTINGS" | awk -F '\t' -v k="$1" '$2 == k { print $3; exit }'; }
has() { printf '%s\n' "$SETTINGS" | awk -F '\t' -v k="$1" '$2 == k { f = 1 } END { exit !f }'; }

echo "тема витрины (config_theme): $(get config_theme)"
echo "default: status=$(get theme_default_status) directory=$(get theme_default_directory)"
echo "unishop2: status=$(get theme_unishop2_status) directory=$(get theme_unishop2_directory)"
echo "модификации Unishop2 (code status): $(printf '%s' "$MODS" | tr '\t\n' ' ;')"
echo "таблица ${DB_PREFIX}uni_setting: $([ "$UNI_TABLE" = 1 ] && echo есть || echo нет)"
echo "каталоги тем: $(ls catalog/view/theme | tr '\n' ' ')"

# Ловушка задачи #9: включённая модификация «Юнишоп2» на каждой странице витрины читает
# uni_setting (catalog/controller/startup/startup.php). Без таблицы — 500 при любой теме.
if printf '%s\n' "$MODS" | grep -q $'^UniShop2 template\t1$' && [ "$UNI_TABLE" != 1 ]; then
  fail "модификация «Юнишоп2» включена, а таблицы ${DB_PREFIX}uni_setting нет — витрина отдаёт 500.
Верните модуль «Настройки шаблона» (Модули → Настройки шаблона → Установить) или отключите модификации
Unishop2 и нажмите «Обновить» в «Модификаторах» — порядок в docs/stage-2/shablon-bez-pokupki.md"
fi
[ "$MODE" = status ] && exit 0

# Модификация «Юнишоп2» привязана к своей теме: catalog/model/design/layout.php в ней добавляет в макет
# «Главная» модуль uni_home_banner (настройки config_unishop2), а его шаблон есть только в теме
# unishop2. С другой темой главная падает с «Could not load template …/uni_home_banner.twig» — 500
# (проверено на боевом сайте 02.12.2026). Поэтому: другая тема — только при выключенной модификации,
# Unishop2 — только при включённой. Статус в базе меняет админка, «Обновить» пересобирает кэш модификаций.
MOD_ON=0
printf '%s\n' "$MODS" | grep -q $'^UniShop2 template\t1$' && MOD_ON=1
MOD_HELP="Дополнения → Модификаторы → «Юнишоп2» → %s, затем «Обновить» (или experiments/production_modification.mjs)"
if [ "$MODE" = potolki ] && [ "$MOD_ON" = 1 ]; then
  fail "модификация «Юнишоп2» включена — с темой default главная отдаёт 500 (модуль uni_home_banner без шаблона).
Сначала отключите её: $(printf "$MOD_HELP" «Отключить»)"
fi
if [ "$MODE" = unishop2 ] && [ "$MOD_ON" = 0 ]; then
  fail "модификация «Юнишоп2» выключена или удалена — тема Unishop2 без неё не работает.
Сначала включите её: $(printf "$MOD_HELP" «Включить»)"
fi

set_theme() {
  sql <<SQL
UPDATE $S SET value='$1' WHERE store_id=0 AND \`code\`='config' AND \`key\`='config_theme';
SQL
}

if [ "$MODE" = unishop2 ]; then
  [ -f catalog/view/theme/unishop2/template/common/header.twig ] || fail "нет catalog/view/theme/unishop2 — Unishop2 не установлен"
  [ "$(get theme_unishop2_status)" = 1 ] || fail "тема unishop2 выключена (theme_unishop2_status) — включите её в «Расширения → Темы»"
  set_theme unishop2
  echo "готово: тема витрины — unishop2"
  exit 0
fi

# MODE=potolki. 1. Файлы темы: новая версия — рядом, прошлая — в system/storage/backup-theme/.
[ -f catalog/view/theme/default/template/common/header.twig ] || fail "нет catalog/view/theme/default — тема default ocStore удалена"
[ -n "$THEME_B64" ] || fail "нет архива темы potolki (THEME_B64)"
NEW="system/storage/.theme-potolki-new"
rm -rf "$NEW"
mkdir -p "$NEW"
printf '%s' "$THEME_B64" | base64 -d | tar xzf - -C "$NEW"
[ -f "$NEW/potolki/template/common/header.twig" ] || fail "архив темы potolki повреждён"
DEST=catalog/view/theme/potolki
if [ -d "$DEST" ] && diff -r "$DEST" "$NEW/potolki" > /dev/null; then
  echo "файлы potolki уже актуальны"
  rm -rf "$NEW"
else
  if [ -d "$DEST" ]; then
    ts=$(date +%Y%m%d-%H%M%S)
    mkdir -p system/storage/backup-theme
    mv "$DEST" "system/storage/backup-theme/potolki.$ts"
    echo "прошлая версия potolki: system/storage/backup-theme/potolki.$ts"
  fi
  mv "$NEW/potolki" "$DEST"
  rm -rf "$NEW"
  echo "файлы potolki выложены в $DEST"
fi

# 1а. /favicon.ico в корне сайта — та же иконка, что в <head> темы (favicon.svg): её без <link> берут
#     браузеры, закладки и Яндекс. Прошлый файл (если был другим) — в system/storage/backup-theme/.
ICO="$DEST/image/favicon.ico"
if [ -f "$ICO" ] && ! cmp -s "$ICO" favicon.ico; then
  if [ -f favicon.ico ]; then
    mkdir -p system/storage/backup-theme
    cp favicon.ico "system/storage/backup-theme/favicon.ico.$(date +%Y%m%d-%H%M%S)"
  fi
  cp "$ICO" favicon.ico
  echo "favicon.ico в корне сайта обновлён"
fi

# 1б. PHP-файлы поверх ocStore (site/staging/ocstore/: только свои файлы np/*). Каждый проверяется
#     php -l до выкладки; заменяемый файл — в system/storage/backup-ocstore/<время>/.
[ -n "$OCSTORE_B64" ] || fail "нет архива PHP-файлов (OCSTORE_B64)"
NEWPHP="system/storage/.ocstore-new"
rm -rf "$NEWPHP"
mkdir -p "$NEWPHP"
printf '%s' "$OCSTORE_B64" | base64 -d | tar xzf - -C "$NEWPHP"
( cd "$NEWPHP" && find . -type f ) | sed 's|^\./||' | while read -r f; do
  case "$f" in catalog/*|system/library/np/*|admin/*) ;; *) fail "лишний файл в архиве PHP: $f" ;; esac
  case "$f" in *.php) "$PHP_BIN" -l "$NEWPHP/$f" > /dev/null || fail "ошибка синтаксиса PHP: $f" ;; esac
done
ts=$(date +%Y%m%d-%H%M%S)
( cd "$NEWPHP" && find . -type f ) | sed 's|^\./||' | while read -r f; do
  if [ -f "$f" ] && cmp -s "$f" "$NEWPHP/$f"; then continue; fi
  if [ -f "$f" ]; then
    mkdir -p "system/storage/backup-ocstore/$ts/$(dirname "$f")"
    cp -p "$f" "system/storage/backup-ocstore/$ts/$f"
  fi
  mkdir -p "$(dirname "$f")"
  cp "$NEWPHP/$f" "$f"
  echo "PHP: выложен $f"
done
rm -rf "$NEWPHP"

# 2. Настройки темы default. После переустановки темы default (её удаляют при установке Unishop2)
#    в базе нет ни одной настройки theme_default_*: витрина с config_theme=default ответила бы
#    «Error: A theme has not been assigned to this store!». Недостающие — значения формы ocStore
#    (admin/controller/extension/theme/default.php), имеющиеся не трогаются; каталог и статус — свои.
DEFAULTS='product_limit 15
product_description_length 100
image_category_width 80
image_category_height 80
image_manufacturer_width 80
image_manufacturer_height 80
image_thumb_width 228
image_thumb_height 228
image_popup_width 500
image_popup_height 500
image_product_width 228
image_product_height 228
image_additional_width 74
image_additional_height 74
image_related_width 80
image_related_height 80
image_compare_width 90
image_compare_height 90
image_wishlist_width 47
image_wishlist_height 47
image_cart_width 47
image_cart_height 47
image_location_width 268
image_location_height 50'
put() {
  printf "DELETE FROM %s WHERE store_id=0 AND \`code\`='theme_default' AND \`key\`='%s';\n" "$S" "$1"
  printf "INSERT INTO %s (store_id, \`code\`, \`key\`, value, serialized) VALUES (0, 'theme_default', '%s', '%s', 0);\n" "$S" "$1" "$2"
}
{
  while read -r k v; do has "theme_default_$k" || put "theme_default_$k" "$v"; done <<< "$DEFAULTS"
  put theme_default_directory potolki
  put theme_default_status 1
} | sql
set_theme default

# 3. Прежний каталог темы naketano (рабочее название до решения заказчика 02.12.2026) — в резерв,
#     после переключения настроек на potolki: каталог темы теперь potolki.
if [ -d catalog/view/theme/naketano ]; then
  mkdir -p system/storage/backup-theme
  mv catalog/view/theme/naketano "system/storage/backup-theme/naketano.legacy.$ts"
  echo "прежний каталог naketano: system/storage/backup-theme/naketano.legacy.$ts"
fi
echo "готово: тема витрины — default, каталог potolki"
