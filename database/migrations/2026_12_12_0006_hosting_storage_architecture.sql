-- CinaMax Migration 2026_12_12_0006:
-- Multi-Hosting Profiles, Extreme Video Storage Architecture, Resumable Chunk Sessions & Error Logs
-- Fully preserves existing catalog, user, subscription, and movie_sources records.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES
('2026_12_12_0006', 'Multi-hosting storage settings, resumable video_upload_sessions, storage_error_logs, and S3 object storage metadata on movie_sources');

CREATE TABLE IF NOT EXISTS `storage_settings` (
  `id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `app_environment` ENUM('development', 'staging', 'production') NOT NULL DEFAULT 'production',
  `hosting_profile` VARCHAR(48) NOT NULL DEFAULT 'auto',
  `active_provider` ENUM('local', 's3') NOT NULL DEFAULT 'local',
  `local_storage_path` VARCHAR(500) NOT NULL DEFAULT '',
  `temp_chunk_path` VARCHAR(500) NOT NULL DEFAULT '',
  `configured_max_upload_mb` BIGINT UNSIGNED NOT NULL DEFAULT 99999999999,
  `chunk_size_mb` SMALLINT UNSIGNED NOT NULL DEFAULT 4,
  `chunk_retention_hours` SMALLINT UNSIGNED NOT NULL DEFAULT 24,
  `proxy_body_limit_mb` INT UNSIGNED NOT NULL DEFAULT 0,
  `upload_rate_limit_per_hour` INT UNSIGNED NOT NULL DEFAULT 120,
  `storage_quota_gb` INT UNSIGNED NOT NULL DEFAULT 0,
  `s3_endpoint` VARCHAR(500) DEFAULT NULL,
  `s3_region` VARCHAR(64) NOT NULL DEFAULT 'us-east-1',
  `s3_bucket` VARCHAR(160) DEFAULT NULL,
  `s3_public_base_url` VARCHAR(500) DEFAULT NULL,
  `s3_force_path_style` TINYINT(1) NOT NULL DEFAULT 1,
  `enable_background_probe` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `storage_settings` (`id`, `app_environment`, `hosting_profile`, `active_provider`, `configured_max_upload_mb`)
VALUES (1, 'production', 'auto', 'local', 99999999999);

CREATE TABLE IF NOT EXISTS `video_upload_sessions` (
  `upload_id` VARCHAR(80) NOT NULL,
  `admin_user_id` BIGINT UNSIGNED DEFAULT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `ext` VARCHAR(16) NOT NULL,
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL DEFAULT '720p',
  `storage_provider` ENUM('local', 's3') NOT NULL DEFAULT 'local',
  `total_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `uploaded_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `total_chunks` INT UNSIGNED NOT NULL DEFAULT 1,
  `received_chunks` INT UNSIGNED NOT NULL DEFAULT 0,
  `chunk_size_bytes` INT UNSIGNED NOT NULL DEFAULT 4194304,
  `status` ENUM('uploading', 'paused', 'completed', 'failed', 'cancelled') NOT NULL DEFAULT 'uploading',
  `storage_key` VARCHAR(500) DEFAULT NULL,
  `error_message` VARCHAR(1000) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`upload_id`),
  KEY `idx_upload_sessions_status` (`status`, `updated_at`),
  KEY `idx_upload_sessions_user` (`admin_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `storage_error_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED DEFAULT NULL,
  `severity` ENUM('info', 'warning', 'error') NOT NULL DEFAULT 'error',
  `operation` VARCHAR(80) NOT NULL,
  `provider` VARCHAR(32) NOT NULL DEFAULT 'local',
  `upload_id` VARCHAR(80) DEFAULT NULL,
  `message` VARCHAR(1000) NOT NULL,
  `details_json` JSON DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_storage_logs_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `movie_sources`
  ADD COLUMN IF NOT EXISTS `storage_provider` ENUM('local', 's3', 'external') NOT NULL DEFAULT 'local' AFTER `storage_key`,
  ADD COLUMN IF NOT EXISTS `s3_key` VARCHAR(500) DEFAULT NULL AFTER `storage_provider`;
