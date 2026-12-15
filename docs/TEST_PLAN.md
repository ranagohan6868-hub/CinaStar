# CinaStar End-to-End Test Plan

## 1. Automated Build & Type Checks
- `npm run lint` (`tsc --noEmit`): Zero TypeScript errors.
- `npm run build` (`vite build`): Clean production bundle compiled in `dist/`.

## 2. Live Express Preview API Verification
1. **Health & Multi-Hosting Status**: `GET /api/health` and `GET /api/v1/health` return `200` with `environment`, `hostingProfile`, `storageProvider`, `storageWritable`, and `configuredMaxUploadMb`.
2. **Owner Claim & Lock**: `POST /api/bootstrap/admin-setup` creates `super_admin` once; subsequent calls return `409 Conflict`.
3. **Public Registration Role Hardening**: `POST /api/auth/register` creates `standard_user` regardless of supplied fields; duplicate email returns `409`; weak password `< 8 chars` returns `400`.
4. **RBAC Enforcement**: `standard_user` calling `/api/admin/overview`, `/api/admin/users/*`, `/api/admin/storage/*`, `/api/admin/csv/*`, `/api/admin/app/*`, or `/api/admin/videos/upload/*` receives `403 Forbidden` and logs `rbac_denied` in Security Logs.
5. **Protected Streaming & Byte-Range**: Unauthenticated or `standard_user` calling `POST /api/catalog/stream` on a Premium movie receives `403 PREMIUM_REQUIRED`; `super_admin` / `premium_user` receives `200 authorized: true` with tokenized stream/download URLs supporting `206 Partial Content` HTTP Range requests and `Content-Disposition: attachment`.
6. **Wallet & Deposit Flow**: User submits `POST /api/wallet/deposit`; admin approves once (`200`) -> balance increases; repeat approval returns `409`.
7. **Brute-Force Protection**: 5 failed logins trigger `429 Too Many Requests` + `login_rate_limited` alert.
8. **Upload Security & Path Confinement**:
   - Uploading valid PNG/JPG/WebP saves randomized file under `/uploads/*`; non-image file is rejected with `400`.
   - Video upload rejects `.php`/`.exe` extensions, fake `.mp4` signatures, and `../` traversal paths in storage settings or delete keys.
   - APK release upload verifies `PK` ZIP magic bytes and computes SHA-256 checksum outside the web root.
9. **Automatic CSV Import & Manual Edit Protection**:
   - Sample loader (`GET /api/admin/csv/sample`) and preview (`POST /api/admin/csv/preview`) parse CSV records including missing year/country rows (`Little Lorraine`), while `POST /api/admin/csv/import` preserves `manuallyEdited` entries on re-import.
10. **Extreme Upload Ceiling & Real Server Limit Detection**:
   - Admin sets `configuredMaxUploadMb = 99999999999` (`GET /api/admin/storage/overview`) -> real `effectiveMaxUploadMb` accurately reflects actual disk free space / quota bottleneck.
   - Attempting `POST /api/admin/videos/upload/init` for `99999999999 MB` on local disk rejects cleanly naming the limiting infrastructure factor and writes a structured entry to `storageLogs`.
11. **Chunked Upload Pause / Resume / Complete & Cleanup**:
    - Initialize 2-part MP4 upload -> upload chunk 0 -> call `POST /api/admin/videos/upload/pause/:id` -> check `GET /api/admin/videos/upload/status/:id` reports chunk `[0]` -> upload chunk 1 -> `POST /api/admin/videos/upload/complete` assembles valid `.mp4` outside web root and purges `_chunks/:id`.
12. **Hosting Profiles, Validation & Backup**: Switching `hostingProfile` (`xampp-local`, `hostinger-shared`, `nginx-hosting`), calling `POST /api/admin/storage/validate`, and exporting `GET /api/admin/storage/backup` all return structured results.

## 3. Manual XAMPP / Hostinger Verification Checklist
- Import `database/cinamax.sql` + `database/migrations/2026_12_12_0006_hosting_storage_architecture.sql` + `database/migrations/2026_12_14_0008_cinastar_csv_apk.sql` into MySQL 8+ / MariaDB and verify foreign keys and seed rows.
- Test `GET /api/health` under Apache + PHP 8.2+ PDO.
- Test `GET /.env` returns `403 Forbidden` under `.htaccess`.
- Verify `php.ini` / `.user.ini` chunk uploads (`4M–64M` chunks) succeed for multi-GB MP4 files and stream with `206 Partial Content`.
- Configure `S3_ACCESS_KEY_ID` & `S3_SECRET_ACCESS_KEY` if using object storage and run **Test S3 Connection**.
