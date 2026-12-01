-- Таблица заявок сайта-заглушки (MySQL 5.7+/8, Beget).
-- На этапе 4 записи переносятся в np_leads и создают сделки в np_crm.
CREATE TABLE IF NOT EXISTS np_stub_lead (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at      DATETIME     NOT NULL COMMENT 'UTC',
  form_id         VARCHAR(32)  NOT NULL,
  name            VARCHAR(100) NOT NULL,
  phone           VARCHAR(16)  NOT NULL COMMENT 'E.164',
  comment         TEXT         NULL,
  consent_version VARCHAR(32)  NOT NULL,
  consent_at      DATETIME     NOT NULL COMMENT 'UTC',
  is_spam         TINYINT(1)   NOT NULL DEFAULT 0,
  spam_reasons    VARCHAR(100) NOT NULL DEFAULT '',
  meta            TEXT         NULL COMMENT 'JSON: page_url, referrer, UTM, yclid, ym_client_id',
  ip_hash         CHAR(64)     NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_phone (phone),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
