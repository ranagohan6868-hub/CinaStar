# CinaStar — Streaming Website, CSV Catalog Importer & Android Platform

CinaStar is a full-stack movie, web series, wallet/top-up, subscription, automatic CSV catalog import, and Android application platform combining a React + TypeScript + Tailwind CSS v4 frontend, an Express + Vite runtime server (`server.ts`, `server/`), PHP 8.2+ / MySQL 8+ PDO REST parity (`api/`, `backend/`, `database/cinamax.sql`), and a native Android project (`capacitor.config.ts`, `android/`).

## Key Capabilities

- **CinaStar Branding & Obsidian-Gold Cinema Theme**: Custom SVG brand mark (`CinaStarEmblem`, `/favicon.svg`, `/app-icon.svg`), dark obsidian (`#09090B`) palette with warm golden yellow (`#F5C518`) highlights, and full Admin CMS override controls.
- **Interactive Hanging Lamp Admin Intro**: Full-screen atmospheric `#000000` gate before the Admin Login Dashboard with Pointer Events drag physics, spotlight illumination, Replay Intro button, reduced-motion support, and keyboard accessibility.
- **Automatic CSV Movie Importer**: Drag-and-drop CSV parsing, auto column mapping, duplicate protection (`manuallyEdited` safeguard), batch history, and downloadable `.csv` error reports (`Admin → CSV Movie Import`).
- **Dedicated Android App, APK Release Manager & Dynamic QR (`/app`)**: Native Kotlin Android project (`studio.cinastar.app`), signed `.apk` upload verification with SHA-256 checksums, and live QR code generation.
- **Shared Versioned REST API**: Every endpoint works identically at `/api/*` and `/api/v1/*` across Web and Android.

## Initial Owner Admin Setup (`ranagohan0@gmail.com`)

No default plaintext admin password is stored in source code:
1. Navigate to `/admin` and pull down the hanging lamp cord to illuminate the Admin Login Dashboard.
2. On first run, claim `ranagohan0@gmail.com` with a strong password (minimum 8–10 characters), or set `ADMIN_INITIAL_PASSWORD` in `.env` before first launch.

## Deployment & Build Guides

- Android App & Signed APK Build Guide: [`docs/ANDROID_APK_BUILD.md`](docs/ANDROID_APK_BUILD.md)
- Local Windows XAMPP Setup: [`docs/XAMPP_INSTALLATION.md`](docs/XAMPP_INSTALLATION.md)
- Hostinger Deployment Guide: [`docs/HOSTINGER_DEPLOYMENT.md`](docs/HOSTINGER_DEPLOYMENT.md)
- Google AdSense & SEO Checklist: [`docs/ADSENSE_SEO_CHECKLIST.md`](docs/ADSENSE_SEO_CHECKLIST.md)
- Verification & Test Plan: [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md)
