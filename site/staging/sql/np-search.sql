SET NAMES utf8mb4;

SET @np_search_article = IF(EXISTS (SELECT 1 FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = REPLACE('`oc_article_description`', '`', '') AND index_name = 'np_search_text'),
  'SELECT 1', 'ALTER TABLE `oc_article_description` ADD FULLTEXT KEY np_search_text (name, description)');
PREPARE np_search_ddl FROM @np_search_article;
EXECUTE np_search_ddl;
DEALLOCATE PREPARE np_search_ddl;

SET @np_search_pages = IF(EXISTS (SELECT 1 FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = REPLACE('`oc_information_description`', '`', '') AND index_name = 'np_search_text'),
  'SELECT 1', 'ALTER TABLE `oc_information_description` ENGINE=InnoDB, ADD FULLTEXT KEY np_search_text (title, description)');
PREPARE np_search_ddl FROM @np_search_pages;
EXECUTE np_search_ddl;
DEALLOCATE PREPARE np_search_ddl;

CREATE TABLE IF NOT EXISTS `oc_np_search_empty` (
  phrase VARCHAR(120) NOT NULL,
  hits INT UNSIGNED NOT NULL DEFAULT 1,
  last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (phrase)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT config.code, config.event_trigger, config.action, 1, 0
FROM (
  SELECT 'np_search_missing' code, 'catalog/controller/error/not_found/before' event_trigger, 'common/np_search/route' action
  UNION ALL SELECT 'np_search_legacy', 'catalog/controller/product/search/before', 'common/np_search/route'
  UNION ALL SELECT 'np_search_blog_links', 'catalog/controller/common/np_search/before', 'event/np_blog_route/route'
  UNION ALL SELECT 'np_search_header', 'catalog/view/common/header/before', 'common/np_search/header'
  UNION ALL SELECT 'np_search_blog_form', 'catalog/view/blog/latest/before', 'common/np_search/form'
  UNION ALL SELECT 'np_search_404_form', 'catalog/view/error/not_found/before', 'common/np_search/form'
) config
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` existing WHERE existing.code = config.code);
