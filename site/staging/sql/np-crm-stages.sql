SET @np_crm_stage_data_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = REPLACE('`oc_np_crm_deal`', '`', '') AND COLUMN_NAME = 'stage_data'),
  'SET @np_crm_stage_data_sql = NULL',
  'ALTER TABLE `oc_np_crm_deal` ADD COLUMN stage_data JSON NULL AFTER stage_changed_at'
);
PREPARE np_crm_stage_data FROM @np_crm_stage_data_sql;
EXECUTE np_crm_stage_data;
DEALLOCATE PREPARE np_crm_stage_data;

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
