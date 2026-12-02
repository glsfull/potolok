# Отчёт: этап 2 «Архитектура и прототипирование»

**Дата:** 01.12.2026, обновлён 02.12.2026 (решение «без покупки» выполнено; по замечаниям заказчика боевой сайт стал многостраничным, бренд — «Натяжные потолки»).

**Основание:** задача [#9](https://github.com/glsfull/potolok/issues/9). Заказчик сообщил, что заглушка работает и тестовая заявка дошла, и попросил переходить к этапу 2. Метрику, Вебмастер, Яндекс Бизнес и замеры не подключаем: домен тестовый. Wordstat попробовать через API-ключ Yandex Cloud (AI Studio) заказчика.

**Что такое этап 2 в ТЗ** (2.7.1). Нужно:

- выбрать шаблон по критериям 2.2.2 на тестовых стендах;
- описать схему данных и модулей, API и ЧПУ-маршруты;
- сделать ч/б прототипы 11 шаблонов сайта и 4 экранов CRM (мобайл и десктоп);
- сделать раскадровку 3D-сцены и карту форм и событий Метрики;
- написать архитектурный документ;
- купить лицензию шаблона;
- поднять staging на Beget.

Этап закрывается флажком **F2 «Каркас утверждён»** (2.7.3).

## 1. Что сделано

| № | Результат | Где смотреть |
|---|---|---|
| 1 | **Staging на Beget:** `https://naketano.ru/staging/`.<br>— ocStore 3.0.3.7, закрыт Basic-auth, `noindex`, админка на случайном пути;<br>— таблицы стенда с префиксом `stg_` в базе старого сайта; таблицы `oc_*` старого сайта не тронуты;<br>— `system/storage` вынесен из веб-корня (ТЗ 2.2.6);<br>— установка и выкладка одной командой: `install.sh`, `deploy.sh`; повторный прогон безопасен. Доступы лежат на сервере в `~/staging-access.txt`, в Git их нет | [`site/staging/README.md`](../../site/staging/README.md) |
| 2 | **Дочерняя тема `naketano`** поверх `default`: стиль «Свет на графите», шрифт Manrope локально, без запросов к Google Fonts. Lighthouse на телефоне — **94** | [`site/staging/theme/potolki/`](../../site/staging/theme/potolki/) (до 03.12.2026 тема называлась `naketano`, переименована по бренду «Натяжные потолки») |
| 3 | **Выбор шаблона по критериям ТЗ 2.2.2.** Сравнены 4 кандидата.<br>— Основной — **Unishop2**: ключ 3 290 ₽ на домен, обновлён 17.11.2026, демо — Lighthouse 81–82.<br>— Резерв — `default` + `naketano`.<br>— Moneymaker 2 и Revolution сняты с продажи.<br>— ocStore 3.0.3.7 проверен на PHP 7.4 и 8.0–8.3. Фатальных ошибок нет, на 8.2–8.3 около 100 предупреждений на страницу.<br>— Предложение: перейти на ocStore 3.0.4.1 + PHP 8.2 | [`vybor-shablona.md`](vybor-shablona.md) |
| 4 | **Прототипы 11 шаблонов сайта**, ч/б HTML, мобайл (360 px) и десктоп (1440 px): главная, вид потолка, помещение, услуга, калькулятор, портфолио, проект, статья, контакты, для бизнеса, метро. Формы и цели Метрики размечены, автотест сверяет их с картой форм. Открываются на staging: `/staging/prototip/` | [`site/prototypes/`](../../site/prototypes/), тест [`prototypes.test.mjs`](../../site/prototypes/tests/prototypes.test.mjs) |
| 5 | **Прототипы 4 экранов CRM v1:**<br>— канбан сделок;<br>— карточка сделки;<br>— календарь бригады;<br>— мобильный экран замерщика (от 360 px) | [`site/prototypes/crm/`](../../site/prototypes/crm/), тест [`crm.test.mjs`](../../site/prototypes/tests/crm.test.mjs) |
| 6 | **Модель данных модулей `np_*`:** 34 таблицы, 42 внешних ключа, ER-диаграмма. DDL и сид для MySQL 5.7 и 8.0. На staging применены дважды подряд, справочники не задвоились | [`model-dannyh.md`](model-dannyh.md), [`np-schema.sql`](../../site/staging/sql/np-schema.sql), [`np-seed.sql`](../../site/staging/sql/np-seed.sql), тест [`schema.test.mjs`](../../site/staging/tests/schema.test.mjs) |
| 7 | **Спецификация API** (OpenAPI 3.0.3): 28 операций — заявки, калькулятор, 3D-сцена, автоблог, CRM. 13 операций CRM v1 помечены `x-scope: crm-v1` | [`api.openapi.json`](api.openapi.json) |
| 8 | **ЧПУ-маршруты:** 41 маршрут, порядок разрешения запроса, редиректы, фильтры и canonical, 404 и 410. Таблица машиночитаемая, тест сверяет её с картой страниц, прототипами и API | [`marshruty.md`](marshruty.md), [`marshruty.json`](marshruty.json), тест [`routes.test.mjs`](../../site/staging/tests/routes.test.mjs) |
| 9 | **Карта форм и событий Метрики:** формы, скрытые поля, цели, привязка к шаблонам. Документ собирается из JSON, `check:docs` проверяет совпадение | [`karta-form-i-celey.md`](karta-form-i-celey.md), [`formy-i-celi.json`](formy-i-celi.json) |
| 10 | **Раскадровка 3D-сцены** «Потолок в разрезе»: 5 шагов, 11 точек, тексты, 2D-вариант для слабых устройств, страницы и стартовые шаги | [`raskadrovka-3d.md`](raskadrovka-3d.md) |
| 11 | **Архитектурный документ** (уточнение ТЗ 2.2):<br>— окружение: ТЗ и факт;<br>— слои и модули;<br>— объём CRM v1 (риск 4);<br>— отступления от ТЗ;<br>— неясности ТЗ с предложениями | [`arhitektura.md`](arhitektura.md) |
| 12 | **CI:** `npm test` на Node 20 и PHP 7.4 на каждый push и PR. Деплой staging из GitHub Actions после слияния в `main` | [`ci.yml`](../../.github/workflows/ci.yml), [`deploy-staging.yml`](../../.github/workflows/deploy-staging.yml) |
| 13 | **Wordstat по API Yandex Cloud** (ключ заказчика). Точная частотность `"!фраза"` по региону 1 и фразы «Что искали со словом». Снимки замеров лежат в репозитории, ядро пересобирается по замеру, а не по оценке. Снято 9 004 фразы (около 184 ₽). Итог: ядро 1 756 фраз в 57 кластерах, у каждой фразы замер — критерий 2 флажка F1 выполнен ([отчёт по ядру](../stage-1/semanticheskoe-yadro.md), [протокол F1](../stage-1/protokol-F1.md)) | [`experiments/wordstat_api.py`](../../experiments/wordstat_api.py), [`semantic-core-full.csv`](../appendix/semantic-core-full.csv) |
| 14 | **Протокол флажка F2:** пять критериев, доказательства, чего не хватает, место для подписей | [`protokol-F2.md`](protokol-F2.md) |
| 15 | **ocStore 3.0.3.7 на боевом домене** `natyazhnyye-potolki.ru` (комментарий заказчика в задаче #9 от 02.12.2026):<br>— чистый движок, тема `default`, админка `/admin/` с логином заказчика. Шаблон Unishop2 заказчик ставит сам через «Расширения → Установка расширений»;<br>— таблицы `potolki_*` в базе старого сайта, `oc_*` и `stg_*` не тронуты, перед установкой снят дамп;<br>— `install/` удалён, `.htaccess` включён, `robots.txt` закрыт до запуска, ошибки PHP только в журнал;<br>— до привязки домена сайт и вход в админку проверены через SSH-туннель;<br>— **вечер 02.12.2026:** заказчик привязал домен, выбрал PHP 7.4 и включил редирект на HTTPS, после чего сайт открылся без стилей, а вход в админку не проходил. Причина — адреса `http://` в `config.php` (mixed content и потеря POST на редиректе 301), а не логин, пароль или PHP. Адреса переведены на https скриптом `site/production/https.sh`, вход и «Установка расширений» проверены в Chromium на боевом домене (скриншоты «до» и «после» ниже);<br>— **вечер 02.12.2026, Unishop2:** заказчик поставил шаблон, витрина открылась «криво», затем отвечала 500. Причина — не выполнен шаг 5.2 инструкции Unishop2: без модуля «UniShop2 - Настройки шаблона» нет таблицы `potolki_uni_setting`, которую читает модификатор темы. Модуль установлен и сохранён в админке, витрина и карточка товара с Unishop2 проверены в Chromium, Lighthouse с шаблоном — 75 (телефон, медиана 3 прогонов);<br>— установка одной командой `site/production/install.sh`, повторный запуск ничего не ломает | [`site/production/README.md`](../../site/production/README.md), тесты [`install.test.mjs`](../../site/production/tests/install.test.mjs), [`https.test.mjs`](../../site/production/tests/https.test.mjs), проверка [`production_live_check.mjs`](../../experiments/production_live_check.mjs) |
| 16 | **Можно ли не покупать Unishop2** (вопрос заказчика от 02.12.2026). Разобраны 7 вариантов и 7 бесплатных шаблонов.<br>— Рекомендуем `default` + `naketano`: на боевом сайте Lighthouse **94** против 75 у Unishop2, сторонних хостов нет, работает на PHP 8.x без ionCube.<br>— Боевой сайт переключён на 4 минуты для замеров и возвращён на Unishop2. Переход — одной командой `site/production/theme.sh`.<br>— Найдена и исправлена причина 500 при смене темы: модификация «Юнишоп2» добавляет на главную модуль, который есть только в теме Unishop2.<br>— Из `naketano` убраны кнопки AddThis (зарубежный CDN) | [`shablon-bez-pokupki.md`](shablon-bez-pokupki.md), [`theme.sh`](../../site/production/theme.sh), тест [`theme.test.mjs`](../../site/production/tests/theme.test.mjs) |
| 17 | **Этап 2 на боевом домене: `default` + `naketano` без покупки** (решение заказчика в задаче #9 от 02.12.2026: «я соглашаюсь действовать без покупки, начинай воплощать 2 этап в реальность»):<br>— витрина переведена на `default` + `naketano`, **Unishop2 удалён целиком**: модификации, модули, таблица `uni_setting`, тема, файлы. После каждого шага главная и карточка проверялись в Chromium. Найдена ловушка: архив Unishop2 перезаписывает файл ядра `en-gb.png`, а установщик удаляет его вместе с шаблоном; файл сохранён и возвращён;<br>— **каркас витрины по прототипу:** шапка, подвал и главная — логотип НАКЕТАНО, телефон, мессенджеры, адрес и часы как на заглушке, цены «от» из ТЗ 2.8, title и description главной из ТЗ 2.4. Выдуманных отзывов, акций и форм нет. Демо-модули сняты с главной, английский язык выключен;<br>— **таблицы модулей `np_*`** (34 шт.) созданы в базе боевого сайта со справочниками: воронки и этапы CRM, точки 3D-сцены, причины проигрыша;<br>— **прототипы 11 страниц, 4 экранов CRM и 3D-сцена — на боевом домене** без пароля: [`/prototip/`](https://natyazhnyye-potolki.ru/prototip/), [`/prototip/crm/`](https://natyazhnyye-potolki.ru/prototip/crm/), [`/prototip/3d/ceiling-3d/`](https://natyazhnyye-potolki.ru/prototip/3d/ceiling-3d/). В каждой странице `noindex` и заголовок `X-Robots-Tag`, запросов к сторонним хостам нет. Перед запуском сайта убираются одной командой;<br>— SQL из репозитория — в базу боевого сайта одной командой `sql.sh` (копия базы перед применением, префикс `oc_` → `potolki_`) | [`site/production/README.md`](../../site/production/README.md#состояние-на-02122026-ночь-default--naketano-каркас-этапа-2), [`sql.sh`](../../site/production/sql.sh), [`prototypes.sh`](../../site/production/prototypes.sh), [`potolki-frame.sql`](../../site/production/sql/potolki-frame.sql) (до переименования — `naketano-frame.sql`), тесты [`potolki-frame.test.mjs`](../../site/production/tests/potolki-frame.test.mjs), [`sql.test.mjs`](../../site/production/tests/sql.test.mjs), [`prototypes.test.mjs`](../../site/production/tests/prototypes.test.mjs), проверки [`production_frame_shots.mjs`](../../experiments/production_frame_shots.mjs), [`production_prototypes_check.mjs`](../../experiments/production_prototypes_check.mjs) |
| 18 | **Замечания заказчика от 02.12.2026, 18:51: боевой сайт — многостраничный, бренд — «Натяжные потолки»** (ответ на вопрос «это многостраничник или заглушка?»):<br>— **тема `potolki` вместо `naketano`**, бренд «Накетано» убран с сайта, из темы, SQL и прототипов; в шапке и подвале — «Натяжные потолки» и natyazhnyye-potolki.ru;<br>— **многостраничный сайт:** шапка с меню разделов (виды, помещения, цены, освещение, работы, о компании, контакты), **28 страниц «Информации»** со своими title, description и H1, хлебными крошками и формой заявки ([`pages.mjs`](../../site/production/pages/pages.mjs) → [`potolki-pages.sql`](../../site/production/sql/potolki-pages.sql));<br>— **длинная главная:** первый экран, виды, **калькулятор с формой «Отправить расчёт»**, помещения, освещение, порядок работ, цены «от», 3D-сцена, районы, о компании, FAQ, **форма «Задать вопрос»**;<br>— **формы «Вызвать замерщика» и «Оставить заявку»:** телефон с маской и комментарий, без e-mail; модальное окно для кнопок; заявка пишется в `np_lead` и уходит письмом на почту заказчика ([`api/np/lead`](../../site/staging/ocstore/catalog/controller/api/np/lead.php)); без JavaScript форма тоже работает;<br>— **оригинальные значки WhatsApp и Telegram**, **красочный подвал** с 4 колонками ссылок, **подъём блоков при наведении**;<br>— **цены «от»** берутся из прайса калькулятора, **минимальный заказ — 15 000 ₽** (минимальный выезд мастера или бригады); таблицы цен на телефоне листаются внутри статьи | [`site/production/README.md`](../../site/production/README.md), [`theme/potolki/`](../../site/staging/theme/potolki/), тесты [`potolki-frame.test.mjs`](../../site/production/tests/potolki-frame.test.mjs), [`potolki-pages.test.mjs`](../../site/production/tests/potolki-pages.test.mjs), [`lead.test.mjs`](../../site/production/tests/lead.test.mjs), проверка [`production_frame_shots.mjs`](../../experiments/production_frame_shots.mjs) |

## 2. Скриншоты

Все прототипы — ч/б, без дизайна: они фиксируют состав блоков, порядок, формы и цели. Дизайн «вау» делается на этапе 3. Слева — десктоп 1440 px, справа — телефон 360 px.

**Главная**

| Десктоп | Телефон |
|---|---|
| ![Главная, десктоп](../screenshots/stage-2-proto-glavnaya-desktop.png) | ![Главная, телефон](../screenshots/stage-2-proto-glavnaya-mobile.png) |

**Вид потолка, помещение, услуга**

| Вид потолка | Помещение | Услуга |
|---|---|---|
| ![Вид потолка, десктоп](../screenshots/stage-2-proto-vid-potolka-desktop.png) | ![Помещение, десктоп](../screenshots/stage-2-proto-pomeshchenie-desktop.png) | ![Услуга, десктоп](../screenshots/stage-2-proto-usluga-desktop.png) |
| ![Вид потолка, телефон](../screenshots/stage-2-proto-vid-potolka-mobile.png) | ![Помещение, телефон](../screenshots/stage-2-proto-pomeshchenie-mobile.png) | ![Услуга, телефон](../screenshots/stage-2-proto-usluga-mobile.png) |

**Калькулятор, портфолио, проект**

| Калькулятор | Портфолио | Проект |
|---|---|---|
| ![Калькулятор, десктоп](../screenshots/stage-2-proto-kalkulyator-desktop.png) | ![Портфолио, десктоп](../screenshots/stage-2-proto-portfolio-desktop.png) | ![Проект, десктоп](../screenshots/stage-2-proto-proekt-desktop.png) |
| ![Калькулятор, телефон](../screenshots/stage-2-proto-kalkulyator-mobile.png) | ![Портфолио, телефон](../screenshots/stage-2-proto-portfolio-mobile.png) | ![Проект, телефон](../screenshots/stage-2-proto-proekt-mobile.png) |

**Статья, контакты, для бизнеса, метро**

| Статья | Контакты | Для бизнеса | Метро |
|---|---|---|---|
| ![Статья, десктоп](../screenshots/stage-2-proto-statya-desktop.png) | ![Контакты, десктоп](../screenshots/stage-2-proto-kontakty-desktop.png) | ![Для бизнеса, десктоп](../screenshots/stage-2-proto-dlya-biznesa-desktop.png) | ![Метро, десктоп](../screenshots/stage-2-proto-metro-desktop.png) |
| ![Статья, телефон](../screenshots/stage-2-proto-statya-mobile.png) | ![Контакты, телефон](../screenshots/stage-2-proto-kontakty-mobile.png) | ![Для бизнеса, телефон](../screenshots/stage-2-proto-dlya-biznesa-mobile.png) | ![Метро, телефон](../screenshots/stage-2-proto-metro-mobile.png) |

**CRM v1: канбан, сделка, календарь, замерщик**

| Канбан | Карточка сделки | Календарь бригады | Замерщик |
|---|---|---|---|
| ![Канбан, десктоп](../screenshots/stage-2-crm-kanban-desktop.png) | ![Сделка, десктоп](../screenshots/stage-2-crm-sdelka-desktop.png) | ![Календарь, десктоп](../screenshots/stage-2-crm-kalendar-desktop.png) | ![Замерщик, десктоп](../screenshots/stage-2-crm-zamershchik-desktop.png) |
| ![Канбан, телефон](../screenshots/stage-2-crm-kanban-mobile.png) | ![Сделка, телефон](../screenshots/stage-2-crm-sdelka-mobile.png) | ![Календарь, телефон](../screenshots/stage-2-crm-kalendar-mobile.png) | ![Замерщик, телефон](../screenshots/stage-2-crm-zamershchik-mobile.png) |

**3D-сцена:** все кадры раскадровки, десктоп и телефон — в [`raskadrovka-3d.md`](raskadrovka-3d.md#кадры). Первый кадр:

| Десктоп | Телефон |
|---|---|
| ![3D, кадр 1, десктоп](../screenshots/stage-2-3d-1-room-desktop.png) | ![3D, кадр 1, телефон](../screenshots/stage-2-3d-1-room-mobile.png) |

**Боевой домен natyazhnyye-potolki.ru: чистый ocStore** (до привязки домена, через SSH-туннель)

| Витрина | Рабочий стол админки | Установка расширений |
|---|---|---|
| ![Витрина ocStore](../screenshots/stage-2-production-home.png) | ![Рабочий стол админки](../screenshots/stage-2-production-admin-dashboard.png) | ![Установка расширений](../screenshots/stage-2-production-admin-installer.png) |

**Боевой домен после привязки и перехода на https** (02.12.2026, вечер). Слева — как было у заказчика с адресами `http://` в `config.php`, справа — после `https.sh`

| До: вход в админку без стилей | После: вход в админку | После: Расширения → Установка расширений |
|---|---|---|
| ![До: вход](../screenshots/stage-2-production-before-admin-login.png) | ![После: вход](../screenshots/stage-2-production-live-admin-login.png) | ![После: установщик](../screenshots/stage-2-production-live-admin-installer.png) |

**Боевой домен с Unishop2** (02.12.2026, вечер). Слева — скриншот заказчика после установки шаблона без модуля «Настройки шаблона», справа — после установки модуля

| До: витрина «криво» (скриншот заказчика) | После: витрина Unishop2 | После: карточка товара |
|---|---|---|
| ![До: витрина](../screenshots/stage-2-production-unishop2-before-customer.png) | ![После: витрина](../screenshots/stage-2-production-unishop2-home.png) | ![После: карточка](../screenshots/stage-2-production-unishop2-product.png) |

**Боевой домен без Unishop2: `default` + `naketano`, первая примерка** (02.12.2026, 16:53–16:57 UTC, затем возвращён Unishop2). Lighthouse на телефоне — 94, сторонних хостов нет ([все варианты](shablon-bez-pokupki.md))

| Главная | Карточка товара | Главная, телефон | Карточка, телефон |
|---|---|---|---|
| ![Главная naketano](../screenshots/stage-2-production-naketano-home.png) | ![Карточка naketano](../screenshots/stage-2-production-naketano-product.png) | ![Главная naketano, телефон](../screenshots/stage-2-production-naketano-mobile-home.png) | ![Карточка naketano, телефон](../screenshots/stage-2-production-naketano-mobile-product.png) |

**Боевой домен сейчас: многостраничный сайт «Натяжные потолки»** (03.12.2026, по замечаниям заказчика). Главная — длинная лента с калькулятором и формами; страницы видов, помещений и цен — из раздела «Информация»

| Главная | Вид потолка (матовые) | Цены | Контакты |
|---|---|---|---|
| ![Главная](../screenshots/stage-2-production-frame-home-desktop.png) | ![Матовые потолки](../screenshots/stage-2-production-frame-vid-desktop.png) | ![Цены](../screenshots/stage-2-production-frame-ceny-desktop.png) | ![Контакты](../screenshots/stage-2-production-frame-contact-desktop.png) |
| ![Главная, телефон](../screenshots/stage-2-production-frame-home-mobile.png) | ![Матовые потолки, телефон](../screenshots/stage-2-production-frame-vid-mobile.png) | ![Цены, телефон](../screenshots/stage-2-production-frame-ceny-mobile.png) | ![Контакты, телефон](../screenshots/stage-2-production-frame-contact-mobile.png) |

**Калькулятор на главной и окно «Вызвать замерщика»** (площадь 18 м², 6 светильников → «от 19 455 ₽»)

| Калькулятор | Окно заявки | Калькулятор, телефон | Окно заявки, телефон |
|---|---|---|---|
| ![Калькулятор](../screenshots/stage-2-production-calc-desktop.png) | ![Окно заявки](../screenshots/stage-2-production-dialog-desktop.png) | ![Калькулятор, телефон](../screenshots/stage-2-production-calc-mobile.png) | ![Окно заявки, телефон](../screenshots/stage-2-production-dialog-mobile.png) |

**3D-сцена на боевом домене:** [`/prototip/3d/ceiling-3d/`](https://natyazhnyye-potolki.ru/prototip/3d/ceiling-3d/)

![3D-сцена на боевом домене](../screenshots/stage-2-production-3d.png)

## 3. Флажок F2: статус критериев на 02.12.2026

Подробно, с доказательствами и местом для подписей, — [`protokol-F2.md`](protokol-F2.md).

| № | Критерий F2 (ТЗ 2.7.3) | Статус | Что мешает или что дальше |
|---|---|---|---|
| 1 | Выбран и куплен шаблон, Lighthouse ≥ 70 на staging | ✅ Выбран `default` + `naketano` без покупки (решение заказчика 02.12.2026, [варианты](shablon-bez-pokupki.md)); боевой сайт переведён, Unishop2 удалён. Lighthouse на staging — 94, на боевом сайте с каркасом — **99** (Accessibility 100, медиана 3 прогонов, [замер](../../experiments/data/lighthouse-production-frame.txt)) | Покупка не нужна: тема бесплатная. Отступление от ТЗ «куплен» — по решению заказчика |
| 2 | Прототипы 11 шаблонов сайта и 4 экранов CRM утверждены | 🟡 Готовы, открыты на боевом домене [`/prototip/`](https://natyazhnyye-potolki.ru/prototip/) и на скриншотах; главная перенесена на витрину как каркас | Утверждение заказчиком; согласие на HTML вместо Figma |
| 3 | Раскадровка 3D-сцены утверждена | 🟡 [Готова](raskadrovka-3d.md), живая сцена — на боевом домене [`/prototip/3d/ceiling-3d/`](https://natyazhnyye-potolki.ru/prototip/3d/ceiling-3d/) | Ответ по 4 пунктам [«Что согласовать»](raskadrovka-3d.md#что-согласовать) |
| 4 | Спецификация модулей и API согласована, объём CRM v1 зафиксирован | 🟡 [Архитектура](arhitektura.md), [модель данных](model-dannyh.md), [API](api.openapi.json), [маршруты](marshruty.md) готовы | Согласование и ответы на неясности ТЗ ([раздел 6](arhitektura.md#6-неясности-тз-найденные-на-этапе-2)) |
| 5 | Staging закрыт Basic-auth, Git и деплой работают | ✅ Стенд закрыт, деплой `deploy.sh` работает, CI запускает тесты; 🟡 деплой из GitHub Actions ждёт секретов | Владелец репозитория добавляет 3 секрета Beget ([как](../../site/staging/README.md#деплой-из-github-actions)) |

Флажок F2 **не закрыт**: критерии 2–4 ждут утверждения заказчиком, критерий 5 — секретов в настройках репозитория. Всё, что можно сделать без решений заказчика, сделано, включая перенос каркаса на боевой домен. Этап 3 «Дизайн и бренд» по ТЗ 2.7.1 начинается после приёмки F2.

Флажок F1 этапа 1 тоже ещё не подписан ([протокол F1](../stage-1/protokol-F1.md)). Этап 2 начат по прямому указанию заказчика в задаче #9. Хвосты F1 (карта страниц, интервью CRM, топ-10) закрываются параллельно.

## 4. Что нужно от заказчика

1. **Удалить ключ API Yandex Cloud**, опубликованный в задаче #9, и при необходимости выпустить новый. Пока ключ в открытом доступе, им может пользоваться кто угодно за счёт заказчика. Новый ключ передавать не в задаче.
2. **Сменить пароль Beget**: он тоже опубликован в открытой задаче.
3. **Боевой сайт и шаблон** ([порядок действий](../../site/production/README.md#что-сделать-заказчику)):
   - ✅ домен привязан, PHP 7.4 выбран, SSL выпущен, сайт и админка работают по https (02.12.2026);
   - сменить пароль администратора ocStore: он опубликован в открытой задаче;
   - ✅ перенести `storage` из веб-каталога — сделано;
   - ✅ поставить Unishop2 — сделано, шаг «Настройки шаблона» доделан исполнителем;
   - ✅ решение по шаблону — без покупки (02.12.2026): витрина на `default` + `potolki` (до 03.12.2026 — `naketano`), Unishop2 удалён, ключ покупать не нужно.
4. **Утвердить прототипы** 11 шаблонов и 4 экранов CRM. Они открыты без пароля на боевом домене: https://natyazhnyye-potolki.ru/prototip/ (и на staging `/staging/prototip/`, и на скриншотах выше). Согласиться на HTML вместо Figma.
5. **Ответить по раскадровке 3D** (живая сцена: https://natyazhnyye-potolki.ru/prototip/3d/ceiling-3d/) — 4 пункта [«Что согласовать»](raskadrovka-3d.md#что-согласовать).
6. **Согласовать архитектуру, API и объём CRM v1** и ответить на неясности ТЗ ([архитектура, раздел 6](arhitektura.md#6-неясности-тз-найденные-на-этапе-2)).
7. **Решить по PHP 8:** перейти на ocStore 3.0.4.1 + PHP 8.2 до этапа 4 ([выбор шаблона, раздел 4](vybor-shablona.md#4-проверка-ocstore-3037-на-php-8x-q1)). И нужно ли просить у Beget MySQL 8.
8. **Деплой из GitHub Actions:** добавить 3 секрета Beget в настройках репозитория ([как](../../site/staging/README.md#деплой-из-github-actions)).

## 5. Следующий шаг

1. ✅ **Решение по шаблону выполнено** (02.12.2026): боевой сайт на теме `potolki` (бывшая `naketano`), Unishop2 удалён по [порядку](shablon-bez-pokupki.md#7-полное-удаление-unishop2-если-выбран-вариант-в), каркас главной, шапки и подвала — по прототипу.
2. **После замечаний к прототипам, 3D и спецификации:** правки в источниках правды (HTML, JSON, SQL), прогон тестов, протокол F2 на подпись.
3. **После приёмки F2 — этап 3 «Дизайн и бренд»** (ТЗ 2.7.1):
   - мини-брендбук;
   - мудборд и 3 направления стиля;
   - UI-кит;
   - макеты всех шаблонов в Figma;
   - спецификация движения;
   - стиль 3D-сцены.

   Этап закрывается флажком F3.

## 6. Как проверить

```bash
npm test                                         # всё, включая прототипы, схему БД и маршруты (Node 18+, PHP 7.4+)
node --test site/prototypes/tests/*.test.mjs     # только прототипы сайта и CRM
node --test site/staging/tests/*.test.mjs        # схема БД и маршруты
python3 -m http.server 8092 -d site/prototypes   # прототипы: http://127.0.0.1:8092/
node --test site/production/tests/*.test.mjs     # скрипты боевого сайта: тема, SQL, прототипы, каркас
node experiments/production_frame_shots.mjs      # каркас на боевом домене в Chromium + скриншоты
node experiments/production_prototypes_check.mjs # /prototip/ на боевом домене: 200, noindex, без сторонних хостов
# на сервере, из каталога стенда: php8.2 ~/php8_smoke.php 'route=common/home' — проверка ocStore на PHP 8 (vybor-shablona.md, раздел 4)
```
