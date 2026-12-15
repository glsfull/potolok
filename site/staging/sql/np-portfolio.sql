INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_portfolio_route', 'catalog/controller/error/not_found/before', 'information/np_portfolio/route', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_portfolio_route');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_portfolio_home', 'catalog/view/common/home/before', 'information/np_portfolio/featured', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_portfolio_home');

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT 'np_portfolio_landing', 'catalog/view/information/information/before', 'information/np_portfolio/featured', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` WHERE code = 'np_portfolio_landing');
