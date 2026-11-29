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

## CI/CD & GitHub Secrets

Repositori ini memiliki dua workflow GitHub Actions di `.github/workflows/`:

1. **`deploy-web.yml`** — Memvalidasi `server/docker-compose.yml` dan sintaks `server/realtime-bridge/`, lalu melakukan deploy otomatis ke VPS (`152.42.247.181` di `/var/www/project-manajement`) setiap ada perubahan pada `server/` di branch `main` (atau manual via `workflow_dispatch`).
2. **`release-desktop.yml`** — Membangun installer Windows (`NSIS` & `MSI`) untuk `notch/` menggunakan `tauri-apps/tauri-action` setiap ada tag `v*.*.*`, lalu mempublikasikan installer beserta manifest updater `latest.json` ke GitHub Releases.

### GitHub Secrets yang Diperlukan

Atur secrets berikut di **Settings → Secrets and variables → Actions** pada repositori GitHub:

| Secret | Workflow | Wajib | Keterangan |
| :--- | :--- | :---: | :--- |
| `VPS_HOST` | `deploy-web.yml` | Ya | IP atau hostname VPS tujuan (contoh: `152.42.247.181`). |
| `VPS_USER` | `deploy-web.yml` | Ya | User SSH pada VPS (contoh: `root`). |
| `VPS_SSH_KEY` | `deploy-web.yml` | Ya | Private SSH key (format PEM/OpenSSH) untuk autentikasi ke VPS. |
| `TAURI_SIGNING_PRIVATE_KEY` | `release-desktop.yml` | Opsional* | Private key Tauri updater untuk menandatangani update dan menghasilkan `latest.json`. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | `release-desktop.yml` | Opsional* | Password untuk `TAURI_SIGNING_PRIVATE_KEY` (jika key diproteksi password). |
| `WINDOWS_SIGN_PFX_B64` | `release-desktop.yml` | Opsional | Sertifikat Authenticode `.pfx` dalam format Base64 untuk code-signing installer Windows. |
| `WINDOWS_SIGN_PFX_PASSWORD` | `release-desktop.yml` | Opsional | Password sertifikat `.pfx` untuk `WINDOWS_SIGN_PFX_B64`. |

> \* `GITHUB_TOKEN` disediakan otomatis oleh GitHub Actions dengan izin `contents: write` pada `release-desktop.yml`. `TAURI_SIGNING_PRIVATE_KEY` diperlukan apabila fitur Tauri auto-updater signing diaktifkan.
