<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/env.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../backend/Security.php';
require_once __DIR__ . '/../backend/AuthService.php';
require_once __DIR__ . '/../backend/WalletService.php';
require_once __DIR__ . '/../backend/BinancePayService.php';
require_once __DIR__ . '/../backend/CatalogService.php';
require_once __DIR__ . '/../backend/SeoGenerator.php';
require_once __DIR__ . '/../backend/StorageService.php';

try {
    $pdo = cinamax_db();
} catch (Throwable $e) {
    Security::json(['error' => $e->getMessage()], 503);
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$routeParam = (string) ($_GET['route'] ?? '/');
$path = '/' . trim($routeParam, '/');
if ($path === '/') {
    $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    if (str_starts_with($uriPath, '/api/v1')) {
        $path = '/' . trim(substr($uriPath, 7), '/');
    } elseif (str_starts_with($uriPath, '/api')) {
        $path = '/' . trim(substr($uriPath, 4), '/');
    }
} elseif (str_starts_with($path, '/v1/')) {
    $path = substr($path, 3);
} elseif ($path === '/v1') {
    $path = '/';
}

if ($method === 'OPTIONS') {
    Security::sendHeaders();
    http_response_code(204);
    exit;
}

Security::verifyMutationOrigin();

// Dynamic SEO routes
if ($method === 'GET' && $path === '/robots.txt') {
    SeoGenerator::outputRobotsTxt($pdo);
}
if ($method === 'GET' && $path === '/sitemap.xml') {
    SeoGenerator::outputSitemapXml($pdo);
}

// Health check (Multi-Hosting & Storage Diagnostics)
if ($method === 'GET' && $path === '/health') {
    $settings = StorageService::getSettings($pdo);
    $localDir = $settings['resolvedLocalPath'];
    @mkdir($localDir, 0750, true);
    Security::json([
        'ok' => true,
        'engine' => 'php-mysql',
        'environment' => $settings['appEnvironment'],
        'hostingProfile' => $settings['detectedHostingProfile'],
        'storageProvider' => $settings['activeProvider'],
        'storageWritable' => is_dir($localDir) && is_writable($localDir),
        'utc' => gmdate('c'),
    ]);
}

// Maintenance Status Endpoint & HTTP 503 Guard for Public Routes
if ($method === 'GET' && $path === '/maintenance/status') {
    $maint = ['enabled' => false, 'message' => '', 'estimatedEndAt' => null, 'retryAfterSeconds' => 300];
    try {
        $row = $pdo->query('SELECT enabled, message, estimated_end_at, retry_after_seconds FROM maintenance_settings WHERE id = 1')->fetch();
        if ($row) {
            $maint = [
                'enabled' => (bool) $row['enabled'],
                'message' => (string) $row['message'],
                'estimatedEndAt' => $row['estimated_end_at'],
                'retryAfterSeconds' => (int) ($row['retry_after_seconds'] ?: 300),
            ];
        }
    } catch (Throwable $e) {
        // pre-migration safe fallback
    }
    Security::json(['maintenance' => $maint]);
}

$maintExempt = str_starts_with($path, '/auth/')
    || str_starts_with($path, '/admin/')
    || str_starts_with($path, '/bootstrap/')
    || in_array($path, ['/health', '/maintenance/status', '/site/public', '/robots.txt', '/sitemap.xml'], true);
if (!$maintExempt) {
    try {
        $mRow = $pdo->query('SELECT enabled, message, estimated_end_at, retry_after_seconds FROM maintenance_settings WHERE id = 1')->fetch();
        if ($mRow && !empty($mRow['enabled'])) {
            $u = AuthService::getAuthenticatedUser($pdo);
            if (!$u || !in_array($u['role'], ['super_admin', 'admin', 'moderator', 'support_agent'], true)) {
                $retry = max(30, (int) ($mRow['retry_after_seconds'] ?: 300));
                header('Retry-After: ' . $retry);
                Security::json([
                    'error' => $mRow['message'] ?: 'Platform is currently undergoing scheduled maintenance.',
                    'code' => 'MAINTENANCE_MODE',
                    'maintenance' => [
                        'enabled' => true,
                        'message' => $mRow['message'],
                        'estimatedEndAt' => $mRow['estimated_end_at'],
                        'retryAfterSeconds' => $retry,
                    ],
                ], 503);
            }
        }
    } catch (Throwable $e) {
        // ignore if maintenance_settings table is not yet migrated
    }
}

// Bootstrap status & First-Run Admin Setup (ranagohan0@gmail.com)
if ($method === 'GET' && $path === '/bootstrap/admin-status') {
    Security::json(AuthService::bootstrapStatus($pdo));
}
if ($method === 'POST' && $path === '/bootstrap/admin-setup') {
    Security::json(AuthService::setupInitialAdmin($pdo, Security::getJsonBody()), 201);
}

// Public site configuration + catalog + Android App release metadata
if ($method === 'GET' && $path === '/site/public') {
    Security::json(CatalogService::getPublicSiteConfig($pdo));
}
if ($method === 'GET' && $path === '/offers/active') {
    $cfg = CatalogService::getPublicSiteConfig($pdo);
    $placement = Security::cleanString($_GET['placement'] ?? '', 32);
    $offers = $cfg['offers'] ?? [];
    if ($placement !== '') {
        $offers = array_values(array_filter($offers, fn($o) => empty($o['displayPlacements']) || in_array($placement, $o['displayPlacements'], true)));
    }
    Security::json([
        'offers' => $offers,
        'plans' => $cfg['plans'],
        'serverNow' => $cfg['serverNow'] ?? gmdate('c'),
    ]);
}
if ($method === 'POST' && $path === '/subscriptions/quote') {
    $body = Security::getJsonBody();
    $planId = (int) ($body['planId'] ?? 0);
    $planStmt = $pdo->prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1 LIMIT 1');
    $planStmt->execute([$planId]);
    $plan = $planStmt->fetch();
    if (!$plan) {
        Security::json(['error' => 'Selected subscription plan is unavailable.'], 404);
    }
    $orig = round((float) $plan['price'], 2);
    $baseDiscPct = max(0, min(95, (int) $plan['discount_percent']));
    $afterPlan = round($orig * (1 - $baseDiscPct / 100), 2);
    $planDiscUsd = round($orig - $afterPlan, 2);
    $running = $afterPlan;
    $appliedOffer = null;
    $offerDisc = 0.0;
    $offerErr = null;
    $offerId = Security::cleanString((string) ($body['offerId'] ?? ''), 64);
    if ($offerId !== '') {
        try {
            $oStmt = $pdo->prepare("SELECT * FROM promotional_offers WHERE id = ? AND manual_status IN ('active','scheduled') AND starts_at <= UTC_TIMESTAMP() AND expires_at > UTC_TIMESTAMP() LIMIT 1");
            $oStmt->execute([$offerId]);
            $oRow = $oStmt->fetch();
            if ($oRow) {
                $val = (float) $oRow['discount_value'];
                if ($oRow['discount_type'] === 'fixed') {
                    $offerDisc = round(min($running, $val), 2);
                } elseif ($oRow['discount_type'] === 'final_price') {
                    $offerDisc = round(max(0.0, $running - $val), 2);
                } else {
                    $offerDisc = round($running * (min(95.0, max(0.0, $val)) / 100), 2);
                }
                $running = max(0.0, round($running - $offerDisc, 2));
                $appliedOffer = [
                    'id' => (string) $oRow['id'],
                    'title' => (string) $oRow['title'],
                    'offerType' => (string) $oRow['offer_type'],
                    'discountType' => (string) $oRow['discount_type'],
                    'discountValue' => $val,
                    'expiresAt' => gmdate('c', strtotime((string) $oRow['expires_at']) ?: time()),
                ];
            } else {
                $offerErr = 'Promotional offer is unavailable or expired.';
            }
        } catch (Throwable $e) {
            $offerErr = 'Promotional offer lookup unavailable.';
        }
    }
    $appliedCoupon = null;
    $couponDisc = 0.0;
    $couponErr = null;
    $code = strtoupper(Security::cleanString((string) ($body['couponCode'] ?? ''), 48));
    if ($code !== '') {
        try {
            $cStmt = $pdo->prepare('SELECT * FROM promo_coupons WHERE code = ? AND is_active = 1 LIMIT 1');
            $cStmt->execute([$code]);
            $cRow = $cStmt->fetch();
            if (!$cRow) {
                $couponErr = 'Invalid promo coupon code.';
            } elseif (!empty($cRow['expires_at']) && strtotime((string) $cRow['expires_at']) <= time()) {
                $couponErr = 'Promo coupon has expired.';
            } elseif (!empty($cRow['max_uses_total']) && (int) $cRow['used_count'] >= (int) $cRow['max_uses_total']) {
                $couponErr = 'Coupon usage limit reached.';
            } elseif ($running < (float) $cRow['min_purchase_usd']) {
                $couponErr = sprintf('Minimum order $%.2f USD required for this coupon.', (float) $cRow['min_purchase_usd']);
            } else {
                $cVal = (float) $cRow['discount_value'];
                $couponDisc = $cRow['discount_type'] === 'fixed' ? round(min($running, $cVal), 2) : round($running * (min(95.0, max(0.0, $cVal)) / 100), 2);
                $running = max(0.5, round($running - $couponDisc, 2));
                $appliedCoupon = [
                    'id' => (string) $cRow['id'],
                    'code' => (string) $cRow['code'],
                    'discountType' => (string) $cRow['discount_type'],
                    'discountValue' => $cVal,
                ];
            }
        } catch (Throwable $e) {
            $couponErr = 'Coupon validation unavailable.';
        }
    }
    Security::json([
        'quote' => [
            'planId' => (int) $plan['id'],
            'planName' => (string) $plan['name'],
            'originalPriceUsd' => $orig,
            'planBaselineDiscountUsd' => $planDiscUsd,
            'subtotalAfterPlanUsd' => $afterPlan,
            'appliedOffer' => $appliedOffer,
            'offerDiscountUsd' => $offerDisc,
            'appliedCoupon' => $appliedCoupon,
            'couponDiscountUsd' => $couponDisc,
            'couponError' => $couponErr,
            'offerError' => $offerErr,
            'totalDiscountUsd' => round($planDiscUsd + $offerDisc + $couponDisc, 2),
            'finalPriceUsd' => max(0.5, round($running, 2)),
            'serverNow' => gmdate('c'),
        ],
    ]);
}
if ($method === 'GET' && $path === '/app/latest') {
    $cfg = ['appName' => 'CinaStar', 'packageId' => 'studio.cinastar.app', 'minAndroidVersion' => 'Android 8.0+ (API 26)', 'officialDownloadUrl' => ''];
    $latest = null;
    try {
        $row = $pdo->query('SELECT app_name, package_id, min_android_version, official_download_url FROM app_download_config WHERE id = 1')->fetch();
        if ($row) {
            $cfg = [
                'appName' => (string) $row['app_name'],
                'packageId' => (string) $row['package_id'],
                'minAndroidVersion' => (string) $row['min_android_version'],
                'officialDownloadUrl' => (string) $row['official_download_url'],
            ];
        }
        $rel = $pdo->query('SELECT * FROM apk_releases WHERE is_active = 1 ORDER BY release_date DESC LIMIT 1')->fetch();
        if ($rel) {
            $apkFile = __DIR__ . '/../storage/apk_releases/' . basename((string) $rel['storage_key']);
            if (is_file($apkFile)) {
                $latest = [
                    'id' => $rel['id'],
                    'versionName' => $rel['version_name'],
                    'versionCode' => (int) $rel['version_code'],
                    'fileName' => $rel['file_name'],
                    'fileSizeBytes' => (int) $rel['file_size_bytes'],
                    'fileSizeLabel' => $rel['file_size_label'],
                    'sha256' => $rel['sha256'],
                    'minAndroidVersion' => $rel['min_android_version'],
                    'releaseNotes' => $rel['release_notes'],
                    'releaseDate' => $rel['release_date'],
                    'isActive' => true,
                    'uploadedByEmail' => $rel['uploaded_by_email'],
                ];
            }
        }
    } catch (Throwable $e) {
        // pre-migration safe fallback
    }
    Security::json([
        'appInfo' => array_merge($cfg, [
            'apkAvailable' => $latest !== null,
            'downloadEndpoint' => '/api/app/apk/download',
            'latestRelease' => $latest,
            'mobileWebUrl' => '/app',
        ]),
    ]);
}
if ($method === 'GET' && $path === '/app/apk/download') {
    try {
        $rel = $pdo->query('SELECT file_name, storage_key FROM apk_releases WHERE is_active = 1 ORDER BY release_date DESC LIMIT 1')->fetch();
        if ($rel) {
            $apkFile = __DIR__ . '/../storage/apk_releases/' . basename((string) $rel['storage_key']);
            if (is_file($apkFile)) {
                header('Content-Type: application/vnd.android.package-archive');
                header('Content-Disposition: attachment; filename="' . preg_replace('/[^A-Za-z0-9._-]/', '_', (string) $rel['file_name']) . '"');
                header('Content-Length: ' . filesize($apkFile));
                readfile($apkFile);
                exit;
            }
        }
    } catch (Throwable $e) {
        // fall through to 404
    }
    Security::json(['error' => 'No signed CinaStar Android APK binary is currently uploaded.'], 404);
}
if ($method === 'GET' && $path === '/catalog') {
    $q = strtolower(Security::cleanString($_GET['q'] ?? '', 100));
    $catFilter = Security::cleanString($_GET['category'] ?? '', 64);

    $movies = CatalogService::fetchMovies($pdo, false);
    $series = CatalogService::fetchSeries($pdo, false);

    if ($q !== '') {
        $movies = array_values(array_filter($movies, function ($m) use ($q) {
            if (str_contains(strtolower($m['title']), $q) || str_contains((string) $m['year'], $q)) {
                return true;
            }
            foreach ($m['genres'] as $g) {
                if (str_contains(strtolower((string) $g), $q)) {
                    return true;
                }
            }
            return false;
        }));
        $series = array_values(array_filter($series, function ($s) use ($q) {
            if (str_contains(strtolower($s['title']), $q) || str_contains((string) $s['year'], $q)) {
                return true;
            }
            foreach ($s['genres'] as $g) {
                if (str_contains(strtolower((string) $g), $q)) {
                    return true;
                }
            }
            return false;
        }));
    }

    if ($catFilter !== '' && $catFilter !== 'All') {
        $movies = array_values(array_filter($movies, fn($m) =>
            in_array($catFilter, $m['genres'], true)
            || ($m['categorySlug'] ?? '') === $catFilter
            || ($m['categoryName'] ?? '') === $catFilter
        ));
        $series = array_values(array_filter($series, fn($s) => in_array($catFilter, $s['genres'], true)));
    }

    Security::json([
        'movies' => $movies,
        'series' => $series,
        'categories' => CatalogService::fetchCategories($pdo),
        'genres' => CatalogService::fetchGenres($pdo),
    ]);
}

if ($method === 'GET' && preg_match('#^/movies/([^/]+)$#', $path, $m)) {
    $needle = urldecode($m[1]);
    $user = AuthService::getAuthenticatedUser($pdo);
    $isStaff = $user && in_array($user['role'], ['super_admin', 'admin', 'moderator'], true);
    $all = CatalogService::fetchMovies($pdo, $isStaff);
    foreach ($all as $item) {
        if ($item['slug'] === $needle || $item['id'] === $needle || (string) ($item['dbId'] ?? '') === $needle) {
            Security::json(['movie' => $item]);
        }
    }
    Security::json(['error' => 'Movie not found or unavailable.'], 404);
}

// Protected playback stream authorization (Multi-Source & Fallback Ready)
if ($method === 'POST' && $path === '/catalog/stream') {
    require_once __DIR__ . '/../backend/MediaAccessService.php';
    $body = Security::getJsonBody();
    $targetType = ($body['targetType'] ?? 'movie') === 'series' ? 'series' : 'movie';
    $slug = Security::cleanString($body['slug'] ?? $body['targetId'] ?? '', 140);
    $episodeCode = !empty($body['episodeCode']) ? Security::cleanString((string) $body['episodeCode'], 32) : null;
    $reqResolution = !empty($body['resolution']) ? Security::cleanString((string) $body['resolution'], 16) : null;
    $reqSourceId = !empty($body['sourceId']) ? Security::cleanString((string) $body['sourceId'], 80) : null;
    $user = AuthService::getAuthenticatedUser($pdo);

    $access = MediaAccessService::resolveTargetAccess($pdo, $user, $targetType, $slug, $episodeCode);
    if (!$access) {
        Security::json(['error' => 'Title unavailable'], 404);
    }

    $chosen = null;
    if ($reqSourceId) {
        foreach ($access['resolutions'] as $r) {
            if ($r['sourceId'] === $reqSourceId) {
                $chosen = $r;
                break;
            }
        }
    } elseif ($reqResolution) {
        foreach ($access['resolutions'] as $r) {
            if ($r['resolution'] === $reqResolution && $r['watchAllowed']) {
                $chosen = $r;
                break;
            }
        }
        if (!$chosen) {
            foreach ($access['resolutions'] as $r) {
                if ($r['resolution'] === $reqResolution) {
                    $chosen = $r;
                    break;
                }
            }
        }
    }

    if ($chosen && !$chosen['watchAllowed']) {
        Security::json([
            'error' => $chosen['lockReason'] ?? ('Upgrade to CinaStar Premium to stream in ' . $chosen['resolution'] . '.'),
            'code' => ($chosen['sourceType'] === 'embed' && !$chosen['embedAllowed']) ? 'EMBED_NOT_ALLOWED' : 'PREMIUM_REQUIRED',
            'access' => $access,
        ], 403);
    }

    $allowedList = array_values(array_filter($access['resolutions'], fn($r) => !empty($r['watchAllowed'])));
    if (!$chosen && count($access['resolutions']) > 0) {
        if (count($allowedList) === 0) {
            Security::json([
                'error' => 'Sign in or upgrade to CinaStar Premium to unlock playback for ' . $access['title'] . '.',
                'code' => 'PREMIUM_REQUIRED',
                'access' => $access,
            ], 403);
        }
        $defQ = $access['defaultQuality'] ?? 'auto';
        if ($defQ !== 'auto') {
            foreach ($allowedList as $r) {
                if ($r['resolution'] === $defQ) {
                    $chosen = $r;
                    break;
                }
            }
        }
        if (!$chosen) {
            $chosen = $allowedList[0];
        }
    }

    // Build fallback list from movie_sources / video_sources
    $rawMap = [];
    try {
        if ($targetType === 'movie') {
            $mStmt = $pdo->prepare('SELECT id, video_source_url FROM movies WHERE slug = ? LIMIT 1');
            $mStmt->execute([$access['targetId']]);
            $mRow = $mStmt->fetch();
            $tid = $mRow ? (int) $mRow['id'] : 0;
            $legacyUrl = $mRow['video_source_url'] ?? null;
            $sRows = $pdo->prepare('SELECT * FROM movie_sources WHERE movie_id = ? AND is_active = 1');
            $sRows->execute([$tid]);
        } else {
            $eStmt = $pdo->prepare('SELECT e.id, e.video_source_url FROM episodes e JOIN seasons s ON s.id = e.season_id JOIN series sr ON sr.id = s.series_id WHERE sr.slug = ? AND (? IS NULL OR e.code = ?) LIMIT 1');
            $eStmt->execute([$access['targetId'], $episodeCode, $episodeCode]);
            $eRow = $eStmt->fetch();
            $tid = $eRow ? (int) $eRow['id'] : 0;
            $legacyUrl = $eRow['video_source_url'] ?? null;
            $sRows = $pdo->prepare('SELECT * FROM movie_sources WHERE episode_id = ? AND is_active = 1');
            $sRows->execute([$tid]);
        }
        foreach ($sRows->fetchAll() as $sr) {
            $rawMap[(string) $sr['id']] = $sr;
        }
    } catch (Throwable $e) {
        $legacyUrl = null;
    }

    $fallbacks = [];
    foreach ($allowedList as $r) {
        $raw = $rawMap[$r['sourceId']] ?? null;
        if (!$raw) continue;
        $sUrl = $raw['stream_url'] ?? $raw['external_url'] ?? null;
        $eUrl = $raw['embed_url'] ?? ($r['sourceType'] === 'embed' ? $sUrl : null);
        if ($r['sourceType'] === 'upload' && (!empty($raw['storage_key']) || !empty($raw['s3_key']) || str_starts_with((string) $sUrl, '/uploads/'))) {
            $streamToken = MediaAccessService::signToken([
                'kind' => 'stream',
                'userId' => $user ? (int) $user['id'] : null,
                'targetType' => $targetType,
                'targetId' => $access['targetId'],
                'episodeCode' => $episodeCode,
                'resolution' => $r['resolution'],
                'sourceId' => $r['sourceId'],
            ]);
            $sUrl = '/api/media/stream/' . rawurlencode($streamToken);
        }
        $fallbacks[] = [
            'sourceId' => $r['sourceId'],
            'resolution' => $r['resolution'],
            'sourceType' => $r['sourceType'],
            'sourceCategory' => $r['sourceCategory'],
            'videoFormat' => $r['videoFormat'],
            'mimeType' => $r['mimeType'],
            'sourceLabel' => $r['sourceLabel'],
            'providerName' => $r['providerName'],
            'language' => $r['language'],
            'audioQuality' => $r['audioQuality'],
            'streamUrl' => $r['sourceType'] === 'embed' ? null : $sUrl,
            'embedUrl' => $r['sourceType'] === 'embed' ? $eUrl : null,
            'isDefault' => $r['isDefault'],
            'priority' => $r['priority'],
        ];
    }

    $active = $fallbacks[0] ?? null;
    if ($chosen) {
        foreach ($fallbacks as $fb) {
            if ($fb['sourceId'] === $chosen['sourceId']) {
                $active = $fb;
                break;
            }
        }
    }
    $streamUrl = $active['streamUrl'] ?? ($legacyUrl ?? null);
    $embedUrl = $active['embedUrl'] ?? null;

    Security::json([
        'authorized' => true,
        'isPremium' => $chosen ? ($chosen['watchAccessRule'] === 'premium') : false,
        'title' => $access['title'],
        'resolution' => $active['resolution'] ?? ($chosen['resolution'] ?? null),
        'sourceId' => $active['sourceId'] ?? ($chosen['sourceId'] ?? null),
        'sourceType' => $active['sourceType'] ?? ($chosen['sourceType'] ?? 'url'),
        'sourceCategory' => $active['sourceCategory'] ?? ($chosen['sourceCategory'] ?? 'mp4'),
        'videoFormat' => $active['videoFormat'] ?? ($chosen['videoFormat'] ?? 'mp4'),
        'mimeType' => $active['mimeType'] ?? ($chosen['mimeType'] ?? 'video/mp4'),
        'streamUrl' => $streamUrl,
        'videoSourceUrl' => $streamUrl ?: $embedUrl,
        'embedUrl' => $embedUrl,
        'fallbackSources' => $fallbacks,
        'defaultQuality' => $access['defaultQuality'] ?? 'auto',
        'access' => $access,
    ]);
}

// Protected download authorization
if ($method === 'POST' && $path === '/catalog/download') {
    require_once __DIR__ . '/../backend/MediaAccessService.php';
    $body = Security::getJsonBody();
    $targetType = ($body['targetType'] ?? 'movie') === 'series' ? 'series' : 'movie';
    $slug = Security::cleanString($body['slug'] ?? $body['targetId'] ?? '', 140);
    $episodeCode = !empty($body['episodeCode']) ? Security::cleanString((string) $body['episodeCode'], 32) : null;
    $resolution = Security::cleanString((string) ($body['resolution'] ?? ''), 16);
    $reqSourceId = !empty($body['sourceId']) ? Security::cleanString((string) $body['sourceId'], 80) : null;
    if (!in_array($resolution, MediaAccessService::RESOLUTIONS, true)) {
        Security::json(['error' => 'Valid video resolution is required for download.'], 400);
    }
    $user = AuthService::getAuthenticatedUser($pdo);
    $access = MediaAccessService::resolveTargetAccess($pdo, $user, $targetType, $slug, $episodeCode);
    if (!$access || empty($access['downloadsEnabled'])) {
        Security::json(['error' => 'Downloads are currently disabled for this title.', 'code' => 'DOWNLOAD_DISABLED'], 403);
    }
    $chosen = null;
    foreach ($access['resolutions'] as $r) {
        if ($reqSourceId && $r['sourceId'] === $reqSourceId) {
            $chosen = $r;
            break;
        }
        if (!$reqSourceId && $r['resolution'] === $resolution && !empty($r['downloadAllowed'])) {
            $chosen = $r;
            break;
        }
    }
    if (!$chosen) {
        Security::json(['error' => $resolution . ' file is not available for download.'], 404);
    }
    if (empty($chosen['downloadAllowed'])) {
        $needsPrem = ($chosen['downloadAccessRule'] ?? 'free') === 'premium';
        Security::json(['error' => $needsPrem ? 'Upgrade to CinaStar Premium to download this quality.' : 'Downloads disabled for this source.', 'code' => $needsPrem ? 'PREMIUM_REQUIRED' : 'DOWNLOAD_DISABLED'], 403);
    }

    $dlStmt = $pdo->prepare('SELECT source_type, storage_key, storage_provider, s3_key, download_url, stream_url, file_name FROM movie_sources WHERE id = ? LIMIT 1');
    $dlStmt->execute([(int) $chosen['sourceId']]);
    $srcRow = $dlStmt->fetch();
    $fileName = ($srcRow['file_name'] ?? '') ?: ($access['slug'] . '-' . $resolution . '.' . ($chosen['videoFormat'] ?: 'mp4'));
    $isPrivateUpload = $srcRow && ($srcRow['source_type'] ?? '') === 'upload' && (!empty($srcRow['storage_key']) || !empty($srcRow['s3_key']));

    if ($isPrivateUpload) {
        $dlToken = MediaAccessService::signToken([
            'kind' => 'download',
            'userId' => $user ? (int) $user['id'] : null,
            'targetType' => $targetType,
            'targetId' => $access['targetId'],
            'episodeCode' => $episodeCode,
            'resolution' => $resolution,
            'sourceId' => $chosen['sourceId'],
        ]);
        Security::json([
            'authorized' => true,
            'downloadUrl' => '/api/media/download/' . rawurlencode($dlToken),
            'fileName' => $fileName,
            'resolution' => $resolution,
            'fileSizeLabel' => $chosen['fileSizeLabel'],
            'isExternal' => false,
            'providerName' => $chosen['providerName'],
        ]);
    }

    $dlUrl = $srcRow ? ($srcRow['download_url'] ?: $srcRow['stream_url']) : null;
    if (!$dlUrl) {
        Security::json(['error' => 'Download URL not found for this source.'], 404);
    }

    Security::json([
        'authorized' => true,
        'downloadUrl' => $dlUrl,
        'fileName' => $fileName,
        'resolution' => $resolution,
        'fileSizeLabel' => $chosen['fileSizeLabel'],
        'isExternal' => str_starts_with((string) $dlUrl, 'http'),
        'providerName' => $chosen['providerName'],
    ]);
}

// Tokenized Private Media Streaming & Download (HTTP 206 Byte-Range + S3 Presigned Redirect)
if ($method === 'GET' && preg_match('#^/media/(stream|download)/([^/]+)$#', $path, $m)) {
    require_once __DIR__ . '/../backend/MediaAccessService.php';
    $kind = $m[1];
    $payload = MediaAccessService::verifyToken(urldecode($m[2]));
    if (!$payload || ($payload['kind'] ?? '') !== $kind) {
        Security::json(['error' => 'Invalid or expired media token.'], 403);
    }
    $sourceId = (int) ($payload['sourceId'] ?? 0);
    $stmt = $pdo->prepare('SELECT * FROM movie_sources WHERE id = ? AND is_active = 1 LIMIT 1');
    $stmt->execute([$sourceId]);
    $src = $stmt->fetch();
    if (!$src) {
        Security::json(['error' => 'Media source unavailable.'], 404);
    }
    if ($kind === 'stream' && empty($src['watch_enabled'])) {
        Security::json(['error' => 'Streaming disabled for this source.'], 403);
    }
    if ($kind === 'download' && empty($src['download_enabled'])) {
        Security::json(['error' => 'Downloads disabled for this source.'], 403);
    }

    $settings = StorageService::getSettings($pdo);
    $mime = $kind === 'download'
        ? 'application/octet-stream'
        : MediaAccessService::mimeForFormat((string) ($src['video_format'] ?? 'mp4'), (string) ($src['source_category'] ?? 'mp4'));
    $dlName = $kind === 'download' ? ((string) ($src['file_name'] ?: ('cinastar-' . ($payload['resolution'] ?? 'video') . '.' . ($src['video_format'] ?? 'mp4')))) : null;

    if (($src['storage_provider'] ?? 'local') === 's3' || !empty($src['s3_key'])) {
        $s3Key = (string) ($src['s3_key'] ?: $src['storage_key'] ?: '');
        $signed = cinamax_s3_presign($settings, 'GET', $s3Key, 900);
        if ($signed) {
            header('Location: ' . $signed['url'], true, 302);
            exit;
        }
    }
    $safeKey = StorageService::sanitizeStorageKey($src['storage_key'] ?? null);
    if ($safeKey !== null) {
        $fullPath = $settings['resolvedLocalPath'] . DIRECTORY_SEPARATOR . $safeKey;
        StorageService::streamPrivateFile($fullPath, $mime, $dlName);
    }
    $extUrl = (string) ($src['stream_url'] ?? $src['external_url'] ?? '');
    if (preg_match('#^https?://#i', $extUrl)) {
        header('Location: ' . $extUrl, true, 302);
        exit;
    }
    Security::json(['error' => 'Media source file missing.'], 404);
}

// Public Contact / Support Ticket Submission
if ($method === 'POST' && $path === '/support/tickets') {
    $user = AuthService::getAuthenticatedUser($pdo);
    $body = Security::getJsonBody();
    $name = Security::cleanString($body['contactName'] ?? ($user['fullName'] ?? ''), 120);
    $email = strtolower(trim((string) ($body['contactEmail'] ?? ($user['email'] ?? ''))));
    $subject = Security::cleanString($body['subject'] ?? '', 180);
    $message = Security::cleanString($body['message'] ?? '', 3000);
    $ticketType = in_array($body['ticketType'] ?? 'support', ['support', 'title_request', 'dmca'], true) ? $body['ticketType'] : 'support';

    if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || $subject === '' || $message === '') {
        Security::json(['error' => 'Name, valid email, subject, and message are required.'], 400);
    }

    $stmt = $pdo->prepare(
        'INSERT INTO support_tickets (user_id, contact_name, contact_email, subject, message, ticket_type, status)
         VALUES (?, ?, ?, ?, ?, ?, "open")'
    );
    $stmt->execute([$user ? $user['id'] : null, $name, $email, $subject, $message, $ticketType]);
    Security::json(['ok' => true, 'ticketId' => (int) $pdo->lastInsertId()], 201);
}

// Authentication Endpoints
if ($method === 'POST' && $path === '/auth/register') {
    Security::json(AuthService::register($pdo, Security::getJsonBody()), 201);
}
if ($method === 'POST' && $path === '/auth/login') {
    Security::json(AuthService::login($pdo, Security::getJsonBody()));
}
if ($method === 'POST' && $path === '/auth/logout') {
    $token = Security::extractSessionToken();
    if ($token !== null) {
        $pdo->prepare('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE token_hash = ?')
            ->execute([Security::hashToken($token)]);
    }
    Security::clearSessionCookie();
    Security::json(['ok' => true]);
}
if ($method === 'GET' && $path === '/auth/me') {
    $user = AuthService::getAuthenticatedUser($pdo);
    Security::json(['user' => $user]);
}
if ($method === 'POST' && $path === '/auth/change-password') {
    $user = AuthService::requireAuth($pdo);
    $body = Security::getJsonBody();
    $current = (string) ($body['currentPassword'] ?? '');
    $next = (string) ($body['newPassword'] ?? '');

    if (strlen($next) < 8) {
        Security::json(['error' => 'New password must be at least 8 characters long.'], 400);
    }

    $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = ? LIMIT 1');
    $stmt->execute([$user['id']]);
    $row = $stmt->fetch();
    if (!$row || !password_verify($current, (string) $row['password_hash'])) {
        Security::json(['error' => 'Current password is incorrect.'], 401);
    }

    $newHash = password_hash($next, PASSWORD_DEFAULT);
    $pdo->prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')
        ->execute([$newHash, $user['id']]);
    Security::logSecurityEvent($pdo, $user['id'], 'password_changed', 'info', 'User updated account password');
    Security::json(['ok' => true, 'user' => AuthService::fetchUserPublic($pdo, $user['id'], $user['currentSessionId'])]);
}

if ($method === 'POST' && $path === '/auth/forgot-password') {
    $body = Security::getJsonBody();
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        Security::json(['error' => 'Valid email address required.'], 400);
    }
    $stmt = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
    $stmt->execute([$email]);
    $row = $stmt->fetch();
    if ($row) {
        $rawToken = bin2hex(random_bytes(24));
        $pdo->prepare('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE))')
            ->execute([$row['id'], Security::hashToken($rawToken)]);
        Security::logSecurityEvent($pdo, (int) $row['id'], 'password_reset_requested', 'info', 'Password reset token generated');
        $smtpConfigured = (bool) cinamax_env('SMTP_HOST', '');
        Security::json([
            'ok' => true,
            'smtpConfigured' => $smtpConfigured,
            'message' => $smtpConfigured
                ? 'If that account exists, reset instructions have been dispatched via SMTP.'
                : 'Reset token issued. SMTP mail delivery is not configured on this server; contact your administrator or configure SMTP in .env.',
        ]);
    }
    Security::json(['ok' => true, 'message' => 'If that account exists, reset instructions have been sent.']);
}

// Authenticated User Panel Endpoints
if ($method === 'GET' && $path === '/user/dashboard') {
    $user = AuthService::requireAuth($pdo);
    $uid = $user['id'];

    $wlStmt = $pdo->prepare('SELECT target_type, target_id FROM watchlists WHERE user_id = ?');
    $wlStmt->execute([$uid]);
    $watchlist = $wlStmt->fetchAll();

    $favStmt = $pdo->prepare('SELECT target_type, target_id FROM favorites WHERE user_id = ?');
    $favStmt->execute([$uid]);
    $favorites = $favStmt->fetchAll();

    $histStmt = $pdo->prepare('SELECT * FROM user_activity WHERE user_id = ? ORDER BY watched_at DESC LIMIT 30');
    $histStmt->execute([$uid]);
    $history = $histStmt->fetchAll();

    $txStmt = $pdo->prepare('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50');
    $txStmt->execute([$uid]);
    $transactions = $txStmt->fetchAll();

    $depStmt = $pdo->prepare(
        'SELECT d.*, pm.method_type, pm.display_name FROM deposit_requests d JOIN payment_methods pm ON pm.id = d.payment_method_id WHERE d.user_id = ? ORDER BY d.created_at DESC LIMIT 30'
    );
    $depStmt->execute([$uid]);
    $deposits = $depStmt->fetchAll();

    $notifStmt = $pdo->prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30');
    $notifStmt->execute([$uid]);
    $notifications = $notifStmt->fetchAll();

    $ticketStmt = $pdo->prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 30');
    $ticketStmt->execute([$uid]);
    $tickets = $ticketStmt->fetchAll();

    $sessStmt = $pdo->prepare('SELECT id, ip_address, user_agent, created_at, expires_at FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() ORDER BY created_at DESC');
    $sessStmt->execute([$uid]);
    $sessions = $sessStmt->fetchAll();

    $loginStmt = $pdo->prepare('SELECT ip_address, was_successful, user_agent, attempted_at FROM login_attempts WHERE email = ? ORDER BY attempted_at DESC LIMIT 20');
    $loginStmt->execute([$user['email']]);
    $loginHistory = $loginStmt->fetchAll();

    Security::json([
        'user' => $user,
        'watchlist' => $watchlist,
        'favorites' => $favorites,
        'history' => $history,
        'transactions' => $transactions,
        'deposits' => $deposits,
        'notifications' => $notifications,
        'tickets' => $tickets,
        'sessions' => $sessions,
        'loginHistory' => $loginHistory,
        'paymentMethods' => WalletService::getPaymentMethods($pdo, true),
        'binanceConfigured' => BinancePayService::isConfigured(),
    ]);
}

if ($method === 'PUT' && $path === '/user/preferences') {
    $user = AuthService::requireAuth($pdo);
    $body = Security::getJsonBody();
    $fullName = Security::cleanString($body['fullName'] ?? $user['fullName'], 120);
    $quality = in_array($body['preferredQuality'] ?? '', ['4K UHD', '1080p FHD', '720p HD'], true)
        ? $body['preferredQuality'] : $user['preferredQuality'];
    $audio = Security::cleanString($body['preferredAudio'] ?? $user['preferredAudio'], 32);
    $subs = !empty($body['subtitlesDefault']) ? 1 : 0;
    $auto = !empty($body['autoplayNext']) ? 1 : 0;

    $pdo->prepare('UPDATE users SET full_name = ?, preferred_quality = ?, preferred_audio = ?, subtitles_default = ?, autoplay_next = ? WHERE id = ?')
        ->execute([$fullName, $quality, $audio, $subs, $auto, $user['id']]);

    Security::json(['user' => AuthService::fetchUserPublic($pdo, $user['id'], $user['currentSessionId'])]);
}

if ($method === 'POST' && $path === '/user/notifications/read') {
    $user = AuthService::requireAuth($pdo);
    $pdo->prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?')->execute([$user['id']]);
    Security::json(['ok' => true]);
}

// Wallet Deposits & Binance Pay
if ($method === 'POST' && $path === '/wallet/deposit') {
    $user = AuthService::requireAuth($pdo);
    $body = Security::getJsonBody();
    $proofPath = isset($body['proofUrl']) ? Security::cleanString((string) $body['proofUrl'], 255) : null;
    Security::json(WalletService::createDepositRequest($pdo, $user['id'], $body, $proofPath), 201);
}

if ($method === 'POST' && $path === '/payments/binance/create-order') {
    $user = AuthService::requireAuth($pdo);
    $body = Security::getJsonBody();
    $amount = round((float) ($body['amount'] ?? 0), 2);
    $returnUrl = Security::cleanString($body['returnUrl'] ?? (cinamax_env('APP_URL', 'http://localhost:3000') . '/user'), 255);
    $result = BinancePayService::createOrder($pdo, $user['id'], $amount, $returnUrl);
    if (!$result['configured']) {
        Security::json($result, 501);
    }
    if (!empty($result['error'])) {
        Security::json($result, 400);
    }
    Security::json($result, 201);
}

if ($method === 'POST' && $path === '/payments/binance/webhook') {
    Security::json(BinancePayService::handleWebhook($pdo));
}

if ($method === 'POST' && $path === '/subscriptions/purchase') {
    $user = AuthService::requireAuth($pdo);
    $body = Security::getJsonBody();
    $planId = (int) ($body['planId'] ?? 0);
    if ($planId <= 0) {
        Security::json(['error' => 'Valid plan ID required.'], 400);
    }
    $res = WalletService::purchaseSubscription($pdo, $user['id'], $planId);
    Security::json(['purchase' => $res, 'user' => AuthService::fetchUserPublic($pdo, $user['id'], $user['currentSessionId'])]);
}

// Authenticated Upload Endpoint
if ($method === 'POST' && $path === '/upload') {
    $user = AuthService::requireAuth($pdo);
    $scope = trim(str_replace('\\', '/', Security::cleanString($_POST['scope'] ?? 'media', 48)), '/');
    if (!in_array($scope, Security::ALLOWED_UPLOAD_SCOPES, true)) {
        Security::json(['error' => 'Unsupported upload scope.'], 400);
    }
    if (in_array($scope, Security::STAFF_UPLOAD_SCOPES, true) && !in_array($user['role'], ['super_admin', 'admin', 'moderator'], true)) {
        Security::logSecurityEvent($pdo, $user['id'], 'unauthorized_upload_attempt', 'warning', 'Non-staff attempted upload to ' . $scope);
        Security::json(['error' => 'Insufficient permissions for this upload scope.'], 403);
    }
    if (!isset($_FILES['file'])) {
        Security::json(['error' => 'No file uploaded.'], 400);
    }
    try {
        $asset = Security::handleImageUpload($_FILES['file'], $scope);
        if ($scope === 'avatar') {
            $pdo->prepare('UPDATE users SET avatar_path = ? WHERE id = ?')->execute([$asset['url'], $user['id']]);
        } else {
            Security::logAdminAction($pdo, $user['id'], 'media_uploaded', $scope, $asset['fileName'], $asset['dimensions'] . ' ' . $asset['sizeLabel']);
        }
        Security::json(['asset' => $asset], 201);
    } catch (InvalidArgumentException $e) {
        Security::json(['error' => $e->getMessage()], 400);
    } catch (Throwable $e) {
        Security::json(['error' => 'File upload processing failed.'], 500);
    }
}

// Admin Dashboard Endpoints
if (str_starts_with($path, '/admin/')) {
    $admin = AuthService::requireRole($pdo, ['super_admin', 'admin', 'moderator']);

    if ($method === 'GET' && $path === '/admin/overview') {
        $stats = [
            'totalUsers' => (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
            'activeUsers' => (int) $pdo->query("SELECT COUNT(*) FROM users WHERE status = 'active'")->fetchColumn(),
            'newRegistrations7d' => (int) $pdo->query("SELECT COUNT(*) FROM users WHERE created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)")->fetchColumn(),
            'totalMovies' => (int) $pdo->query("SELECT COUNT(*) FROM movies WHERE status <> 'deleted'")->fetchColumn(),
            'totalSeries' => (int) $pdo->query('SELECT COUNT(*) FROM series')->fetchColumn(),
            'premiumUsers' => (int) $pdo->query("SELECT COUNT(*) FROM user_subscriptions WHERE status = 'active' AND expires_at > UTC_TIMESTAMP()")->fetchColumn(),
            'totalDeposits' => (int) $pdo->query('SELECT COUNT(*) FROM deposit_requests')->fetchColumn(),
            'pendingDeposits' => (int) $pdo->query("SELECT COUNT(*) FROM deposit_requests WHERE status = 'pending'")->fetchColumn(),
            'approvedDeposits' => (int) $pdo->query("SELECT COUNT(*) FROM deposit_requests WHERE status = 'approved'")->fetchColumn(),
            'rejectedDeposits' => (int) $pdo->query("SELECT COUNT(*) FROM deposit_requests WHERE status = 'rejected'")->fetchColumn(),
            'totalRevenue' => (float) $pdo->query("SELECT COALESCE(SUM(amount), 0) FROM deposit_requests WHERE status = 'approved'")->fetchColumn(),
        ];

        $users = $pdo->query(
            'SELECT u.id, u.uuid, u.full_name, u.email, u.status, u.last_login_at, u.created_at, r.slug AS role, r.name AS role_label,
                    w.available_balance, w.pending_balance, w.total_deposited
             FROM users u
             JOIN roles r ON r.id = u.role_id
             LEFT JOIN wallets w ON w.user_id = u.id
             ORDER BY u.id DESC'
        )->fetchAll();

        $deposits = $pdo->query(
            'SELECT d.*, u.full_name, u.email, pm.method_type, pm.display_name
             FROM deposit_requests d
             JOIN users u ON u.id = d.user_id
             JOIN payment_methods pm ON pm.id = d.payment_method_id
             ORDER BY d.created_at DESC LIMIT 100'
        )->fetchAll();

        $transactions = $pdo->query(
            'SELECT wt.*, u.full_name, u.email FROM wallet_transactions wt JOIN users u ON u.id = wt.user_id ORDER BY wt.created_at DESC LIMIT 100'
        )->fetchAll();

        $tickets = $pdo->query('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 100')->fetchAll();
        $adminLogs = $pdo->query(
            'SELECT l.*, u.email AS admin_email FROM admin_activity_logs l LEFT JOIN users u ON u.id = l.admin_user_id ORDER BY l.created_at DESC LIMIT 100'
        )->fetchAll();
        $securityLogs = $pdo->query(
            'SELECT s.*, u.email AS user_email FROM security_logs s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT 100'
        )->fetchAll();

        Security::json([
            'stats' => $stats,
            'users' => $users,
            'movies' => CatalogService::fetchMovies($pdo, true),
            'categories' => CatalogService::fetchCategories($pdo),
            'genres' => CatalogService::fetchGenres($pdo),
            'deposits' => $deposits,
            'transactions' => $transactions,
            'tickets' => $tickets,
            'adminLogs' => $adminLogs,
            'securityLogs' => $securityLogs,
            'paymentMethods' => WalletService::getPaymentMethods($pdo, false),
            'siteConfig' => CatalogService::getPublicSiteConfig($pdo),
            'binanceConfigured' => BinancePayService::isConfigured(),
            'maxUploadMb' => (int) (Security::maxUploadBytes() / (1024 * 1024)),
        ]);
    }

    if ($method === 'POST' && preg_match('#^/admin/deposits/(\d+)/review$#', $path, $m)) {
        AuthService::requireRole($pdo, ['super_admin', 'admin']);
        $body = Security::getJsonBody();
        Security::json(WalletService::reviewDeposit($pdo, $admin['id'], (int) $m[1], (string) ($body['decision'] ?? ''), (string) ($body['note'] ?? '')));
    }

    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/wallet$#', $path, $m)) {
        AuthService::requireRole($pdo, ['super_admin', 'admin']);
        $body = Security::getJsonBody();
        Security::json(WalletService::adminAdjustWallet(
            $pdo,
            $admin['id'],
            (int) $m[1],
            (string) ($body['direction'] ?? 'credit'),
            (float) ($body['amount'] ?? 0),
            (string) ($body['note'] ?? '')
        ));
    }

    if ($method === 'PUT' && preg_match('#^/admin/users/(\d+)$#', $path, $m)) {
        AuthService::requireRole($pdo, ['super_admin', 'admin']);
        $targetId = (int) $m[1];
        $body = Security::getJsonBody();

        if (!empty($body['status']) && in_array($body['status'], ['active', 'suspended', 'banned'], true)) {
            $pdo->prepare('UPDATE users SET status = ? WHERE id = ?')->execute([$body['status'], $targetId]);
            Security::logAdminAction($pdo, $admin['id'], 'user_status_' . $body['status'], 'user', (string) $targetId);
        }
        if (!empty($body['role'])) {
            $roleStmt = $pdo->prepare('SELECT id, slug FROM roles WHERE slug = ? LIMIT 1');
            $roleStmt->execute([$body['role']]);
            if ($roleRow = $roleStmt->fetch()) {
                if ($roleRow['slug'] === 'super_admin' && $admin['role'] !== 'super_admin') {
                    Security::json(['error' => 'Only a Super Admin can grant Super Admin privileges.'], 403);
                }
                $pdo->prepare('UPDATE users SET role_id = ? WHERE id = ?')->execute([$roleRow['id'], $targetId]);
                Security::logAdminAction($pdo, $admin['id'], 'user_role_change', 'user', (string) $targetId, $roleRow['slug']);
            }
        }
        if (!empty($body['newPassword']) && strlen((string) $body['newPassword']) >= 8) {
            $hash = password_hash((string) $body['newPassword'], PASSWORD_DEFAULT);
            $pdo->prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')->execute([$hash, $targetId]);
            Security::logAdminAction($pdo, $admin['id'], 'user_password_reset', 'user', (string) $targetId);
        }
        Security::json(['ok' => true]);
    }

    if ($method === 'PUT' && $path === '/admin/site-settings') {
        AuthService::requireRole($pdo, ['super_admin', 'admin']);
        $b = Security::getJsonBody();
        if (isset($b['website']) && is_array($b['website'])) {
            $w = $b['website'];
            $allowedDomainsJson = null;
            if (isset($w['allowedEmbedDomains']) && is_array($w['allowedEmbedDomains'])) {
                $cleanDomains = array_values(array_unique(array_filter(array_map(
                    fn($d) => strtolower(trim((string) preg_replace('#^https?://#i', '', (string) $d))),
                    $w['allowedEmbedDomains']
                ), fn($d) => (bool) preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $d))));
                $allowedDomainsJson = json_encode($cleanDomains ?: ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'iframe.mediadelivery.net']);
            }
            $pdo->prepare(
                'UPDATE website_settings SET site_name = ?, tagline = ?, logo_path = ?, favicon_path = ?, primary_color = ?, secondary_color = ?,
                 hero_title = ?, hero_subtitle = ?, announcement_enabled = ?, announcement_text = ?,
                 contact_email = ?, contact_phone = ?, contact_address = ?, social_links_json = ?, footer_text = ?,
                 about_content = ?, privacy_content = ?, terms_content = ?, cookie_content = ?, dmca_content = ?, maintenance_mode = ?,
                 allowed_embed_domains_json = COALESCE(?, allowed_embed_domains_json) WHERE id = 1'
            )->execute([
                Security::cleanString($w['siteName'] ?? 'CinaStar', 100),
                Security::cleanString($w['tagline'] ?? '', 180),
                $w['logoUrl'] ?? null,
                $w['faviconUrl'] ?? null,
                Security::cleanString($w['primaryColor'] ?? '#89CEFF', 7),
                Security::cleanString($w['secondaryColor'] ?? '#0EA5E9', 7),
                Security::cleanString($w['heroTitle'] ?? '', 180),
                Security::cleanString($w['heroSubtitle'] ?? '', 600),
                !empty($w['announcementEnabled']) ? 1 : 0,
                Security::cleanString($w['announcementText'] ?? '', 280),
                Security::cleanString($w['contactEmail'] ?? 'support@cinastar.studio', 191),
                Security::cleanString($w['contactPhone'] ?? '', 48),
                Security::cleanString($w['contactAddress'] ?? '', 255),
                json_encode($w['socialLinks'] ?? [], JSON_UNESCAPED_SLASHES),
                Security::cleanString($w['footerText'] ?? '', 255),
                (string) ($w['aboutContent'] ?? ''),
                (string) ($w['privacyContent'] ?? ''),
                (string) ($w['termsContent'] ?? ''),
                (string) ($w['cookieContent'] ?? ''),
                (string) ($w['dmcaContent'] ?? ''),
                !empty($w['maintenanceMode']) ? 1 : 0,
                $allowedDomainsJson,
            ]);
        }
        if (isset($b['seo']) && is_array($b['seo'])) {
            $s = $b['seo'];
            $pdo->prepare(
                'UPDATE seo_settings SET default_title = ?, meta_description = ?, canonical_base_url = ?, og_image_path = ?,
                 default_quality_tier = ?, webp_quality = ?, robots_allow_indexing = ? WHERE id = 1'
            )->execute([
                Security::cleanString($s['siteTitle'] ?? 'CinaStar', 160),
                Security::cleanString($s['metaDescription'] ?? '', 320),
                Security::cleanString($s['canonicalBaseUrl'] ?? 'https://cinastar.studio', 255),
                $s['ogImageUrl'] ?? null,
                Security::cleanString($s['defaultQualityTier'] ?? '4K UHD', 64),
                max(50, min(100, (int) ($s['webpQuality'] ?? 86))),
                !empty($s['robotsAllowIndexing']) ? 1 : 0,
            ]);
        }
        if (isset($b['ads']) && is_array($b['ads'])) {
            $stmt = $pdo->prepare(
                'UPDATE advertisement_settings SET adsense_publisher_id = ?, ad_unit_id = ?, custom_markup = ?, is_enabled = ? WHERE slot_key = ?'
            );
            foreach ($b['ads'] as $ad) {
                $stmt->execute([
                    Security::cleanString($ad['adsensePublisherId'] ?? '', 64) ?: null,
                    Security::cleanString($ad['adUnitId'] ?? '', 64) ?: null,
                    (string) ($ad['customMarkup'] ?? ''),
                    !empty($ad['isEnabled']) ? 1 : 0,
                    Security::cleanString($ad['slotKey'] ?? '', 64),
                ]);
            }
        }
        Security::logAdminAction($pdo, $admin['id'], 'site_settings_updated', 'website_settings', '1');
        Security::json(['siteConfig' => CatalogService::getPublicSiteConfig($pdo)]);
    }

    if ($method === 'PUT' && $path === '/admin/payment-methods') {
        AuthService::requireRole($pdo, ['super_admin', 'admin']);
        $b = Security::getJsonBody();
        $stmt = $pdo->prepare(
            'UPDATE payment_methods SET display_name = ?, bank_name = ?, account_holder = ?, account_number = ?, iban = ?,
             qr_image_path = ?, merchant_label = ?, instructions = ?, min_amount = ?, max_amount = ?, is_active = ? WHERE method_type = ?'
        );
        foreach ($b['methods'] ?? [] as $pm) {
            $stmt->execute([
                Security::cleanString($pm['display_name'] ?? $pm['displayName'] ?? '', 100),
                Security::cleanString($pm['bank_name'] ?? $pm['bankName'] ?? '', 120) ?: null,
                Security::cleanString($pm['account_holder'] ?? $pm['accountHolder'] ?? '', 120) ?: null,
                Security::cleanString($pm['account_number'] ?? $pm['accountNumber'] ?? '', 80) ?: null,
                Security::cleanString($pm['iban'] ?? '', 64) ?: null,
                $pm['qr_image_path'] ?? $pm['qrImageUrl'] ?? null,
                Security::cleanString($pm['merchant_label'] ?? $pm['merchantLabel'] ?? '', 120) ?: null,
                Security::cleanString($pm['instructions'] ?? '', 2000),
                (float) ($pm['min_amount'] ?? $pm['minAmount'] ?? 5),
                (float) ($pm['max_amount'] ?? $pm['maxAmount'] ?? 5000),
                !empty($pm['is_active'] ?? $pm['isActive'] ?? true) ? 1 : 0,
                Security::cleanString($pm['method_type'] ?? $pm['methodType'] ?? '', 32),
            ]);
        }
        Security::logAdminAction($pdo, $admin['id'], 'payment_methods_updated', 'payment_methods', 'all');
        Security::json(['paymentMethods' => WalletService::getPaymentMethods($pdo, false)]);
    }

    if ($method === 'POST' && $path === '/admin/plans') {
        AuthService::requireRole($pdo, ['super_admin', 'admin']);
        $b = Security::getJsonBody();
        $name = Security::cleanString($b['name'] ?? '', 100);
        $slug = strtolower(preg_replace('/[^a-z0-9]+/i', '-', $name) ?: ('plan-' . time()));
        $stmt = $pdo->prepare(
            'INSERT INTO subscription_plans (slug, name, description, price, discount_percent, duration_days, quality_limit, max_devices, features_json, promo_badge, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), price = VALUES(price),
             discount_percent = VALUES(discount_percent), duration_days = VALUES(duration_days), quality_limit = VALUES(quality_limit),
             max_devices = VALUES(max_devices), features_json = VALUES(features_json), promo_badge = VALUES(promo_badge), is_active = VALUES(is_active)'
        );
        $stmt->execute([
            $slug,
            $name,
            Security::cleanString($b['description'] ?? '', 255),
            (float) ($b['price'] ?? 9.99),
            min(90, max(0, (int) ($b['discountPercent'] ?? 0))),
            max(1, (int) ($b['durationDays'] ?? 30)),
            Security::cleanString($b['qualityLimit'] ?? '4K UHD', 32),
            max(1, (int) ($b['maxDevices'] ?? 2)),
            json_encode($b['features'] ?? [], JSON_UNESCAPED_SLASHES),
            Security::cleanString($b['promoBadge'] ?? '', 48) ?: null,
        ]);
        Security::logAdminAction($pdo, $admin['id'], 'subscription_plan_saved', 'subscription_plan', $slug);
        Security::json(['plans' => CatalogService::getPublicSiteConfig($pdo)['plans']]);
    }

    if ($method === 'PUT' && preg_match('#^/admin/tickets/(\d+)$#', $path, $m)) {
        $ticketId = (int) $m[1];
        $b = Security::getJsonBody();
        $status = in_array($b['status'] ?? '', ['open', 'in_review', 'resolved', 'closed'], true) ? $b['status'] : 'in_review';
        $reply = Security::cleanString($b['adminReply'] ?? '', 2000);
        $pdo->prepare('UPDATE support_tickets SET status = ?, admin_reply = ? WHERE id = ?')->execute([$status, $reply ?: null, $ticketId]);
        Security::logAdminAction($pdo, $admin['id'], 'ticket_updated', 'support_ticket', (string) $ticketId, $status);
        Security::json(['ok' => true]);
    }

    // Admin Movie Management Endpoints
    if ($method === 'GET' && $path === '/admin/movies') {
        $q = strtolower(Security::cleanString($_GET['q'] ?? '', 120));
        $year = Security::cleanString($_GET['year'] ?? '', 8);
        $genre = Security::cleanString($_GET['genre'] ?? '', 64);
        $category = Security::cleanString($_GET['category'] ?? '', 64);
        $statusFilter = Security::cleanString($_GET['status'] ?? 'active', 24);
        $sort = Security::cleanString($_GET['sort'] ?? 'newest', 24);
        $page = max(1, (int) ($_GET['page'] ?? 1));
        $limit = max(1, min(100, (int) ($_GET['limit'] ?? 10)));

        $all = CatalogService::fetchMovies($pdo, true);
        $years = array_values(array_unique(array_map(fn($m) => (string) $m['year'], $all)));
        rsort($years);

        $filtered = array_values(array_filter($all, function ($m) use ($q, $year, $genre, $category, $statusFilter) {
            $mStatus = $m['status'] ?? ($m['isPublished'] ? 'published' : 'draft');
            if ($statusFilter === 'active') {
                if ($mStatus === 'deleted') return false;
            } elseif ($statusFilter !== 'all') {
                if ($mStatus !== $statusFilter) return false;
            }
            if ($q !== '') {
                $haystack = strtolower($m['title'] . ' ' . ($m['originalTitle'] ?? '') . ' ' . $m['slug'] . ' ' . ($m['director'] ?? ''));
                if (!str_contains($haystack, $q)) return false;
            }
            if ($year !== '' && $year !== 'all' && (string) $m['year'] !== $year) return false;
            if ($genre !== '' && $genre !== 'all' && !in_array($genre, $m['genres'], true)) return false;
            if ($category !== '' && $category !== 'all' && ($m['categorySlug'] ?? '') !== $category && ($m['categoryName'] ?? '') !== $category) return false;
            return true;
        }));

        usort($filtered, function ($a, $b) use ($sort) {
            if ($sort === 'oldest') {
                return strcmp((string) ($a['createdAt'] ?? ''), (string) ($b['createdAt'] ?? ''));
            }
            if ($sort === 'title') {
                return strcasecmp((string) $a['title'], (string) $b['title']);
            }
            if ($sort === 'rating') {
                return (float) ($b['imdbRating'] ?? $b['rating']) <=> (float) ($a['imdbRating'] ?? $a['rating']);
            }
            return strcmp((string) ($b['createdAt'] ?? ''), (string) ($a['createdAt'] ?? ''));
        });

        $total = count($filtered);
        $totalPages = max(1, (int) ceil($total / $limit));
        $safePage = min($page, $totalPages);
        $items = array_slice($filtered, ($safePage - 1) * $limit, $limit);

        Security::json([
            'items' => $items,
            'total' => $total,
            'page' => $safePage,
            'totalPages' => $totalPages,
            'years' => $years,
            'categories' => CatalogService::fetchCategories($pdo),
            'genres' => CatalogService::fetchGenres($pdo),
        ]);
    }

    if (($method === 'POST' && $path === '/admin/movies') || ($method === 'PUT' && preg_match('#^/admin/movies/([^/]+)$#', $path, $m))) {
        $routeId = $method === 'PUT' ? urldecode($m[1]) : null;
        $body = Security::getJsonBody();
        $raw = isset($body['movie']) && is_array($body['movie']) ? $body['movie'] : $body;
        try {
            $oldUrls = [];
            $lookup = $routeId ?: ($raw['id'] ?? null);
            if ($lookup) {
                $oldStmt = $pdo->prepare('SELECT id, poster_path, backdrop_path, thumbnail_path FROM movies WHERE slug = ? OR id = ? LIMIT 1');
                $oldStmt->execute([$lookup, is_numeric($lookup) ? (int) $lookup : -1]);
                if ($oldRow = $oldStmt->fetch()) {
                    $oldUrls = array_filter([$oldRow['poster_path'], $oldRow['backdrop_path'], $oldRow['thumbnail_path']]);
                    $sStmt = $pdo->prepare('SELECT image_path FROM movie_screenshots WHERE movie_id = ? UNION SELECT image_path FROM movie_gallery WHERE movie_id = ?');
                    $sStmt->execute([$oldRow['id'], $oldRow['id']]);
                    foreach ($sStmt->fetchAll() as $sr) {
                        if (!empty($sr['image_path'])) $oldUrls[] = $sr['image_path'];
                    }
                }
            }

            $saved = CatalogService::saveMovie($pdo, $raw, $routeId);
            foreach ($oldUrls as $u) {
                Security::deleteUploadIfUnreferenced($pdo, $u);
            }
            Security::logAdminAction($pdo, $admin['id'], $routeId ? 'movie_updated' : 'movie_saved', 'movie', $saved['slug'], $raw['title'] ?? $saved['slug']);

            $allMovies = CatalogService::fetchMovies($pdo, true);
            $savedObj = null;
            foreach ($allMovies as $mv) {
                if ($mv['slug'] === $saved['slug']) {
                    $savedObj = $mv;
                    break;
                }
            }
            Security::json([
                'movie' => $savedObj,
                'movies' => CatalogService::fetchMovies($pdo, false),
                'allMovies' => $allMovies,
            ], $method === 'POST' ? 201 : 200);
        } catch (InvalidArgumentException $e) {
            Security::json(['error' => $e->getMessage()], 400);
        }
    }

    if ($method === 'PATCH' && preg_match('#^/admin/movies/([^/]+)/status$#', $path, $m)) {
        $needle = urldecode($m[1]);
        $b = Security::getJsonBody();
        $stmt = $pdo->prepare('SELECT id, slug FROM movies WHERE slug = ? OR id = ? LIMIT 1');
        $stmt->execute([$needle, is_numeric($needle) ? (int) $needle : -1]);
        $row = $stmt->fetch();
        if (!$row) {
            Security::json(['error' => 'Movie not found.'], 404);
        }
        $mid = (int) $row['id'];
        if (isset($b['status']) && in_array($b['status'], ['draft', 'published', 'archived', 'deleted'], true)) {
            $st = (string) $b['status'];
            $isPub = $st === 'published' ? 1 : 0;
            $delAt = $st === 'deleted' ? gmdate('Y-m-d H:i:s') : null;
            $pdo->prepare('UPDATE movies SET status = ?, is_published = ?, deleted_at = ? WHERE id = ?')->execute([$st, $isPub, $delAt, $mid]);
        }
        foreach (['featured' => 'is_featured', 'isTrending' => 'is_trending', 'isRecommended' => 'is_recommended', 'isPremium' => 'is_premium'] as $jsonKey => $col) {
            if (array_key_exists($jsonKey, $b)) {
                $pdo->prepare("UPDATE movies SET {$col} = ? WHERE id = ?")->execute([!empty($b[$jsonKey]) ? 1 : 0, $mid]);
            }
        }
        Security::logAdminAction($pdo, $admin['id'], 'movie_status_updated', 'movie', $row['slug']);
        $allMovies = CatalogService::fetchMovies($pdo, true);
        $updated = null;
        foreach ($allMovies as $mv) {
            if ((int) ($mv['dbId'] ?? 0) === $mid) {
                $updated = $mv;
                break;
            }
        }
        Security::json(['movie' => $updated, 'movies' => CatalogService::fetchMovies($pdo, false), 'allMovies' => $allMovies]);
    }

    if ($method === 'POST' && $path === '/admin/movies/bulk') {
        $b = Security::getJsonBody();
        $ids = is_array($b['ids'] ?? null) ? array_values(array_filter(array_map(fn($x) => Security::cleanString((string) $x, 140), $b['ids']))) : [];
        $action = Security::cleanString($b['action'] ?? '', 32);
        if (!$ids || !in_array($action, ['publish', 'unpublish', 'archive', 'soft_delete', 'restore'], true)) {
            Security::json(['error' => 'Valid movie IDs and bulk action are required.'], 400);
        }
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        if ($action === 'publish') {
            $stmt = $pdo->prepare("UPDATE movies SET status = 'published', is_published = 1, deleted_at = NULL WHERE slug IN ({$placeholders})");
        } elseif ($action === 'unpublish') {
            $stmt = $pdo->prepare("UPDATE movies SET status = 'draft', is_published = 0 WHERE slug IN ({$placeholders})");
        } elseif ($action === 'archive') {
            $stmt = $pdo->prepare("UPDATE movies SET status = 'archived', is_published = 0 WHERE slug IN ({$placeholders})");
        } elseif ($action === 'soft_delete') {
            $stmt = $pdo->prepare("UPDATE movies SET status = 'deleted', is_published = 0, deleted_at = UTC_TIMESTAMP() WHERE slug IN ({$placeholders})");
        } else {
            $stmt = $pdo->prepare("UPDATE movies SET status = 'draft', is_published = 0, deleted_at = NULL WHERE slug IN ({$placeholders})");
        }
        $stmt->execute($ids);
        Security::logAdminAction($pdo, $admin['id'], 'movies_bulk_' . $action, 'movie', implode(',', $ids));
        Security::json([
            'updatedCount' => $stmt->rowCount(),
            'movies' => CatalogService::fetchMovies($pdo, false),
            'allMovies' => CatalogService::fetchMovies($pdo, true),
        ]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/movies/([^/]+)$#', $path, $m)) {
        $needle = urldecode($m[1]);
        $permanent = ($_GET['permanent'] ?? '') === '1' || ($_GET['permanent'] ?? '') === 'true';
        $stmt = $pdo->prepare('SELECT id, slug, title, poster_path, backdrop_path, thumbnail_path FROM movies WHERE slug = ? OR id = ? LIMIT 1');
        $stmt->execute([$needle, is_numeric($needle) ? (int) $needle : -1]);
        $row = $stmt->fetch();
        if (!$row) {
            Security::json(['error' => 'Movie not found.'], 404);
        }
        $mid = (int) $row['id'];
        if ($permanent) {
            $urls = array_filter([$row['poster_path'], $row['backdrop_path'], $row['thumbnail_path']]);
            $sStmt = $pdo->prepare('SELECT image_path FROM movie_screenshots WHERE movie_id = ? UNION SELECT image_path FROM movie_gallery WHERE movie_id = ?');
            $sStmt->execute([$mid, $mid]);
            foreach ($sStmt->fetchAll() as $sr) {
                if (!empty($sr['image_path'])) $urls[] = $sr['image_path'];
            }
            $pdo->prepare('DELETE FROM movies WHERE id = ?')->execute([$mid]);
            foreach ($urls as $u) {
                Security::deleteUploadIfUnreferenced($pdo, $u);
            }
            Security::logAdminAction($pdo, $admin['id'], 'movie_permanently_deleted', 'movie', $row['slug'], $row['title']);
        } else {
            $pdo->prepare("UPDATE movies SET status = 'deleted', is_published = 0, deleted_at = UTC_TIMESTAMP() WHERE id = ?")->execute([$mid]);
            Security::logAdminAction($pdo, $admin['id'], 'movie_soft_deleted', 'movie', $row['slug'], $row['title']);
        }
        Security::json(['movies' => CatalogService::fetchMovies($pdo, false), 'allMovies' => CatalogService::fetchMovies($pdo, true)]);
    }

    if ($method === 'PUT' && preg_match('#^/admin/movies/([^/]+)/screenshots$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'edit_movies');
        $needle = urldecode($m[1]);
        $b = Security::getJsonBody();
        $stmt = $pdo->prepare('SELECT id, slug FROM movies WHERE slug = ? OR id = ? LIMIT 1');
        $stmt->execute([$needle, is_numeric($needle) ? (int) $needle : -1]);
        $row = $stmt->fetch();
        if (!$row) {
            Security::json(['error' => 'Movie not found.'], 404);
        }
        $mid = (int) $row['id'];
        $prevStmt = $pdo->prepare('SELECT image_path FROM movie_screenshots WHERE movie_id = ? UNION SELECT image_path FROM movie_gallery WHERE movie_id = ?');
        $prevStmt->execute([$mid, $mid]);
        $prevUrls = array_column($prevStmt->fetchAll(), 'image_path');

        $shots = is_array($b['screenshots'] ?? null) ? $b['screenshots'] : ($b['gallery'] ?? []);
        $gal = is_array($b['gallery'] ?? null) ? $b['gallery'] : $shots;
        CatalogService::syncMovieMediaRows($pdo, $mid, 'movie_screenshots', $shots);
        CatalogService::syncMovieMediaRows($pdo, $mid, 'movie_gallery', $gal);

        foreach ($prevUrls as $u) {
            Security::deleteUploadIfUnreferenced($pdo, $u);
        }
        Security::logAdminAction($pdo, $admin['id'], 'movie_screenshots_saved', 'movie', $row['slug'], count($shots) . ' frames');
        $allMovies = CatalogService::fetchMovies($pdo, true);
        $updated = null;
        foreach ($allMovies as $mv) {
            if ((int) ($mv['dbId'] ?? 0) === $mid) {
                $updated = $mv;
                break;
            }
        }
        Security::json(['movie' => $updated, 'movies' => CatalogService::fetchMovies($pdo, false), 'allMovies' => $allMovies]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/movies/([^/]+)/screenshots/([^/]+)$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'edit_movies');
        $needle = urldecode($m[1]);
        $stillId = urldecode($m[2]);
        $stmt = $pdo->prepare('SELECT id, slug FROM movies WHERE slug = ? OR id = ? LIMIT 1');
        $stmt->execute([$needle, is_numeric($needle) ? (int) $needle : -1]);
        $row = $stmt->fetch();
        if (!$row) {
            Security::json(['error' => 'Movie not found.'], 404);
        }
        $mid = (int) $row['id'];
        $urlStmt = $pdo->prepare('SELECT image_path FROM movie_screenshots WHERE movie_id = ? AND id = ? UNION SELECT image_path FROM movie_gallery WHERE movie_id = ? AND id = ?');
        $urlStmt->execute([$mid, (int) $stillId, $mid, (int) $stillId]);
        $urls = array_column($urlStmt->fetchAll(), 'image_path');
        $pdo->prepare('DELETE FROM movie_screenshots WHERE movie_id = ? AND id = ?')->execute([$mid, (int) $stillId]);
        $pdo->prepare('DELETE FROM movie_gallery WHERE movie_id = ? AND id = ?')->execute([$mid, (int) $stillId]);
        foreach ($urls as $u) {
            Security::deleteUploadIfUnreferenced($pdo, $u);
        }
        Security::logAdminAction($pdo, $admin['id'], 'movie_screenshot_deleted', 'movie', $row['slug'], $stillId);
        $allMovies = CatalogService::fetchMovies($pdo, true);
        $updated = null;
        foreach ($allMovies as $mv) {
            if ((int) ($mv['dbId'] ?? 0) === $mid) {
                $updated = $mv;
                break;
            }
        }
        Security::json(['movie' => $updated, 'allMovies' => $allMovies]);
    }

    if ($method === 'POST' && $path === '/admin/media/delete') {
        AuthService::requirePermission($pdo, 'edit_movies');
        $b = Security::getJsonBody();
        $url = Security::cleanString($b['url'] ?? '', 255);
        $deleted = Security::deleteUploadIfUnreferenced($pdo, $url);
        if ($deleted) {
            Security::logAdminAction($pdo, $admin['id'], 'media_unlinked', 'media', $url);
        }
        Security::json(['ok' => true, 'deleted' => $deleted]);
    }

    if ($method === 'GET' && $path === '/admin/categories') {
        Security::json([
            'categories' => CatalogService::fetchCategories($pdo),
            'genres' => CatalogService::fetchGenres($pdo),
        ]);
    }

    if ($method === 'POST' && $path === '/admin/categories') {
        AuthService::requirePermission($pdo, 'edit_movies');
        $b = Security::getJsonBody();
        $name = Security::cleanString($b['name'] ?? '', 80);
        if ($name === '') {
            Security::json(['error' => 'Category name is required.'], 400);
        }
        $slug = strtolower(trim(preg_replace('/[^a-z0-9]+/i', '-', Security::cleanString($b['slug'] ?? $name, 64)) ?? '', '-'));
        $desc = Security::cleanString($b['description'] ?? '', 255);
        $stmt = $pdo->prepare(
            'INSERT INTO categories (slug, name, description, display_order) VALUES (?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)'
        );
        $stmt->execute([$slug, $name, $desc]);
        Security::logAdminAction($pdo, $admin['id'], 'category_saved', 'category', $slug, $name);
        Security::json(['categories' => CatalogService::fetchCategories($pdo)]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/categories/(\d+)$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'edit_movies');
        $cid = (int) $m[1];
        $pdo->prepare('DELETE FROM categories WHERE id = ?')->execute([$cid]);
        Security::logAdminAction($pdo, $admin['id'], 'category_deleted', 'category', (string) $cid);
        Security::json(['categories' => CatalogService::fetchCategories($pdo)]);
    }

    if ($method === 'POST' && $path === '/admin/genres') {
        AuthService::requirePermission($pdo, 'edit_movies');
        $b = Security::getJsonBody();
        $name = Security::cleanString($b['name'] ?? '', 64);
        if ($name === '') {
            Security::json(['error' => 'Genre name is required.'], 400);
        }
        $slug = strtolower(trim(preg_replace('/[^a-z0-9]+/i', '-', $name) ?? '', '-'));
        $pdo->prepare('INSERT IGNORE INTO genres (slug, name) VALUES (?, ?)')->execute([$slug, $name]);
        Security::logAdminAction($pdo, $admin['id'], 'genre_created', 'genre', $slug, $name);
        Security::json(['genres' => CatalogService::fetchGenres($pdo)]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/genres/(\d+)$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'edit_movies');
        $gid = (int) $m[1];
        $pdo->prepare('DELETE FROM genres WHERE id = ?')->execute([$gid]);
        Security::logAdminAction($pdo, $admin['id'], 'genre_deleted', 'genre', (string) $gid);
        Security::json(['genres' => CatalogService::fetchGenres($pdo)]);
    }

    if ($method === 'PUT' && preg_match('#^/admin/users/(\d+)/permissions$#', $path, $m)) {
        $actor = AuthService::requirePermission($pdo, 'change_user_roles');
        $targetId = (int) $m[1];
        $b = Security::getJsonBody();
        $incoming = $b['permissions'] ?? [];
        $uStmt = $pdo->prepare('SELECT r.slug AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? LIMIT 1');
        $uStmt->execute([$targetId]);
        $targetRole = $uStmt->fetchColumn();
        if (!$targetRole) {
            Security::json(['error' => 'User not found.'], 404);
        }
        if ($targetRole === 'super_admin') {
            Security::json(['error' => 'Super Admin inherently holds all permissions.'], 400);
        }
        if ($targetRole === 'admin' && $actor['role'] !== 'super_admin') {
            Security::json(['error' => 'Only Super Admin can customize Admin permissions.'], 403);
        }
        $permStmt = $pdo->prepare('SELECT id FROM permissions WHERE slug = ? LIMIT 1');
        $upsert = $pdo->prepare(
            'INSERT INTO user_permissions (user_id, permission_id, is_granted, granted_by) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE is_granted = VALUES(is_granted), granted_by = VALUES(granted_by)'
        );
        $del = $pdo->prepare('DELETE FROM user_permissions WHERE user_id = ? AND permission_id = ?');
        foreach ($incoming as $slug => $val) {
            if (in_array($slug, AuthService::ADMIN_LEVEL_PERMISSIONS, true) && $actor['role'] !== 'super_admin') {
                Security::json(['error' => 'Only Super Admin can assign admin-level permissions.'], 403);
            }
            $permStmt->execute([$slug]);
            $pid = $permStmt->fetchColumn();
            if (!$pid) continue;
            if ($val === null) {
                $del->execute([$targetId, $pid]);
            } else {
                $upsert->execute([$targetId, $pid, $val ? 1 : 0, $actor['id']]);
            }
        }
        Security::logAdminAction($pdo, $actor['id'], 'user_permissions_updated', 'user', (string) $targetId);
        Security::json(['user' => AuthService::fetchUserPublic($pdo, $targetId)]);
    }

    if ($method === 'GET' && $path === '/admin/resolution-defaults') {
        AuthService::requirePermission($pdo, 'manage_downloads');
        require_once __DIR__ . '/../backend/MediaAccessService.php';
        Security::json(['globalResolutionSettings' => MediaAccessService::getGlobalResolutionSettings($pdo)]);
    }

    if ($method === 'PUT' && $path === '/admin/resolution-defaults') {
        $actor = AuthService::requirePermission($pdo, 'manage_downloads');
        require_once __DIR__ . '/../backend/MediaAccessService.php';
        $b = Security::getJsonBody();
        if (array_key_exists('downloadsGlobalEnabled', $b)) {
            $pdo->prepare('UPDATE website_settings SET downloads_global_enabled = ? WHERE id = 1')
                ->execute([!empty($b['downloadsGlobalEnabled']) ? 1 : 0]);
        }
        $stmt = $pdo->prepare(
            'INSERT INTO global_resolution_settings (resolution, default_watch_access, default_download_access) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE default_watch_access = VALUES(default_watch_access), default_download_access = VALUES(default_download_access)'
        );
        foreach ($b['rules'] ?? [] as $resKey => $rule) {
            if (!in_array($resKey, MediaAccessService::RESOLUTIONS, true)) continue;
            $w = ($rule['watchAccess'] ?? 'free') === 'premium' ? 'premium' : 'free';
            $d = in_array($rule['downloadAccess'] ?? 'free', ['free', 'premium', 'disabled'], true) ? $rule['downloadAccess'] : 'free';
            $stmt->execute([$resKey, $w, $d]);
        }
        Security::logAdminAction($pdo, $actor['id'], 'global_resolution_settings_updated', 'settings', 'global');
        Security::json(['globalResolutionSettings' => MediaAccessService::getGlobalResolutionSettings($pdo)]);
    }

    if ($method === 'GET' && $path === '/admin/downloads') {
        AuthService::requirePermission($pdo, 'manage_downloads');
        $rows = $pdo->query('SELECT d.*, u.email AS user_email FROM download_history d LEFT JOIN users u ON u.id = d.user_id ORDER BY d.downloaded_at DESC LIMIT 200')->fetchAll();
        Security::json(['downloadHistory' => $rows]);
    }

    if ($method === 'POST' && $path === '/admin/sources/test') {
        require_once __DIR__ . '/../backend/MediaAccessService.php';
        $b = Security::getJsonBody();
        $url = Security::cleanString($b['url'] ?? '', 700);
        $cat = in_array($b['sourceCategory'] ?? 'mp4', ['mp4', 'hls', 'dash', 'embed'], true) ? $b['sourceCategory'] : 'mp4';
        $domains = MediaAccessService::getAllowedEmbedDomains($pdo);
        Security::json(['result' => MediaAccessService::testExternalSource($url, $cat, $domains)]);
    }

    // Admin: Extreme Video Upload & Multi-Hosting Storage Management (PHP 8.2+ Parity)
    if ($method === 'GET' && $path === '/admin/videos/upload/capacity') {
        AuthService::requirePermission($pdo, 'upload_movies');
        $overview = StorageService::getOverview($pdo);
        Security::json([
            'settings' => $overview['settings'],
            'capacity' => $overview['capacity'],
            'activeSessions' => array_values(array_filter($overview['uploadSessions'], fn($s) => in_array($s['status'], ['uploading', 'paused'], true))),
        ]);
    }
    if ($method === 'POST' && $path === '/admin/videos/upload/init') {
        $actor = AuthService::requirePermission($pdo, 'upload_movies');
        Security::json(StorageService::initChunkUpload($pdo, $actor, Security::getJsonBody()), 201);
    }
    if ($method === 'GET' && preg_match('#^/admin/videos/upload/status/([^/]+)$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'upload_movies');
        $status = StorageService::getChunkUploadStatus($pdo, urldecode($m[1]));
        if (!$status) {
            Security::json(['error' => 'Upload session not found or expired.'], 404);
        }
        Security::json(['session' => $status]);
    }
    if ($method === 'POST' && preg_match('#^/admin/videos/upload/pause/([^/]+)$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'upload_movies');
        Security::json(['ok' => StorageService::pauseChunkUpload($pdo, urldecode($m[1]))]);
    }
    if ($method === 'DELETE' && preg_match('#^/admin/videos/upload/([^/]+)$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'upload_movies');
        Security::json(['ok' => true, 'cancelled' => StorageService::cancelChunkUpload($pdo, urldecode($m[1]))]);
    }
    if ($method === 'POST' && $path === '/admin/videos/upload/chunk') {
        AuthService::requirePermission($pdo, 'upload_movies');
        $uploadId = Security::cleanString((string) ($_POST['uploadId'] ?? $_SERVER['HTTP_X_UPLOAD_ID'] ?? ''), 80);
        $chunkIndex = (int) ($_POST['chunkIndex'] ?? $_SERVER['HTTP_X_CHUNK_INDEX'] ?? -1);
        if ($uploadId === '' || !isset($_FILES['chunk'])) {
            Security::json(['error' => 'uploadId and chunk binary required.'], 400);
        }
        Security::json(StorageService::receiveChunkPart($pdo, $uploadId, $chunkIndex, $_FILES['chunk']));
    }
    if ($method === 'POST' && $path === '/admin/videos/upload/complete') {
        $actor = AuthService::requirePermission($pdo, 'upload_movies');
        Security::json(StorageService::completeChunkUpload($pdo, $actor, Security::getJsonBody()), 201);
    }
    if ($method === 'POST' && $path === '/admin/videos/upload/s3-presign') {
        $actor = AuthService::requirePermission($pdo, 'upload_movies');
        Security::json(StorageService::presignS3Upload($pdo, $actor, Security::getJsonBody()), 201);
    }
    if ($method === 'POST' && $path === '/admin/videos/upload/s3-complete') {
        $actor = AuthService::requirePermission($pdo, 'upload_movies');
        Security::json(StorageService::completeS3Upload($pdo, $actor, Security::getJsonBody()), 201);
    }
    if ($method === 'GET' && $path === '/admin/storage/overview') {
        Security::json(['overview' => StorageService::getOverview($pdo)]);
    }
    if ($method === 'PUT' && $path === '/admin/storage/settings') {
        $actor = AuthService::requirePermission($pdo, 'manage_website_settings');
        Security::json(['overview' => StorageService::saveSettings($pdo, (int) $actor['id'], (string) $actor['role'], Security::getJsonBody())]);
    }
    if ($method === 'POST' && $path === '/admin/storage/cleanup-chunks') {
        AuthService::requirePermission($pdo, 'upload_movies');
        $b = Security::getJsonBody();
        $res = StorageService::cleanupChunks($pdo, !empty($b['forceAll']));
        $res['overview'] = StorageService::getOverview($pdo);
        Security::json($res);
    }
    if ($method === 'POST' && $path === '/admin/storage/validate') {
        Security::json(['validation' => StorageService::validateDeployment($pdo)]);
    }
    if ($method === 'POST' && $path === '/admin/storage/test-s3') {
        $actor = AuthService::requirePermission($pdo, 'manage_website_settings');
        Security::json(['result' => StorageService::testS3Connection($pdo, $actor)]);
    }
    if ($method === 'POST' && $path === '/admin/storage/backup') {
        $actor = AuthService::requirePermission($pdo, 'manage_website_settings');
        Security::json(['manifest' => StorageService::buildBackupManifest($pdo, (int) $actor['id'])]);
    }
    if ($method === 'DELETE' && preg_match('#^/admin/storage/files/([^/]+)$#', $path, $m)) {
        $actor = AuthService::requirePermission($pdo, 'delete_movies');
        Security::json(StorageService::deleteStoredFile($pdo, (int) $actor['id'], urldecode($m[1]), ($_GET['force'] ?? '') === '1'));
    }
    if ($method === 'DELETE' && preg_match('#^/admin/storage/sessions/([^/]+)$#', $path, $m)) {
        AuthService::requirePermission($pdo, 'upload_movies');
        $uid = urldecode($m[1]);
        StorageService::cancelChunkUpload($pdo, $uid);
        $pdo->prepare('DELETE FROM video_upload_sessions WHERE upload_id = ?')->execute([$uid]);
        Security::json(['ok' => true, 'overview' => StorageService::getOverview($pdo)]);
    }
    if ($method === 'DELETE' && $path === '/admin/storage/logs') {
        AuthService::requirePermission($pdo, 'manage_website_settings');
        $pdo->exec('TRUNCATE TABLE storage_error_logs');
        Security::json(['ok' => true, 'overview' => StorageService::getOverview($pdo)]);
    }

    if ($method === 'POST' && preg_match('#^/admin/deposits/(\d+)/refund$#', $path, $m)) {
        $actor = AuthService::requirePermission($pdo, 'manage_payments');
        $b = Security::getJsonBody();
        Security::json(WalletService::refundDeposit($pdo, (int) $actor['id'], (int) $m[1], (string) ($b['note'] ?? '')));
    }

    if ($method === 'GET' && $path === '/admin/deposits/export.csv') {
        AuthService::requirePermission($pdo, 'manage_payments');
        $rows = $pdo->query(
            'SELECT d.reference_code, u.email, d.amount, d.status, d.tx_reference, d.created_at
             FROM deposit_requests d JOIN users u ON u.id = d.user_id ORDER BY d.id DESC LIMIT 2000'
        )->fetchAll();
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="cinastar-deposits.csv"');
        $out = fopen('php://output', 'w');
        fputcsv($out, ['Reference', 'Email', 'AmountUSD', 'Status', 'TxReference', 'CreatedAt']);
        foreach ($rows as $r) {
            fputcsv($out, [$r['reference_code'], $r['email'], $r['amount'], $r['status'], $r['tx_reference'] ?? '', $r['created_at']]);
        }
        fclose($out);
        exit;
    }
}

if ($method === 'POST' && $path === '/auth/refresh') {
    $rotated = AuthService::rotateRefreshToken($pdo);
    if (!$rotated) {
        Security::json(['error' => 'Refresh token invalid or expired.'], 401);
    }
    Security::json($rotated);
}

if ($method === 'GET' && preg_match('#^/catalog/access/(movie|series)/([^/]+)$#', $path, $m)) {
    require_once __DIR__ . '/../backend/MediaAccessService.php';
    $user = AuthService::getAuthenticatedUser($pdo);
    $epCode = isset($_GET['episodeCode']) ? Security::cleanString((string) $_GET['episodeCode'], 32) : null;
    $access = MediaAccessService::resolveTargetAccess($pdo, $user, $m[1], urldecode($m[2]), $epCode ?: null);
    if (!$access) {
        Security::json(['error' => 'Title not found'], 404);
    }
    Security::json(['access' => $access]);
}

Security::json(['error' => 'API route not found: ' . $path], 404);
