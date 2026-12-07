#!/usr/bin/env bash
set -Eeuo pipefail

# Bootstrap stack produksi dari fresh Git clone / host baru memakai GitLab Package Registry.
# Jalankan di folder root repository: ./fresh-setup-prod.sh
# Di Windows Git Bash: MSYS_NO_PATHCONV=1 ./fresh-setup-prod.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.prod.yml"
ENV_FILE="$SCRIPT_DIR/.env"
ENV_EXAMPLE_FILE="$SCRIPT_DIR/.env.example"

# shellcheck source=scripts/lib-package-registry.sh
source "$SCRIPT_DIR/scripts/lib-package-registry.sh"

RUN_SEED=false
CLI_PREFIX=""
CLI_GITLAB_URL=""
CLI_PROJECT_PATH=""
CLI_PROJECT=""

log() {
  printf '[fresh-setup] %s\n' "$*"
}

warn() {
  printf '[fresh-setup] PERINGATAN: %s\n' "$*" >&2
}

die() {
  printf '[fresh-setup] ERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Pemakaian: ./fresh-setup-prod.sh [opsi]

Menyiapkan environment (.env), volume database eksternal, direktori storage,
mengambil image dari GitLab Package Registry, migrasi awal, backup:sync,
dan menyalakan seluruh container untuk fresh clone atau mesin baru.

Opsi:
  --seed                    Jalankan php artisan db:seed --force setelah migrasi
  --prefix <nama>           Tentukan IMAGE_PREFIX manual bila .env masih kosong (default: yodaily)
  --gitlab-url <url>        Tentukan GITLAB_URL manual (default: deteksi git remote / http://git.yogya.com)
  --project-path <path>     Tentukan GITLAB_PROJECT_PATH manual (contoh: jeco/ppa-ceklis)
  --project <name>          Tentukan COMPOSE_PROJECT_NAME default bila .env masih kosong
  -h, --help                Tampilkan bantuan ini

Catatan Windows Git Bash:
  Jalankan dengan: MSYS_NO_PATHCONV=1 ./fresh-setup-prod.sh
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --seed)
        RUN_SEED=true
        shift
        ;;
      --prefix)
        [[ $# -ge 2 ]] || die "--prefix membutuhkan argumen, misalnya yodaily"
        CLI_PREFIX="$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]')"
        shift 2
        ;;
      --gitlab-url)
        [[ $# -ge 2 ]] || die "--gitlab-url membutuhkan argumen URL"
        CLI_GITLAB_URL="${2%/}"
        shift 2
        ;;
      --project-path)
        [[ $# -ge 2 ]] || die "--project-path membutuhkan argumen path project GitLab"
        CLI_PROJECT_PATH="$2"
        shift 2
        ;;
      --project)
        [[ $# -ge 2 ]] || die "--project membutuhkan argumen nama project"
        CLI_PROJECT="$2"
        shift 2
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        die "Opsi tidak dikenal: $1 (jalankan --help untuk bantuan)"
        ;;
    esac
  done
}

sanitize_compose_project_name() {
  local raw="${1:-}"
  local cleaned
  cleaned="$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9_-]+/-/g; s/^[^a-z0-9]+//; s/-+$//')"
  if [[ -z "$cleaned" ]]; then
    cleaned="personal-performance-app"
  fi
  printf '%s' "$cleaned"
}

resolve_host_storage_path() {
  local target="$SCRIPT_DIR/backend/storage"
  to_native_path "$target"
}

generate_app_key() {
  local b64=""
  if command -v openssl >/dev/null 2>&1; then
    b64="$(openssl rand -base64 32 | tr -d '\r\n')"
  elif command -v python3 >/dev/null 2>&1; then
    b64="$(python3 -c 'import os,base64; print(base64.b64encode(os.urandom(32)).decode())')"
  elif command -v python >/dev/null 2>&1; then
    b64="$(python -c 'import os,base64; print(base64.b64encode(os.urandom(32)).decode())')"
  else
    b64="$(head -c 32 /dev/urandom | base64 | tr -d '\r\n')"
  fi
  [[ -n "$b64" ]] || die "Gagal men-generate APP_KEY acak."
  printf 'base64:%s' "$b64"
}

generate_db_password() {
  local hex=""
  if command -v openssl >/dev/null 2>&1; then
    hex="$(openssl rand -hex 16 | tr -d '\r\n')"
  elif command -v python3 >/dev/null 2>&1; then
    hex="$(python3 -c 'import secrets; print(secrets.token_hex(16))')"
  elif command -v python >/dev/null 2>&1; then
    hex="$(python -c 'import os,binascii; print(binascii.hexlify(os.urandom(16)).decode())')"
  else
    hex="$(LC_ALL=C od -An -N16 -tx1 /dev/urandom | tr -d ' \r\n')"
  fi
  [[ -n "$hex" ]] || die "Gagal men-generate DB_PASSWORD acak."
  printf '%s' "$hex"
}

detect_gitlab_metadata() {
  PARSED_GITLAB_URL=""
  PARSED_GITLAB_PROJECT_PATH=""
  if command -v git >/dev/null 2>&1 && git -C "$SCRIPT_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    local remote_url=""
    remote_url="$(git -C "$SCRIPT_DIR" remote get-url gitlab 2>/dev/null || git -C "$SCRIPT_DIR" remote get-url origin 2>/dev/null || true)"
    parse_gitlab_remote_url "$remote_url"
  fi
}

prepare_fresh_env() {
  local env_existed=false
  local backup_created=false
  local timestamp

  if [[ -f "$ENV_FILE" ]]; then
    env_existed=true
    log ".env sudah ada; hanya variabel yang masih kosong yang akan diisi (nilai existing dipertahankan)."
  else
    [[ -f "$ENV_EXAMPLE_FILE" ]] || die "File template .env.example tidak ditemukan di $ENV_EXAMPLE_FILE."
    umask 077
    cp "$ENV_EXAMPLE_FILE" "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    log "Membuat .env dari .env.example"
  fi

  timestamp="$(date +%Y%m%d-%H%M%S)"
  ensure_backup_if_needed() {
    if [[ "$env_existed" == true && "$backup_created" == false ]]; then
      local backup_path="${ENV_FILE}.bak-${timestamp}"
      umask 077
      cp -p "$ENV_FILE" "$backup_path"
      chmod 600 "$backup_path"
      log "Backup .env existing disimpan ke $(basename "$backup_path")"
      backup_created=true
    fi
  }

  detect_gitlab_metadata

  local app_key db_database db_username db_password compose_project db_volume storage_path
  local image_prefix image_tag gitlab_url project_path package_name

  app_key="$(read_env_var APP_KEY)"
  if [[ -z "$app_key" ]]; then
    ensure_backup_if_needed
    app_key="$(generate_app_key)"
    upsert_env_var APP_KEY "$app_key"
    log "Set APP_KEY=<generated>"
  fi

  db_database="$(read_env_var DB_DATABASE)"
  if [[ -z "$db_database" ]]; then
    ensure_backup_if_needed
    db_database="yodaily"
    upsert_env_var DB_DATABASE "$db_database"
    log "Set DB_DATABASE=$db_database"
  fi

  db_username="$(read_env_var DB_USERNAME)"
  if [[ -z "$db_username" ]]; then
    ensure_backup_if_needed
    db_username="yodaily"
    upsert_env_var DB_USERNAME "$db_username"
    log "Set DB_USERNAME=$db_username"
  fi

  db_password="$(read_env_var DB_PASSWORD)"
  if [[ -z "$db_password" ]]; then
    ensure_backup_if_needed
    db_password="$(generate_db_password)"
    upsert_env_var DB_PASSWORD "$db_password"
    log "Set DB_PASSWORD=<generated>"
  fi

  compose_project="$(read_env_var COMPOSE_PROJECT_NAME)"
  if [[ -z "$compose_project" ]]; then
    ensure_backup_if_needed
    if [[ -n "$CLI_PROJECT" ]]; then
      compose_project="$(sanitize_compose_project_name "$CLI_PROJECT")"
    else
      compose_project="$(sanitize_compose_project_name "$(basename "$SCRIPT_DIR")")"
    fi
    upsert_env_var COMPOSE_PROJECT_NAME "$compose_project"
    log "Set COMPOSE_PROJECT_NAME=$compose_project"
  fi

  db_volume="$(read_env_var DB_VOLUME_NAME)"
  if [[ -z "$db_volume" ]]; then
    ensure_backup_if_needed
    db_volume="${compose_project}_db-data"
    upsert_env_var DB_VOLUME_NAME "$db_volume"
    log "Set DB_VOLUME_NAME=$db_volume"
  fi

  storage_path="$(read_env_var LARAVEL_STORAGE_PATH)"
  if [[ -z "$storage_path" ]]; then
    ensure_backup_if_needed
    storage_path="$(resolve_host_storage_path)"
    upsert_env_var LARAVEL_STORAGE_PATH "$storage_path"
    log "Set LARAVEL_STORAGE_PATH=$storage_path"
  fi

  image_prefix="$(read_env_var IMAGE_PREFIX)"
  if [[ -z "$image_prefix" ]]; then
    ensure_backup_if_needed
    image_prefix="${CLI_PREFIX:-yodaily}"
    upsert_env_var IMAGE_PREFIX "$image_prefix"
    log "Set IMAGE_PREFIX=$image_prefix"
  fi

  image_tag="$(read_env_var IMAGE_TAG)"
  if [[ -z "$image_tag" ]]; then
    ensure_backup_if_needed
    image_tag="production"
    upsert_env_var IMAGE_TAG "$image_tag"
    log "Set IMAGE_TAG=$image_tag"
  fi

  gitlab_url="$(read_env_var GITLAB_URL)"
  if [[ -z "$gitlab_url" ]]; then
    ensure_backup_if_needed
    gitlab_url="${CLI_GITLAB_URL:-${PARSED_GITLAB_URL:-http://git.yogya.com}}"
    upsert_env_var GITLAB_URL "$gitlab_url"
    log "Set GITLAB_URL=$gitlab_url"
  fi

  project_path="$(read_env_var GITLAB_PROJECT_PATH)"
  if [[ -z "$project_path" ]]; then
    ensure_backup_if_needed
    project_path="${CLI_PROJECT_PATH:-${PARSED_GITLAB_PROJECT_PATH:-jeco/ppa-ceklis}}"
    upsert_env_var GITLAB_PROJECT_PATH "$project_path"
    log "Set GITLAB_PROJECT_PATH=$project_path"
  fi

  package_name="$(read_env_var GITLAB_PACKAGE_NAME)"
  if [[ -z "$package_name" ]]; then
    ensure_backup_if_needed
    package_name="yodaily-images"
    upsert_env_var GITLAB_PACKAGE_NAME "$package_name"
    log "Set GITLAB_PACKAGE_NAME=$package_name"
  fi
}

compose_cmd() {
  docker compose --env-file .env -f docker-compose.prod.yml "$@"
}

main() {
  parse_args "$@"

  command -v docker >/dev/null 2>&1 || die "Perintah 'docker' tidak ditemukan."
  docker compose version >/dev/null 2>&1 || die "'docker compose' (v2) tidak tersedia."
  [[ -f "$COMPOSE_FILE" ]] || die "File $COMPOSE_FILE tidak ditemukan."

  if docker inspect perf-app-db >/dev/null 2>&1; then
    die "Container 'perf-app-db' sudah ada di mesin ini. Gunakan './initial-setup-prod.sh' untuk cutover dari Compose lama atau './deploy-prod.sh' untuk update rutin."
  fi

  prepare_fresh_env

  local storage_path storage_public
  storage_path="$(read_env_var LARAVEL_STORAGE_PATH)"
  [[ -n "$storage_path" ]] || die "LARAVEL_STORAGE_PATH kosong di .env."
  storage_path="${storage_path%/}"
  storage_path="${storage_path%\\}"
  storage_public="${storage_path}/app/public"
  if command -v cygpath >/dev/null 2>&1 && [[ "$storage_public" =~ ^([A-Za-z]:|\\) || "$storage_public" == *\\* ]]; then
    storage_public="$(cygpath -u "$storage_public")"
  fi
  mkdir -p "$storage_public"
  log "Direktori storage siap: $storage_public"

  local db_volume_name
  db_volume_name="$(read_env_var DB_VOLUME_NAME)"
  [[ -n "$db_volume_name" ]] || die "DB_VOLUME_NAME kosong di .env."
  if docker volume inspect "$db_volume_name" >/dev/null 2>&1; then
    log "Docker volume eksternal sudah ada: $db_volume_name"
  else
    docker volume create "$db_volume_name" >/dev/null
    log "Docker volume eksternal dibuat: $db_volume_name"
  fi

  cd "$SCRIPT_DIR"

  log "Memvalidasi konfigurasi docker-compose.prod.yml..."
  compose_cmd config --quiet

  local target_tag
  target_tag="$(read_env_var IMAGE_TAG)"
  target_tag="${target_tag:-production}"
  fetch_prod_images all "$target_tag"

  log "Menyalakan database PostgreSQL (db) dan menunggu healthy..."
  compose_cmd up -d --wait db

  log "Menjalankan migrasi database awal (php artisan migrate --force)..."
  compose_cmd run --rm --no-deps backend php artisan migrate --force

  if [[ "$RUN_SEED" == true ]]; then
    log "Menjalankan seeder database (php artisan db:seed --force)..."
    compose_cmd run --rm --no-deps backend php artisan db:seed --force
  fi

  log "Menyalakan service backend dan menunggu healthy..."
  compose_cmd up -d --no-deps --wait backend

  log "Menjalankan sinkronisasi backup awal (php artisan backup:sync)..."
  compose_cmd exec -T backend php artisan backup:sync

  log "Menyalakan service frontend dan scheduler..."
  compose_cmd up -d --no-deps frontend scheduler

  log "Status container:"
  compose_cmd ps

  local frontend_port yojadwal_enabled
  frontend_port="$(read_env_var FRONTEND_PORT)"
  frontend_port="${frontend_port:-8081}"
  yojadwal_enabled="$(read_env_var YOJADWAL_ENABLED)"
  yojadwal_enabled="${yojadwal_enabled:-true}"

  log "Setup fresh selesai! Aplikasi dapat diakses di: http://localhost:${frontend_port}"
  if [[ "$RUN_SEED" == true && "$yojadwal_enabled" == "true" ]]; then
    warn "Flag --seed dijalankan sementara YOJADWAL_ENABLED=true. Akun dummy hasil seeder hanya bisa dipakai login offline jika YOJADWAL_ENABLED=false di .env (kecuali menguji akun YoJadwal asli)."
  fi
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
