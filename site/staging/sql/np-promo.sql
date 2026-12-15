INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_promo_route', 'catalog/controller/error/not_found/before', 'information/np_promo/route', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_promo_route');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_promo_home', 'catalog/view/common/home/before', 'information/np_promo/featured', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_promo_home');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_promo_landing', 'catalog/view/information/information/before', 'information/np_promo/featured', 1, -10
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_promo_landing');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_promo_menu', 'admin/view/common/column_left/before', 'event/np_promo/menu', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_promo_menu');

SET @np_promo_schema_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_promo`', '`', '') AND COLUMN_NAME = 'repeatable'),
  'SET @np_promo_schema_sql = NULL',
  'ALTER TABLE `oc_np_promo` ADD COLUMN repeatable TINYINT(1) NOT NULL DEFAULT 0 AFTER date_end'
);
PREPARE np_promo_schema FROM @np_promo_schema_sql;
EXECUTE np_promo_schema;
DEALLOCATE PREPARE np_promo_schema;
