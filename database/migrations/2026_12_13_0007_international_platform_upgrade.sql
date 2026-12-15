-- Migration 0007: International Multi-Currency, Global Wallet & Payment Controls,
-- Trash/Soft-Delete Recovery, Support Agent Role, 24/7 AI Chatbot, Real-Time Live Chat,
-- Remember Me Refresh Tokens, Super Admin MFA, Maintenance Mode & App Updates

INSERT INTO roles (slug, label, description)
VALUES ('support_agent', 'Support Agent', 'Handles live support chats, tickets, and customer inquiries')
ON DUPLICATE KEY UPDATE label = VALUES(label), description = VALUES(description);

INSERT INTO permissions (slug, description) VALUES
  ('manage_currencies', 'Configure currencies, exchange rates, and global payment controls'),
  ('manage_trash', 'Restore or permanently purge soft-deleted catalog and media items'),
  ('manage_support_chat', 'Respond to live customer chat conversations and support tickets'),
  ('manage_chatbot', 'Configure AI chatbot instructions, FAQs, and inspect transcripts'),
  ('manage_maintenance', 'Toggle platform maintenance mode and inspect update/backup manifests')
ON DUPLICATE KEY UPDATE description = VALUES(description);

CREATE TABLE IF NOT EXISTS currencies (
  code CHAR(3) PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  symbol VARCHAR(12) NOT NULL,
  decimal_digits TINYINT NOT NULL DEFAULT 2,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO currencies (code, name, symbol, decimal_digits, enabled, is_default) VALUES
  ('USD', 'US Dollar', '$', 2, 1, 1),
  ('PKR', 'Pakistani Rupee', 'Rs', 2, 1, 0),
  ('INR', 'Indian Rupee', '₹', 2, 1, 0)
ON DUPLICATE KEY UPDATE name = VALUES(name), symbol = VALUES(symbol);

CREATE TABLE IF NOT EXISTS exchange_rates (
  currency CHAR(3) PRIMARY KEY,
  rate_from_usd DECIMAL(18, 6) NOT NULL,
  source ENUM('api', 'manual', 'fallback') NOT NULL DEFAULT 'fallback',
  manual_override TINYINT(1) NOT NULL DEFAULT 0,
  last_api_sync_at DATETIME NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_exchange_rates_currency FOREIGN KEY (currency) REFERENCES currencies(code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO exchange_rates (currency, rate_from_usd, source, manual_override) VALUES
  ('USD', 1.000000, 'manual', 0),
  ('PKR', 278.500000, 'fallback', 0),
  ('INR', 84.400000, 'fallback', 0)
ON DUPLICATE KEY UPDATE rate_from_usd = VALUES(rate_from_usd);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  device_label VARCHAR(160) NOT NULL DEFAULT 'Web Browser',
  shared_device TINYINT(1) NOT NULL DEFAULT 0,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(512) NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_refresh_user (user_id, revoked_at, expires_at),
  CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_mfa (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  secret_encrypted VARCHAR(255) NOT NULL,
  backup_codes_hash_json JSON NULL,
  verified_at DATETIME NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_mfa_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS preferred_currency CHAR(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS country_code VARCHAR(8) NULL;

ALTER TABLE deposits
  ADD COLUMN IF NOT EXISTS original_amount DECIMAL(18, 2) NULL,
  ADD COLUMN IF NOT EXISTS original_currency CHAR(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS exchange_rate_used DECIMAL(18, 6) NOT NULL DEFAULT 1.000000,
  ADD COLUMN IF NOT EXISTS settlement_currency VARCHAR(16) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS settlement_amount DECIMAL(18, 4) NULL,
  ADD COLUMN IF NOT EXISTS fee_amount DECIMAL(18, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128) NULL UNIQUE,
  ADD COLUMN IF NOT EXISTS gateway_transaction_id VARCHAR(191) NULL UNIQUE,
  ADD COLUMN IF NOT EXISTS flagged_suspicious TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS flag_reason VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS refunded_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS refund_reason VARCHAR(255) NULL;

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider VARCHAR(48) NOT NULL,
  event_id VARCHAR(191) NOT NULL,
  signature_valid TINYINT(1) NOT NULL DEFAULT 0,
  payload_json JSON NOT NULL,
  processed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_webhook_provider_event (provider, event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media_trash (
  id VARCHAR(96) PRIMARY KEY,
  item_type ENUM('movie', 'series', 'episode', 'video_file', 'image_asset') NOT NULL,
  original_id VARCHAR(128) NOT NULL,
  parent_id VARCHAR(128) NULL,
  title VARCHAR(255) NOT NULL,
  file_size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  storage_provider ENUM('local', 's3', 'external', 'none') NOT NULL DEFAULT 'none',
  referenced_paths_json JSON NULL,
  deleted_by_user_id BIGINT UNSIGNED NULL,
  deleted_by_email VARCHAR(191) NOT NULL,
  delete_reason VARCHAR(255) NULL,
  snapshot_json LONGTEXT NOT NULL,
  deleted_at DATETIME NOT NULL,
  auto_purge_at DATETIME NULL,
  INDEX idx_trash_type_deleted (item_type, deleted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chatbot_conversations (
  id VARCHAR(96) PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  user_email VARCHAR(191) NULL,
  visitor_name VARCHAR(120) NOT NULL,
  messages_json LONGTEXT NOT NULL,
  escalated_to_live_chat_id VARCHAR(96) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS live_chat_conversations (
  id VARCHAR(96) PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  visitor_name VARCHAR(120) NOT NULL,
  visitor_email VARCHAR(191) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  status ENUM('waiting', 'active', 'closed') NOT NULL DEFAULT 'waiting',
  assigned_agent_id BIGINT UNSIGNED NULL,
  escalated_from_chatbot_id VARCHAR(96) NULL,
  last_message_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_live_chat_status (status, last_message_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS live_chat_messages (
  id VARCHAR(96) PRIMARY KEY,
  conversation_id VARCHAR(96) NOT NULL,
  sender_type ENUM('visitor', 'agent', 'system') NOT NULL,
  sender_user_id BIGINT UNSIGNED NULL,
  sender_name VARCHAR(120) NOT NULL,
  message_text TEXT NOT NULL,
  attachment_json JSON NULL,
  read_by_agent TINYINT(1) NOT NULL DEFAULT 0,
  read_by_visitor TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  INDEX idx_live_msg_conv (conversation_id, created_at),
  CONSTRAINT fk_live_msg_conv FOREIGN KEY (conversation_id) REFERENCES live_chat_conversations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS maintenance_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  enabled TINYINT(1) NOT NULL,
  title VARCHAR(191) NOT NULL,
  message TEXT NOT NULL,
  estimated_end_at DATETIME NULL,
  actor_email VARCHAR(191) NOT NULL,
  ip_address VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_update_history (
  id VARCHAR(64) PRIMARY KEY,
  version VARCHAR(32) NOT NULL,
  notes TEXT NOT NULL,
  applied_by VARCHAR(191) NOT NULL,
  rollback_steps TEXT NOT NULL,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
