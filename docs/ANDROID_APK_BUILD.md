# CinaStar Android App & APK Release Guide

CinaStar ships with a complete Capacitor configuration (`capacitor.config.ts`) and native Kotlin/Gradle Android project under `android/` (`studio.cinastar.app`).

## 1. Prerequisites

- **Android Studio** (Ladybug or newer) with Android SDK Platform 35 (`compileSdk 35`)
- **JDK 17** (`JAVA_HOME` configured)
- Optional Capacitor CLI sync (`npm i -D @capacitor/cli` if syncing bundled assets into `android/app/src/main/assets/public`)

## 2. Configure Production Backend URL

Update `android/app/src/main/res/values/strings.xml` before building your release APK:

```xml
<string name="cinastar_server_url">https://cinastar.studio</string>
```

> Replace `https://cinastar.studio` with your deployed HTTPS CinaStar domain. For local Android Emulator development against `localhost:3000`, `http://10.0.2.2:3000` is permitted by `res/xml/network_security_config.xml`.

## 3. Build a Signed Release APK

1. Open `/android` in **Android Studio** (or run from a machine with Android SDK + Gradle installed):
   ```bash
   ./gradlew assembleRelease
   ```
2. Sign the generated APK (`Build → Generate Signed Bundle / APK → APK` in Android Studio, or `apksigner`).
3. Verify the APK signature cleanly with `apksigner verify`.

## 4. Publish APK & Generate Live QR Code in CinaStar Admin

1. Sign in to **CinaStar Admin** (`/admin` — pull the hanging studio lamp cord to illuminate login).
2. Navigate to **System → Android App & QR**.
3. Upload the signed `.apk` binary (server verifies `PK` ZIP archive magic bytes, computes SHA-256 checksum, and stores the binary outside the webroot in `storage/apk_releases/`).
4. Mark the release **Active**.
5. The public `/app` page immediately serves the downloadable `.apk`, displays SHA-256 & release notes, and renders a scannable **Dynamic QR Code**.

## 5. Shared Android / Web API Contract (`/api/v1/*`)

Both the web application and Android client communicate with the exact same backend & database:

- `GET /api/v1/catalog` — Live movies, series, categories, and genres
- `GET /api/v1/movies/:slug` — Detailed movie metadata & resolution rules
- `GET /api/v1/app/latest` — Active Android APK version, checksum, and release notes
- `GET /api/v1/app/apk/download` — Direct `.apk` binary stream (`application/vnd.android.package-archive`)
- `POST /api/v1/auth/login` & `POST /api/v1/auth/register` — Shared member accounts
