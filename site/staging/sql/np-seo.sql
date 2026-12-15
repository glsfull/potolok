-- Structured metadata for the active ocStore service templates.
UPDATE `oc_seo_url` contact
JOIN `oc_language` language ON language.language_id = contact.language_id AND language.code = 'ru-ru'
LEFT JOIN `oc_seo_url` occupied ON occupied.store_id = contact.store_id AND occupied.keyword = 'kontakty'
SET contact.keyword = 'kontakty'
WHERE contact.store_id = 0 AND contact.`query` = 'information/contact'
  AND contact.keyword = 'contact-us' AND occupied.seo_url_id IS NULL;

INSERT INTO `oc_seo_url` (store_id, language_id, `query`, keyword)
SELECT 0, language.language_id, 'information/contact', 'kontakty'
FROM `oc_language` language
WHERE language.code = 'ru-ru' AND NOT EXISTS (
  SELECT 1 FROM `oc_seo_url` existing WHERE existing.store_id = 0
    AND (existing.keyword = 'kontakty' OR (existing.language_id = language.language_id AND existing.`query` = 'information/contact'))
);

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT config.code, config.event_trigger, 'event/np_seo/normalize', 1, 0
FROM (
  SELECT 'np_seo_home_path' code, 'catalog/controller/common/home/before' event_trigger
  UNION ALL SELECT 'np_seo_information_path', 'catalog/controller/information/information/before'
  UNION ALL SELECT 'np_seo_contact_path', 'catalog/controller/information/contact/before'
  UNION ALL SELECT 'np_seo_legacy_contact_path', 'catalog/controller/error/not_found/before'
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
  UNION ALL SELECT 'np_seo_sitemap', 'catalog/view/information/np_sitemap/before'
  UNION ALL SELECT 'np_seo_landing', 'catalog/view/information/np_landing/before'
) config
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` existing WHERE existing.code = config.code);
