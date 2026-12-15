-- CinaStar Migration 0009: Premium Offers, Promo Coupons, Subscription History, Offer Redemptions & Payment Transactions

ALTER TABLE `subscription_plans`
  ADD COLUMN `billing_interval` ENUM('weekly','monthly','quarterly','half_yearly','yearly','lifetime','custom') NOT NULL DEFAULT 'monthly' AFTER `duration_days`,
  ADD COLUMN `allowed_resolutions_json` JSON DEFAULT NULL AFTER `quality_limit`,
  ADD COLUMN `allow_downloads` TINYINT(1) NOT NULL DEFAULT 1 AFTER `allowed_resolutions_json`,
  ADD COLUMN `is_featured` TINYINT(1) NOT NULL DEFAULT 0 AFTER `promo_badge`,
  ADD COLUMN `is_visible` TINYINT(1) NOT NULL DEFAULT 1 AFTER `is_featured`,
  ADD COLUMN `ad_free` TINYINT(1) NOT NULL DEFAULT 1 AFTER `is_visible`,
  ADD COLUMN `priority_support` TINYINT(1) NOT NULL DEFAULT 0 AFTER `ad_free`,
  ADD COLUMN `exclusive_content_access` TINYINT(1) NOT NULL DEFAULT 1 AFTER `priority_support`;

ALTER TABLE `user_subscriptions`
  MODIFY COLUMN `status` ENUM('active', 'suspended', 'expired', 'cancelled') NOT NULL DEFAULT 'active',
  ADD COLUMN `offer_id` VARCHAR(64) DEFAULT NULL AFTER `plan_id`,
  ADD COLUMN `coupon_code` VARCHAR(48) DEFAULT NULL AFTER `offer_id`;

CREATE TABLE IF NOT EXISTS `promotional_offers` (
  `id` VARCHAR(64) NOT NULL,
  `slug` VARCHAR(96) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `description` VARCHAR(500) NOT NULL DEFAULT '',
  `offer_type` ENUM('percentage','fixed','intro_price','limited_time','seasonal','launch','custom') NOT NULL DEFAULT 'limited_time',
  `banner_url` VARCHAR(500) DEFAULT NULL,
  `applicable_plan_ids_json` JSON NOT NULL,
  `original_price_usd` DECIMAL(10,2) DEFAULT NULL,
  `discount_type` ENUM('percentage','fixed','final_price') NOT NULL DEFAULT 'percentage',
  `discount_value` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `starts_at` DATETIME NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `show_countdown` TINYINT(1) NOT NULL DEFAULT 1,
  `manual_status` ENUM('active','paused','scheduled','archived') NOT NULL DEFAULT 'active',
  `is_featured` TINYINT(1) NOT NULL DEFAULT 0,
  `display_placements_json` JSON NOT NULL,
  `created_by_email` VARCHAR(191) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_promotional_offers_slug` (`slug`),
  KEY `idx_offers_status_window` (`manual_status`, `starts_at`, `expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `promo_coupons` (
  `id` VARCHAR(64) NOT NULL,
  `code` VARCHAR(48) NOT NULL,
  `description` VARCHAR(255) NOT NULL DEFAULT '',
  `discount_type` ENUM('percentage','fixed') NOT NULL DEFAULT 'percentage',
  `discount_value` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `applicable_plan_ids_json` JSON NOT NULL,
  `min_purchase_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `max_uses_total` INT UNSIGNED DEFAULT NULL,
  `max_uses_per_user` INT UNSIGNED DEFAULT NULL,
  `used_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `expires_at` DATETIME DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_promo_coupons_code` (`code`),
  KEY `idx_coupons_active_exp` (`is_active`, `expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_transactions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `reference_code` VARCHAR(64) NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `tx_kind` ENUM('wallet_deposit','subscription_checkout','gateway_subscription') NOT NULL DEFAULT 'subscription_checkout',
  `payment_gateway` ENUM('wallet','binance_pay','bank','iban','qr','admin_grant') NOT NULL DEFAULT 'wallet',
  `plan_id` INT UNSIGNED DEFAULT NULL,
  `offer_id` VARCHAR(64) DEFAULT NULL,
  `coupon_code` VARCHAR(48) DEFAULT NULL,
  `original_amount_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `discount_amount_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `final_amount_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `status` ENUM('pending','completed','failed','rejected','refunded') NOT NULL DEFAULT 'pending',
  `gateway_order_id` VARCHAR(128) DEFAULT NULL,
  `webhook_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `idempotency_key` VARCHAR(128) DEFAULT NULL,
  `proof_url` VARCHAR(500) DEFAULT NULL,
  `tx_reference` VARCHAR(128) DEFAULT NULL,
  `notes` VARCHAR(500) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payment_tx_ref` (`reference_code`),
  KEY `idx_payment_tx_user_status` (`user_id`, `status`, `created_at`),
  CONSTRAINT `fk_payment_tx_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_payment_tx_plan` FOREIGN KEY (`plan_id`) REFERENCES `subscription_plans` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `subscription_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `subscription_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `plan_id` INT UNSIGNED NOT NULL,
  `action` ENUM('purchased','renewed','granted','extended','suspended','reactivated','cancelled','expired') NOT NULL,
  `offer_id` VARCHAR(64) DEFAULT NULL,
  `coupon_code` VARCHAR(48) DEFAULT NULL,
  `original_price_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `discount_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `final_paid_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `payment_method` VARCHAR(32) NOT NULL DEFAULT 'wallet',
  `actor_email` VARCHAR(191) NOT NULL,
  `notes` VARCHAR(500) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_sub_history_user_created` (`user_id`, `created_at`),
  CONSTRAINT `fk_sub_history_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sub_history_plan` FOREIGN KEY (`plan_id`) REFERENCES `subscription_plans` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `offer_redemptions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `offer_id` VARCHAR(64) DEFAULT NULL,
  `coupon_code` VARCHAR(48) DEFAULT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `plan_id` INT UNSIGNED NOT NULL,
  `original_price_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `discount_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `final_paid_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `payment_transaction_id` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_offer_redemptions_user_coupon` (`user_id`, `coupon_code`),
  CONSTRAINT `fk_offer_redemption_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_offer_redemption_plan` FOREIGN KEY (`plan_id`) REFERENCES `subscription_plans` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
