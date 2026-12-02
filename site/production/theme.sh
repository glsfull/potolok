#!/usr/bin/env bash
# Тема витрины боевого сайта natyazhnyye-potolki.ru: Unishop2 ↔ default + дочерняя тема naketano
# (задача #9, вариант «без покупки ключа Unishop2» — docs/stage-2/shablon-bez-pokupki.md).
#
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" site/production/theme.sh                 # что включено
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" MODE=naketano site/production/theme.sh   # default + naketano
#   SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" MODE=unishop2 site/production/theme.sh   # обратно на Unishop2
#
# Что делает (см. site/production/server/theme-remote.sh):
#   MODE=status   — показывает тему витрины, настройки тем default и unishop2, модификации Unishop2;
#                   ничего не меняет;
#   MODE=naketano — только при выключенной модификации «Юнишоп2» (иначе главная — 500, см. ниже):
#                   выкладывает site/staging/theme/naketano в catalog/view/theme/naketano (прошлая
#                   версия — в system/storage/backup-theme/), создаёт недостающие настройки темы
#                   default (значения формы ocStore), включает её с каталогом naketano и делает темой
#                   витрины (config_theme=default);
#   MODE=unishop2 — только при включённой модификации «Юнишоп2»: возвращает config_theme=unishop2.
#                   Файлы naketano и настройки default остаются: обратный переход — без потерь.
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

case "$MODE" in status|naketano|unishop2) ;; *) echo "MODE: status, naketano или unishop2" >&2; exit 1 ;; esac
case "$SITE_HOST" in *[!a-z0-9.-]*|'') echo "SITE_HOST: домен латиницей, без схемы и «/»" >&2; exit 1 ;; esac
for v in WEB_DIR PHP_BIN; do
  case "${!v}" in *[!A-Za-z0-9._/-]*|'') echo "$v: допустимы латиница, цифры, . _ / -" >&2; exit 1 ;; esac
done
case "$CHECK" in 0|1) ;; *) echo "CHECK — 0 или 1" >&2; exit 1 ;; esac

# 1. Тема naketano едет в том же потоке, что и скрипт: tar.gz в base64 одной строкой (~60 КБ).
THEME_B64=''
if [ "$MODE" = naketano ]; then
  [ -f "$ROOT/site/staging/theme/naketano/template/common/header.twig" ] \
    || { echo "нет site/staging/theme/naketano/template/common/header.twig" >&2; exit 1; }
  THEME_B64="$(tar czf - -C "$ROOT/site/staging/theme" naketano | base64 | tr -d '\n')"
fi

# 2. Переключение на сервере: переменные и скрипт уходят через stdin.
{
  for v in MODE SITE_HOST WEB_DIR PHP_BIN THEME_B64; do printf '%s=%q\n' "$v" "${!v}"; done
  cat "$HERE/server/theme-remote.sh"
} | $SSH_CMD 'bash -s'

# 3. Проверка витрины: в <head> главной — стили выбранной темы.
[ "$MODE" != status ] && [ "$CHECK" = 1 ] || exit 0
case "$MODE" in
  naketano) MARK='catalog/view/theme/naketano/stylesheet/naketano.css' ;;
  unishop2) MARK='catalog/view/theme/unishop2/' ;;
esac
PAGE="$(mktemp)"
trap 'rm -f "$PAGE"' EXIT
CODE="$(curl -sS -o "$PAGE" -w '%{http_code}' --max-time 60 "https://$SITE_HOST/")" || CODE=000
if [ "$CODE" = 200 ] && grep -qF "$MARK" "$PAGE"; then
  echo "витрина https://$SITE_HOST/: 200, тема $MODE"
else
  echo "витрина https://$SITE_HOST/: код $CODE, в HTML нет $MARK — проверьте сайт. Если модификацию «Юнишоп2»" >&2
  echo "переключали в админке, нажмите «Обновить» в «Модификаторах». Откат: см. docs/stage-2/shablon-bez-pokupki.md" >&2
  exit 1
fi
