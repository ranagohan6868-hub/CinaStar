-- CinaMax Migration 2026_12_11_0003:
-- Granular RBAC Permissions, Multi-Resolution Video Sources,
-- Dynamic Resolution Access Control, Subtitles, Download History & Analytics

SET NAMES utf8mb4;
SET time_zone = '+00:00';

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

ALTER TABLE `movies`
  ADD COLUMN IF NOT EXISTS `trailer_url` VARCHAR(500) DEFAULT NULL AFTER `subtitle_url`,
  ADD COLUMN IF NOT EXISTS `seo_title` VARCHAR(180) DEFAULT NULL AFTER `trailer_url`,
  ADD COLUMN IF NOT EXISTS `seo_description` VARCHAR(320) DEFAULT NULL AFTER `seo_title`,
  ADD COLUMN IF NOT EXISTS `seo_keywords` VARCHAR(255) DEFAULT NULL AFTER `seo_description`,
  ADD COLUMN IF NOT EXISTS `is_latest_release` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_recommended`,
  ADD COLUMN IF NOT EXISTS `downloads_enabled` TINYINT(1) NOT NULL DEFAULT 1 AFTER `is_published`,
  ADD COLUMN IF NOT EXISTS `view_count` BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER `downloads_enabled`,
  ADD COLUMN IF NOT EXISTS `watch_seconds_total` BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER `view_count`,
  ADD COLUMN IF NOT EXISTS `download_count` BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER `watch_seconds_total`;

ALTER TABLE `series`
  ADD COLUMN IF NOT EXISTS `trailer_url` VARCHAR(500) DEFAULT NULL AFTER `backdrop_path`,
  ADD COLUMN IF NOT EXISTS `downloads_enabled` TINYINT(1) NOT NULL DEFAULT 1 AFTER `is_published`,
  ADD COLUMN IF NOT EXISTS `autoplay_next` TINYINT(1) NOT NULL DEFAULT 1 AFTER `downloads_enabled`;

ALTER TABLE `episodes`
  ADD COLUMN IF NOT EXISTS `release_date` DATE DEFAULT NULL AFTER `duration`,
  ADD COLUMN IF NOT EXISTS `is_premium` TINYINT(1) NOT NULL DEFAULT 0 AFTER `subtitle_url`,
  ADD COLUMN IF NOT EXISTS `downloads_enabled` TINYINT(1) NOT NULL DEFAULT 1 AFTER `is_published`,
  ADD COLUMN IF NOT EXISTS `view_count` BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER `downloads_enabled`,
  ADD COLUMN IF NOT EXISTS `download_count` BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER `view_count`;

ALTER TABLE `subscription_plans`
  ADD COLUMN IF NOT EXISTS `allowed_resolutions_json` JSON DEFAULT NULL AFTER `quality_limit`,
  ADD COLUMN IF NOT EXISTS `allow_downloads` TINYINT(1) NOT NULL DEFAULT 1 AFTER `allowed_resolutions_json`;

ALTER TABLE `user_activity`
  ADD COLUMN IF NOT EXISTS `progress_seconds` INT UNSIGNED NOT NULL DEFAULT 0 AFTER `progress_percent`,
  ADD COLUMN IF NOT EXISTS `duration_seconds` INT UNSIGNED NOT NULL DEFAULT 0 AFTER `progress_seconds`,
  ADD COLUMN IF NOT EXISTS `completed` TINYINT(1) NOT NULL DEFAULT 0 AFTER `duration_seconds`;

ALTER TABLE `website_settings`
  ADD COLUMN IF NOT EXISTS `downloads_global_enabled` TINYINT(1) NOT NULL DEFAULT 1 AFTER `maintenance_mode`;
