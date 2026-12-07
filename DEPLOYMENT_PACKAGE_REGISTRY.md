# Deployment Production via GitLab Package Registry (`http://git.yogya.com`)

Panduan ini menggantikan alur registry eksternal dengan **GitLab Generic Package Registry** di server internal kantor (`http://git.yogya.com`), sehingga:

- Sumber artefak 100% berada di jaringan internal kantor.
- Server produksi tetap **tidak pernah build Docker image** dan **tidak memakai hot-reload** (`backend/Dockerfile.prod` + Nginx static build).
- Tetap mendukung update cepat `--frontend-only` maupun rollback instan per-commit `--tag sha-<commit>`.

---

## 1. Membuat Project Access Token di GitLab

Buka repository di GitLab (`http://git.yogya.com/jeco/ppa-ceklis`) → **Settings → Access tokens → Add new token**:

1. **Token untuk Laptop Dev (`publish-package-prod.sh`)**
   - Role: `Developer` atau `Maintainer`
   - Scope: **`api`** (diperlukan untuk upload package & membersihkan file manifest `channel/production.env` lama)
   - Simpan sebagai `GITLAB_PUBLISH_TOKEN` di env shell dev (atau masukkan saat diminta interaktif).
2. **Token untuk Server Produksi (`.env` server)**
   - Role: `Reporter` atau `Developer`
   - Scope: **`read_package_registry`** (least privilege, hanya baca/download `.tar.gz`)
   - Isi ke `.env` server pada variabel `GITLAB_PACKAGE_TOKEN=<token>`. *(Bisa juga memakai GitLab **Deploy Token** dengan scope `read_package_registry`; helper otomatis mengenali `gldt-...` atau fallback header `DEPLOY-TOKEN`.)*

---

## 2. Konfigurasi Variabel di `.env`

Template ada di [`.env.example`](.env.example):

```dotenv
IMAGE_PREFIX=yodaily
IMAGE_TAG=production
GITLAB_URL=http://git.yogya.com
GITLAB_PROJECT_PATH=jeco/ppa-ceklis
GITLAB_PACKAGE_NAME=yodaily-images
GITLAB_PACKAGE_TOKEN=<token-read_package_registry>
```

---

## 3. Publish Rilis dari Laptop / Mesin Dev

Pastikan `VITE_WEB_PUSH_PUBLIC_KEY` (atau `WEB_PUSH_PUBLIC_KEY`), `VITE_ENABLE_BULK_ASSIGNMENT`, dan `VITE_ENABLE_TASK_WEIGHT` sudah tersedia di `.env` atau shell environment, lalu jalankan dari root repo:

- **Rilis penuh (backend + frontend):**
  ```bash
  ./publish-package-prod.sh
  ```
  *(Di Windows Git Bash: `MSYS_NO_PATHCONV=1 ./publish-package-prod.sh`)*
- **Rilis UI/frontend saja** (hemat bandwidth, `BACKEND_TAG` di `channel/production.env` tetap dipertahankan):
  ```bash
  ./publish-package-prod.sh --frontend-only
  ```
- **Uji coba build frontend lokal tanpa push key (non-production):**
  ```bash
  ./publish-package-prod.sh --frontend-only --allow-empty-push-key --skip-channel
  ```

Script ini mem-build image `linux/amd64`, mengemas `<komponen>.tar.gz` + `<komponen>.sha256`, mengunggah ke versi `sha-<short_commit>`, dan memperbarui pointer `channel/production.env`.

---

## 4. Menjalankan di Server Produksi (atau Uji Coba Fresh Clone)

Semua script server memanggil helper `scripts/lib-package-registry.sh`: jika image `sha-...` sudah ada di Docker lokal server, download dilewati otomatis.

1. **Fresh clone / mesin baru:**
   ```bash
   ./fresh-setup-prod.sh
   ```
   *(Opsi: `--seed`, `--prefix`, `--gitlab-url`, `--project-path`, `--project`. Di Windows Git Bash awali dengan `MSYS_NO_PATHCONV=1`.)*
2. **Cutover pertama kali dari Compose lama (DB & storage existing):**
   ```bash
   ./initial-setup-prod.sh --inspect
   ./initial-setup-prod.sh
   ```
3. **Update rutin setelah `./publish-package-prod.sh` selesai:**
   ```bash
   ./deploy-prod.sh
   ```
   - Update frontend saja: `./deploy-prod.sh --frontend-only`
   - Update tanpa downtime migrasi: `./deploy-prod.sh --skip-migrate`
   - **Rollback ke versi tertentu:**
     ```bash
     ./deploy-prod.sh --tag sha-<short_commit>
     ```

---

## 5. Troubleshooting Cepat

- **HTTP `413 Request Entity Too Large` saat `publish-package-prod.sh`:**
  Nginx reverse proxy di depan `http://git.yogya.com` membatasi ukuran upload HTTP (ukuran `backend.tar.gz` umumnya ~120–200 MB). Minta tim DBSA menaikkan `client_max_body_size` (misal `512m` atau `1g`) pada Nginx GitLab.
- **HTTP `401 Unauthorized` atau `403 Forbidden`:**
  - Saat publish: pastikan `GITLAB_PUBLISH_TOKEN` memiliki scope **`api`** dan role minimal `Developer`.
  - Saat download di server: pastikan `GITLAB_PACKAGE_TOKEN` di `.env` memiliki scope **`read_package_registry`** dan belum expired.
- **HTTP `404` pada `channel/production.env`:**
  Belum pernah ada rilis yang di-publish ke Package Registry. Jalankan `./publish-package-prod.sh` terlebih dahulu dari laptop dev.
