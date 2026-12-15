<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/hosting.php';
require_once __DIR__ . '/Security.php';

final class StorageService
{
    public const ALLOWED_VIDEO_EXT = ['mp4', 'webm', 'mkv', 'm3u8', 'mpd'];

    public static function formatMbLabel(float $mb): string
    {
        if (!is_finite($mb) || $mb <= 0) {
            return '0 MB';
        }
        if ($mb >= 1024 * 1024 * 1024) {
            return number_format($mb / (1024 * 1024 * 1024), 2) . ' PB';
        }
        if ($mb >= 1024 * 1024) {
            return number_format($mb / (1024 * 1024), 2) . ' TB';
        }
        if ($mb >= 1024) {
            return number_format($mb / 1024, 2) . ' GB';
        }
        return number_format($mb, 0) . ' MB';
    }

    public static function formatBytesLabel(int $bytes): string
    {
        if ($bytes <= 0) {
            return '0 MB';
        }
        if ($bytes >= 1024 * 1024 * 1024) {
            return number_format($bytes / (1024 * 1024 * 1024), 2) . ' GB';
        }
        if ($bytes >= 1024 * 1024) {
            return (string) round($bytes / (1024 * 1024)) . ' MB';
        }
        return max(1, (int) round($bytes / 1024)) . ' KB';
    }

    public static function getSettings(PDO $pdo): array
    {
        $defaults = [
            'appEnvironment' => cinamax_app_environment(),
            'hostingProfile' => cinamax_env('HOSTING_PROFILE', 'auto') ?: 'auto',
            'activeProvider' => strtolower((string) cinamax_env('VIDEO_STORAGE_PROVIDER', 'local')) === 's3' ? 's3' : 'local',
            'localStoragePath' => (string) cinamax_env('VIDEO_STORAGE_PATH', ''),
            'tempChunkPath' => (string) cinamax_env('VIDEO_TEMP_CHUNK_PATH', ''),
            'configuredMaxUploadMb' => max(50, min(CINAMAX_APP_CEILING_MB, (int) (cinamax_env('MAX_VIDEO_UPLOAD_MB', (string) CINAMAX_APP_CEILING_MB)))),
            'chunkSizeMb' => max(1, min(64, (int) (cinamax_env('VIDEO_CHUNK_SIZE_MB', '4')))),
            'chunkRetentionHours' => max(1, min(720, (int) (cinamax_env('VIDEO_CHUNK_RETENTION_HOURS', '24')))),
            'proxyBodyLimitMb' => max(0, (int) (cinamax_env('PROXY_MAX_BODY_MB', '0'))),
            'uploadRateLimitPerHour' => max(0, (int) (cinamax_env('UPLOAD_RATE_LIMIT_PER_HOUR', '120'))),
            'storageQuotaGb' => max(0, (int) (cinamax_env('STORAGE_QUOTA_GB', '0'))),
            'enableBackgroundProbe' => true,
            's3' => [
                'endpoint' => (string) cinamax_env('S3_ENDPOINT', ''),
                'region' => (string) (cinamax_env('S3_REGION', 'us-east-1') ?: 'us-east-1'),
                'bucket' => (string) cinamax_env('S3_BUCKET', ''),
                'publicBaseUrl' => (string) cinamax_env('S3_PUBLIC_BASE_URL', ''),
                'forcePathStyle' => strtolower((string) cinamax_env('S3_FORCE_PATH_STYLE', 'true')) !== 'false',
                'maxObjectSizeGb' => 5000,
                'hasCredentials' => cinamax_s3_has_credentials(),
            ],
            'updatedAt' => gmdate('c'),
        ];

        try {
            $row = $pdo->query('SELECT * FROM storage_settings WHERE id = 1 LIMIT 1')->fetch();
            if ($row) {
                $defaults['appEnvironment'] = (string) ($row['app_environment'] ?: $defaults['appEnvironment']);
                $defaults['hostingProfile'] = (string) ($row['hosting_profile'] ?: 'auto');
                $defaults['activeProvider'] = ($row['active_provider'] ?? 'local') === 's3' ? 's3' : 'local';
                $defaults['localStoragePath'] = (string) ($row['local_storage_path'] ?? '');
                $defaults['tempChunkPath'] = (string) ($row['temp_chunk_path'] ?? '');
                $defaults['configuredMaxUploadMb'] = max(50, min(CINAMAX_APP_CEILING_MB, (int) ($row['configured_max_upload_mb'] ?? CINAMAX_APP_CEILING_MB)));
                $defaults['chunkSizeMb'] = max(1, min(64, (int) ($row['chunk_size_mb'] ?? 4)));
                $defaults['chunkRetentionHours'] = max(1, min(720, (int) ($row['chunk_retention_hours'] ?? 24)));
                $defaults['proxyBodyLimitMb'] = max(0, (int) ($row['proxy_body_limit_mb'] ?? 0));
                $defaults['uploadRateLimitPerHour'] = max(0, (int) ($row['upload_rate_limit_per_hour'] ?? 120));
                $defaults['storageQuotaGb'] = max(0, (int) ($row['storage_quota_gb'] ?? 0));
                $defaults['enableBackgroundProbe'] = (bool) ($row['enable_background_probe'] ?? 1);
                $defaults['s3']['endpoint'] = (string) ($row['s3_endpoint'] ?? $defaults['s3']['endpoint']);
                $defaults['s3']['region'] = (string) ($row['s3_region'] ?? $defaults['s3']['region']);
                $defaults['s3']['bucket'] = (string) ($row['s3_bucket'] ?? $defaults['s3']['bucket']);
                $defaults['s3']['publicBaseUrl'] = (string) ($row['s3_public_base_url'] ?? $defaults['s3']['publicBaseUrl']);
                $defaults['s3']['forcePathStyle'] = (bool) ($row['s3_force_path_style'] ?? 1);
                $defaults['updatedAt'] = (string) ($row['updated_at'] ?? gmdate('c'));
            }
        } catch (Throwable $e) {
            // Table may not be migrated yet; use env defaults cleanly
        }

        $paths = cinamax_resolve_storage_paths($defaults);
        $detected = cinamax_detect_hosting_profile();
        $defaults['detectedHostingProfile'] = $defaults['hostingProfile'] === 'auto' ? $detected : $defaults['hostingProfile'];
        $defaults['runtimeEngine'] = 'php-mysql';
        $defaults['resolvedLocalPath'] = $paths['resolvedLocalPath'];
        $defaults['resolvedTempChunkPath'] = $paths['resolvedTempChunkPath'];
        $defaults['outsideWebRoot'] = $paths['outsideWebRoot'];
        $defaults['s3']['hasCredentials'] = cinamax_s3_has_credentials() && $defaults['s3']['bucket'] !== '' && $defaults['s3']['endpoint'] !== '';

        return $defaults;
    }

    public static function saveSettings(PDO $pdo, int $adminId, string $role, array $body): array
    {
        if (!in_array($role, ['super_admin', 'admin'], true)) {
            Security::json(['error' => 'Only Admin or Super Admin can modify hosting and storage settings.'], 403);
        }

        $cur = self::getSettings($pdo);
        $appEnv = in_array($body['appEnvironment'] ?? '', ['development', 'staging', 'production'], true)
            ? (string) $body['appEnvironment']
            : $cur['appEnvironment'];
        $validProfiles = array_column(cinamax_hosting_profiles(), 'id');
        $profile = in_array($body['hostingProfile'] ?? '', $validProfiles, true)
            ? (string) $body['hostingProfile']
            : $cur['hostingProfile'];
        $provider = ($body['activeProvider'] ?? $cur['activeProvider']) === 's3' ? 's3' : 'local';

        $localPath = isset($body['localStoragePath']) ? Security::cleanString((string) $body['localStoragePath'], 300) : $cur['localStoragePath'];
        $tempPath = isset($body['tempChunkPath']) ? Security::cleanString((string) $body['tempChunkPath'], 300) : $cur['tempChunkPath'];

        $checkWebPath = static function (string $val, string $label): void {
            $norm = strtolower(str_replace('\\', '/', trim($val)));
            if ($norm === '') return;
            $stripped = str_starts_with($norm, '../') ? substr($norm, 3) : $norm;
            if (str_contains($stripped, '..')) {
                Security::json(['error' => "{$label} contains disallowed path traversal segments (..)."], 400);
            }
            $sysBlocked = ['/etc', '/bin', '/sbin', '/usr', '/boot', '/dev', '/proc', '/sys', '/root', 'c:/windows'];
            foreach ($sysBlocked as $prefix) {
                if ($norm === $prefix || str_starts_with($norm, $prefix . '/')) {
                    Security::json(['error' => "{$label} cannot point to protected operating system directories."], 400);
                }
            }
            if (str_contains($norm, '/uploads') || str_starts_with($norm, 'uploads') || str_contains($norm, '/dist') || str_starts_with($norm, 'dist')) {
                Security::json(['error' => "{$label} cannot reside inside public web directories (uploads/ or dist/)."], 400);
            }
        };
        $checkWebPath($localPath, 'Local video storage path');
        $checkWebPath($tempPath, 'Temporary chunk path');

        $maxMb = (int) ($body['configuredMaxUploadMb'] ?? $cur['configuredMaxUploadMb']);
        $maxMb = max(50, min(CINAMAX_APP_CEILING_MB, $maxMb));
        $chunkMb = max(1, min(64, (int) ($body['chunkSizeMb'] ?? $cur['chunkSizeMb'])));
        $retention = max(1, min(720, (int) ($body['chunkRetentionHours'] ?? $cur['chunkRetentionHours'])));
        $proxyLimit = max(0, min(102400, (int) ($body['proxyBodyLimitMb'] ?? $cur['proxyBodyLimitMb'])));
        $rateLimit = max(0, min(10000, (int) ($body['uploadRateLimitPerHour'] ?? $cur['uploadRateLimitPerHour'])));
        $quotaGb = max(0, min(1000000, (int) ($body['storageQuotaGb'] ?? $cur['storageQuotaGb'])));
        $probe = array_key_exists('enableBackgroundProbe', $body) ? (!empty($body['enableBackgroundProbe']) ? 1 : 0) : (!empty($cur['enableBackgroundProbe']) ? 1 : 0);

        $s3 = is_array($body['s3'] ?? null) ? $body['s3'] : [];
        $s3Endpoint = Security::cleanString((string) ($s3['endpoint'] ?? $cur['s3']['endpoint']), 255);
        if ($s3Endpoint !== '' && !preg_match('#^https?://[a-zA-Z0-9.-]+#i', $s3Endpoint)) {
            Security::json(['error' => 'S3 Endpoint must start with https:// or http://'], 400);
        }

        $pdo->prepare(
            'INSERT INTO storage_settings (id, app_environment, hosting_profile, active_provider, local_storage_path, temp_chunk_path,
                configured_max_upload_mb, chunk_size_mb, chunk_retention_hours, proxy_body_limit_mb, upload_rate_limit_per_hour, storage_quota_gb,
                s3_endpoint, s3_region, s3_bucket, s3_public_base_url, s3_force_path_style, enable_background_probe)
             VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                app_environment = VALUES(app_environment),
                hosting_profile = VALUES(hosting_profile),
                active_provider = VALUES(active_provider),
                local_storage_path = VALUES(local_storage_path),
                temp_chunk_path = VALUES(temp_chunk_path),
                configured_max_upload_mb = VALUES(configured_max_upload_mb),
                chunk_size_mb = VALUES(chunk_size_mb),
                chunk_retention_hours = VALUES(chunk_retention_hours),
                proxy_body_limit_mb = VALUES(proxy_body_limit_mb),
                upload_rate_limit_per_hour = VALUES(upload_rate_limit_per_hour),
                storage_quota_gb = VALUES(storage_quota_gb),
                s3_endpoint = VALUES(s3_endpoint),
                s3_region = VALUES(s3_region),
                s3_bucket = VALUES(s3_bucket),
                s3_public_base_url = VALUES(s3_public_base_url),
                s3_force_path_style = VALUES(s3_force_path_style),
                enable_background_probe = VALUES(enable_background_probe)'
        )->execute([
            $appEnv,
            $profile,
            $provider,
            $localPath,
            $tempPath,
            $maxMb,
            $chunkMb,
            $retention,
            $proxyLimit,
            $rateLimit,
            $quotaGb,
            $s3Endpoint ?: null,
            Security::cleanString((string) ($s3['region'] ?? $cur['s3']['region']), 64) ?: 'us-east-1',
            Security::cleanString((string) ($s3['bucket'] ?? $cur['s3']['bucket']), 128) ?: null,
            Security::cleanString((string) ($s3['publicBaseUrl'] ?? $cur['s3']['publicBaseUrl']), 255) ?: null,
            array_key_exists('forcePathStyle', $s3) ? (!empty($s3['forcePathStyle']) ? 1 : 0) : (!empty($cur['s3']['forcePathStyle']) ? 1 : 0),
            $probe,
        ]);

        Security::logAdminAction($pdo, $adminId, 'storage_settings_updated', 'storage', $profile, "provider={$provider}, ceiling={$maxMb}MB");
        return self::getOverview($pdo);
    }

    private static function dirSizeBytes(string $dir, bool $skipChunks = false): int
    {
        if (!is_dir($dir)) {
            return 0;
        }
        $total = 0;
        $items = @scandir($dir);
        if (!$items) {
            return 0;
        }
        foreach ($items as $item) {
            if ($item === '.' || $item === '..') continue;
            if ($skipChunks && $item === '_chunks') continue;
            $full = $dir . DIRECTORY_SEPARATOR . $item;
            if (is_dir($full)) {
                $total += self::dirSizeBytes($full, false);
            } elseif (is_file($full)) {
                $total += (int) @filesize($full);
            }
        }
        return $total;
    }

    public static function detectServerLimits(array $settings): array
    {
        $localDir = $settings['resolvedLocalPath'];
        $chunkDir = $settings['resolvedTempChunkPath'];
        $publicUploads = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads') ?: (dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads');
        @mkdir($localDir, 0750, true);

        $diskTotal = (int) (@disk_total_space($localDir) ?: 0);
        $diskFree = (int) (@disk_free_space($localDir) ?: 0);
        $videosUsed = self::dirSizeBytes($localDir, true);
        $chunksUsed = self::dirSizeBytes($chunkDir, false);
        $publicUsed = self::dirSizeBytes($publicUploads, false);

        $phpLimits = cinamax_detect_php_limits();
        $isS3 = ($settings['activeProvider'] ?? 'local') === 's3';
        $s3Ready = $isS3 && !empty($settings['s3']['hasCredentials']);

        $usableDiskMb = max(0, (int) floor($diskFree / (1024 * 1024)) - 100);
        $configuredMb = max(50, min(CINAMAX_APP_CEILING_MB, (int) ($settings['configuredMaxUploadMb'] ?? CINAMAX_APP_CEILING_MB)));

        $quotaLimitBytes = ((int) ($settings['storageQuotaGb'] ?? 0)) > 0
            ? ((int) $settings['storageQuotaGb']) * 1024 * 1024 * 1024
            : null;
        $quotaRemainingBytes = $quotaLimitBytes !== null ? max(0, $quotaLimitBytes - $videosUsed) : null;
        $quotaRemainingMb = $quotaRemainingBytes !== null ? (int) floor($quotaRemainingBytes / (1024 * 1024)) : null;

        $s3MaxMb = max(1024, ((int) ($settings['s3']['maxObjectSizeGb'] ?? 5000)) * 1024);

        $effectiveChunkMb = (int) ($settings['chunkSizeMb'] ?? 4);
        if (($settings['proxyBodyLimitMb'] ?? 0) > 0) {
            $effectiveChunkMb = min($effectiveChunkMb, max(1, (int) $settings['proxyBodyLimitMb']));
        }
        if ($phpLimits['singleRequestMb'] > 0) {
            $effectiveChunkMb = min($effectiveChunkMb, max(1, $phpLimits['singleRequestMb'] - 1));
        }

        $candidates = [
            ['key' => 'app_ceiling', 'label' => 'Configured Application Ceiling', 'limitMb' => $configuredMb],
        ];
        if (!$isS3) {
            $candidates[] = ['key' => 'disk_space', 'label' => 'Available Local Disk Space', 'limitMb' => $usableDiskMb];
        } else {
            $candidates[] = [
                'key' => 's3_object_limit',
                'label' => $s3Ready ? 'S3-Compatible Object Limit (5 TB)' : 'S3 Credentials Missing (Not Ready)',
                'limitMb' => $s3Ready ? $s3MaxMb : 0,
            ];
        }
        if ($quotaRemainingMb !== null) {
            $candidates[] = ['key' => 'storage_quota', 'label' => 'Configured Storage Vault Quota', 'limitMb' => $quotaRemainingMb];
        }

        $bottleneck = $candidates[0];
        foreach ($candidates as $cand) {
            if ($cand['limitMb'] < $bottleneck['limitMb']) {
                $bottleneck = $cand;
            }
        }
        $effectiveMaxMb = max(0, (int) $bottleneck['limitMb']);
        $effectiveMaxBytes = (int) min((float) PHP_INT_MAX, (float) $effectiveMaxMb * 1024 * 1024);

        $checks = [
            [
                'key' => 'app_ceiling',
                'label' => 'Configured App Maximum Upload Size',
                'layer' => 'application',
                'limitMb' => $configuredMb,
                'rawValue' => number_format($configuredMb) . ' MB (' . self::formatMbLabel((float) $configuredMb) . ')',
                'bypassedByChunking' => false,
                'isBottleneck' => $bottleneck['key'] === 'app_ceiling',
                'status' => $bottleneck['key'] === 'app_ceiling' ? 'bottleneck' : 'ok',
                'notes' => 'Admin-configurable application ceiling up to 99,999,999,999 MB; bounded honestly by disk/S3 hardware.',
            ],
            [
                'key' => 'disk_space',
                'label' => 'Server Filesystem Free Disk Space',
                'layer' => 'filesystem',
                'limitMb' => $usableDiskMb,
                'rawValue' => number_format((int) floor($diskFree / (1024 * 1024))) . ' MB free / ' . number_format((int) floor($diskTotal / (1024 * 1024))) . ' MB total',
                'bypassedByChunking' => false,
                'isBottleneck' => $bottleneck['key'] === 'disk_space',
                'status' => $usableDiskMb < 500 ? 'warning' : ($bottleneck['key'] === 'disk_space' ? 'bottleneck' : 'ok'),
                'notes' => $isS3
                    ? 'Bypassed for S3 direct uploads; local disk holds only fallback/temp buffers.'
                    : 'Real OS free space reported by PHP disk_free_space() (100 MB safety buffer reserved).',
            ],
            [
                'key' => 'php_limits',
                'label' => 'PHP 8.2+ Single-Request INI Limits',
                'layer' => 'php',
                'limitMb' => $phpLimits['singleRequestMb'] ?: null,
                'rawValue' => "upload_max={$phpLimits['upload_max_filesize']}, post_max={$phpLimits['post_max_size']}, mem={$phpLimits['memory_limit']}, chunk={$effectiveChunkMb}MB",
                'bypassedByChunking' => true,
                'isBottleneck' => false,
                'status' => 'bypassed',
                'notes' => "Chunked uploader keeps each POST <= {$effectiveChunkMb} MB, bypassing PHP upload_max_filesize and post_max_size single-file caps.",
            ],
            [
                'key' => 'proxy_body_limit',
                'label' => 'Reverse Proxy / Web Server Body Limit',
                'layer' => 'proxy',
                'limitMb' => ($settings['proxyBodyLimitMb'] ?? 0) > 0 ? (int) $settings['proxyBodyLimitMb'] : null,
                'rawValue' => ($settings['proxyBodyLimitMb'] ?? 0) > 0 ? "{$settings['proxyBodyLimitMb']} MB per HTTP request" : 'Unrestricted / Chunk-Safe',
                'bypassedByChunking' => true,
                'isBottleneck' => false,
                'status' => 'bypassed',
                'notes' => 'Chunk size adapts below reverse proxy body limits automatically.',
            ],
            [
                'key' => 'storage_provider',
                'label' => $isS3 ? 'S3-Compatible Object Storage Limit' : 'Private Local Filesystem Constraints',
                'layer' => 'storage',
                'limitMb' => $isS3 ? $s3MaxMb : null,
                'rawValue' => $isS3
                    ? ($s3Ready ? "{$settings['s3']['maxObjectSizeGb']} GB max object ({$settings['s3']['bucket']})" : 'Not configured (missing S3 credentials)')
                    : (PHP_OS_FAMILY === 'Windows' ? 'NTFS supported (>16 TB); FAT32 caps single files at 4 GB' : 'POSIX ext4/XFS large-file storage outside web root'),
                'bypassedByChunking' => false,
                'isBottleneck' => $bottleneck['key'] === 's3_object_limit',
                'status' => ($isS3 && !$s3Ready) ? 'warning' : ($bottleneck['key'] === 's3_object_limit' ? 'bottleneck' : 'ok'),
                'notes' => $isS3 ? 'Direct presigned S3 upload bypasses Hostinger/Apache/PHP request and disk limits.' : 'Stored securely outside public_html.',
            ],
            [
                'key' => 'database_bigint',
                'label' => 'MySQL 8+ BIGINT UNSIGNED Capacity',
                'layer' => 'database',
                'limitMb' => null,
                'rawValue' => 'BIGINT UNSIGNED (up to 18.4 EB)',
                'bypassedByChunking' => false,
                'isBottleneck' => false,
                'status' => 'ok',
                'notes' => 'Only file metadata is stored in MySQL; binary data streams to disk/S3.',
            ],
        ];

        $recommended = 'Storage capacity is healthy for chunked video uploads.';
        if ($isS3 && !$s3Ready) {
            $recommended = 'Complete S3 bucket, endpoint, and .env credentials (S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY) or switch to Local Storage.';
        } elseif ($bottleneck['key'] === 'disk_space') {
            $recommended = 'Effective limit is bounded by real server disk space (' . self::formatMbLabel((float) $effectiveMaxMb) . ' free). Connect S3-compatible object storage to exceed server disk limits.';
        }

        return [
            'configuredMaxUploadMb' => $configuredMb,
            'configuredMaxUploadFormatted' => number_format($configuredMb) . ' MB (' . self::formatMbLabel((float) $configuredMb) . ')',
            'effectiveMaxUploadMb' => $effectiveMaxMb,
            'effectiveMaxUploadBytes' => $effectiveMaxBytes,
            'effectiveMaxUploadFormatted' => number_format($effectiveMaxMb) . ' MB (' . self::formatMbLabel((float) $effectiveMaxMb) . ')',
            'effectiveChunkSizeMb' => $effectiveChunkMb,
            'limitingFactorKey' => $bottleneck['key'],
            'limitingFactorLabel' => $bottleneck['label'],
            'canAcceptTheoreticalCeiling' => $effectiveMaxMb >= CINAMAX_APP_CEILING_MB,
            'recommendedAction' => $recommended,
            'diskTotalBytes' => $diskTotal,
            'diskFreeBytes' => $diskFree,
            'diskUsedByVideosBytes' => $videosUsed,
            'diskUsedByChunksBytes' => $chunksUsed,
            'diskUsedByPublicUploadsBytes' => $publicUsed,
            'quotaLimitBytes' => $quotaLimitBytes,
            'quotaRemainingBytes' => $quotaRemainingBytes,
            'ffmpegAvailable' => false,
            'ffprobeAvailable' => false,
            'checks' => $checks,
        ];
    }

    public static function logEvent(
        PDO $pdo,
        ?int $userId,
        string $severity,
        string $operation,
        string $provider,
        ?string $uploadId,
        string $message,
        ?array $details = null
    ): void {
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO storage_error_logs (user_id, severity, operation, provider, upload_id, message, details_json)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $userId,
                in_array($severity, ['info', 'warning', 'error'], true) ? $severity : 'error',
                Security::cleanString($operation, 80),
                Security::cleanString($provider, 32),
                $uploadId ? Security::cleanString($uploadId, 80) : null,
                Security::cleanString($message, 1000),
                $details ? json_encode($details, JSON_UNESCAPED_SLASHES) : null,
            ]);
        } catch (Throwable $e) {
            error_log('[CinaMax Storage Log] ' . $e->getMessage());
        }
    }

    public static function validateVideoSignature(string $filePath, string $ext): bool
    {
        $fh = @fopen($filePath, 'rb');
        if (!$fh) {
            return false;
        }
        $bytes = fread($fh, 128);
        fclose($fh);
        if ($bytes === false || strlen($bytes) < 4) {
            return false;
        }
        $e = strtolower($ext);
        if ($e === 'm3u8') {
            return str_contains($bytes, '#EXTM3U');
        }
        if ($e === 'mpd') {
            return str_contains($bytes, '<MPD');
        }
        if ($e === 'mp4') {
            return substr($bytes, 4, 4) === 'ftyp' || str_contains(substr($bytes, 0, 16), 'ftyp');
        }
        if ($e === 'webm' || $e === 'mkv') {
            return ord($bytes[0]) === 0x1a && ord($bytes[1]) === 0x45 && ord($bytes[2]) === 0xdf && ord($bytes[3]) === 0xa3;
        }
        return false;
    }

    public static function isSafeUploadId(string $uploadId): bool
    {
        return (bool) preg_match('/^vid_\d+_[a-f0-9]{12,32}$/', $uploadId);
    }

    public static function sanitizeStorageKey(?string $key): ?string
    {
        if (!$key) return null;
        $clean = basename(trim($key));
        if ($clean === '' || str_contains($clean, '..') || str_starts_with($clean, '_')) {
            return null;
        }
        $ext = strtolower(pathinfo($clean, PATHINFO_EXTENSION));
        if (!in_array($ext, self::ALLOWED_VIDEO_EXT, true)) {
            return null;
        }
        return $clean;
    }

    public static function initChunkUpload(PDO $pdo, array $admin, array $body): array
    {
        $settings = self::getSettings($pdo);
        $capacity = self::detectServerLimits($settings);

        $fileName = preg_replace('/[^a-zA-Z0-9._-]/', '_', basename(Security::cleanString((string) ($body['fileName'] ?? 'video.mp4'), 200))) ?: 'video.mp4';
        $ext = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
        if (!in_array($ext, self::ALLOWED_VIDEO_EXT, true)) {
            Security::json(['error' => 'Unsupported video extension. Allowed: mp4, webm, mkv, m3u8, mpd'], 400);
        }

        $totalBytes = (int) ($body['totalBytes'] ?? 0);
        $totalChunks = (int) ($body['totalChunks'] ?? 1);
        $chunkSizeBytes = (int) ($body['chunkSizeBytes'] ?? ($capacity['effectiveChunkSizeMb'] * 1024 * 1024));
        $resolution = Security::cleanString((string) ($body['resolution'] ?? '720p'), 16);
        if (!in_array($resolution, ['240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'], true)) {
            Security::json(['error' => 'Valid target resolution required.'], 400);
        }
        if ($totalBytes <= 0 || $totalBytes > $capacity['effectiveMaxUploadBytes']) {
            $err = 'Video size (' . self::formatBytesLabel($totalBytes) . ') exceeds current ' . $capacity['limitingFactorLabel'] . ' (' . $capacity['effectiveMaxUploadFormatted'] . '). ' . $capacity['recommendedAction'];
            self::logEvent($pdo, (int) $admin['id'], 'warning', 'upload_init', $settings['activeProvider'], null, $err);
            Security::json(['error' => $err, 'capacity' => $capacity], 400);
        }
        if ($totalChunks < 1 || $totalChunks > 1000000) {
            Security::json(['error' => 'Invalid chunk count.'], 400);
        }

        $localDir = $settings['resolvedLocalPath'];
        $chunksDir = $settings['resolvedTempChunkPath'];
        @mkdir($localDir, 0750, true);
        @mkdir($chunksDir, 0750, true);
        self::cleanupChunks($pdo, false);

        $uploadId = 'vid_' . (string) time() . '_' . bin2hex(random_bytes(8));
        $sessionDir = $chunksDir . DIRECTORY_SEPARATOR . $uploadId;
        if (!mkdir($sessionDir, 0750, true) && !is_dir($sessionDir)) {
            Security::json(['error' => 'Unable to initialize temporary chunk folder.'], 500);
        }

        $meta = [
            'uploadId' => $uploadId,
            'fileName' => $fileName,
            'ext' => $ext,
            'totalChunks' => $totalChunks,
            'totalBytes' => $totalBytes,
            'chunkSizeBytes' => max(1024, $chunkSizeBytes),
            'resolution' => $resolution,
            'createdAt' => time(),
            'updatedAt' => time(),
        ];
        file_put_contents($sessionDir . DIRECTORY_SEPARATOR . 'meta.json', json_encode($meta));

        try {
            $pdo->prepare(
                'INSERT INTO video_upload_sessions (upload_id, admin_user_id, file_name, ext, resolution, storage_provider, total_bytes, uploaded_bytes, total_chunks, received_chunks, chunk_size_bytes, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, "uploading")'
            )->execute([$uploadId, (int) $admin['id'], $fileName, $ext, $resolution, $settings['activeProvider'], $totalBytes, $totalChunks, $meta['chunkSizeBytes']]);
        } catch (Throwable $e) {
            // Non-fatal if table pending migration
        }

        return [
            'uploadId' => $uploadId,
            'fileName' => $fileName,
            'totalChunks' => $totalChunks,
            'chunkSizeBytes' => $meta['chunkSizeBytes'],
            'capacity' => $capacity,
        ];
    }

    public static function receiveChunkPart(PDO $pdo, string $uploadId, int $chunkIndex, array $file): array
    {
        if (!self::isSafeUploadId($uploadId)) {
            Security::json(['error' => 'Invalid uploadId.'], 400);
        }
        $settings = self::getSettings($pdo);
        $sessionDir = $settings['resolvedTempChunkPath'] . DIRECTORY_SEPARATOR . $uploadId;
        $metaPath = $sessionDir . DIRECTORY_SEPARATOR . 'meta.json';
        if (!is_file($metaPath)) {
            Security::json(['error' => 'Upload session not found or expired.'], 404);
        }
        $meta = json_decode((string) file_get_contents($metaPath), true);
        if (!is_array($meta) || $chunkIndex < 0 || $chunkIndex >= (int) $meta['totalChunks']) {
            Security::json(['error' => 'Invalid chunk index.'], 400);
        }
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file((string) ($file['tmp_name'] ?? ''))) {
            Security::json(['error' => 'Missing or invalid chunk binary.'], 400);
        }

        $partName = sprintf('part_%07d', $chunkIndex);
        $destPath = $sessionDir . DIRECTORY_SEPARATOR . $partName;
        if (!move_uploaded_file((string) $file['tmp_name'], $destPath)) {
            Security::json(['error' => 'Failed to persist uploaded chunk to disk.'], 500);
        }

        $meta['updatedAt'] = time();
        file_put_contents($metaPath, json_encode($meta));

        $receivedCount = 0;
        $uploadedBytes = 0;
        foreach (glob($sessionDir . DIRECTORY_SEPARATOR . 'part_*') ?: [] as $pf) {
            $receivedCount++;
            $uploadedBytes += (int) filesize($pf);
        }

        try {
            $pdo->prepare('UPDATE video_upload_sessions SET uploaded_bytes = ?, received_chunks = ?, status = "uploading" WHERE upload_id = ?')
                ->execute([$uploadedBytes, $receivedCount, $uploadId]);
        } catch (Throwable $e) {
            // Non-fatal
        }

        return ['ok' => true, 'received' => $receivedCount, 'total' => (int) $meta['totalChunks'], 'uploadedBytes' => $uploadedBytes];
    }

    public static function getChunkUploadStatus(PDO $pdo, string $uploadId): ?array
    {
        if (!self::isSafeUploadId($uploadId)) {
            return null;
        }
        $settings = self::getSettings($pdo);
        $sessionDir = $settings['resolvedTempChunkPath'] . DIRECTORY_SEPARATOR . $uploadId;
        $metaPath = $sessionDir . DIRECTORY_SEPARATOR . 'meta.json';
        if (!is_file($metaPath)) {
            return null;
        }
        $meta = json_decode((string) file_get_contents($metaPath), true);
        if (!is_array($meta)) {
            return null;
        }
        $received = [];
        $uploadedBytes = 0;
        foreach (glob($sessionDir . DIRECTORY_SEPARATOR . 'part_*') ?: [] as $pf) {
            $base = basename($pf);
            if (preg_match('/^part_(\d+)$/', $base, $m)) {
                $received[] = (int) $m[1];
                $uploadedBytes += (int) filesize($pf);
            }
        }
        sort($received);
        return [
            'uploadId' => $uploadId,
            'fileName' => (string) $meta['fileName'],
            'resolution' => (string) $meta['resolution'],
            'totalBytes' => (int) $meta['totalBytes'],
            'totalChunks' => (int) $meta['totalChunks'],
            'chunkSizeBytes' => (int) ($meta['chunkSizeBytes'] ?? 4194304),
            'receivedChunks' => $received,
            'uploadedBytes' => $uploadedBytes,
        ];
    }

    public static function completeChunkUpload(PDO $pdo, array $admin, array $body): array
    {
        $uploadId = Security::cleanString((string) ($body['uploadId'] ?? ''), 80);
        if (!self::isSafeUploadId($uploadId)) {
            Security::json(['error' => 'Valid uploadId required.'], 400);
        }
        $settings = self::getSettings($pdo);
        $capacity = self::detectServerLimits($settings);
        $sessionDir = $settings['resolvedTempChunkPath'] . DIRECTORY_SEPARATOR . $uploadId;
        $metaPath = $sessionDir . DIRECTORY_SEPARATOR . 'meta.json';
        if (!is_file($metaPath)) {
            Security::json(['error' => 'Upload session not found or expired.'], 404);
        }
        $meta = json_decode((string) file_get_contents($metaPath), true);
        $totalChunks = (int) ($meta['totalChunks'] ?? 0);
        $ext = (string) ($meta['ext'] ?? 'mp4');
        $resolution = Security::cleanString((string) ($body['resolution'] ?? $meta['resolution'] ?? '720p'), 16);
        $language = Security::cleanString((string) ($body['language'] ?? 'Original'), 64);
        $audioQuality = Security::cleanString((string) ($body['audioQuality'] ?? 'AAC 2.0'), 64);

        $localDir = $settings['resolvedLocalPath'];
        @mkdir($localDir, 0750, true);
        $storageKey = time() . '-' . bin2hex(random_bytes(6)) . '-' . $resolution . '.' . $ext;
        $finalPath = $localDir . DIRECTORY_SEPARATOR . $storageKey;

        $out = @fopen($finalPath, 'wb');
        if (!$out) {
            Security::json(['error' => 'Unable to open final video storage target.'], 500);
        }

        $totalWritten = 0;
        try {
            for ($i = 0; $i < $totalChunks; $i++) {
                $p7 = $sessionDir . DIRECTORY_SEPARATOR . sprintf('part_%07d', $i);
                $p5 = $sessionDir . DIRECTORY_SEPARATOR . sprintf('part_%05d', $i);
                $partPath = is_file($p7) ? $p7 : (is_file($p5) ? $p5 : null);
                if (!$partPath) {
                    throw new RuntimeException("Missing chunk part {$i}");
                }
                $in = fopen($partPath, 'rb');
                if (!$in) {
                    throw new RuntimeException("Unable to read chunk part {$i}");
                }
                while (!feof($in)) {
                    $buf = fread($in, 1048576);
                    if ($buf === false) break;
                    fwrite($out, $buf);
                    $totalWritten += strlen($buf);
                    if ($totalWritten > $capacity['effectiveMaxUploadBytes']) {
                        fclose($in);
                        throw new RuntimeException('Assembled file exceeds effective storage capacity.');
                    }
                }
                fclose($in);
            }
            fclose($out);
        } catch (Throwable $e) {
            @fclose($out);
            @unlink($finalPath);
            self::removeDirRecursive($sessionDir);
            self::logEvent($pdo, (int) $admin['id'], 'error', 'upload_assemble', 'local', $uploadId, $e->getMessage());
            Security::json(['error' => $e->getMessage()], 400);
        }

        if (!self::validateVideoSignature($finalPath, $ext)) {
            @unlink($finalPath);
            self::removeDirRecursive($sessionDir);
            $err = 'File signature verification failed for video container (malicious or corrupted file blocked)';
            self::logEvent($pdo, (int) $admin['id'], 'warning', 'signature_validation', 'local', $uploadId, $err);
            Security::json(['error' => $err], 400);
        }

        self::removeDirRecursive($sessionDir);
        try {
            $pdo->prepare('UPDATE video_upload_sessions SET status = "completed", uploaded_bytes = ?, received_chunks = ?, storage_key = ? WHERE upload_id = ?')
                ->execute([$totalWritten, $totalChunks, $storageKey, $uploadId]);
        } catch (Throwable $e) {
            // Non-fatal
        }

        Security::logAdminAction($pdo, (int) $admin['id'], 'video_source_uploaded', 'video', $storageKey, "{$resolution} {$meta['fileName']}");
        $sourceCategory = $ext === 'm3u8' ? 'hls' : ($ext === 'mpd' ? 'dash' : 'mp4');

        return [
            'source' => [
                'id' => 'src-' . time() . '-' . bin2hex(random_bytes(3)),
                'resolution' => $resolution,
                'sourceType' => 'upload',
                'sourceCategory' => $sourceCategory,
                'sourceLabel' => "{$resolution} " . strtoupper($sourceCategory),
                'providerName' => 'CinaStar Vault',
                'storageProvider' => 'local',
                's3Key' => null,
                'storageKey' => $storageKey,
                'externalUrl' => null,
                'streamUrl' => null,
                'downloadUrl' => null,
                'embedUrl' => null,
                'fileName' => $meta['fileName'],
                'fileSizeBytes' => $totalWritten,
                'fileSizeLabel' => self::formatBytesLabel($totalWritten),
                'videoFormat' => $ext,
                'language' => $language,
                'audioQuality' => $audioQuality,
                'status' => 'active',
                'watchEnabled' => true,
                'downloadEnabled' => true,
                'isDefault' => false,
                'priority' => 10,
                'uploadedAt' => gmdate('c'),
            ],
        ];
    }

    public static function cleanupChunks(PDO $pdo, bool $forceAll): array
    {
        $settings = self::getSettings($pdo);
        $chunksDir = $settings['resolvedTempChunkPath'];
        if (!is_dir($chunksDir)) {
            return ['removedFolders' => 0, 'freedBytes' => 0, 'freedLabel' => '0 MB'];
        }
        $cutoff = time() - ((int) ($settings['chunkRetentionHours'] ?? 24) * 3600);
        $removed = 0;
        $freed = 0;
        foreach (scandir($chunksDir) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..') continue;
            $dir = $chunksDir . DIRECTORY_SEPARATOR . $entry;
            if (!is_dir($dir)) continue;
            $mtime = (int) (@filemtime($dir) ?: time());
            if ($forceAll || $mtime < $cutoff) {
                $freed += self::dirSizeBytes($dir, false);
                self::removeDirRecursive($dir);
                $removed++;
                try {
                    $pdo->prepare('UPDATE video_upload_sessions SET status = "cancelled", error_message = "Chunk directory cleaned up" WHERE upload_id = ? AND status IN ("uploading", "paused")')
                        ->execute([$entry]);
                } catch (Throwable $e) {
                    // non-fatal
                }
            }
        }
        return ['removedFolders' => $removed, 'freedBytes' => $freed, 'freedLabel' => self::formatBytesLabel($freed)];
    }

    public static function getOverview(PDO $pdo): array
    {
        $settings = self::getSettings($pdo);
        $capacity = self::detectServerLimits($settings);

        $sessions = [];
        try {
            $rows = $pdo->query('SELECT * FROM video_upload_sessions ORDER BY updated_at DESC LIMIT 80')->fetchAll();
            foreach ($rows as $r) {
                $sessions[] = [
                    'uploadId' => $r['upload_id'],
                    'fileName' => $r['file_name'],
                    'ext' => '.' . ltrim((string) $r['ext'], '.'),
                    'resolution' => $r['resolution'],
                    'storageProvider' => $r['storage_provider'],
                    'totalBytes' => (int) $r['total_bytes'],
                    'uploadedBytes' => (int) $r['uploaded_bytes'],
                    'totalChunks' => (int) $r['total_chunks'],
                    'receivedChunksCount' => (int) $r['received_chunks'],
                    'receivedChunks' => [],
                    'chunkSizeBytes' => (int) $r['chunk_size_bytes'],
                    'status' => $r['status'],
                    'storageKey' => $r['storage_key'],
                    'errorMessage' => $r['error_message'],
                    'createdAt' => (string) $r['created_at'],
                    'updatedAt' => (string) $r['updated_at'],
                ];
            }
        } catch (Throwable $e) {
            // fallback empty
        }

        $logs = [];
        try {
            $logRows = $pdo->query(
                'SELECT l.*, u.email AS user_email FROM storage_error_logs l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.created_at DESC LIMIT 100'
            )->fetchAll();
            foreach ($logRows as $l) {
                $logs[] = [
                    'id' => (int) $l['id'],
                    'userId' => $l['user_id'] ? (int) $l['user_id'] : null,
                    'userEmail' => $l['user_email'] ?? null,
                    'severity' => $l['severity'],
                    'operation' => $l['operation'],
                    'provider' => $l['provider'],
                    'uploadId' => $l['upload_id'],
                    'message' => $l['message'],
                    'details' => $l['details_json'] ?? null,
                    'createdAt' => (string) $l['created_at'],
                ];
            }
        } catch (Throwable $e) {
            // fallback empty
        }

        // Stored local files + linked movie_sources lookup
        $storedFiles = [];
        $linkedKeys = [];
        try {
            foreach ($pdo->query('SELECT ms.*, m.slug AS movie_slug, m.title AS movie_title FROM movie_sources ms LEFT JOIN movies m ON m.id = ms.movie_id WHERE ms.source_type = "upload"')->fetchAll() as $ms) {
                $k = (string) ($ms['s3_key'] ?: $ms['storage_key'] ?: '');
                if ($k !== '' && !empty($ms['movie_slug'])) {
                    $linkedKeys[$k]['movies'][] = [
                        'id' => (string) $ms['movie_slug'],
                        'title' => (string) $ms['movie_title'],
                        'resolution' => (string) $ms['resolution'],
                        'sourceId' => (string) $ms['id'],
                    ];
                }
            }
        } catch (Throwable $e) {
            // fallback empty
        }

        if (is_dir($settings['resolvedLocalPath'])) {
            foreach (scandir($settings['resolvedLocalPath']) ?: [] as $f) {
                if ($f === '.' || $f === '..' || str_starts_with($f, '.') || $f === '_chunks') continue;
                $full = $settings['resolvedLocalPath'] . DIRECTORY_SEPARATOR . $f;
                if (!is_file($full)) continue;
                $sz = (int) filesize($full);
                $links = $linkedKeys[$f] ?? ['movies' => [], 'episodes' => []];
                $storedFiles[] = [
                    'storageKey' => $f,
                    'fileName' => $f,
                    'sizeBytes' => $sz,
                    'sizeLabel' => self::formatBytesLabel($sz),
                    'provider' => 'local',
                    'fullPathMasked' => 'storage_vault/' . $f,
                    'modifiedAt' => gmdate('c', (int) filemtime($full)),
                    'linkedMovies' => $links['movies'] ?? [],
                    'linkedEpisodes' => $links['episodes'] ?? [],
                    'isOrphan' => empty($links['movies']) && empty($links['episodes']),
                ];
            }
        }

        return [
            'settings' => $settings,
            'capacity' => $capacity,
            'uploadSessions' => $sessions,
            'storedFiles' => $storedFiles,
            'externalSources' => [],
            'logs' => $logs,
            'hostingProfiles' => cinamax_hosting_profiles(),
        ];
    }

    public static function streamPrivateFile(string $filePath, string $contentType, ?string $downloadFileName): never
    {
        if (!is_file($filePath)) {
            Security::json(['error' => 'Video file not found in private storage.'], 404);
        }
        $total = (int) filesize($filePath);
        header('Accept-Ranges: bytes');
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, max-age=300');
        header('Content-Type: ' . $contentType);

        if ($downloadFileName !== null) {
            $safeName = preg_replace('/[^a-zA-Z0-9._ -]/', '_', basename($downloadFileName));
            header('Content-Disposition: attachment; filename="' . $safeName . '"');
            header('Content-Length: ' . (string) $total);
            $fp = fopen($filePath, 'rb');
            while ($fp && !feof($fp)) {
                echo fread($fp, 1048576);
                flush();
            }
            if ($fp) fclose($fp);
            exit;
        }

        $range = $_SERVER['HTTP_RANGE'] ?? null;
        if (is_string($range) && preg_match('/bytes=(\d*)-(\d*)/', $range, $m)) {
            $start = $m[1] !== '' ? (int) $m[1] : 0;
            $end = $m[2] !== '' ? min($total - 1, (int) $m[2]) : min($total - 1, $start + 2 * 1024 * 1024 - 1);
            if ($start > $end || $start >= $total) {
                http_response_code(416);
                header('Content-Range: bytes */' . $total);
                exit;
            }
            $length = $end - $start + 1;
            http_response_code(206);
            header("Content-Range: bytes {$start}-{$end}/{$total}");
            header('Content-Length: ' . (string) $length);
            $fp = fopen($filePath, 'rb');
            if ($fp) {
                fseek($fp, $start);
                $remaining = $length;
                while ($remaining > 0 && !feof($fp)) {
                    $chunk = fread($fp, min(65536, $remaining));
                    if ($chunk === false) break;
                    echo $chunk;
                    flush();
                    $remaining -= strlen($chunk);
                }
                fclose($fp);
            }
            exit;
        }

        header('Content-Length: ' . (string) $total);
        $fp = fopen($filePath, 'rb');
        while ($fp && !feof($fp)) {
            echo fread($fp, 1048576);
            flush();
        }
        if ($fp) fclose($fp);
        exit;
    }

    public static function pauseChunkUpload(PDO $pdo, string $uploadId): bool
    {
        if (!self::isSafeUploadId($uploadId)) return false;
        try {
            $pdo->prepare('UPDATE video_upload_sessions SET status = "paused" WHERE upload_id = ? AND status = "uploading"')
                ->execute([$uploadId]);
            return true;
        } catch (Throwable $e) {
            return false;
        }
    }

    public static function cancelChunkUpload(PDO $pdo, string $uploadId): bool
    {
        if (!self::isSafeUploadId($uploadId)) return false;
        $settings = self::getSettings($pdo);
        $dir = $settings['resolvedTempChunkPath'] . DIRECTORY_SEPARATOR . $uploadId;
        $existed = is_dir($dir);
        if ($existed) {
            self::removeDirRecursive($dir);
        }
        try {
            $pdo->prepare('UPDATE video_upload_sessions SET status = "cancelled" WHERE upload_id = ?')->execute([$uploadId]);
        } catch (Throwable $e) {
            // non-fatal
        }
        return $existed;
    }

    public static function presignS3Upload(PDO $pdo, array $admin, array $body): array
    {
        $settings = self::getSettings($pdo);
        if ($settings['activeProvider'] !== 's3') {
            Security::json(['error' => 'S3 storage provider is not currently active in Storage Settings.'], 400);
        }
        if (empty($settings['s3']['hasCredentials'])) {
            Security::json(['error' => 'S3 bucket, endpoint, and .env credentials are required.'], 400);
        }
        $fileName = preg_replace('/[^a-zA-Z0-9._-]/', '_', basename(Security::cleanString((string) ($body['fileName'] ?? 'video.mp4'), 200))) ?: 'video.mp4';
        $ext = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
        if (!in_array($ext, self::ALLOWED_VIDEO_EXT, true)) {
            Security::json(['error' => 'Unsupported video extension. Allowed: mp4, webm, mkv, m3u8, mpd'], 400);
        }
        $totalBytes = (int) ($body['totalBytes'] ?? 0);
        $resolution = Security::cleanString((string) ($body['resolution'] ?? '720p'), 16);
        $capacity = self::detectServerLimits($settings);
        if ($totalBytes <= 0 || $totalBytes > $capacity['effectiveMaxUploadBytes']) {
            Security::json(['error' => 'Video size exceeds ' . $capacity['limitingFactorLabel'] . ' (' . $capacity['effectiveMaxUploadFormatted'] . ').'], 400);
        }
        $s3Key = 'videos/' . (string) time() . '-' . bin2hex(random_bytes(6)) . '-' . $resolution . '.' . $ext;
        $signed = cinamax_s3_presign($settings, 'PUT', $s3Key, 3600);
        if (!$signed) {
            Security::json(['error' => 'Failed to generate presigned S3 upload URL.'], 500);
        }
        $uploadId = 'vid_' . (string) time() . '_' . bin2hex(random_bytes(8));
        try {
            $pdo->prepare(
                'INSERT INTO video_upload_sessions (upload_id, admin_user_id, file_name, ext, resolution, storage_provider, total_bytes, uploaded_bytes, total_chunks, received_chunks, chunk_size_bytes, status, storage_key)
                 VALUES (?, ?, ?, ?, ?, "s3", ?, 0, 1, 0, ?, "uploading", ?)'
            )->execute([$uploadId, (int) $admin['id'], $fileName, $ext, $resolution, $totalBytes, $totalBytes, $s3Key]);
        } catch (Throwable $e) {
            // non-fatal
        }
        $pubBase = trim((string) ($settings['s3']['publicBaseUrl'] ?? ''));
        return [
            'uploadId' => $uploadId,
            's3Key' => $s3Key,
            'putUrl' => $signed['url'],
            'headers' => $signed['headers'],
            'publicUrl' => $pubBase !== '' ? (rtrim($pubBase, '/') . '/' . $s3Key) : null,
        ];
    }

    public static function completeS3Upload(PDO $pdo, array $admin, array $body): array
    {
        $settings = self::getSettings($pdo);
        $uploadId = Security::cleanString((string) ($body['uploadId'] ?? ''), 80);
        $s3Key = Security::cleanString((string) ($body['s3Key'] ?? ''), 260);
        $fileName = Security::cleanString((string) ($body['fileName'] ?? 'video.mp4'), 200);
        $totalBytes = max(1, (int) ($body['totalBytes'] ?? 0));
        $resolution = Security::cleanString((string) ($body['resolution'] ?? '720p'), 16);
        $language = Security::cleanString((string) ($body['language'] ?? 'Original'), 64);
        $audioQuality = Security::cleanString((string) ($body['audioQuality'] ?? 'AAC 2.0'), 64);
        if ($s3Key === '' || str_contains($s3Key, '..')) {
            Security::json(['error' => 'Valid s3Key is required.'], 400);
        }
        $ext = strtolower(pathinfo($s3Key, PATHINFO_EXTENSION));
        if (!in_array($ext, self::ALLOWED_VIDEO_EXT, true)) $ext = 'mp4';
        $sourceCategory = $ext === 'm3u8' ? 'hls' : ($ext === 'mpd' ? 'dash' : 'mp4');
        try {
            $pdo->prepare('UPDATE video_upload_sessions SET status = "completed", uploaded_bytes = ?, received_chunks = 1 WHERE upload_id = ?')
                ->execute([$totalBytes, $uploadId]);
        } catch (Throwable $e) {
            // non-fatal
        }
        Security::logAdminAction($pdo, (int) $admin['id'], 'video_source_uploaded_s3', 'video', $s3Key, "{$resolution} {$fileName}");
        $pubBase = trim((string) ($settings['s3']['publicBaseUrl'] ?? ''));
        $pubUrl = $pubBase !== '' ? (rtrim($pubBase, '/') . '/' . $s3Key) : null;
        return [
            'source' => [
                'id' => 'src-' . time() . '-' . bin2hex(random_bytes(3)),
                'resolution' => $resolution,
                'sourceType' => 'upload',
                'sourceCategory' => $sourceCategory,
                'sourceLabel' => "{$resolution} " . strtoupper($sourceCategory),
                'providerName' => 'S3 (' . ($settings['s3']['bucket'] ?: 'Bucket') . ')',
                'storageProvider' => 's3',
                's3Key' => $s3Key,
                'storageKey' => basename($s3Key),
                'externalUrl' => $pubUrl,
                'streamUrl' => $pubUrl,
                'downloadUrl' => $pubUrl,
                'embedUrl' => null,
                'fileName' => $fileName,
                'fileSizeBytes' => $totalBytes,
                'fileSizeLabel' => self::formatBytesLabel($totalBytes),
                'videoFormat' => $ext,
                'language' => $language,
                'audioQuality' => $audioQuality,
                'status' => 'active',
                'watchEnabled' => true,
                'downloadEnabled' => true,
                'isDefault' => false,
                'priority' => 10,
                'uploadedAt' => gmdate('c'),
            ],
        ];
    }

    public static function testS3Connection(PDO $pdo, array $admin): array
    {
        $settings = self::getSettings($pdo);
        if (empty($settings['s3']['endpoint']) || empty($settings['s3']['bucket'])) {
            return ['ok' => false, 'message' => 'S3 Endpoint and Bucket Name are required.'];
        }
        if (!cinamax_s3_has_credentials()) {
            return ['ok' => false, 'message' => 'S3 credentials missing in .env (set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY).'];
        }
        $signed = cinamax_s3_presign($settings, 'HEAD', '__cinamax_health_probe__', 120);
        if (!$signed) {
            return ['ok' => false, 'message' => 'Invalid S3 endpoint URL format.'];
        }
        $ch = curl_init($signed['url']);
        curl_setopt_array($ch, [
            CURLOPT_NOBODY => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_CONNECTTIMEOUT => 4,
        ]);
        curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($status === 200 || $status === 404) {
            return ['ok' => true, 'httpStatus' => $status, 'message' => "S3 bucket \"{$settings['s3']['bucket']}\" reachable and SigV4 accepted (HTTP {$status})."];
        }
        $msg = $err !== '' ? $err : "S3 endpoint responded with HTTP {$status}. Verify bucket, region, and path-style config.";
        self::logEvent($pdo, (int) $admin['id'], 'warning', 's3_connection_test', 's3', null, $msg);
        return ['ok' => false, 'httpStatus' => $status, 'message' => $msg];
    }

    public static function validateDeployment(PDO $pdo): array
    {
        $settings = self::getSettings($pdo);
        $cap = self::detectServerLimits($settings);
        $root = dirname(__DIR__);
        $checks = [];

        $localDir = $settings['resolvedLocalPath'];
        @mkdir($localDir, 0750, true);
        $writable = is_dir($localDir) && is_writable($localDir);
        $checks[] = [
            'id' => 'private_dir',
            'label' => 'Private Video Storage Directory Writable',
            'status' => $writable ? 'pass' : 'fail',
            'details' => $writable
                ? "{$localDir} (" . ($settings['outsideWebRoot'] ? 'outside public web root' : 'isolated') . ')'
                : "Directory {$localDir} is not writable.",
        ];

        $hasHtaccess = is_file($root . '/uploads/.htaccess') && is_file($root . '/.htaccess');
        $checks[] = [
            'id' => 'apache_guards',
            'label' => 'Apache / Upload Directory Execution Protections',
            'status' => $hasHtaccess ? 'pass' : 'warn',
            'details' => $hasHtaccess
                ? 'Both /.htaccess and /uploads/.htaccess present to deny PHP/script execution.'
                : 'Missing .htaccess file; required on Apache/XAMPP/Hostinger.',
        ];

        $checks[] = [
            'id' => 'disk_space',
            'label' => 'Available Storage Space',
            'status' => $cap['diskFreeBytes'] > 500 * 1024 * 1024 ? 'pass' : 'warn',
            'details' => self::formatMbLabel(floor($cap['diskFreeBytes'] / (1024 * 1024))) . ' free (' . $cap['limitingFactorLabel'] . ').',
        ];

        $hasSecret = strlen(trim((string) cinamax_env('MEDIA_TOKEN_SECRET', ''))) >= 16;
        $checks[] = [
            'id' => 'media_secret',
            'label' => 'MEDIA_TOKEN_SECRET Signing Key',
            'status' => ($settings['appEnvironment'] === 'production' && !$hasSecret) ? 'warn' : 'pass',
            'details' => $hasSecret
                ? 'Persistent MEDIA_TOKEN_SECRET configured in .env.'
                : 'Configure MEDIA_TOKEN_SECRET (>= 16 chars) in .env before production rollout.',
        ];

        if ($settings['activeProvider'] === 's3') {
            $checks[] = [
                'id' => 's3_provider',
                'label' => 'S3-Compatible Object Storage Configuration',
                'status' => !empty($settings['s3']['hasCredentials']) ? 'pass' : 'fail',
                'details' => !empty($settings['s3']['hasCredentials'])
                    ? "Ready ({$settings['s3']['bucket']} @ {$settings['s3']['endpoint']})"
                    : 'Active provider is S3, but S3_BUCKET / S3_ENDPOINT / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY are incomplete.',
            ];
        }

        return [
            'ok' => !in_array('fail', array_column($checks, 'status'), true),
            'environment' => $settings['appEnvironment'],
            'hostingProfile' => $settings['detectedHostingProfile'],
            'runtimeEngine' => 'php-mysql',
            'checkedAt' => gmdate('c'),
            'checks' => $checks,
        ];
    }

    public static function buildBackupManifest(PDO $pdo, int $adminId): array
    {
        $overview = self::getOverview($pdo);
        $moviesCount = (int) $pdo->query("SELECT COUNT(*) FROM movies WHERE status != 'deleted'")->fetchColumn();
        $seriesCount = (int) $pdo->query('SELECT COUNT(*) FROM series')->fetchColumn();
        Security::logAdminAction($pdo, $adminId, 'storage_backup_exported', 'storage', 'manifest', count($overview['storedFiles']) . ' files');
        return [
            'generatedAt' => gmdate('c'),
            'appEnvironment' => $overview['settings']['appEnvironment'],
            'hostingProfile' => $overview['settings']['hostingProfile'],
            'storageSettings' => $overview['settings'],
            'totals' => [
                'moviesCount' => $moviesCount,
                'seriesCount' => $seriesCount,
                'storedFilesCount' => count($overview['storedFiles']),
                'externalSourcesCount' => 0,
            ],
            'storedFiles' => $overview['storedFiles'],
        ];
    }

    public static function deleteStoredFile(PDO $pdo, int $adminId, string $storageKey, bool $force): array
    {
        $safeKey = self::sanitizeStorageKey($storageKey);
        if (!$safeKey) {
            Security::json(['error' => 'Invalid storage file key.'], 400);
        }
        $overview = self::getOverview($pdo);
        foreach ($overview['storedFiles'] as $f) {
            if ($f['storageKey'] === $safeKey && empty($f['isOrphan']) && !$force) {
                Security::json(['error' => 'This video file is still linked to active catalog movies or episodes. Unlink it first or confirm force deletion.'], 409);
            }
        }
        $target = $overview['settings']['resolvedLocalPath'] . DIRECTORY_SEPARATOR . $safeKey;
        $deleted = false;
        if (is_file($target)) {
            $deleted = @unlink($target);
        }
        Security::logAdminAction($pdo, $adminId, 'storage_file_deleted', 'storage', $safeKey, $deleted ? 'Removed' : 'Missing on disk');
        return ['ok' => true, 'deleted' => $deleted, 'overview' => self::getOverview($pdo)];
    }

    private static function removeDirRecursive(string $dir): void
    {
        if (!is_dir($dir)) return;
        foreach (scandir($dir) ?: [] as $item) {
            if ($item === '.' || $item === '..') continue;
            $path = $dir . DIRECTORY_SEPARATOR . $item;
            if (is_dir($path)) {
                self::removeDirRecursive($path);
            } else {
                @unlink($path);
            }
        }
        @rmdir($dir);
    }
}
