# Google AdSense Compliance & SEO Technical Checklist

## Implemented Technical SEO Features
- **Dynamic Meta Tags (`SeoHead.tsx`)**: Updates `<title>`, `<meta name="description">`, `<meta name="robots">`, OpenGraph (`og:title`, `og:description`, `og:url`, `og:image`, `og:site_name`), and `<link rel="canonical">` per page.
- **Structured Data (JSON-LD)**: Injects `Schema.org` `WebSite`, `Movie`, and `TVSeries` metadata on public views.
- **Dynamic `sitemap.xml` & `robots.txt`**: Served dynamically by both PHP (`backend/SeoGenerator.php`) and Node (`server.ts`), excluding private `/admin`, `/user`, and `/api/` paths.
- **Custom 404 Page (`NotFoundView.tsx`)**: Prevents soft-404 indexing errors on missing slugs/routes.

## Implemented Google AdSense Policy Controls
- **Required Legal & Trust Pages**: Live About Us (`/about`), Contact Support (`/contact` with functional ticket form), Privacy Policy (`/privacy`), Terms & Conditions (`/terms`), Cookie Policy (`/cookies`), and DMCA (`/dmca`) linked cleanly from the footer.
- **Cookie & Privacy Consent Banner (`CookieBanner.tsx`)**: Allows visitors to accept all cookies or restrict to essential session cookies.
- **Labeled, Non-Intrusive Ad Slots (`AdSlot.tsx`)**: Clearly labeled `Advertisement`, disabled by default, hidden for ad-free Premium subscribers, and never placed inside auth modals, checkout pages, or error screens.

## Pre-Submission Manual Review Steps
1. Replace default placeholder catalog content/images with fully licensed or original media & synopses before applying for AdSense monetization.
2. Add your AdSense `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-..." crossorigin="anonymous"></script>` and `ads.txt` file after Google approves your domain.
3. Configure Publisher ID (`ca-pub-...`) and Ad Unit IDs inside **Admin Console -> SEO & AdSense**.
