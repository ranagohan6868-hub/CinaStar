-- CinaStar Platform Upgrade Migration:
-- Unified Notifications, Withdrawals, Announcements, Popups, Versioned Disclaimers,
-- Custom CSS & Version History, Extended SEO, GA4, Google Search Console & Microsoft Bing Webmaster Tools

CREATE TABLE IF NOT EXISTS admin_notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category VARCHAR(40) NOT NULL DEFAULT 'system',
  severity ENUM('info', 'success', 'warning', 'critical') NOT NULL DEFAULT 'info',
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  action_section VARCHAR(64) NULL,
  action_target_id VARCHAR(120) NULL,
  actor_email VARCHAR(191) NULL,
  event_key VARCHAR(160) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_admin_notif_read (is_read, created_at),
  UNIQUE KEY uniq_admin_notif_event_key (event_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_key VARCHAR(160) NOT NULL UNIQUE,
  event_type VARCHAR(80) NOT NULL,
  recipient_scope ENUM('user', 'admin', 'both') NOT NULL DEFAULT 'both',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE user_notifications
  ADD COLUMN IF NOT EXISTS severity ENUM('info', 'success', 'warning', 'critical') NOT NULL DEFAULT 'info' AFTER category,
  ADD COLUMN IF NOT EXISTS action_url VARCHAR(255) NULL AFTER severity,
  ADD COLUMN IF NOT EXISTS event_key VARCHAR(160) NULL AFTER action_url;

CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  amount_usd DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'USD',
  payout_method ENUM('bank', 'iban', 'binance_pay') NOT NULL DEFAULT 'bank',
  payout_account VARCHAR(255) NOT NULL,
  reference_code VARCHAR(64) NOT NULL UNIQUE,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  note VARCHAR(255) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at TIMESTAMP NULL,
  review_note VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_withdrawals_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_withdrawals_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcement_bars (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  text_color VARCHAR(16) NOT NULL DEFAULT '#141414',
  background_color VARCHAR(16) NOT NULL DEFAULT '#F5C518',
  font_size ENUM('sm', 'md', 'lg') NOT NULL DEFAULT 'sm',
  font_weight ENUM('normal', 'medium', 'bold') NOT NULL DEFAULT 'medium',
  alignment ENUM('left', 'center', 'right') NOT NULL DEFAULT 'center',
  icon VARCHAR(40) NOT NULL DEFAULT 'campaign',
  cta_label VARCHAR(80) NOT NULL DEFAULT '',
  cta_url VARCHAR(500) NOT NULL DEFAULT '',
  position ENUM('top_above_header', 'top_sticky', 'below_header') NOT NULL DEFAULT 'top_above_header',
  device_target ENUM('all', 'desktop', 'mobile') NOT NULL DEFAULT 'all',
  page_targets JSON NOT NULL,
  audience_target ENUM('all', 'guest', 'user', 'premium') NOT NULL DEFAULT 'all',
  dismissible TINYINT(1) NOT NULL DEFAULT 1,
  status ENUM('active', 'paused') NOT NULL DEFAULT 'active',
  starts_at TIMESTAMP NULL,
  expires_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_popups (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  image_url VARCHAR(500) NULL,
  cta_label VARCHAR(80) NOT NULL DEFAULT '',
  cta_url VARCHAR(500) NOT NULL DEFAULT '',
  background_color VARCHAR(16) NOT NULL DEFAULT '#18181C',
  text_color VARCHAR(16) NOT NULL DEFAULT '#F4F4F5',
  button_color VARCHAR(16) NOT NULL DEFAULT '#F5C518',
  button_text_color VARCHAR(16) NOT NULL DEFAULT '#141414',
  border_radius ENUM('sm', 'md', 'lg', 'xl') NOT NULL DEFAULT 'lg',
  width ENUM('sm', 'md', 'lg') NOT NULL DEFAULT 'md',
  position ENUM('center', 'bottom_right', 'bottom_left', 'top_center') NOT NULL DEFAULT 'center',
  animation ENUM('fade', 'scale', 'slide_up') NOT NULL DEFAULT 'scale',
  show_close_button TINYINT(1) NOT NULL DEFAULT 1,
  auto_close_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  frequency ENUM('once_session', 'once_day', 'every_visit', 'after_delay') NOT NULL DEFAULT 'once_day',
  delay_seconds INT UNSIGNED NOT NULL DEFAULT 2,
  device_target ENUM('all', 'desktop', 'mobile') NOT NULL DEFAULT 'all',
  page_targets JSON NOT NULL,
  audience_target ENUM('all', 'guest', 'user', 'premium') NOT NULL DEFAULT 'all',
  status ENUM('active', 'paused') NOT NULL DEFAULT 'active',
  starts_at TIMESTAMP NULL,
  expires_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS disclaimer_settings (
  id INT UNSIGNED PRIMARY KEY DEFAULT 1,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  accept_button_label VARCHAR(80) NOT NULL DEFAULT 'I Understand',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_by_email VARCHAR(191) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_disclaimer_acceptances (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  user_email VARCHAR(191) NULL,
  version INT UNSIGNED NOT NULL,
  ip_address VARCHAR(45) NOT NULL,
  accepted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_disclaimer_user_version (user_id, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS custom_css_settings (
  id INT UNSIGNED PRIMARY KEY DEFAULT 1,
  frontend_enabled TINYINT(1) NOT NULL DEFAULT 0,
  frontend_css LONGTEXT NOT NULL,
  admin_enabled TINYINT(1) NOT NULL DEFAULT 0,
  admin_css LONGTEXT NOT NULL,
  updated_by_email VARCHAR(191) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS custom_css_versions (
  id VARCHAR(64) PRIMARY KEY,
  scope ENUM('frontend', 'admin') NOT NULL,
  css LONGTEXT NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  saved_by_email VARCHAR(191) NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS analytics_settings (
  id INT UNSIGNED PRIMARY KEY DEFAULT 1,
  ga4_enabled TINYINT(1) NOT NULL DEFAULT 0,
  ga4_measurement_id VARCHAR(32) NOT NULL DEFAULT '',
  ga4_require_consent TINYINT(1) NOT NULL DEFAULT 1,
  updated_by_email VARCHAR(191) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE seo_settings
  ADD COLUMN IF NOT EXISTS keywords VARCHAR(500) NULL AFTER meta_description,
  ADD COLUMN IF NOT EXISTS google_verification_meta VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS google_verification_file_name VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS google_verification_file_content VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS bing_verification_meta VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS bing_indexnow_key VARCHAR(128) NULL,
  ADD COLUMN IF NOT EXISTS robots_custom_rules TEXT NULL,
  ADD COLUMN IF NOT EXISTS organization_name VARCHAR(160) NULL,
  ADD COLUMN IF NOT EXISTS organization_logo_url VARCHAR(500) NULL;
