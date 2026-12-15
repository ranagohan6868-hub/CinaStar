-- CinaMax Migration: 2026_12_10_0002 — Admin Movie Management & Image Storage
-- Safe to run against an existing MySQL 8+ / MariaDB 10.6+ `cinamax` or `cinevault_db` database.
-- All statements use IF NOT EXISTS or conditional column checks to preserve existing records.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- Select your active database before running in phpMyAdmin (cinamax or cinevault_db):
-- USE `cinamax`;
-- USE `cinevault_db`;

INSERT IGNORE INTO `categories` (`slug`, `name`, `description`, `display_order`) VALUES
('movies', 'Movies', 'Feature films and original cinema releases', 1),
('web-series', 'Web Series', 'Episodic thrillers, mysteries, and drama series', 2),
('anime', 'Anime', 'Curated animated features and episodic series', 3),
('documentary', 'Documentary', 'Feature documentaries and investigative cinema', 4);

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

-- Extend `movies` with full metadata, classification flags, media metadata, and soft delete support
ALTER TABLE `movies`
  ADD COLUMN IF NOT EXISTS `original_title` VARCHAR(180) DEFAULT NULL AFTER `title`,
  ADD COLUMN IF NOT EXISTS `short_description` VARCHAR(500) DEFAULT NULL AFTER `original_title`,
  ADD COLUMN IF NOT EXISTS `release_date` DATE DEFAULT NULL AFTER `release_year`,
  ADD COLUMN IF NOT EXISTS `runtime_minutes` INT UNSIGNED DEFAULT 120 AFTER `duration`,
  ADD COLUMN IF NOT EXISTS `age_rating` VARCHAR(24) NOT NULL DEFAULT 'PG-13' AFTER `runtime_minutes`,
  ADD COLUMN IF NOT EXISTS `subtitle_languages` VARCHAR(180) DEFAULT 'English' AFTER `languages`,
  ADD COLUMN IF NOT EXISTS `country_of_origin` VARCHAR(120) DEFAULT NULL AFTER `subtitle_languages`,
  ADD COLUMN IF NOT EXISTS `production_company` VARCHAR(160) DEFAULT NULL AFTER `country_of_origin`,
  ADD COLUMN IF NOT EXISTS `director` VARCHAR(140) DEFAULT NULL AFTER `production_company`,
  ADD COLUMN IF NOT EXISTS `tags_json` JSON DEFAULT NULL AFTER `director`,
  ADD COLUMN IF NOT EXISTS `imdb_rating` DECIMAL(3,1) NOT NULL DEFAULT 8.0 AFTER `rating`,
  ADD COLUMN IF NOT EXISTS `tmdb_id` VARCHAR(32) DEFAULT NULL AFTER `imdb_rating`,
  ADD COLUMN IF NOT EXISTS `poster_meta_json` JSON DEFAULT NULL AFTER `poster_path`,
  ADD COLUMN IF NOT EXISTS `backdrop_meta_json` JSON DEFAULT NULL AFTER `backdrop_path`,
  ADD COLUMN IF NOT EXISTS `thumbnail_meta_json` JSON DEFAULT NULL AFTER `thumbnail_path`,
  ADD COLUMN IF NOT EXISTS `is_trending` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_featured`,
  ADD COLUMN IF NOT EXISTS `is_recommended` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_trending`,
  ADD COLUMN IF NOT EXISTS `status` ENUM('draft', 'published', 'archived', 'deleted') NOT NULL DEFAULT 'published' AFTER `is_published`,
  ADD COLUMN IF NOT EXISTS `deleted_at` DATETIME DEFAULT NULL AFTER `status`;

UPDATE `movies`
SET `imdb_rating` = `rating`,
    `status` = CASE WHEN `is_published` = 1 THEN 'published' ELSE 'draft' END
WHERE `deleted_at` IS NULL;

-- Create `movie_cast` table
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

-- Create `movie_screenshots` table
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

-- Extend `movie_gallery` with caption & mime_type
ALTER TABLE `movie_gallery`
  ADD COLUMN IF NOT EXISTS `caption` VARCHAR(255) DEFAULT NULL AFTER `alt_text`,
  ADD COLUMN IF NOT EXISTS `mime_type` VARCHAR(64) NOT NULL DEFAULT 'image/webp' AFTER `size_label`;

INSERT IGNORE INTO `schema_migrations` (`version`, `description`) VALUES
('2026_12_10_0002', 'Admin Movie Management & Image Storage: extended movie metadata, movie_cast, movie_screenshots, movie_gallery captions');
