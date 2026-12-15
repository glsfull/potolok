SET @np_crm_stage_data_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_crm_deal`', '`', '') AND COLUMN_NAME = 'stage_data'),
  'SET @np_crm_stage_data_sql = NULL',
  'ALTER TABLE `oc_np_crm_deal` ADD COLUMN stage_data JSON NULL AFTER stage_changed_at'
);
PREPARE np_crm_stage_data FROM @np_crm_stage_data_sql;
EXECUTE np_crm_stage_data;
DEALLOCATE PREPARE np_crm_stage_data;

SET @np_crm_first_call_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_crm_deal`', '`', '') AND COLUMN_NAME = 'first_call_notified_at'),
  'SET @np_crm_first_call_sql = NULL',
  'ALTER TABLE `oc_np_crm_deal` ADD COLUMN first_call_notified_at DATETIME NULL AFTER first_call_at'
);
PREPARE np_crm_first_call FROM @np_crm_first_call_sql;
EXECUTE np_crm_first_call;
DEALLOCATE PREPARE np_crm_first_call;

SET @np_crm_payment_request_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_crm_payment`', '`', '') AND COLUMN_NAME = 'request_key'),
  'SET @np_crm_payment_request_sql = NULL',
  'ALTER TABLE `oc_np_crm_payment` ADD COLUMN request_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD UNIQUE KEY uq_deal_request (deal_id, request_key)'
);
PREPARE np_crm_payment_request FROM @np_crm_payment_request_sql;
EXECUTE np_crm_payment_request;
DEALLOCATE PREPARE np_crm_payment_request;

CREATE TABLE IF NOT EXISTS `oc_np_crm_document_sequence` (
  type VARCHAR(16) NOT NULL,
  last_number INT UNSIGNED NOT NULL,
  PRIMARY KEY (type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @np_crm_document_request_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_crm_document`', '`', '') AND COLUMN_NAME = 'request_key'),
  'SET @np_crm_document_request_sql = NULL',
  'ALTER TABLE `oc_np_crm_document` ADD COLUMN request_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD UNIQUE KEY uq_deal_request (deal_id, request_key)'
);
PREPARE np_crm_document_request FROM @np_crm_document_request_sql;
EXECUTE np_crm_document_request;
DEALLOCATE PREPARE np_crm_document_request;

SET @np_crm_api_token_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_crm_api_token`', '`', '') AND COLUMN_NAME = 'updated_at'),
  'SET @np_crm_api_token_sql = NULL',
  'ALTER TABLE `oc_np_crm_api_token` MODIFY COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
    ROW_FORMAT=DYNAMIC, COMMENT=''Токены REST API CRM (ТЗ 2.6.10)'''
);
PREPARE np_crm_api_token FROM @np_crm_api_token_sql;
EXECUTE np_crm_api_token;
DEALLOCATE PREPARE np_crm_api_token;

SET @np_crm_deal_anonymized_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_crm_deal`', '`', '') AND COLUMN_NAME = 'anonymized_at'),
  'SET @np_crm_deal_anonymized_sql = NULL',
  'ALTER TABLE `oc_np_crm_deal` ADD COLUMN anonymized_at DATETIME NULL AFTER closed_at'
);
PREPARE np_crm_deal_anonymized FROM @np_crm_deal_anonymized_sql;
EXECUTE np_crm_deal_anonymized;
DEALLOCATE PREPARE np_crm_deal_anonymized;

SET @np_inbound_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_telegram_inbound`', '`', '') AND COLUMN_NAME = 'created_at'),
  'SET @np_inbound_sql = NULL',
  'ALTER TABLE `oc_np_telegram_inbound`
    ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'
);
PREPARE np_inbound FROM @np_inbound_sql;
EXECUTE np_inbound;
DEALLOCATE PREPARE np_inbound;
