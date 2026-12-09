-- Register the custom notifications module in the OpenCart extension list.
-- Apply through site/production/sql.sh; prefix is rewritten to potolki_ by the deploy helper.
INSERT INTO `oc_extension` (`type`, `code`)
SELECT 'module', 'np_telegram'
WHERE NOT EXISTS (
  SELECT 1 FROM `oc_extension` WHERE `type` = 'module' AND `code` = 'np_telegram'
);

INSERT INTO `oc_setting` (store_id, `code`, `key`, value, serialized)
SELECT 0, 'np_lead_email', 'np_lead_email_to', 'Glsfull@ya.ru', 0
WHERE NOT EXISTS (
  SELECT 1 FROM `oc_setting` WHERE store_id = 0 AND `key` = 'np_lead_email_to'
);

INSERT INTO `oc_setting` (store_id, `code`, `key`, value, serialized)
SELECT 0, 'np_lead_email', 'np_lead_email_from', 'no-reply@natyazhnyye-potolki.ru', 0
WHERE NOT EXISTS (
  SELECT 1 FROM `oc_setting` WHERE store_id = 0 AND `key` = 'np_lead_email_from'
);
