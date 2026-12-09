# Staging ocStore 3.0.3.7 (этап 2)

Закрытый стенд будущего сайта на Beget нужен для критерия 5 флажка F2: «staging за Basic-auth, есть Git и деплой» (ТЗ 2.7.1).

- Адрес: `https://naketano.ru/staging/`. Сайт тестовый (ответ заказчика в задаче #9). Боевой домен подключается на этапе 3.
- Рабочая 3D-примерочная после выкладки этапа 4: `https://naketano.ru/staging/potolok-v-razreze/`.
- Окружение Beget:
  - PHP 7.4.33 с ionCube;
  - MySQL 5.7.21. В ТЗ 2.2.1 указан MySQL 8, это расхождение отмечено в отчёте этапа;
  - Apache за nginx.
- Таблицы стенда лежат в базе старого сайта с префиксом `stg_`. Таблицы `oc_*` старого сайта не затрагиваются.
- Доступы хранятся только на сервере, в `~/staging-access.txt` (chmod 600): Basic-auth, путь админки, логин админки. В Git они не попадают.

## Состав

```
site/staging/
├── install.sh                 однократная установка стенда (дамп базы → ocStore → Basic-auth)
├── server/install-remote.sh   серверная часть install.sh (запускается через ssh … bash -s)
├── server/files/              .htaccess стенда, image/.htaccess, обёртка CLI-установщика
├── deploy.sh                  выкладка темы и 3D-сцены, очистка демо, по флажку таблицы np_*
├── theme/potolki/             дочерняя тема: только то, что отличается от default/
├── sql/np-schema.sql          таблицы модулей oc_np_crm_* и oc_np_ceiling3d_* (MySQL 5.7+)
├── sql/np-seed.sql            справочники CRM и настройки 3D-сцены
├── sql/remove-ocstore-demo.sql  удаление штатных демонстрационных записей ocStore
├── lib/routes.mjs             таблица ЧПУ (docs/stage-2/marshruty.json) и проверки
└── tests/                     node:test — схема БД и маршруты (npm test)
```

## Как работаем с Git

1. Код темы, модулей и SQL лежит в репозитории, в `site/staging/`. На сервере ничего не правим руками.
2. Изменения идут через ветку и pull request. Перед слиянием CI ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)) запускает `npm test` на Node 20 и PHP 7.4.
3. После слияния в `main` выкладку делает GitHub Actions ([`deploy-staging.yml`](../../.github/workflows/deploy-staging.yml), раздел «Деплой из GitHub Actions» ниже). Вручную из `main` то же самое делается так:

   ```bash
   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" site/staging/deploy.sh            # тема, 3D-сцена и очистка демо
   SSH_CMD="ssh LOGIN@LOGIN.beget.tech" WITH_SQL=1 site/staging/deploy.sh # и таблицы np_*
   ```

4. Прошлая версия темы и примерочной сохраняется в `~/.staging-prev/`, снятые макеты и штатные демо-файлы ocStore — в `~/.staging-archive/`. Оба каталога находятся вне веб-корня.
5. При первом запуске этапа 4 скрипт сохраняет копию таблиц стенда в `$STORAGE_DIR` и очищает штатное демо. Скрипт проверяет базу и префикс по `config.php`. `WITH_SQL=1` повторно применяет схему и справочники через `CREATE TABLE IF NOT EXISTS` и `INSERT … ON DUPLICATE KEY UPDATE`.

Заглушка (`site/stub/deploy.sh`) при выкладке переносит каталог `public_html/staging` в новую версию без изменений. Поэтому выкладки заглушки и стенда друг другу не мешают.

## Деплой из GitHub Actions

Workflow `Deploy staging` запускается после слияния в `main`, если менялись тема, SQL, `deploy.sh` или 3D-сцена. Его можно запустить и вручную: Actions → Deploy staging → Run workflow. Флажок `with_sql` применяет таблицы `np_*`. Перед выкладкой workflow ещё раз прогоняет `npm test`.

Workflow нужны три секрета репозитория (Settings → Secrets and variables → Actions). Пока их нет, задача падает с сообщением, каких секретов не хватает.

| Секрет | Что положить | Как получить |
|---|---|---|
| `BEGET_SSH_KEY` | Закрытый ключ без пароля, только для деплоя | `ssh-keygen -t ed25519 -N '' -C deploy-staging -f beget-deploy`. Открытую часть `beget-deploy.pub` допишите в `~/.ssh/authorized_keys` на Beget |
| `BEGET_SSH_TARGET` | `LOGIN@LOGIN.beget.tech` | Логин из панели Beget |
| `BEGET_SSH_KNOWN_HOSTS` | Отпечатки сервера | `ssh-keyscan LOGIN.beget.tech` |

Ключ деплоя не зависит от пароля Beget: смена пароля деплой не ломает. Чтобы отозвать доступ CI, удалите строку ключа из `authorized_keys`.

## Установка с нуля

1. Скачайте дистрибутив ocStore 3.0.3.7 по ссылке `https://github.com/ocStore/ocStore/archive/refs/tags/v3.0.3.7.zip`. Его sha256: `f64df51dcf1b57e4886ce468cf4ae5aec4386c917e239dcf8db70f0ab8181ef0`.
2. Распакуйте архив на сервере в `~/np-src/x/` и проверьте sha256.
3. В архиве тега каталоги `system/storage/vendor/*` пустые: пакеты composer не закоммичены, и без них ocStore падает на автозагрузке. Восстановите их по `composer.lock` дистрибутива. Команды выполняются в каталоге над `upload`:

   ```bash
   mv upload/system/storage/vendor/composer/installed.json ../installed.json.orig
   composer-php7.4 install --no-dev --no-scripts --no-autoloader --no-interaction
   ```

4. Создайте `~/.np-my.cnf` (chmod 600) с секцией `[client]`, в которой указаны `user`, `password` и `host`.
5. Запустите `SSH_CMD="ssh LOGIN@LOGIN.beget.tech" site/staging/install.sh`. Скрипт:
   - снимает дамп базы в `~/backups/`;
   - ставит ocStore с префиксом `stg_`;
   - переносит `system/storage` за пределы веб-корня (ТЗ 2.2.6);
   - переносит админку на случайный путь `panel-…`;
   - включает Basic-auth, ЧПУ, `robots.txt` с `Disallow: /` и заголовок `X-Robots-Tag: noindex`.
6. Запустите `deploy.sh` с `WITH_SQL=1`.

## История стенда на 01.12.2026

Проверено после `WITH_SQL=1 site/staging/deploy.sh`, выполненного дважды подряд:

- в базе 34 таблицы `stg_np_*` и 42 внешних ключа; таблиц `oc_np_*` в базе старого сайта нет;
- справочники после второго прогона не задвоились: 3 воронки, 23 этапа, 12 причин отказа, 1 бригада, 2 региона, 38 точек 3D-сцены;
- дочерняя тема `potolki` активна (`theme_default_directory = potolki`): в `<head>` подключён `potolki.css`, шрифт Manrope грузится локально, запросов к Google Fonts нет;
- в `prototip/` выкладывается `.htaccess` с `DirectoryIndex index.html`, потому что в корне стенда индекс — `index.php`.

## Что закрыто паролем

Проверено запросами без пароля и с паролем (`curl -I`):

| Что | Без пароля | С паролем |
|---|---|---|
| Страницы ocStore (`index.php`, ЧПУ), админка | 401 | 200 |
| HTML-файлы и каталоги, включая `/staging/potolok-v-razreze/` после выкладки этапа 4 | 401 | 200 |
| Шаблоны `.twig`, `.htaccess` | 403 | 403 |
| `robots.txt`, `.css`, `.js`, `.png`, `.svg`, `.woff2` | 200 | 200 |

Статику nginx Beget отдаёт сам, минуя Apache и его `.htaccess`. Поэтому стили, скрипты и картинки стенда доступны по прямой ссылке без пароля. Шаблоны `.twig`, логи, `.ini` и `.txt` (кроме `robots.txt`) Apache не отдаёт, а `system/storage` вынесен из веб-корня.
