# Hostinger Shared Hosting & VPS Deployment Guide (PHP 8.2+ / MySQL / Node.js / HTTPS)

> CinaStar supports both **Hostinger Shared Hosting** (Apache + PHP 8.2+ + MySQL) and **Hostinger VPS** (Nginx + Node.js or PHP-FPM). See `docs/MULTI_HOSTING_DEPLOYMENT.md` for VPS Nginx/systemd instructions.

## 1. Build Production Frontend Locally
```bash
npm install
npm run build
```

## 2. Provision MySQL Database in Hostinger hPanel
1. Log into **Hostinger hPanel -> Databases -> Management**.
2. Create a new MySQL database (e.g., `u123456_cinamax`) and user with full privileges.
3. Open **phpMyAdmin** for that database and import `database/cinamax.sql`, then import `database/migrations/2026_12_12_0006_hosting_storage_architecture.sql` and `database/migrations/2026_12_14_0008_cinastar_csv_apk.sql` if not yet present.

## 3. Upload Files to `public_html/`
Upload the following into `public_html/`:
- All files from `dist/` (`index.html`, `assets/*`, etc.)
- `api/`
- `backend/`
- `config/`
- `uploads/` (keep `uploads/.htaccess` intact so PHP/script execution inside uploads is blocked; set permissions to `750`)
- `.htaccess` (uncomment the HTTPS canonical redirect rules inside `/.htaccess`)
- `deploy/php/uploads.user.ini.example` renamed to `.user.ini` (raises per-chunk PHP limits to `64M`)
- Do **not** upload `storage/*.json`, `node_modules/`, or `src/`.

## 4. Configure Production `.env`
Copy `config/profiles/.env.production.example` to `.env` inside `public_html/` (blocked from HTTP access via `.htaccess`):
```ini
APP_ENV="production"
HOSTING_PROFILE="hostinger-shared"
APP_URL="https://yourdomain.com"
DB_HOST="localhost"
DB_PORT="3306"
DB_NAME="u123456_cinamax"
DB_USER="u123456_dbuser"
DB_PASS="YOUR_STRONG_DB_PASSWORD"
ADMIN_EMAIL="ranagohan0@gmail.com"
MEDIA_TOKEN_SECRET="REPLACE_WITH_64_CHAR_RANDOM_SECRET"

# Keep uploaded movies outside public_html (e.g., /home/u123456/cinamax_private_videos)
VIDEO_STORAGE_PATH="../cinamax_private_videos"
VIDEO_TEMP_CHUNK_PATH="../cinamax_private_videos/_chunks"

# Recommended for large libraries on shared hosting: enable S3-compatible object storage
STORAGE_PROVIDER="local"
```

## 5. Post-Deploy Verification
1. Visit `https://yourdomain.com/api/health` -> confirm `{"ok":true,"engine":"php-mysql","hostingProfile":"hostinger-shared","storageWritable":true}`.
2. Visit `https://yourdomain.com/.env` -> confirm Apache returns **403 Forbidden**.
3. Visit `https://yourdomain.com/sitemap.xml` and `/robots.txt` -> confirm valid XML/robots output.
4. Claim the `super_admin` account via **Owner Setup**, then open **Admin Console → System → Video Storage & Hosting** and click **Validate Deployment** to confirm outside-web-root storage paths, PHP chunk limits, disk quota, and optional S3 connectivity.
