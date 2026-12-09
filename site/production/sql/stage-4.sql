-- Очищаем тестовые заявки из сценария experiments/issue19-leads-live.mjs и
-- заготовку бригады этапа 2. Очередь и история этих заявок удаляются по FK.
SET NAMES utf8mb4;
START TRANSACTION;

DELETE FROM `oc_np_lead`
  WHERE status = 'new' AND deal_id IS NULL AND contact_id IS NULL
    AND (
      (form_id = 'zamer' AND comment IN ('ТЕСТ #19 (hero). Не перезванивать.',
        'ТЕСТ #19 (dialog). Не перезванивать.', 'ТЕСТ #19 (aside). Не перезванивать.'))
      OR (form_id = 'calc' AND comment = 'ТЕСТ #19 (calc). Не перезванивать.')
      OR (form_id = 'question' AND comment = 'ТЕСТ #19 (question). Не перезванивать.')
      OR (form_id = 'contact' AND comment = 'ТЕСТ #19 (contact). Не перезванивать.')
    );

DELETE FROM `oc_np_crm_crew`
  WHERE name = 'Бригада 1 (заполнить)' AND kind = 'install' AND members IS NULL
    AND phone IS NULL AND capacity_m2_day = 40.00 AND color = '#607D8B' AND sort = 10
    AND crew_id NOT IN (SELECT crew_id FROM `oc_np_crm_deal` WHERE crew_id IS NOT NULL)
    AND crew_id NOT IN (SELECT crew_id FROM `oc_np_crm_task` WHERE crew_id IS NOT NULL);

-- Обновляем ссылки в уже загруженных страницах, включая отредактированные
-- в CMS. Остальное содержимое и метатеги страниц сохраняются.
UPDATE `oc_information_description` SET description = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    description,
    'href=&quot;/prototip/3d/ceiling-3d/&quot;', 'href=&quot;potolok-v-razreze/&quot;'),
    'href="/prototip/3d/ceiling-3d/"', 'href="potolok-v-razreze/"'),
    '3D-примерочная (демо)', '«Потолок в разрезе»'),
    'Как меняется потолок со светом, можно посмотреть в демо: ', 'Как устроен потолок с подсветкой, показывает интерактивная схема '),
    'или покрутите разрез потолка в демо: ', 'или откройте интерактивную схему '),
    'Как выглядит парящий профиль в разрезе, можно посмотреть в демо: ', 'Посмотрите, как устроен парящий профиль, в интерактивной схеме '),
    'или посмотрите разрез в демо: ', 'или откройте интерактивную схему '),
    'Варианты в разрезе можно посмотреть в демо: ', 'Варианты профилей показаны в интерактивной схеме ')
  WHERE description LIKE '%/prototip/3d/ceiling-3d/%';

COMMIT;
