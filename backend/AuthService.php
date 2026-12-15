<?php
declare(strict_types=1);

final class AuthService
{
    public const ROLE_LEVELS = [
        'super_admin' => 100,
        'admin' => 80,
        'moderator' => 60,
        'support_agent' => 40,
        'premium_user' => 20,
        'standard_user' => 10,
    ];

    public static function primaryAdminEmail(): string
    {
        return strtolower(trim((string) cinamax_env('ADMIN_EMAIL', 'ranagohan0@gmail.com')));
    }

    public static function ensureEnvAdminIfConfigured(PDO $pdo): void
    {
        $adminEmail = self::primaryAdminEmail();
        $envPass = cinamax_env('ADMIN_INITIAL_PASSWORD', '');
        if ($envPass === null || $envPass === '') {
            return;
        }

        $check = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
        $check->execute([$adminEmail]);
        if ($check->fetch()) {
            return;
        }

        $roleStmt = $pdo->prepare("SELECT id FROM roles WHERE slug = 'super_admin' LIMIT 1");
        $roleStmt->execute();
        $role = $roleStmt->fetch();
        if (!$role) {
            return;
        }

        $pdo->beginTransaction();
        try {
            $hash = password_hash($envPass, PASSWORD_DEFAULT);
            $stmt = $pdo->prepare(
                "INSERT INTO users (uuid, role_id, full_name, email, password_hash, status, email_verified_at, must_change_password, preferred_quality)
                 VALUES (?, ?, ?, ?, ?, 'active', UTC_TIMESTAMP(), 1, '4K UHD')"
            );
            $stmt->execute([Security::uuidv4(), $role['id'], 'Rana Gohan (Owner)', $adminEmail, $hash]);
            $userId = (int) $pdo->lastInsertId();

            $pdo->prepare('INSERT INTO admin_accounts (user_id, is_primary_owner, setup_completed_at) VALUES (?, 1, UTC_TIMESTAMP())')
                ->execute([$userId]);
            $pdo->prepare('INSERT INTO wallets (user_id, available_balance, pending_balance, total_deposited, currency) VALUES (?, 0.00, 0.00, 0.00, "USD")')
                ->execute([$userId]);

            Security::logSecurityEvent($pdo, $userId, 'admin_env_bootstrap', 'info', 'Initial super_admin provisioned from server environment variable');
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            error_log('[CinaMax Admin Env Bootstrap] ' . $e->getMessage());
        }
    }

    public static function bootstrapStatus(PDO $pdo): array
    {
        self::ensureEnvAdminIfConfigured($pdo);

        $stmt = $pdo->query(
            "SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' LIMIT 1"
        );
        $hasSuperAdmin = (bool) $stmt->fetch();
        return [
            'needsSetup' => !$hasSuperAdmin,
            'adminEmail' => self::primaryAdminEmail(),
        ];
    }

    public static function setupInitialAdmin(PDO $pdo, array $input): array
    {
        $status = self::bootstrapStatus($pdo);
        if (!$status['needsSetup']) {
            Security::json(['error' => 'Initial administrator account has already been claimed.'], 409);
        }

        $expectedEmail = self::primaryAdminEmail();
        $email = strtolower(trim((string) ($input['email'] ?? '')));
        $fullName = Security::cleanString($input['fullName'] ?? 'Platform Owner', 120);
        $password = (string) ($input['password'] ?? '');

        if ($email !== $expectedEmail) {
            Security::json(['error' => 'Initial setup is restricted to the designated owner email (' . $expectedEmail . ').'], 403);
        }
        if (strlen($password) < 10) {
            Security::json(['error' => 'Administrator password must be at least 10 characters long.'], 400);
        }

        $roleStmt = $pdo->prepare("SELECT id FROM roles WHERE slug = 'super_admin' LIMIT 1");
        $roleStmt->execute();
        $role = $roleStmt->fetch();
        if (!$role) {
            Security::json(['error' => 'Super Admin role missing in database.'], 500);
        }

        $pdo->beginTransaction();
        try {
            $hash = password_hash($password, PASSWORD_DEFAULT);
            $stmt = $pdo->prepare(
                "INSERT INTO users (uuid, role_id, full_name, email, password_hash, status, email_verified_at, must_change_password, preferred_quality)
                 VALUES (?, ?, ?, ?, ?, 'active', UTC_TIMESTAMP(), 0, '4K UHD')"
            );
            $stmt->execute([Security::uuidv4(), $role['id'], $fullName ?: 'Platform Owner', $email, $hash]);
            $userId = (int) $pdo->lastInsertId();

            $pdo->prepare('INSERT INTO admin_accounts (user_id, is_primary_owner, setup_completed_at) VALUES (?, 1, UTC_TIMESTAMP())')
                ->execute([$userId]);
            $pdo->prepare('INSERT INTO wallets (user_id, available_balance, pending_balance, total_deposited, currency) VALUES (?, 0.00, 0.00, 0.00, "USD")')
                ->execute([$userId]);

            $session = self::issueSession($pdo, $userId);
            Security::logSecurityEvent($pdo, $userId, 'admin_claimed', 'info', 'Primary super_admin account setup completed via first-run claim');
            $pdo->commit();

            $user = self::fetchUserPublic($pdo, $userId);
            return ['user' => $user, 'token' => $session['token'], 'csrfToken' => $session['csrfToken']];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Security::json(['error' => 'Unable to complete admin setup.'], 500);
        }
    }

    public static function register(PDO $pdo, array $input): array
    {
        $fullName = Security::cleanString($input['fullName'] ?? '', 120);
        $email = strtolower(trim((string) ($input['email'] ?? '')));
        $password = (string) ($input['password'] ?? '');

        if ($fullName === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Security::json(['error' => 'Valid full name and email address are required.'], 400);
        }
        if (strlen($password) < 8) {
            Security::json(['error' => 'Password must be at least 8 characters long.'], 400);
        }

        // Prevent public signup with reserved owner email before setup
        if ($email === self::primaryAdminEmail()) {
            Security::json(['error' => 'This email is reserved for platform ownership.'], 403);
        }

        $exists = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
        $exists->execute([$email]);
        if ($exists->fetch()) {
            Security::json(['error' => 'An account with this email already exists.'], 409);
        }

        // Strict public signup role: standard_user only
        $roleStmt = $pdo->prepare("SELECT id FROM roles WHERE slug = 'standard_user' LIMIT 1");
        $roleStmt->execute();
        $role = $roleStmt->fetch();
        if (!$role) {
            Security::json(['error' => 'Default user role missing in database.'], 500);
        }

        $pdo->beginTransaction();
        try {
            $hash = password_hash($password, PASSWORD_DEFAULT);
            $stmt = $pdo->prepare(
                "INSERT INTO users (uuid, role_id, full_name, email, password_hash, status, preferred_quality)
                 VALUES (?, ?, ?, ?, ?, 'active', '1080p FHD')"
            );
            $stmt->execute([Security::uuidv4(), $role['id'], $fullName, $email, $hash]);
            $userId = (int) $pdo->lastInsertId();

            $pdo->prepare('INSERT INTO wallets (user_id, available_balance, pending_balance, total_deposited, currency) VALUES (?, 0.00, 0.00, 0.00, "USD")')
                ->execute([$userId]);
            $pdo->prepare('INSERT INTO notifications (user_id, title, message, category) VALUES (?, ?, ?, ?)')
                ->execute([$userId, 'Welcome to CinaStar', 'Your account is active. Top up your wallet or explore free catalog previews.', 'account']);

            $session = self::issueSession($pdo, $userId);
            Security::logSecurityEvent($pdo, $userId, 'user_registered', 'info', 'New standard_user registered');
            $pdo->commit();

            return ['user' => self::fetchUserPublic($pdo, $userId), 'token' => $session['token'], 'csrfToken' => $session['csrfToken']];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Security::json(['error' => 'Registration failed.'], 500);
        }
    }

    public static function login(PDO $pdo, array $input): array
    {
        self::ensureEnvAdminIfConfigured($pdo);

        $email = strtolower(trim((string) ($input['email'] ?? '')));
        $password = (string) ($input['password'] ?? '');
        $ip = Security::clientIp();

        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
            Security::json(['error' => 'Email and password are required.'], 400);
        }

        // Brute-force protection: max 5 failed attempts per 15 min per IP or email
        $rateStmt = $pdo->prepare(
            "SELECT COUNT(*) AS fail_count FROM login_attempts
             WHERE was_successful = 0
               AND attempted_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 15 MINUTE)
               AND (email = ? OR ip_address = ?)"
        );
        $rateStmt->execute([$email, $ip]);
        $fails = (int) ($rateStmt->fetch()['fail_count'] ?? 0);
        if ($fails >= 5) {
            Security::logSecurityEvent($pdo, null, 'login_rate_limited', 'warning', "Rate limit triggered for {$email}");
            Security::json(['error' => 'Too many failed login attempts. Please wait 15 minutes before retrying.'], 429);
        }

        $stmt = $pdo->prepare(
            "SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = ? LIMIT 1"
        );
        $stmt->execute([$email]);
        $userRow = $stmt->fetch();

        $validPassword = $userRow && password_verify($password, (string) $userRow['password_hash']);
        if (!$validPassword) {
            $pdo->prepare('INSERT INTO login_attempts (email, ip_address, was_successful, user_agent) VALUES (?, ?, 0, ?)')
                ->execute([$email, $ip, Security::userAgent()]);
            Security::logSecurityEvent($pdo, $userRow ? (int) $userRow['id'] : null, 'login_failed', 'warning', "Failed sign-in attempt for {$email}");
            Security::json(['error' => 'Invalid email or password.'], 401);
        }

        if ($userRow['status'] !== 'active') {
            Security::logSecurityEvent($pdo, (int) $userRow['id'], 'login_blocked_status', 'warning', "Blocked sign-in due to status={$userRow['status']}");
            Security::json(['error' => 'Account is ' . $userRow['status'] . '. Contact platform support.'], 403);
        }

        $userId = (int) $userRow['id'];
        $pdo->prepare('INSERT INTO login_attempts (email, ip_address, was_successful, user_agent) VALUES (?, ?, 1, ?)')
            ->execute([$email, $ip, Security::userAgent()]);
        $pdo->prepare('UPDATE users SET last_login_at = UTC_TIMESTAMP(), last_login_ip = ? WHERE id = ?')
            ->execute([$ip, $userId]);

        $rememberMe = !empty($input['rememberMe']) && empty($input['sharedDevice']);
        $session = self::issueSession($pdo, $userId, $rememberMe ? 604800 : 86400);
        if ($rememberMe) {
            self::issueRefreshToken($pdo, $userId);
        }
        Security::logSecurityEvent($pdo, $userId, 'login_success', 'info', 'Successful sign-in');

        return [
            'user' => self::fetchUserPublic($pdo, $userId),
            'token' => $session['token'],
            'csrfToken' => $session['csrfToken'],
            'rememberMe' => $rememberMe,
        ];
    }

    public static function issueRefreshToken(PDO $pdo, int $userId, int $ttlSeconds = 2592000): void
    {
        try {
            $token = bin2hex(random_bytes(32));
            $tokenHash = Security::hashToken($token);
            $family = Security::uuidv4();
            $stmt = $pdo->prepare(
                "INSERT INTO refresh_tokens (user_id, token_hash, token_family, device_label, ip_address, user_agent, expires_at)
                 VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))"
            );
            $stmt->execute([
                $userId,
                $tokenHash,
                $family,
                substr(Security::userAgent(), 0, 120),
                Security::clientIp(),
                Security::userAgent(),
                $ttlSeconds,
            ]);
            Security::setRefreshCookie($token, $ttlSeconds);
        } catch (Throwable $e) {
            // Gracefully skip if migration 0007 has not been applied yet
        }
    }

    public static function rotateRefreshToken(PDO $pdo): ?array
    {
        $rawToken = $_COOKIE[Security::REFRESH_COOKIE_NAME] ?? '';
        if (!is_string($rawToken) || !preg_match('/^[A-Fa-f0-9]{64}$/', $rawToken)) {
            return null;
        }
        $hash = Security::hashToken($rawToken);
        $stmt = $pdo->prepare(
            "SELECT rt.*, u.status FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
             WHERE rt.token_hash = ? AND rt.revoked_at IS NULL AND rt.expires_at > UTC_TIMESTAMP() LIMIT 1"
        );
        $stmt->execute([$hash]);
        $row = $stmt->fetch();
        if (!$row || $row['status'] !== 'active') {
            Security::clearSessionCookie();
            return null;
        }
        $userId = (int) $row['user_id'];
        $pdo->prepare('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE id = ?')->execute([(int) $row['id']]);
        self::issueRefreshToken($pdo, $userId);
        $session = self::issueSession($pdo, $userId, 604800);
        return [
            'user' => self::fetchUserPublic($pdo, $userId),
            'token' => $session['token'],
            'csrfToken' => $session['csrfToken'],
        ];
    }

    public static function revokeAllUserSessions(PDO $pdo, int $userId): void
    {
        $pdo->prepare('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL')->execute([$userId]);
        try {
            $pdo->prepare('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL')->execute([$userId]);
        } catch (Throwable $e) {
            // ignore pre-migration
        }
    }

    public static function issueSession(PDO $pdo, int $userId, int $ttlSeconds = 604800): array
    {
        $token = bin2hex(random_bytes(32));
        $tokenHash = Security::hashToken($token);
        $csrfToken = bin2hex(random_bytes(32));

        $stmt = $pdo->prepare(
            "INSERT INTO user_sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at)
             VALUES (?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))"
        );
        $stmt->execute([
            $userId,
            $tokenHash,
            $csrfToken,
            Security::clientIp(),
            Security::userAgent(),
            $ttlSeconds,
        ]);

        Security::setSessionCookie($token, $ttlSeconds);
        return ['token' => $token, 'csrfToken' => $csrfToken];
    }

    public static function getAuthenticatedUser(PDO $pdo): ?array
    {
        $token = Security::extractSessionToken();
        if ($token === null) {
            return null;
        }
        $tokenHash = Security::hashToken($token);
        $stmt = $pdo->prepare(
            "SELECT u.id, u.uuid, u.full_name, u.email, u.avatar_path, u.status, u.must_change_password,
                    u.preferred_quality, u.preferred_audio, u.subtitles_default, u.autoplay_next,
                    r.slug AS role_slug, r.name AS role_name, s.id AS session_id
             FROM user_sessions s
             JOIN users u ON u.id = s.user_id
             JOIN roles r ON r.id = u.role_id
             WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP()
             LIMIT 1"
        );
        $stmt->execute([$tokenHash]);
        $row = $stmt->fetch();
        if (!$row || $row['status'] !== 'active') {
            return null;
        }
        return self::fetchUserPublic($pdo, (int) $row['id'], (int) $row['session_id']);
    }

    public static function requireAuth(PDO $pdo): array
    {
        $user = self::getAuthenticatedUser($pdo);
        if (!$user) {
            Security::json(['error' => 'Authentication required.'], 401);
        }
        return $user;
    }

    public const ALL_PERMISSIONS = [
        'upload_movies', 'edit_movies', 'delete_movies', 'manage_users', 'change_user_roles',
        'manage_plans', 'manage_payments', 'manage_wallets', 'manage_downloads',
        'manage_website_settings', 'access_analytics', 'manage_seo', 'manage_ads',
        'manage_currencies', 'manage_trash', 'manage_support_chat', 'manage_chatbot', 'manage_maintenance',
    ];

    public const ADMIN_LEVEL_PERMISSIONS = [
        'delete_movies', 'manage_users', 'change_user_roles', 'manage_plans',
        'manage_payments', 'manage_wallets', 'manage_website_settings', 'manage_ads',
        'manage_currencies', 'manage_trash', 'manage_maintenance',
    ];

    public const DEFAULT_ROLE_PERMISSIONS = [
        'super_admin' => self::ALL_PERMISSIONS,
        'admin' => [
            'upload_movies', 'edit_movies', 'delete_movies', 'manage_users',
            'manage_plans', 'manage_payments', 'manage_wallets', 'manage_downloads',
            'manage_website_settings', 'access_analytics', 'manage_seo', 'manage_ads',
            'manage_currencies', 'manage_trash', 'manage_support_chat', 'manage_chatbot', 'manage_maintenance',
        ],
        'moderator' => ['upload_movies', 'edit_movies', 'manage_downloads', 'access_analytics', 'manage_trash', 'manage_support_chat'],
        'support_agent' => ['manage_support_chat'],
        'premium_user' => [],
        'standard_user' => [],
    ];

    public static function resolveUserPermissions(PDO $pdo, int $userId, string $roleSlug): array
    {
        if ($roleSlug === 'super_admin') {
            return ['permissions' => self::ALL_PERMISSIONS, 'explicit' => new stdClass()];
        }
        $base = array_fill_keys(self::DEFAULT_ROLE_PERMISSIONS[$roleSlug] ?? [], true);
        $explicit = [];
        try {
            $stmt = $pdo->prepare(
                'SELECT p.slug, up.is_granted FROM user_permissions up JOIN permissions p ON p.id = up.permission_id WHERE up.user_id = ?'
            );
            $stmt->execute([$userId]);
            foreach ($stmt->fetchAll() as $row) {
                $slug = (string) $row['slug'];
                $granted = (bool) $row['is_granted'];
                $explicit[$slug] = $granted;
                if ($granted) {
                    $base[$slug] = true;
                } else {
                    unset($base[$slug]);
                }
            }
        } catch (Throwable $e) {
            // Table may not exist yet before running migration 0003
        }
        $resolved = array_values(array_filter(self::ALL_PERMISSIONS, fn($p) => !empty($base[$p])));
        return ['permissions' => $resolved, 'explicit' => $explicit ?: new stdClass()];
    }

    public static function requirePermission(PDO $pdo, string $permission): array
    {
        $user = self::requireAuth($pdo);
        if (!in_array($permission, $user['permissions'] ?? [], true)) {
            Security::logSecurityEvent($pdo, (int) $user['id'], 'permission_denied', 'warning', 'Missing permission: ' . $permission);
            Security::json(['error' => 'Permission denied: requires "' . $permission . '".'], 403);
        }
        return $user;
    }

    public static function requireRole(PDO $pdo, array $allowedRoles): array
    {
        $user = self::requireAuth($pdo);
        if (!in_array($user['role'], $allowedRoles, true)) {
            Security::logSecurityEvent($pdo, (int) $user['id'], 'rbac_denied', 'warning', 'Unauthorized access attempt to restricted endpoint');
            Security::json(['error' => 'Insufficient permissions for this action.'], 403);
        }
        return $user;
    }

    public static function fetchUserPublic(PDO $pdo, int $userId, ?int $currentSessionId = null): ?array
    {
        $stmt = $pdo->prepare(
            "SELECT u.id, u.uuid, u.full_name, u.email, u.avatar_path, u.status, u.must_change_password,
                    u.preferred_quality, u.preferred_audio, u.subtitles_default, u.autoplay_next,
                    u.last_login_at, u.last_login_ip, u.created_at,
                    r.slug AS role, r.name AS role_label
             FROM users u
             JOIN roles r ON r.id = u.role_id
             WHERE u.id = ? LIMIT 1"
        );
        $stmt->execute([$userId]);
        $user = $stmt->fetch();
        if (!$user) {
            return null;
        }

        $walletStmt = $pdo->prepare('SELECT available_balance, pending_balance, total_deposited, currency FROM wallets WHERE user_id = ? LIMIT 1');
        $walletStmt->execute([$userId]);
        $wallet = $walletStmt->fetch() ?: ['available_balance' => '0.00', 'pending_balance' => '0.00', 'total_deposited' => '0.00', 'currency' => 'USD'];

        $subStmt = $pdo->prepare(
            "SELECT us.id, us.plan_id, us.status, us.starts_at, us.expires_at, sp.name AS plan_name, sp.slug AS plan_slug, sp.quality_limit, sp.max_devices
             FROM user_subscriptions us
             JOIN subscription_plans sp ON sp.id = us.plan_id
             WHERE us.user_id = ? AND us.status = 'active' AND us.expires_at > UTC_TIMESTAMP()
             ORDER BY us.expires_at DESC LIMIT 1"
        );
        $subStmt->execute([$userId]);
        $activeSub = $subStmt->fetch() ?: null;

        // Auto-downgrade expired premium_user to standard_user
        if ($user['role'] === 'premium_user' && !$activeSub) {
            $stdId = $pdo->query("SELECT id FROM roles WHERE slug = 'standard_user' LIMIT 1")->fetchColumn();
            if ($stdId) {
                $pdo->prepare('UPDATE users SET role_id = ? WHERE id = ?')->execute([(int) $stdId, $userId]);
                $user['role'] = 'standard_user';
                $user['role_label'] = 'Standard User';
            }
        }

        $permInfo = self::resolveUserPermissions($pdo, $userId, (string) $user['role']);
        $preferredCurrency = 'USD';
        try {
            $curVal = $pdo->query("SELECT preferred_currency FROM users WHERE id = " . (int) $userId)->fetchColumn();
            if (in_array($curVal, ['USD', 'PKR', 'INR'], true)) {
                $preferredCurrency = $curVal;
            }
        } catch (Throwable $e) {
            // pre-migration fallback
        }

        return [
            'id' => (int) $user['id'],
            'uuid' => $user['uuid'],
            'fullName' => $user['full_name'],
            'email' => $user['email'],
            'avatarUrl' => $user['avatar_path'],
            'role' => $user['role'],
            'roleLabel' => $user['role_label'],
            'permissions' => $permInfo['permissions'],
            'explicitPermissions' => $permInfo['explicit'],
            'status' => $user['status'],
            'mustChangePassword' => (bool) $user['must_change_password'],
            'preferredQuality' => $user['preferred_quality'],
            'preferredAudio' => $user['preferred_audio'],
            'preferredCurrency' => $preferredCurrency,
            'subtitlesDefault' => (bool) $user['subtitles_default'],
            'autoplayNext' => (bool) $user['autoplay_next'],
            'lastLoginAt' => $user['last_login_at'],
            'lastLoginIp' => $user['last_login_ip'],
            'createdAt' => $user['created_at'],
            'currentSessionId' => $currentSessionId,
            'wallet' => [
                'availableBalance' => (float) $wallet['available_balance'],
                'pendingBalance' => (float) $wallet['pending_balance'],
                'totalDeposited' => (float) $wallet['total_deposited'],
                'currency' => $wallet['currency'],
            ],
            'activeSubscription' => $activeSub ? [
                'id' => (int) $activeSub['id'],
                'planId' => (int) $activeSub['plan_id'],
                'planName' => $activeSub['plan_name'],
                'planSlug' => $activeSub['plan_slug'],
                'qualityLimit' => $activeSub['quality_limit'],
                'maxDevices' => (int) $activeSub['max_devices'],
                'startsAt' => $activeSub['starts_at'],
                'expiresAt' => $activeSub['expires_at'],
            ] : null,
        ];
    }
}
