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

---

## Role & Hak Akses (Permissions)

Sistem manajemen proyek **AKKarya** membagi hak akses menjadi dua level: **Level Sistem (Admin Panel)** dan **Level Project**.

### 1. Level Sistem (AKKarya Admin Panel — `/admin-panel`)

| Role | Siapa | Fitur & Hak Akses |
| :--- | :--- | :--- |
| **Super Admin** | User yang terdaftar di `ADMIN_USERS` (default: `admin`) | - Login ke `/admin-panel` (autentikasi langsung ke PostgreSQL)<br>- Melihat ringkasan sistem (total user, project, task, status realtime)<br>- Membuat user baru (registrasi publik ditutup)<br>- Mengaktifkan / menonaktifkan akun user<br>- Reset password user<br>- Menghapus user<br>- Mengatur & mengubah role member di setiap project (`Read`, `Write`, `Admin`) |
| **User Biasa** | `staff`, `viewer`, dan akun tim lainnya | - **Tidak** dapat mengakses `/admin-panel`<br>- Hanya dapat mengakses Web App (`https://project-manajement.sir-l.web.id`) dan Desktop Notch sesuai role di masing-masing project |

### 2. Level Project (Per-Project Permissions)

Setiap user yang ditambahkan ke dalam project memiliki salah satu dari 3 role berikut (ditambah **Owner** pembuat project):

| Role | Kode DB | Fitur & Kemampuan di Project |
| :--- | :---: | :--- |
| **Read (Viewer)** | `0` | - Melihat daftar task, Kanban, Gantt Chart, Table, dan List<br>- Membaca deskripsi, lampiran, dan komentar task<br>- **Tidak** bisa membuat, mengedit, memindahkan, atau menghapus task<br>- **Tidak** bisa mengubah pengaturan project |
| **Write (Staff / Editor)** | `1` | - Semua fitur **Read**<br>- Membuat task baru (`+ Create a task`)<br>- Mengedit judul, deskripsi, tanggal (Start/End/Due Date), label, dan assignee task<br>- Memindahkan kartu di Kanban & mengubah progress/status selesai (`done`)<br>- Menambah komentar dan mengunggah lampiran<br>- **Tidak** bisa menghapus project atau mengelola member project |
| **Admin (Project Manager)** | `2` | - Semua fitur **Write**<br>- Menghapus task & mengelola bucket/kolom Kanban<br>- Menambah, mengubah role, atau menghapus member di project tersebut<br>- Mengubah pengaturan project (nama, deskripsi, arsip)<br>- Mengelola webhook & integrasi project |
| **Owner** | Pembuat | - Hak penuh atas project termasuk menghapus project secara permanen |

### 3. Konfigurasi Default Saat Ini

| Project | `admin` | `staff` | `viewer` |
| :--- | :---: | :---: | :---: |
| **AKStudio** (`id=6`) | Owner | **Write** (`1`) | **Read** (`0`) |
| **Tim IT** (`id=7`) | Owner | **Admin** (`2`) | **Write** (`1`) |
