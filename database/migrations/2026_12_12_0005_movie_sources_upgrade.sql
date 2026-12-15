-- CinaMax Migration 2026_12_12_0005:
-- Multi-Format & Multi-Source Video Streaming Upgrade (movie_sources, default_quality, allowed_embed_domains_json)
-- Preserves all existing movies, episodes, and video_sources records cleanly.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES
('2026_12_12_0005', 'Multi-format & multi-source movie_sources table (MP4, HLS, DASH, allowlisted embeds), movie default_quality, and admin allowed_embed_domains_json');

CREATE TABLE IF NOT EXISTS `movie_sources` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `target_type` ENUM('movie', 'episode') NOT NULL DEFAULT 'movie',
  `movie_id` BIGINT UNSIGNED DEFAULT NULL,
  `episode_id` BIGINT UNSIGNED DEFAULT NULL,
  `source_type` ENUM('upload', 'url', 'embed') NOT NULL DEFAULT 'url',
  `video_format` ENUM('mp4', 'webm', 'm3u8', 'mpd', 'mkv', 'embed') NOT NULL DEFAULT 'mp4',
  `resolution` ENUM('240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL,
  `language` VARCHAR(64) NOT NULL DEFAULT 'Original',
  `audio_quality` VARCHAR(64) NOT NULL DEFAULT 'AAC 2.0',
  `source_label` VARCHAR(120) NOT NULL DEFAULT '',
  `provider_name` VARCHAR(80) NOT NULL DEFAULT 'Primary Server',
  `stream_url` VARCHAR(700) DEFAULT NULL,
  `download_url` VARCHAR(700) DEFAULT NULL,
  `embed_url` VARCHAR(700) DEFAULT NULL,
  `storage_key` VARCHAR(255) DEFAULT NULL,
  `file_name` VARCHAR(200) DEFAULT NULL,
  `file_size` VARCHAR(32) NOT NULL DEFAULT '0 MB',
  `file_size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `watch_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `download_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `priority` INT NOT NULL DEFAULT 10,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_movie_sources_movie_prio` (`movie_id`, `is_active`, `is_default`, `priority`),
  KEY `idx_movie_sources_ep_prio` (`episode_id`, `is_active`, `is_default`, `priority`),
  CONSTRAINT `fk_movie_sources_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_movie_sources_episode` FOREIGN KEY (`episode_id`) REFERENCES `episodes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Safely copy legacy video_sources rows into movie_sources without deleting existing records
INSERT IGNORE INTO `movie_sources` (
  `id`, `target_type`, `movie_id`, `episode_id`, `source_type`, `video_format`, `resolution`,
  `language`, `audio_quality`, `source_label`, `provider_name`, `stream_url`, `download_url`,
  `storage_key`, `file_name`, `file_size`, `file_size_bytes`, `is_active`, `watch_enabled`,
  `download_enabled`, `is_default`, `priority`, `created_at`, `updated_at`
)
SELECT
  vs.`id`,
  vs.`target_type`,
  CASE WHEN vs.`target_type` = 'movie' THEN vs.`target_id` ELSE NULL END,
  CASE WHEN vs.`target_type` = 'episode' THEN vs.`target_id` ELSE NULL END,
  vs.`source_type`,
  vs.`video_format`,
  vs.`resolution`,
  vs.`language`,
  vs.`audio_quality`,
  CONCAT(vs.`resolution`, ' ', UPPER(vs.`video_format`)),
  CASE WHEN vs.`source_type` = 'upload' THEN 'CinaMax Vault' ELSE 'External CDN' END,
  vs.`external_url`,
  CASE WHEN vs.`video_format` IN ('mp4', 'webm', 'mkv') THEN vs.`external_url` ELSE NULL END,
  vs.`storage_key`,
  vs.`file_name`,
  vs.`file_size_label`,
  vs.`file_size_bytes`,
  CASE WHEN vs.`status` = 'active' THEN 1 ELSE 0 END,
  vs.`watch_enabled`,
  vs.`download_enabled`,
  0,
  10,
  vs.`created_at`,
  vs.`updated_at`
FROM `video_sources` vs
WHERE (vs.`target_type` = 'movie' AND EXISTS (SELECT 1 FROM `movies` m WHERE m.`id` = vs.`target_id`))
   OR (vs.`target_type` = 'episode' AND EXISTS (SELECT 1 FROM `episodes` e WHERE e.`id` = vs.`target_id`));

ALTER TABLE `movies`
  ADD COLUMN IF NOT EXISTS `default_quality` ENUM('auto', '240p', '360p', '480p', '720p', '1080p', '1440p', '2160p') NOT NULL DEFAULT 'auto' AFTER `subtitle_url`;

ALTER TABLE `website_settings`
  ADD COLUMN IF NOT EXISTS `allowed_embed_domains_json` JSON DEFAULT NULL AFTER `downloads_global_enabled`;
