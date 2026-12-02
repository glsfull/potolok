# Этап 2. Карта маршрутов (ЧПУ) и API

**Версия:** 01.12.2026.

**Что это:** правила адресов сайта natyazhnyye-potolki.ru на ocStore 3.0.3.7. Здесь таблица маршрутов, редиректы, пагинация, фильтры, canonical и коды 404/410. Документ развивает ТЗ 2.2.4 (правила URL) и 2.3.3 (список страниц с URL).

**Источники правды:**

| Что | Файл |
|---|---|
| Таблица маршрутов (машиночитаемая) | [`marshruty.json`](marshruty.json) |
| Эталонная реализация на JS: `slugify`, `normalizeUrl`, `matchRoute` | [`site/staging/lib/routes.mjs`](../../site/staging/lib/routes.mjs) |
| Автотесты | [`site/staging/tests/routes.test.mjs`](../../site/staging/tests/routes.test.mjs) |
| Спецификация API (OpenAPI 3.0.3) | [`api.openapi.json`](api.openapi.json) |
| Формы, цели и 11 шаблонов прототипов | [`formy-i-celi.json`](formy-i-celi.json), [`karta-form-i-celey.md`](karta-form-i-celey.md) |
| Требования | [ТЗ](../TZ.md): 2.2.4, 2.3.3, 2.4.3, 2.5.3, 2.6.2, 2.6.10 |

PHP-модули `np_router` и `np_redirects` повторяют логику `routes.mjs` один в один. Кейсы из `routes.test.mjs` переносятся в PHPUnit. Если меняется маршрут, правка вносится сначала в `marshruty.json`, затем запускаются тесты:

```bash
node --test site/staging/tests/routes.test.mjs
```

## 1. Правила адресов

Правила взяты из ТЗ 2.2.4. В `marshruty.json` они лежат в `rules[]`.

1. **Символы.** Только строчная латиница, цифры и дефис. Транслитерация — по таблице `translit` (ниже).
2. **Один кластер — один URL.** Каждый ВЧ-кластер получает отдельный адрес с основным ключом. О конфликтах предупреждает `np_seo`.
3. **Глубина.** Не больше трёх уровней: `/razdel/podrazdel/stranica/`. Служебный хвост пагинации `page/N/` в лимит не входит: `/blog/montazh/page/2/` — та же страница, что `/blog/montazh/`.
4. **Слеш на конце.** Все страницы заканчиваются на «/». Нет `.html`, `index.php?route=` и ID. Исключение — файлы: `robots.txt`, `sitemap*.xml`, ключ IndexNow.
5. **Канонический хост** — `https://natyazhnyye-potolki.ru/`. В домене стоит «natyazhnyye» (ГОСТ, так куплен домен), в путях — «natyazhnye» (таблица ТЗ). Это не ошибка.
6. **Slug не меняется после публикации.** Если всё же меняется, `np_redirects` сам создаёт 301 со старого адреса.
7. **Статья блога — `/blog/{slug}/` без категории.** Slug статьи не может совпадать со slug категории блога и не может быть `page` — это проверяет `np_seo` при сохранении.
8. **Длина slug** — до 80 символов, без дефисов по краям и двойных дефисов (как в узле n8n «Slug»).
9. **Первый совпавший маршрут выигрывает.** Маршруты проверяются по порядку `routes[]`. Перечисления (`enum`) стоят раньше общих шаблонов.

### Транслитерация

| а | б | в | г | д | е | ё | ж | з | и | й | к | л | м | н | о | п |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| a | b | v | g | d | e | e | zh | z | i | y | k | l | m | n | o | p |

| р | с | т | у | ф | х | ц | ч | ш | щ | ъ | ы | ь | э | ю | я |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| r | s | t | u | f | h | c | ch | sh | shch | — | y | — | e | yu | ya |

Всё, кроме `a–z` и `0–9`, заменяется на дефис. Повторы дефисов схлопываются, дефисы по краям удаляются.

Примеры:

- «Натяжные потолки на кухню» → `natyazhnye-potolki-na-kuhnyu`;
- «Парящий потолок» → `paryashchiy-potolok`;
- «Звёздное небо» → `zvezdnoe-nebo`;
- «Подъезд» → `podezd`.

## 2. Таблица маршрутов

Столбцы таблицы:

- **Template** — тип страницы. Для 11 типов он совпадает с `pages[].id` в `formy-i-celi.json`.
- **Прототип** — HTML-файл из `site/prototypes/`.
  - Без пометки: прототип сделан именно для этой страницы.
  - «(основа)»: страница собирается из блоков этого прототипа, отдельного прототипа нет.
- **Модуль** — кто разбирает адрес. `core:seo_pro` — штатный SEO PRO ocStore (таблица `seo_url`); `np_router` — свой маршрутизатор; `np_seo` и `np_sitemap` — служебные файлы.

| № | Шаблон URL | Пример | Template | Прототип | Модуль | robots | Sitemap |
|---|---|---|---|---|---|---|---|
| 1 | `/` | `/` | home | glavnaya.html | core:seo_pro | index, follow | sitemap-pages.xml |
| 2 | `/robots.txt` | `/robots.txt` | file_robots | — | np_seo | — | — |
| 3 | `/sitemap.xml` | `/sitemap.xml` | file_sitemap_index | — | np_sitemap | — | — |
| 4 | `/sitemap-{part}.xml` | `/sitemap-blog.xml` | file_sitemap | — | np_sitemap | — | — |
| 5 | `/{key}.txt` | `/<ключ IndexNow>.txt` | file_indexnow | — | np_seo | — | — |
| 6 | `/vidy/` | `/vidy/` | hub_vidy | vid-potolka.html (основа) | core:seo_pro | index, follow | sitemap-pages.xml |
| 7 | `/vidy/{tip}/` | `/vidy/matovye/` | ceiling_type | vid-potolka.html | core:seo_pro | index, follow | sitemap-services.xml |
| 8 | `/pomeshcheniya/` | `/pomeshcheniya/` | hub_pomeshcheniya | pomeshchenie.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 9 | `/pomeshcheniya/{pomeshchenie}/` | `/pomeshcheniya/na-kuhnyu/` | room | pomeshchenie.html | np_router | index, follow | sitemap-pages.xml |
| 10 | `/uslugi/` | `/uslugi/` | hub_uslugi | usluga.html (основа) | core:seo_pro | index, follow | sitemap-services.xml |
| 11 | `/uslugi/{usluga}/` | `/uslugi/sliv-vody/` | service | usluga.html | core:seo_pro | index, follow | sitemap-services.xml |
| 12 | `/osveshchenie/` | `/osveshchenie/` | hub_osveshchenie | usluga.html (основа) | core:seo_pro | index, follow | sitemap-services.xml |
| 13 | `/osveshchenie/{vid}/` | `/osveshchenie/trekovye-svetilniki/` | service | usluga.html | core:seo_pro | index, follow | sitemap-services.xml |
| 14 | `/ceny/` | `/ceny/` | prices | kalkulyator.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 15 | `/kalkulyator/` | `/kalkulyator/` | calculator | kalkulyator.html | np_router | index, follow | sitemap-pages.xml |
| 16 | `/portfolio/` | `/portfolio/` | portfolio | portfolio.html | np_router | index, follow | sitemap-portfolio.xml |
| 17 | `/portfolio/page/{n}/` | `/portfolio/page/2/` | portfolio | portfolio.html | np_router | index, follow | — |
| 18 | `/portfolio/{podborka}/` | `/portfolio/paryashchie-potolki/` | portfolio | portfolio.html | np_router | index, follow | sitemap-portfolio.xml |
| 19 | `/portfolio/{proekt}/` | `/portfolio/paryashchiy-potolok-zhk-lyublinskiy-park/` | project | proekt.html | np_router | index, follow | sitemap-portfolio.xml |
| 20 | `/akcii/` | `/akcii/` | promo_list | portfolio.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 21 | `/akcii/{akciya}/` | `/akcii/svetilniki-v-podarok/` | promo | usluga.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 22 | `/otzyvy/` | `/otzyvy/` | reviews | portfolio.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 23 | `/blog/` | `/blog/` | blog_list | statya.html (основа) | core:seo_pro | index, follow | sitemap-blog.xml |
| 24 | `/blog/page/{n}/` | `/blog/page/2/` | blog_list | statya.html (основа) | np_router | index, follow | — |
| 25 | `/blog/{kategoriya}/` | `/blog/vybor-potolka/` | blog_category | statya.html (основа) | core:seo_pro | index, follow | sitemap-blog.xml |
| 26 | `/blog/{kategoriya}/page/{n}/` | `/blog/montazh/page/2/` | blog_category | statya.html (основа) | np_router | index, follow | — |
| 27 | `/blog/{statya}/` | `/blog/kakoy-natyazhnoy-potolok-luchshe-matovyy-ili-glyancevyy/` | article | statya.html | core:seo_pro | index, follow | sitemap-blog.xml |
| 28 | `/dlya-biznesa/` | `/dlya-biznesa/` | b2b | dlya-biznesa.html | np_router | index, follow | sitemap-pages.xml |
| 29 | `/dlya-biznesa/{segment}/` | `/dlya-biznesa/ofisy/` | b2b_segment | dlya-biznesa.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 30 | `/metro/` | `/metro/` | metro | metro.html | np_router | index, follow | sitemap-pages.xml |
| 31 | `/rayony/` | `/rayony/` | region_list | metro.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 32 | `/rayony/{rayon}/` | `/rayony/lyublino/` | region | pomeshchenie.html (основа) | np_router | index, follow | sitemap-pages.xml |
| 33 | `/o-kompanii/` | `/o-kompanii/` | information | statya.html (основа) | core:seo_pro | index, follow | sitemap-pages.xml |
| 34 | `/o-kompanii/{razdel}/` | `/o-kompanii/garantiya/` | information | statya.html (основа) | core:seo_pro | index, follow | sitemap-pages.xml |
| 35 | `/faq/` | `/faq/` | faq | statya.html (основа) | core:seo_pro | index, follow | sitemap-pages.xml |
| 36 | `/kontakty/` | `/kontakty/` | contacts | kontakty.html | core:seo_pro | index, follow | sitemap-pages.xml |
| 37 | `/karta-sayta/` | `/karta-sayta/` | sitemap_html | statya.html (основа) | core:seo_pro | index, follow | sitemap-pages.xml |
| 38 | `/search/` | `/search/?q=…` | search | statya.html (основа) | np_router | noindex, follow | — |
| 39 | `/spasibo/` | `/spasibo/` | thanks | kontakty.html (основа) | core:seo_pro | noindex, nofollow | — |
| 40 | `/{dokument}/` | `/soglasie-na-obrabotku-personalnyh-dannyh/` | legal | statya.html (основа) | core:seo_pro | index, follow | sitemap-pages.xml |
| 41 | `/{stranica}/` | `/novaya-stranica/` | information | statya.html (основа) | core:seo_pro | index, follow | sitemap-pages.xml |

**Что важно в порядке маршрутов.**

- **Портфолио.** `/portfolio/page/{n}/` и подборки (`enum`: `paryashchie-potolki`, `potolki-v-novostroykah`, `svetovye-linii`) стоят раньше проекта `/portfolio/{proekt}/`. Slug `page` у проекта запрещён.
- **Блог.** Категории (`enum` из шести slug) стоят раньше статьи `/blog/{statya}/`. Поэтому `/blog/osveshchenie/` — категория, а не статья.
- **Юридические страницы.** `/{dokument}/` — закрытый список из пяти slug (`politika-konfidencialnosti`, `soglasie-na-obrabotku-personalnyh-dannyh`, `politika-cookie`, `polzovatelskoe-soglashenie`, `rekvizity`).
- **Запасной маршрут.** `/{stranica}/` стоит последним — это обычная страница information из `seo_url`. Нет записи — дальше 404.
- **Файлы.** `/sitemap-{part}.xml` принимает только `pages`, `services`, `portfolio`, `blog`, `images`. Ключ IndexNow — 32 шестнадцатеричных символа.

**Полный список URL.** Все адреса из ТЗ 2.3.3 перечислены в `examples` у своих маршрутов. Тест проверяет, что каждый из них находит маршрут и что это не запасной `/{stranica}/`.

## 3. Порядок разрешения запроса

Как запрос проходит до контроллера ocStore:

```text
Запрос
 1. .htaccess: http→https, www→без www (один 301 на итоговый адрес);
    файлы и /admin, /image, /catalog, /system, /storage — мимо маршрутизатора.
 2. np_redirects::normalize()  = normalizeUrl():
    index.php без route → /;  index.php?route=common/home → /;
    // → /;  верхний регистр → нижний;  нет слеша → слеш;
    …/page/1/ → база;  ?page=N → …/page/N/.
    Всё, что нужно, — одним 301 сразу на итоговый адрес (без цепочек).
 3. np_redirects: таблица oc_np_redirect (старые slug, импорт CSV) → 301 или 410.
 4. np_router::match() = matchRoute() по routes[] из marshruty.json:
    маршруты с module = np_router и np_seo/np_sitemap отдаются своим контроллерам.
 5. SEO PRO (штатный common/seo_pro): маршруты core:seo_pro — по таблице seo_url
    (category_id, product_id, information_id, blog_category_id, article_id).
 6. Ничего не нашлось → 404 (с записью в журнал 404 np_redirects).
```

**Почему `np_router` раньше SEO PRO.** У SEO PRO нет пагинации вида `/page/N/`, своих сущностей (помещения, портфолио, акции, районы) и запрета на категорию в пути статьи. `np_router` берёт только свои шаблоны, остальное отдаёт SEO PRO. Поэтому штатные товары, категории и статьи остаются в `seo_url`, и админка ocStore генерирует и редактирует их slug как обычно.

**`index.php?route=…` с ID** (например, `route=product/product&product_id=42`). `normalizeUrl` возвращает `needsLookup: true`. PHP ищет ЧПУ в `seo_url` и отдаёт 301. Нет ЧПУ — 404.

**API не редиректится.** Адреса `route=api/np/*` и `route=extension/feed/*` отдаются как есть. Они закрыты в robots.txt правилом `Disallow: /index.php?route=`.

## 4. Редиректы

| Откуда | Куда | Код | Где |
|---|---|---|---|
| `http://natyazhnyye-potolki.ru/…` | `https://natyazhnyye-potolki.ru/…` | 301 | .htaccess |
| `https://www.natyazhnyye-potolki.ru/…` | `https://natyazhnyye-potolki.ru/…` | 301 | .htaccess |
| `/index.php`, `/index.php?route=common/home` | `/` | 301 | np_redirects |
| `/index.php?route=information/contact` | `/kontakty/` | 301 | np_redirects |
| `/index.php?route=information/sitemap` | `/karta-sayta/` | 301 | np_redirects |
| `/index.php?route=blog/latest` | `/blog/` | 301 | np_redirects |
| `/index.php?route={маршрут}&{сущность}_id={id}` | ЧПУ из `seo_url` | 301 | np_redirects (поиск по БД) |
| `/Vidy/Matovye` | `/vidy/matovye/` | 301 | np_redirects |
| `/vidy//matovye/` | `/vidy/matovye/` | 301 | np_redirects |
| `/kontakty` | `/kontakty/` | 301 | np_redirects |
| `/blog/page/1/` | `/blog/` | 301 | np_redirects |
| `/blog/?page=3` | `/blog/page/3/` | 301 | np_redirects |
| `/pomeshcheniya/v-ofis/` | `/dlya-biznesa/ofisy/` | 301 | таблица np_redirects (страница № 36 перенесена в B2B) |
| старый slug | новый slug | 301 | таблица np_redirects: создаётся автоматически при смене slug, импорт CSV |

**Правила.**

- **Без цепочек.** Один запрос — не больше одного 301. Если адрес одновременно в верхнем регистре и без слеша, сразу отдаётся итоговый `/…/`. При импорте CSV `np_redirects` схлопывает цепочки A→B→C в A→C.
- **Метки не теряются.** UTM, `yclid`, `gclid`, `openstat`, `from`, `etext` сохраняются в адресе редиректа. Дубли с метками снимают `Clean-param` в robots.txt и canonical на чистый URL. Отдельного редиректа ради меток нет.
- **Ссылки внутри сайта** ведут только на итоговые адреса (ТЗ 2.4.3 п. 6): никаких ссылок на 301 и 404.

## 5. Фильтры, пагинация, canonical

| Ситуация | Пример | robots | canonical | Sitemap |
|---|---|---|---|---|
| Обычная страница | `/vidy/matovye/` | index, follow | на себя | да |
| Метки в адресе | `/vidy/matovye/?utm_source=yandex` | index, follow | `/vidy/matovye/` | — |
| Пагинация, N ≥ 2 | `/blog/page/2/`, `/blog/montazh/page/2/`, `/portfolio/page/2/` | index, follow | на себя | нет |
| Фильтры портфолио | `/portfolio/?type=paryashchie&room=kuhnya` | noindex, follow | `/portfolio/` | нет |
| Фильтры отзывов | `/otzyvy/?type=…&rating=5` | noindex, follow | `/otzyvy/` | нет |
| Подборка портфолио | `/portfolio/paryashchie-potolki/` | index, follow | на себя | да |
| Поиск | `/search/?q=…` | noindex, follow | — | нет |
| «Спасибо» | `/spasibo/` | noindex, nofollow | — | нет |

**Фильтры портфолио:** `type`, `room`, `light`, `rayon`, `area`, `budget`.

- Фильтры — GET-параметры. Мультивыбор передаётся через запятую.
- Порядок параметров неважен: canonical всегда `/portfolio/`.
- Карточки подгружаются через `GET /api/np/portfolio` (см. раздел 8).
- **Подборка вместо фильтра.** Если комбинацию часто ищут, её делают статической подборкой `/portfolio/{podborka}/`: своя страница с текстом, H1 и Title, в sitemap. Если комбинация фильтров совпадает с подборкой, canonical ведёт на подборку.

**Пагинация:**

- В HTML это обычные ссылки `<a href="/blog/page/2/">`. Кнопка «Показать ещё» дополняет их и не заменяет.
- `rel="prev/next"` не выводится: Яндекс его не использует.
- В `robots.txt` закрыт `?page=`. Он всё равно 301-редиректится на `/page/N/`, поэтому в индекс не попадает.
- Номер страницы больше последней — 404.

**robots.txt** (ТЗ 2.4.3):

- `Disallow:` `/index.php?route=`, `/admin`, `/system/`, `?sort=`, `?limit=`, `?page=`, `/search/`, `/spasibo/`;
- `Clean-param: utm_source&utm_medium&utm_campaign&utm_content&utm_term&yclid&gclid&openstat&from&etext`;
- `Sitemap: https://natyazhnyye-potolki.ru/sitemap.xml`. Это индекс файлов `sitemap-pages.xml`, `sitemap-services.xml`, `sitemap-portfolio.xml`, `sitemap-blog.xml` и `sitemap-images.xml`.

## 6. Коды 404 и 410

| Ситуация | Ответ |
|---|---|
| Адрес не совпал ни с одним маршрутом | 404 |
| Маршрут совпал, но записи нет (неизвестный slug, `/rayony/{rayon}/` с `has_landing = 0`, страница пагинации больше последней) | 404 |
| Штатные разделы ocStore, которые не используются: корзина, регистрация, оформление заказа, сравнение (ТЗ, проверка P3) | 404 |
| Страница переехала или slug изменился | 301 на новый адрес (таблица np_redirects) |
| Страница удалена, и есть близкая замена (тип потолка объединён с другим, проект перенесён в подборку) | 301 на замену |
| Страница удалена без замены: снятый проект портфолио, удалённая статья, отменённая услуга | 410 Gone (таблица np_redirects, `code = 410`) |
| Акция закончилась | Повторится — 301 на `/akcii/`; не повторится — 410. Страница акции после окончания не висит с кодом 200 |
| Черновик статьи, `review` и `scheduled` | 404 для посетителей; предпросмотр — только из админки |

**Что на странице 404 и 410.** Это одна и та же фирменная страница (ТЗ 2.3.3 № 75): шутка, поле поиска, ссылки на ключевые разделы. Мета-тег `noindex`. Коды 404 и 410 — настоящие HTTP-коды, не 200.

**Журнал 404.** Каждый 404 пишется в журнал `np_redirects`. В админке видно топ битых URL, из журнала одной кнопкой создаётся 301.

**Как выбирать между 410 и 404.** 410 ставят вручную, когда страница была в индексе и удалена навсегда: Яндекс исключает её быстрее. Для адресов, которых никогда не было, — 404.

## 7. Шаблоны прототипов

В `site/prototypes/` 11 прототипов (`templates_prototypes` в `marshruty.json`). Они покрывают все маршруты.

| Прототип | Страница из `formy-i-celi.json` | Маршруты на этом прототипе |
|---|---|---|
| glavnaya.html | home `/` | `/` |
| vid-potolka.html | ceiling_type `/vidy/matovye/` | `/vidy/{tip}/`; основа для хаба `/vidy/` |
| pomeshchenie.html | room `/pomeshcheniya/na-kuhnyu/` | `/pomeshcheniya/{pomeshchenie}/`; основа для `/pomeshcheniya/` и `/rayony/{rayon}/` |
| usluga.html | service `/uslugi/sliv-vody/` | `/uslugi/{usluga}/`, `/osveshchenie/{vid}/`; основа для хабов `/uslugi/` и `/osveshchenie/`, для `/akcii/{akciya}/` |
| kalkulyator.html | calculator `/kalkulyator/` | `/kalkulyator/`; основа для `/ceny/` |
| portfolio.html | portfolio `/portfolio/` | `/portfolio/`, `/portfolio/page/{n}/`, `/portfolio/{podborka}/`; основа для `/akcii/` и `/otzyvy/` |
| proekt.html | project `/portfolio/paryashchiy-potolok-zhk-lyublinskiy-park/` | `/portfolio/{proekt}/` |
| statya.html | article `/blog/kakoy-natyazhnoy-potolok-luchshe-matovyy-ili-glyancevyy/` | `/blog/{statya}/`; основа для списка и категорий блога, `/o-kompanii/…`, `/faq/`, `/karta-sayta/`, `/search/`, юридических страниц и `/{stranica}/` |
| kontakty.html | contacts `/kontakty/` | `/kontakty/`; основа для `/spasibo/` |
| dlya-biznesa.html | b2b `/dlya-biznesa/` | `/dlya-biznesa/`; основа для `/dlya-biznesa/{segment}/` |
| metro.html | metro `/metro/` | `/metro/`; основа для `/rayony/` |

Тест проверяет, что URL каждой страницы из `formy-i-celi.json` находит маршрут с тем же `template`, что `pages[].id`.

## 8. API

Спецификация — [`api.openapi.json`](api.openapi.json) (OpenAPI 3.0.3, описания на русском). Её можно открыть в Swagger UI или Redocly.

**Адреса.**

- Пути в спецификации записаны как `/api/np/…`. Реальный адрес — `/index.php?route=api/np/…`, query добавляется через `&`.
- Серверы: прод `https://natyazhnyye-potolki.ru` и стенд `https://naketano.ru/staging`. Стенд закрыт Basic-auth.
- ЧПУ для API нет и не нужно: ни один маршрут из `marshruty.json` не начинается с `/api/`.
- **Хвост маршрута.** Штатный ocStore 3 читает последний сегмент `route` как имя метода. Поэтому контроллеры `api/np/*` разбирают хвост сами (`route=api/np/autoblog/article/512`). Запасной вариант работает всегда: `route=api/np/autoblog/article&id=512`.
- **HTTP-метод.** ocStore не маршрутизирует по методу. Контроллер проверяет `REQUEST_METHOD` сам и на чужой метод отвечает 405 с заголовком `Allow`.

| Группа | Методы | Доступ |
|---|---|---|
| Формы | `GET /api/np/csrf`; `POST /api/np/lead`; `POST /api/np/consent` | сессия посетителя, CSRF |
| Калькулятор | `GET /api/np/calc/prices`; `POST /api/np/calc/quote` | открытый, rate limit |
| Автоблог (n8n) | `POST /api/np/autoblog/article`; `GET`, `PATCH /api/np/autoblog/article/{article_id}`; `GET /api/np/autoblog/links`; `GET /api/np/autoblog/prices`; `GET /api/np/stats` (предложение) | Bearer, allowlist IP |
| CRM, `x-scope: crm-v1` | `GET /api/np/crm/pipelines`; `GET /api/np/crm/kanban`; `GET /api/np/crm/deals`; `GET`, `PATCH /api/np/crm/deal/{deal_id}`; `POST /api/np/crm/deal/{deal_id}/stage`; `POST /api/np/crm/deal/{deal_id}/comment`; `GET /api/np/crm/calendar`; `POST /api/np/crm/calendar/event`; `GET /api/np/crm/visits`; `POST /api/np/crm/visit/{visit_id}`; `GET /api/np/zamer/slots` (опция) | сессия админки и `X-User-Token`, или Bearer |
| Вебхуки | `POST /api/np/crm/call` (АТС); `POST /api/np/telegram/webhook` | секрет и подпись провайдера |
| Контент | `GET /api/np/portfolio`; `GET /api/np/search/suggest`; `GET /api/np/ceiling3d/config` | открытый |

**Решения, которых нет в ТЗ.**

- **`GET /api/np/csrf`.** Страницы отдаются из полностраничного кэша, поэтому токен в HTML был бы общим для всех посетителей. Отдельный лёгкий запрос предусматривает ТЗ 2.4.5 п. 1.
- **`POST /api/np/lead` принимает три формата:**
  - `application/x-www-form-urlencoded` — основной;
  - `multipart/form-data` — форма b2b с файлом до 10 МБ;
  - JSON — так нарисовано на диаграмме ТЗ 2.6.2.

  Ответ JSON — при `Accept: application/json`. Без JS форма получает 303 на `/spasibo/`, как у заглушки [`site/stub/public_html/lead.php`](../../site/stub/public_html/lead.php).
- **Ошибки валидации.**
  - Формы и CRM отвечают **422** с `errors: {поле: текст}`.
  - Автоблог отвечает **400**, как записано в ТЗ 2.5.3.
- **Поиск станции метро.** Отдельного API нет: на `/metro/` все станции уже в HTML, фильтр работает на клиенте (`x-not-implemented` в спецификации).
- **CRM.**
  - Канбан грузится одним запросом: первая страница каждой колонки. Колонки догружаются курсором через `/crm/deals`.
  - Карточка и смена этапа используют оптимистичную блокировку (`version`). Конфликт версий — 409.
  - Если не хватает обязательных полей этапа — 422.
