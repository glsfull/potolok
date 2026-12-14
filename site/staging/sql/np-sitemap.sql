INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT config.code, config.event_trigger, 'extension/feed/np_sitemap/route', 1, 0
FROM (
  SELECT 'np_sitemap_index' code, 'catalog/controller/extension/feed/google_sitemap/before' event_trigger
  UNION ALL SELECT 'np_sitemap_sections', 'catalog/controller/error/not_found/before'
) config
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` existing WHERE existing.code = config.code);

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT config.code, config.event_trigger, 'extension/feed/np_sitemap/htmlRoute', 1, 0
FROM (
  SELECT 'np_sitemap_html' code, 'catalog/controller/information/sitemap/before' event_trigger
  UNION ALL SELECT 'np_sitemap_html_path', 'catalog/controller/error/not_found/before'
) config
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` existing WHERE existing.code = config.code);
