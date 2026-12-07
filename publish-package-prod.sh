#!/usr/bin/env bash
set -Eeuo pipefail

# Build image produksi dari mesin dev dan publish ke GitLab Generic Package Registry.
# Jalankan dari root repository: ./publish-package-prod.sh
# Di Windows Git Bash: MSYS_NO_PATHCONV=1 ./publish-package-prod.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"

# shellcheck source=scripts/lib-package-registry.sh
source "$SCRIPT_DIR/scripts/lib-package-registry.sh"

FRONTEND_ONLY=false
BACKEND_ONLY=false
CLI_TAG=""
CLI_ENV_FILE=""
CLI_GITLAB_URL=""
CLI_PROJECT_PATH=""
SKIP_CHANNEL=false
ALLOW_EMPTY_PUSH_KEY=false
TMP_WORK_DIR=""

cleanup_tmp() {
  if [[ -n "${TMP_WORK_DIR:-}" && -d "$TMP_WORK_DIR" ]]; then
    rm -rf "$TMP_WORK_DIR"
  fi
}

trap cleanup_tmp EXIT

usage() {
  cat <<'EOF'
Pemakaian: ./publish-package-prod.sh [opsi]

Mem-build image produksi (linux/amd64) dari mesin dev, mengemas menjadi .tar.gz + .sha256,
mengunggah ke GitLab Generic Package Registry, dan memperbarui channel/production.env.

Opsi:
  --frontend-only           Build & upload image frontend saja (pertahankan BACKEND_TAG di channel)
  --backend-only            Build & upload image backend saja (pertahankan FRONTEND_TAG di channel)
  --tag <tag>               Tag versi rilis (default: sha-<short_commit>)
  --env-file <path>         Path file .env untuk baca VITE_*/GITLAB_* (default: ./.env)
  --gitlab-url <url>        Override URL GitLab (contoh: http://git.yogya.com)
  --project-path <path>     Override project path GitLab (contoh: jeco/ppa-ceklis)
  --skip-channel            Upload versi immutable saja tanpa update channel/production.env
  --allow-empty-push-key    Izinkan VITE_WEB_PUSH_PUBLIC_KEY kosong saat build frontend
  -h, --help                Tampilkan bantuan ini

Variabel Token (wajib scope 'api' untuk upload):
  GITLAB_PUBLISH_TOKEN atau GITLAB_PACKAGE_TOKEN (dari environment atau --env-file),
  atau akan diminta secara interaktif bila belum diset.

Catatan Windows Git Bash:
  Jalankan dengan: MSYS_NO_PATHCONV=1 ./publish-package-prod.sh
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --frontend-only)
        FRONTEND_ONLY=true
        shift
        ;;
      --backend-only)
        BACKEND_ONLY=true
        shift
        ;;
      --tag)
        [[ $# -ge 2 && -n "$2" ]] || die_pkg "--tag membutuhkan nilai (contoh: --tag sha-abc12345)."
        CLI_TAG="$2"
        shift 2
        ;;
      --env-file)
        [[ $# -ge 2 && -n "$2" ]] || die_pkg "--env-file membutuhkan path file."
        CLI_ENV_FILE="$2"
        shift 2
        ;;
      --gitlab-url)
        [[ $# -ge 2 && -n "$2" ]] || die_pkg "--gitlab-url membutuhkan URL."
        CLI_GITLAB_URL="$2"
        shift 2
        ;;
      --project-path)
        [[ $# -ge 2 && -n "$2" ]] || die_pkg "--project-path membutuhkan path project GitLab."
        CLI_PROJECT_PATH="$2"
        shift 2
        ;;
      --skip-channel)
        SKIP_CHANNEL=true
        shift
        ;;
      --allow-empty-push-key)
        ALLOW_EMPTY_PUSH_KEY=true
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        die_pkg "Opsi tidak dikenal: $1 (jalankan --help untuk bantuan)."
        ;;
    esac
  done

  if [[ "$FRONTEND_ONLY" == true && "$BACKEND_ONLY" == true ]]; then
    die_pkg "--frontend-only dan --backend-only tidak dapat digabungkan."
  fi
}

gitlab_upload_file() {
  local src_file="$1"
  local upload_url="$2"
  local token="$3"
  local native_src http_code hdr resp_file

  native_src="$(to_native_path "$src_file")"
  hdr="$(gitlab_pick_auth_header "$token")"
  resp_file="$(mktemp "$TMP_WORK_DIR/resp.XXXXXX")"

  http_code="$(curl -sS -X PUT -H "${hdr}: ${token}" -T "$native_src" -w '%{http_code}' -o "$(to_native_path "$resp_file")" "$upload_url" || true)"
  if [[ "$http_code" =~ ^2[0-9][0-9]$ ]]; then
    rm -f "$resp_file"
    return 0
  fi

  local resp_preview=""
  resp_preview="$(head -c 300 "$resp_file" 2>/dev/null || true)"
  rm -f "$resp_file"

  if [[ "$http_code" == "413" ]]; then
    die_pkg "Upload ditolak server (HTTP 413 Request Entity Too Large) untuk $(basename "$src_file"). Batas ukuran body HTTP/Nginx di GitLab terlalu kecil — hubungi admin untuk menaikkan client_max_body_size."
  elif [[ "$http_code" == "401" || "$http_code" == "403" ]]; then
    die_pkg "Upload gagal karena autentikasi/otorisasi (HTTP $http_code). Pastikan GITLAB_PUBLISH_TOKEN adalah Project Access Token atau PAT dengan scope 'api'."
  else
    die_pkg "Upload gagal untuk $(basename "$src_file") (HTTP ${http_code:-network_error}). ${resp_preview}"
  fi
}

cleanup_channel_package_files() {
  local gitlab_url="$1"
  local project_path="$2"
  local package_name="$3"
  local token="$4"

  local py_cmd=""
  if command -v python3 >/dev/null 2>&1; then
    py_cmd="python3"
  elif command -v python >/dev/null 2>&1; then
    py_cmd="python"
  else
    return 0
  fi

  local enc_proj hdr pkgs_json pkg_id files_json file_ids fid
  enc_proj="$(urlencode_gitlab_project "$project_path")"
  hdr="$(gitlab_pick_auth_header "$token")"

  pkgs_json="$TMP_WORK_DIR/pkgs.json"
  if ! curl -sfS -H "${hdr}: ${token}" \
    "${gitlab_url%/}/api/v4/projects/${enc_proj}/packages?package_type=generic&package_name=${package_name}&per_page=100" \
    -o "$(to_native_path "$pkgs_json")" 2>/dev/null; then
    return 0
  fi

  pkg_id="$("$py_cmd" -c '
import json, sys
try:
    data = json.load(open(sys.argv[1], encoding="utf-8"))
    for p in data:
        if p.get("name") == sys.argv[2] and p.get("version") == "channel":
            print(p["id"])
            break
except Exception:
    pass
' "$(to_native_path "$pkgs_json")" "$package_name" 2>/dev/null || true)"

  [[ -n "$pkg_id" ]] || return 0

  files_json="$TMP_WORK_DIR/pkg_files.json"
  if ! curl -sfS -H "${hdr}: ${token}" \
    "${gitlab_url%/}/api/v4/projects/${enc_proj}/packages/${pkg_id}/package_files?per_page=100" \
    -o "$(to_native_path "$files_json")" 2>/dev/null; then
    return 0
  fi

  file_ids="$("$py_cmd" -c '
import json, sys
try:
    data = json.load(open(sys.argv[1], encoding="utf-8"))
    for f in data:
        if f.get("file_name") == "production.env":
            print(f["id"])
except Exception:
    pass
' "$(to_native_path "$files_json")" 2>/dev/null || true)"

  for fid in $file_ids; do
    [[ -n "$fid" ]] || continue
    curl -sS -X DELETE -H "${hdr}: ${token}" \
      "${gitlab_url%/}/api/v4/projects/${enc_proj}/packages/${pkg_id}/package_files/${fid}" \
      >/dev/null 2>&1 || true
  done
}

build_and_upload_component() {
  local comp="$1"
  local ref="$2"
  local release_tag="$3"
  local base_url="$4"
  local token="$5"

  local tar_file="$TMP_WORK_DIR/${comp}.tar.gz"
  local sha_file="$TMP_WORK_DIR/${comp}.sha256"

  if [[ "$comp" == "backend" ]]; then
    log_pkg "Membangun image backend (${ref}, platform linux/amd64)..."
    docker build --platform linux/amd64 \
      -f "$(to_native_path "$SCRIPT_DIR/backend/Dockerfile.prod")" \
      -t "$ref" \
      "$(to_native_path "$SCRIPT_DIR/backend")"
  else
    local push_key bulk_assign task_weight
    push_key="${VITE_WEB_PUSH_PUBLIC_KEY:-$(read_env_var VITE_WEB_PUSH_PUBLIC_KEY "$ENV_FILE")}"
    if [[ -z "$push_key" ]]; then
      push_key="${WEB_PUSH_PUBLIC_KEY:-$(read_env_var WEB_PUSH_PUBLIC_KEY "$ENV_FILE")}"
    fi
    bulk_assign="${VITE_ENABLE_BULK_ASSIGNMENT:-$(read_env_var VITE_ENABLE_BULK_ASSIGNMENT "$ENV_FILE")}"
    bulk_assign="${bulk_assign:-true}"
    task_weight="${VITE_ENABLE_TASK_WEIGHT:-$(read_env_var VITE_ENABLE_TASK_WEIGHT "$ENV_FILE")}"
    task_weight="${task_weight:-false}"

    if [[ -z "$push_key" && "$ALLOW_EMPTY_PUSH_KEY" == false ]]; then
      die_pkg "VITE_WEB_PUSH_PUBLIC_KEY (atau WEB_PUSH_PUBLIC_KEY) kosong di env/$ENV_FILE. Isi nilainya atau gunakan --allow-empty-push-key untuk testing."
    fi
    case "$bulk_assign" in true|false) ;; *) die_pkg "VITE_ENABLE_BULK_ASSIGNMENT harus 'true' atau 'false' (saat ini: '$bulk_assign')." ;; esac
    case "$task_weight" in true|false) ;; *) die_pkg "VITE_ENABLE_TASK_WEIGHT harus 'true' atau 'false' (saat ini: '$task_weight')." ;; esac

    log_pkg "Membangun image frontend (${ref}, platform linux/amd64)..."
    docker build --platform linux/amd64 \
      --build-arg "VITE_WEB_PUSH_PUBLIC_KEY=${push_key}" \
      --build-arg "VITE_ENABLE_BULK_ASSIGNMENT=${bulk_assign}" \
      --build-arg "VITE_ENABLE_TASK_WEIGHT=${task_weight}" \
      -f "$(to_native_path "$SCRIPT_DIR/frontend/Dockerfile")" \
      -t "$ref" \
      "$(to_native_path "$SCRIPT_DIR/frontend")"
  fi

  log_pkg "Mengekspor ${ref} menjadi ${comp}.tar.gz..."
  docker save "$ref" | gzip -c > "$tar_file"
  compute_sha256 "$tar_file" > "$sha_file"

  local size_h
  size_h="$(du -h "$tar_file" | awk '{print $1}')"
  log_pkg "Ukuran arsip ${comp}.tar.gz: ${size_h}"

  log_pkg "Mengunggah ${comp}.tar.gz dan ${comp}.sha256 ke versi '${release_tag}'..."
  gitlab_upload_file "$tar_file" "${base_url}/${release_tag}/${comp}.tar.gz" "$token"
  gitlab_upload_file "$sha_file" "${base_url}/${release_tag}/${comp}.sha256" "$token"

  rm -f "$tar_file" "$sha_file"
}

main() {
  parse_args "$@"

  if [[ -n "$CLI_ENV_FILE" ]]; then
    ENV_FILE="$CLI_ENV_FILE"
  fi

  command -v docker >/dev/null 2>&1 || die_pkg "Perintah 'docker' tidak ditemukan."
  command -v curl >/dev/null 2>&1 || die_pkg "Perintah 'curl' tidak ditemukan."
  command -v gzip >/dev/null 2>&1 || die_pkg "Perintah 'gzip' tidak ditemukan."

  local image_prefix gitlab_url project_path package_name
  image_prefix="${IMAGE_PREFIX:-$(read_env_var IMAGE_PREFIX "$ENV_FILE")}"
  image_prefix="${image_prefix:-yodaily}"

  package_name="${GITLAB_PACKAGE_NAME:-$(read_env_var GITLAB_PACKAGE_NAME "$ENV_FILE")}"
  package_name="${package_name:-yodaily-images}"

  if command -v git >/dev/null 2>&1 && git -C "$SCRIPT_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    local remote_url=""
    remote_url="$(git -C "$SCRIPT_DIR" remote get-url gitlab 2>/dev/null || git -C "$SCRIPT_DIR" remote get-url origin 2>/dev/null || true)"
    parse_gitlab_remote_url "$remote_url"
  fi

  gitlab_url="${CLI_GITLAB_URL:-${GITLAB_URL:-$(read_env_var GITLAB_URL "$ENV_FILE")}}"
  gitlab_url="${gitlab_url:-${PARSED_GITLAB_URL:-http://git.yogya.com}}"

  project_path="${CLI_PROJECT_PATH:-${GITLAB_PROJECT_PATH:-$(read_env_var GITLAB_PROJECT_PATH "$ENV_FILE")}}"
  project_path="${project_path:-${PARSED_GITLAB_PROJECT_PATH:-jeco/ppa-ceklis}}"

  local release_tag="$CLI_TAG"
  if [[ -z "$release_tag" ]]; then
    if command -v git >/dev/null 2>&1 && git -C "$SCRIPT_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
      release_tag="sha-$(git -C "$SCRIPT_DIR" rev-parse --short=8 HEAD)"
    else
      release_tag="sha-$(date +%Y%m%d%H%M%S)"
    fi
  fi

  TMP_WORK_DIR="$(mktemp -d)"

  resolve_gitlab_token publish
  local token="$RESOLVED_GITLAB_TOKEN"

  local base_url
  base_url="$(gitlab_package_base_url "$gitlab_url" "$project_path" "$package_name")"
  log_pkg "Target package registry: $base_url (tag rilis: $release_tag)"

  local publish_backend=true
  local publish_frontend=true
  if [[ "$FRONTEND_ONLY" == true ]]; then
    publish_backend=false
  elif [[ "$BACKEND_ONLY" == true ]]; then
    publish_frontend=false
  fi

  local built_backend_ref="${image_prefix}-backend:${release_tag}"
  local built_frontend_ref="${image_prefix}-frontend:${release_tag}"

  if [[ "$publish_backend" == true ]]; then
    build_and_upload_component "backend" "$built_backend_ref" "$release_tag" "$base_url" "$token"
  fi
  if [[ "$publish_frontend" == true ]]; then
    build_and_upload_component "frontend" "$built_frontend_ref" "$release_tag" "$base_url" "$token"
  fi

  if [[ "$SKIP_CHANNEL" == false ]]; then
    local prev_channel="$TMP_WORK_DIR/prev_production.env"
    local prev_backend_tag=""
    local prev_frontend_tag=""

    if gitlab_download_file "${base_url}/channel/production.env" "$prev_channel" "$token"; then
      prev_backend_tag="$(read_env_var BACKEND_TAG "$prev_channel")"
      prev_frontend_tag="$(read_env_var FRONTEND_TAG "$prev_channel")"
    elif [[ "$GITLAB_LAST_HTTP_CODE" != "404" ]]; then
      warn_pkg "Tidak bisa membaca channel/production.env sebelumnya (HTTP ${GITLAB_LAST_HTTP_CODE:-error})."
    fi

    local final_backend_tag="$prev_backend_tag"
    local final_frontend_tag="$prev_frontend_tag"
    if [[ "$publish_backend" == true ]]; then
      final_backend_tag="$release_tag"
    fi
    if [[ "$publish_frontend" == true ]]; then
      final_frontend_tag="$release_tag"
    fi

    [[ -n "$final_backend_tag" ]] || die_pkg "BACKEND_TAG kosong karena belum pernah ada rilis backend sebelumnya. Jalankan tanpa --frontend-only untuk rilis awal."
    [[ -n "$final_frontend_tag" ]] || die_pkg "FRONTEND_TAG kosong karena belum pernah ada rilis frontend sebelumnya. Jalankan tanpa --backend-only untuk rilis awal."

    local next_channel="$TMP_WORK_DIR/production.env"
    local published_at
    published_at="$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date +%Y-%m-%dT%H:%M:%S)"
    {
      printf 'BACKEND_TAG=%s\n' "$final_backend_tag"
      printf 'FRONTEND_TAG=%s\n' "$final_frontend_tag"
      printf 'PUBLISHED_AT=%s\n' "$published_at"
    } > "$next_channel"

    cleanup_channel_package_files "$gitlab_url" "$project_path" "$package_name" "$token"
    gitlab_upload_file "$next_channel" "${base_url}/channel/production.env" "$token"
    log_pkg "Channel 'production' diperbarui: BACKEND_TAG=${final_backend_tag}, FRONTEND_TAG=${final_frontend_tag}"
  fi

  log_pkg "Publish selesai! Di server produksi tinggal jalankan:"
  if [[ "$FRONTEND_ONLY" == true ]]; then
    log_pkg "  ./deploy-prod.sh --frontend-only"
  else
    log_pkg "  ./deploy-prod.sh"
  fi
  log_pkg "Tag rollback untuk rilis ini: ${release_tag}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
