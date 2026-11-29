# Vikunja + Quick Pill Notch

Monorepo untuk menjalankan **Vikunja** (self-hosted project management) beserta **Quick Pill** (Windows Tauri v2 Notch) yang terhubung ke API Vikunja.

## Struktur
- `server/` — Docker Compose untuk Vikunja (port `3456`)
- `notch/` — Aplikasi desktop Windows (Tauri v2 + React 19)

## Cara Menjalankan
1. **Jalankan Vikunja:**
   ```powershell
   cd server
   docker compose up -d
   ```
   Buka `http://localhost:3456`, buat akun, lalu buat **API Token** di Settings → API Tokens.

2. **Jalankan Notch (Development):**
   ```powershell
   cd notch
   npm install
   npm run tauri dev
   ```
