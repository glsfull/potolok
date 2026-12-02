# Модель данных модулей `np_*`

Документ этапа 2. Он описывает таблицы собственных модулей сайта на ocStore 3.0.3.7 и уточняет ТЗ 2.2.3 «Модель данных» до уровня DDL. Файлы:

| Файл | Что в нём |
|---|---|
| [np-schema.sql](../../site/staging/sql/np-schema.sql) | 34 таблицы `oc_np_*`: только `CREATE TABLE IF NOT EXISTS` |
| [np-seed.sql](../../site/staging/sql/np-seed.sql) | Справочники: воронки и этапы CRM, причины провала, бригада-заглушка, регионы, точки 3D-сцены |
| [schema.test.mjs](../../site/staging/tests/schema.test.mjs) | Проверки схемы и сида без зависимостей: `node --test site/staging/tests/schema.test.mjs` |

Штатные таблицы ocStore (товары, категории, статьи блога, покупатели, пользователи админки) не меняются. Модули хранят свои данные только в таблицах `np_*`.

## Как применяется

1. **Деплой.** [deploy.sh](../../site/staging/deploy.sh) с `WITH_SQL=1` копирует оба файла на сервер. По дороге `sed` заменяет в именах таблиц обратную кавычку с префиксом `oc_` на обратную кавычку с `$DB_PREFIX` (по умолчанию `stg_`; `oc_` скрипт не принимает — это таблицы старого сайта). Потом выполняет `mysql … < np-schema.sql`, затем `mysql … < np-seed.sql`.
2. **Почему замена безопасна.** Подстрока префикса встречается в файлах только внутри имён таблиц в обратных кавычках. Её нет ни в комментариях, ни в именах колонок (поэтому, например, колонка даты документа называется `issued_on`, а не `doc_date`). Это проверяет тест.
3. **Повторный запуск.** Повтор ничего не ломает:
   - схема создаёт только отсутствующие таблицы;
   - сид вставляет только отсутствующие строки (`ON DUPLICATE KEY UPDATE pk = pk`), а правки, сделанные в админке, остаются.
4. **Изменение схемы позже.** `CREATE TABLE IF NOT EXISTS` не меняет уже созданную таблицу. Поэтому колонки в существующие таблицы добавляются отдельными файлами миграций с проверкой через `information_schema`. Этот файл в таком случае не правится.
5. **Одна база с боевым сайтом.** На хостинге `stg_` и `oc_` живут в одной базе. Поэтому:
   - имена внешних ключей не задаются вручную: InnoDB называет их `<таблица>_ibfk_N`, и имя уникально для любого префикса;
   - индексы именуются внутри таблицы и не конфликтуют.

Проверено на MySQL 5.7.44 (Docker, `sql_mode` со `STRICT_TRANS_TABLES` и `NO_ZERO_DATE`): схема и сид применены дважды с префиксом `oc_` и дважды с `stg_`. Получилось 68 таблиц и 84 внешних ключа; повтор не создал ни одной лишней строки. Тест умеет сам поднять одноразовый `mysqld`/`mariadbd` и повторить эту проверку. Если сервера в системе нет, тест пропускается.

## Модули и таблицы

| Модуль | Таблицы | ТЗ |
|---|---|---|
| `np_leads` | `np_lead`, `np_lead_event`, `np_lead_queue`, `np_stoplist`, `np_ratelimit` | 2.2.3, 2.6.2, 2.2.6 |
| `np_crm` | `np_crm_pipeline`, `np_crm_stage`, `np_crm_lost_reason`, `np_crm_deal`, `np_crm_contact`, `np_crm_company`, `np_crm_task`, `np_crm_activity`, `np_crm_crew`, `np_crm_document`, `np_crm_payment` | 2.2.3, 2.6.10 |
| `np_calculator` | `np_calc_price` | 2.2.3, 2.6.3 |
| `np_ceiling3d` | `np_ceiling3d_hotspot` (цены — из `np_calc_price`) | 2.2.3, 2.6.11 |
| `np_portfolio` | `np_project`, `np_project_image`, `np_project_relation` | 2.2.3, 2.6.4 |
| `np_reviews` | `np_review` | 2.2.3, 2.6.5 |
| `np_promo` | `np_promo` | 2.2.3, 2.6.9 |
| `np_landing` | `np_landing` | 2.2.3 (Page), 2.3.3 |
| `np_geo`, `np_metro` | `np_region`, `np_metro_station` | 2.2.3, 2.3.3, 2.3.6 |
| `np_seo` | `np_keyword_cluster`, `np_keyword` | 2.2.3, 2.4, 2.12.1 |
| `np_blog`, `np_autoblog_api` | `np_article_meta`, `np_ai_job` | 2.2.3, 2.5 |
| `np_redirects` | `np_redirect`, `np_404_log` | 2.2.4, 2.6.9 |
| `np_cookie` | `np_consent_log` | 2.6.1 |
| Общий журнал | `np_audit_log` | 2.2.6, 2.6.10 |

Все 25 таблиц `oc_np_*`, названных в ТЗ, есть в схеме. Ещё 9 таблиц добавлены, потому что они нужны функциям из ТЗ:

- `crm_lost_reason`, `project_relation`, `landing`;
- `redirect`, `404_log`, `consent_log`;
- `stoplist`, `ratelimit`, `audit_log`.

## ER-диаграмма

На диаграмме — таблицы, связанные внешними ключами (префикс опущен). Пунктир — логическая связь без FK.

Шесть служебных таблиц ни с чем не связаны, поэтому на диаграмме их нет: `redirect`, `404_log`, `consent_log`, `stoplist`, `ratelimit`, `audit_log`.

```mermaid
erDiagram
    REGION |o--o{ REGION : "parent_id"
    REGION |o--o{ METRO_STATION : "region_id"
    REGION |o--o{ KEYWORD : "region_id"
    KEYWORD_CLUSTER |o--o{ KEYWORD : "cluster_id"
    CALC_PRICE |o..o{ CEILING3D_HOTSPOT : "price_code, без FK"
    CRM_PIPELINE ||--o{ CRM_STAGE : "pipeline_id"
    CRM_PIPELINE |o--o{ CRM_LOST_REASON : "pipeline_id"
    CRM_COMPANY |o--o{ CRM_CONTACT : "company_id"
    PROMO |o--o{ LEAD : "promo_id"
    METRO_STATION |o--o{ LEAD : "metro_station_id"
    CRM_CONTACT |o--o{ LEAD : "contact_id"
    LEAD ||--o{ LEAD_EVENT : "lead_id"
    LEAD ||--o{ LEAD_QUEUE : "lead_id"
    CRM_PIPELINE ||--o{ CRM_DEAL : "pipeline_id"
    CRM_STAGE ||--o{ CRM_DEAL : "stage_id"
    LEAD |o--o{ CRM_DEAL : "lead_id"
    CRM_CONTACT |o--o{ CRM_DEAL : "contact_id"
    CRM_COMPANY |o--o{ CRM_DEAL : "company_id"
    METRO_STATION |o--o{ CRM_DEAL : "metro_station_id"
    REGION |o--o{ CRM_DEAL : "region_id"
    CRM_CREW |o--o{ CRM_DEAL : "crew_id"
    PROMO |o--o{ CRM_DEAL : "promo_id"
    CRM_LOST_REASON |o--o{ CRM_DEAL : "lost_reason_id"
    CRM_DEAL |o--o{ CRM_TASK : "deal_id"
    CRM_CREW |o--o{ CRM_TASK : "crew_id"
    CRM_DEAL |o--o{ CRM_ACTIVITY : "deal_id"
    CRM_CONTACT |o--o{ CRM_ACTIVITY : "contact_id"
    LEAD |o--o{ CRM_ACTIVITY : "lead_id"
    CRM_DEAL ||--o{ CRM_DOCUMENT : "deal_id"
    CRM_DEAL ||--o{ CRM_PAYMENT : "deal_id"
    CRM_DOCUMENT |o--o{ CRM_PAYMENT : "document_id"
    REGION |o--o{ PROJECT : "region_id"
    CRM_DEAL |o--o{ PROJECT : "deal_id"
    PROJECT ||--o{ PROJECT_IMAGE : "project_id"
    PROJECT ||--o{ PROJECT_RELATION : "project_id"
    PROJECT |o--o| REVIEW : "project_id, UNIQUE"
    LEAD |o--o{ REVIEW : "lead_id"
    REGION |o--o{ LANDING : "region_id"
    KEYWORD_CLUSTER |o--o{ LANDING : "cluster_id"
    KEYWORD |o--o{ AI_JOB : "keyword_id"
    KEYWORD_CLUSTER |o--o{ AI_JOB : "cluster_id"
    KEYWORD |o--o{ ARTICLE_META : "keyword_id"
    AI_JOB |o--o| ARTICLE_META : "ai_job_id, UNIQUE"

    REGION {
        int region_id PK
        int parent_id FK
        varchar slug UK
        int yandex_region_id
    }
    METRO_STATION {
        int station_id PK
        varchar system "metro, mck, mcd"
        varchar line_no
        varchar name
        int region_id FK
    }
    KEYWORD_CLUSTER {
        int cluster_id PK
        varchar name UK
        varchar target_url
    }
    KEYWORD {
        int keyword_id PK
        varchar phrase "UK вместе с ws_region_id"
        int ws_region_id
        int cluster_id FK
        int frequency_exact
    }
    CALC_PRICE {
        int price_id PK
        varchar code "UK вместе с tier_min_area"
        decimal tier_min_area
        decimal price
    }
    CEILING3D_HOTSPOT {
        int hotspot_id PK
        varchar scene "UK вместе с code"
        varchar code
        varchar price_code
    }
    PROMO {
        int promo_id PK
        varchar slug UK
        date date_end
    }
    CRM_PIPELINE {
        int pipeline_id PK
        varchar code UK "b2c, b2b, service"
    }
    CRM_STAGE {
        int stage_id PK
        int pipeline_id FK
        varchar code "UK вместе с pipeline_id"
        int sort
        decimal sla_hours
        tinyint is_won
        tinyint is_lost
    }
    CRM_LOST_REASON {
        int lost_reason_id PK
        int pipeline_id FK
        varchar code
    }
    CRM_COMPANY {
        int company_id PK
        varchar inn
    }
    CRM_CONTACT {
        int contact_id PK
        varchar phone UK "E.164"
        int company_id FK
        int customer_id "ocStore, без FK"
    }
    CRM_CREW {
        int crew_id PK
        varchar name UK
        json members
    }
    LEAD {
        int lead_id PK
        char uuid UK
        varchar type
        varchar phone "E.164"
        json calc_payload
        int contact_id FK
        int deal_id "без FK"
    }
    LEAD_EVENT {
        bigint event_id PK
        int lead_id FK
    }
    LEAD_QUEUE {
        int queue_id PK
        int lead_id FK "UK с channel, target"
        varchar status
        datetime next_try_at
    }
    CRM_DEAL {
        int deal_id PK
        int pipeline_id FK
        int stage_id FK
        int lead_id FK
        int contact_id FK
        decimal amount
        int responsible_id "ocStore, без FK"
    }
    CRM_TASK {
        int task_id PK
        int deal_id FK
        datetime due_at
    }
    CRM_ACTIVITY {
        bigint activity_id PK
        int deal_id FK
        varchar type
        varchar external_id "UK с provider"
    }
    CRM_DOCUMENT {
        int document_id PK
        int deal_id FK
        varchar number "UK с type"
    }
    CRM_PAYMENT {
        int payment_id PK
        int deal_id FK
        int document_id FK
        decimal amount
    }
    PROJECT {
        int project_id PK
        varchar slug UK
        int region_id FK
        int deal_id FK
    }
    PROJECT_IMAGE {
        int image_id PK
        int project_id FK
    }
    PROJECT_RELATION {
        int project_id PK, FK
        varchar entity_type PK
        int entity_id PK
    }
    REVIEW {
        int review_id PK
        int project_id FK, UK
        int lead_id FK
        tinyint rating
    }
    LANDING {
        int landing_id PK
        varchar slug UK
        int region_id FK
        int cluster_id FK
    }
    AI_JOB {
        int ai_job_id PK
        varchar job_id UK
        int keyword_id FK
        int cluster_id FK
    }
    ARTICLE_META {
        int article_id PK "ocStore, без FK"
        int ai_job_id FK, UK
        int keyword_id FK
    }
```

## Таблицы

Везде, где не сказано иное:

- ключ — `INT UNSIGNED AUTO_INCREMENT`;
- в каждой таблице есть `created_at` и `updated_at` (`DATETIME`, `ON UPDATE CURRENT_TIMESTAMP`);
- в каждой таблице и у неочевидных колонок есть `COMMENT` со ссылкой на раздел ТЗ.

### География и SEO

| Таблица | Назначение | Ключевые поля | Уникальность и индексы | ТЗ |
|---|---|---|---|---|
| `np_region` | Город, область, округ, район для гео-страниц | `parent_id` (самоссылка), `slug`, `name_prepositional`, `type`, `yandex_region_id`, `has_landing`, `lat`/`lng` | UK `slug`; `yandex_region_id`; (`type`, `has_landing`) | 2.2.3, 2.3.3, 2.4.1 |
| `np_metro_station` | Станции метро, МЦК, МЦД; импорт `appendix/metro-stations.csv` | `system`, `line_no`, `line_name`, `line_color`, `sort` (= `order`), `name`, `lat`/`lng`, `region_id`, `visit_days`, `active` | UK (`system`, `line_no`, `name`); (`system`, `line_no`, `sort`) | 2.2.3, 2.3.6, 2.12.5 |
| `np_keyword_cluster` | Кластер ядра: 1 кластер = 1 URL | `name`, `intent`, `target_url`, `target_entity_type/id`, `meta_title`, `h1`, `meta_description` | UK `name`; `target_url` (неуникальный: каннибализацию показывает предупреждение в админке) | 2.2.3, 2.4 |
| `np_keyword` | Запрос ядра; колонки CSV ядра 1:1 | `phrase`, `ws_region_id`, `cluster_id`, `type` (ВЧ/СЧ/НЧ), `intent`, `is_main`, `frequency_ws`, `frequency_exact`, `freq_exact_ru`, `freq_base_ru`, `freq_region1_est`, `position_last`, `date_checked` | UK (`phrase`, `ws_region_id`); (`cluster_id`, `is_main`) | 2.2.3, 2.12.1 |

### Калькулятор, акции, 3D

| Таблица | Назначение | Ключевые поля | Уникальность и индексы | ТЗ |
|---|---|---|---|---|
| `np_calc_price` | Единый прайс для калькулятора, 3D-сцены и Offer в разметке | `code`, `tier_min_area`, `group_code`, `title`, `unit`, `price`, `material`, `product_id`, `is_own` (◇), `active`, `sort` | UK (`code`, `tier_min_area`); (`group_code`, `active`, `sort`) | 2.2.3, 2.6.3 |
| `np_promo` | Акции; снимаются автоматически по `date_end` | `slug`, `discount_percent`, `date_start`, `date_end`, `applies_to` JSON, `show_on_home` | UK `slug`; (`status`, `date_start`, `date_end`) | 2.2.3, 2.6.9 |
| `np_ceiling3d_hotspot` | Точки сцены «Потолок в разрезе» | `scene`, `code`, `kind`, `host`, `steps`, `pos_left`/`pos_top`, `copies` JSON, `title`, `text`, `price_code`, `target_url`, `camera` JSON | UK (`scene`, `code`); `price_code` | 2.2.3, 2.6.11 |

### Заявки

| Таблица | Назначение | Ключевые поля | Уникальность и индексы | ТЗ |
|---|---|---|---|---|
| `np_lead` | Заявка с любой формы | `uuid`, `type`, `form_id`, `status`, `is_spam`, `phone` E.164, `email`, `calc_payload` JSON, `calc_total`, скрытые поля (`page_url`, `referrer`, `utm_*`, `yclid`, `ym_client_id`), `consent_pd` + `_version` + `_at`, `ip_hash`, `contact_id`, `deal_id`, `anonymized_at` | UK `uuid`; (`phone`, `created_at`) — склейка повторов за 30 мин; (`ip_hash`, `created_at`) — лимиты; (`is_spam`, `status`, `created_at`) — список в админке | 2.2.3, 2.6.2, 2.2.6 |
| `np_lead_event` | История заявки (BIGINT) | `lead_id`, `type`, `status_from/to`, `payload` JSON, `user_id` | (`lead_id`, `created_at`) | 2.2.3, 2.6.2 |
| `np_lead_queue` | Очередь доставки: Telegram, e-mail, вебхуки | `lead_id`, `channel`, `target`, `status` (pending/sent/retry/failed), `attempts`, `next_try_at`, `locked_until`, `last_error` | UK (`lead_id`, `channel`, `target`) — одно сообщение на канал; (`status`, `next_try_at`) — выборка cron | 2.2.3, 2.6.2 |
| `np_stoplist` | Стоп-лист телефонов, IP-хэшей и стоп-слов | `type`, `value` | UK (`type`, `value`) | 2.6.2 |
| `np_ratelimit` | Счётчики лимитов (хранилище — MySQL, по ТЗ) | PK (`bucket`, `window_sec`, `window_start`), `hits` | `window_start` — очистка | 2.2.6 |

### CRM

| Таблица | Назначение | Ключевые поля | Уникальность и индексы | ТЗ |
|---|---|---|---|---|
| `np_crm_pipeline` | Воронки | `code` (b2c/b2b/service), `name` | UK `code` | 2.2.3, 2.6.10 |
| `np_crm_stage` | Этапы | `pipeline_id`, `code`, `name`, `sort`, `color`, `sla_hours`, `required_fields` JSON, `is_won`, `is_lost` | UK (`pipeline_id`, `code`); (`pipeline_id`, `sort`) | 2.2.3, 2.6.10 |
| `np_crm_lost_reason` | Причины провала для отчёта | `pipeline_id` (NULL — общая), `code`, `name` | UK (`pipeline_id`, `code`) | 2.6.10 |
| `np_crm_company` | Компании B2B | `name`, `inn`, `kpp`, `ogrn`, `address`, `segment` | `inn`, `name` (ИНН неуникален: филиалы с разными КПП) | 2.2.3 |
| `np_crm_contact` | Контакт; дедупликация по телефону | `phone` E.164, `email`, `messenger`, `company_id`, `customer_id` (ocStore), согласие ПДн (`consent_pd`, `_version`, `_at`, `consent_lead_id`), `anonymized_at` | UK `phone` (после обезличивания NULL — не мешает); `email`(191) | 2.2.3, 2.2.6 |
| `np_crm_crew` | Бригады и замерщики | `name`, `kind`, `members` JSON, `capacity_m2_day`, `phone`, `color` | UK `name` | 2.2.3 |
| `np_crm_deal` | Сделка | `pipeline_id`, `stage_id`, `sort`, `is_closed`, `lead_id`, `contact_id`, `company_id`, `amount`, `paid_amount`, `calc_payload` JSON, `address`, `metro_station_id`, `region_id`, `measure_at`, `install_at`, `crew_id`, `measurer_id`, `responsible_id`, `source`, `utm` JSON, `yclid`, `ym_client_id`, `lost_reason_id`, `stage_changed_at`, `closed_at` | (`pipeline_id`, `is_closed`, `stage_id`, `sort`) — канбан; (`contact_id`, `is_closed`, `created_at`) — повтор за 30 дней; (`crew_id`, `install_at`), (`measurer_id`, `measure_at`) — календарь; (`stage_id`, `stage_changed_at`) — SLA | 2.2.3, 2.6.10 |
| `np_crm_task` | Задачи: звонок, замер, монтаж | `deal_id`, `type`, `due_at`, `duration_min`, `assignee_id`, `crew_id`, `status`, `remind_at` | (`assignee_id`, `status`, `due_at`); (`status`, `due_at`) | 2.2.3 |
| `np_crm_activity` | Лента сделки, звонки из вебхука АТС (BIGINT) | `deal_id`, `contact_id`, `lead_id`, `type`, `payload` JSON, `call_*`, `provider`, `external_id`, `user_id` | UK (`provider`, `external_id`) — повторный вебхук не дублирует звонок; (`deal_id`, `created_at`) | 2.2.3, 2.6.10 |
| `np_crm_document` | Смета, договор, акт, счёт, КП | `deal_id`, `type`, `number`, `issued_on`, `file`, `total`, `items` JSON | UK (`type`, `number`) | 2.2.3 |
| `np_crm_payment` | Оплаты | `deal_id`, `document_id`, `kind`, `amount`, `method`, `status`, `paid_at` | (`deal_id`, `status`); `paid_at` | 2.2.3 |

### Контент

| Таблица | Назначение | Ключевые поля | Уникальность и индексы | ТЗ |
|---|---|---|---|---|
| `np_project` | Объект портфолио | `slug`, `title`, `completed_at` (поле date), `address_district`, `region_id`, `area_m2`, `price_total`, `duration_days`, `video_url`, `calc_preset` JSON, `deal_id`, `status` | UK `slug`; (`status`, `completed_at`); `area_m2`, `price_total` — фильтры | 2.2.3, 2.6.4 |
| `np_project_image` | Фото до/после | `project_id`, `image`, `kind`, `alt`, `is_cover`, `sort` | (`project_id`, `sort`) | 2.2.3 |
| `np_project_relation` | Связи проекта: типы потолков, помещения, услуги | PK (`project_id`, `entity_type`, `entity_id`) | (`entity_type`, `entity_id`, `project_id`) — «проекты с этим потолком» | 2.2.3 «+ связи» |
| `np_review` | Отзывы с модерацией | `author_name`, `rating`, `text`, `photos` JSON, `source`, `source_url`, `project_id`, `lead_id`, `ceiling_type_id`, `review_date`, `status`, `answer` | UK `project_id` (1 проект — 1 отзыв); (`status`, `review_date`) | 2.2.3, 2.6.5 |
| `np_landing` | SEO-лендинги: помещения, гео, B2B | `type`, `slug` (полный путь), мета, `content` (JSON блоков в MEDIUMTEXT), `region_id`, `cluster_id` | UK `slug`; (`type`, `status`, `sort`) | 2.2.3 (Page), 2.3.3 |
| `np_ai_job` | Журнал заданий автоблога | `job_id`, `topic_id`, `topic`, `keyword`, `cluster`, `status`, `prompt_version`, `tokens_in/out`, `cost`, `article_id`, `request_hash`, `error` | UK `job_id` — повторный POST идемпотентен | 2.2.3, 2.5.3 |
| `np_article_meta` | Расширение статьи блога ocStore | PK `article_id` (ocStore), `lead`, `faq` (JSON в MEDIUMTEXT), `author_id`, `reviewer`, `keyword_id`, `source`, `ai_job_id`, `status`, `publish_at`, `related_service_ids` JSON | UK `ai_job_id`; (`status`, `publish_at`) — публикация по расписанию | 2.2.3, 2.5 |

### Служебные

| Таблица | Назначение | Ключевые поля | Уникальность и индексы | ТЗ |
|---|---|---|---|---|
| `np_redirect` | 301-редиректы, импорт CSV, автосоздание при смене slug | `source_hash`, `source_path`, `target_path`, `http_code`, `is_auto`, `hits` | UK `source_hash` (SHA-256: путь бывает длиннее 191) | 2.2.4 п. 9, 2.6.9 |
| `np_404_log` | Журнал 404, топ битых URL | `path_hash`, `path`, `hits`, `resolved` | UK `path_hash`; (`resolved`, `hits`) | 2.6.9 |
| `np_consent_log` | Обезличенный лог cookie-согласий (BIGINT) | `consent_hash`, `policy_version`, `categories` JSON, `action` | (`consent_hash`, `created_at`) | 2.6.1 |
| `np_audit_log` | Действия админов и API, доступ к ПДн, журнал изменений сделки (BIGINT) | `user_id`, `actor`, `module`, `entity_type/id`, `action`, `changes` JSON | (`entity_type`, `entity_id`, `created_at`); `created_at` — очистка через 90 дней | 2.2.6, 2.6.10 |

## Начальные данные (`np-seed.sql`)

| Что | Сколько | Источник |
|---|---|---|
| Воронки B2C, B2B, «Сервис и гарантия» | 3 | ТЗ 2.6.10 |
| Этапы: B2C 9 + «Провал», B2B 9 + «Провал», сервис 3 | 23 | Названия и порядок — ТЗ 2.6.10; SLA и обязательные поля — [crm-voronki.md](../stage-1/crm-voronki.md) |
| Причины провала: B2C 7, B2B 5 | 12 | [crm-voronki.md](../stage-1/crm-voronki.md) |
| Бригада-заглушка «Бригада 1 (заполнить)» | 1 | До интервью с бригадиром |
| Регионы: Москва (`yandex_region_id` 213), Московская область (1) | 2 | ТЗ 2.4.1 |
| Точки 3D-сцены | 11 | [scene-config.json](../../examples/ceiling-3d/scene-config.json) |

Прайс калькулятора, станции метро и семантическое ядро в сид не входят. Их загружают импортёры модулей из `appendix/*.csv` и ТЗ 2.6.3: там сотни строк, а цены утверждает заказчик.

## Проектные решения

1. **MySQL 5.7, а не 8.** На хостинге (Beget) MySQL 5.7. Поэтому:
   - нет `CHECK` (в 5.7 они игнорируются);
   - нет функциональных индексов и генерируемых колонок;
   - у `JSON` и `TEXT` нет `DEFAULT`;
   - индексируемые `VARCHAR` не длиннее 191 символа (191 × 4 байта = 764 ≤ 767); для длинных колонок — префикс (`email`(191), `utm_source`(100)) или SHA-256 (`np_redirect.source_hash`, `np_404_log.path_hash`);
   - `ROW_FORMAT=DYNAMIC`.

   Допустимые значения (рейтинг 1–5, статусы) проверяет PHP-модуль.
2. **Статусы — `VARCHAR`-коды, а не `ENUM`.** Новое значение не требует `ALTER TABLE` на живой таблице. Список значений — в `COMMENT` колонки. Подписи (например, «новая / в работе / замер …») переводятся в языковых файлах модуля.
3. **Внешние ключи — только между таблицами `np`.** Штатные таблицы ocStore (`customer`, `user`, `product`, `category`, `blog_article`) принадлежат ядру. Часть из них может быть MyISAM, а обновление ocStore может их пересоздать. Поэтому ссылки на них (`customer_id`, `responsible_id`, `product_id`, `article_id` и др.):
   - обычные `INT` (как в ядре) с индексом и комментарием;
   - целостность проверяет модуль.
4. **Правила `ON DELETE`.**
   - `CASCADE` — для зависимых записей: этапы воронки, история и очередь заявки, задачи и лента сделки, фото и связи проекта.
   - `RESTRICT` — где удаление уничтожило бы учёт: этап и воронка с живыми сделками, сделка с документами или оплатами. Сделку закрывают, а не удаляют.
   - `SET NULL` — для необязательных ссылок: контакт, промо, станция, бригада, проект у отзыва.
   - `ON UPDATE CASCADE` — везде.
5. **Создание FK.** Порядок `CREATE` такой, что цель FK создаётся раньше. Имена ограничений не задаются (см. «Как применяется»).
6. **Циклическая пара «заявка ↔ сделка».** Ссылку задаёт `np_crm_deal.lead_id` (FK). Обратная `np_lead.deal_id` — денормализованный кэш для списка заявок, без FK: иначе схему нельзя создать одним проходом без `ALTER`.

   По той же причине `np_crm_contact.consent_lead_id` — без FK.
7. **Отзыв ↔ проект.** В ТЗ поля `Project.review_id` и `Review.project_id` дублируют друг друга. Оставлено одно поле `np_review.project_id` с UNIQUE и FK: связь 1:1 без рассинхронизации.
8. **Дедупликация.** Контакт уникален по телефону E.164 (`VARCHAR(16)`). Заявки защищены так:
   - `uuid` — повторная отправка формы;
   - индекс (`phone`, `created_at`) — склейка повторов за 30 минут.

   Сделка ищется по (`contact_id`, `is_closed`, `created_at`) — повтор за 30 дней. Автоблог защищён `job_id` UNIQUE, звонки — (`provider`, `external_id`), очередь — (`lead_id`, `channel`, `target`).
9. **Персональные данные (152-ФЗ, ТЗ 2.2.6).**
   - Согласие хранится с версией текста и временем в заявке и в контакте.
   - Сырой IP не хранится — только `ip_hash` (SHA-256 с солью). Этого достаточно для лимитов, стоп-листа и доказательства согласия.
   - Обезличивание (по сроку 3 года или по запросу) заполняет `anonymized_at` и обнуляет ПДн. Строка остаётся для отчётов, и поэтому `phone` допускает NULL.
10. **Канбан на 1000 сделок ≤ 1,5 с.** Индекс (`pipeline_id`, `is_closed`, `stage_id`, `sort`) отдаёт открытые сделки воронки в порядке колонок без сортировки в памяти. `is_closed` хранится в сделке, чтобы не соединять с этапами.
11. **JSON.** Тип `JSON` — только для машинных структур, которые пишет код: `calc_payload`, `utm`, `payload`, `camera`, `copies`, `members`, `categories`, `changes`, `items`, `applies_to`. Контент, который правит редактор (блоки лендинга, FAQ статьи), лежит в `MEDIUMTEXT` с JSON внутри. Так неполный черновик не падает на проверке JSON.
12. **Деньги** — `DECIMAL(12,2)`, рубли. Площадь — `DECIMAL(8,2)`. Координаты — `DECIMAL(9,6)`.
13. **Прайс со ступенями.** Цена полотна зависит от площади: ступени 100 / 40 / 25 / 15 / 5 м², ТЗ 2.6.3. Поэтому ключ прайса — (`code`, `tier_min_area`). У позиций без ступеней `tier_min_area` = 0. По той же причине у `np_ceiling3d_hotspot.price_code` нет FK: код в прайсе не уникален.
14. **Таймстемпы.** `created_at` и `updated_at` — `DATETIME DEFAULT CURRENT_TIMESTAMP`, без нулевых дат: в ocStore включён `NO_ZERO_DATE`. Они есть и в журналах, хотя там `updated_at` почти не меняется: это единое правило для всех таблиц.

## Неясности ТЗ и принятые решения

| Где | Неясность | Решение |
|---|---|---|
| 2.6.3 и `scene-config.json` | В прайсе ТЗ коды светильников с префиксом `item.` (`item.spotLight`), а в сцене и `calculator.mjs` — `items.` (`items.spotLight`) | Сид точек берёт коды из `scene-config.json` как есть. Префикс нужно выровнять в одном месте до загрузки прайса. Предлагаем `item.` — как в ТЗ |
| 2.6.10 | Этап провала не назван («провал — с причиной»); для B2B провал в ТЗ не упомянут | Этап «Провал» (`lost`, `is_lost` = 1) добавлен в B2C и B2B (B2B — по [crm-voronki.md](../stage-1/crm-voronki.md)). В сервисе провала нет |
| 2.6.10 | SLA этапов в ТЗ нет; в черновике stage-1 есть «до даты замера», «по договорённости», «5 рабочих дней» | Сроки «по дате» — `sla_hours` = NULL (контроль по `measure_at` / `install_at`); «5 рабочих дней» — 120 ч. Всё уточняется на интервью (критерий 6 флажка F1) |
| 2.2.3 Lead | Типы заявок: callback/calc/zamer/question/b2b/chat; в `formy-i-celi.json` ещё форма `promo` и `metro_zamer` | `type` — `VARCHAR`, допускает `promo`; `metro_zamer` пишется как `type` = zamer, `form_id` = metro_zamer, `metro_station_id` |
| 2.2.3 Lead | «ip_hash» и «согласие (версия + время)» | Сырой IP не храним; согласие — три поля |
| 2.2.3 Project/Review | `Project.review_id` и `Review.project_id` одновременно | Только `np_review.project_id` UNIQUE |
| 2.2.3 Hotspot | `scene` = main/light/niche/profile, а в `scene-config.json` одна сцена с шагами `room`/`canvas`/`baguette`/`floating`/`niche` | Сид пишет `scene` = main; шаги, узел и копии точки — отдельные колонки `steps`, `host`, `copies` |
| 2.2.3 Keyword | Одна колонка `frequency_exact`, а в ядре частоты по региону 1, по России и оценки | Колонки ядра перенесены 1:1, `ws_region_id` входит в уникальный ключ |
| 2.2.3 Region | Типы «город / район / округ / город МО»; для Московской области типа нет | Добавлен `oblast`. ID Wordstat 1 — «Москва и область» (ТЗ 2.4.1), в сиде он у «Московской области» по постановке задачи |
| 2.2.2 | В ТЗ указан MySQL 8, на хостинге 5.7 | Схема совместима с 5.7 и 8.0 |
| 2.2.3 Deal | `source` и `utm` в сделке дублируют заявку | Хранятся в сделке: сделку можно завести вручную, без заявки |
