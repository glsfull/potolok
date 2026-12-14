INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_reviews_route', 'catalog/controller/error/not_found/before', 'information/np_reviews/route', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_reviews_route');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_reviews_home', 'catalog/view/common/home/before', 'information/np_reviews/featured', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_reviews_home');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_reviews_landing', 'catalog/view/information/information/before', 'information/np_reviews/featured', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_reviews_landing');

SET @np_review_schema_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_review`', '`', '') AND COLUMN_NAME = 'schema_approved'),
  'SET @np_review_schema_sql = NULL',
  'ALTER TABLE `oc_np_review` ADD COLUMN schema_approved TINYINT(1) NOT NULL DEFAULT 0 AFTER consent_publish'
);
PREPARE np_review_schema FROM @np_review_schema_sql;
EXECUTE np_review_schema;
DEALLOCATE PREPARE np_review_schema;
