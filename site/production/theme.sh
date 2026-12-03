#!/usr/bin/env bash
# Тема витрины боевого сайта natyazhnyye-potolki.ru: Unishop2 ↔ default + дочерняя тема potolki
# (задача #9, вариант «без покупки ключа Unishop2» — docs/stage-2/shablon-bez-pokupki.md).
#
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" site/production/theme.sh                 # что включено
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" MODE=potolki site/production/theme.sh   # default + potolki
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" MODE=unishop2 site/production/theme.sh   # обратно на Unishop2
#
# Что делает (см. site/production/server/theme-remote.sh):
#   MODE=status   — показывает тему витрины, настройки тем default и unishop2, модификации Unishop2;
#                   ничего не меняет;
#   MODE=potolki — только при выключенной модификации «Юнишоп2» (иначе главная — 500, см. ниже):
#                   выкладывает site/staging/theme/potolki в catalog/view/theme/potolki (прошлая
#                   версия — в system/storage/backup-theme/) и PHP-файлы site/staging/ocstore/ поверх
#                   ocStore (приём заявок api/np/lead; заменяемые файлы — в system/storage/backup-ocstore/,
#                   перед выкладкой — php -l), убирает в резерв прежний каталог темы naketano (рабочее
#                   название до 02.12.2026), создаёт недостающие настройки темы
#                   default (значения формы ocStore), включает её с каталогом potolki и делает темой
#                   витрины (config_theme=default);
#   MODE=unishop2 — только при включённой модификации «Юнишоп2»: возвращает config_theme=unishop2.
#                   Файлы potolki и настройки default остаются: обратный переход — без потерь.
# Модификация «Юнишоп2» добавляет на главную модуль uni_home_banner, шаблон которого есть только в теме
# unishop2, — поэтому её включают и выключают в админке («Модификаторы» → «Обновить») или скриптом
# experiments/production_modification.mjs до переключения. Шаблон Unishop2 и модуль «Настройки шаблона»
# (таблица uni_setting) скрипт не удаляет: удаление модуля при включённой модификации даёт 500 на всех
# страницах. Порядок перехода и полного удаления — в docs/stage-2/shablon-bez-pokupki.md.
#
# После переключения главная https://SITE_HOST/ проверяется curl: код 200 и стили выбранной темы
# в HTML (CHECK=0 — не проверять). Пароли не нужны: доступ к MySQL серверная часть берёт из
# config.php на сервере, в окружении MYSQL_PWD, а не в argv. Повторный запуск ничего не меняет.
set -euo pipefail

: "${SSH_CMD:?задайте SSH_CMD, например: ssh FTP_LOGIN@LOGIN.beget.tech}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MODE="${MODE:-status}"
SITE_HOST="${SITE_HOST:-natyazhnyye-potolki.ru}"
WEB_DIR="${WEB_DIR:-.}"
PHP_BIN="${PHP_BIN:-/usr/local/php/cgi/7.4/bin/php}"
CHECK="${CHECK:-1}"

case "$MODE" in status|potolki|unishop2) ;; *) echo "MODE: status, potolki или unishop2" >&2; exit 1 ;; esac
case "$SITE_HOST" in *[!a-z0-9.-]*|'') echo "SITE_HOST: домен латиницей, без схемы и «/»" >&2; exit 1 ;; esac
for v in WEB_DIR PHP_BIN; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done
case "$CHECK" in 0|1) ;; *) echo "CHECK — 0 или 1" >&2; exit 1 ;; esac

# 1. Тема potolki и PHP-файлы едут в том же потоке, что и скрипт: tar.gz в base64 одной строкой.
THEME_B64=''
OCSTORE_B64=''
if [ "$MODE" = potolki ]; then
  [ -f "$ROOT/site/staging/theme/potolki/template/common/header.twig" ] \
    || { echo "нет site/staging/theme/potolki/template/common/header.twig" >&2; exit 1; }
  # Ссылки на CSS/JS/иконки в шаблонах — с «?v=ХЕШ» (site/production/stamp-assets.mjs): nginx Beget
  # отдаёт статику с max-age неделю, и без версии браузер после выкладки держит старый potolki.css.
  command -v node >/dev/null || { echo "нужен node (версии статики: stamp-assets.mjs)" >&2; exit 1; }
  THEME_TMP="$(mktemp -d)"
  trap 'rm -rf "$THEME_TMP"' EXIT
  cp -R "$ROOT/site/staging/theme/potolki" "$THEME_TMP/potolki"
  node "$HERE/stamp-assets.mjs" "$THEME_TMP/potolki"
  THEME_B64="$(tar czf - -C "$THEME_TMP" potolki | base64 | tr -d '\n')"
  [ -f "$ROOT/site/staging/ocstore/catalog/controller/api/np/lead.php" ] \
    || { echo "нет site/staging/ocstore/catalog/controller/api/np/lead.php" >&2; exit 1; }
  OCSTORE_B64="$(tar czf - -C "$ROOT/site/staging/ocstore" . | base64 | tr -d '\n')"
fi

# 2. Переключение на сервере: переменные и скрипт уходят через stdin.
{
  for v in MODE SITE_HOST WEB_DIR PHP_BIN THEME_B64 OCSTORE_B64; do printf '%s=%q\n' "$v" "${!v}"; done
  cat "$HERE/server/theme-remote.sh"
} | $SSH_CMD 'bash -s'

# 3. Проверка витрины: в <head> главной — стили выбранной темы.
[ "$MODE" != status ] && [ "$CHECK" = 1 ] || exit 0
case "$MODE" in
  potolki) MARK='catalog/view/theme/potolki/stylesheet/potolki.css' ;;
  unishop2) MARK='catalog/view/theme/unishop2/' ;;
esac
PAGE="$(mktemp)"
trap 'rm -f "$PAGE"; [ -z "${THEME_TMP:-}" ] || rm -rf "$THEME_TMP"' EXIT
CODE="$(curl -sS -o "$PAGE" -w '%{http_code}' --max-time 60 "https://$SITE_HOST/")" || CODE=000
if [ "$CODE" = 200 ] && grep -qF "$MARK" "$PAGE"; then
  echo "витрина https://$SITE_HOST/: 200, тема $MODE"
else
  echo "витрина https://$SITE_HOST/: код $CODE, в HTML нет $MARK — проверьте сайт. Если модификацию «Юнишоп2»" >&2
  echo "переключали в админке, нажмите «Обновить» в «Модификаторах». Откат: см. docs/stage-2/shablon-bez-pokupki.md" >&2
  exit 1
fi
