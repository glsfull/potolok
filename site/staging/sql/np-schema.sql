-- =============================================================================
-- Схема данных собственных модулей np_* (этап 2, ТЗ 2.2.3 «Модель данных»).
-- Платформа: ocStore 3.0.3.7 (OpenCart 3), MySQL 5.7, InnoDB, utf8mb4.
--
-- Правила файла:
--   * только CREATE TABLE IF NOT EXISTS: повторное применение ничего не ломает и
--     не трогает данные (DROP, TRUNCATE и ALTER здесь запрещены, см. тест);
--   * имена таблиц записаны со штатным префиксом ocStore (oc + подчёркивание) и только
--     внутри обратных кавычек; больше нигде в файле эта подстрока не встречается,
--     поэтому деплой меняет префикс одной заменой sed (staging: префикс stg_);
--   * имена внешних ключей не задаются: InnoDB строит их из имени таблицы
--     (<таблица>_ibfk_N), поэтому они уникальны и для префикса stg_;
--   * внешние ключи — только между таблицами np; ссылки на штатные таблицы ocStore
--     (покупатель, пользователь админки, товар, категория, статья блога) — обычные
--     INT-колонки с индексом: штатные таблицы не наши, часть из них MyISAM;
--   * индексируемые VARCHAR — не длиннее 191 символа (или префиксный индекс ≤ 191);
--   * порядок: сначала справочники, потом таблицы, которые на них ссылаются.
-- Описание и ER-диаграмма: docs/stage-2/model-dannyh.md.
-- =============================================================================

SET NAMES utf8mb4;

-- -----------------------------------------------------------------------------
-- 1. Справочники SEO и география
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `oc_np_region` (
  `region_id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `parent_id`          INT UNSIGNED NULL COMMENT 'Родительский регион (район → округ → город)',
  `slug`               VARCHAR(64)  NOT NULL COMMENT 'Латиница для ЧПУ гео-страницы (2.2.4)',
  `name`               VARCHAR(128) NOT NULL,
  `name_prepositional` VARCHAR(128) NULL COMMENT 'Предложный падеж с предлогом: «в Люблино»',
  `type`               VARCHAR(16)  NOT NULL DEFAULT 'district' COMMENT 'city | oblast | okrug | district | city_mo',
  `yandex_region_id`   INT UNSIGNED NULL COMMENT 'ID региона Яндекса/Wordstat: 213 = Москва, 1 = Москва и область (2.4.1)',
  `has_landing`        TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Есть гео-страница (условия 2.3.3)',
  `lat`                DECIMAL(9,6) NULL,
  `lng`                DECIMAL(9,6) NULL,
  `sort`               INT          NOT NULL DEFAULT 0,
  `status`             TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`region_id`),
  UNIQUE KEY `uq_slug` (`slug`),
  KEY `idx_parent` (`parent_id`),
  KEY `idx_yandex_region` (`yandex_region_id`),
  KEY `idx_type_landing` (`type`, `has_landing`),
  FOREIGN KEY (`parent_id`) REFERENCES `oc_np_region` (`region_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Города, округа и районы (ТЗ 2.2.3 Region, 2.3.3 гео-страницы)';

CREATE TABLE IF NOT EXISTS `oc_np_metro_station` (
  `station_id`  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `system`      VARCHAR(8)   NOT NULL DEFAULT 'metro' COMMENT 'metro | mck | mcd (колонка system в appendix/metro-stations.csv)',
  `line_no`     VARCHAR(8)   NOT NULL COMMENT 'Номер линии: 1…15, D1…D4, 14 = МЦК; якорь #line-{номер}',
  `line_name`   VARCHAR(64)  NOT NULL,
  `line_color`  CHAR(7)      NOT NULL DEFAULT '#000000' COMMENT 'Цвет линии #RRGGBB',
  `sort`        SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Порядок станции на линии (колонка order в CSV)',
  `name`        VARCHAR(64)  NOT NULL COMMENT 'Название станции (колонка station в CSV)',
  `lat`         DECIMAL(9,6) NULL,
  `lng`         DECIMAL(9,6) NULL,
  `region_id`   INT UNSIGNED NULL COMMENT 'Район Москвы, где станция',
  `visit_days`  VARCHAR(32)  NULL COMMENT 'Дни выезда замерщика, например «пн-вс» или «1,3,5»',
  `travel_min`  SMALLINT UNSIGNED NULL COMMENT 'Оценка времени выезда от шоурума, мин (2.3.6 п. 2)',
  `active`      TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`station_id`),
  UNIQUE KEY `uq_line_station` (`system`, `line_no`, `name`),
  KEY `idx_line_sort` (`system`, `line_no`, `sort`),
  KEY `idx_name` (`name`),
  KEY `idx_region` (`region_id`),
  FOREIGN KEY (`region_id`) REFERENCES `oc_np_region` (`region_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Станции метро, МЦК и МЦД; импорт из приложения 2.12.5 (ТЗ 2.2.3, 2.3.6)';

CREATE TABLE IF NOT EXISTS `oc_np_keyword_cluster` (
  `cluster_id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`               VARCHAR(191) NOT NULL COMMENT 'Название кластера (колонка cluster в ядре 2.12.1)',
  `intent`             VARCHAR(16)  NOT NULL DEFAULT 'commercial' COMMENT 'commercial | informational | mixed',
  `target_url`         VARCHAR(191) NULL COMMENT 'Единственный целевой URL кластера (правило 2.2.3)',
  `target_entity_type` VARCHAR(16)  NULL COMMENT 'page | landing | service | ceiling_type | room | article',
  `target_entity_id`   INT          NULL COMMENT 'ID сущности ocStore или np (без FK: разные таблицы)',
  `meta_title`         VARCHAR(255) NULL COMMENT 'Title из ядра (строка is_main = 1)',
  `h1`                 VARCHAR(255) NULL,
  `meta_description`   VARCHAR(500) NULL,
  `demand_exact`       INT UNSIGNED NULL COMMENT 'Сумма точных частот кластера (кэш отчёта np_seo)',
  `status`             TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`cluster_id`),
  UNIQUE KEY `uq_name` (`name`),
  KEY `idx_target_url` (`target_url`),
  KEY `idx_target_entity` (`target_entity_type`, `target_entity_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Кластеры семантического ядра, 1 кластер = 1 URL (ТЗ 2.2.3, 2.4); np_seo';

CREATE TABLE IF NOT EXISTS `oc_np_keyword` (
  `keyword_id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `cluster_id`         INT UNSIGNED NULL,
  `phrase`             VARCHAR(191) NOT NULL COMMENT 'Запрос (колонка query), нижний регистр',
  `ws_region_id`       INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Регион Wordstat, в котором сняты частоты: 1 = Москва и область, 213 = Москва',
  `region_id`          INT UNSIGNED NULL COMMENT 'Гео-привязка запроса к району (для гео-кластеров)',
  `type`               VARCHAR(4)   NULL COMMENT 'ВЧ | СЧ | НЧ (query_type)',
  `intent`             VARCHAR(16)  NULL COMMENT 'commercial | informational (intent)',
  `is_main`            TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Главный запрос кластера (is_main)',
  `frequency_ws`       INT UNSIGNED NULL COMMENT 'Базовая частота Wordstat в ws_region_id',
  `frequency_exact`    INT UNSIGNED NULL COMMENT 'Точная частота Wordstat ("!") в ws_region_id (freq_exact_ws)',
  `freq_class`         VARCHAR(16)  NULL COMMENT 'Оценка класса частоты, например ">=1000" (freq_class_estimate)',
  `freq_exact_ru`      INT UNSIGNED NULL COMMENT 'Точная частота по России (freq_exact_ru)',
  `freq_base_ru`       INT UNSIGNED NULL COMMENT 'Базовая частота по России (freq_base_ru)',
  `freq_region1_est`   INT UNSIGNED NULL COMMENT 'Оценка частоты для региона 1 (freq_region1_est)',
  `source`             VARCHAR(64)  NULL COMMENT 'Источник строки: bukvarix; site; wordstat …',
  `target_url`         VARCHAR(191) NULL COMMENT 'URL из ядра (обычно равен URL кластера)',
  `target_entity_type` VARCHAR(16)  NULL,
  `target_entity_id`   INT          NULL,
  `position_last`      SMALLINT UNSIGNED NULL COMMENT 'Последняя позиция в Яндексе (Топвизор), NULL = вне топ-100',
  `date_checked`       DATE         NULL COMMENT 'Дата съёма позиции',
  `freq_checked_at`    DATETIME     NULL COMMENT 'Когда сняты частоты Wordstat',
  `created_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`keyword_id`),
  UNIQUE KEY `uq_phrase_region` (`phrase`, `ws_region_id`),
  KEY `idx_cluster_main` (`cluster_id`, `is_main`),
  KEY `idx_region` (`region_id`),
  KEY `idx_target_url` (`target_url`),
  KEY `idx_type_freq` (`type`, `frequency_exact`),
  FOREIGN KEY (`cluster_id`) REFERENCES `oc_np_keyword_cluster` (`cluster_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`region_id`) REFERENCES `oc_np_region` (`region_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Запросы семантического ядра, колонки appendix/semantic-core*.csv (ТЗ 2.2.3, 2.12.1)';

-- -----------------------------------------------------------------------------
-- 2. Калькулятор, акции, 3D-сцена
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `oc_np_calc_price` (
  `price_id`      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code`          VARCHAR(64)  NOT NULL COMMENT 'Код позиции: canvas.matte, item.spotLight, profile.floating …',
  `tier_min_area` DECIMAL(7,2) NOT NULL DEFAULT 0.00 COMMENT 'Ступень площади для полотна: 100 / 40 / 25 / 15 / 5 м²; 0 — без ступени',
  `group_code`    VARCHAR(16)  NOT NULL COMMENT 'canvas | install | profile | insert | wall | item | coefficient | setting (поле group в 2.2.3)',
  `title`         VARCHAR(191) NOT NULL,
  `unit`          VARCHAR(8)   NOT NULL DEFAULT 'pcs' COMMENT 'm2 | m | pcs | coef | rub',
  `price`         DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '₽ за единицу или коэффициент',
  `material`      VARCHAR(8)   NULL COMMENT 'Для полотна: pvc | fabric (выбор цены монтажа)',
  `product_id`    INT          NULL COMMENT 'Товар «Тип потолка» ocStore, если цена относится к полотну (без FK: штатная таблица)',
  `is_own`        TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Цена исполнителя «◇», утверждается заказчиком (2.6.3)',
  `active`        TINYINT(1)   NOT NULL DEFAULT 1,
  `sort`          INT          NOT NULL DEFAULT 0,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`price_id`),
  UNIQUE KEY `uq_code_tier` (`code`, `tier_min_area`),
  KEY `idx_group_sort` (`group_code`, `active`, `sort`),
  KEY `idx_product` (`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Единый прайс калькулятора, 3D-сцены и Offer (ТЗ 2.2.3, 2.6.3); np_calculator';

CREATE TABLE IF NOT EXISTS `oc_np_promo` (
  `promo_id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug`             VARCHAR(128) NOT NULL,
  `title`            VARCHAR(255) NOT NULL,
  `discount_percent` DECIMAL(5,2) NOT NULL DEFAULT 0.00 COMMENT 'Скидка, %; суммируется с другими, итог ≤ 50% (2.6.3)',
  `date_start`       DATE         NULL,
  `date_end`         DATE         NULL COMMENT 'После даты акция снимается автоматически; Offer.validThrough',
  `repeatable`       TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'После окончания повторяемая акция ведёт на список; остальные отвечают 410',
  `conditions`       TEXT         NULL,
  `banner`           VARCHAR(255) NULL COMMENT 'Путь к изображению в image/',
  `applies_to`       JSON         NULL COMMENT '{"landings":[information_id…],"ceiling_types":[product_id…],"services":[product_id…]}',
  `show_on_home`     TINYINT(1)   NOT NULL DEFAULT 0,
  `status`           TINYINT(1)   NOT NULL DEFAULT 1,
  `sort`             INT          NOT NULL DEFAULT 0,
  `created_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`promo_id`),
  UNIQUE KEY `uq_slug` (`slug`),
  KEY `idx_active_dates` (`status`, `date_start`, `date_end`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Акции (ТЗ 2.2.3, 2.6.9); np_promo';

CREATE TABLE IF NOT EXISTS `oc_np_ceiling3d_hotspot` (
  `hotspot_id`  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `scene`       VARCHAR(16)  NOT NULL DEFAULT 'main' COMMENT 'main | light | niche | profile (2.2.3)',
  `code`        VARCHAR(32)  NOT NULL COMMENT 'Код точки из examples/ceiling-3d/scene-config.json',
  `kind`        VARCHAR(8)   NOT NULL DEFAULT 'node' COMMENT 'light | node | mount | material',
  `host`        VARCHAR(16)  NOT NULL DEFAULT 'canvas' COMMENT 'Поверхность комнаты (canvas | slab | wallBack | wallLeft | wallRight) или разрез (baguette | floating | niche)',
  `steps`       VARCHAR(191) NOT NULL DEFAULT '' COMMENT 'Шаги сцены через запятую: room,canvas',
  `pos_left`    DECIMAL(5,2) NOT NULL DEFAULT 0.00 COMMENT 'Позиция по горизонтали в % от поверхности или разреза',
  `pos_top`     DECIMAL(5,2) NOT NULL DEFAULT 0.00 COMMENT 'Позиция по вертикали в % от поверхности или разреза',
  `copies`      JSON         NULL COMMENT 'Дополнительные копии точки [[left, top], …]',
  `title`       VARCHAR(191) NOT NULL,
  `text`        TEXT         NULL,
  `image`       VARCHAR(255) NULL,
  `price_code`  VARCHAR(64)  NULL COMMENT 'Код из прайса калькулятора (code), NULL — цена после замера; без FK: код неуникален из-за ступеней',
  `target_url`  VARCHAR(255) NULL,
  `camera`      JSON         NULL COMMENT 'Ракурс камеры при выборе точки: {"rx","ry","dist","fov","focus"}',
  `sort`        INT          NOT NULL DEFAULT 0,
  `active`      TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`hotspot_id`),
  UNIQUE KEY `uq_scene_code` (`scene`, `code`),
  KEY `idx_scene_sort` (`scene`, `active`, `sort`),
  KEY `idx_price_code` (`price_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Точки 3D-сцены «Потолок в разрезе» (ТЗ 2.2.3, 2.6.11); np_ceiling3d';

-- -----------------------------------------------------------------------------
-- 3. CRM: справочники (воронки, этапы, причины провала, компании, контакты, бригады)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `oc_np_crm_pipeline` (
  `pipeline_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code`        VARCHAR(16)  NOT NULL COMMENT 'b2c | b2b | service',
  `name`        VARCHAR(64)  NOT NULL,
  `sort`        INT          NOT NULL DEFAULT 0,
  `active`      TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`pipeline_id`),
  UNIQUE KEY `uq_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Воронки CRM: B2C, B2B, сервис и гарантия (ТЗ 2.2.3, 2.6.10); np_crm';

CREATE TABLE IF NOT EXISTS `oc_np_crm_stage` (
  `stage_id`        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `pipeline_id`     INT UNSIGNED NOT NULL,
  `code`            VARCHAR(32)  NOT NULL COMMENT 'Код этапа для автоматизаций: new, contacted, paid, lost …',
  `name`            VARCHAR(64)  NOT NULL,
  `sort`            INT          NOT NULL DEFAULT 0,
  `color`           CHAR(7)      NOT NULL DEFAULT '#9E9E9E',
  `sla_hours`       DECIMAL(6,2) NULL COMMENT 'SLA этапа, часов; NULL — по дате события (замер, монтаж)',
  `required_fields` JSON         NULL COMMENT 'Обязательные поля сделки для перехода дальше: ["address","area_m2"]',
  `is_won`          TINYINT(1)   NOT NULL DEFAULT 0,
  `is_lost`         TINYINT(1)   NOT NULL DEFAULT 0,
  `active`          TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`stage_id`),
  UNIQUE KEY `uq_pipeline_code` (`pipeline_id`, `code`),
  KEY `idx_pipeline_sort` (`pipeline_id`, `sort`),
  FOREIGN KEY (`pipeline_id`) REFERENCES `oc_np_crm_pipeline` (`pipeline_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Этапы воронок CRM (ТЗ 2.2.3, 2.6.10); np_crm';

CREATE TABLE IF NOT EXISTS `oc_np_crm_lead_routing` (
  `routing_id`   TINYINT UNSIGNED NOT NULL,
  `rules`        JSON NOT NULL COMMENT 'Начальные этапы и ответственные за заявки с сайта',
  `last_user_id` INT NOT NULL DEFAULT 0 COMMENT 'Последний менеджер, выбранный по очереди',
  `created_at`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`routing_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Распределение заявок по воронкам, этапам и менеджерам CRM (ТЗ 2.6.2)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_api_token` (
  `token_id`   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`    INT NOT NULL,
  `token_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `expires_at` DATETIME NOT NULL,
  `revoked_at` DATETIME NULL,
  PRIMARY KEY (`token_id`),
  UNIQUE KEY `uq_token_hash` (`token_hash`),
  UNIQUE KEY `uq_token_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Токены REST API CRM (ТЗ 2.6.10)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_lost_reason` (
  `lost_reason_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `pipeline_id`    INT UNSIGNED NULL COMMENT 'NULL — причина для всех воронок',
  `code`           VARCHAR(32)  NOT NULL,
  `name`           VARCHAR(128) NOT NULL,
  `sort`           INT          NOT NULL DEFAULT 0,
  `active`         TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`lost_reason_id`),
  UNIQUE KEY `uq_pipeline_code` (`pipeline_id`, `code`),
  KEY `idx_pipeline_sort` (`pipeline_id`, `sort`),
  FOREIGN KEY (`pipeline_id`) REFERENCES `oc_np_crm_pipeline` (`pipeline_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Причины провала сделки для отчёта «Причины отказов» (ТЗ 2.6.10)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_company` (
  `company_id`  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`        VARCHAR(191) NOT NULL,
  `inn`         VARCHAR(12)  NULL COMMENT 'ИНН: 10 цифр (юрлицо) или 12 (ИП)',
  `kpp`         VARCHAR(9)   NULL,
  `ogrn`        VARCHAR(15)  NULL,
  `address`     VARCHAR(500) NULL,
  `segment`     VARCHAR(16)  NULL COMMENT 'office | retail | horeca | medical | developer | government',
  `phone`       VARCHAR(16)  NULL COMMENT 'E.164',
  `email`       VARCHAR(254) NULL,
  `dadata_checked_at` DATETIME NULL COMMENT 'Проверка реквизитов по ИНН через DaData (опция)',
  `responsible_id` INT       NULL COMMENT 'Пользователь админки ocStore (user_id), без FK',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`company_id`),
  KEY `idx_inn` (`inn`),
  KEY `idx_name` (`name`),
  KEY `idx_segment` (`segment`),
  KEY `idx_responsible` (`responsible_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Компании (B2B) CRM (ТЗ 2.2.3, 2.6.10)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_contact` (
  `contact_id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `company_id`         INT UNSIGNED NULL,
  `name`               VARCHAR(100) NULL,
  `phone`              VARCHAR(16)  NULL COMMENT 'E.164 +7XXXXXXXXXX; уникален — ключ дедупликации; NULL после обезличивания',
  `email`              VARCHAR(254) NULL,
  `messenger`          VARCHAR(16)  NULL COMMENT 'telegram | whatsapp | max',
  `messenger_handle`   VARCHAR(64)  NULL,
  `position`           VARCHAR(128) NULL COMMENT 'Должность (для контакта компании)',
  `customer_id`        INT          NULL COMMENT 'Покупатель ocStore (customer_id), если есть; без FK',
  `consent_pd`         TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Согласие на обработку ПДн (152-ФЗ)',
  `consent_pd_version` VARCHAR(32)  NULL COMMENT 'Версия текста согласия',
  `consent_pd_at`      DATETIME     NULL COMMENT 'Время согласия',
  `consent_lead_id`    INT UNSIGNED NULL COMMENT 'Заявка, в которой дано согласие (доказательство); без FK — заявки создаются позже в файле',
  `consent_revoked_at` DATETIME     NULL COMMENT 'Отзыв согласия субъектом',
  `anonymized_at`      DATETIME     NULL COMMENT 'Обезличен по запросу субъекта или по сроку хранения',
  `responsible_id`     INT          NULL COMMENT 'Пользователь админки ocStore (user_id), без FK',
  `created_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`contact_id`),
  UNIQUE KEY `uq_phone` (`phone`),
  KEY `idx_email` (`email`(191)),
  KEY `idx_company` (`company_id`),
  KEY `idx_customer` (`customer_id`),
  KEY `idx_consent_lead` (`consent_lead_id`),
  KEY `idx_responsible` (`responsible_id`),
  FOREIGN KEY (`company_id`) REFERENCES `oc_np_crm_company` (`company_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Контакты CRM, дедупликация по телефону E.164 (ТЗ 2.2.3, 2.6.10, 152-ФЗ 2.2.6)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_erasure_file` (
  `erasure_file_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `contact_id`      INT UNSIGNED NOT NULL,
  `kind`            VARCHAR(16) NOT NULL,
  `filename`        VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`erasure_file_id`),
  UNIQUE KEY `uq_contact_file` (`contact_id`, `kind`, `filename`),
  FOREIGN KEY (`contact_id`) REFERENCES `oc_np_crm_contact` (`contact_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Удаление закрытых вложений обезличенных контактов (ТЗ 2.6.10)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_crew` (
  `crew_id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`            VARCHAR(64)  NOT NULL,
  `kind`            VARCHAR(16)  NOT NULL DEFAULT 'install' COMMENT 'install (бригада) | measure (замерщик) | service (мастер)',
  `members`         JSON         NULL COMMENT '[{"user_id":5,"name":"…","role":"brigadier"}]',
  `capacity_m2_day` DECIMAL(7,2) NULL COMMENT 'Производительность, м² в день (загрузка в календаре)',
  `phone`           VARCHAR(16)  NULL COMMENT 'E.164',
  `color`           CHAR(7)      NOT NULL DEFAULT '#607D8B' COMMENT 'Цвет в календаре',
  `active`          TINYINT(1)   NOT NULL DEFAULT 1,
  `sort`            INT          NOT NULL DEFAULT 0,
  `created_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`crew_id`),
  UNIQUE KEY `uq_name` (`name`),
  KEY `idx_kind_active` (`kind`, `active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Бригады монтажа и замерщики, календарь (ТЗ 2.2.3, 2.6.10)';

-- -----------------------------------------------------------------------------
-- 4. Заявки (np_leads): заявка, история, очередь доставки
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `oc_np_lead` (
  `lead_id`            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `uuid`               CHAR(36)     NOT NULL COMMENT 'UUID заявки: идемпотентность повторной отправки формы',
  `type`               VARCHAR(16)  NOT NULL COMMENT 'callback | zamer | calc | question | b2b | promo | chat (2.2.3, formy-i-celi.json)',
  `form_id`            VARCHAR(32)  NOT NULL DEFAULT '' COMMENT 'Скрытое поле form_id: callback, zamer, metro_zamer …',
  `status`             VARCHAR(16)  NOT NULL DEFAULT 'new' COMMENT 'new | in_work | measure | contract | refused | spam',
  `is_spam`            TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Спам-флаг: не создаёт сделку и не уходит в Telegram',
  `spam_reason`        VARCHAR(64)  NULL COMMENT 'fast_fill | captcha | stoplist | links | rate_limit …',
  `name`               VARCHAR(100) NULL,
  `phone`              VARCHAR(16)  NULL COMMENT 'E.164 +7XXXXXXXXXX (нормализация на сервере)',
  `email`              VARCHAR(254) NULL,
  `comment`            TEXT         NULL COMMENT 'Комментарий или вопрос, HTML удалён',
  `contact_method`     VARCHAR(16)  NULL COMMENT 'call | telegram | whatsapp | max (форма калькулятора)',
  `address`            VARCHAR(255) NULL COMMENT 'Адрес или район (форма замера)',
  `preferred_time`     VARCHAR(64)  NULL COMMENT 'Удобное время: today | tomorrow | дата',
  `company_name`       VARCHAR(255) NULL COMMENT 'Форма B2B',
  `inn`                VARCHAR(12)  NULL COMMENT 'Форма B2B',
  `area_m2`            DECIMAL(8,2) NULL COMMENT 'Площадь объекта (B2B) или из calc_payload',
  `deadline`           VARCHAR(64)  NULL COMMENT 'Сроки (B2B)',
  `file_path`          VARCHAR(255) NULL COMMENT 'Файл вне веб-корня, выдаётся контроллером с проверкой прав',
  `file_name`          VARCHAR(255) NULL,
  `file_mime`          VARCHAR(100) NULL,
  `file_size`          INT UNSIGNED NULL,
  `calc_payload`       JSON         NULL COMMENT 'Параметры калькулятора (скрытое поле), валидный JSON по схеме',
  `calc_total`         DECIMAL(12,2) NULL COMMENT 'Итог, пересчитанный на сервере (total из браузера игнорируется)',
  `promo_id`           INT UNSIGNED NULL COMMENT 'Скрытое поле promo_id (форма акции)',
  `metro_station_id`   INT UNSIGNED NULL COMMENT 'Станция из формы «Вызвать замерщика к м. …» (2.3.6)',
  `page_url`           VARCHAR(2048) NULL COMMENT 'Скрытое поле page_url',
  `referrer`           VARCHAR(2048) NULL COMMENT 'Скрытое поле referrer',
  `utm_source`         VARCHAR(255) NULL,
  `utm_medium`         VARCHAR(255) NULL,
  `utm_campaign`       VARCHAR(255) NULL,
  `utm_content`        VARCHAR(255) NULL,
  `utm_term`           VARCHAR(255) NULL,
  `yclid`              VARCHAR(64)  NULL COMMENT 'Клик Директа: офлайн-конверсии',
  `ym_client_id`       VARCHAR(32)  NULL COMMENT 'ClientID Метрики: офлайн-конверсии',
  `fill_seconds`       SMALLINT UNSIGNED NULL COMMENT 'Время заполнения по ts_start; < 3 с — спам-флаг',
  `consent_pd`         TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Отметка согласия на обработку ПДн (152-ФЗ)',
  `consent_pd_version` VARCHAR(32)  NULL COMMENT 'Версия текста согласия',
  `consent_pd_at`      DATETIME     NULL COMMENT 'Время согласия',
  `ip_hash`            CHAR(64)     NULL COMMENT 'SHA-256 IP с солью: rate limit, стоп-лист и доказательство согласия без хранения IP',
  `user_agent`         VARCHAR(512) NULL,
  `manager_id`         INT          NULL COMMENT 'Пользователь админки ocStore (user_id), без FK',
  `contact_id`         INT UNSIGNED NULL COMMENT 'Контакт CRM, найденный или созданный по телефону',
  `deal_id`            INT UNSIGNED NULL COMMENT 'Сделка CRM; без FK: обратная ссылка на сделку (связь задаёт deal.lead_id)',
  `anonymized_at`      DATETIME     NULL COMMENT 'Обезличена по сроку хранения (3 года) или по запросу субъекта',
  `created_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`lead_id`),
  UNIQUE KEY `uq_uuid` (`uuid`),
  KEY `idx_phone_created` (`phone`, `created_at`),
  KEY `idx_ip_created` (`ip_hash`, `created_at`),
  KEY `idx_status_created` (`is_spam`, `status`, `created_at`),
  KEY `idx_type_created` (`type`, `created_at`),
  KEY `idx_created` (`created_at`),
  KEY `idx_source` (`utm_source`(100), `created_at`),
  KEY `idx_yclid` (`yclid`),
  KEY `idx_ym_client` (`ym_client_id`),
  KEY `idx_promo` (`promo_id`),
  KEY `idx_metro` (`metro_station_id`),
  KEY `idx_manager` (`manager_id`),
  KEY `idx_contact` (`contact_id`),
  KEY `idx_deal` (`deal_id`),
  FOREIGN KEY (`promo_id`) REFERENCES `oc_np_promo` (`promo_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`metro_station_id`) REFERENCES `oc_np_metro_station` (`station_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`contact_id`) REFERENCES `oc_np_crm_contact` (`contact_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Заявки с сайта (ТЗ 2.2.3 Lead, 2.6.2; согласие 152-ФЗ 2.2.6); np_leads';

CREATE TABLE IF NOT EXISTS `oc_np_lead_event` (
  `event_id`    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `lead_id`     INT UNSIGNED NOT NULL,
  `type`        VARCHAR(32)  NOT NULL COMMENT 'created | repeat | status | deal_created | delivered | delivery_failed | spam | restored | anonymized',
  `status_from` VARCHAR(16)  NULL,
  `status_to`   VARCHAR(16)  NULL,
  `payload`     JSON         NULL COMMENT 'Детали события: канал, ошибка, данные повторной заявки',
  `user_id`     INT          NULL COMMENT 'Пользователь админки ocStore (user_id); NULL — система',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`event_id`),
  KEY `idx_lead_created` (`lead_id`, `created_at`),
  KEY `idx_user` (`user_id`),
  FOREIGN KEY (`lead_id`) REFERENCES `oc_np_lead` (`lead_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='История заявки: сохранена → сделка → Telegram → e-mail (ТЗ 2.2.3, 2.6.2)';

CREATE TABLE IF NOT EXISTS `oc_np_lead_queue` (
  `queue_id`      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `lead_id`       INT UNSIGNED NOT NULL,
  `channel`       VARCHAR(16)  NOT NULL COMMENT 'crm | telegram | email | sms | webhook',
  `target`        VARCHAR(191) NOT NULL DEFAULT '' COMMENT 'chat_id, адрес e-mail или код вебхука; пусто — канал целиком',
  `status`        VARCHAR(16)  NOT NULL DEFAULT 'pending' COMMENT 'pending | sent | retry | failed',
  `attempts`      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `next_try_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Cron выбирает status in (pending, retry) и next_try_at <= now',
  `locked_until`  DATETIME     NULL COMMENT 'Блокировка строки обработчиком (защита от двойной отправки)',
  `response_code` SMALLINT     NULL,
  `external_id`   VARCHAR(64)  NULL COMMENT 'message_id Telegram и т. п.',
  `last_error`    TEXT         NULL,
  `sent_at`       DATETIME     NULL,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`queue_id`),
  UNIQUE KEY `uq_lead_channel_target` (`lead_id`, `channel`, `target`),
  KEY `idx_status_next` (`status`, `next_try_at`),
  FOREIGN KEY (`lead_id`) REFERENCES `oc_np_lead` (`lead_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Очередь доставки заявок в каналы, cron раз в минуту (ТЗ 2.2.3, 2.6.2)';

CREATE TABLE IF NOT EXISTS `oc_np_lead_retention` (
  `policy_id` TINYINT UNSIGNED NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`policy_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Включение трёхлетнего срока хранения заявок (ТЗ 2.2.6, Q15)';

CREATE TABLE IF NOT EXISTS `oc_np_telegram_inbound` (
  `config_id` TINYINT UNSIGNED NOT NULL,
  `secret_hash` CHAR(64) NULL,
  `bot_hash` CHAR(64) NULL,
  `admin_url` VARCHAR(255) NOT NULL,
  `staff` JSON NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`config_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Настройки входящих команд бота и привязки сотрудников (ТЗ 2.6.2)';

-- -----------------------------------------------------------------------------
-- 5. CRM: сделка и всё, что к ней привязано
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `oc_np_crm_deal` (
  `deal_id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `pipeline_id`      INT UNSIGNED NOT NULL,
  `stage_id`         INT UNSIGNED NOT NULL,
  `sort`             INT          NOT NULL DEFAULT 0 COMMENT 'Порядок карточки в колонке канбана',
  `is_closed`        TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 — на этапе is_won или is_lost (канбан показывает открытые)',
  `lead_id`          INT UNSIGNED NULL COMMENT 'Заявка, из которой создана сделка',
  `contact_id`       INT UNSIGNED NULL,
  `company_id`       INT UNSIGNED NULL,
  `title`            VARCHAR(255) NOT NULL,
  `amount`           DECIMAL(12,2) NULL COMMENT 'Сумма сделки (по смете или договору)',
  `paid_amount`      DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT 'Сумма оплат (кэш из платежей): «Оплачено», когда равна amount',
  `calc_payload`     JSON         NULL COMMENT 'Расчёт калькулятора, правится по факту замера',
  `area_m2`          DECIMAL(8,2) NULL,
  `address`          VARCHAR(500) NULL COMMENT 'Полный адрес объекта (ПДн; в портфолио — только район)',
  `metro_station_id` INT UNSIGNED NULL,
  `region_id`        INT UNSIGNED NULL COMMENT 'Район объекта: распределение и отчёты',
  `measure_at`       DATETIME     NULL COMMENT 'Дата и время замера',
  `install_at`       DATETIME     NULL COMMENT 'Дата монтажа',
  `crew_id`          INT UNSIGNED NULL COMMENT 'Бригада монтажа',
  `measurer_id`      INT          NULL COMMENT 'Замерщик: пользователь админки ocStore (user_id), без FK',
  `responsible_id`   INT          NULL COMMENT 'Ответственный менеджер: пользователь админки ocStore (user_id), без FK',
  `source`           VARCHAR(32)  NULL COMMENT 'organic_yandex | yandex_business | direct | ads | b2b | phone | manual …',
  `utm`              JSON         NULL COMMENT '{"utm_source": …, "utm_medium": …, "utm_campaign": …, "utm_content": …, "utm_term": …}',
  `yclid`            VARCHAR(64)  NULL,
  `ym_client_id`     VARCHAR(32)  NULL,
  `promo_id`         INT UNSIGNED NULL,
  `lost_reason_id`   INT UNSIGNED NULL,
  `lost_reason`      VARCHAR(255) NULL COMMENT 'Комментарий к причине провала',
  `first_call_at`    DATETIME     NULL COMMENT 'Первый звонок клиенту: SLA и отчёт «скорость первого звонка»',
  `first_call_notified_at` DATETIME NULL COMMENT 'Руководитель получил уведомление о просрочке первого звонка',
  `stage_changed_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Вход на текущий этап: контроль SLA этапа',
  `stage_data`       JSON         NULL COMMENT 'Данные для обязательных полей этапов',
  `closed_at`        DATETIME     NULL,
  `anonymized_at`    DATETIME     NULL,
  `created_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`deal_id`),
  KEY `idx_kanban` (`pipeline_id`, `stage_id`, `sort`) COMMENT 'Канбан: 1000 открытых сделок ≤ 1,5 с',
  KEY `idx_pipeline_open` (`pipeline_id`, `is_closed`, `stage_id`, `sort`),
  KEY `idx_stage` (`stage_id`, `stage_changed_at`),
  KEY `idx_responsible` (`responsible_id`, `is_closed`, `stage_id`),
  KEY `idx_contact_open` (`contact_id`, `is_closed`, `created_at`) COMMENT 'Повторное обращение за 30 дней → открытая сделка',
  KEY `idx_company` (`company_id`),
  KEY `idx_lead` (`lead_id`),
  KEY `idx_metro` (`metro_station_id`),
  KEY `idx_region` (`region_id`),
  KEY `idx_crew_install` (`crew_id`, `install_at`),
  KEY `idx_measurer_measure` (`measurer_id`, `measure_at`),
  KEY `idx_measure_at` (`measure_at`),
  KEY `idx_install_at` (`install_at`),
  KEY `idx_promo` (`promo_id`),
  KEY `idx_lost_reason` (`lost_reason_id`),
  KEY `idx_source_created` (`source`, `created_at`),
  KEY `idx_closed_at` (`closed_at`),
  KEY `idx_yclid` (`yclid`),
  KEY `idx_ym_client` (`ym_client_id`),
  FOREIGN KEY (`pipeline_id`) REFERENCES `oc_np_crm_pipeline` (`pipeline_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY (`stage_id`) REFERENCES `oc_np_crm_stage` (`stage_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY (`lead_id`) REFERENCES `oc_np_lead` (`lead_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`contact_id`) REFERENCES `oc_np_crm_contact` (`contact_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`company_id`) REFERENCES `oc_np_crm_company` (`company_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`metro_station_id`) REFERENCES `oc_np_metro_station` (`station_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`region_id`) REFERENCES `oc_np_region` (`region_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`crew_id`) REFERENCES `oc_np_crm_crew` (`crew_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`promo_id`) REFERENCES `oc_np_promo` (`promo_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`lost_reason_id`) REFERENCES `oc_np_crm_lost_reason` (`lost_reason_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Сделки CRM (ТЗ 2.2.3 Deal, 2.6.10); np_crm';

CREATE TABLE IF NOT EXISTS `oc_np_crm_task` (
  `task_id`      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `deal_id`      INT UNSIGNED NULL COMMENT 'NULL — задача без сделки',
  `type`         VARCHAR(16)  NOT NULL DEFAULT 'call' COMMENT 'call | measure | install | payment | other',
  `title`        VARCHAR(255) NOT NULL,
  `description`  TEXT         NULL,
  `due_at`       DATETIME     NULL COMMENT 'Срок или начало выезда',
  `duration_min` SMALLINT UNSIGNED NULL COMMENT 'Длительность выезда, мин: проверка занятости в календаре',
  `assignee_id`  INT          NULL COMMENT 'Исполнитель: пользователь админки ocStore (user_id), без FK',
  `crew_id`      INT UNSIGNED NULL COMMENT 'Бригада для монтажа',
  `status`       VARCHAR(16)  NOT NULL DEFAULT 'open' COMMENT 'open | done | canceled',
  `remind_at`    DATETIME     NULL COMMENT 'Напоминание в Telegram и админке',
  `reminded_at`  DATETIME     NULL,
  `done_at`      DATETIME     NULL,
  `created_by`   INT          NULL COMMENT 'user_id ocStore; NULL — робот CRM',
  `created_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`task_id`),
  KEY `idx_deal` (`deal_id`, `status`),
  KEY `idx_assignee_due` (`assignee_id`, `status`, `due_at`),
  KEY `idx_status_due` (`status`, `due_at`) COMMENT 'Просроченные задачи на дашборде',
  KEY `idx_crew_due` (`crew_id`, `due_at`),
  KEY `idx_remind` (`remind_at`),
  FOREIGN KEY (`deal_id`) REFERENCES `oc_np_crm_deal` (`deal_id`) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (`crew_id`) REFERENCES `oc_np_crm_crew` (`crew_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Задачи CRM: звонок, замер, монтаж, оплата (ТЗ 2.2.3, 2.6.10)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_activity` (
  `activity_id`     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `deal_id`         INT UNSIGNED NULL COMMENT 'NULL — звонок ещё не привязан к сделке',
  `contact_id`      INT UNSIGNED NULL,
  `lead_id`         INT UNSIGNED NULL COMMENT 'Повторная заявка, добавленная в ленту',
  `type`            VARCHAR(16)  NOT NULL COMMENT 'note | call | stage | message | file | lead | email | change',
  `payload`         JSON         NULL COMMENT 'Детали: текст, этап от/до, файл, изменённые поля',
  `call_direction`  VARCHAR(8)   NULL COMMENT 'in | out (телефония)',
  `call_phone`      VARCHAR(16)  NULL COMMENT 'Номер собеседника, E.164',
  `call_duration_s` INT UNSIGNED NULL,
  `call_record_url` VARCHAR(500) NULL COMMENT 'Ссылка на запись в облачной АТС',
  `provider`        VARCHAR(16)  NULL COMMENT 'mango | telphin | uis …',
  `external_id`     VARCHAR(64)  NULL COMMENT 'ID звонка АТС: повторный вебхук не дублирует запись',
  `user_id`         INT          NULL COMMENT 'Автор: пользователь админки ocStore (user_id); NULL — система',
  `created_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Правка заметки',
  PRIMARY KEY (`activity_id`),
  UNIQUE KEY `uq_provider_external` (`provider`, `external_id`),
  KEY `idx_deal_created` (`deal_id`, `created_at`),
  KEY `idx_contact_created` (`contact_id`, `created_at`),
  KEY `idx_lead` (`lead_id`),
  KEY `idx_call_phone` (`call_phone`, `created_at`),
  KEY `idx_type_created` (`type`, `created_at`),
  KEY `idx_user` (`user_id`),
  FOREIGN KEY (`deal_id`) REFERENCES `oc_np_crm_deal` (`deal_id`) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (`contact_id`) REFERENCES `oc_np_crm_contact` (`contact_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`lead_id`) REFERENCES `oc_np_lead` (`lead_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Лента сделки: заметки, звонки (вебхук АТС), смена этапа, сообщения, файлы (ТЗ 2.2.3, 2.6.10)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_document` (
  `document_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `deal_id`     INT UNSIGNED NOT NULL,
  `type`        VARCHAR(16)  NOT NULL COMMENT 'estimate | contract | act | invoice | offer',
  `number`      VARCHAR(32)  NOT NULL COMMENT 'Номер по сквозной нумерации типа',
  `issued_on`   DATE         NOT NULL COMMENT 'Дата документа',
  `file`        VARCHAR(255) NULL COMMENT 'PDF вне веб-корня',
  `total`       DECIMAL(12,2) NULL,
  `items`       JSON         NULL COMMENT 'Позиции сметы (из калькулятора с правкой по замеру)',
  `status`      VARCHAR(16)  NOT NULL DEFAULT 'draft' COMMENT 'draft | sent | signed | canceled',
  `user_id`     INT          NULL COMMENT 'Автор: user_id ocStore, без FK',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`document_id`),
  UNIQUE KEY `uq_type_number` (`type`, `number`),
  KEY `idx_deal_type` (`deal_id`, `type`),
  KEY `idx_user` (`user_id`),
  FOREIGN KEY (`deal_id`) REFERENCES `oc_np_crm_deal` (`deal_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Документы сделки: смета, договор, акт, счёт (ТЗ 2.2.3, 2.6.10)';

CREATE TABLE IF NOT EXISTS `oc_np_crm_payment` (
  `payment_id`  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `deal_id`     INT UNSIGNED NOT NULL,
  `document_id` INT UNSIGNED NULL COMMENT 'Счёт или договор, по которому оплата',
  `kind`        VARCHAR(16)  NOT NULL DEFAULT 'prepay' COMMENT 'prepay | surcharge | installment | refund',
  `amount`      DECIMAL(12,2) NOT NULL COMMENT 'Сумма, ₽; для возврата — положительная, знак задаёт kind',
  `method`      VARCHAR(16)  NULL COMMENT 'cash | card | bank | installment',
  `status`      VARCHAR(16)  NOT NULL DEFAULT 'paid' COMMENT 'planned | paid | canceled',
  `due_at`      DATE         NULL COMMENT 'Плановая дата (рассрочка)',
  `paid_at`     DATETIME     NULL,
  `comment`     VARCHAR(255) NULL,
  `user_id`     INT          NULL COMMENT 'Кто внёс: user_id ocStore, без FK',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`payment_id`),
  KEY `idx_deal_status` (`deal_id`, `status`),
  KEY `idx_document` (`document_id`),
  KEY `idx_paid_at` (`paid_at`),
  KEY `idx_user` (`user_id`),
  FOREIGN KEY (`deal_id`) REFERENCES `oc_np_crm_deal` (`deal_id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY (`document_id`) REFERENCES `oc_np_crm_document` (`document_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Оплаты сделки: предоплата, доплата, рассрочка, возврат (ТЗ 2.2.3, 2.6.10)';

-- -----------------------------------------------------------------------------
-- 6. Контент: портфолио, отзывы, лендинги, блог и автоблог
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `oc_np_project` (
  `project_id`       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug`             VARCHAR(128) NOT NULL COMMENT '/portfolio/{slug}/; после публикации не меняется',
  `title`            VARCHAR(255) NOT NULL,
  `meta_title`       VARCHAR(255) NULL,
  `meta_description` VARCHAR(500) NULL,
  `h1`               VARCHAR(255) NULL,
  `completed_at`     DATE         NULL COMMENT 'Дата объекта (поле date в 2.2.3)',
  `address_district` VARCHAR(191) NULL COMMENT 'Только район или ЖК, без номера дома и квартиры',
  `region_id`        INT UNSIGNED NULL COMMENT 'Район (фильтр портфолио)',
  `area_m2`          DECIMAL(8,2) NULL,
  `price_total`      DECIMAL(12,2) NULL,
  `duration_days`    SMALLINT UNSIGNED NULL,
  `task_text`        TEXT         NULL COMMENT 'Задача',
  `solution_text`    MEDIUMTEXT   NULL COMMENT 'Решение',
  `materials`        TEXT         NULL COMMENT 'Использованные материалы',
  `estimate`         JSON         NULL COMMENT 'Смета (опционально, с согласия клиента)',
  `calc_preset`      JSON         NULL COMMENT 'Параметры для кнопки «Хочу так же» (калькулятор)',
  `video_url`        VARCHAR(255) NULL COMMENT 'Rutube / VK Видео',
  `deal_id`          INT UNSIGNED NULL COMMENT 'Сделка CRM, из которой объект попал в портфолио',
  `show_on_home`     TINYINT(1)   NOT NULL DEFAULT 0,
  `status`           TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '0 — черновик, 1 — опубликован',
  `sort`             INT          NOT NULL DEFAULT 0,
  `created_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`project_id`),
  UNIQUE KEY `uq_slug` (`slug`),
  KEY `idx_status_date` (`status`, `completed_at`),
  KEY `idx_home` (`show_on_home`, `status`, `sort`),
  KEY `idx_region` (`region_id`),
  KEY `idx_area` (`area_m2`),
  KEY `idx_price` (`price_total`),
  KEY `idx_deal` (`deal_id`),
  FOREIGN KEY (`region_id`) REFERENCES `oc_np_region` (`region_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`deal_id`) REFERENCES `oc_np_crm_deal` (`deal_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Проекты портфолио (ТЗ 2.2.3 Project, 2.6.4); np_portfolio';

CREATE TABLE IF NOT EXISTS `oc_np_project_image` (
  `image_id`   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `project_id` INT UNSIGNED NOT NULL,
  `image`      VARCHAR(255) NOT NULL COMMENT 'Путь в image/ (WebP, EXIF удалён)',
  `kind`       VARCHAR(8)   NOT NULL DEFAULT 'after' COMMENT 'before | after | process',
  `alt`        VARCHAR(255) NULL,
  `width`      SMALLINT UNSIGNED NULL,
  `height`     SMALLINT UNSIGNED NULL,
  `is_cover`   TINYINT(1)   NOT NULL DEFAULT 0,
  `sort`       INT          NOT NULL DEFAULT 0,
  `created_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`image_id`),
  KEY `idx_project_sort` (`project_id`, `sort`),
  FOREIGN KEY (`project_id`) REFERENCES `oc_np_project` (`project_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Фото проекта портфолио до/после (ТЗ 2.2.3, 2.6.4)';

CREATE TABLE IF NOT EXISTS `oc_np_project_relation` (
  `project_id`  INT UNSIGNED NOT NULL,
  `entity_type` VARCHAR(16)  NOT NULL COMMENT 'ceiling_type (товар) | room (категория/лендинг) | service (товар) | lighting (код)',
  `entity_id`   INT          NOT NULL COMMENT 'ID штатной сущности ocStore или np_landing; без FK',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`project_id`, `entity_type`, `entity_id`),
  KEY `idx_entity` (`entity_type`, `entity_id`, `project_id`),
  FOREIGN KEY (`project_id`) REFERENCES `oc_np_project` (`project_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Связи проекта с типами потолков, помещениями, услугами (ТЗ 2.2.3 «+ связи», фильтры 2.6.4)';

CREATE TABLE IF NOT EXISTS `oc_np_review` (
  `review_id`       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `author_name`     VARCHAR(100) NOT NULL,
  `rating`          TINYINT UNSIGNED NOT NULL DEFAULT 5 COMMENT '1–5 (проверка в модуле: CHECK в MySQL 5.7 не работает)',
  `text`            TEXT         NOT NULL,
  `photos`          JSON         NULL COMMENT 'До 5 файлов WebP в закрытом каталоге np-review-photos',
  `video_url`       VARCHAR(255) NULL COMMENT 'Видеоотзыв Rutube / VK Видео',
  `source`          VARCHAR(16)  NOT NULL DEFAULT 'site' COMMENT 'site | yandex_maps | 2gis | avito',
  `source_url`      VARCHAR(500) NULL COMMENT 'Ссылка на оригинал при переносе',
  `project_id`      INT UNSIGNED NULL COMMENT 'Проект портфолио: один отзыв на проект',
  `lead_id`         INT UNSIGNED NULL COMMENT 'Заявка клиента: метка «Проверенный клиент»',
  `ceiling_type_id` INT          NULL COMMENT 'Тип потолка — товар ocStore (product_id), без FK',
  `review_date`     DATE         NOT NULL COMMENT 'Дата отзыва (поле date в 2.2.3)',
  `status`          VARCHAR(16)  NOT NULL DEFAULT 'pending' COMMENT 'pending (на модерации) | published | rejected',
  `consent_publish` TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Согласие автора на публикацию (форма на сайте)',
  `schema_approved` TINYINT(1)   NOT NULL DEFAULT 0 COMMENT 'Подлинность подтверждена модератором',
  `answer`          TEXT         NULL COMMENT 'Ответ компании',
  `answered_at`     DATETIME     NULL,
  `ip_hash`         CHAR(64)     NULL,
  `created_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`review_id`),
  UNIQUE KEY `uq_project` (`project_id`),
  KEY `idx_status_date` (`status`, `review_date`),
  KEY `idx_type_status` (`ceiling_type_id`, `status`),
  KEY `idx_rating` (`status`, `rating`),
  KEY `idx_lead` (`lead_id`),
  FOREIGN KEY (`project_id`) REFERENCES `oc_np_project` (`project_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`lead_id`) REFERENCES `oc_np_lead` (`lead_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Отзывы с модерацией (ТЗ 2.2.3 Review, 2.6.5); np_reviews';

CREATE TABLE IF NOT EXISTS `oc_np_landing` (
  `landing_id`       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `type`             VARCHAR(16)  NOT NULL DEFAULT 'landing' COMMENT 'landing | room | geo | b2b | metro | price',
  `slug`             VARCHAR(191) NOT NULL COMMENT 'Полный путь без домена: /pomeshcheniya/na-kuhnyu/',
  `title`            VARCHAR(255) NOT NULL COMMENT 'Название в админке и меню',
  `meta_title`       VARCHAR(255) NULL,
  `meta_description` VARCHAR(500) NULL,
  `h1`               VARCHAR(255) NULL,
  `intro`            TEXT         NULL,
  `content`          MEDIUMTEXT   NULL COMMENT 'Блоки конструктора, JSON (текст: правится редактором)',
  `canonical`        VARCHAR(255) NULL,
  `robots`           VARCHAR(32)  NOT NULL DEFAULT 'index,follow',
  `region_id`        INT UNSIGNED NULL COMMENT 'Для гео-страницы района',
  `cluster_id`       INT UNSIGNED NULL COMMENT 'Кластер ядра этой страницы',
  `price_from`       DECIMAL(12,2) NULL COMMENT 'Для помещения: «от … ₽»',
  `status`           TINYINT(1)   NOT NULL DEFAULT 0,
  `sort`             INT          NOT NULL DEFAULT 0,
  `created_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'date_modified: lastmod в sitemap',
  PRIMARY KEY (`landing_id`),
  UNIQUE KEY `uq_slug` (`slug`),
  KEY `idx_type_status` (`type`, `status`, `sort`),
  KEY `idx_region` (`region_id`),
  KEY `idx_cluster` (`cluster_id`),
  FOREIGN KEY (`region_id`) REFERENCES `oc_np_region` (`region_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`cluster_id`) REFERENCES `oc_np_keyword_cluster` (`cluster_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='SEO-лендинги с конструктором блоков: помещения, гео, B2B (ТЗ 2.2.3 Page, 2.3.3); np_landing';

CREATE TABLE IF NOT EXISTS `oc_np_ai_job` (
  `ai_job_id`      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `job_id`         VARCHAR(64)  NOT NULL COMMENT '{id темы}-{PROMPT_VERSION}, например BLOG-032-blog-v3: идемпотентность POST',
  `topic_id`       VARCHAR(16)  NOT NULL COMMENT 'id темы из appendix/blog-topics.csv (BLOG-032)',
  `topic`          VARCHAR(255) NOT NULL COMMENT 'Заголовок темы',
  `keyword`        VARCHAR(191) NULL COMMENT 'main_keyword темы',
  `cluster`        VARCHAR(191) NULL COMMENT 'Кластер (текстом, как в таблице тем)',
  `keyword_id`     INT UNSIGNED NULL,
  `cluster_id`     INT UNSIGNED NULL,
  `status`         VARCHAR(16)  NOT NULL DEFAULT 'received' COMMENT 'received | created | updated | rejected | published | error',
  `prompt_version` VARCHAR(32)  NULL,
  `model`          VARCHAR(64)  NULL COMMENT 'Модель LLM',
  `tokens_in`      INT UNSIGNED NOT NULL DEFAULT 0,
  `tokens_out`     INT UNSIGNED NOT NULL DEFAULT 0,
  `cost`           DECIMAL(10,4) NOT NULL DEFAULT 0.0000 COMMENT 'Стоимость генерации, ₽',
  `uniqueness`     DECIMAL(5,2) NULL COMMENT 'Уникальность Text.ru, %',
  `article_id`     INT          NULL COMMENT 'Статья блога ocStore (article_id), без FK',
  `publish_at`     DATETIME     NULL,
  `request_hash`   CHAR(64)     NULL COMMENT 'SHA-256 тела запроса: повтор с тем же телом → 200, с другим — обновление черновика',
  `attempts`       SMALLINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Число POST с этим job_id',
  `error`          TEXT         NULL,
  `client_ip_hash` CHAR(64)     NULL,
  `created_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`ai_job_id`),
  UNIQUE KEY `uq_job_id` (`job_id`),
  KEY `idx_topic` (`topic_id`),
  KEY `idx_status_created` (`status`, `created_at`),
  KEY `idx_article` (`article_id`),
  KEY `idx_keyword` (`keyword_id`),
  KEY `idx_cluster` (`cluster_id`),
  FOREIGN KEY (`keyword_id`) REFERENCES `oc_np_keyword` (`keyword_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`cluster_id`) REFERENCES `oc_np_keyword_cluster` (`cluster_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Журнал заданий автоблога, идемпотентность по job_id (ТЗ 2.2.3, 2.5.3); np_autoblog_api';

CREATE TABLE IF NOT EXISTS `oc_np_article_meta` (
  `article_id`          INT          NOT NULL COMMENT 'Статья блога ocStore (article_id), без FK: штатная таблица',
  `lead`                TEXT         NULL COMMENT 'Лид-абзац',
  `faq`                 MEDIUMTEXT   NULL COMMENT 'FAQ, JSON [{"q":…,"a":…}] (текст: правится редактором)',
  `cover_image`         VARCHAR(255) NULL,
  `author_id`           INT          NULL COMMENT 'Автор: user_id ocStore, без FK',
  `reviewer`            VARCHAR(128) NULL COMMENT 'Эксперт, проверивший статью',
  `keyword_id`          INT UNSIGNED NULL COMMENT 'Целевой запрос',
  `source`              VARCHAR(8)   NOT NULL DEFAULT 'manual' COMMENT 'manual | ai',
  `ai_job_id`           INT UNSIGNED NULL COMMENT 'Задание автоблога, если статья сгенерирована',
  `status`              VARCHAR(16)  NOT NULL DEFAULT 'draft' COMMENT 'draft | review | scheduled | published',
  `publish_at`          DATETIME     NULL,
  `related_service_ids` JSON         NULL COMMENT 'Перелинковка: product_id услуг [12, 15]',
  `created_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`article_id`),
  UNIQUE KEY `uq_ai_job` (`ai_job_id`),
  KEY `idx_status_publish` (`status`, `publish_at`),
  KEY `idx_keyword` (`keyword_id`),
  KEY `idx_author` (`author_id`),
  FOREIGN KEY (`keyword_id`) REFERENCES `oc_np_keyword` (`keyword_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (`ai_job_id`) REFERENCES `oc_np_ai_job` (`ai_job_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Расширение статьи блога ocStore: FAQ, эксперт, ключ, ИИ, статус (ТЗ 2.2.3 Article, 2.5)';

-- -----------------------------------------------------------------------------
-- 7. Служебные: редиректы и 404, согласия cookie, стоп-лист, rate limit, журнал
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `oc_np_redirect` (
  `redirect_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source_hash` CHAR(64)     NOT NULL COMMENT 'SHA-256 нормализованного source_path: уникальность длинных URL',
  `source_path` VARCHAR(1024) NOT NULL COMMENT 'Старый путь без домена',
  `target_path` VARCHAR(1024) NOT NULL COMMENT 'Новый путь или абсолютный URL',
  `http_code`   SMALLINT UNSIGNED NOT NULL DEFAULT 301,
  `is_auto`     TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 — создан автоматически при смене slug',
  `entity_type` VARCHAR(16)  NULL COMMENT 'Сущность, чей slug сменился',
  `entity_id`   INT          NULL,
  `hits`        INT UNSIGNED NOT NULL DEFAULT 0,
  `last_hit_at` DATETIME     NULL,
  `active`      TINYINT(1)   NOT NULL DEFAULT 1,
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`redirect_id`),
  UNIQUE KEY `uq_source` (`source_hash`),
  KEY `idx_entity` (`entity_type`, `entity_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Таблица 301-редиректов с импортом CSV (ТЗ 2.2.4 п. 9, 2.6.9); np_redirects';

CREATE TABLE IF NOT EXISTS `oc_np_404_log` (
  `log_id`        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `path_hash`     CHAR(64)     NOT NULL COMMENT 'SHA-256 пути',
  `path`          VARCHAR(1024) NOT NULL,
  `last_referrer` VARCHAR(1024) NULL,
  `hits`          INT UNSIGNED NOT NULL DEFAULT 1,
  `resolved`      TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 — добавлен редирект',
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Первое попадание',
  `updated_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Последнее попадание (hits + 1)',
  PRIMARY KEY (`log_id`),
  UNIQUE KEY `uq_path` (`path_hash`),
  KEY `idx_top` (`resolved`, `hits`),
  KEY `idx_last_seen` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Журнал 404 с топом битых URL (ТЗ 2.6.9); np_redirects';

CREATE TABLE IF NOT EXISTS `oc_np_consent_log` (
  `consent_log_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `consent_hash`   CHAR(64)     NOT NULL COMMENT 'Хэш ID согласия из cookie np_consent (обезличенно)',
  `policy_version` VARCHAR(32)  NOT NULL,
  `categories`     JSON         NOT NULL COMMENT '{"necessary":true,"analytics":false,"marketing":false}',
  `action`         VARCHAR(16)  NOT NULL DEFAULT 'accept_all' COMMENT 'accept_all | necessary | custom | revoke',
  `created_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`consent_log_id`),
  KEY `idx_hash_created` (`consent_hash`, `created_at`),
  KEY `idx_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Обезличенный лог согласий на cookie (ТЗ 2.6.1, 2.2.6); np_cookie';

CREATE TABLE IF NOT EXISTS `oc_np_stoplist` (
  `stoplist_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `type`        VARCHAR(8)   NOT NULL COMMENT 'phone (E.164) | ip_hash | word',
  `value`       VARCHAR(191) NOT NULL,
  `reason`      VARCHAR(255) NULL,
  `user_id`     INT          NULL COMMENT 'Кто добавил: user_id ocStore, без FK',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`stoplist_id`),
  UNIQUE KEY `uq_type_value` (`type`, `value`),
  KEY `idx_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Стоп-лист телефонов, IP и стоп-слов для антиспама заявок (ТЗ 2.6.2 п. 5, 2.2.6)';

CREATE TABLE IF NOT EXISTS `oc_np_ratelimit` (
  `bucket`       CHAR(64)     NOT NULL COMMENT 'SHA-256 ключа: lead:ip:…, lead:phone:…, api:…',
  `window_start` DATETIME     NOT NULL COMMENT 'Начало окна (10 мин или сутки)',
  `window_sec`   INT UNSIGNED NOT NULL DEFAULT 600,
  `hits`         INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`bucket`, `window_sec`, `window_start`),
  KEY `idx_window` (`window_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Счётчики rate limit: ≤ 3 заявки за 10 мин, ≤ 20 в сутки (ТЗ 2.2.6, 2.6.2); np_ratelimit';

CREATE TABLE IF NOT EXISTS `oc_np_audit_log` (
  `audit_id`    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`     INT          NULL COMMENT 'user_id ocStore; NULL — система или API',
  `actor`       VARCHAR(32)  NOT NULL DEFAULT 'admin' COMMENT 'admin | api | cron | telegram',
  `module`      VARCHAR(32)  NOT NULL COMMENT 'np_crm, np_leads, np_calculator, np_seo …',
  `entity_type` VARCHAR(32)  NOT NULL COMMENT 'deal, contact, lead, calc_price, keyword …',
  `entity_id`   INT          NULL,
  `action`      VARCHAR(16)  NOT NULL COMMENT 'create | update | delete | view_pd | export | anonymize | login',
  `changes`     JSON         NULL COMMENT '{"поле":[старое, новое]}; ПДн маскируются',
  `ip_hash`     CHAR(64)     NULL,
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`audit_id`),
  KEY `idx_entity` (`entity_type`, `entity_id`, `created_at`),
  KEY `idx_user_created` (`user_id`, `created_at`),
  KEY `idx_created` (`created_at`) COMMENT 'Очистка старше 90 дней'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC
  COMMENT='Журнал действий админов, API и действий с ПДн; журнал изменений сделки (ТЗ 2.2.6, 2.6.10)';
