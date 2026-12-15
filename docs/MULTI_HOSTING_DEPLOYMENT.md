# CinaStar Multi-Hosting & Extreme Video Upload Deployment Guide

This guide covers deploying CinaStar across local development, shared hosting, VPS/dedicated servers, cloud hosting, and S3-compatible object storage without changing core application code.

---

## 1. Environment Configuration Profiles

CinaStar reads `.env` and optional environment overrides (`.env.development`, `.env.staging`, `.env.production`):

- **Root template**: `.env.example`
- **Development (XAMPP / Windows / Local)**: `config/profiles/.env.development.example`
- **Staging (Pre-production QA)**: `config/profiles/.env.staging.example`
- **Production (Live HTTPS)**: `config/profiles/.env.production.example`

Never commit `.env` or secret keys (`DB_PASS`, `MEDIA_TOKEN_SECRET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `BINANCE_PAY_SECRET_KEY`).

---

## 2. Supported Hosting Environments

| Hosting Profile ID | Runtime Engine | Recommended Video Storage | Web Server Config |
|---|---|---|---|
| `xampp-local` | PHP 8.2+ / Apache or Node.js | Private local path outside `htdocs` | `deploy/apache/cinamax-vhost.conf.example` |
| `hostinger-shared` | PHP 8.2+ / Apache / MySQL | Private `../cinamax_private_videos` or S3 | `deploy/php/uploads.user.ini.example` |
| `hostinger-vps` | Node.js or PHP-FPM + Nginx | Dedicated volume or S3 | `deploy/nginx/cinamax.conf.example` |
| `cpanel-hosting` | PHP 8.2+ / Apache / CloudLinux | Directory outside `public_html` or S3 | `deploy/php/uploads.user.ini.example` |
| `apache-hosting` | Apache + PHP or Reverse Proxy | Dedicated volume outside web root | `deploy/apache/cinamax-vhost.conf.example` |
| `nginx-hosting` | Nginx + PHP-FPM or Node.js | Dedicated mount or S3 | `deploy/nginx/cinamax.conf.example` |
| `linux-vps` | Node.js (`systemd`) or PHP-FPM | Attached block storage + Nginx `X-Accel` | `deploy/systemd/cinamax-node.service.example` |
| `dedicated-server` | Node.js / PHP-FPM + RAID | Local NVMe / RAID array + optional `ffprobe` | `deploy/nginx/cinamax.conf.example` |
| `cloud-hosting` | Container / Managed Cloud | S3-compatible Object Storage (direct PUT) | `.env` S3 settings |
| `auto` | Auto-detected from OS/host/env | Adapts to detected host & `.env` | — |

Admins can override or inspect auto-detection in **Admin Console → System → Video Storage & Hosting**.

---

## 3. Extreme Video Upload Architecture (Up to `99,999,999,999 MB`)

- **Configurable Ceiling**: Admins can configure `configuredMaxUploadMb` up to `99,999,999,999 MB`.
- **Real Infrastructure Bottleneck Detection**: CinaStar never pretends a host can accept more than physical reality allows. `GET /api/admin/storage/overview` and `GET /api/admin/videos/upload/capacity` compute the **real effective maximum** as the minimum of:
  1. Configured Application Ceiling (`99,999,999,999 MB` max)
  2. OS Disk Free Space (`statfsSync` / `disk_free_space`) with temp-chunk headroom reserved
  3. Admin Storage Quota (`storageQuotaGb`, if configured)
  4. Active S3 Provider Max Object Size (up to `5 TB` single PUT, configurable)
- **How Chunking Bypasses Single-Request Limits**:
  - Client slices videos into `1–64 MB` chunks (default `4 MB`), retries failed chunks up to 3× with exponential backoff, persists resume session keys in `localStorage`, and supports Pause / Resume / Cancel.
  - PHP `upload_max_filesize`, `post_max_size`, Nginx `client_max_body_size`, and Apache `LimitRequestBody` only need to accommodate a single chunk (e.g. `16M–64M`) rather than multi-GB video files.
  - Completed local files are validated by container magic bytes (`ftyp` MP4, `1A 45 DF A3` MKV/WebM, `#EXTM3U`, `<MPD`) and moved outside the web root. Abandoned chunks older than `chunkRetentionHours` are automatically purged.

---

## 4. Database Migrations (MySQL 8+ / MariaDB)

When upgrading an existing MySQL installation, run all migrations in order inside phpMyAdmin or the MySQL CLI (fresh installs using `database/cinamax.sql` should also import migrations `0006` and `0008`):

```bash
mysql -u root -p cinamax < database/migrations/2026_12_12_0006_hosting_storage_architecture.sql
mysql -u root -p cinamax < database/migrations/2026_12_14_0008_cinastar_csv_apk.sql
```

This adds `storage_settings`, `video_upload_sessions`, `storage_error_logs`, `csv_import_batches`, `apk_releases`, `app_download_config`, and `movie_sources.storage_provider` / `s3_key`.

---

## 5. S3-Compatible Object Storage Setup (AWS S3, Cloudflare R2, Spaces, Wasabi)

1. Set credentials strictly in `.env` (never in client code):
   ```ini
   STORAGE_PROVIDER="s3"
   S3_ENDPOINT="https://<account-or-region-endpoint>"
   S3_REGION="auto"
   S3_BUCKET="cinamax-private-media"
   S3_ACCESS_KEY_ID="YOUR_ACCESS_KEY"
   S3_SECRET_ACCESS_KEY="YOUR_SECRET_KEY"
   S3_FORCE_PATH_STYLE="true"
   ```
2. Configure bucket **CORS** to permit `PUT` requests from your CinaStar origin with `Content-Type` header.
3. Open **Admin Console → System → Video Storage & Hosting**, click **Test S3 Connection**, and save `activeProvider = s3`.
4. Watch/download requests issue short-lived **AWS SigV4 presigned GET redirects** only after user/tier/subscription authorization passes.

---

## 6. Nginx & Apache Reverse Proxy Rules

- **Nginx**: Copy `deploy/nginx/cinamax.conf.example`. Ensure `client_max_body_size 128m;`, `proxy_request_buffering off;`, `proxy_read_timeout 600s;`, and HTTP `Range` passthrough are enabled for smooth seeking (`206 Partial Content`).
- **Apache**: Copy `deploy/apache/cinamax-vhost.conf.example` and enable `mod_rewrite`, `mod_headers`, and (for Node proxy) `mod_proxy` + `mod_proxy_http`.
- **PHP Shared Hosting / cPanel**: Copy `deploy/php/uploads.user.ini.example` to `.user.ini` in the web root so each chunk up to `64 MB` succeeds cleanly.

---

## 7. Health Checks, Backup & Deployment Validation

1. **Public Health Endpoint**: `GET /api/health` returns JSON with `environment`, `hostingProfile`, `engine`, `storageProvider`, and `storageWritable`.
2. **In-App Deployment Validation**: Click **Validate Deployment** inside **Admin Console → System → Video Storage & Hosting** (`POST /api/admin/storage/validate`) to check environment variables, storage writability, outside-web-root isolation, media signing secrets, and S3 readiness.
3. **Backup Manifest**: Click **Export Backup Manifest** (`GET /api/admin/storage/backup`) to download an inventory snapshot of storage settings, upload sessions, and stored video keys, paired with `mysqldump` for database backups.
