INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_reviews_route', 'catalog/controller/error/not_found/before', 'information/np_reviews/route', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_reviews_route');
