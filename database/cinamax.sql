-- CinaMax Production MySQL 8+ Database Schema
-- Compatible with MySQL 8.0+ / MariaDB 10.6+ (XAMPP & Hostinger)
-- All timestamps stored in UTC

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS `cinamax`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `cinamax`;

-- --------------------------------------------------------
-- 1. Database Migrations Tracking
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `version` VARCHAR(64) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_schema_migrations_version` (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES
('2026_12_09_0001', 'Initial CinaMax full-stack schema: RBAC, catalog, wallet, deposits, subscriptions, CMS, SEO, audit logs'),
('2026_12_10_0002', 'Admin Movie Management & Image Storage: extended movie metadata, movie_cast, movie_screenshots, movie_gallery captions');

-- --------------------------------------------------------
-- 2. Roles & Users (RBAC)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `roles` (
  `id` TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(32) NOT NULL,
  `name` VARCHAR(64) NOT NULL,
  `hierarchy_level` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `description` VARCHAR(255) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_roles_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `roles` (`slug`, `name`, `hierarchy_level`, `description`) VALUES
('super_admin', 'Super Admin', 100, 'Full platform, financial, security, and system administration'),
('admin', 'Admin', 80, 'Catalog, user management, deposits, subscriptions, and site customization'),
('moderator', 'Moderator', 60, 'Catalog curation, media uploads, and support ticket moderation'),
('premium_user', 'Premium User', 20, 'Active paid subscriber with full 4K UHD streaming access'),
('standard_user', 'Standard User', 10, 'Registered member with limited viewer and wallet top-up access');

CREATE TABLE IF NOT EXISTS `users` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `uuid` CHAR(36) NOT NULL,
  `role_id` TINYINT UNSIGNED NOT NULL,
  `full_name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `avatar_path` VARCHAR(255) DEFAULT NULL,
  `status` ENUM('active', 'suspended', 'banned') NOT NULL DEFAULT 'active',
  `email_verified_at` DATETIME DEFAULT NULL,
  `must_change_password` TINYINT(1) NOT NULL DEFAULT 0,
  `preferred_quality` ENUM('4K UHD', '1080p FHD', '720p HD') NOT NULL DEFAULT '1080p FHD',
  `preferred_audio` VARCHAR(32) NOT NULL DEFAULT 'Original',
  `subtitles_default` TINYINT(1) NOT NULL DEFAULT 1,
  `autoplay_next` TINYINT(1) NOT NULL DEFAULT 1,
  `last_login_at` DATETIME DEFAULT NULL,
  `last_login_ip` VARCHAR(45) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_uuid` (`uuid`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_role_status` (`role_id`, `status`),
  CONSTRAINT `fk_users_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `admin_accounts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `is_primary_owner` TINYINT(1) NOT NULL DEFAULT 0,
  `setup_completed_at` DATETIME DEFAULT NULL,
  `two_factor_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `notes` VARCHAR(255) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_admin_accounts_user` (`user_id`),
  CONSTRAINT `fk_admin_accounts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `csrf_token` CHAR(64) NOT NULL,
  `ip_address` VARCHAR(45) DEFAULT NULL,
  `user_agent` VARCHAR(255) DEFAULT NULL,
  `expires_at` DATETIME NOT NULL,
  `revoked_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_user_sessions_token_hash` (`token_hash`),
  KEY `idx_user_sessions_user_expires` (`user_id`, `expires_at`),
  CONSTRAINT `fk_user_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(191) NOT NULL,
  `ip_address` VARCHAR(45) NOT NULL,
  `was_successful` TINYINT(1) NOT NULL DEFAULT 0,
  `user_agent` VARCHAR(255) DEFAULT NULL,
  `attempted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_login_attempts_email_time` (`email`, `attempted_at`),
  KEY `idx_login_attempts_ip_time` (`ip_address`, `attempted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_password_reset_token_hash` (`token_hash`),
  KEY `idx_password_reset_user` (`user_id`),
  CONSTRAINT `fk_password_reset_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- 3. Catalog: Categories, Genres, Movies, Cast, Screenshots, Gallery, Series
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `categories` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(64) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `description` VARCHAR(255) DEFAULT NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_categories_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `categories` (`slug`, `name`, `description`, `display_order`) VALUES
('movies', 'Movies', 'Feature films and original cinema releases', 1),
('web-series', 'Web Series', 'Episodic thrillers, mysteries, and drama series', 2),
('anime', 'Anime', 'Curated animated features and episodic series', 3),
('documentary', 'Documentary', 'Feature documentaries and investigative cinema', 4);

CREATE TABLE IF NOT EXISTS `genres` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(64) NOT NULL,
  `name` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_genres_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `genres` (`slug`, `name`) VALUES
('thriller', 'Thriller'),
('neo-noir', 'Neo-Noir'),
('mystery', 'Mystery'),
('drama', 'Drama'),
('action', 'Action'),
('crime', 'Crime'),
('sci-fi', 'Sci-Fi'),
('suspense', 'Suspense'),
('adventure', 'Adventure'),
('horror', 'Horror');

CREATE TABLE IF NOT EXISTS `movies` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(24) NOT NULL,
  `slug` VARCHAR(140) NOT NULL,
  `category_id` INT UNSIGNED DEFAULT NULL,
  `title` VARCHAR(180) NOT NULL,
  `original_title` VARCHAR(180) DEFAULT NULL,
  `short_description` VARCHAR(500) DEFAULT NULL,
  `release_year` CHAR(4) NOT NULL,
  `release_date` DATE DEFAULT NULL,
  `duration` VARCHAR(32) NOT NULL DEFAULT '2h 00m',
  `runtime_minutes` INT UNSIGNED DEFAULT 120,
  `age_rating` VARCHAR(24) NOT NULL DEFAULT 'PG-13',
  `languages` VARCHAR(120) NOT NULL DEFAULT 'English',
  `subtitle_languages` VARCHAR(180) DEFAULT 'English',
  `country_of_origin` VARCHAR(120) DEFAULT NULL,
  `production_company` VARCHAR(160) DEFAULT NULL,
  `director` VARCHAR(140) DEFAULT NULL,
  `tags_json` JSON DEFAULT NULL,
  `rating` DECIMAL(3,1) NOT NULL DEFAULT 8.0,
  `imdb_rating` DECIMAL(3,1) NOT NULL DEFAULT 8.0,
  `tmdb_id` VARCHAR(32) DEFAULT NULL,
  `quality_tier` VARCHAR(64) NOT NULL DEFAULT '4K UHD',
  `card_badge` VARCHAR(32) NOT NULL DEFAULT '4K UHD',
  `synopsis` TEXT NOT NULL,
  `poster_path` VARCHAR(255) DEFAULT NULL,
  `poster_meta_json` JSON DEFAULT NULL,
  `backdrop_path` VARCHAR(255) DEFAULT NULL,
  `backdrop_meta_json` JSON DEFAULT NULL,
  `thumbnail_path` VARCHAR(255) DEFAULT NULL,
  `thumbnail_meta_json` JSON DEFAULT NULL,
  `video_source_url` VARCHAR(500) DEFAULT NULL,
  `subtitle_url` VARCHAR(500) DEFAULT NULL,
  `is_featured` TINYINT(1) NOT NULL DEFAULT 0,
  `is_trending` TINYINT(1) NOT NULL DEFAULT 0,
  `is_recommended` TINYINT(1) NOT NULL DEFAULT 0,
  `is_premium` TINYINT(1) NOT NULL DEFAULT 0,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `status` ENUM('draft', 'published', 'archived', 'deleted') NOT NULL DEFAULT 'published',
  `deleted_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_movies_code` (`code`),
  UNIQUE KEY `uq_movies_slug` (`slug`),
  KEY `idx_movies_status_featured` (`status`, `is_published`, `is_featured`),
  KEY `idx_movies_trending_rec` (`status`, `is_trending`, `is_recommended`),
  KEY `idx_movies_year` (`release_year`),
  FULLTEXT KEY `ft_movies_search` (`title`, `synopsis`),
  CONSTRAINT `fk_movies_category` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_genres` (
  `movie_id` BIGINT UNSIGNED NOT NULL,
  `genre_id` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`movie_id`, `genre_id`),
  CONSTRAINT `fk_movie_genres_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_movie_genres_genre` FOREIGN KEY (`genre_id`) REFERENCES `genres` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_cast` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `movie_id` BIGINT UNSIGNED NOT NULL,
  `actor_name` VARCHAR(140) NOT NULL,
  `character_name` VARCHAR(140) DEFAULT NULL,
  `role_type` ENUM('cast', 'director', 'writer', 'producer') NOT NULL DEFAULT 'cast',
  `display_order` INT NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_movie_cast_order` (`movie_id`, `display_order`),
  CONSTRAINT `fk_movie_cast_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_screenshots` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `movie_id` BIGINT UNSIGNED NOT NULL,
  `title` VARCHAR(140) NOT NULL,
  `file_name` VARCHAR(180) NOT NULL,
  `image_path` VARCHAR(255) NOT NULL,
  `alt_text` VARCHAR(255) NOT NULL,
  `caption` VARCHAR(255) DEFAULT NULL,
  `resolution` VARCHAR(24) NOT NULL DEFAULT '1080p',
  `dimensions` VARCHAR(32) NOT NULL DEFAULT '1920x1080',
  `size_label` VARCHAR(32) NOT NULL DEFAULT '320 KB',
  `mime_type` VARCHAR(64) NOT NULL DEFAULT 'image/webp',
  `display_order` INT NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_movie_screenshots_order` (`movie_id`, `display_order`),
  CONSTRAINT `fk_movie_screenshots_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_gallery` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `movie_id` BIGINT UNSIGNED NOT NULL,
  `title` VARCHAR(140) NOT NULL,
  `file_name` VARCHAR(180) NOT NULL,
  `image_path` VARCHAR(255) NOT NULL,
  `alt_text` VARCHAR(255) NOT NULL,
  `caption` VARCHAR(255) DEFAULT NULL,
  `resolution` VARCHAR(24) NOT NULL DEFAULT '1080p',
  `dimensions` VARCHAR(32) NOT NULL DEFAULT '1920x1080',
  `size_label` VARCHAR(32) NOT NULL DEFAULT '320 KB',
  `mime_type` VARCHAR(64) NOT NULL DEFAULT 'image/webp',
  `display_order` INT NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_movie_gallery_order` (`movie_id`, `display_order`),
  CONSTRAINT `fk_movie_gallery_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `series` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(24) NOT NULL,
  `slug` VARCHAR(140) NOT NULL,
  `category_id` INT UNSIGNED DEFAULT NULL,
  `title` VARCHAR(180) NOT NULL,
  `release_year` CHAR(4) NOT NULL,
  `rating` DECIMAL(3,1) NOT NULL DEFAULT 8.0,
  `quality_tier` VARCHAR(64) NOT NULL DEFAULT '1080p FHD',
  `card_badge` VARCHAR(32) NOT NULL DEFAULT 'Series',
  `synopsis` TEXT NOT NULL,
  `poster_path` VARCHAR(255) DEFAULT NULL,
  `backdrop_path` VARCHAR(255) DEFAULT NULL,
  `is_featured` TINYINT(1) NOT NULL DEFAULT 0,
  `is_premium` TINYINT(1) NOT NULL DEFAULT 0,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_series_code` (`code`),
  UNIQUE KEY `uq_series_slug` (`slug`),
  KEY `idx_series_published` (`is_published`),
  CONSTRAINT `fk_series_category` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `series_genres` (
  `series_id` BIGINT UNSIGNED NOT NULL,
  `genre_id` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`series_id`, `genre_id`),
  CONSTRAINT `fk_series_genres_series` FOREIGN KEY (`series_id`) REFERENCES `series` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_series_genres_genre` FOREIGN KEY (`genre_id`) REFERENCES `genres` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `seasons` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `series_id` BIGINT UNSIGNED NOT NULL,
  `season_number` INT UNSIGNED NOT NULL,
  `label` VARCHAR(64) NOT NULL,
  `spotlight_kicker` VARCHAR(120) DEFAULT NULL,
  `spotlight_title` VARCHAR(180) DEFAULT NULL,
  `spotlight_description` TEXT DEFAULT NULL,
  `promo_banner_path` VARCHAR(255) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_seasons_series_number` (`series_id`, `season_number`),
  CONSTRAINT `fk_seasons_series` FOREIGN KEY (`series_id`) REFERENCES `series` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `episodes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `season_id` BIGINT UNSIGNED NOT NULL,
  `episode_number` INT UNSIGNED NOT NULL,
  `code` VARCHAR(24) NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `duration` VARCHAR(32) NOT NULL DEFAULT '45m',
  `synopsis` TEXT NOT NULL,
  `thumbnail_path` VARCHAR(255) DEFAULT NULL,
  `video_source_url` VARCHAR(500) DEFAULT NULL,
  `subtitle_url` VARCHAR(500) DEFAULT NULL,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_episodes_season_number` (`season_id`, `episode_number`),
  CONSTRAINT `fk_episodes_season` FOREIGN KEY (`season_id`) REFERENCES `seasons` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- 4. User Engagement: Watchlists, Favorites, Activity
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `watchlists` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `target_type` ENUM('movie', 'series') NOT NULL,
  `target_id` BIGINT UNSIGNED NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_watchlists_user_target` (`user_id`, `target_type`, `target_id`),
  CONSTRAINT `fk_watchlists_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `favorites` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `target_type` ENUM('movie', 'series') NOT NULL,
  `target_id` BIGINT UNSIGNED NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_favorites_user_target` (`user_id`, `target_type`, `target_id`),
  CONSTRAINT `fk_favorites_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_activity` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `target_type` ENUM('movie', 'series') NOT NULL,
  `target_id` BIGINT UNSIGNED NOT NULL,
  `episode_code` VARCHAR(24) DEFAULT NULL,
  `title` VARCHAR(180) NOT NULL,
  `subtitle` VARCHAR(180) DEFAULT NULL,
  `quality` VARCHAR(48) DEFAULT NULL,
  `progress_percent` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `watched_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_user_activity_user_time` (`user_id`, `watched_at`),
  CONSTRAINT `fk_user_activity_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- 5. Wallet, Payment Methods, Deposits, Verification & Subscriptions
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wallets` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `available_balance` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `pending_balance` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `total_deposited` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `currency` CHAR(3) NOT NULL DEFAULT 'USD',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_wallets_user` (`user_id`),
  CONSTRAINT `fk_wallets_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `wallet_transactions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `wallet_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `tx_type` ENUM('deposit_credit', 'subscription_debit', 'admin_credit', 'admin_debit', 'refund') NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `balance_before` DECIMAL(12,2) NOT NULL,
  `balance_after` DECIMAL(12,2) NOT NULL,
  `reference_code` VARCHAR(64) NOT NULL,
  `idempotency_key` VARCHAR(96) NOT NULL,
  `admin_user_id` BIGINT UNSIGNED DEFAULT NULL,
  `note` VARCHAR(255) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_wallet_tx_reference` (`reference_code`),
  UNIQUE KEY `uq_wallet_tx_idempotency` (`idempotency_key`),
  KEY `idx_wallet_tx_user_time` (`user_id`, `created_at`),
  CONSTRAINT `fk_wallet_tx_wallet` FOREIGN KEY (`wallet_id`) REFERENCES `wallets` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_wallet_tx_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_wallet_tx_admin` FOREIGN KEY (`admin_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_methods` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `method_type` ENUM('bank', 'iban', 'qr', 'binance_pay') NOT NULL,
  `display_name` VARCHAR(100) NOT NULL,
  `bank_name` VARCHAR(120) DEFAULT NULL,
  `account_holder` VARCHAR(120) DEFAULT NULL,
  `account_number` VARCHAR(80) DEFAULT NULL,
  `iban` VARCHAR(64) DEFAULT NULL,
  `qr_image_path` VARCHAR(255) DEFAULT NULL,
  `merchant_label` VARCHAR(120) DEFAULT NULL,
  `instructions` TEXT NOT NULL,
  `min_amount` DECIMAL(10,2) NOT NULL DEFAULT 5.00,
  `max_amount` DECIMAL(10,2) NOT NULL DEFAULT 5000.00,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payment_methods_type` (`method_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `payment_methods`
(`method_type`, `display_name`, `bank_name`, `account_holder`, `account_number`, `iban`, `instructions`, `min_amount`, `max_amount`, `is_active`)
VALUES
('bank', 'Bank Account Transfer', 'Configure Bank Name in Admin', 'Configure Account Holder', 'Configure Account Number', NULL, 'Transfer the exact deposit amount using your unique reference code in the payment remark, then submit the bank transaction ID and receipt.', 5.00, 5000.00, 1),
('iban', 'International IBAN Transfer', 'Configure Bank Name in Admin', 'Configure Beneficiary Name', NULL, 'Configure IBAN in Admin', 'Send an IBAN wire transfer with your deposit reference code and upload the transfer confirmation.', 10.00, 10000.00, 1),
('qr', 'QR Code Instant Payment', NULL, NULL, NULL, NULL, 'Scan the official QR code below in your banking or wallet app, enter the exact amount and reference code, and attach your receipt.', 5.00, 2500.00, 1),
('binance_pay', 'Binance Pay', NULL, NULL, NULL, NULL, 'Pay securely via Binance Pay Merchant checkout. Server verifies payment status via Binance Pay API and webhook signatures.', 5.00, 10000.00, 1);

CREATE TABLE IF NOT EXISTS `deposit_requests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `payment_method_id` INT UNSIGNED NOT NULL,
  `reference_code` VARCHAR(48) NOT NULL,
  `idempotency_key` VARCHAR(96) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `tx_reference` VARCHAR(140) DEFAULT NULL,
  `proof_path` VARCHAR(255) DEFAULT NULL,
  `status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  `reviewed_by` BIGINT UNSIGNED DEFAULT NULL,
  `reviewed_at` DATETIME DEFAULT NULL,
  `review_note` VARCHAR(255) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_deposit_reference` (`reference_code`),
  UNIQUE KEY `uq_deposit_idempotency` (`idempotency_key`),
  KEY `idx_deposit_status_created` (`status`, `created_at`),
  KEY `idx_deposit_user` (`user_id`),
  CONSTRAINT `fk_deposit_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_deposit_method` FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods` (`id`),
  CONSTRAINT `fk_deposit_reviewer` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_records` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `deposit_request_id` BIGINT UNSIGNED NOT NULL,
  `gateway` VARCHAR(48) NOT NULL,
  `gateway_order_id` VARCHAR(120) DEFAULT NULL,
  `gateway_status` VARCHAR(48) NOT NULL DEFAULT 'INITIAL',
  `amount` DECIMAL(12,2) NOT NULL,
  `currency` CHAR(3) NOT NULL DEFAULT 'USD',
  `verified_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payment_records_gateway_order` (`gateway`, `gateway_order_id`),
  KEY `idx_payment_records_deposit` (`deposit_request_id`),
  CONSTRAINT `fk_payment_records_deposit` FOREIGN KEY (`deposit_request_id`) REFERENCES `deposit_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_verification` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `payment_record_id` BIGINT UNSIGNED NOT NULL,
  `verification_source` ENUM('admin_manual', 'binance_webhook', 'binance_api_query') NOT NULL,
  `signature_valid` TINYINT(1) NOT NULL DEFAULT 0,
  `payload_hash` CHAR(64) NOT NULL,
  `verified_by` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_payment_verification_record` FOREIGN KEY (`payment_record_id`) REFERENCES `payment_records` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_payment_verification_user` FOREIGN KEY (`verified_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `subscription_plans` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(64) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `price` DECIMAL(10,2) NOT NULL,
  `discount_percent` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `duration_days` INT UNSIGNED NOT NULL,
  `billing_interval` ENUM('weekly','monthly','quarterly','half_yearly','yearly','lifetime','custom') NOT NULL DEFAULT 'monthly',
  `quality_limit` VARCHAR(32) NOT NULL DEFAULT '4K UHD',
  `allowed_resolutions_json` JSON DEFAULT NULL,
  `allow_downloads` TINYINT(1) NOT NULL DEFAULT 1,
  `max_devices` TINYINT UNSIGNED NOT NULL DEFAULT 2,
  `features_json` JSON NOT NULL,
  `promo_badge` VARCHAR(48) DEFAULT NULL,
  `is_featured` TINYINT(1) NOT NULL DEFAULT 0,
  `is_visible` TINYINT(1) NOT NULL DEFAULT 1,
  `ad_free` TINYINT(1) NOT NULL DEFAULT 1,
  `priority_support` TINYINT(1) NOT NULL DEFAULT 0,
  `exclusive_content_access` TINYINT(1) NOT NULL DEFAULT 1,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_subscription_plans_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `subscription_plans`
(`slug`, `name`, `description`, `price`, `discount_percent`, `duration_days`, `billing_interval`, `quality_limit`, `max_devices`, `features_json`, `promo_badge`, `is_featured`, `is_visible`, `is_active`)
VALUES
('cinephile-monthly', 'CinaStar Premium Monthly', 'Full 4K UHD Dolby streaming across all movies and original web series.', 9.99, 0, 30, 'monthly', '4K UHD', 2, JSON_ARRAY('4K UHD + Dolby Audio', '2 Simultaneous Streams', 'Early Episode Access', 'Ad-Free Viewing'), 'Popular', 1, 1, 1),
('studio-quarterly', 'Studio Pass Quarterly', '90-day unrestricted catalog access with priority request queue.', 24.99, 15, 90, 'quarterly', '4K UHD', 4, JSON_ARRAY('4K UHD + HDR10', '4 Simultaneous Streams', '15% Quarterly Savings', 'Ad-Free Viewing'), 'Best Value', 1, 1, 1),
('annual-vault', 'Annual Cinema Vault', 'Full year membership with maximum savings and archival gallery downloads.', 89.99, 25, 365, 'yearly', '4K UHD', 5, JSON_ARRAY('4K UHD Master Streams', '5 Simultaneous Streams', '25% Annual Savings', 'Priority Support'), 'Save 25%', 0, 1, 1);

CREATE TABLE IF NOT EXISTS `premium_services` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `service_key` VARCHAR(64) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_premium_services_key` (`service_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_subscriptions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `plan_id` INT UNSIGNED NOT NULL,
  `offer_id` VARCHAR(64) DEFAULT NULL,
  `coupon_code` VARCHAR(48) DEFAULT NULL,
  `status` ENUM('active', 'suspended', 'expired', 'cancelled') NOT NULL DEFAULT 'active',
  `starts_at` DATETIME NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `amount_paid` DECIMAL(10,2) NOT NULL,
  `wallet_tx_id` BIGINT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_user_subs_user_status` (`user_id`, `status`, `expires_at`),
  CONSTRAINT `fk_user_subs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_subs_plan` FOREIGN KEY (`plan_id`) REFERENCES `subscription_plans` (`id`),
  CONSTRAINT `fk_user_subs_tx` FOREIGN KEY (`wallet_tx_id`) REFERENCES `wallet_transactions` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- 6. Notifications, Support Tickets, CMS, SEO, Ads & Audit Logs
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `title` VARCHAR(140) NOT NULL,
  `message` VARCHAR(500) NOT NULL,
  `category` ENUM('wallet', 'subscription', 'account', 'catalog') NOT NULL DEFAULT 'account',
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user_read` (`user_id`, `is_read`, `created_at`),
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `support_tickets` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED DEFAULT NULL,
  `contact_name` VARCHAR(120) NOT NULL,
  `contact_email` VARCHAR(191) NOT NULL,
  `subject` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `ticket_type` ENUM('support', 'title_request', 'dmca') NOT NULL DEFAULT 'support',
  `status` ENUM('open', 'in_review', 'resolved', 'closed') NOT NULL DEFAULT 'open',
  `admin_reply` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_support_tickets_status` (`status`, `created_at`),
  CONSTRAINT `fk_support_tickets_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `website_settings` (
  `id` TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
  `site_name` VARCHAR(100) NOT NULL DEFAULT 'CinaStar',
  `tagline` VARCHAR(180) NOT NULL DEFAULT 'Discover Movies, Web Series & Android Streaming',
  `logo_path` VARCHAR(255) DEFAULT NULL,
  `favicon_path` VARCHAR(255) DEFAULT '/favicon.svg',
  `primary_color` CHAR(7) NOT NULL DEFAULT '#F5C518',
  `secondary_color` CHAR(7) NOT NULL DEFAULT '#D4AF37',
  `contact_email` VARCHAR(191) NOT NULL DEFAULT 'support@cinastar.studio',
  `contact_phone` VARCHAR(48) DEFAULT NULL,
  `contact_address` VARCHAR(255) DEFAULT NULL,
  `social_links_json` JSON DEFAULT NULL,
  `footer_text` VARCHAR(255) NOT NULL DEFAULT 'CinaStar Studio. All rights reserved.',
  `about_content` TEXT DEFAULT NULL,
  `privacy_content` TEXT DEFAULT NULL,
  `terms_content` TEXT DEFAULT NULL,
  `cookie_content` TEXT DEFAULT NULL,
  `dmca_content` TEXT DEFAULT NULL,
  `maintenance_mode` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `website_settings` (`id`, `site_name`, `tagline`) VALUES
(1, 'CinaStar', 'Discover Movies, Web Series & Android Streaming');

CREATE TABLE IF NOT EXISTS `seo_settings` (
  `id` TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
  `default_title` VARCHAR(160) NOT NULL DEFAULT 'CinaStar — Movies, Web Series & Official Android App',
  `meta_description` VARCHAR(320) NOT NULL DEFAULT 'Stream 4K UHD cinema, web series, and curated action releases on the CinaStar platform and Android app.',
  `canonical_base_url` VARCHAR(255) NOT NULL DEFAULT 'https://cinastar.studio',
  `og_image_path` VARCHAR(255) DEFAULT NULL,
  `default_quality_tier` VARCHAR(64) NOT NULL DEFAULT '4K UHD · Dolby',
  `webp_quality` TINYINT UNSIGNED NOT NULL DEFAULT 86,
  `robots_allow_indexing` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `seo_settings` (`id`) VALUES (1);

CREATE TABLE IF NOT EXISTS `homepage_customization` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `section_key` VARCHAR(64) NOT NULL,
  `title` VARCHAR(140) NOT NULL,
  `is_visible` TINYINT(1) NOT NULL DEFAULT 1,
  `display_order` INT NOT NULL DEFAULT 1,
  `config_json` JSON DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_homepage_section_key` (`section_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `advertisement_settings` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slot_key` VARCHAR(64) NOT NULL,
  `slot_name` VARCHAR(100) NOT NULL,
  `adsense_publisher_id` VARCHAR(64) DEFAULT NULL,
  `ad_unit_id` VARCHAR(64) DEFAULT NULL,
  `custom_markup` TEXT DEFAULT NULL,
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ad_slot_key` (`slot_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `advertisement_settings` (`slot_key`, `slot_name`, `is_enabled`) VALUES
('home_mid_banner', 'Homepage Mid-Feed Banner', 0),
('detail_sidebar', 'Detail Page Below Gallery Slot', 0),
('series_below_episodes', 'Web Series Episodes Footer Slot', 0);

CREATE TABLE IF NOT EXISTS `admin_activity_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `admin_user_id` BIGINT UNSIGNED DEFAULT NULL,
  `action` VARCHAR(100) NOT NULL,
  `target_type` VARCHAR(64) DEFAULT NULL,
  `target_id` VARCHAR(64) DEFAULT NULL,
  `details` TEXT DEFAULT NULL,
  `ip_address` VARCHAR(45) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_admin_logs_time` (`created_at`),
  CONSTRAINT `fk_admin_logs_user` FOREIGN KEY (`admin_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `security_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED DEFAULT NULL,
  `event_type` VARCHAR(80) NOT NULL,
  `severity` ENUM('info', 'warning', 'critical') NOT NULL DEFAULT 'info',
  `message` VARCHAR(500) NOT NULL,
  `ip_address` VARCHAR(45) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_security_logs_severity_time` (`severity`, `created_at`),
  CONSTRAINT `fk_security_logs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- 7. Granular RBAC Permissions, Video Sources, Resolution Access & Downloads
-- --------------------------------------------------------
INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES
('2026_12_11_0003', 'RBAC permissions, multi-resolution video sources, dynamic resolution & download access controls, subtitles, watch progress & download history');

CREATE TABLE IF NOT EXISTS `permissions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(64) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `is_admin_level` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_permissions_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `permissions` (`slug`, `name`, `description`, `is_admin_level`) VALUES
('upload_movies', 'Upload Movies', 'Upload movies, series, and video resolution files', 0),
('edit_movies', 'Edit Movies', 'Modify movie metadata, posters, galleries, and resolution access', 0),
('delete_movies', 'Delete Movies', 'Archive, restore, or permanently delete catalog titles', 1),
('manage_users', 'Manage Users', 'Inspect profiles, reset passwords, suspend, or ban accounts', 1),
('change_user_roles', 'Change User Roles', 'Assign roles and custom permissions (Super Admin required for admins)', 1),
('manage_plans', 'Manage Premium Plans', 'Create, update, and manually grant subscription plans', 1),
('manage_payments', 'Manage Payments', 'Configure payment gateways and approve/reject deposit proofs', 1),
('manage_wallets', 'Manage Wallets', 'Credit or debit member wallet balances with audit trail', 1),
('manage_downloads', 'Manage Downloads', 'Configure global and per-title download rules and resolution defaults', 0),
('manage_website_settings', 'Manage Website Settings', 'Update site branding, legal pages, and CMS settings', 1),
('access_analytics', 'Access Analytics', 'View platform analytics, revenue metrics, and download logs', 0),
('manage_seo', 'Manage SEO', 'Configure global SEO settings and indexing rules', 0),
('manage_ads', 'Manage Advertisements', 'Manage AdSense slots and compliance settings', 1);

CREATE TABLE IF NOT EXISTS `user_permissions` (
  `user_id` BIGINT UNSIGNED NOT NULL,
  `permission_id` INT UNSIGNED NOT NULL,
  `is_granted` TINYINT(1) NOT NULL DEFAULT 1,
  `granted_by` BIGINT UNSIGNED DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `permission_id`),
  CONSTRAINT `fk_user_permissions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_permissions_perm` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `global_resolution_settings` (
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL,
  `default_watch_access` ENUM('free', 'premium') NOT NULL DEFAULT 'free',
  `default_download_access` ENUM('free', 'premium', 'disabled') NOT NULL DEFAULT 'free',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`resolution`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `global_resolution_settings` (`resolution`, `default_watch_access`, `default_download_access`) VALUES
('240p', 'free', 'free'),
('360p', 'free', 'free'),
('480p', 'free', 'free'),
('720p', 'free', 'free'),
('1080p', 'premium', 'premium'),
('1440p', 'premium', 'premium'),
('2160p', 'premium', 'premium');

CREATE TABLE IF NOT EXISTS `video_sources` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `target_type` ENUM('movie', 'episode') NOT NULL,
  `target_id` BIGINT UNSIGNED NOT NULL,
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL,
  `source_type` ENUM('upload', 'url') NOT NULL DEFAULT 'url',
  `storage_key` VARCHAR(255) DEFAULT NULL,
  `external_url` VARCHAR(500) DEFAULT NULL,
  `file_name` VARCHAR(200) DEFAULT NULL,
  `file_size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `file_size_label` VARCHAR(32) NOT NULL DEFAULT '0 MB',
  `video_format` ENUM('mp4', 'webm', 'm3u8', 'mkv') NOT NULL DEFAULT 'mp4',
  `language` VARCHAR(64) NOT NULL DEFAULT 'Original',
  `audio_quality` VARCHAR(64) NOT NULL DEFAULT 'AAC 2.0',
  `status` ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
  `watch_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `download_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_video_sources_target_res` (`target_type`, `target_id`, `resolution`),
  KEY `idx_video_sources_lookup` (`target_type`, `target_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_resolution_access` (
  `movie_id` BIGINT UNSIGNED NOT NULL,
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL,
  `watch_access` ENUM('free', 'premium') NOT NULL DEFAULT 'free',
  `download_access` ENUM('free', 'premium', 'disabled') NOT NULL DEFAULT 'free',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`movie_id`, `resolution`),
  CONSTRAINT `fk_movie_res_access_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `episode_resolution_access` (
  `episode_id` BIGINT UNSIGNED NOT NULL,
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL,
  `watch_access` ENUM('free', 'premium') NOT NULL DEFAULT 'free',
  `download_access` ENUM('free', 'premium', 'disabled') NOT NULL DEFAULT 'free',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`episode_id`, `resolution`),
  CONSTRAINT `fk_episode_res_access_ep` FOREIGN KEY (`episode_id`) REFERENCES `episodes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_subtitles` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `target_type` ENUM('movie', 'episode') NOT NULL DEFAULT 'movie',
  `target_id` BIGINT UNSIGNED NOT NULL,
  `language` VARCHAR(64) NOT NULL,
  `label` VARCHAR(100) NOT NULL,
  `subtitle_url` VARCHAR(500) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_movie_subtitles_target` (`target_type`, `target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `download_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED DEFAULT NULL,
  `target_type` ENUM('movie', 'series') NOT NULL,
  `target_id` VARCHAR(64) NOT NULL,
  `episode_code` VARCHAR(32) DEFAULT NULL,
  `title` VARCHAR(180) NOT NULL,
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL,
  `file_size_label` VARCHAR(32) NOT NULL DEFAULT '0 MB',
  `access_used` ENUM('free', 'premium', 'admin') NOT NULL DEFAULT 'free',
  `ip_address` VARCHAR(45) NOT NULL DEFAULT '127.0.0.1',
  `downloaded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_download_history_time` (`downloaded_at`),
  KEY `idx_download_history_user` (`user_id`, `downloaded_at`),
  CONSTRAINT `fk_download_history_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `csv_import_batches` (
  `id` VARCHAR(64) NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `delimiter` VARCHAR(8) NOT NULL DEFAULT ',',
  `total_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `imported_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `updated_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `skipped_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `failed_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `duplicate_mode` ENUM('skip', 'update_unmodified', 'overwrite_all') NOT NULL DEFAULT 'update_unmodified',
  `target_status` ENUM('published', 'draft') NOT NULL DEFAULT 'published',
  `failed_rows_json` JSON DEFAULT NULL,
  `imported_movie_ids_json` JSON DEFAULT NULL,
  `imported_by_email` VARCHAR(191) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_csv_batches_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `apk_releases` (
  `id` VARCHAR(64) NOT NULL,
  `version_name` VARCHAR(32) NOT NULL,
  `version_code` INT UNSIGNED NOT NULL DEFAULT 1,
  `file_name` VARCHAR(180) NOT NULL,
  `file_size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `file_size_label` VARCHAR(32) NOT NULL DEFAULT '0 MB',
  `sha256` CHAR(64) NOT NULL,
  `min_android_version` VARCHAR(64) NOT NULL DEFAULT 'Android 8.0+ (API 26)',
  `release_notes` VARCHAR(500) NOT NULL DEFAULT '',
  `release_date` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_active` TINYINT(1) NOT NULL DEFAULT 0,
  `uploaded_by_email` VARCHAR(191) NOT NULL,
  `storage_key` VARCHAR(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_apk_releases_active` (`is_active`, `release_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `app_download_config` (
  `id` TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
  `app_name` VARCHAR(64) NOT NULL DEFAULT 'CinaStar',
  `package_id` VARCHAR(120) NOT NULL DEFAULT 'studio.cinastar.app',
  `min_android_version` VARCHAR(64) NOT NULL DEFAULT 'Android 8.0+ (API 26)',
  `official_download_url` VARCHAR(500) NOT NULL DEFAULT '',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `app_download_config` (`id`, `app_name`, `package_id`)
VALUES (1, 'CinaStar', 'studio.cinastar.app');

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

CREATE TABLE IF NOT EXISTS `admin_notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category` VARCHAR(40) NOT NULL DEFAULT 'system',
  `severity` ENUM('info', 'success', 'warning', 'critical') NOT NULL DEFAULT 'info',
  `title` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `action_section` VARCHAR(64) DEFAULT NULL,
  `action_target_id` VARCHAR(120) DEFAULT NULL,
  `actor_email` VARCHAR(191) DEFAULT NULL,
  `event_key` VARCHAR(160) DEFAULT NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_admin_notif_event_key` (`event_key`),
  KEY `idx_admin_notif_read` (`is_read`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notification_events` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `event_key` VARCHAR(160) NOT NULL,
  `event_type` VARCHAR(80) NOT NULL,
  `recipient_scope` ENUM('user', 'admin', 'both') NOT NULL DEFAULT 'both',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_notification_events_key` (`event_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `withdrawal_requests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `amount_usd` DECIMAL(12, 2) NOT NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `payout_method` ENUM('bank', 'iban', 'binance_pay') NOT NULL DEFAULT 'bank',
  `payout_account` VARCHAR(255) NOT NULL,
  `reference_code` VARCHAR(64) NOT NULL,
  `status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  `note` VARCHAR(255) DEFAULT NULL,
  `reviewed_by` BIGINT UNSIGNED DEFAULT NULL,
  `reviewed_at` DATETIME DEFAULT NULL,
  `review_note` VARCHAR(255) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_withdrawal_ref` (`reference_code`),
  CONSTRAINT `fk_withdrawal_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `announcement_bars` (
  `id` VARCHAR(64) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `message` TEXT NOT NULL,
  `text_color` VARCHAR(16) NOT NULL DEFAULT '#141414',
  `background_color` VARCHAR(16) NOT NULL DEFAULT '#F5C518',
  `font_size` ENUM('sm', 'md', 'lg') NOT NULL DEFAULT 'sm',
  `font_weight` ENUM('normal', 'medium', 'bold') NOT NULL DEFAULT 'medium',
  `alignment` ENUM('left', 'center', 'right') NOT NULL DEFAULT 'center',
  `icon` VARCHAR(40) NOT NULL DEFAULT 'campaign',
  `cta_label` VARCHAR(80) NOT NULL DEFAULT '',
  `cta_url` VARCHAR(500) NOT NULL DEFAULT '',
  `position` ENUM('top_above_header', 'top_sticky', 'below_header') NOT NULL DEFAULT 'top_above_header',
  `device_target` ENUM('all', 'desktop', 'mobile') NOT NULL DEFAULT 'all',
  `page_targets_json` JSON NOT NULL,
  `audience_target` ENUM('all', 'guest', 'user', 'premium') NOT NULL DEFAULT 'all',
  `dismissible` TINYINT(1) NOT NULL DEFAULT 1,
  `status` ENUM('active', 'paused') NOT NULL DEFAULT 'active',
  `starts_at` DATETIME DEFAULT NULL,
  `expires_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `site_popups` (
  `id` VARCHAR(64) NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `image_url` VARCHAR(500) DEFAULT NULL,
  `cta_label` VARCHAR(80) NOT NULL DEFAULT '',
  `cta_url` VARCHAR(500) NOT NULL DEFAULT '',
  `background_color` VARCHAR(16) NOT NULL DEFAULT '#18181C',
  `text_color` VARCHAR(16) NOT NULL DEFAULT '#F4F4F5',
  `button_color` VARCHAR(16) NOT NULL DEFAULT '#F5C518',
  `button_text_color` VARCHAR(16) NOT NULL DEFAULT '#141414',
  `border_radius` ENUM('sm', 'md', 'lg', 'xl') NOT NULL DEFAULT 'lg',
  `width` ENUM('sm', 'md', 'lg') NOT NULL DEFAULT 'md',
  `position` ENUM('center', 'bottom_right', 'bottom_left', 'top_center') NOT NULL DEFAULT 'center',
  `animation` ENUM('fade', 'scale', 'slide_up') NOT NULL DEFAULT 'scale',
  `show_close_button` TINYINT(1) NOT NULL DEFAULT 1,
  `auto_close_seconds` INT UNSIGNED NOT NULL DEFAULT 0,
  `frequency` ENUM('once_session', 'once_day', 'every_visit', 'after_delay') NOT NULL DEFAULT 'once_day',
  `delay_seconds` INT UNSIGNED NOT NULL DEFAULT 2,
  `device_target` ENUM('all', 'desktop', 'mobile') NOT NULL DEFAULT 'all',
  `page_targets_json` JSON NOT NULL,
  `audience_target` ENUM('all', 'guest', 'user', 'premium') NOT NULL DEFAULT 'all',
  `status` ENUM('active', 'paused') NOT NULL DEFAULT 'active',
  `starts_at` DATETIME DEFAULT NULL,
  `expires_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `disclaimer_settings` (
  `id` TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
  `enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `title` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `accept_button_label` VARCHAR(80) NOT NULL DEFAULT 'I Understand',
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `updated_by_email` VARCHAR(191) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_disclaimer_acceptances` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED DEFAULT NULL,
  `user_email` VARCHAR(191) DEFAULT NULL,
  `version` INT UNSIGNED NOT NULL,
  `ip_address` VARCHAR(45) NOT NULL,
  `accepted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_disclaimer_user_ver` (`user_id`, `version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `custom_css_settings` (
  `id` TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
  `frontend_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `frontend_css` LONGTEXT NOT NULL,
  `admin_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `admin_css` LONGTEXT NOT NULL,
  `updated_by_email` VARCHAR(191) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `custom_css_versions` (
  `id` VARCHAR(64) NOT NULL,
  `scope` ENUM('frontend', 'admin') NOT NULL,
  `css` LONGTEXT NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `saved_by_email` VARCHAR(191) NOT NULL,
  `note` VARCHAR(255) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `analytics_settings` (
  `id` TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
  `ga4_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `ga4_measurement_id` VARCHAR(32) NOT NULL DEFAULT '',
  `ga4_require_consent` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_by_email` VARCHAR(191) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
