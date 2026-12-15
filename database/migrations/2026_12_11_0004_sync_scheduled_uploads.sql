-- CinaMax Migration 2026_12_11_0004:
-- Scheduled Movie Publication, Homepage Hero/Announcement CMS & Chunked Upload Jobs

SET NAMES utf8mb4;
SET time_zone = '+00:00';

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES
('2026_12_11_0004', 'Scheduled movie publication support, homepage announcement CMS columns, and chunked upload jobs tracking');

ALTER TABLE `movies`
  MODIFY COLUMN `status` ENUM('draft', 'published', 'scheduled', 'archived', 'deleted') NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS `scheduled_at` DATETIME DEFAULT NULL AFTER `status`;

ALTER TABLE `website_settings`
  ADD COLUMN IF NOT EXISTS `hero_title` VARCHAR(180) DEFAULT NULL AFTER `secondary_color`,
  ADD COLUMN IF NOT EXISTS `hero_subtitle` VARCHAR(600) DEFAULT NULL AFTER `hero_title`,
  ADD COLUMN IF NOT EXISTS `announcement_enabled` TINYINT(1) NOT NULL DEFAULT 0 AFTER `hero_subtitle`,
  ADD COLUMN IF NOT EXISTS `announcement_text` VARCHAR(280) DEFAULT NULL AFTER `announcement_enabled`;

CREATE TABLE IF NOT EXISTS `upload_jobs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `upload_id` VARCHAR(80) NOT NULL,
  `admin_user_id` BIGINT UNSIGNED DEFAULT NULL,
  `file_name` VARCHAR(200) NOT NULL,
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL,
  `total_bytes` BIGINT UNSIGNED NOT NULL,
  `total_chunks` INT UNSIGNED NOT NULL,
  `status` ENUM('uploading', 'completed', 'cancelled', 'failed') NOT NULL DEFAULT 'uploading',
  `storage_key` VARCHAR(255) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_upload_jobs_id` (`upload_id`),
  KEY `idx_upload_jobs_status` (`status`, `updated_at`),
  CONSTRAINT `fk_upload_jobs_admin` FOREIGN KEY (`admin_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
