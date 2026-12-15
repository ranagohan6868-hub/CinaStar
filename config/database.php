<?php
declare(strict_types=1);

require_once __DIR__ . '/env.php';

/**
 * Returns a singleton PDO connection configured for MySQL 8+ / MariaDB 10.6+ in UTC.
 */
function cinamax_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = cinamax_env('DB_HOST', '127.0.0.1');
    $port = cinamax_env('DB_PORT', '3306');
    $name = cinamax_env('DB_NAME', 'cinamax');
    $user = cinamax_env('DB_USER', 'root');
    $pass = cinamax_env('DB_PASS', '');

    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $name);

    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci, time_zone = '+00:00'",
    ];

    try {
        $pdo = new PDO($dsn, (string) $user, (string) $pass, $options);
        return $pdo;
    } catch (PDOException $e) {
        error_log('[CinaMax DB Error] ' . $e->getMessage());
        throw new RuntimeException('Database connection unavailable. Verify database credentials and MySQL service.');
    }
}
