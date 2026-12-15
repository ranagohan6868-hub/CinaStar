<?php
declare(strict_types=1);

final class MediaAccessService
{
    public const RESOLUTIONS = ['240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'];

    private static function tokenSecret(): string
    {
        $env = cinamax_env('MEDIA_TOKEN_SECRET', '');
        if (is_string($env) && strlen(trim($env)) >= 16) {
            return trim($env);
        }
        return hash('sha256', (string) cinamax_env('APP_KEY', __DIR__ . '_cinamax_media_key'));
    }

    public static function signToken(array $payload, int $ttlSeconds = 1800): string
    {
        $payload['exp'] = time() + $ttlSeconds;
        $body = rtrim(strtr(base64_encode(json_encode($payload, JSON_UNESCAPED_SLASHES)), '+/', '-_'), '=');
        $sig = rtrim(strtr(base64_encode(hash_hmac('sha256', $body, self::tokenSecret(), true)), '+/', '-_'), '=');
        return $body . '.' . $sig;
    }

    public static function verifyToken(string $token): ?array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 2) {
            return null;
        }
        [$body, $sig] = $parts;
        $expected = rtrim(strtr(base64_encode(hash_hmac('sha256', $body, self::tokenSecret(), true)), '+/', '-_'), '=');
        if (!hash_equals($expected, $sig)) {
            return null;
        }
        $decoded = json_decode(base64_decode(strtr($body, '-_', '+/')), true);
        if (!is_array($decoded) || (int) ($decoded['exp'] ?? 0) < time()) {
            return null;
        }
        return $decoded;
    }

    public static function getGlobalResolutionSettings(PDO $pdo): array
    {
        $defaults = [
            '240p' => ['watchAccess' => 'free', 'downloadAccess' => 'free'],
            '360p' => ['watchAccess' => 'free', 'downloadAccess' => 'free'],
            '480p' => ['watchAccess' => 'free', 'downloadAccess' => 'free'],
            '720p' => ['watchAccess' => 'free', 'downloadAccess' => 'free'],
            '1080p' => ['watchAccess' => 'premium', 'downloadAccess' => 'premium'],
            '1440p' => ['watchAccess' => 'premium', 'downloadAccess' => 'premium'],
            '2160p' => ['watchAccess' => 'premium', 'downloadAccess' => 'premium'],
        ];
        $globalDl = true;
        try {
            $siteDl = $pdo->query('SELECT downloads_global_enabled FROM website_settings WHERE id = 1')->fetchColumn();
            if ($siteDl !== false) {
                $globalDl = (bool) $siteDl;
            }
            foreach ($pdo->query('SELECT * FROM global_resolution_settings')->fetchAll() as $row) {
                $res = (string) $row['resolution'];
                if (isset($defaults[$res])) {
                    $defaults[$res] = [
                        'watchAccess' => $row['default_watch_access'] === 'premium' ? 'premium' : 'free',
                        'downloadAccess' => in_array($row['default_download_access'], ['free', 'premium', 'disabled'], true)
                            ? $row['default_download_access']
                            : 'free',
                    ];
                }
            }
        } catch (Throwable $e) {
            // Fallback to defaults if migration not yet applied
        }
        return ['downloadsGlobalEnabled' => $globalDl, 'rules' => $defaults];
    }

    public static function getAllowedEmbedDomains(PDO $pdo): array
    {
        $defaults = ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'iframe.mediadelivery.net'];
        try {
            $json = $pdo->query('SELECT allowed_embed_domains_json FROM website_settings WHERE id = 1')->fetchColumn();
            if (is_string($json) && $json !== '') {
                $decoded = json_decode($json, true);
                if (is_array($decoded) && count($decoded) > 0) {
                    return array_values(array_map('strtolower', array_filter($decoded, 'is_string')));
                }
            }
        } catch (Throwable $e) {
            // Column may not exist prior to migration 0005
        }
        return $defaults;
    }

    public static function isEmbedDomainAllowed(?string $url, array $allowedDomains): bool
    {
        if (!$url) return false;
        $parts = parse_url(trim($url));
        if (!$parts || strtolower((string) ($parts['scheme'] ?? '')) !== 'https') {
            return false;
        }
        $host = strtolower((string) ($parts['host'] ?? ''));
        if ($host === '') return false;
        foreach ($allowedDomains as $domain) {
            $d = strtolower(trim($domain));
            if ($d !== '' && ($host === $d || str_ends_with($host, '.' . $d))) {
                return true;
            }
        }
        return false;
    }

    public static function mimeForFormat(string $format, string $category = 'mp4'): string
    {
        $fmt = strtolower($format);
        if ($fmt === 'm3u8' || $category === 'hls') return 'application/vnd.apple.mpegurl';
        if ($fmt === 'mpd' || $category === 'dash') return 'application/dash+xml';
        if ($fmt === 'webm') return 'video/webm';
        if ($fmt === 'mkv') return 'video/x-matroska';
        if ($fmt === 'embed' || $category === 'embed') return 'text/html';
        return 'video/mp4';
    }

    public static function testExternalSource(string $url, string $category, array $allowedEmbedDomains): array
    {
        $trimmed = trim($url);
        if ($trimmed === '') {
            return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'message' => 'Source URL is empty.'];
        }
        if ($category === 'embed' && !self::isEmbedDomainAllowed($trimmed, $allowedEmbedDomains)) {
            return [
                'ok' => false,
                'playable' => false,
                'sourceCategory' => $category,
                'message' => 'Embed URL must use HTTPS and match a domain in Admin Allowed Embed Domains.',
            ];
        }
        $parts = parse_url($trimmed);
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower((string) ($parts['host'] ?? ''));
        if (!in_array($scheme, ['http', 'https'], true) || $host === '' || !empty($parts['user']) || !empty($parts['pass'])) {
            return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'message' => 'Invalid or unsafe URL scheme/credentials.'];
        }
        if ($host === 'localhost' || str_ends_with($host, '.localhost') || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
            return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'message' => 'Internal/loopback hostnames are blocked.'];
        }
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (@gethostbynamel($host) ?: []);
        if (count($ips) === 0) {
            return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'message' => 'Hostname could not be resolved.'];
        }
        foreach ($ips as $ip) {
            if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'message' => 'Private or reserved IP targets are blocked.'];
            }
        }
        $ch = curl_init($trimmed);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_TIMEOUT => 7,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_USERAGENT => 'CinaStar-SourceVerifier/1.0',
            CURLOPT_RANGE => $category === 'mp4' ? '0-4095' : '0-12287',
        ]);
        $body = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $ctype = curl_getinfo($ch, CURLINFO_CONTENT_TYPE) ?: null;
        curl_close($ch);
        if ($status < 200 || $status >= 400 || $body === false) {
            return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'httpStatus' => $status, 'message' => 'Source server returned HTTP ' . $status . '.'];
        }
        $sample = substr((string) $body, 0, 4096);
        if ($category === 'hls' && !str_contains($sample, '#EXTM3U')) {
            return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'httpStatus' => $status, 'message' => 'Response is not a valid #EXTM3U playlist.'];
        }
        if ($category === 'dash' && !str_contains($sample, '<MPD')) {
            return ['ok' => false, 'playable' => false, 'sourceCategory' => $category, 'httpStatus' => $status, 'message' => 'Response is not a valid <MPD manifest.'];
        }
        return [
            'ok' => true,
            'playable' => true,
            'sourceCategory' => $category,
            'httpStatus' => $status,
            'contentType' => $ctype,
            'message' => strtoupper($category) . ' source reachable (HTTP ' . $status . ').',
        ];
    }

    private static function fetchSourcesForTarget(PDO $pdo, string $targetType, int $targetId): array
    {
        try {
            $col = $targetType === 'movie' ? 'movie_id' : 'episode_id';
            $stmt = $pdo->prepare("SELECT * FROM movie_sources WHERE {$col} = ? AND is_active = 1 ORDER BY is_default DESC, priority ASC, id ASC");
            $stmt->execute([$targetId]);
            $rows = $stmt->fetchAll();
            if ($rows) {
                return $rows;
            }
        } catch (Throwable $e) {
            // Fall back to legacy video_sources table before migration 0005 runs
        }
        $legacyType = $targetType === 'movie' ? 'movie' : 'episode';
        $sourcesStmt = $pdo->prepare("SELECT * FROM video_sources WHERE target_type = ? AND target_id = ? AND status = 'active'");
        $sourcesStmt->execute([$legacyType, $targetId]);
        return $sourcesStmt->fetchAll();
    }

    public static function resolveTargetAccess(
        PDO $pdo,
        ?array $user,
        string $targetType,
        string $idOrSlug,
        ?string $episodeCode = null
    ): ?array {
        $global = self::getGlobalResolutionSettings($pdo);
        $globalDl = $global['downloadsGlobalEnabled'];
        $globalRules = $global['rules'];
        $allowedEmbedDomains = self::getAllowedEmbedDomains($pdo);

        $isSuperAdmin = $user && $user['role'] === 'super_admin';
        $isStaff = $user && in_array($user['role'], ['super_admin', 'admin', 'moderator'], true);
        $hasPremium = $isStaff || ($user && ($user['role'] === 'premium_user' || !empty($user['activeSubscription'])));

        if ($targetType === 'movie') {
            $stmt = $pdo->prepare('SELECT * FROM movies WHERE slug = ? OR id = ? LIMIT 1');
            $stmt->execute([$idOrSlug, is_numeric($idOrSlug) ? (int) $idOrSlug : -1]);
            $movie = $stmt->fetch();
            if (!$movie) {
                return null;
            }
            $dbId = (int) $movie['id'];
            $title = (string) $movie['title'];
            $canonicalId = (string) $movie['slug'];
            $titleDl = (bool) ($movie['downloads_enabled'] ?? 1);
            $titlePrem = (bool) ($movie['is_premium'] ?? 0);
            $trailerUrl = $movie['trailer_url'] ?? null;
            $defaultQuality = (string) ($movie['default_quality'] ?? 'auto');
            $posterUrl = $movie['poster_path'] ?? null;
            $backdropUrl = $movie['backdrop_path'] ?? null;
            $year = (string) ($movie['release_year'] ?? '');
            $duration = (string) ($movie['duration'] ?? '');
            $languages = (string) ($movie['languages'] ?? 'Original');
            $rating = (string) ($movie['imdb_rating'] ?? $movie['rating'] ?? '');
            $synopsis = (string) ($movie['synopsis'] ?? '');

            $sources = self::fetchSourcesForTarget($pdo, 'movie', $dbId);

            $rulesStmt = $pdo->prepare('SELECT * FROM movie_resolution_access WHERE movie_id = ?');
            $rulesStmt->execute([$dbId]);
            $itemRules = [];
            foreach ($rulesStmt->fetchAll() as $r) {
                $itemRules[$r['resolution']] = [
                    'watchAccess' => $r['watch_access'],
                    'downloadAccess' => $r['download_access'],
                ];
            }
            $subStmt = $pdo->prepare("SELECT id, language, label, subtitle_url AS url FROM movie_subtitles WHERE target_type = 'movie' AND target_id = ?");
            $subStmt->execute([$dbId]);
            $subtitles = $subStmt->fetchAll();
        } else {
            $stmt = $pdo->prepare('SELECT * FROM series WHERE slug = ? OR id = ? LIMIT 1');
            $stmt->execute([$idOrSlug, is_numeric($idOrSlug) ? (int) $idOrSlug : -1]);
            $series = $stmt->fetch();
            if (!$series) {
                return null;
            }
            $epStmt = $episodeCode
                ? $pdo->prepare('SELECT e.* FROM episodes e JOIN seasons s ON s.id = e.season_id WHERE s.series_id = ? AND e.code = ? LIMIT 1')
                : $pdo->prepare('SELECT e.* FROM episodes e JOIN seasons s ON s.id = e.season_id WHERE s.series_id = ? ORDER BY s.season_number ASC, e.episode_number ASC LIMIT 1');
            $epStmt->execute($episodeCode ? [(int) $series['id'], $episodeCode] : [(int) $series['id']]);
            $ep = $epStmt->fetch();
            if (!$ep) {
                return null;
            }
            $dbId = (int) $ep['id'];
            $canonicalId = (string) $series['slug'];
            $title = $series['title'] . ' · ' . $ep['code'] . ': ' . $ep['title'];
            $titleDl = (bool) ($series['downloads_enabled'] ?? 1) && (bool) ($ep['downloads_enabled'] ?? 1);
            $titlePrem = (bool) ($ep['is_premium'] ?? $series['is_premium'] ?? 0);
            $trailerUrl = $series['trailer_url'] ?? null;
            $defaultQuality = 'auto';
            $posterUrl = $series['poster_path'] ?? null;
            $backdropUrl = $ep['thumbnail_path'] ?? $series['backdrop_path'] ?? null;
            $year = (string) ($series['release_year'] ?? '');
            $duration = (string) ($ep['duration'] ?? '');
            $languages = (string) ($series['language'] ?? 'Original');
            $rating = (string) ($series['rating'] ?? '');
            $synopsis = (string) ($ep['synopsis'] ?? $series['synopsis'] ?? '');

            $sources = self::fetchSourcesForTarget($pdo, 'episode', $dbId);

            $rulesStmt = $pdo->prepare('SELECT * FROM episode_resolution_access WHERE episode_id = ?');
            $rulesStmt->execute([$dbId]);
            $itemRules = [];
            foreach ($rulesStmt->fetchAll() as $r) {
                $itemRules[$r['resolution']] = [
                    'watchAccess' => $r['watch_access'],
                    'downloadAccess' => $r['download_access'],
                ];
            }
            $subStmt = $pdo->prepare("SELECT id, language, label, subtitle_url AS url FROM movie_subtitles WHERE target_type = 'episode' AND target_id = ?");
            $subStmt->execute([$dbId]);
            $subtitles = $subStmt->fetchAll();
        }

        $resolved = [];
        foreach ($sources as $src) {
            $resKey = (string) $src['resolution'];
            $perRule = $itemRules[$resKey] ?? null;
            $gRule = $globalRules[$resKey] ?? ['watchAccess' => 'free', 'downloadAccess' => 'free'];

            $watchRule = $perRule['watchAccess'] ?? (($titlePrem && in_array($resKey, ['1080p', '1440p', '2160p'], true)) ? 'premium' : $gRule['watchAccess']);
            $dlRule = (!$globalDl || !$titleDl) ? 'disabled' : ($perRule['downloadAccess'] ?? (($titlePrem && in_array($resKey, ['1080p', '1440p', '2160p'], true)) ? 'premium' : $gRule['downloadAccess']));

            $sourceType = (string) ($src['source_type'] ?? 'url');
            $videoFmt = (string) ($src['video_format'] ?? 'mp4');
            $sourceCategory = $sourceType === 'embed' || $videoFmt === 'embed' ? 'embed' : ($videoFmt === 'm3u8' ? 'hls' : ($videoFmt === 'mpd' ? 'dash' : 'mp4'));
            $streamUrl = $src['stream_url'] ?? $src['external_url'] ?? null;
            $embedUrl = $src['embed_url'] ?? ($sourceType === 'embed' ? $streamUrl : null);
            $downloadUrl = $src['download_url'] ?? (in_array($videoFmt, ['mp4', 'webm', 'mkv'], true) ? $streamUrl : null);
            $embedAllowed = $sourceType === 'embed' ? self::isEmbedDomainAllowed($embedUrl, $allowedEmbedDomains) : true;
            $hasDownloadUrl = ($sourceType === 'upload' && (!empty($src['storage_key']) || !empty($src['s3_key']))) || !empty($downloadUrl);

            $watchAllowed = ($sourceType !== 'embed' || $embedAllowed) && ($isSuperAdmin || ($src['watch_enabled'] && ($isStaff || $watchRule === 'free' || $hasPremium)));
            $dlAllowed = $hasDownloadUrl && $sourceType !== 'embed' && $src['download_enabled'] && $globalDl && $titleDl && $dlRule !== 'disabled' && ($isStaff || $dlRule === 'free' || $hasPremium);

            $resolved[] = [
                'resolution' => $resKey,
                'sourceId' => (string) $src['id'],
                'sourceType' => $sourceType,
                'sourceCategory' => $sourceCategory,
                'sourceLabel' => (string) ($src['source_label'] ?? ($resKey . ' ' . strtoupper($sourceCategory))),
                'providerName' => (string) ($src['provider_name'] ?? 'Primary Server'),
                'fileSizeBytes' => (int) ($src['file_size_bytes'] ?? 0),
                'fileSizeLabel' => (string) ($src['file_size'] ?? $src['file_size_label'] ?? '0 MB'),
                'videoFormat' => $videoFmt,
                'mimeType' => self::mimeForFormat($videoFmt, $sourceCategory),
                'language' => (string) ($src['language'] ?? 'Original'),
                'audioQuality' => (string) ($src['audio_quality'] ?? 'AAC 2.0'),
                'priority' => (int) ($src['priority'] ?? 10),
                'isDefault' => (bool) ($src['is_default'] ?? 0),
                'hasDownloadUrl' => $hasDownloadUrl,
                'embedAllowed' => $embedAllowed,
                'watchAccessRule' => $watchRule,
                'downloadAccessRule' => $dlRule,
                'watchAllowed' => $watchAllowed,
                'downloadAllowed' => $dlAllowed,
                'lockReason' => $watchAllowed ? null : ($sourceType === 'embed' && !$embedAllowed ? 'Embed domain not allowlisted' : "Requires Premium plan for {$resKey} playback"),
            ];
        }

        return [
            'targetType' => $targetType,
            'targetId' => $canonicalId,
            'slug' => $canonicalId,
            'episodeCode' => $episodeCode,
            'title' => $title,
            'year' => $year,
            'duration' => $duration,
            'languages' => $languages,
            'rating' => $rating,
            'synopsis' => $synopsis,
            'posterUrl' => $posterUrl,
            'backdropUrl' => $backdropUrl,
            'trailerUrl' => $trailerUrl,
            'defaultQuality' => $defaultQuality,
            'allowedEmbedDomains' => $allowedEmbedDomains,
            'downloadsEnabled' => $globalDl && $titleDl,
            'resumePositionSec' => 0,
            'durationSec' => 0,
            'subtitles' => $subtitles,
            'resolutions' => $resolved,
        ];
    }
}
