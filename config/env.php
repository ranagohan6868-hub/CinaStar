<?php
declare(strict_types=1);

/**
 * Lightweight, zero-dependency .env loader for XAMPP, Hostinger, cPanel, VPS, & Cloud PHP 8.2+.
 * Loads base .env and optional environment-specific overrides in /config/profiles/.
 */
function cinamax_load_env(string $envPath): void
{
    if (!is_file($envPath) || !is_readable($envPath)) {
        return;
    }

    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }

    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $name = trim(substr($trimmed, 0, $pos));
        $value = trim(substr($trimmed, $pos + 1));

        if (
            (str_starts_with($value, '"') && str_ends_with($value, '"')) ||
            (str_starts_with($value, "'") && str_ends_with($value, "'"))
        ) {
            $value = substr($value, 1, -1);
        }

        if ($name !== '' && getenv($name) === false && !isset($_ENV[$name])) {
            putenv($name . '=' . $value);
            $_ENV[$name] = $value;
        }
    }
}

function cinamax_env(string $key, ?string $default = null): ?string
{
    $val = $_ENV[$key] ?? getenv($key);
    if ($val === false || $val === null || $val === '') {
        return $default;
    }
    return (string) $val;
}

function cinamax_app_environment(): string
{
    $raw = strtolower((string) cinamax_env('APP_ENV', 'development'));
    if (in_array($raw, ['development', 'staging', 'production'], true)) {
        return $raw;
    }
    $host = strtolower((string) ($_SERVER['HTTP_HOST'] ?? 'localhost'));
    if (!str_contains($host, 'localhost') && !str_starts_with($host, '127.0.0.1')) {
        return 'production';
    }
    return 'development';
}

function cinamax_is_production(): bool
{
    return cinamax_app_environment() === 'production';
}

$cinamaxRoot = dirname(__DIR__);
cinamax_load_env($cinamaxRoot . DIRECTORY_SEPARATOR . '.env');
$activeProfileEnv = cinamax_app_environment();
cinamax_load_env($cinamaxRoot . DIRECTORY_SEPARATOR . '.env.' . $activeProfileEnv);
