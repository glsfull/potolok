-- =============================================================================
-- Начальные данные модулей np_* (этап 2). Применяется после np-schema.sql.
--
-- Идемпотентно: каждая вставка опирается на уникальный ключ и при повторе ничего
-- не меняет (ON DUPLICATE KEY UPDATE первичный_ключ = первичный_ключ). Правки,
-- сделанные в админке после первой заливки, повторный запуск не затирает.
-- Префикс таблиц подменяется деплоем так же, как в np-schema.sql.
-- Описание: docs/stage-2/model-dannyh.md.
-- =============================================================================

SET NAMES utf8mb4;

-- -----------------------------------------------------------------------------
-- 1. Воронки CRM (ТЗ 2.6.10)
-- -----------------------------------------------------------------------------

INSERT INTO `oc_np_crm_pipeline` (`code`, `name`, `sort`, `active`) VALUES
  ('b2c',     'B2C',               10, 1),
  ('b2b',     'B2B',               20, 1),
  ('service', 'Сервис и гарантия', 30, 1)
ON DUPLICATE KEY UPDATE `pipeline_id` = `pipeline_id`;

SET @pipeline_b2c     = (SELECT `pipeline_id` FROM `oc_np_crm_pipeline` WHERE `code` = 'b2c');
SET @pipeline_b2b     = (SELECT `pipeline_id` FROM `oc_np_crm_pipeline` WHERE `code` = 'b2b');
SET @pipeline_service = (SELECT `pipeline_id` FROM `oc_np_crm_pipeline` WHERE `code` = 'service');

-- -----------------------------------------------------------------------------
-- 2. Этапы. Названия и порядок — дословно ТЗ 2.6.10. SLA и обязательные поля —
--    предложение исполнителя из docs/stage-1/crm-voronki.md (до интервью).
--    sla_hours NULL — срок задаётся датой события (замер, монтаж, тендер).
--    Этап «Провал» (is_lost) в ТЗ назван словами «провал — с причиной».
-- -----------------------------------------------------------------------------

-- B2C: Новая → Связались → Замер назначен → Замер выполнен → Смета отправлена →
--      Договор → Монтаж назначен → Монтаж выполнен → Оплачено; провал — с причиной
INSERT INTO `oc_np_crm_stage`
  (`pipeline_id`, `code`, `name`, `sort`, `color`, `sla_hours`, `required_fields`, `is_won`, `is_lost`) VALUES
  (@pipeline_b2c, 'new',               'Новая',            10, '#2196F3', 0.25, NULL,                                            0, 0),
  (@pipeline_b2c, 'contacted',         'Связались',        20, '#03A9F4', 24,   '["address","area_m2","measure_dates"]',         0, 0),
  (@pipeline_b2c, 'measure_scheduled', 'Замер назначен',   30, '#00BCD4', NULL, '["measure_at","measurer_id"]',                  0, 0),
  (@pipeline_b2c, 'measure_done',      'Замер выполнен',   40, '#009688', 24,   '["photos","area_m2","calc_payload"]',           0, 0),
  (@pipeline_b2c, 'estimate_sent',     'Смета отправлена', 50, '#4CAF50', 72,   '["document:estimate","send_method"]',           0, 0),
  (@pipeline_b2c, 'contract',          'Договор',          60, '#8BC34A', 24,   '["document:contract","amount","payment:prepay","install_at"]', 0, 0),
  (@pipeline_b2c, 'install_scheduled', 'Монтаж назначен',  70, '#CDDC39', NULL, '["install_at","crew_id"]',                      0, 0),
  (@pipeline_b2c, 'install_done',      'Монтаж выполнен',  80, '#FFC107', 24,   '["photos_after","document:act"]',               0, 0),
  (@pipeline_b2c, 'paid',              'Оплачено',         90, '#43A047', NULL, '["paid_amount=amount"]',                        1, 0),
  (@pipeline_b2c, 'lost',              'Провал',          999, '#E53935', NULL, '["lost_reason_id"]',                            0, 1)
ON DUPLICATE KEY UPDATE `stage_id` = `stage_id`;

-- B2B: Новая → Квалификация → Выезд / ТЗ → КП отправлено → Тендер / согласование →
--      Договор → Монтаж → Акты → Оплачено
INSERT INTO `oc_np_crm_stage`
  (`pipeline_id`, `code`, `name`, `sort`, `color`, `sla_hours`, `required_fields`, `is_won`, `is_lost`) VALUES
  (@pipeline_b2b, 'new',           'Новая',                 10, '#2196F3', 0.5,  NULL,                                                 0, 0),
  (@pipeline_b2b, 'qualification', 'Квалификация',          20, '#03A9F4', 24,   '["company_id","segment","address","area_m2","deadline","vat"]', 0, 0),
  (@pipeline_b2b, 'visit',         'Выезд / ТЗ',            30, '#00BCD4', NULL, '["measure_at|file:tz"]',                             0, 0),
  (@pipeline_b2b, 'offer_sent',    'КП отправлено',         40, '#009688', 72,   '["document:offer"]',                                 0, 0),
  (@pipeline_b2b, 'tender',        'Тендер / согласование', 50, '#4CAF50', NULL, '["tender_url","tender_deadline"]',                   0, 0),
  (@pipeline_b2b, 'contract',      'Договор',               60, '#8BC34A', 48,   '["document:contract","amount","work_schedule"]',     0, 0),
  (@pipeline_b2b, 'install',       'Монтаж',                70, '#CDDC39', NULL, '["crew_id","install_at"]',                           0, 0),
  (@pipeline_b2b, 'acts',          'Акты',                  80, '#FFC107', 120,  '["document:act","file:as_built"]',                   0, 0),
  (@pipeline_b2b, 'paid',          'Оплачено',              90, '#43A047', NULL, '["paid_amount=amount"]',                             1, 0),
  (@pipeline_b2b, 'lost',          'Провал',               999, '#E53935', NULL, '["lost_reason_id"]',                                 0, 1)
ON DUPLICATE KEY UPDATE `stage_id` = `stage_id`;

-- Сервис и гарантия: Обращение → Выезд → Решено
INSERT INTO `oc_np_crm_stage`
  (`pipeline_id`, `code`, `name`, `sort`, `color`, `sla_hours`, `required_fields`, `is_won`, `is_lost`) VALUES
  (@pipeline_service, 'request',  'Обращение', 10, '#FF7043', 1,    '["service_type"]',                    0, 0),
  (@pipeline_service, 'visit',    'Выезд',     20, '#FFA726', NULL, '["measure_at","measurer_id"]',        0, 0),
  (@pipeline_service, 'resolved', 'Решено',    30, '#43A047', NULL, '["resolution","warranty","amount"]',  1, 0)
ON DUPLICATE KEY UPDATE `stage_id` = `stage_id`;

-- -----------------------------------------------------------------------------
-- 3. Причины провала (черновик docs/stage-1/crm-voronki.md)
-- -----------------------------------------------------------------------------

INSERT INTO `oc_np_crm_lost_reason` (`pipeline_id`, `code`, `name`, `sort`) VALUES
  (@pipeline_b2c, 'expensive',      'Дорого',                          10),
  (@pipeline_b2c, 'competitor',     'Выбрали другую компанию',         20),
  (@pipeline_b2c, 'postponed',      'Передумали или отложили ремонт',  30),
  (@pipeline_b2c, 'no_answer',      'Не дозвонились (3 попытки)',      40),
  (@pipeline_b2c, 'out_of_region',  'Не наш регион',                   50),
  (@pipeline_b2c, 'spam',           'Спам или ошибочная заявка',       60),
  (@pipeline_b2c, 'impossible',     'Технически невозможно',           70),
  (@pipeline_b2b, 'tender_lost',    'Проиграли тендер',                10),
  (@pipeline_b2b, 'price',          'Цена',                            20),
  (@pipeline_b2b, 'deadline',       'Сроки',                           30),
  (@pipeline_b2b, 'client_refused', 'Отказ заказчика',                 40),
  (@pipeline_b2b, 'not_our_profile','Не наш профиль',                  50)
ON DUPLICATE KEY UPDATE `lost_reason_id` = `lost_reason_id`;

-- -----------------------------------------------------------------------------
-- 4. Бригада-заглушка: реальные бригады и замерщики — после интервью с бригадиром
-- -----------------------------------------------------------------------------

INSERT INTO `oc_np_crm_crew` (`name`, `kind`, `members`, `capacity_m2_day`, `phone`, `color`, `active`, `sort`) VALUES
  ('Бригада 1 (заполнить)', 'install', NULL, 40.00, NULL, '#607D8B', 1, 10)
ON DUPLICATE KEY UPDATE `crew_id` = `crew_id`;

-- -----------------------------------------------------------------------------
-- 5. Регионы верхнего уровня. yandex_region_id — ID Яндекса/Wordstat:
--    213 — Москва, 1 — Москва и Московская область (ТЗ 2.4.1).
--    Районы и округа загружаются импортом вместе с гео-страницами.
-- -----------------------------------------------------------------------------

INSERT INTO `oc_np_region`
  (`parent_id`, `slug`, `name`, `name_prepositional`, `type`, `yandex_region_id`, `has_landing`, `lat`, `lng`, `sort`, `status`) VALUES
  (NULL, 'moskva',             'Москва',             'в Москве',             'city',   213, 0, 55.755826, 37.617300, 10, 1),
  (NULL, 'moskovskaya-oblast', 'Московская область', 'в Московской области', 'oblast',   1, 0, 55.755826, 37.617300, 20, 1)
ON DUPLICATE KEY UPDATE `region_id` = `region_id`;

-- -----------------------------------------------------------------------------
-- 6. Точки 3D-сцены — из examples/ceiling-3d/scene-config.json (поле hotspots).
--    price_code — как в сцене и calculator.mjs (префикс items.), см. model-dannyh.md.
-- -----------------------------------------------------------------------------

INSERT INTO `oc_np_ceiling3d_hotspot`
  (`scene`, `code`, `kind`, `host`, `steps`, `pos_left`, `pos_top`, `copies`, `title`, `text`, `price_code`, `target_url`, `sort`, `active`) VALUES
  ('main', 'spot', 'light', 'canvas', 'room,canvas', 14.00, 25.00, '[[14,50],[14,75],[86,25],[86,75]]', 'Точечный светильник GX53, 9 Вт', 'Встраивается в полотно через термокольцо; не греет плёнку. Ставим по сетке из расчёта 1 светильник на 1,5–2 м².', 'items.spotLight', '/uslugi/ustanovka-svetilnikov/', 10, 1),
  ('main', 'chandelier', 'light', 'canvas', 'room,canvas', 50.00, 48.00, NULL, 'Люстра на закладной', 'Под люстру заранее ставим закладную на плите, чтобы вес не давил на полотно. Подойдёт и крюк, и монтажная планка.', 'items.chandelier', '/uslugi/ustanovka-svetilnikov/', 20, 1),
  ('main', 'lightLine', 'light', 'canvas', 'room,canvas', 50.00, 84.00, NULL, 'Световая линия', 'Встроенный профиль со светодиодной лентой и рассеивателем: линия света прямо в потолке, вместо люстры или вместе с ней.', 'items.lightLineM', '/vidy/so-svetovymi-liniyami/', 30, 1),
  ('main', 'track', 'light', 'canvas', 'room,canvas', 68.00, 50.00, NULL, 'Магнитная трековая система', 'Шинопровод утоплен в потолок, светильники снимаются и переставляются без инструмента: свет над столом, картиной или кухней.', 'items.trackM', '/vidy/so-svetovymi-liniyami/', 40, 1),
  ('main', 'canvas', 'node', 'canvas', 'canvas', 32.00, 30.00, NULL, 'Полотно MSD', 'ПВХ-плёнка MSD: сертификаты пожарной и санитарной безопасности, без запаха, фактуры мат, сатин и глянец, гарантия производителя.', 'canvas.matte', '/vidy/matovye/', 50, 1),
  ('main', 'baguette', 'node', 'baguette', 'baguette', 30.00, 41.00, NULL, 'Пластиковый багет', 'ПВХ-профиль крепится к стене через 8–10 см, гарпун полотна защёлкивается в нём. Подходит для ровных и неровных стен.', 'profile.standard', '/ceny/', 60, 1),
  ('main', 'insert', 'node', 'baguette', 'baguette', 18.00, 60.00, NULL, 'Маскировочная вставка', 'Гибкая вставка закрывает зазор 5–10 мм между полотном и стеной. Белая или в цвет стены.', 'insert.white', '/ceny/', 70, 1),
  ('main', 'floatingProfile', 'node', 'floating', 'floating', 25.00, 42.00, NULL, 'Алюминиевый профиль парящего потолка', 'Жёсткий алюминиевый профиль с каналом под ленту и рассеивателем. Даёт ровный контур света без пятен.', 'profile.floating', '/vidy/paryashchie/', 80, 1),
  ('main', 'ledStrip', 'light', 'floating', 'floating', 36.00, 58.00, NULL, 'Светодиодная лента контура', 'Тёплый, нейтральный или RGB-свет; диммер и управление с телефона по желанию.', 'items.ledStripM', '/vidy/paryashchie/', 90, 1),
  ('main', 'niche', 'node', 'niche', 'niche', 58.00, 39.00, NULL, 'Ниша под шторы', 'Короб из бруса или ГКЛ по ширине окна, полотно примыкает к нему. Глубина 10–15 см — под два ряда штор.', 'items.curtainNicheM', '/uslugi/skrytyy-karniz/', 100, 1),
  ('main', 'hiddenCornice', 'node', 'niche', 'niche', 73.00, 24.00, NULL, 'Скрытый карниз', 'Двухрядный алюминиевый карниз внутри ниши; можно поставить электропривод.', 'items.hiddenCorniceM', '/uslugi/skrytyy-karniz/', 110, 1)
ON DUPLICATE KEY UPDATE `hotspot_id` = `hotspot_id`;
