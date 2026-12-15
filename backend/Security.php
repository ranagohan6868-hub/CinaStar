<?php
declare(strict_types=1);

final class Security
{
    public const COOKIE_NAME = 'cinamax_session';
    public const REFRESH_COOKIE_NAME = 'cinamax_refresh';
    public const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

    public static function sendHeaders(string $contentType = 'application/json; charset=utf-8'): void
    {
        header('Content-Type: ' . $contentType);
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('Permissions-Policy: geolocation=(), microphone=(), camera=()');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    }

    public static function json(array $payload, int $status = 200): never
    {
        http_response_code($status);
        self::sendHeaders();
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function getJsonBody(): array
    {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            self::json(['error' => 'Invalid JSON request payload'], 400);
        }
        return $decoded;
    }

    public static function clientIp(): string
    {
        $remote = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
        return substr((string) $remote, 0, 45);
    }

    public static function userAgent(): string
    {
        return substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? 'unknown'), 0, 255);
    }

    public static function isHttps(): bool
    {
        if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
            return true;
        }
        if (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') {
            return true;
        }
        return false;
    }

    public static function setSessionCookie(string $token, int $ttlSeconds = 604800): void
    {
        $secure = self::isHttps();
        setcookie(self::COOKIE_NAME, $token, [
            'expires' => time() + $ttlSeconds,
            'path' => '/',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => $secure ? 'None' : 'Lax',
        ]);
    }

    public static function setRefreshCookie(string $token, int $ttlSeconds = 2592000): void
    {
        $secure = self::isHttps();
        setcookie(self::REFRESH_COOKIE_NAME, $token, [
            'expires' => time() + $ttlSeconds,
            'path' => '/',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => $secure ? 'None' : 'Lax',
        ]);
    }

    public static function clearSessionCookie(): void
    {
        $secure = self::isHttps();
        setcookie(self::COOKIE_NAME, '', [
            'expires' => time() - 3600,
            'path' => '/',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => $secure ? 'None' : 'Lax',
        ]);
        setcookie(self::REFRESH_COOKIE_NAME, '', [
            'expires' => time() - 3600,
            'path' => '/',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => $secure ? 'None' : 'Lax',
        ]);
    }

    public static function extractSessionToken(): ?string
    {
        $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
        if (preg_match('/^Bearer\s+([A-Za-z0-9\-_]+)$/i', trim($authHeader), $m)) {
            return $m[1];
        }
        $cookie = $_COOKIE[self::COOKIE_NAME] ?? null;
        if (is_string($cookie) && preg_match('/^[A-Za-z0-9\-_]{32,128}$/', $cookie)) {
            return $cookie;
        }
        return null;
    }

    public static function verifyMutationOrigin(): void
    {
        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        if (in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) {
            return;
        }

        // Exempt server-to-server payment webhook verified by HMAC signature
        $route = (string) ($_GET['route'] ?? '');
        if ($route === '/payments/binance/webhook') {
            return;
        }

        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        $host = $_SERVER['HTTP_X_FORWARDED_HOST'] ?? ($_SERVER['HTTP_HOST'] ?? '');
        if ($origin !== '' && $host !== '') {
            $parsedOriginHost = parse_url($origin, PHP_URL_HOST);
            $expectedHost = explode(':', $host)[0];
            if ($parsedOriginHost && strcasecmp($parsedOriginHost, $expectedHost) !== 0) {
                self::json(['error' => 'Cross-origin request rejected'], 403);
            }
        }

        $xhr = $_SERVER['HTTP_X_REQUESTED_WITH'] ?? '';
        $hasBearer = str_starts_with($_SERVER['HTTP_AUTHORIZATION'] ?? '', 'Bearer ');
        if ($xhr === '' && !$hasBearer && $origin === '') {
            self::json(['error' => 'Missing CSRF verification header'], 403);
        }
    }

    public static function uuidv4(): string
    {
        $data = random_bytes(16);
        $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
        $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    public static function cleanString(?string $value, int $maxLength = 255): string
    {
        $trimmed = trim((string) ($value ?? ''));
        $stripped = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $trimmed) ?? '';
        return mb_substr($stripped, 0, $maxLength);
    }

    public static function logSecurityEvent(
        PDO $pdo,
        ?int $userId,
        string $eventType,
        string $severity,
        string $message
    ): void {
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO security_logs (user_id, event_type, severity, message, ip_address) VALUES (?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $userId,
                self::cleanString($eventType, 80),
                in_array($severity, ['info', 'warning', 'critical'], true) ? $severity : 'info',
                self::cleanString($message, 500),
                self::clientIp(),
            ]);
        } catch (Throwable $e) {
            error_log('[CinaMax Security Log Error] ' . $e->getMessage());
        }
    }

    public static function logAdminAction(
        PDO $pdo,
        int $adminUserId,
        string $action,
        ?string $targetType,
        ?string $targetId,
        ?string $details = null
    ): void {
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO admin_activity_logs (admin_user_id, action, target_type, target_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $adminUserId,
                self::cleanString($action, 100),
                $targetType ? self::cleanString($targetType, 64) : null,
                $targetId ? self::cleanString($targetId, 64) : null,
                $details ? self::cleanString($details, 1000) : null,
                self::clientIp(),
            ]);
        } catch (Throwable $e) {
            error_log('[CinaMax Admin Log Error] ' . $e->getMessage());
        }
    }

    public const ALLOWED_UPLOAD_SCOPES = [
        'movies/posters',
        'movies/backdrops',
        'movies/thumbnails',
        'movies/screenshots',
        'movies/gallery',
        'catalog',
        'branding',
        'offers',
        'qr',
        'proof',
        'avatar',
        'media',
    ];

    public const STAFF_UPLOAD_SCOPES = [
        'movies/posters',
        'movies/backdrops',
        'movies/thumbnails',
        'movies/screenshots',
        'movies/gallery',
        'catalog',
        'branding',
        'offers',
        'qr',
    ];

    public static function maxUploadBytes(): int
    {
        $mb = (int) (function_exists('cinamax_env') ? cinamax_env('MAX_UPLOAD_MB', '10') : '10');
        $mb = max(1, min(50, $mb > 0 ? $mb : 10));
        return $mb * 1024 * 1024;
    }

    public static function handleImageUpload(array $file, string $subFolder = 'media'): array
    {
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new InvalidArgumentException('Upload failed or no file received.');
        }

        $maxBytes = self::maxUploadBytes();
        $size = (int) ($file['size'] ?? 0);
        if ($size <= 0 || $size > $maxBytes) {
            throw new InvalidArgumentException('File exceeds maximum allowed upload size.');
        }

        $tmpPath = (string) ($file['tmp_name'] ?? '');
        if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
            throw new InvalidArgumentException('Invalid upload source.');
        }

        $origExt = strtolower(pathinfo((string) ($file['name'] ?? ''), PATHINFO_EXTENSION));
        if (!in_array($origExt, ['jpg', 'jpeg', 'png', 'webp'], true)) {
            throw new InvalidArgumentException('Unsupported file extension. Only JPG, JPEG, PNG, and WebP are permitted.');
        }

        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = $finfo->file($tmpPath);
        $allowedMimes = [
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'image/webp' => 'webp',
        ];
        if (!isset($allowedMimes[$mime])) {
            throw new InvalidArgumentException('Unsupported file type. Only JPG, PNG, and WebP images are allowed.');
        }

        $imageInfo = @getimagesize($tmpPath);
        if ($imageInfo === false || (int) $imageInfo[0] < 1 || (int) $imageInfo[1] < 1 || (int) $imageInfo[0] > 12000 || (int) $imageInfo[1] > 12000) {
            throw new InvalidArgumentException('Uploaded file is not a valid image or exceeds allowed dimensions.');
        }

        $cleanScope = trim(str_replace('\\', '/', $subFolder), '/');
        if (!in_array($cleanScope, self::ALLOWED_UPLOAD_SCOPES, true)) {
            throw new InvalidArgumentException('Invalid upload scope.');
        }

        $uploadsRoot = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads');
        if ($uploadsRoot === false) {
            throw new RuntimeException('Uploads storage directory missing.');
        }

        $targetDir = $uploadsRoot . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $cleanScope);
        if (!is_dir($targetDir) && !mkdir($targetDir, 0750, true) && !is_dir($targetDir)) {
            throw new RuntimeException('Unable to create upload folder.');
        }

        $ext = $allowedMimes[$mime];
        $randomName = bin2hex(random_bytes(16)) . '.' . $ext;
        $targetPath = $targetDir . DIRECTORY_SEPARATOR . $randomName;

        // Strict confinement check
        $resolvedTargetDir = realpath($targetDir);
        if ($resolvedTargetDir === false || !str_starts_with($resolvedTargetDir, $uploadsRoot . DIRECTORY_SEPARATOR)) {
            throw new RuntimeException('Upload path confinement violation.');
        }

        if (!move_uploaded_file($tmpPath, $targetPath)) {
            throw new RuntimeException('Failed to persist uploaded file.');
        }

        $dimensions = (int) $imageInfo[0] . 'x' . (int) $imageInfo[1];
        $sizeLabel = $size >= 1048576
            ? number_format($size / 1048576, 1) . ' MB'
            : max(1, (int) round($size / 1024)) . ' KB';

        return [
            'url' => '/uploads/' . $cleanScope . '/' . $randomName,
            'fileName' => $randomName,
            'dimensions' => $dimensions,
            'width' => (int) $imageInfo[0],
            'height' => (int) $imageInfo[1],
            'sizeLabel' => $sizeLabel,
            'mimeType' => $mime,
        ];
    }

    public static function deleteUploadIfUnreferenced(PDO $pdo, ?string $url): bool
    {
        if (!$url || !str_starts_with($url, '/uploads/')) {
            return false;
        }

        $checks = [
            'SELECT COUNT(*) FROM movies WHERE poster_path = ? OR backdrop_path = ? OR thumbnail_path = ?',
            'SELECT COUNT(*) FROM movie_screenshots WHERE image_path = ?',
            'SELECT COUNT(*) FROM movie_gallery WHERE image_path = ?',
            'SELECT COUNT(*) FROM series WHERE poster_path = ? OR backdrop_path = ?',
            'SELECT COUNT(*) FROM episodes WHERE thumbnail_path = ?',
            'SELECT COUNT(*) FROM website_settings WHERE logo_path = ? OR favicon_path = ?',
            'SELECT COUNT(*) FROM seo_settings WHERE og_image_path = ?',
            'SELECT COUNT(*) FROM payment_methods WHERE qr_image_path = ?',
        ];

        foreach ($checks as $sql) {
            $stmt = $pdo->prepare($sql);
            $paramCount = substr_count($sql, '?');
            $stmt->execute(array_fill(0, $paramCount, $url));
            if ((int) $stmt->fetchColumn() > 0) {
                return false;
            }
        }

        $uploadsRoot = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads');
        if ($uploadsRoot === false) {
            return false;
        }
        $rel = str_replace('/', DIRECTORY_SEPARATOR, substr($url, strlen('/uploads/')));
        $candidate = realpath($uploadsRoot . DIRECTORY_SEPARATOR . $rel);
        if ($candidate !== false && str_starts_with($candidate, $uploadsRoot . DIRECTORY_SEPARATOR) && is_file($candidate)) {
            return @unlink($candidate);
        }
        return false;
    }
}
