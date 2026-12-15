INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_landing_route', 'catalog/controller/error/not_found/before', 'information/np_landing/route', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_landing_route');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_landing_menu', 'admin/view/common/column_left/before', 'event/np_landing/menu', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_landing_menu');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_landing_reviews', 'catalog/view/information/np_landing/before', 'information/np_reviews/featured', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_landing_reviews');
