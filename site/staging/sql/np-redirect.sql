INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_redirect_missing', 'catalog/controller/error/not_found/before', 'event/np_redirect/missing', 1, 1000
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_redirect_missing');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT CONCAT('np_redirect_', config.suffix, '_', moment.name),
  CONCAT('admin/model/', config.route, '/', moment.name), CONCAT('event/np_redirect/', moment.name), 1, 0
FROM (
  SELECT 'article' suffix, 'blog/article/editArticle' route
  UNION ALL SELECT 'blog_category', 'blog/category/editCategory'
  UNION ALL SELECT 'information', 'catalog/information/editInformation'
) config
CROSS JOIN (SELECT 'before' name UNION ALL SELECT 'after') moment
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = CONCAT('np_redirect_', config.suffix, '_', moment.name));
