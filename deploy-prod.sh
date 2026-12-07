#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.prod.yml"
ENV_FILE="$SCRIPT_DIR/.env"

# shellcheck source=scripts/lib-package-registry.sh
source "$SCRIPT_DIR/scripts/lib-package-registry.sh"

FRONTEND_ONLY=false
SKIP_MIGRATE=false
TAG_OVERRIDE=""

usage() {
  cat <<'EOF'
Penggunaan:
  ./deploy-prod.sh                    Update penuh (ambil image dari GitLab Package Registry -> stop app -> migrate --force -> up -> status).
  ./deploy-prod.sh --frontend-only    Ambil & update container frontend saja (tanpa restart backend).
  ./deploy-prod.sh --skip-migrate     Ambil semua image lalu update container tanpa downtime migrasi (hanya rilis tanpa perubahan schema).
  ./deploy-prod.sh --tag <tag>        Deploy / rollback memakai tag spesifik (contoh: sha-abc12345).
  ./deploy-prod.sh -h | --help        Tampilkan bantuan ini.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --frontend-only)
      FRONTEND_ONLY=true
      shift
      ;;
    --skip-migrate)
      SKIP_MIGRATE=true
      shift
      ;;
    --tag)
      [[ $# -ge 2 && -n "$2" ]] || { echo "Error: --tag membutuhkan nilai (contoh: --tag sha-abc12345)." >&2; exit 1; }
      TAG_OVERRIDE="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Opsi tidak dikenal: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ "$FRONTEND_ONLY" == true && "$SKIP_MIGRATE" == true ]]; then
  echo "Error: --frontend-only dan --skip-migrate tidak dapat digabungkan." >&2
  exit 1
fi

command -v docker >/dev/null 2>&1 || { echo "Error: docker tidak ditemukan di PATH." >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Error: docker compose v2+ tidak tersedia." >&2; exit 1; }

cd "$SCRIPT_DIR"

[[ -f "$COMPOSE_FILE" ]] || { echo "Error: $COMPOSE_FILE tidak ditemukan." >&2; exit 1; }
[[ -f "$ENV_FILE" ]] || { echo "Error: $ENV_FILE tidak ditemukan." >&2; exit 1; }

DB_VOLUME_NAME="$(read_env_var DB_VOLUME_NAME)"
LARAVEL_STORAGE_PATH="$(read_env_var LARAVEL_STORAGE_PATH)"

[[ -n "$DB_VOLUME_NAME" ]] || { echo "Error: DB_VOLUME_NAME kosong di $ENV_FILE." >&2; exit 1; }
[[ -n "$LARAVEL_STORAGE_PATH" && -d "$LARAVEL_STORAGE_PATH/app/public" ]] || {
  echo "Error: Direktori '$LARAVEL_STORAGE_PATH/app/public' tidak ditemukan." >&2
  exit 1
}

docker volume inspect "$DB_VOLUME_NAME" >/dev/null 2>&1 || {
  echo "Error: Docker volume '$DB_VOLUME_NAME' tidak ditemukan." >&2
  exit 1
}

ACTIVE_TAG="${TAG_OVERRIDE:-$(read_env_var IMAGE_TAG)}"
ACTIVE_TAG="${ACTIVE_TAG:-production}"

if [[ -n "$TAG_OVERRIDE" ]]; then
  export IMAGE_TAG="$TAG_OVERRIDE"
  echo "Menggunakan IMAGE_TAG=$IMAGE_TAG (catatan: rollback image tidak membatalkan migrasi database)."
fi

docker compose --env-file .env -f docker-compose.prod.yml config --quiet

if [[ "$FRONTEND_ONLY" == true ]]; then
  echo "[1/2] Mengambil image frontend dari GitLab Package Registry (tag: $ACTIVE_TAG)..."
  fetch_prod_images frontend "$ACTIVE_TAG"
  echo "[2/2] Memperbarui container frontend..."
  docker compose --env-file .env -f docker-compose.prod.yml up -d --no-deps frontend
elif [[ "$SKIP_MIGRATE" == true ]]; then
  echo "[1/3] Mengambil image backend dan frontend dari GitLab Package Registry (tag: $ACTIVE_TAG)..."
  fetch_prod_images all "$ACTIVE_TAG"
  echo "[2/3] Memastikan DB sehat dan memperbarui backend..."
  docker compose --env-file .env -f docker-compose.prod.yml up -d --wait db
  docker compose --env-file .env -f docker-compose.prod.yml up -d --no-deps --wait backend
  echo "[3/3] Memperbarui frontend dan scheduler..."
  docker compose --env-file .env -f docker-compose.prod.yml up -d --no-deps frontend scheduler
else
  echo "[1/5] Mengambil image terbaru dari GitLab Package Registry (tanpa menghentikan layanan, tag: $ACTIVE_TAG)..."
  fetch_prod_images all "$ACTIVE_TAG"
  echo "[2/5] Menghentikan sementara scheduler, frontend, dan backend..."
  docker compose --env-file .env -f docker-compose.prod.yml stop scheduler frontend backend
  echo "[3/5] Menjalankan migrasi database..."
  docker compose --env-file .env -f docker-compose.prod.yml up -d --wait db
  docker compose --env-file .env -f docker-compose.prod.yml run --rm --no-deps backend php artisan migrate --force
  echo "[4/5] Menyalakan kembali backend..."
  docker compose --env-file .env -f docker-compose.prod.yml up -d --no-deps --wait backend
  echo "[5/5] Menyalakan kembali frontend dan scheduler..."
  docker compose --env-file .env -f docker-compose.prod.yml up -d --no-deps frontend scheduler
fi

echo "=== Status Container ==="
docker compose --env-file .env -f docker-compose.prod.yml ps
echo "=== Log Terbaru (25 baris) ==="
docker compose --env-file .env -f docker-compose.prod.yml logs --tail=25 backend scheduler frontend
