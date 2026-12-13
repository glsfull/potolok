-- Structured metadata for the active ocStore service templates.
INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT config.code, config.event_trigger, 'event/np_seo/normalize', 1, 0
FROM (
  SELECT 'np_seo_home_path' code, 'catalog/controller/common/home/before' event_trigger
  UNION ALL SELECT 'np_seo_information_path', 'catalog/controller/information/information/before'
  UNION ALL SELECT 'np_seo_contact_path', 'catalog/controller/information/contact/before'
  UNION ALL SELECT 'np_seo_article_path', 'catalog/controller/blog/article/before'
) config
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` existing WHERE existing.code = config.code);

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_seo_header', 'catalog/view/common/header/before', 'event/np_seo/header', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_seo_header');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT config.code, config.event_trigger, 'event/np_seo/page', 1, 0
FROM (
  SELECT 'np_seo_information' code, 'catalog/view/information/information/before' event_trigger
  UNION ALL SELECT 'np_seo_contact', 'catalog/view/information/contact/before'
  UNION ALL SELECT 'np_seo_article', 'catalog/view/blog/article/before'
) config
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` existing WHERE existing.code = config.code);
