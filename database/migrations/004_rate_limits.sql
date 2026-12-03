USE daily_journal;

CREATE TABLE IF NOT EXISTS rate_limits (
  scope VARCHAR(32) NOT NULL,
  ip_address VARCHAR(45) NOT NULL,
  hit_count INT UNSIGNED NOT NULL DEFAULT 1,
  expires_at DATETIME NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (scope, ip_address),
  KEY idx_rate_limits_expiry (expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS password_reset_email_outbox (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  token_hash CHAR(64) NOT NULL,
  email VARCHAR(254) NOT NULL,
  token VARCHAR(43) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at DATETIME NOT NULL,
  sent_at DATETIME NULL,
  last_error VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reset_email_outbox_token_hash (token_hash),
  KEY idx_reset_email_outbox_pending (sent_at, next_attempt_at)
) ENGINE=InnoDB;
