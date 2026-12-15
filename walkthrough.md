# CinaMax — Architecture, Setup & Verification Walkthrough

CinaMax is a full-stack digital cinema, web series, subscription, wallet, CMS, and administrative platform built with **React + Vite + Tailwind CSS v4** on the frontend and dual backend targets:
1. **Production PHP 8.2+ / MySQL 8+ PDO API** (`database/cinamax.sql`, `database/migrations/`, `config/`, `backend/`, `api/index.php`, `.htaccess`, `uploads/.htaccess`) designed for **Windows XAMPP** and **Hostinger shared hosting** without requiring Node.js in production after building static assets (`npm run build`).
2. **Live Preview Express + Vite Server** (`server.ts`, `server/routes.ts`, `server/auth.ts`, `server/store.ts`, `server/mediaAccess.ts`, `server/syncEvents.ts`) running on port `3000` in this container (where `php` and `mysql` binaries are not installed), implementing matching `/api/*` endpoints, real-time SSE admin-to-storefront sync, RBAC, chunked local video uploads (`.mp4`, `.webm`, `.mkv`, `.m3u8`, `.mpd`), tokenized HTTP 206 streaming, multi-format HLS/DASH/embed playback authorization, wallet/deposit transactions, and SEO/sitemap routes.

---

# Security Summary

- **Owner Bootstrap (`ranagohan0@gmail.com`)**: Never ships with a hardcoded password. Initial `super_admin` access is provisioned either via `ADMIN_INITIAL_PASSWORD` (`must_change_password = 1`) or the one-time First-Run Owner Claim flow (`POST /api/bootstrap/admin-setup`), which permanently locks once a `super_admin` exists (`409 Conflict` on repeat attempts).
- **Session, CSRF & Rate-Limiting Hygiene**: Passwords use strong salted hashing (`password_hash` / `PASSWORD_DEFAULT` in PHP; `crypto.scryptSync` + `crypto.timingSafeEqual` in Express). Sessions issue `HttpOnly`, `SameSite` cookies paired with `Origin` + `X-Requested-With` CSRF protection on mutations, and IP-based rate limits guard authentication and support ticket submission endpoints. No auth tokens are stored in `localStorage` or `sessionStorage`.
- **Granular RBAC & Role-Escalation Boundaries**: Registration strictly assigns `standard_user`, ignoring client-supplied role fields. Admin catalog, media (`PUT /api/admin/movies/:id/screenshots`, `POST /api/admin/media/delete`), source testing (`POST /api/admin/sources/test`), category/genre, and download endpoints enforce explicit per-permission gates (`upload_movies`, `edit_movies`, `delete_movies`, `manage_downloads`, etc.). Only `super_admin` can promote or modify `admin` accounts, and manually promoted `premium_user` accounts are preserved unless tied to an expired paid subscription.
- **Embed Domain Allowlist & Sandboxed Iframes**: Embedded video players require HTTPS URLs whose host matches the administrator-configured **Allowed Embed Domains** list in Website Settings (`website_settings.allowed_embed_domains_json`). Both backend authorization endpoints and the frontend `CinaMaxVideoPlayer` enforce this allowlist and apply restrictive iframe `sandbox` and `referrerPolicy` attributes.
- **SSRF-Safe Video Source Testing**: The Admin source tester (`POST /api/admin/sources/test`) validates URL schemes (`http`/`https`), resolves hostnames via DNS, and blocks loopback, link-local, RFC1918 private networks, metadata IPs, and unsafe redirect targets before performing remote connectivity probes.
- **URL & CMS Input Sanitization**: Movie trailer/stream/download/embed URLs and website customization fields (`logoUrl`, `faviconUrl`, social links, OG image URL, primary/secondary `#hex` theme colors) pass server-side `sanitizeSafeUrl` and hex validation, stripping unsafe schemes such as `javascript:`.
- **Upload Hardening, Streaming Tokens & Search Engine Exclusion**: Image uploads verify binary magic bytes (`JPG`, `PNG`, `WebP`) within a `10 MB` limit and disable script execution via `uploads/.htaccess`. Chunked local video uploads verify container signatures (`.mp4`, `.webm`, `.mkv`, `.m3u8`, `.mpd`), persist chunk metadata safely, and serve private files through HMAC-SHA256 signed tokens (`MEDIA_TOKEN_SECRET`) supporting HTTP `206 Partial Content` Range requests for playback and `Content-Disposition: attachment` for downloads. Dedicated `/watch/*` and `/download/*` routes emit `noindex, nofollow` + canonical links pointing to the catalog movie/series page and are disallowed in `/robots.txt` and excluded from `/sitemap.xml`.
- **Transactional Wallet & Single-Credit Guarantee**: Wallet debits, subscription purchases, and deposit approvals run inside database transactions with row locking (`FOR UPDATE` in PDO) and status idempotency checks (`pending` only), returning `409 Conflict` on duplicate approval attempts.
- **Dependency Vulnerability Audit**: `bun audit` completed with **0 vulnerabilities** across 287 audited packages.

---

## PoC Verification

### 1. Build, TypeScript & Dependency Verification
- `compile_applet` (`vite build`): **Succeeded**.
- `lint_applet` (`tsc --noEmit`): **Succeeded** with 0 TypeScript errors.
- `bun audit`: **Passed** (0 vulnerabilities across 287 packages).

### 2. Live Server Endpoint, Routing & SEO Verification (`http://127.0.0.1:3000`)
Verified against running `tsx server.ts`:
- `GET /api/health` -> `200 OK` (`{"ok":true,"engine":"express-node"}`)
- `GET /robots.txt` -> `200 OK` (`Disallow: /watch/` and `Disallow: /download/` present alongside `/api/`, `/admin`, `/user`)
- `GET /sitemap.xml` -> `200 OK` (contains only canonical catalog URLs, excluding `/watch/*` and `/download/*`)
- `GET /watch/midnight-in-mumbai` & `GET /download/midnight-in-mumbai` -> `200 OK` (SPA routes served for direct new-tab loading)
- `GET /api/catalog/access/movie/midnight-in-mumbai` -> `200 OK` (returns enriched metadata, default quality, and allowed embed domains)

### 3. Multi-Format Streaming, Source Fallback, Download & Security Verification (Isolated Runtime on Port `3999`)
Executed end-to-end automated assertions (`ALL_POC_ASSERTIONS_PASSED`):
1. **RBAC & SSRF Protection on Source Testing**: Unprivileged `standard_user` requests to `POST /api/admin/sources/test` returned `403`. Admin source probes targeting `127.0.0.1`, `169.254.169.254`, and non-allowlisted embed domains were rejected (`ok: false`).
2. **Multi-Source & Multi-Format Attachment**: Chunked `.mp4` upload (`201 Created`) alongside external HLS `.m3u8`, MPEG-DASH `.mpd`, and allowlisted Vimeo `embed` sources attached to the same movie — including two distinct sources sharing `720p` (`Primary Local MP4` + `HLS Adaptive Mirror`) — preserved independently and sorted by `isDefault` + `priority`.
3. **Stream Authorization, Tokenized Range Streaming & Fallback Queue**: `POST /api/catalog/stream` returned the default source plus ordered `fallbackSources[]`, served local private video bytes over `HTTP 206 Partial Content` (`Range: bytes=0-1023` -> `1024` bytes), returned direct CDN URLs when selecting HLS `.m3u8` / DASH `.mpd` by `sourceId`, returned allowlisted Vimeo `embedUrl`, and flagged non-allowlisted embeds as disallowed.
4. **Authorized Offline Downloads**: `POST /api/catalog/download` issued tokenized local file downloads serving `Content-Disposition: attachment` (`200 OK`) for uploaded MP4 tracks and returned explicit external `downloadUrl` (`isExternal: true`) when configured on CDN streams.

### 4. External Runtimes Not Executed in Container
- **PHP 8.2+ / MySQL 8+ PDO & Apache `.htaccess` rules**: Not executed in this Linux preview container because `php` and `mysql` binaries are not installed; deploy and validate on XAMPP or Hostinger using `database/cinamax.sql`, `database/migrations/2026_12_12_0005_movie_sources_upgrade.sql`, `docs/XAMPP_INSTALLATION.md`, and `docs/HOSTINGER_DEPLOYMENT.md`.
- **Live Binance Pay Merchant Orders & SMTP Mail**: Require real merchant API keys and SMTP credentials configured in `.env`.
