<?php
declare(strict_types=1);

final class CatalogService
{
    public static function getPublicSiteConfig(PDO $pdo): array
    {
        $site = $pdo->query('SELECT * FROM website_settings WHERE id = 1')->fetch() ?: [];
        $seo = $pdo->query('SELECT * FROM seo_settings WHERE id = 1')->fetch() ?: [];
        $ads = $pdo->query('SELECT slot_key, slot_name, adsense_publisher_id, ad_unit_id, custom_markup, is_enabled FROM advertisement_settings ORDER BY id ASC')->fetchAll();
        $plansRaw = $pdo->query('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY price ASC')->fetchAll();
        $plans = array_values(array_filter($plansRaw, fn($p) => !array_key_exists('is_visible', $p) || (bool) $p['is_visible']));
        $offers = [];
        try {
            $offerRows = $pdo->query(
                "SELECT * FROM promotional_offers WHERE manual_status IN ('active', 'scheduled') AND starts_at <= UTC_TIMESTAMP() AND expires_at > UTC_TIMESTAMP() ORDER BY is_featured DESC, expires_at ASC"
            )->fetchAll();
            foreach ($offerRows as $o) {
                $offers[] = [
                    'id' => (string) $o['id'],
                    'slug' => (string) $o['slug'],
                    'title' => (string) $o['title'],
                    'description' => (string) ($o['description'] ?? ''),
                    'offerType' => (string) ($o['offer_type'] ?? 'limited_time'),
                    'bannerUrl' => $o['banner_path'] ?? null,
                    'applicablePlanIds' => isset($o['applicable_plan_ids_json']) && is_string($o['applicable_plan_ids_json']) ? (json_decode($o['applicable_plan_ids_json'], true) ?: []) : [],
                    'originalPriceUsd' => isset($o['original_price_usd']) && $o['original_price_usd'] !== null ? (float) $o['original_price_usd'] : null,
                    'discountType' => (string) ($o['discount_type'] ?? 'percentage'),
                    'discountValue' => (float) ($o['discount_value'] ?? 0),
                    'startsAt' => gmdate('c', strtotime((string) $o['starts_at']) ?: time()),
                    'expiresAt' => gmdate('c', strtotime((string) $o['expires_at']) ?: time()),
                    'showCountdown' => (bool) ($o['show_countdown'] ?? true),
                    'manualStatus' => (string) ($o['manual_status'] ?? 'active'),
                    'computedStatus' => 'active',
                    'isFeatured' => (bool) ($o['is_featured'] ?? false),
                    'displayPlacements' => isset($o['display_placements_json']) && is_string($o['display_placements_json']) ? (json_decode($o['display_placements_json'], true) ?: ['homepage', 'pricing', 'dashboard', 'android']) : ['homepage', 'pricing', 'dashboard', 'android'],
                    'createdByEmail' => (string) ($o['created_by_email'] ?? ''),
                    'createdAt' => (string) ($o['created_at'] ?? gmdate('c')),
                    'updatedAt' => (string) ($o['updated_at'] ?? gmdate('c')),
                ];
            }
        } catch (Throwable $e) {
            $offers = [];
        }

        return [
            'website' => [
                'siteName' => ($site['site_name'] ?? 'CinaStar') === 'CinaMax' ? 'CinaStar' : ($site['site_name'] ?? 'CinaStar'),
                'tagline' => $site['tagline'] ?? 'Discover Movies, Web Series & Android Streaming',
                'logoUrl' => $site['logo_path'] ?? null,
                'faviconUrl' => $site['favicon_path'] ?? '/favicon.svg',
                'primaryColor' => ($site['primary_color'] ?? '#F5C518') === '#89CEFF' ? '#F5C518' : ($site['primary_color'] ?? '#F5C518'),
                'secondaryColor' => ($site['secondary_color'] ?? '#D4AF37') === '#0EA5E9' ? '#D4AF37' : ($site['secondary_color'] ?? '#D4AF37'),
                'heroTitle' => $site['hero_title'] ?? 'Midnight in Mumbai',
                'heroSubtitle' => $site['hero_subtitle'] ?? '',
                'announcementEnabled' => (bool) ($site['announcement_enabled'] ?? false),
                'announcementText' => $site['announcement_text'] ?? '',
                'contactEmail' => $site['contact_email'] ?? 'support@cinastar.studio',
                'contactPhone' => $site['contact_phone'] ?? '',
                'contactAddress' => $site['contact_address'] ?? '',
                'socialLinks' => isset($site['social_links_json']) && is_string($site['social_links_json'])
                    ? (json_decode($site['social_links_json'], true) ?: [])
                    : [],
                'footerText' => $site['footer_text'] ?? 'CinaStar Studio. All rights reserved.',
                'aboutContent' => $site['about_content'] ?? '',
                'privacyContent' => $site['privacy_content'] ?? '',
                'termsContent' => $site['terms_content'] ?? '',
                'cookieContent' => $site['cookie_content'] ?? '',
                'dmcaContent' => $site['dmca_content'] ?? '',
                'maintenanceMode' => (bool) ($site['maintenance_mode'] ?? false),
                'allowedEmbedDomains' => isset($site['allowed_embed_domains_json']) && is_string($site['allowed_embed_domains_json'])
                    ? (json_decode($site['allowed_embed_domains_json'], true) ?: ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'iframe.mediadelivery.net'])
                    : ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'iframe.mediadelivery.net'],
            ],
            'seo' => [
                'siteTitle' => $seo['default_title'] ?? 'CinaStar — Movies, Web Series & Official Android App',
                'metaDescription' => $seo['meta_description'] ?? '',
                'canonicalBaseUrl' => $seo['canonical_base_url'] ?? 'https://cinastar.studio',
                'ogImageUrl' => $seo['og_image_path'] ?? null,
                'defaultQualityTier' => $seo['default_quality_tier'] ?? '4K UHD · Dolby',
                'webpQuality' => (int) ($seo['webp_quality'] ?? 86),
                'robotsAllowIndexing' => (bool) ($seo['robots_allow_indexing'] ?? true),
            ],
            'ads' => array_map(fn($row) => [
                'slotKey' => $row['slot_key'],
                'slotName' => $row['slot_name'],
                'adsensePublisherId' => $row['adsense_publisher_id'],
                'adUnitId' => $row['ad_unit_id'],
                'customMarkup' => $row['custom_markup'],
                'isEnabled' => (bool) $row['is_enabled'],
            ], $ads),
            'plans' => array_map(fn($p) => [
                'id' => (int) $p['id'],
                'slug' => $p['slug'],
                'name' => $p['name'],
                'description' => $p['description'],
                'price' => (float) $p['price'],
                'discountPercent' => (int) $p['discount_percent'],
                'durationDays' => (int) $p['duration_days'],
                'billingInterval' => $p['billing_interval'] ?? 'monthly',
                'qualityLimit' => $p['quality_limit'],
                'maxDevices' => (int) $p['max_devices'],
                'features' => is_string($p['features_json']) ? (json_decode($p['features_json'], true) ?: []) : [],
                'promoBadge' => $p['promo_badge'],
                'isFeatured' => (bool) ($p['is_featured'] ?? false),
                'isVisible' => !array_key_exists('is_visible', $p) || (bool) $p['is_visible'],
                'adFree' => !array_key_exists('ad_free', $p) || (bool) $p['ad_free'],
                'prioritySupport' => (bool) ($p['priority_support'] ?? false),
                'exclusiveContentAccess' => !array_key_exists('exclusive_content_access', $p) || (bool) $p['exclusive_content_access'],
                'isActive' => (bool) $p['is_active'],
            ], $plans),
            'offers' => $offers,
            'serverNow' => gmdate('c'),
        ];
    }

    public static function fetchCategories(PDO $pdo): array
    {
        $rows = $pdo->query(
            'SELECT c.*, (SELECT COUNT(*) FROM movies m WHERE m.category_id = c.id AND m.status <> "deleted") AS movie_count
             FROM categories c ORDER BY c.display_order ASC, c.id ASC'
        )->fetchAll();
        return array_map(fn($c) => [
            'id' => (int) $c['id'],
            'slug' => $c['slug'],
            'name' => $c['name'],
            'description' => $c['description'] ?? '',
            'displayOrder' => (int) $c['display_order'],
            'movieCount' => (int) ($c['movie_count'] ?? 0),
        ], $rows);
    }

    public static function fetchGenres(PDO $pdo): array
    {
        $rows = $pdo->query(
            'SELECT g.*, (SELECT COUNT(*) FROM movie_genres mg JOIN movies m ON m.id = mg.movie_id WHERE mg.genre_id = g.id AND m.status <> "deleted") AS movie_count
             FROM genres g ORDER BY g.name ASC'
        )->fetchAll();
        return array_map(fn($g) => [
            'id' => (int) $g['id'],
            'slug' => $g['slug'],
            'name' => $g['name'],
            'movieCount' => (int) ($g['movie_count'] ?? 0),
        ], $rows);
    }

    public static function fetchMovies(PDO $pdo, bool $includeUnpublished = false): array
    {
        $sql = 'SELECT m.*, c.slug AS category_slug, c.name AS category_name FROM movies m LEFT JOIN categories c ON c.id = m.category_id';
        if (!$includeUnpublished) {
            $sql .= ' WHERE ((m.status = "published" AND m.is_published = 1) OR (m.status = "scheduled" AND m.scheduled_at IS NOT NULL AND m.scheduled_at <= UTC_TIMESTAMP())) AND m.deleted_at IS NULL';
        }
        $sql .= ' ORDER BY m.is_featured DESC, m.id DESC';
        $movies = $pdo->query($sql)->fetchAll();

        $genreStmt = $pdo->prepare(
            'SELECT g.name FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id WHERE mg.movie_id = ?'
        );
        $castStmt = $pdo->prepare('SELECT * FROM movie_cast WHERE movie_id = ? ORDER BY display_order ASC, id ASC');
        $shotStmt = $pdo->prepare('SELECT * FROM movie_screenshots WHERE movie_id = ? ORDER BY display_order ASC, id ASC');
        $galStmt = $pdo->prepare('SELECT * FROM movie_gallery WHERE movie_id = ? ORDER BY display_order ASC, id ASC');

        $out = [];
        foreach ($movies as $m) {
            $id = (int) $m['id'];
            $genreStmt->execute([$id]);
            $genres = array_column($genreStmt->fetchAll(), 'name');

            $castStmt->execute([$id]);
            $cast = array_map(fn($c) => [
                'id' => (string) $c['id'],
                'actorName' => $c['actor_name'],
                'characterName' => $c['character_name'] ?? '',
                'roleType' => $c['role_type'] ?? 'cast',
            ], $castStmt->fetchAll());

            $shotStmt->execute([$id]);
            $shotsRaw = $shotStmt->fetchAll();
            $screenshots = array_map(fn($s) => [
                'id' => (string) $s['id'],
                'title' => $s['title'],
                'fileName' => $s['file_name'],
                'resolution' => $s['resolution'],
                'dimensions' => $s['dimensions'],
                'sizeLabel' => $s['size_label'],
                'url' => $s['image_path'],
                'alt' => $s['alt_text'],
                'caption' => $s['caption'] ?? '',
                'displayOrder' => (int) $s['display_order'],
                'mimeType' => $s['mime_type'] ?? 'image/webp',
            ], $shotsRaw);

            $galStmt->execute([$id]);
            $galleryRaw = $galStmt->fetchAll();
            $gallery = array_map(fn($g) => [
                'id' => (string) $g['id'],
                'title' => $g['title'],
                'fileName' => $g['file_name'],
                'resolution' => $g['resolution'],
                'dimensions' => $g['dimensions'],
                'sizeLabel' => $g['size_label'],
                'url' => $g['image_path'],
                'alt' => $g['alt_text'],
                'caption' => $g['caption'] ?? '',
                'displayOrder' => (int) $g['display_order'],
                'mimeType' => $g['mime_type'] ?? 'image/webp',
            ], $galleryRaw);

            $posterMeta = isset($m['poster_meta_json']) && is_string($m['poster_meta_json']) ? json_decode($m['poster_meta_json'], true) : null;
            $backdropMeta = isset($m['backdrop_meta_json']) && is_string($m['backdrop_meta_json']) ? json_decode($m['backdrop_meta_json'], true) : null;
            $thumbMeta = isset($m['thumbnail_meta_json']) && is_string($m['thumbnail_meta_json']) ? json_decode($m['thumbnail_meta_json'], true) : null;
            $tags = isset($m['tags_json']) && is_string($m['tags_json']) ? (json_decode($m['tags_json'], true) ?: []) : [];
            $status = $m['status'] ?? ((int) $m['is_published'] === 1 ? 'published' : 'draft');

            $out[] = [
                'id' => $m['slug'],
                'dbId' => $id,
                'code' => $m['code'],
                'slug' => $m['slug'],
                'title' => $m['title'],
                'originalTitle' => $m['original_title'] ?? $m['title'],
                'shortDescription' => $m['short_description'] ?? mb_substr((string) $m['synopsis'], 0, 140),
                'year' => $m['release_year'],
                'releaseDate' => $m['release_date'] ?? ($m['release_year'] . '-01-15'),
                'duration' => $m['duration'],
                'runtimeMinutes' => (int) ($m['runtime_minutes'] ?? 120),
                'ageRating' => $m['age_rating'] ?? 'PG-13',
                'languages' => $m['languages'],
                'movieLanguage' => $m['languages'],
                'subtitleLanguages' => $m['subtitle_languages'] ?? 'English',
                'countryOfOrigin' => $m['country_of_origin'] ?? '',
                'productionCompany' => $m['production_company'] ?? '',
                'categorySlug' => $m['category_slug'] ?? 'movies',
                'categoryName' => $m['category_name'] ?? 'Movies',
                'director' => $m['director'] ?? '',
                'cast' => $cast,
                'tags' => $tags,
                'rating' => (string) $m['rating'],
                'imdbRating' => (string) ($m['imdb_rating'] ?? $m['rating']),
                'tmdbId' => $m['tmdb_id'] ?? '',
                'qualityTier' => $m['quality_tier'],
                'cardBadge' => $m['card_badge'],
                'genres' => $genres ?: ['Drama'],
                'synopsis' => $m['synopsis'],
                'featured' => (bool) $m['is_featured'],
                'isTrending' => (bool) ($m['is_trending'] ?? false),
                'isRecommended' => (bool) ($m['is_recommended'] ?? false),
                'isPremium' => (bool) $m['is_premium'],
                'isPublished' => ($status === 'published' && (bool) $m['is_published']) || ($status === 'scheduled' && !empty($m['scheduled_at']) && strtotime((string) $m['scheduled_at']) <= time()),
                'status' => $status,
                'scheduledAt' => $m['scheduled_at'] ?? null,
                'videoSourceUrl' => $m['video_source_url'],
                'subtitleUrl' => $m['subtitle_url'],
                'defaultQuality' => $m['default_quality'] ?? 'auto',
                'poster' => $m['poster_path'] ? ($posterMeta ?: ['url' => $m['poster_path'], 'fileName' => basename($m['poster_path']), 'dimensions' => '600x900', 'sizeLabel' => 'WebP']) : null,
                'backdrop' => $m['backdrop_path'] ? ($backdropMeta ?: ['url' => $m['backdrop_path'], 'fileName' => basename($m['backdrop_path']), 'dimensions' => '1920x1080', 'sizeLabel' => 'WebP']) : null,
                'thumbnail' => $m['thumbnail_path'] ? ($thumbMeta ?: ['url' => $m['thumbnail_path'], 'fileName' => basename($m['thumbnail_path']), 'dimensions' => '1280x720', 'sizeLabel' => 'WebP']) : null,
                'screenshots' => $screenshots ?: $gallery,
                'gallery' => $gallery ?: $screenshots,
                'createdAt' => $m['created_at'] ?? null,
                'updatedAt' => $m['updated_at'] ?? null,
                'deletedAt' => $m['deleted_at'] ?? null,
            ];
        }
        return $out;
    }

    public static function saveMovie(PDO $pdo, array $raw, ?string $routeId = null): array
    {
        $title = Security::cleanString($raw['title'] ?? '', 180);
        if ($title === '') {
            throw new InvalidArgumentException('Movie title is required.');
        }
        $year = Security::cleanString($raw['year'] ?? '', 4);
        if ($year !== '' && !preg_match('/^\d{4}$/', $year)) {
            throw new InvalidArgumentException('Release year must be a 4-digit year or empty.');
        }

        $pdo->beginTransaction();
        try {
            $existing = null;
            $lookup = $routeId ?: ($raw['id'] ?? null);
            if ($lookup) {
                $stmt = $pdo->prepare('SELECT * FROM movies WHERE slug = ? OR id = ? LIMIT 1 FOR UPDATE');
                $stmt->execute([$lookup, is_numeric($lookup) ? (int) $lookup : -1]);
                $existing = $stmt->fetch();
            }

            $slugRaw = Security::cleanString($raw['slug'] ?? $title, 140);
            $slug = strtolower(trim(preg_replace('/[^a-z0-9]+/i', '-', $slugRaw) ?? '', '-')) ?: ('movie-' . time());
            $dupStmt = $pdo->prepare('SELECT id FROM movies WHERE slug = ? AND id <> ? LIMIT 1');
            $dupStmt->execute([$slug, $existing ? (int) $existing['id'] : 0]);
            if ($dupStmt->fetch()) {
                $slug .= '-' . bin2hex(random_bytes(2));
            }

            $status = in_array($raw['status'] ?? 'published', ['draft', 'published', 'scheduled', 'archived', 'deleted'], true)
                ? (string) $raw['status']
                : 'published';
            $isPublished = $status === 'published' ? 1 : 0;
            $scheduledAt = ($status === 'scheduled' && !empty($raw['scheduledAt']))
                ? gmdate('Y-m-d H:i:s', strtotime((string) $raw['scheduledAt']) ?: time())
                : null;

            $catSlug = Security::cleanString($raw['categorySlug'] ?? 'movies', 64);
            $catStmt = $pdo->prepare('SELECT id FROM categories WHERE slug = ? OR name = ? LIMIT 1');
            $catStmt->execute([$catSlug, $catSlug]);
            $catId = $catStmt->fetchColumn() ?: null;

            $imdb = round(max(0, min(10, (float) ($raw['imdbRating'] ?? $raw['rating'] ?? 8.0))), 1);
            $poster = $raw['poster'] ?? null;
            $backdrop = $raw['backdrop'] ?? null;
            $thumb = $raw['thumbnail'] ?? null;

            $posterPath = is_array($poster) ? ($poster['url'] ?? null) : ($existing['poster_path'] ?? null);
            $backdropPath = is_array($backdrop) ? ($backdrop['url'] ?? null) : ($existing['backdrop_path'] ?? null);
            $thumbPath = is_array($thumb) ? ($thumb['url'] ?? null) : ($existing['thumbnail_path'] ?? null);

            $quality = Security::cleanString($raw['qualityTier'] ?? '4K UHD · Dolby', 64);
            $badge = Security::cleanString($raw['cardBadge'] ?? explode(' · ', $quality)[0], 32);
            $code = Security::cleanString($raw['code'] ?? ($existing['code'] ?? ('#MV-' . random_int(1100, 9999))), 24);
            $tagsJson = json_encode(array_values(array_filter(array_map(fn($t) => Security::cleanString((string) $t, 48), $raw['tags'] ?? []))));

            if ($existing) {
                $movieId = (int) $existing['id'];
                $upd = $pdo->prepare(
                    'UPDATE movies SET slug = ?, category_id = ?, title = ?, original_title = ?, short_description = ?,
                     release_year = ?, release_date = ?, duration = ?, runtime_minutes = ?, age_rating = ?,
                     languages = ?, subtitle_languages = ?, country_of_origin = ?, production_company = ?, director = ?,
                     tags_json = ?, rating = ?, imdb_rating = ?, tmdb_id = ?, quality_tier = ?, card_badge = ?, synopsis = ?,
                     poster_path = ?, poster_meta_json = ?, backdrop_path = ?, backdrop_meta_json = ?, thumbnail_path = ?, thumbnail_meta_json = ?,
                     video_source_url = ?, subtitle_url = ?, default_quality = ?, is_featured = ?, is_trending = ?, is_recommended = ?,
                     is_premium = ?, is_published = ?, status = ?, scheduled_at = ?, deleted_at = ? WHERE id = ?'
                );
                $defaultQuality = in_array($raw['defaultQuality'] ?? 'auto', ['auto', '240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'], true)
                    ? (string) $raw['defaultQuality']
                    : 'auto';
                $upd->execute([
                    $slug,
                    $catId,
                    $title,
                    Security::cleanString($raw['originalTitle'] ?? $title, 180),
                    Security::cleanString($raw['shortDescription'] ?? '', 500),
                    $year,
                    Security::cleanString($raw['releaseDate'] ?? ($year . '-01-15'), 20),
                    Security::cleanString($raw['duration'] ?? '2h 00m', 32),
                    max(1, (int) ($raw['runtimeMinutes'] ?? 120)),
                    Security::cleanString($raw['ageRating'] ?? 'PG-13', 24),
                    Security::cleanString($raw['movieLanguage'] ?? $raw['languages'] ?? 'English', 120),
                    Security::cleanString($raw['subtitleLanguages'] ?? 'English', 180),
                    Security::cleanString($raw['countryOfOrigin'] ?? '', 120),
                    Security::cleanString($raw['productionCompany'] ?? '', 160),
                    Security::cleanString($raw['director'] ?? '', 140),
                    $tagsJson,
                    $imdb,
                    $imdb,
                    Security::cleanString($raw['tmdbId'] ?? '', 32) ?: null,
                    $quality,
                    $badge,
                    (string) ($raw['synopsis'] ?? ''),
                    $posterPath,
                    is_array($poster) ? json_encode($poster, JSON_UNESCAPED_SLASHES) : null,
                    $backdropPath,
                    is_array($backdrop) ? json_encode($backdrop, JSON_UNESCAPED_SLASHES) : null,
                    $thumbPath,
                    is_array($thumb) ? json_encode($thumb, JSON_UNESCAPED_SLASHES) : null,
                    Security::cleanString($raw['videoSourceUrl'] ?? '', 500) ?: null,
                    Security::cleanString($raw['subtitleUrl'] ?? '', 500) ?: null,
                    $defaultQuality,
                    !empty($raw['featured']) ? 1 : 0,
                    !empty($raw['isTrending']) ? 1 : 0,
                    !empty($raw['isRecommended']) ? 1 : 0,
                    !empty($raw['isPremium']) ? 1 : 0,
                    $isPublished,
                    $status,
                    $scheduledAt,
                    $status === 'deleted' ? gmdate('Y-m-d H:i:s') : null,
                    $movieId,
                ]);
            } else {
                $ins = $pdo->prepare(
                    'INSERT INTO movies (code, slug, category_id, title, original_title, short_description, release_year, release_date,
                     duration, runtime_minutes, age_rating, languages, subtitle_languages, country_of_origin, production_company, director,
                     tags_json, rating, imdb_rating, tmdb_id, quality_tier, card_badge, synopsis, poster_path, poster_meta_json,
                     backdrop_path, backdrop_meta_json, thumbnail_path, thumbnail_meta_json, video_source_url, subtitle_url,
                     is_featured, is_trending, is_recommended, is_premium, is_published, status, scheduled_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                );
                $ins->execute([
                    $code,
                    $slug,
                    $catId,
                    $title,
                    Security::cleanString($raw['originalTitle'] ?? $title, 180),
                    Security::cleanString($raw['shortDescription'] ?? '', 500),
                    $year,
                    Security::cleanString($raw['releaseDate'] ?? ($year . '-01-15'), 20),
                    Security::cleanString($raw['duration'] ?? '2h 00m', 32),
                    max(1, (int) ($raw['runtimeMinutes'] ?? 120)),
                    Security::cleanString($raw['ageRating'] ?? 'PG-13', 24),
                    Security::cleanString($raw['movieLanguage'] ?? $raw['languages'] ?? 'English', 120),
                    Security::cleanString($raw['subtitleLanguages'] ?? 'English', 180),
                    Security::cleanString($raw['countryOfOrigin'] ?? '', 120),
                    Security::cleanString($raw['productionCompany'] ?? '', 160),
                    Security::cleanString($raw['director'] ?? '', 140),
                    $tagsJson,
                    $imdb,
                    $imdb,
                    Security::cleanString($raw['tmdbId'] ?? '', 32) ?: null,
                    $quality,
                    $badge,
                    (string) ($raw['synopsis'] ?? ''),
                    $posterPath,
                    is_array($poster) ? json_encode($poster, JSON_UNESCAPED_SLASHES) : null,
                    $backdropPath,
                    is_array($backdrop) ? json_encode($backdrop, JSON_UNESCAPED_SLASHES) : null,
                    $thumbPath,
                    is_array($thumb) ? json_encode($thumb, JSON_UNESCAPED_SLASHES) : null,
                    Security::cleanString($raw['videoSourceUrl'] ?? '', 500) ?: null,
                    Security::cleanString($raw['subtitleUrl'] ?? '', 500) ?: null,
                    !empty($raw['featured']) ? 1 : 0,
                    !empty($raw['isTrending']) ? 1 : 0,
                    !empty($raw['isRecommended']) ? 1 : 0,
                    !empty($raw['isPremium']) ? 1 : 0,
                    $isPublished,
                    $status,
                    $scheduledAt,
                ]);
                $movieId = (int) $pdo->lastInsertId();
            }

            // Sync genres
            $pdo->prepare('DELETE FROM movie_genres WHERE movie_id = ?')->execute([$movieId]);
            $genreIns = $pdo->prepare('INSERT IGNORE INTO movie_genres (movie_id, genre_id) VALUES (?, ?)');
            $findGenre = $pdo->prepare('SELECT id FROM genres WHERE name = ? OR slug = ? LIMIT 1');
            $createGenre = $pdo->prepare('INSERT IGNORE INTO genres (slug, name) VALUES (?, ?)');
            foreach ($raw['genres'] ?? ['Drama'] as $gName) {
                $gn = Security::cleanString((string) $gName, 64);
                if ($gn === '') continue;
                $gSlug = strtolower(trim(preg_replace('/[^a-z0-9]+/i', '-', $gn) ?? '', '-'));
                $findGenre->execute([$gn, $gSlug]);
                $gid = $findGenre->fetchColumn();
                if (!$gid) {
                    $createGenre->execute([$gSlug, $gn]);
                    $gid = (int) $pdo->lastInsertId();
                }
                if ($gid) $genreIns->execute([$movieId, (int) $gid]);
            }

            // Sync cast
            if (isset($raw['cast']) && is_array($raw['cast'])) {
                $pdo->prepare('DELETE FROM movie_cast WHERE movie_id = ?')->execute([$movieId]);
                $castIns = $pdo->prepare('INSERT INTO movie_cast (movie_id, actor_name, character_name, role_type, display_order) VALUES (?, ?, ?, ?, ?)');
                foreach (array_values($raw['cast']) as $idx => $c) {
                    $actor = Security::cleanString((string) ($c['actorName'] ?? ''), 140);
                    if ($actor === '') continue;
                    $castIns->execute([
                        $movieId,
                        $actor,
                        Security::cleanString((string) ($c['characterName'] ?? ''), 140) ?: null,
                        in_array($c['roleType'] ?? 'cast', ['cast', 'director', 'writer', 'producer'], true) ? $c['roleType'] : 'cast',
                        $idx + 1,
                    ]);
                }
            }

            // Sync screenshots & gallery
            $shots = $raw['screenshots'] ?? $raw['gallery'] ?? null;
            if (is_array($shots)) {
                self::syncMovieMediaRows($pdo, $movieId, 'movie_screenshots', $shots);
            }
            $gal = $raw['gallery'] ?? $raw['screenshots'] ?? null;
            if (is_array($gal)) {
                self::syncMovieMediaRows($pdo, $movieId, 'movie_gallery', $gal);
            }

            $pdo->commit();
            return ['movieId' => $movieId, 'slug' => $slug];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    public static function syncMovieMediaRows(PDO $pdo, int $movieId, string $table, array $items): void
    {
        if (!in_array($table, ['movie_screenshots', 'movie_gallery'], true)) return;
        $pdo->prepare("DELETE FROM {$table} WHERE movie_id = ?")->execute([$movieId]);
        $stmt = $pdo->prepare(
            "INSERT INTO {$table} (movie_id, title, file_name, image_path, alt_text, caption, resolution, dimensions, size_label, mime_type, display_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        );
        foreach (array_values($items) as $idx => $it) {
            $url = Security::cleanString((string) ($it['url'] ?? ''), 255);
            if ($url === '') continue;
            $stmt->execute([
                $movieId,
                Security::cleanString((string) ($it['title'] ?? ('Frame ' . ($idx + 1))), 140),
                Security::cleanString((string) ($it['fileName'] ?? basename($url)), 180),
                $url,
                Security::cleanString((string) ($it['alt'] ?? ''), 255),
                Security::cleanString((string) ($it['caption'] ?? ''), 255) ?: null,
                Security::cleanString((string) ($it['resolution'] ?? '1080p'), 24),
                Security::cleanString((string) ($it['dimensions'] ?? '1920x1080'), 32),
                Security::cleanString((string) ($it['sizeLabel'] ?? '320 KB'), 32),
                Security::cleanString((string) ($it['mimeType'] ?? 'image/webp'), 64),
                $idx + 1,
            ]);
        }
    }

    public static function fetchSeries(PDO $pdo, bool $includeUnpublished = false): array
    {
        $sql = 'SELECT * FROM series';
        if (!$includeUnpublished) {
            $sql .= ' WHERE is_published = 1';
        }
        $sql .= ' ORDER BY is_featured DESC, id DESC';
        $seriesList = $pdo->query($sql)->fetchAll();

        $genreStmt = $pdo->prepare('SELECT g.name FROM series_genres sg JOIN genres g ON g.id = sg.genre_id WHERE sg.series_id = ?');
        $seasonStmt = $pdo->prepare('SELECT * FROM seasons WHERE series_id = ? ORDER BY season_number DESC');
        $epStmt = $pdo->prepare('SELECT * FROM episodes WHERE season_id = ? ORDER BY episode_number ASC');

        $out = [];
        foreach ($seriesList as $s) {
            $id = (int) $s['id'];
            $genreStmt->execute([$id]);
            $genres = array_column($genreStmt->fetchAll(), 'name');

            $seasonStmt->execute([$id]);
            $seasonsRaw = $seasonStmt->fetchAll();
            $seasons = [];
            $totalEps = 0;

            foreach ($seasonsRaw as $se) {
                $epStmt->execute([$se['id']]);
                $eps = $epStmt->fetchAll();
                $totalEps += count($eps);
                $seasons[] = [
                    'id' => 'season-' . $se['id'],
                    'dbId' => (int) $se['id'],
                    'seasonNumber' => (int) $se['season_number'],
                    'label' => $se['label'],
                    'spotlightKicker' => $se['spotlight_kicker'] ?? '',
                    'spotlightTitle' => $se['spotlight_title'] ?? '',
                    'spotlightDescription' => $se['spotlight_description'] ?? '',
                    'promoBanner' => $se['promo_banner_path'] ? ['url' => $se['promo_banner_path'], 'fileName' => basename($se['promo_banner_path']), 'dimensions' => '1920x1080', 'sizeLabel' => 'WebP'] : null,
                    'episodes' => array_map(fn($ep) => [
                        'id' => 'ep-' . $ep['id'],
                        'dbId' => (int) $ep['id'],
                        'code' => $ep['code'],
                        'episodeNumber' => (int) $ep['episode_number'],
                        'title' => $ep['title'],
                        'duration' => $ep['duration'],
                        'synopsis' => $ep['synopsis'],
                        'videoSourceUrl' => $ep['video_source_url'],
                        'subtitleUrl' => $ep['subtitle_url'],
                        'thumbnail' => $ep['thumbnail_path'] ? ['url' => $ep['thumbnail_path'], 'fileName' => basename($ep['thumbnail_path']), 'dimensions' => '1280x720', 'sizeLabel' => 'WebP'] : null,
                    ], $eps),
                ];
            }

            $out[] = [
                'id' => $s['slug'],
                'dbId' => $id,
                'code' => $s['code'],
                'slug' => $s['slug'],
                'title' => $s['title'],
                'year' => $s['release_year'],
                'rating' => (string) $s['rating'],
                'qualityTier' => $s['quality_tier'],
                'cardBadge' => $s['card_badge'],
                'genres' => $genres ?: ['Mystery'],
                'synopsis' => $s['synopsis'],
                'totalSeasonsLabel' => count($seasons) . ' Season' . (count($seasons) === 1 ? '' : 's') . ' · ' . $totalEps . ' Episodes',
                'isFeatured' => (bool) $s['is_featured'],
                'isPremium' => (bool) $s['is_premium'],
                'isPublished' => (bool) $s['is_published'],
                'poster' => $s['poster_path'] ? ['url' => $s['poster_path'], 'fileName' => basename($s['poster_path']), 'dimensions' => '600x900', 'sizeLabel' => 'WebP'] : null,
                'backdrop' => $s['backdrop_path'] ? ['url' => $s['backdrop_path'], 'fileName' => basename($s['backdrop_path']), 'dimensions' => '1920x1080', 'sizeLabel' => 'WebP'] : null,
                'seasons' => $seasons,
            ];
        }
        return $out;
    }
}
