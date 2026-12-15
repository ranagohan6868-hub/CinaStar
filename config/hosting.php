<?php
declare(strict_types=1);

require_once __DIR__ . '/env.php';

const CINAMAX_APP_CEILING_MB = 99999999999;

function cinamax_hosting_profiles(): array
{
    return [
        [
            'id' => 'auto',
            'label' => 'Auto-Detect Hosting Environment',
            'runtime' => 'Adaptive (Node.js / PHP)',
            'recommendedProvider' => 'local',
            'notes' => 'Automatically inspects OS, reverse proxy headers, server paths, and PHP ini configuration.',
        ],
        [
            'id' => 'xampp-local',
            'label' => 'XAMPP Local Development (Windows)',
            'runtime' => 'Apache + PHP 8.2+ / MySQL 8+',
            'recommendedProvider' => 'local',
            'notes' => 'Ideal for Windows local testing; supports chunked uploads bypassing default PHP single-request caps.',
        ],
        [
            'id' => 'hostinger-shared',
            'label' => 'Hostinger Shared Hosting (hPanel)',
            'runtime' => 'LiteSpeed / Apache + PHP 8.2+ PDO',
            'recommendedProvider' => 's3',
            'notes' => 'Shared PHP limits single requests; use <= 4 MB chunks or S3-compatible object storage for multi-GB videos.',
        ],
        [
            'id' => 'hostinger-vps',
            'label' => 'Hostinger VPS (KVM Linux)',
            'runtime' => 'Nginx / Apache + PHP-FPM / Node + MySQL 8',
            'recommendedProvider' => 'local',
            'notes' => 'Full VPS disk and streaming freedom; keep private videos outside public_html.',
        ],
        [
            'id' => 'cpanel-hosting',
            'label' => 'cPanel Hosting',
            'runtime' => 'Apache / LiteSpeed + PHP 8.2+ / CloudLinux',
            'recommendedProvider' => 's3',
            'notes' => 'Respects CloudLinux LVE memory & disk quotas; keeps video vault outside public_html.',
        ],
        [
            'id' => 'apache-hosting',
            'label' => 'Apache HTTP Server',
            'runtime' => 'Apache 2.4+ (mod_rewrite + LimitRequestBody)',
            'recommendedProvider' => 'local',
            'notes' => 'Includes .htaccess protection for uploads and private directories.',
        ],
        [
            'id' => 'nginx-hosting',
            'label' => 'Nginx Reverse Proxy + PHP-FPM / Node',
            'runtime' => 'Nginx + PHP-FPM 8.2+ or Node.js Express',
            'recommendedProvider' => 'local',
            'notes' => 'Configure client_max_body_size >= chunk size and fastcgi_request_buffering off.',
        ],
        [
            'id' => 'linux-vps',
            'label' => 'Linux VPS (Ubuntu / Debian / AlmaLinux)',
            'runtime' => 'Apache/Nginx + PHP 8.2+ / Node.js',
            'recommendedProvider' => 'local',
            'notes' => 'Recommended dedicated mount outside web root for large video assets.',
        ],
        [
            'id' => 'dedicated-server',
            'label' => 'Dedicated Bare-Metal Server',
            'runtime' => 'MySQL 8 + NVMe RAID + PHP-FPM / Node.js',
            'recommendedProvider' => 'local',
            'notes' => 'High-throughput disk I/O with multi-TB storage.',
        ],
        [
            'id' => 'cloud-hosting',
            'label' => 'Cloud Container / PaaS / Kubernetes',
            'runtime' => 'Stateless Container + S3 Object Storage',
            'recommendedProvider' => 's3',
            'notes' => 'Ephemeral container filesystems reset on redeploy; configure S3-compatible object storage for durable media.',
        ],
    ];
}

function cinamax_detect_hosting_profile(): string
{
    if (getenv('K_SERVICE') || getenv('RAILWAY_ENVIRONMENT') || getenv('RENDER')) {
        return 'cloud-hosting';
    }
    if (PHP_OS_FAMILY === 'Windows') {
        return 'xampp-local';
    }
    $rootLower = strtolower(dirname(__DIR__));
    $serverSoft = strtolower((string) ($_SERVER['SERVER_SOFTWARE'] ?? ''));
    if (str_contains($rootLower, 'public_html') && str_contains($serverSoft, 'litespeed')) {
        return 'hostinger-shared';
    }
    if (is_dir('/usr/local/cpanel')) {
        return 'cpanel-hosting';
    }
    if (str_contains($serverSoft, 'nginx') || is_dir('/etc/nginx')) {
        return 'nginx-hosting';
    }
    if (str_contains($serverSoft, 'apache') || is_dir('/etc/apache2') || is_dir('/etc/httpd')) {
        return 'apache-hosting';
    }
    return 'linux-vps';
}

function cinamax_parse_ini_bytes(string $raw): int
{
    $trimmed = trim($raw);
    if ($trimmed === '' || $trimmed === '-1' || $trimmed === '0') {
        return 0;
    }
    $unit = strtolower(substr($trimmed, -1));
    $val = (float) $trimmed;
    if ($unit === 'g') {
        return (int) round($val * 1024 * 1024 * 1024);
    }
    if ($unit === 'm') {
        return (int) round($val * 1024 * 1024);
    }
    if ($unit === 'k') {
        return (int) round($val * 1024);
    }
    return (int) round($val);
}

function cinamax_detect_php_limits(): array
{
    $uploadMax = cinamax_parse_ini_bytes((string) ini_get('upload_max_filesize'));
    $postMax = cinamax_parse_ini_bytes((string) ini_get('post_max_size'));
    $memLimit = cinamax_parse_ini_bytes((string) ini_get('memory_limit'));
    $maxExec = (int) ini_get('max_execution_time');

    $singleRequestBytes = PHP_INT_MAX;
    if ($uploadMax > 0) {
        $singleRequestBytes = min($singleRequestBytes, $uploadMax);
    }
    if ($postMax > 0) {
        $singleRequestBytes = min($singleRequestBytes, $postMax);
    }
    $singleRequestMb = $singleRequestBytes === PHP_INT_MAX
        ? 0
        : max(1, (int) floor($singleRequestBytes / (1024 * 1024)));

    return [
        'upload_max_filesize' => (string) ini_get('upload_max_filesize'),
        'post_max_size' => (string) ini_get('post_max_size'),
        'memory_limit' => (string) ini_get('memory_limit'),
        'max_execution_time' => $maxExec,
        'singleRequestMb' => $singleRequestMb,
        'memoryLimitMb' => $memLimit > 0 ? (int) floor($memLimit / (1024 * 1024)) : 0,
    ];
}

function cinamax_resolve_storage_paths(array $settings): array
{
    $projectRoot = realpath(dirname(__DIR__)) ?: dirname(__DIR__);
    $defaultLocal = $projectRoot . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'private_videos';
    $uploadsRoot = $projectRoot . DIRECTORY_SEPARATOR . 'uploads';
    $distRoot = $projectRoot . DIRECTORY_SEPARATOR . 'dist';

    $normalize = static function (string $raw, string $fallback) use ($projectRoot, $uploadsRoot, $distRoot): string {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return $fallback;
        }
        $isAbs = str_starts_with($trimmed, '/') || (strlen($trimmed) > 2 && $trimmed[1] === ':');
        $candidate = $isAbs ? $trimmed : ($projectRoot . DIRECTORY_SEPARATOR . ltrim($trimmed, '/\\'));
        $normCand = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $candidate), DIRECTORY_SEPARATOR);
        $normUploads = rtrim($uploadsRoot, DIRECTORY_SEPARATOR);
        $normDist = rtrim($distRoot, DIRECTORY_SEPARATOR);

        if (
            $normCand === $normUploads ||
            str_starts_with($normCand . DIRECTORY_SEPARATOR, $normUploads . DIRECTORY_SEPARATOR) ||
            $normCand === $normDist ||
            str_starts_with($normCand . DIRECTORY_SEPARATOR, $normDist . DIRECTORY_SEPARATOR) ||
            str_contains($normCand, '..')
        ) {
            return $fallback;
        }
        return $normCand;
    };

    $localPath = $normalize((string) ($settings['localStoragePath'] ?? ''), $defaultLocal);
    $chunkPath = $normalize((string) ($settings['tempChunkPath'] ?? ''), $localPath . DIRECTORY_SEPARATOR . '_chunks');
    $outsideWebRoot = !str_starts_with($localPath, $uploadsRoot) && !str_starts_with($localPath, $distRoot);

    return [
        'resolvedLocalPath' => $localPath,
        'resolvedTempChunkPath' => $chunkPath,
        'outsideWebRoot' => $outsideWebRoot,
    ];
}

function cinamax_s3_has_credentials(): bool
{
    $key = trim((string) cinamax_env('S3_ACCESS_KEY_ID', ''));
    $secret = trim((string) cinamax_env('S3_SECRET_ACCESS_KEY', ''));
    return strlen($key) >= 4 && strlen($secret) >= 8;
}

function cinamax_s3_presign(array $settings, string $method, string $objectKey, int $expiresSeconds = 900): ?array
{
    $accessKeyId = trim((string) cinamax_env('S3_ACCESS_KEY_ID', ''));
    $secretAccessKey = trim((string) cinamax_env('S3_SECRET_ACCESS_KEY', ''));
    $s3 = $settings['s3'] ?? [];
    $bucket = trim((string) ($s3['bucket'] ?? ''));
    $endpointRaw = trim((string) ($s3['endpoint'] ?? ''));
    $region = trim((string) ($s3['region'] ?? 'us-east-1')) ?: 'us-east-1';

    if ($accessKeyId === '' || $secretAccessKey === '' || $bucket === '' || $endpointRaw === '') {
        return null;
    }

    $parts = parse_url($endpointRaw);
    if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
        return null;
    }

    $scheme = $parts['scheme'];
    $endpointHost = $parts['host'] . (!empty($parts['port']) ? ':' . $parts['port'] : '');
    $cleanKey = ltrim($objectKey, '/');
    $encodedKey = implode('/', array_map('rawurlencode', explode('/', $cleanKey)));
    $usePathStyle = !isset($s3['forcePathStyle']) || (bool) $s3['forcePathStyle'];

    $host = $usePathStyle ? $endpointHost : ($bucket . '.' . $endpointHost);
    $canonicalUri = $usePathStyle ? ('/' . $bucket . '/' . $encodedKey) : ('/' . $encodedKey);

    $amzDate = gmdate('Ymd\THis\Z');
    $dateStamp = gmdate('Ymd');
    $credentialScope = "{$dateStamp}/{$region}/s3/aws4_request";

    $queryParams = [
        'X-Amz-Algorithm' => 'AWS4-HMAC-SHA256',
        'X-Amz-Credential' => "{$accessKeyId}/{$credentialScope}",
        'X-Amz-Date' => $amzDate,
        'X-Amz-Expires' => (string) max(60, min(3600, $expiresSeconds)),
        'X-Amz-SignedHeaders' => 'host',
    ];
    ksort($queryParams);
    $canonicalQuery = http_build_query($queryParams, '', '&', PHP_QUERY_RFC3986);

    $canonicalRequest = "{$method}\n{$canonicalUri}\n{$canonicalQuery}\nhost:{$host}\n\nhost\nUNSIGNED-PAYLOAD";
    $stringToSign = "AWS4-HMAC-SHA256\n{$amzDate}\n{$credentialScope}\n" . hash('sha256', $canonicalRequest);

    $kDate = hash_hmac('sha256', $dateStamp, 'AWS4' . $secretAccessKey, true);
    $kRegion = hash_hmac('sha256', $region, $kDate, true);
    $kService = hash_hmac('sha256', 's3', $kRegion, true);
    $kSigning = hash_hmac('sha256', 'aws4_request', $kService, true);
    $signature = hash_hmac('sha256', $stringToSign, $kSigning);

    return [
        'url' => "{$scheme}://{$host}{$canonicalUri}?{$canonicalQuery}&X-Amz-Signature={$signature}",
        'headers' => [],
    ];
}
