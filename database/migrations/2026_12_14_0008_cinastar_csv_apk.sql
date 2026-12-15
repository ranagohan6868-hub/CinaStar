-- Migration 0008: CinaStar Rebrand, Automatic CSV Movie Import & Android APK Release Management

INSERT INTO schema_migrations (version, description)
VALUES ('2026_12_14_0008', 'CinaStar brand configuration, CSV movie import tracking, manual edit protection, and Android APK distribution')
ON DUPLICATE KEY UPDATE description = VALUES(description);

ALTER TABLE movies
  MODIFY COLUMN release_year VARCHAR(4) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS import_source ENUM('manual', 'csv') NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS manually_edited TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS csv_record_id VARCHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS movie_detail_url VARCHAR(500) NULL,
  ADD COLUMN IF NOT EXISTS metadata_verification VARCHAR(500) NULL,
  ADD COLUMN IF NOT EXISTS poster_search_links_json JSON NULL;

CREATE TABLE IF NOT EXISTS csv_import_batches (
  id VARCHAR(64) PRIMARY KEY,
  file_name VARCHAR(255) NOT NULL,
  delimiter VARCHAR(8) NOT NULL DEFAULT ',',
  total_rows INT UNSIGNED NOT NULL DEFAULT 0,
  imported_count INT UNSIGNED NOT NULL DEFAULT 0,
  updated_count INT UNSIGNED NOT NULL DEFAULT 0,
  skipped_count INT UNSIGNED NOT NULL DEFAULT 0,
  failed_count INT UNSIGNED NOT NULL DEFAULT 0,
  duplicate_mode ENUM('skip', 'update_unmodified', 'overwrite_all') NOT NULL DEFAULT 'update_unmodified',
  target_status ENUM('published', 'draft') NOT NULL DEFAULT 'published',
  failed_rows_json JSON NULL,
  imported_movie_ids_json JSON NULL,
  imported_by_email VARCHAR(191) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_csv_batches_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS apk_releases (
  id VARCHAR(64) PRIMARY KEY,
  version_name VARCHAR(32) NOT NULL,
  version_code INT UNSIGNED NOT NULL DEFAULT 1,
  file_name VARCHAR(180) NOT NULL,
  file_size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  file_size_label VARCHAR(32) NOT NULL DEFAULT '0 MB',
  sha256 CHAR(64) NOT NULL,
  min_android_version VARCHAR(64) NOT NULL DEFAULT 'Android 8.0+ (API 26)',
  release_notes VARCHAR(500) NOT NULL DEFAULT '',
  release_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  uploaded_by_email VARCHAR(191) NOT NULL,
  storage_key VARCHAR(255) NOT NULL,
  INDEX idx_apk_releases_active (is_active, release_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_download_config (
  id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1,
  app_name VARCHAR(64) NOT NULL DEFAULT 'CinaStar',
  package_id VARCHAR(120) NOT NULL DEFAULT 'studio.cinastar.app',
  min_android_version VARCHAR(64) NOT NULL DEFAULT 'Android 8.0+ (API 26)',
  official_download_url VARCHAR(500) NOT NULL DEFAULT '',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO app_download_config (id, app_name, package_id)
VALUES (1, 'CinaStar', 'studio.cinastar.app');

-- Update default branding rows when still carrying legacy defaults
UPDATE website_settings
SET site_name = 'CinaStar',
    tagline = 'Discover Movies, Web Series & Android Streaming',
    primary_color = IF(primary_color = '#89CEFF', '#F5C518', primary_color),
    secondary_color = IF(secondary_color = '#0EA5E9', '#D4AF37', secondary_color),
    contact_email = IF(contact_email = 'support@cinamax.studio', 'support@cinastar.studio', contact_email),
    footer_text = IF(footer_text = 'CinaMax Studio. All rights reserved.', 'CinaStar Studio. All rights reserved.', footer_text)
WHERE id = 1 AND site_name = 'CinaMax';

UPDATE seo_settings
SET default_title = 'CinaStar — Movies, Web Series & Official Android App',
    canonical_base_url = IF(canonical_base_url = 'https://cinamax.studio', 'https://cinastar.studio', canonical_base_url)
WHERE id = 1 AND default_title LIKE 'CinaMax%';
