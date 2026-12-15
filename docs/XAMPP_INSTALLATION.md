# Local Windows XAMPP Installation Guide (Apache + PHP 8.2+ + MySQL 8+ / MariaDB)

## 1. Prerequisites
1. Install **XAMPP** (PHP 8.2 or newer, Apache, MariaDB/MySQL, phpMyAdmin).
2. Install **Node.js 20+** (needed to build the frontend bundle into `dist/`, or to run the Express dev/preview server).

## 2. Database Setup in phpMyAdmin
1. Open **XAMPP Control Panel** and start **Apache** and **MySQL**.
2. Open `http://localhost/phpmyadmin`.
3. Import `database/cinamax.sql` to create the `cinamax` database and core tables.
4. Also import the incremental migrations in order if upgrading an older database, including:
   - `database/migrations/2026_12_12_0006_hosting_storage_architecture.sql`
   - `database/migrations/2026_12_14_0008_cinastar_csv_apk.sql`

## 3. Configure Environment Profile (`.env`)
1. Copy `config/profiles/.env.development.example` (or `.env.example`) to `.env` in your project root:
   ```ini
   APP_ENV="development"
   HOSTING_PROFILE="xampp-local"
   APP_URL="http://localhost/cinamax"
   DB_HOST="127.0.0.1"
   DB_PORT="3306"
   DB_NAME="cinamax"
   DB_USER="root"
   DB_PASS=""
   ADMIN_EMAIL="ranagohan0@gmail.com"
   STORAGE_PROVIDER="local"
   VIDEO_STORAGE_PATH="../cinamax_private_videos"
   VIDEO_TEMP_CHUNK_PATH="../cinamax_private_videos/_chunks"
   ```
2. Using `../cinamax_private_videos` stores private movies outside Apache's `htdocs` web root so they can only be streamed/downloaded through tokenized API endpoints.
3. Copy `deploy/php/uploads.user.ini.example` or update `C:\xampp\php\php.ini` (`upload_max_filesize = 64M`, `post_max_size = 72M`, `max_execution_time = 600`) so chunked video uploads up to `64 MB` per chunk work without single-request failures.

## 4. Build Frontend Bundle & Deploy to `htdocs`
1. Run `npm install && npm run build`.
2. Copy the built `dist/` files alongside `api/`, `backend/`, `config/`, `uploads/`, `.htaccess`, and `.env` into `C:\xampp\htdocs\cinamax\` (or use `deploy/apache/cinamax-vhost.conf.example` as a VirtualHost template).
3. Verify `mod_rewrite` and `mod_headers` are enabled in `C:\xampp\apache\conf\httpd.conf`.
4. Open `http://localhost/cinamax` and verify `/api/health` returns `{"ok":true,"engine":"php-mysql","hostingProfile":"xampp-local"}`.
5. Click **Owner Setup** to claim the initial `super_admin` account for `ranagohan0@gmail.com`, then inspect **Admin Console → System → Video Storage & Hosting** to verify detected PHP INI limits and Windows disk space.
