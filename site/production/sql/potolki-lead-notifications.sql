-- Register the custom notifications module in the OpenCart extension list.
-- Apply through site/production/sql.sh; prefix is rewritten to potolki_ by the deploy helper.
INSERT INTO `oc_extension` (`type`, `code`) VALUES ('module', 'np_telegram')
ON DUPLICATE KEY UPDATE `code` = VALUES(`code`);

INSERT INTO `oc_setting` (store_id, `code`, `key`, value, serialized)
VALUES
  (0, 'np_lead_email', 'np_lead_email_to', 'Glsfull@ya.ru', 0),
  (0, 'np_lead_email', 'np_lead_email_from', 'no-reply@natyazhnyye-potolki.ru', 0)
ON DUPLICATE KEY UPDATE value = VALUES(value), serialized = VALUES(serialized);
