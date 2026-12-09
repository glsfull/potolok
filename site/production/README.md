# Боевой сайт: ocStore 3.0.3.7 на natyazhnyye-potolki.ru

В задаче #9 заказчик дал доступ к сайту `natyazhnyye-potolki.ru` на Beget и попросил поставить движок ocStore, чтобы потом самому поставить шаблон Unishop2 через админку. Unishop2 3.6.5.2 совместим с ocStore 3.0.x.x.

Здесь лежит скрипт, которым ставился движок, его тесты и порядок действий после установки.

## Старт этапа 4

Состав работ зафиксирован в [плане этапа 4](../../docs/stage-4/README.md). Для перехода на рабочем домене запустите из ветки с изменениями:

```bash
SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" site/production/stage-4.sh
```

Скрипт публикует и проверяет `/potolok-v-razreze/`, снимает резервную копию таблиц сайта, удаляет демо-записи, обновляет ссылки в ocStore и выкладывает тему. Макеты `/prototip/` и `/dizajn/` и файлы штатного каталога `demo` переносятся в каталог с закрытыми правами `system/storage/backup-stage-4.*`. Путь к копии базы выводится в журнале. Старые адреса должны возвращать 404 или 410, а примерочная, главная и страницы услуг должны открываться.

После выкладки проверьте в браузере три режима примерочной, ссылки из главной и услуг, расчёт стоимости, открытие формы замера, портфолио и документы MSD. При откате восстановите из копий только изменённые данные и каталоги, учитывая рабочие заявки, поступившие после сохранения копии.

## Что установлено (02.12.2026)

- **Движок.** Чистый ocStore 3.0.3.7, тот же дистрибутив, что на staging (`site/staging/README.md`, «Установка с нуля»). Он лежит в каталоге сайта `public_html`.
- **Тема и язык.** При установке тема штатная `default`, язык `ru-ru`. Название магазина: «Натяжные потолки». С вечера 02.12.2026 заказчик поставил и включил Unishop2 3.6.8.0 (см. ниже «Unishop2: витрина без стилей и 500»).
- **Админка** на штатном пути `/admin/`:
  - логин и почта администратора взяты из задачи #9;
  - пароль тоже из задачи. Задача открытая, поэтому пароль нужно сменить (см. «Что сделать заказчику»).
- **База.**
  - Таблицы `potolki_*` (159 шт.) лежат в базе старого сайта, рядом с `oc_*` старого сайта (216 шт.) и `stg_*` staging (193 шт.). Чужие таблицы не тронуты: установщик ocStore переписывает префикс во всех `DROP`/`CREATE`/`INSERT`.
  - Отдельной базы для сайта на Beget пока нет. Как перенести в отдельную, описано ниже.
  - Перед установкой снят дамп базы: `~/backups/…-before-potolki-20261202-153729.sql.gz` в основном аккаунте Beget.
- **Файлы и доступ.**
  - Каталог `install/` удалён.
  - `config.php` и `admin/config.php` с правами 640.
  - Включён штатный `.htaccess` ocStore: ЧПУ, запрет `.twig`, `.ini`, `.log`, `.txt`, `system/storage`.
  - `robots.txt` до запуска содержит `Disallow: /`, потому что в базе лежат демо-товары ocStore.
- **Ошибки PHP** пишутся только в журнал `system/storage/logs/error.log` и на страницы не выводятся. Иначе Notice виджета «Домовой» попадал на рабочий стол админки.
- **Адреса в `config.php`: `https://`** (с 02.12.2026, см. ниже «Сайт без стилей и вход в админку»). При установке стояли `http://`: SSL тогда ещё не был выпущен.

## Состояние на 03.12.2026: многостраничный сайт «Натяжные потолки»

По замечаниям заказчика от 02.12.2026, 18:51 (задача #9: «это многостраничник или заглушка?», бренд «Натяжные потолки» вместо «Накетано», формы заявки, яркий подвал, длинная главная, цены «от», минимальный выезд 15 000 ₽):

1. **Тема `potolki` вместо `naketano`** (`theme.sh MODE=potolki`). Прежний каталог `catalog/view/theme/naketano` убран в `system/storage/backup-theme/naketano.legacy.*`. Бренд «Накетано» убран из темы, SQL и прототипов; тест `potolki-frame.test.mjs` это проверяет.
2. **Многостраничный сайт.** Шапка с меню разделов: виды потолков, помещения, цены, освещение, работы, о компании, контакты. **28 страниц «Информации»** (id 3–30) со своими title, description, H1 и текстами — `site/production/pages/pages.mjs`, SQL собирает `pages/build-sql.mjs` → `sql/potolki-pages.sql`. Цены «от» на страницах берутся из прайса калькулятора (`examples/calculator/calculator.mjs`), а не пишутся руками. Поле `noindex` = 1: в ocStore это «индексировать».
3. **Длинная главная:** первый экран, виды, **калькулятор** (тот же расчёт, что `examples/calculator`, копия `javascript/calculator.js`) с формой «Отправить расчёт», помещения, освещение, порядок работ, цены «от», 3D-сцена, районы, о компании, FAQ, форма «Задать вопрос», контакты. **Минимальный заказ — 15 000 ₽** (минимальный выезд мастера или бригады).
4. **Формы заявки** (`template/np/lead_form.twig`): телефон с маской и комментарий, e-mail не спрашиваем; согласие на обработку ПДн; скрытые поля против ботов (`website`, время заполнения). Кнопки «Вызвать замерщика», «Перезвоните мне», «Задать вопрос» открывают модальное окно. Приём — `index.php?route=api/np/lead` (PHP-оверлей `site/staging/ocstore/`, выкладывает `theme.sh` с `php -l` и копией прежних файлов): запись в `np_lead` и `np_lead_event`, письмо на `config_email`, ограничение частоты, проверка Origin/Referer. Без JavaScript форма уходит обычным POST и ведёт на страницу «Спасибо». IP хранится только как хеш.
5. **Значки WhatsApp и Telegram** — оригинальные, **красочный подвал** с 4 колонками ссылок, **блоки приподнимаются при наведении** (без движения при `prefers-reduced-motion`).

Проверка в Chromium (`experiments/production_frame_shots.mjs`): главная, «Матовые потолки», «Цены», «Контакты» на компьютере и телефоне — 200, один H1, нет горизонтальной прокрутки (таблицы цен на телефоне листаются внутри статьи), калькулятор считает «от 19 455 ₽» для 18 м² и 6 светильников, окно заявки открывается, запросов к сторонним хостам нет.

| Главная | Цены | Калькулятор | Окно заявки |
|---|---|---|---|
| ![Главная](../../docs/screenshots/stage-2-production-frame-home-mobile.png) | ![Цены](../../docs/screenshots/stage-2-production-frame-ceny-mobile.png) | ![Калькулятор](../../docs/screenshots/stage-2-production-calc-mobile.png) | ![Окно заявки](../../docs/screenshots/stage-2-production-dialog-mobile.png) |

## Замечания 03.12.2026 по компьютерной версии: «блоки разъехались», 3D «всё накладывается»

**Причина.** nginx Beget отдаёт `.css`, `.js` и `.mjs` сам, мимо `.htaccess`, с заголовком `Cache-Control: max-age=604800`, то есть неделю браузер не спрашивает сервер. Адреса стилей и скриптов не менялись от выкладки к выкладке. Браузер заказчика брал новую разметку и старые файлы из кэша:
- **главная:** прежний `potolki.css` давал пустую первую ячейку сетки, и форма уезжала под текст, а блоки — со своих мест;
- **3D-страница:** новый `app.mjs` со старым `style.css` давал сцену на весь экран без рамки фото.

Оба вида воспроизводятся подменой стилей: `experiments/stale_css_repro.mjs` и `OLD_CSS=… experiments/shot_3d_step.mjs`.

**Исправление.**
1. **Версии статики** — `stamp-assets.mjs`. `theme.sh`, `prototypes.sh` и `dizajn.sh` перед отправкой на сервер дописывают `?v=ХЕШ` к ссылкам на свои CSS, JS, модули и иконки. Хеш — по содержимому всех файлов. Изменился файл — изменился адрес, и браузер берёт свежую версию; пока файлы те же, кэш работает как раньше.
2. **Страницы `/prototip/*.html`** отдаются с `Cache-Control: no-cache`, поэтому ссылки с новой версией видны сразу.
3. **По пунктам замечания** (`potolki.css`, шаблоны):
   - меню в одну строку на всех ширинах от 992 до 2560 px, на 992–1199 — компактное;
   - яркая световая линия под шапкой и под первым экраном — как на заглушке: 3 px, градиент `#FFE7BD`, свечение;
   - карточки преимуществ — под линией, а не на ней;
   - колонки секций выровнены по верху, фото «Бесплатного замера» тянется на высоту блока;
   - пробел в логотипе подвала: «Натяжные потолки Natyazhnyye-potolki.ru».
4. **Логотип — как на заглушке** (п. 15: «логотип на заглушке был красивее … сделай его таким же везде»). В шапке и подвале темы, на прототипах и в CRM знак — фигуры из `site/stub/private/templates/logo-mark.php`: графитовый квадрат, белая, янтарная и приглушённая линии, без градиента и ореола. Подпись — «Натяжные потолки» 16 px / 800 и «Natyazhnyye-potolki.ru» 12 px `#A9B0BB`. Тест `potolki-frame.test.mjs` сравнивает знак темы со знаком заглушки.
5. **Фавикон главной** — на всех прототипах, экранах CRM и 3D-странице. `theme.sh` кладёт `favicon.ico` темы в корень сайта, прежний сохраняется в `system/storage/backup-theme/`.

Проверено на боевом сайте после выкладки 03.12.2026:
- в HTML — `potolki.css?v=…`, `style.css?v=…`, `app.mjs?v=…`;
- `/favicon.ico` — 200;
- меню в одну строку на ширинах 992–2560 (`experiments/nav_one_line.mjs`);
- 3D-шаг 2 на 1920 и 2576 px — фото в рамке, как в `stage-2-3d-photo-desktop.png`;
- логотип в шапке и подвале — 205×40 px, как на заглушке (`experiments/shot_logo_live.mjs`, `experiments/shot_logo.mjs`).

| До: старые стили из кэша | После |
|---|---|
| ![до](../../docs/screenshots/issue-9-desktop-before-stale-css.png) | ![после](../../docs/screenshots/issue-9-desktop-after-home.png) |
| ![3D до](../../docs/screenshots/issue-9-3d-before-stale-css.png) | ![3D после](../../docs/screenshots/issue-9-3d-after-2576.png) |

| Логотип до | Заглушка | После: шапка, подвал, прототип |
|---|---|---|
| ![до](../../docs/screenshots/issue-9-logo-before.png) | ![заглушка](../../docs/screenshots/issue-9-logo-stub.png) | ![шапка](../../docs/screenshots/issue-9-logo-after-header.png) ![подвал](../../docs/screenshots/issue-9-logo-after-footer.png) ![прототип](../../docs/screenshots/issue-9-logo-after-prototype.png) |

## Замечания 03.12.2026, 09:56: фото «равного размера, как и блок», без подписи про фотобанки

1. **«Свет и дополнительные работы».** Абзац теперь стоит над парой «фото + таблица цен», а не под фото. Пара — `.np-split.np-split--pair`: на ширине от 992 px колонки тянутся по высоте строки, фото заполняет свою колонку (`position: absolute; inset: 0; object-fit: cover`). Поэтому верх и низ фото совпадают с таблицей. Кнопки «Освещение» и «Все дополнительные работы» — под парой.
2. **«3D-примерочная потолка».** Та же пара: кадр 3D-сцены по высоте равен колонке с текстом, шагами и кнопкой.
3. **Подпись «Фото интерьеров — иллюстрации из открытых фотобанков, не наши объекты»** убрана из подвала. Похожие фразы убраны со страницы авторов (`image/photo/credits.html`) и с 3D-страницы. Ссылка «Источники фото» в подвале осталась: лицензии CC BY и CC BY-SA требуют указать автора. Надпись «фото с наших объектов» не добавлена: на сайте снимки из фотобанков, и такая надпись была бы неправдой о товаре (ст. 5 закона «О рекламе»). Её можно поставить, когда заказчик пришлёт свои фото. Их кладут под теми же именами в `image/photo/`, потом убирают строки этих снимков из `credits.html`.

На ширине до 992 px пары идут в одну колонку, как раньше.

Проверено на боевом сайте после выкладки 03.12.2026 (`experiments/production_pair_check.mjs`): на 992, 1199, 1440 и 1920 px верх и низ фото совпадают с соседним блоком до пикселя. На главной, на 3D-странице и в `credits.html` нет слов «фотобанк» и «не наши объекты». Тест `potolki-frame.test.mjs` следит за разметкой пар, правилами CSS и отсутствием подписи.

| | До | После |
|---|---|---|
| Свет | ![до](../../docs/screenshots/issue-9-equal-photo-lighting-before.png) | ![после](../../docs/screenshots/issue-9-equal-photo-lighting-after.png) |
| 3D | ![до](../../docs/screenshots/issue-9-equal-photo-3d-before.png) | ![после](../../docs/screenshots/issue-9-equal-photo-3d-after.png) |
| Подвал | ![до](../../docs/screenshots/issue-9-footer-stock-caption-before.png) | ![после](../../docs/screenshots/issue-9-footer-stock-caption-after.png) |

## Состояние на 02.12.2026, ночь: default + naketano, каркас этапа 2

История: до 03.12.2026 тема называлась `naketano`, файлы — `naketano-frame.sql`, `naketano-frame.test.mjs`; теперь `potolki`.

Заказчик выбрал вариант «без покупки» (задача #9, 02.12.2026: «я соглашаюсь действовать без покупки, начинай воплощать 2 этап в реальность»). Что сделано на боевом сайте:

1. **Тема витрины — `default` + дочерняя `naketano`** (`theme.sh MODE=naketano`). Перед переключением снята копия базы `potolki-before-naketano-20261202-203530.sql.gz`.
2. **Unishop2 удалён целиком** по [разделу 7](../../docs/stage-2/shablon-bez-pokupki.md#7-полное-удаление-unishop2-если-выбран-вариант-в): обе модификации выключены, модули `uni_*` удалены (последним — «Настройки шаблона» с таблицей `uni_setting`), тема удалена, модификации удалены, файлы удалены через историю «Установки расширений». После каждого шага проверялись главная и карточка товара: 200, без ошибок PHP (`experiments/production_unishop2_remove.mjs`). Сейчас в базе нет ни модификаций, ни расширений `uni*`, ни таблиц `potolki_uni*`, каталога `catalog/view/theme/unishop2` нет. Файлы шаблона (333 шт.) на всякий случай сохранены в `system/storage/backup-theme/unishop2-files-20261202.tgz`.
   - **Ловушка.** Архив Unishop2 при установке перезаписал файл ядра `catalog/language/en-gb/en-gb.png` (флаг языка), и установщик при удалении стирает его вместе с файлами шаблона. Копия сохранена до удаления (`system/storage/backup-theme/en-gb.png`) и возвращена на место.
3. **Каркас витрины по утверждённому прототипу** — шапка, подвал и главная темы `naketano` (`site/staging/theme/naketano/template/common/`). Телефон, мессенджеры, адрес и часы — как на заглушке, цены «от» — из ТЗ 2.8. Отзывов, акций и форм нет: их не придумываем, формы — модуль заявок этапа 4. Иконки сайта и `og:image` — из темы, логотип и телефон `123456789` демо-магазина убраны.
4. **Данные магазина в базе** — `site/production/sql/naketano-frame.sql` через `sql.sh` (ниже): название, владелец, адрес, телефон, часы, title и description главной из ТЗ 2.4, демо-модули сняты с макета «Главная». **Английский язык выключен**: ocStore выбирал его по `Accept-Language` браузера, и в подвале появлялись «About Us», «Delivery Information».
5. **Таблицы модулей `np_*`** (34 шт., `site/staging/sql/np-schema.sql` и `np-seed.sql`) созданы в базе боевого сайта с префиксом `potolki_`: воронки CRM (3), этапы (23), регионы (2), точки 3D-сцены (11), причины проигрыша (12), бригада (1). Прайс калькулятора, стоп-лист и метро заполняются на этапе 4.
6. **Прототипы этапа 2 — на боевом домене:** `https://natyazhnyye-potolki.ru/prototip/` — 11 страниц, 4 экрана CRM (`/prototip/crm/`) и 3D-сцена (`/prototip/3d/ceiling-3d/`). Выкладывает `prototypes.sh` (ниже). Перед запуском сайта их убирают: `REMOVE=1`.

Проверка в Chromium (`experiments/production_frame_shots.mjs`, `experiments/production_prototypes_check.mjs`): все страницы отвечают 200, один H1 на главной, нет горизонтальной прокрутки на телефоне, нет ошибок JS и запросов к сторонним хостам. Lighthouse на телефоне, медиана 3 прогонов: **Performance 99, Accessibility 100, Best Practices 100**, SEO 63 только из-за `robots.txt` до запуска; LCP 1,5 с, вес страницы 118 КиБ, запросы только к своему домену (`experiments/data/lighthouse-production-frame.txt`). Accessibility был 92, пока заголовки подвала были H5, ссылки подвала мельче 24 px, а `aria-label` кнопок TG и WA не содержал видимого текста.

| Главная, компьютер | Главная, телефон |
|---|---|
| ![Главная](../../docs/screenshots/stage-2-production-frame-home-desktop.png) | ![Главная, телефон](../../docs/screenshots/stage-2-production-frame-home-mobile.png) |

**Что на витрине пока от демо-магазина ocStore** (заменяется на этапах 3–4, до запуска сайт закрыт `robots.txt`):

- 19 демо-товаров и 38 категорий (карточка `product_id=40` — «iPhone»). Удаляются перед запуском (п. 7 «Что сделать заказчику»);
- 4 страницы «Информации» («О нас», «Информация о доставке», «Политика безопасности», «Условия соглашения») — с одной строкой текста, тексты — этап 3;
- на странице «Контакты» штатная форма ocStore. Она шлёт письмо на e-mail магазина (`config_email`); форма с согласием на обработку ПДн и CRM — этап 4.

**Журнал ошибок.** `storage` вынесен из веб-каталога, и по ACL туда может заходить только веб-пользователь сайта, а SSH-пользователь — нет (`Permission denied`). Поэтому `public_html/system/storage/logs/` и `cache/` — старые, не настоящие. Настоящий журнал читается через админку: `experiments/production_error_log.mjs` (время в журнале — UTC).

## Состояние на 02.12.2026, вечер

Заказчик привязал домен, выбрал PHP 7.4, Beget выпустил сертификат Let's Encrypt (действует до 02.03.2027), включён «Редирект с HTTP на HTTPS». Сайт работает по `https://natyazhnyye-potolki.ru/`, админка — по `https://natyazhnyye-potolki.ru/admin/`. Скрипт `experiments/production_live_check.mjs` проверяет это в настоящем Chromium. Он открывает витрину и карточку товара, входит в админку под `glsfull` и доходит до «Установки расширений»: стили применились, запросов по http и mixed content нет.

| Витрина | Вход в админку |
|---|---|
| ![Витрина](../../docs/screenshots/stage-2-production-live-home.png) | ![Вход](../../docs/screenshots/stage-2-production-live-admin-login.png) |

| Рабочий стол после входа | Расширения → Установка расширений |
|---|---|
| ![Рабочий стол](../../docs/screenshots/stage-2-production-live-admin-dashboard.png) | ![Установщик](../../docs/screenshots/stage-2-production-live-admin-installer.png) |

### Сайт без стилей и вход в админку (02.12.2026)

**Что видел заказчик.** Витрина и страница входа открывались без оформления: списки, синие ссылки, шрифт Times New Roman. После ввода логина и пароля снова появлялась форма входа. Логин и пароль были верные: тот же POST сразу на `https://…/admin/` отвечает 302 на рабочий стол.

**Причина — адреса `http://` в `config.php`, а не PHP.** PHP 7.4 выбран правильно, Beget отдаёт сайт с `X-Powered-By: PHP/7.4.33`. Но после включения редиректа на https:

1. Страница приходит по `https://`, а ocStore пишет в неё `<base href="http://natyazhnyye-potolki.ru/">` из `HTTP_SERVER`/`HTTPS_SERVER`. Все CSS и JS подключаются относительными путями от `<base>`, то есть по `http://`. Браузер блокирует их как mixed content, отсюда голая страница и `$ is not defined`.
2. Форма входа шлёт POST на `http://…/admin/index.php?route=common/login`. Beget отвечает `301` на `https://`. Браузер повторяет запрос как GET, без логина и пароля, и ocStore снова показывает форму.

**Что сделано.**

- `site/production/https.sh`. Скрипт сохраняет копии `config.php` и `admin/config.php` в `system/storage/backup-config/`: туда закрыт доступ из веба. Потом переводит все адреса домена на `https://`, проверяет синтаксис и включает «Использовать SSL» (`config_secure=1`).
- Проверка до и после — `experiments/production_live_check.mjs` на боевом домене.
  - **До:** на минуту вернули копию `config.php` с `http://`. Итог: 118 проблем, шрифт `Times New Roman` на витрине и странице входа, `POST document по http`, «вход в админку не дошёл до рабочего стола». Скриншоты `stage-2-production-before-*.png`.
  - **После:** проблем нет, скриншоты выше.

| До: витрина по https с адресами http | До: вход в админку |
|---|---|
| ![До: витрина](../../docs/screenshots/stage-2-production-before-home.png) | ![До: вход](../../docs/screenshots/stage-2-production-before-admin-login.png) |

### Unishop2: витрина без стилей и 500 (02.12.2026)

**Что видел заказчик.** После установки шаблона витрина открывалась «криво»: разметка Unishop2 (кнопки «Валюта», «Язык», «Личный кабинет», меню категорий) без оформления, шрифт Times New Roman. При проверке исполнителем витрина уже отвечала `500` с пустой страницей, админка работала.

| До: скриншот заказчика | После: витрина с Unishop2 |
|---|---|
| ![До](../../docs/screenshots/stage-2-production-unishop2-before-customer.png) | ![После: витрина](../../docs/screenshots/stage-2-production-unishop2-home.png) |

**Причина — не выполнен шаг 5.2 инструкции Unishop2**: не установлен модуль «UniShop2 - Настройки шаблона» (`uni_settings`). Шаги 1–5.1 были сделаны: оба архива (`unishop2_fix.ocmod.zip`, `unishop2_v3.6.8.0.ocmod.zip`) загружены, модификаторы обновлены, права группы «Администратор» выданы, тема UniShop2 включена и выбрана в настройках магазина (`config_theme=unishop2`).

- Модификатор Unishop2 дописывает в `catalog/controller/startup/startup.php` чтение настроек темы: `SELECT data FROM potolki_uni_setting WHERE store_id = '0'`.
- Таблицу `potolki_uni_setting` создаёт только установка модуля «Настройки шаблона». Её не было, поэтому каждый запрос витрины падал: `Uncaught Exception: Error: Table 'dmzacksc_oc6.potolki_uni_setting' doesn't exist … Error No: 1146`. В `error.log` ocStore это не попадает (фатальная ошибка до обработчика), ошибку сняли временным скриптом с `register_shutdown_function`/`error_get_last` под случайным токеном. Скрипт удалён после проверки.
- Стили Unishop2 подключаются по тем же настройкам, поэтому до этого (пока кэш модификаторов был старый) шаблоны темы выводились без CSS, как на скриншоте заказчика. Этот промежуточный вид исполнитель сам не застал, вывод сделан по разметке на скриншоте.

**Что сделано (исполнителем в админке, 02.12.2026).** «Расширения → Расширения → Модули → UniShop2 - Настройки шаблона»: «Установить» (+), затем «Редактировать» и «Применить (сохранить) настройки». Появилась таблица `potolki_uni_setting` с настройками по умолчанию. Шаги повторяет `experiments/production_unishop2_step.mjs` (`STEP=open` только смотрит, `install` ставит модуль, `save` сохраняет настройки).

Пробный период Unishop2 включён заказчиком: на странице настроек «Пробная версия. Осталось дней: 3». Ключ («Получить ключ активации») исполнитель не запрашивал — это покупка лицензии, её делает заказчик.

**Проверка.** `experiments/production_live_check.mjs` теперь открывает и карточку товара: тема меняет шаблоны каталога, а 500 на них главная может не показать. Результат: 0 проблем, у витрины и карточки шрифт Unishop2 `Commissioner`, 10 и 9 таблиц стилей. Почта магазина на скриншотах закрыта скриптом.

| Карточка товара | Рабочий стол админки |
|---|---|
| ![Карточка](../../docs/screenshots/stage-2-production-unishop2-product.png) | ![Рабочий стол](../../docs/screenshots/stage-2-production-unishop2-admin-dashboard.png) |

## Проверка до привязки домена (02.12.2026, день)

Пока домен не был привязан к сайту в Beget (DNS отвечал NXDOMAIN), сайт проверялся на сервере:

- `experiments/data/production-smoke.txt` — прогон витрины и страницы входа в админку через CLI на PHP 7.4–8.3:
  - на PHP 7.4 сообщений нет;
  - на PHP 8.x есть только `DEPRECATED`;
- скриншоты из настоящего браузера через временный `php -S` и SSH-туннель. Вход в админку под логином заказчика проходит:

| Витрина | Вход в админку |
|---|---|
| ![Витрина](../../docs/screenshots/stage-2-production-home.png) | ![Вход](../../docs/screenshots/stage-2-production-admin-login.png) |

| Рабочий стол после входа | Расширения → Установка расширений |
|---|---|
| ![Рабочий стол](../../docs/screenshots/stage-2-production-admin-dashboard.png) | ![Установщик](../../docs/screenshots/stage-2-production-admin-installer.png) |

На рабочем столе ocStore сразу предлагает вынести каталог `storage` за пределы `public_html` (ТЗ 2.2.6). Это шаг 4 ниже.

## Что сделать заказчику

1. ✅ **Привязать домен к сайту** — сделано заказчиком 02.12.2026. Сайт: `https://natyazhnyye-potolki.ru/`, админка: `https://natyazhnyye-potolki.ru/admin/`.
2. ✅ **Выбрать PHP 7.4** — сделано заказчиком (Beget → «Сайты» → ⚙ → «Версия PHP: 7.4»). Больше в настройках PHP ничего менять не нужно. Под PHP 7.4 ocStore 3.0.3.7 работает без сообщений (`experiments/data/production-smoke.txt`), и в нём есть ionCube, если он понадобится шаблону или модулям. На PHP 8.x ocStore 3.0.3.7 выдаёт `DEPRECATED`, а ionCube в сборках Beget для PHP 8.1–8.3 нет.
3. **Сменить пароль администратора.** Пароль опубликован в открытой задаче. Смените его в разделе «Система → Пользователи → Пользователи → glsfull».
4. ✅ **Перенести `storage` из веб-каталога** — сделано заказчиком: `storage` теперь в `/home/d/…/natyazhnyye-potolki.ru/storage/`. Старый `public_html/system/storage` остался, в нём копии `config.php` от `https.sh` (`backup-config/`); доступ к нему из веба закрыт `.htaccess`. В окне «Важное уведомление о безопасности» на рабочем столе выберите «Автоматическое перемещение». Каталог по умолчанию — `/home/d/…/natyazhnyye-potolki.ru/`, то есть на уровень выше `public_html`. Нажмите «Переместить». Веб-пользователь сайта может туда писать (проверено по ACL). ocStore сам перепишет `DIR_STORAGE` в обоих `config.php`.
5. ✅ **Шаблон** — заказчик поставил Unishop2, затем 02.12.2026 выбрал вариант без покупки: витрина переведена на `default` + `naketano`, Unishop2 удалён, логотип, телефон `123456789` и адрес демо-магазина заменены (см. «Состояние на 02.12.2026, ночь»). Как ставился Unishop2 (для истории): Установщику расширений не нужен FTP: архив загружается и распаковывается средствами PHP. Веб-пользователь сайта может писать в `admin/`, `catalog/`, `image/` и `system/storage/` (проверено по ACL).
   1. Откройте «Расширения → Установка расширений» и загрузите архив шаблона `*.ocmod.zip`.
   2. Обновите модификаторы: «Расширения → Модификаторы → Обновить» (синяя кнопка).
   3. Дальше действуйте по инструкции Unishop2: включите тему в «Расширения → Расширения → Шаблоны» и выберите её в поле «Шаблон» на вкладке «Общие» в «Система → Настройки → (магазин) → Редактировать».
   4. Обязательно установите модуль «Расширения → Расширения → Модули → UniShop2 - Настройки шаблона» и нажмите в нём «Применить (сохранить) настройки». Без него витрина с темой Unishop2 отвечает 500.
6. ✅ **SSL и https** — сертификат выпущен, редирект на https включён заказчиком, адреса в `config.php` и «Использовать SSL» переведены исполнителем (`https.sh`, 02.12.2026). Редирект с HTTP на HTTPS в Beget оставьте включённым.
7. **Перед запуском** удалите демо-товары ocStore, уберите прототипы (`REMOVE=1 site/production/prototypes.sh`) и дизайн-систему (`REMOVE=1 site/production/dizajn.sh`), верните штатный `robots.txt`.

### Переход на https после выпуска SSL

Сделан 02.12.2026. Для повторной установки или другого домена:

```bash
SSH_CMD="ssh FTP_ЛОГИН@LOGIN.beget.tech" site/production/https.sh
```

Скрипт сначала проверяет, что `https://SITE_HOST/` отвечает с действительным сертификатом. Без него переключение не делается: админка после входа уйдёт на https и не откроется. Затем он:

- сохраняет копии `config.php` и `admin/config.php` в `system/storage/backup-config/` с правами 600;
- меняет `'http://SITE_HOST/` на `'https://SITE_HOST/` в обоих файлах;
- проверяет их через `php -l`;
- ставит `config_secure=1`. Доступ к MySQL скрипт берёт из `config.php` на сервере, пароли передавать не нужно.

Повторный запуск ничего не меняет. Если `storage` уже перенесён, это не мешает: скрипт трогает только адреса. Для новой установки сразу на https есть переменная `SITE_SCHEME=https` у `install.sh`.

Вручную то же самое по SSH в каталоге сайта:

```bash
sed -i "s#'http://natyazhnyye-potolki.ru/#'https://natyazhnyye-potolki.ru/#" config.php admin/config.php
grep -n "_SERVER\|_CATALOG" config.php admin/config.php   # все адреса должны начинаться с https://
```

и «Использовать SSL» в «Система → Настройки → (магазин) → Редактировать → Сервер».

### Тема витрины: Unishop2 или default + potolki

Вариант без покупки Unishop2 — [`docs/stage-2/shablon-bez-pokupki.md`](../../docs/stage-2/shablon-bez-pokupki.md). **С 02.12.2026 на витрине `default` + `naketano`, с 03.12.2026 — `default` + `potolki`; Unishop2 удалён** (выше, «Состояние на 02.12.2026, ночь»). `MODE=unishop2` теперь вернёт тему только после повторной установки Unishop2. Обновить тему после правок в `site/staging/theme/potolki` — тот же `MODE=potolki`: прошлая версия уходит в `system/storage/backup-theme/`.

```bash
# 1. Модификация «Юнишоп2»: выключить перед potolki (STATE=off), включить перед unishop2 (STATE=on).
#    То же руками: «Расширения → Модификаторы» → «Юнишоп2» → «Отключить»/«Включить» → «Обновить».
ADMIN_USER=… ADMIN_PASS=… STATE=off NODE_PATH=$(npm root -g) node experiments/production_modification.mjs
# 2. Тема витрины: status (по умолчанию) | potolki | unishop2
SSH_CMD="ssh FTP_ЛОГИН@LOGIN.beget.tech" MODE=potolki site/production/theme.sh
# 3. Проверка глазами покупателя: скриншоты с телефона и список сторонних хостов
NODE_PATH=$(npm root -g) SHOT_TAG=potolki node experiments/production_storefront_shots.mjs
```

`theme.sh`:

- при `MODE=potolki` выкладывает `site/staging/theme/potolki` в `catalog/view/theme/potolki` (прошлую версию — в `system/storage/backup-theme/`) и PHP-оверлей `site/staging/ocstore/` (приём заявок `api/np/lead`) после `php -l` с копией прежних файлов, прежний каталог `naketano` убирает в резерв, создаёт недостающие настройки темы `default` и переключает тему витрины;
- при `MODE=unishop2` возвращает Unishop2, ничего не удаляя;
- **не переключает**, если модификация «Юнишоп2» в неверном состоянии. Она добавляет на главную модуль `uni_home_banner`, шаблон которого есть только в теме Unishop2: с другой темой главная отдаёт 500 (так было 02.12.2026 в 16:46:49–16:47:06 UTC);
- перед отправкой копирует тему во временный каталог и проставляет версии статики `?v=ХЕШ` (`stamp-assets.mjs`): адреса стилей меняются с каждой выкладкой, и недельный кэш nginx не подсовывает старый `potolki.css`;
- кладёт `image/favicon.ico` темы в корень сайта (`/favicon.ico`), прежний — в `system/storage/backup-theme/`;
- после переключения проверяет главную: код 200 и стили выбранной темы в HTML.

Журнал ошибок ocStore (каталог `storage` закрыт от FTP-пользователя) читается через админку: `ADMIN_USER=… ADMIN_PASS=… NODE_PATH=$(npm root -g) node experiments/production_error_log.mjs`. Удалять Unishop2 — только по порядку из [раздела 7](../../docs/stage-2/shablon-bez-pokupki.md#7-полное-удаление-unishop2-если-выбран-вариант-в): модуль «Настройки шаблона» при включённой модификации кладёт все страницы.

### SQL из репозитория — в базу боевого сайта: `sql.sh`

```bash
SSH_CMD="ssh FTP_ЛОГИН@LOGIN.beget.tech" site/production/sql.sh site/production/sql/potolki-frame.sql site/production/sql/potolki-pages.sql
SSH_CMD=… site/production/sql.sh site/staging/sql/np-schema.sql site/staging/sql/np-seed.sql
SSH_CMD=… site/production/sql.sh site/production/sql/potolki-3d-hotspots.sql   # точки 3D-сцены
SSH_CMD=… site/production/sql.sh site/production/sql/potolki-lead-notifications.sql # модуль уведомлений
```

- Доступ к MySQL берётся из `config.php` на сервере, пароль передаётся через `MYSQL_PWD` и не попадает ни в `argv`, ни в вывод.
- Перед применением — копия всех таблиц `potolki_*` (`BACKUP=0` — без неё). Копия кладётся в `DIR_STORAGE/backup-db`, если SSH-пользователь может туда писать. На боевом сайте не может (ACL), поэтому копия — в `public_html/system/storage/backup-db`: каталог 700, файлы 600, свой `.htaccess` «Deny from all» и `system/.htaccess`. Из веба такие файлы не скачать: проверено, nginx отвечает 405, Apache — 403.
- Штатный префикс `` `oc_ `` в файлах заменяется на `` `potolki_ ``, файлы применяются по порядку, ошибка останавливает следующие.
- После применения скрипт чистит кэш данных ocStore (`cache.*`), если он доступен. На боевом сайте кэш в закрытом `storage`: настройки и модули макетов кэш не держит, они видны сразу, а список языков витрина обновит сама в течение часа (`cache_expire` 3600 с).
- `sql/potolki-3d-hotspots.sql` обновляет точки 3D-сцены в `potolki_np_ceiling3d_hotspot` до `examples/ceiling-3d/scene-config.json`. Сид `np-seed.sql` при повторе строки не меняет, а на боевом сайте лежали 11 точек старой сцены. Файл собирает `node experiments/ceiling3d_seed_sql.mjs --refresh`. Применён 03.12.2026 в 01:24 UTC (время сервера): в таблице 38 точек. Та же вставка с префиксом `stg_` применена к таблице стенда.
- В `config.php` должен быть адрес сайта (`SITE_HOST`, по умолчанию natyazhnyye-potolki.ru), иначе — стоп: чужую базу скрипт не тронет.

### Архивная выкладка прототипов этапа 2 (`prototypes.sh`)

```bash
SSH_CMD=… site/production/prototypes.sh             # выложить в /prototip/
SSH_CMD=… REMOVE=1 site/production/prototypes.sh    # убрать перед запуском
```

Выкладывает `site/prototypes` (без тестов) и 3D-сцену `examples/ceiling-3d` (с фото шагов `photos/` для фото-режима по умолчанию, постерами и своей копией Three.js) в `public_html/prototip/`, прошлую версию — в `system/storage/backup-prototip/`. В каждой странице `noindex, nofollow`, в `.htaccess` — заголовок `X-Robots-Tag: noindex, nofollow`, запрет листинга и тип `text/javascript` для `.mjs` (без него Beget отдаёт модули сцены без `Content-Type`, и браузер их не запускает). Страницы `.html` — с `Cache-Control: no-cache`, а ссылки на стили, скрипты, модули сцены и иконки — с версией `?v=ХЕШ` (`stamp-assets.mjs`): после выкладки браузер не берёт из кэша старый `style.css` 3D-сцены. Формы прототипов ничего не отправляют: `proto.js` отменяет отправку. После выкладки скрипт проверяет `/prototip/`, `/prototip/crm/` и 3D-сцену снаружи.

### Архивная выкладка дизайн-системы этапа 3 (`dizajn.sh`)

```bash
SSH_CMD=… site/production/dizajn.sh             # выложить в /dizajn/ → https://natyazhnyye-potolki.ru/dizajn/
SSH_CMD=… REMOVE=1 site/production/dizajn.sh    # убрать перед запуском
```

Применялся для согласования брендбука, UI-кита, макетов, motion и стиля 3D. С этапа 4 макеты открываются локально. [Инструкция](../../docs/stage-3/README.md#7-как-открыть-макеты-локально)

**Что выкладывается.** Страницы `site/design` ссылаются на соседние каталоги репозитория:
- шрифт и фото темы `potolki`;
- серые прототипы;
- 3D-сцену;
- отчёты этапа.

Поэтому в `public_html/dizajn/` повторяется нужный кусок дерева с теми же относительными путями (без генераторов и тестов), а `/dizajn/` ведёт на входную страницу этапа.

**Как устроено.** Всё остальное — как у `prototypes.sh`:
- `noindex` и `X-Robots-Tag`;
- типы для `.mjs`, `.webm` и `.md`;
- версии статики `?v=ХЕШ`;
- проверка `config.php`;
- прошлая версия — в `system/storage/backup-dizajn/`.

**Проверки.**
- Тест `tests/dizajn.test.mjs`: каждая локальная ссылка страниц, стилей и модулей ведёт на файл внутри выкладки.
- `experiments/crawl_dizajn.mjs`: в Chromium открывается каждая страница на 1440 и 360 px, ответов ≥ 400 и ошибок JS нет.

### Переход на отдельную базу (по желанию)

Сайт может работать в общей базе со старым сайтом и staging, префиксы разные. Отдельная база всё же надёжнее: её проще бэкапить и восстанавливать, а ошибка в одном сайте не заденет другой.

1. В Beget откройте «MySQL» и создайте базу.
2. Перенесите таблицы:

   ```bash
   mysqldump --no-tablespaces СТАРАЯ_БАЗА $(mysql -N -e "SHOW TABLES LIKE 'potolki\_%'" СТАРАЯ_БАЗА) | mysql НОВАЯ_БАЗА
   ```

3. Поправьте `DB_DATABASE`, `DB_USERNAME` и `DB_PASSWORD` в `config.php` и `admin/config.php`.
4. Проверьте сайт и только потом удалите таблицы `potolki_*` из старой базы.

## Состав

```
site/production/
├── install.sh                 однократная установка (запускается локально, работает по ssh)
├── https.sh                   перевод адресов на https после выпуска SSL (запускается локально, работает по ssh)
├── theme.sh                   тема витрины: Unishop2 или default + potolki, PHP-оверлей заявок (локально, по ssh)
├── sql.sh                     SQL из репозитория в базу сайта с копией таблиц и сменой префикса (локально, по ssh)
├── prototypes.sh              прототипы этапа 2 и 3D-сцена в /prototip/ (локально, по ssh)
├── dizajn.sh                  дизайн-система и макеты этапа 3 в /dizajn/ (локально, по ssh)
├── stamp-assets.mjs           версии статики ?v=ХЕШ в ссылках на CSS/JS/модули/иконки (вызывают theme.sh, prototypes.sh, dizajn.sh)
├── sql/potolki-frame.sql      данные магазина и макет «Главная» темы potolki
├── sql/potolki-3d-hotspots.sql  38 точек 3D-сцены (собирается: node experiments/ceiling3d_seed_sql.mjs --refresh)
├── sql/potolki-pages.sql      28 страниц «Информации» (собирается из pages/: node site/production/pages/build-sql.mjs)
├── sql/potolki-lead-notifications.sql  регистрация модуля уведомлений и e-mail получателя
├── pages/pages.mjs            тексты, title, description и H1 страниц «Информации»; цены «от» — из прайса калькулятора
├── pages/build-sql.mjs        сборка sql/potolki-pages.sql
├── server/install-remote.sh   серверная часть install.sh (через ssh … bash -s)
├── server/https-remote.sh     серверная часть https.sh
├── server/theme-remote.sh     серверная часть theme.sh
├── server/sql-remote.sh       серверная часть sql.sh
├── tests/install.test.mjs     node:test: установка на «сервере» во временном каталоге (npm test)
├── tests/https.test.mjs       node:test: перевод на https, регрессия «сайт без стилей, вход не проходит» (npm test)
├── tests/theme.test.mjs       node:test: переключение темы, регрессия «500 на главной из-за модификации» (npm test)
├── tests/sql.test.mjs         node:test: sql.sh — копия, префикс, порядок, пароль не в argv, закрытый storage (npm test)
├── tests/potolki-3d-hotspots.test.mjs  node:test: точки 3D-сцены на боевом сайте совпадают со сценой (npm test)
├── tests/potolki-frame.test.mjs   node:test: тема potolki — бренд, меню, главная, формы, подвал, многостраничность (npm test)
├── tests/potolki-pages.test.mjs   node:test: страницы «Информации» и их SQL (npm test)
├── tests/lead.test.mjs        node:test: приём заявок api/np/lead — проверка полей, антиспам, 405/403/422/429, письмо (npm test, нужен php)
├── tests/stamp-assets.test.mjs  node:test: версии статики — что переписывается, что нет, повторный запуск (npm test)
├── tests/prototypes.test.mjs  node:test: prototypes.sh, noindex и отсутствие внешних хостов в прототипах (npm test)
└── tests/dizajn.test.mjs      node:test: dizajn.sh — выкладка самодостаточна (нет битых ссылок), noindex, без генераторов (npm test)
```

Обёртка CLI-установщика общая со staging: `site/staging/server/files/install/np-cli-install.php`. Для боевого сайта доступ к MySQL она берёт из переменных `DB_USER`, `DB_PASSWORD` и `DB_HOST`: FTP-аккаунт сайта не может создать `~/.np-my.cnf` вне веб-каталога.

## Установка с нуля

1. Подготовьте каталог `upload` ocStore 3.0.3.7 с восстановленными vendor-пакетами, как в `site/staging/README.md`, «Установка с нуля», шаги 1–3.
2. Снимите дамп базы из основного аккаунта Beget:

   ```bash
   mysqldump --single-transaction --no-tablespaces БАЗА | gzip > ~/backups/БАЗА-before-potolki-$(date +%Y%m%d-%H%M%S).sql.gz
   ```

3. Запустите установку. Пароли передаются только через окружение. Скрипт отправляет их на сервер через stdin ssh, поэтому они не попадают ни в репозиторий, ни в командную строку сервера.

   ```bash
   SSH_CMD="ssh FTP_ЛОГИН@LOGIN.beget.tech" SRC_DIR=/путь/к/upload \
   DB_NAME=… DB_USER=… DB_PASSWORD=… ADMIN_USER=… ADMIN_PASS=… ADMIN_EMAIL=… \
     site/production/install.sh
   ```

   Необязательные переменные:

   | Переменная | По умолчанию |
   |---|---|
   | `SITE_HOST` | `natyazhnyye-potolki.ru` |
   | `SITE_SCHEME` | `http` |
   | `DB_PREFIX` | `potolki_`; `oc_` и `stg_` запрещены |
   | `PHP_BIN` | `/usr/local/php/cgi/7.4/bin/php` |
   | `STORE_NAME` | — |
   | `WEB_DIR` | `.` — домашний каталог FTP-аккаунта сайта и есть `public_html` |

Скрипт ставит только в «пустой» каталог: там должны лежать лишь заглушка Beget «Новый сайт успешно создан» и `cgi-bin`, а таблиц `DB_PREFIX*` в базе быть не должно. Если `config.php` или таблицы уже есть, скрипт ничего не меняет и выходит с ошибкой. На Beget каталог сайта принадлежит root, поэтому файлы переносятся через `mv`, а не через `cp -a`: `cp -a` падает на попытке выставить время каталогу `.`. На это есть регрессионный тест.

## Как проверить

**Каркас этапа 2 и прототипы** (сейчас):

```bash
NODE_PATH=$(npm root -g) node experiments/production_frame_shots.mjs       # главная, контакты, карточка: 200, H1, телефон, без демо и сторонних хостов
NODE_PATH=$(npm root -g) node experiments/production_prototypes_check.mjs  # 17 страниц /prototip/ и 3D-сцена: 200, X-Robots-Tag, без ошибок JS
curl -s -H 'Accept-Language: en-US' https://natyazhnyye-potolki.ru/ | grep -c 'About Us'  # 0 — витрина только на русском
```

**На привязанном домене** (вход в админку):

```bash
ADMIN_USER=… ADMIN_PASS=… NODE_PATH=$(npm root -g) node experiments/production_live_check.mjs
```

Скрипт открывает `http://natyazhnyye-potolki.ru/` и `/admin/` в Chromium и ждёт, что Beget уведёт на https. Затем открывает первую карточку товара с главной, входит в админку и снимает пять скриншотов `stage-2-production-${SHOT_TAG:-live}-*.png`: витрина, карточка, вход, рабочий стол, установщик. Почта на скриншотах заменяется на «почта@скрыта». Код возврата 1, если:

- `<base href>` не https;
- есть запросы по `http://` или mixed content;
- стили не применились (у `body` шрифт по умолчанию);
- вход не дошёл до рабочего стола;
- есть ошибки JS или ответы 5xx.

**До привязки домена** (так проверялось днём 02.12.2026):

Пока домен не привязан, Apache Beget сайт не отдаёт. Проверяли так:

1. **CLI.** Скрипт `experiments/php8_smoke.php` выполняет маршруты витрины и админки с `HTTP_HOST=natyazhnyye-potolki.ru`. Результат лежит в `experiments/data/production-smoke.txt`.
2. **Браузер.**
   1. На сервере на 15 минут запускается `timeout 900 php -S 127.0.0.1:ПОРТ -t . router.php`. Роутер лежит во временном `.np-*`. Он пускает только со случайным токеном (заголовок `X-NP-Token` или cookie `np_token`) и отдаёт 403 на `system/`, `cgi-bin/`, `config.php`, скрытые файлы, `.twig`, `.log`, `.ini`, `.txt` и `.sql`.
   2. Порт пробрасывается через `ssh -L 18737:127.0.0.1:ПОРТ`.
   3. `experiments/production_screens.mjs` открывает в Chromium `http://natyazhnyye-potolki.ru/`: домен резолвится в туннель через `--host-resolver-rules`. Скрипт входит в админку и снимает четыре скриншота.
   4. После проверки сервер останавливается, временный каталог удаляется.


## Формы заявок и уведомления (задача #19)

Формы витрины отправляют POST на `api/np/lead`. Данные заявки и результаты
отправки по каждому каналу записываются в `np_lead` и `np_lead_event`.
В «Дополнения → Модули → Уведомления о заявках» укажите получателя
и проверьте отображаемый адрес отправителя. Модуль использует почтовый
транспорт из «Система → Настройки → Почта». На Beget выбран PHP mail.
Нажмите «Отправить тестовое письмо» после сохранения настроек. Успех означает
приём письма почтовым транспортом. Доставку проверьте во входящих и в спаме.

Telegram по умолчанию выключен. В модуле «Уведомления о заявках» включите переключатель,
укажите токен бота (BotFather) и Chat ID личного чата или группы. Добавьте бота в группу
и разрешите отправлять сообщения. Сохраните настройки, нажмите «Отправить тест в Telegram»
и проверьте тестовое сообщение в чате. Пустое поле токена при сохранении оставляет
прежнее значение. Ошибка Telegram не отменяет сохранение заявки и отправку e-mail.

Выкладка кода темы и PHP-оверлея:
`SSH_CMD="ssh FTP_LOGIN@LOGIN.beget.tech" MODE=potolki site/production/theme.sh`.
Установите «Уведомления о заявках» из списка модулей ocStore. Для выкладки через
SQL после резервной копии можно использовать `sql.sh` с
`site/production/sql/potolki-lead-notifications.sql`. Если ссылка «Редактировать»
недоступна, добавьте `extension/module/np_telegram` в права «Просмотр» и «Изменение»
для администраторов. Токен Telegram и пароль хостинга не хранить в Git, задачах или логах.

Проверка отправки из браузера описана в [`issue19-leads-live.mjs`](../../experiments/issue19-leads-live.mjs).
Скрипт создаёт помеченные тестовые заявки на выбранном сайте.
