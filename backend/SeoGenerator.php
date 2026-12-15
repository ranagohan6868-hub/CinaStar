<?php
declare(strict_types=1);

final class SeoGenerator
{
    public static function outputRobotsTxt(PDO $pdo): never
    {
        $stmt = $pdo->query('SELECT canonical_base_url, robots_allow_indexing FROM seo_settings WHERE id = 1');
        $seo = $stmt->fetch() ?: ['canonical_base_url' => 'https://cinastar.studio', 'robots_allow_indexing' => 1];
        $base = rtrim((string) ($seo['canonical_base_url'] ?? 'https://cinastar.studio'), '/');

        header('Content-Type: text/plain; charset=utf-8');
        if ((int) ($seo['robots_allow_indexing'] ?? 1) === 1) {
            echo "User-agent: *\n";
            echo "Allow: /\n";
            echo "Disallow: /api/\n";
            echo "Disallow: /admin\n";
            echo "Disallow: /user\n";
            echo "Disallow: /watch/\n";
            echo "Disallow: /download/\n";
            echo "Sitemap: {$base}/sitemap.xml\n";
        } else {
            echo "User-agent: *\n";
            echo "Disallow: /\n";
        }
        exit;
    }

    public static function outputSitemapXml(PDO $pdo): never
    {
        $stmt = $pdo->query('SELECT canonical_base_url FROM seo_settings WHERE id = 1');
        $seo = $stmt->fetch() ?: ['canonical_base_url' => 'https://cinastar.studio'];
        $base = htmlspecialchars(rtrim((string) ($seo['canonical_base_url'] ?? 'https://cinastar.studio'), '/'), ENT_XML1);

        $staticPaths = ['', '/movies', '/series', '/categories', '/app', '/about', '/contact', '/privacy', '/terms', '/cookies', '/dmca'];
        $movies = $pdo->query('SELECT slug, updated_at FROM movies WHERE is_published = 1 ORDER BY updated_at DESC')->fetchAll();
        $series = $pdo->query('SELECT slug, updated_at FROM series WHERE is_published = 1 ORDER BY updated_at DESC')->fetchAll();

        header('Content-Type: application/xml; charset=utf-8');
        echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
        echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
        foreach ($staticPaths as $path) {
            echo "  <url><loc>{$base}{$path}</loc><changefreq>daily</changefreq></url>\n";
        }
        foreach ($movies as $movie) {
            $slug = htmlspecialchars((string) $movie['slug'], ENT_XML1);
            $date = substr((string) $movie['updated_at'], 0, 10);
            echo "  <url><loc>{$base}/movie/{$slug}</loc><lastmod>{$date}</lastmod><changefreq>weekly</changefreq></url>\n";
        }
        foreach ($series as $item) {
            $slug = htmlspecialchars((string) $item['slug'], ENT_XML1);
            $date = substr((string) $item['updated_at'], 0, 10);
            echo "  <url><loc>{$base}/series/{$slug}</loc><lastmod>{$date}</lastmod><changefreq>weekly</changefreq></url>\n";
        }
        echo "</urlset>\n";
        exit;
    }
}
