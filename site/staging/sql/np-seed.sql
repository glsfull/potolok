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
-- 6. Точки 3D-сцены — из examples/ceiling-3d/scene-config.json (поле hotspots, 38 точек;
--    собирает experiments/ceiling3d_seed_sql.mjs). host — поверхность 3D-комнаты (canvas, slab, wallBack,
--    wallLeft, wallRight) или разрез (baguette, floating, niche), pos_left/pos_top — % на ней.
--    price_code — как в сцене и calculator.mjs (префикс items.); NULL — «цена после бесплатного замера».
-- -----------------------------------------------------------------------------

INSERT INTO `oc_np_ceiling3d_hotspot`
  (`scene`, `code`, `kind`, `host`, `steps`, `pos_left`, `pos_top`, `copies`, `title`, `text`, `price_code`, `target_url`, `sort`, `active`) VALUES
  ('main', 'spot', 'light', 'canvas', 'room', 11.00, 37.00, '[[11,65.2],[11,91.3],[89.2,26.1],[55.1,89.1],[88.2,92.4]]', 'Точечный светильник GX53, 9 Вт', 'Встраивается в полотно через термокольцо; не греет плёнку. Ставим по сетке из расчёта 1 светильник на 1,5–2 м².', 'items.spotLight', '/uslugi/ustanovka-svetilnikov/', 10, 1),
  ('main', 'chandelier', 'light', 'canvas', 'room', 55.10, 39.10, NULL, 'Люстра на закладной', 'Под люстру заранее ставим закладную на плите, чтобы вес не давил на полотно. Подойдёт и крюк, и монтажная планка.', 'items.chandelier', '/uslugi/ustanovka-svetilnikov/', 20, 1),
  ('main', 'pendant', 'light', 'canvas', 'room', 73.50, 69.60, '[[84.6,69.6]]', 'Подвесные светильники над столом', 'Подвесы вешаем на крюк-закладную, провод выводим через термокольцо. Высоту подвеса подбираем по столу — обычно 70–80 см от столешницы.', 'items.chandelierHook', '/uslugi/ustanovka-svetilnikov/', 30, 1),
  ('main', 'lightLine', 'light', 'canvas', 'room', 33.10, 58.70, NULL, 'Световая линия', 'Встроенный профиль со светодиодной лентой и рассеивателем: линия света прямо в потолке, вместо люстры или вместе с ней.', 'items.lightLineM', '/vidy/so-svetovymi-liniyami/', 40, 1),
  ('main', 'track', 'light', 'canvas', 'room', 55.10, 18.50, NULL, 'Магнитная трековая система', 'Шинопровод утоплен в потолок, светильники снимаются и переставляются без инструмента: свет над диваном, картиной или кухней.', 'items.trackM', '/vidy/so-svetovymi-liniyami/', 50, 1),
  ('main', 'secondLevel', 'node', 'canvas', 'room', 67.10, 58.70, NULL, 'Второй уровень с подсветкой', 'Короб над обеденной зоной: зонирует комнату и прячет проводку подвесов. По контуру — светодиодная лента, свет мягко уходит на полотно.', 'items.secondLevelLitM', '/vidy/dvuhurovnevye/', 60, 1),
  ('main', 'surfaceSpot', 'light', 'canvas', 'room', 14.70, 18.50, NULL, 'Накладной светильник над шкафом', 'Светильник-цилиндр крепится на закладную и не требует выреза в полотне большого диаметра: удобно светить на фасад шкафа-купе или в прихожей.', 'items.spotLight', '/uslugi/ustanovka-svetilnikov/', 70, 1),
  ('main', 'curtainRail', 'mount', 'canvas', 'room', 87.30, 3.30, NULL, 'Гардина над балконной дверью', 'Потолочная шина для тюля крепится к брусу-закладной над полотном: гардина не провиснет и не порвёт плёнку. Длину подбираем по проёму с запасом 20–30 см.', 'items.curtainRailM', '/uslugi/skrytyy-karniz/', 80, 1),
  ('main', 'pipe', 'mount', 'canvas', 'room', 97.40, 33.70, NULL, 'Обвод трубы отопления', 'Полотно аккуратно обходит стояк: вокруг трубы — закладное кольцо и декоративная накладка, зазор не виден, плёнка не касается горячей трубы.', 'items.pipe', '/uslugi/ustanovka/', 90, 1),
  ('main', 'conditioner', 'mount', 'wallBack', 'room', 46.00, 12.50, NULL, 'Кондиционер: трасса над полотном', 'Фреоновую трассу и дренаж прокладываем по плите до натяжки, полотно обходит блок по контуру. После монтажа трассы не видно.', 'items.conditioner', '/uslugi/ustanovka/', 100, 1),
  ('main', 'vent', 'mount', 'canvas', 'room', 69.90, 45.70, NULL, 'Диффузор вентиляции', 'Воздуховод приточной вентиляции выводим через полотно: решётку ставим на закладное кольцо в одной плоскости с потолком.', 'items.conditioner', '/uslugi/ustanovka/', 110, 1),
  ('main', 'smokeDetector', 'mount', 'canvas', 'room', 44.10, 69.60, NULL, 'Датчик дыма', 'Пожарный извещатель крепим на площадку-закладную, провод шлейфа прокладываем над полотном. Нужен в квартирах по требованиям управляющей компании.', NULL, '/uslugi/ustanovka/', 120, 1),
  ('main', 'speaker', 'mount', 'canvas', 'room', 36.80, 27.20, '[[73.5,27.2]]', 'Встроенная акустика', 'Потолочные динамики стоят на закладных площадках, кабель спрятан над полотном. Видна только тонкая решётка в цвет потолка.', NULL, '/uslugi/ustanovka-svetilnikov/', 130, 1),
  ('main', 'hatch', 'mount', 'canvas', 'room', 91.90, 13.00, NULL, 'Ревизионный люк', 'Скрытый люк в полотне — доступ к распределительной коробке или клапану вентиляции. Крышка натянута тем же полотном, люк почти не виден.', NULL, '/uslugi/ustanovka/', 140, 1),
  ('main', 'canvas', 'material', 'canvas', 'canvas', 29.40, 37.00, NULL, 'Полотно MSD', 'ПВХ-плёнка MSD: сертификаты пожарной и санитарной безопасности, без запаха, фактуры мат, сатин и глянец, гарантия производителя.', 'canvas.matte', '/vidy/matovye/', 150, 1),
  ('main', 'seam', 'node', 'canvas', 'canvas', 55.10, 56.50, NULL, 'Полотно без шва', 'Плёнка MSD шириной до 5 м закрывает эту комнату целиком. Если комната шире рулона, полотна спаивают — шов тонкий и прямой.', 'items.seamM', '/vidy/matovye/', 160, 1),
  ('main', 'coldStretch', 'material', 'canvas', 'canvas', 68.00, 63.00, NULL, 'Полотно Cold Stretch', 'ПВХ-плёнка холодного монтажа: натягивается без тепловой пушки. Подходит для комнат с мебелью, картинами и техникой, которую нельзя греть.', 'canvas.coldStretch', '/vidy/pvh-ili-tkanevye/', 170, 1),
  ('main', 'descor', 'material', 'canvas', 'canvas', 46.00, 78.30, NULL, 'Тканевое полотно Descor', 'Полиэфирная ткань с пропиткой: матовая фактура, дышит, не боится холода — для дачи и неотапливаемой лоджии.', 'canvas.descor', '/vidy/tkanevye/', 180, 1),
  ('main', 'clipso', 'material', 'canvas', 'canvas', 80.90, 23.90, NULL, 'Тканевое полотно Clipso', 'Премиальная ткань из Швейцарии: бесшовно до 5 м, акустические и звукопоглощающие серии.', 'canvas.clipso', '/vidy/tkanevye/', 190, 1),
  ('main', 'wardrobe', 'mount', 'slab', 'canvas', 14.30, 13.00, NULL, 'Закладная под шкаф-купе', 'Брус по линии шкафа крепим к плите до натяжки: верхняя направляющая шкафа-купе встаёт на него, а полотно примыкает к шкафу ровно, без щели.', 'items.wallReinforcementM', '/uslugi/ustanovka/', 200, 1),
  ('main', 'chandelierMount', 'mount', 'slab', 'canvas', 53.60, 39.10, NULL, 'Закладная под люстру', 'Площадка из фанеры или бруса на регулируемых подвесах: выставляем точно в уровень будущего полотна. Держит люстру до 20 кг.', 'items.chandelierHook', '/uslugi/ustanovka-svetilnikov/', 210, 1),
  ('main', 'spotMount', 'mount', 'slab', 'canvas', 10.70, 37.00, NULL, 'Площадки под светильники', 'Под каждый точечный светильник — универсальная площадка на подвесе. По ней потом вырезаем отверстие, и светильник стоит ровно.', 'items.spotLight', '/uslugi/ustanovka-svetilnikov/', 220, 1),
  ('main', 'curtainRailMount', 'mount', 'slab', 'canvas', 84.80, 3.30, NULL, 'Закладная под гардину', 'Брус под потолочную шину крепим к плите на всю длину гардины, по нему потом ставим шину через полотно.', 'items.curtainRailCeilingM', '/uslugi/skrytyy-karniz/', 230, 1),
  ('main', 'wiring', 'mount', 'slab', 'canvas', 32.10, 54.30, NULL, 'Проводка в гофре', 'Кабель к светильникам ведём по плите в негорючей гофре с креплением через 50 см — так требует ПУЭ, а доступ к соединениям остаётся через светильники.', 'items.wiringM', '/uslugi/ustanovka-svetilnikov/', 240, 1),
  ('main', 'dismantling', 'node', 'slab', 'canvas', 67.90, 76.10, NULL, 'Демонтаж старого потолка', 'Старое натяжное полотно, плитку или рейку снимаем в тот же день, плиту при необходимости грунтуем от пыли.', 'items.dismantlingM2', '/uslugi/demontazh/', 250, 1),
  ('main', 'baguette', 'node', 'baguette', 'baguette', 4.00, 42.00, NULL, 'Пластиковый багет', 'ПВХ-профиль крепится к стене через 8–10 см, гарпун полотна защёлкивается в нём. Подходит для ровных и неровных стен.', 'profile.standard', '/ceny/', 260, 1),
  ('main', 'harpoon', 'node', 'baguette', 'baguette', 7.00, 46.00, NULL, 'Гарпун и натяжка полотна', 'По краю полотна приварен жёсткий гарпун. Полотно греем, натягиваем и заводим гарпун в багет — после остывания плёнка сама выравнивается в плоскость.', 'install.pvc', '/uslugi/ustanovka/', 270, 1),
  ('main', 'insert', 'node', 'baguette', 'baguette', 5.00, 52.00, NULL, 'Маскировочная вставка', 'Гибкая вставка закрывает зазор 5–10 мм между полотном и стеной. Белая или в цвет стены.', 'insert.white', '/ceny/', 280, 1),
  ('main', 'shadowProfile', 'node', 'wallBack', 'baguette', 58.00, 3.00, NULL, 'Теневой профиль', 'Вместо багета и вставки — ровный теневой зазор 8 мм между стеной и полотном. Выглядит как в дизайнерском интерьере.', 'profile.shadow', '/vidy/tenevye/', 290, 1),
  ('main', 'seamlessProfile', 'node', 'wallBack', 'baguette', 55.50, 3.00, NULL, 'Бесщелевой профиль', 'Полотно примыкает к стене без щели и вставки, как будто потолок оштукатурен. Профиль EuroKraab и аналоги.', 'profile.seamless', '/vidy/besshchelevye/', 300, 1),
  ('main', 'floatingProfile', 'node', 'floating', 'floating', 3.00, 40.00, NULL, 'Алюминиевый профиль парящего потолка', 'Жёсткий алюминиевый профиль с каналом под ленту и рассеивателем. Даёт ровный контур света без пятен.', 'profile.floating', '/vidy/paryashchie/', 310, 1),
  ('main', 'ledStrip', 'light', 'floating', 'floating', 10.00, 50.00, NULL, 'Светодиодная лента контура', 'Тёплый, нейтральный или RGB-свет; диммер и управление с телефона по желанию.', 'items.ledStripM', '/vidy/paryashchie/', 320, 1),
  ('main', 'drywallWall', 'mount', 'wallLeft', 'floating', 53.00, 4.00, NULL, 'Стена из гипсокартона', 'В перегородку из ГКЛ профиль крепим на анкеры-бабочки или к закладному брусу: держит так же надёжно, как бетон.', 'wall.drywall', '/ceny/', 330, 1),
  ('main', 'niche', 'node', 'niche', 'niche', 9.00, 22.00, NULL, 'Ниша под шторы', 'Ниша по ширине окна между стеной и брусом, полотно примыкает к брусу. Ширина 10–15 см — под два ряда штор.', 'items.curtainNicheM', '/uslugi/skrytyy-karniz/', 340, 1),
  ('main', 'hiddenCornice', 'node', 'niche', 'niche', 14.00, 4.00, NULL, 'Скрытый карниз', 'Двухрядный алюминиевый карниз внутри ниши: тюль и шторы двигаются независимо.', 'items.hiddenCorniceM', '/uslugi/skrytyy-karniz/', 350, 1),
  ('main', 'nicheBeam', 'mount', 'niche', 'niche', 35.00, 12.00, NULL, 'Брус-закладная ниши', 'Брус по всей длине ниши крепим к плите: к нему ставим профиль полотна, и край ниши получается идеально прямым.', 'items.wallReinforcementM', '/uslugi/skrytyy-karniz/', 360, 1),
  ('main', 'nicheLight', 'light', 'niche', 'niche', 29.00, 20.00, NULL, 'Подсветка штор из ниши', 'Светодиодная лента на брусе светит вниз по шторам: вечером окно мягко подсвечено, а источника не видно.', 'items.ledStripM', '/uslugi/skrytyy-karniz/', 370, 1),
  ('main', 'curtainMotor', 'mount', 'niche', 'niche', 19.00, 18.00, NULL, 'Электрокарниз', 'Мотор прячется в нише вместе с карнизом: шторы открываются с пульта, телефона или по расписанию. Розетку закладываем при монтаже потолка.', NULL, '/uslugi/skrytyy-karniz/', 380, 1)
ON DUPLICATE KEY UPDATE `hotspot_id` = `hotspot_id`;
