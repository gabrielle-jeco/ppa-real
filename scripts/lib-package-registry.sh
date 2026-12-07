#!/usr/bin/env bash
# Helper library untuk distribusi image produksi via GitLab Generic Package Registry.
# Di-source oleh publish-package-prod.sh, fresh-setup-prod.sh, initial-setup-prod.sh, dan deploy-prod.sh.

PARSED_GITLAB_URL=""
PARSED_GITLAB_PROJECT_PATH=""
GITLAB_LAST_HTTP_CODE=""
RESOLVED_GITLAB_TOKEN=""

log_pkg() {
  printf '[pkg-registry] %s\n' "$*"
}

warn_pkg() {
  printf '[pkg-registry] PERINGATAN: %s\n' "$*" >&2
}

die_pkg() {
  printf '[pkg-registry] ERROR: %s\n' "$*" >&2
  exit 1
}

to_native_path() {
  local p="$1"
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -m "$p"
  else
    printf '%s' "$p"
  fi
}

read_env_var() {
  local key="$1"
  local file="${2:-${ENV_FILE:-.env}}"
  local line value
  [[ -f "$file" ]] || return 0
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "$file" | tail -n 1 || true)"
  [[ -n "$line" ]] || return 0
  value="${line#*=}"
  value="${value%$'\r'}"
  if [[ "$value" =~ ^\"(.*)\"$ ]]; then
    value="${BASH_REMATCH[1]}"
  elif [[ "$value" =~ ^\'(.*)\'$ ]]; then
    value="${BASH_REMATCH[1]}"
  fi
  printf '%s' "$value"
}

upsert_env_var() {
  local key="$1"
  local value="$2"
  local file="${3:-${ENV_FILE:-.env}}"
  local tmp_file line replaced=false

  umask 077
  tmp_file="$(mktemp "${file}.tmp.XXXXXX")"
  chmod 600 "$tmp_file"

  if [[ -f "$file" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      local clean_line="${line%$'\r'}"
      if [[ "$clean_line" =~ ^[[:space:]]*(export[[:space:]]+)?${key}= ]]; then
        if [[ "$replaced" == false ]]; then
          printf '%s=%s\n' "$key" "$value" >> "$tmp_file"
          replaced=true
        fi
      else
        printf '%s\n' "$clean_line" >> "$tmp_file"
      fi
    done < "$file"
  fi

  if [[ "$replaced" == false ]]; then
    printf '%s=%s\n' "$key" "$value" >> "$tmp_file"
  fi

  mv -f "$tmp_file" "$file"
  chmod 600 "$file"
}

parse_gitlab_remote_url() {
  local remote_url="${1:-}"
  PARSED_GITLAB_URL=""
  PARSED_GITLAB_PROJECT_PATH=""

  remote_url="${remote_url%$'\r'}"
  remote_url="${remote_url%/}"
  remote_url="${remote_url%.git}"
  [[ -n "$remote_url" ]] || return 0

  if [[ "$remote_url" =~ ^(https?://)([^@/]+@)?([^/]+)/(.+)$ ]]; then
    local scheme="${BASH_REMATCH[1]}"
    local host="${BASH_REMATCH[3]}"
    local path="${BASH_REMATCH[4]}"
    path="${path#/}"
    path="${path%/}"
    if [[ -n "$host" && -n "$path" ]]; then
      PARSED_GITLAB_URL="${scheme}${host}"
      PARSED_GITLAB_PROJECT_PATH="$path"
      return 0
    fi
  fi

  if [[ "$remote_url" =~ ^ssh://([^@/]+@)?([^/:]+)(:[0-9]+)?/(.+)$ ]]; then
    local host="${BASH_REMATCH[2]}"
    local path="${BASH_REMATCH[4]}"
    path="${path#/}"
    path="${path%/}"
    if [[ -n "$host" && -n "$path" ]]; then
      PARSED_GITLAB_URL="http://${host}"
      PARSED_GITLAB_PROJECT_PATH="$path"
      return 0
    fi
  fi

  if [[ "$remote_url" =~ ^([^@/]+@)?([^:/]+):(.+)$ ]]; then
    local host="${BASH_REMATCH[2]}"
    local path="${BASH_REMATCH[3]}"
    path="${path#/}"
    path="${path%/}"
    if [[ -n "$host" && -n "$path" ]]; then
      PARSED_GITLAB_URL="http://${host}"
      PARSED_GITLAB_PROJECT_PATH="$path"
      return 0
    fi
  fi
}

urlencode_gitlab_project() {
  local raw="${1:-}"
  raw="${raw#/}"
  raw="${raw%/}"
  if [[ "$raw" =~ ^[0-9]+$ ]]; then
    printf '%s' "$raw"
  else
    printf '%s' "${raw//\//%2F}"
  fi
}

gitlab_package_base_url() {
  local gitlab_url="${1%/}"
  local project_path="$2"
  local package_name="$3"
  local encoded_project
  encoded_project="$(urlencode_gitlab_project "$project_path")"
  printf '%s/api/v4/projects/%s/packages/generic/%s' "$gitlab_url" "$encoded_project" "$package_name"
}

compute_sha256() {
  local target="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$target" | awk '{print tolower($1)}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$target" | awk '{print tolower($1)}'
  else
    die_pkg "Utilitas 'sha256sum' maupun 'shasum' tidak ditemukan."
  fi
}

verify_sha256_file() {
  local file_path="$1"
  local sha_path="$2"
  local expected actual

  [[ -f "$file_path" ]] || die_pkg "File untuk verifikasi checksum tidak ditemukan: $file_path"
  [[ -f "$sha_path" ]] || die_pkg "File checksum tidak ditemukan: $sha_path"

  expected="$(awk '{print tolower($1); exit}' "$sha_path" | tr -d '\r\n')"
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || die_pkg "Format SHA-256 tidak valid di $sha_path"

  actual="$(compute_sha256 "$file_path")"
  if [[ "$actual" != "$expected" ]]; then
    die_pkg "Checksum SHA-256 tidak cocok untuk $(basename "$file_path") (expected=$expected, actual=$actual)."
  fi
}

resolve_gitlab_token() {
  local purpose="${1:-download}"
  local env_path="${ENV_FILE:-.env}"
  local token=""

  if [[ "$purpose" == "publish" ]]; then
    token="${GITLAB_PUBLISH_TOKEN:-}"
    [[ -n "$token" ]] || token="$(read_env_var GITLAB_PUBLISH_TOKEN "$env_path")"
    [[ -n "$token" ]] || token="${GITLAB_PACKAGE_TOKEN:-}"
    [[ -n "$token" ]] || token="$(read_env_var GITLAB_PACKAGE_TOKEN "$env_path")"
  else
    token="${GITLAB_PACKAGE_TOKEN:-}"
    [[ -n "$token" ]] || token="$(read_env_var GITLAB_PACKAGE_TOKEN "$env_path")"
  fi

  if [[ -z "$token" && -n "${RESOLVED_GITLAB_TOKEN:-}" ]]; then
    token="$RESOLVED_GITLAB_TOKEN"
  fi

  if [[ -z "$token" ]]; then
    if [[ -t 0 ]]; then
      if [[ "$purpose" == "publish" ]]; then
        printf '[pkg-registry] Masukkan GitLab Token (scope api) untuk publish package: ' >&2
      else
        printf '[pkg-registry] Masukkan GitLab Token (scope read_package_registry) untuk download package: ' >&2
      fi
      IFS= read -rs token
      printf '\n' >&2
    else
      if [[ "$purpose" == "publish" ]]; then
        die_pkg "Token GitLab tidak ditemukan (set GITLAB_PUBLISH_TOKEN atau GITLAB_PACKAGE_TOKEN) pada shell non-interaktif."
      else
        die_pkg "GITLAB_PACKAGE_TOKEN kosong di $env_path dan shell non-interaktif."
      fi
    fi
  fi

  token="${token%$'\r'}"
  [[ -n "$token" ]] || die_pkg "Token GitLab tidak boleh kosong."
  RESOLVED_GITLAB_TOKEN="$token"
}

gitlab_pick_auth_header() {
  local token="$1"
  if [[ "${GITLAB_TOKEN_TYPE:-}" == "deploy" ]]; then
    printf 'DEPLOY-TOKEN'
  elif [[ "${GITLAB_TOKEN_TYPE:-}" == "private" ]]; then
    printf 'PRIVATE-TOKEN'
  elif [[ "$token" == gldt-* ]]; then
    printf 'DEPLOY-TOKEN'
  else
    printf 'PRIVATE-TOKEN'
  fi
}

gitlab_download_file() {
  local url="$1"
  local dest="$2"
  local token="$3"
  local native_dest http_code hdr alt_hdr

  command -v curl >/dev/null 2>&1 || die_pkg "Perintah 'curl' tidak ditemukan."
  native_dest="$(to_native_path "$dest")"
  hdr="$(gitlab_pick_auth_header "$token")"

  http_code="$(curl -sS -L -H "${hdr}: ${token}" -w '%{http_code}' -o "$native_dest" "$url" || true)"
  if [[ "$http_code" == "401" && -z "${GITLAB_TOKEN_TYPE:-}" ]]; then
    if [[ "$hdr" == "PRIVATE-TOKEN" ]]; then
      alt_hdr="DEPLOY-TOKEN"
    else
      alt_hdr="PRIVATE-TOKEN"
    fi
    http_code="$(curl -sS -L -H "${alt_hdr}: ${token}" -w '%{http_code}' -o "$native_dest" "$url" || true)"
  fi

  GITLAB_LAST_HTTP_CODE="$http_code"
  if [[ "$http_code" =~ ^2[0-9][0-9]$ ]]; then
    return 0
  fi

  rm -f "$dest"
  return 1
}

fetch_prod_images() {
  local mode="${1:-all}"
  local target_tag="${2:-production}"
  local env_path="${ENV_FILE:-.env}"

  case "$mode" in
    all|frontend) ;;
    *) die_pkg "Mode fetch_prod_images tidak valid: $mode" ;;
  esac

  local image_prefix gitlab_url project_path package_name
  image_prefix="$(read_env_var IMAGE_PREFIX "$env_path")"
  image_prefix="${image_prefix:-yodaily}"
  gitlab_url="$(read_env_var GITLAB_URL "$env_path")"
  project_path="$(read_env_var GITLAB_PROJECT_PATH "$env_path")"
  package_name="$(read_env_var GITLAB_PACKAGE_NAME "$env_path")"
  package_name="${package_name:-yodaily-images}"

  [[ -n "$gitlab_url" ]] || die_pkg "GITLAB_URL kosong di $env_path."
  [[ -n "$project_path" ]] || die_pkg "GITLAB_PROJECT_PATH kosong di $env_path."

  local base_url
  base_url="$(gitlab_package_base_url "$gitlab_url" "$project_path" "$package_name")"

  resolve_gitlab_token download
  local token="$RESOLVED_GITLAB_TOKEN"

  local tmp_dir
  tmp_dir="$(mktemp -d)"
  # Pastikan folder sementara dibersihkan saat return atau exit
  local backend_tag="$target_tag"
  local frontend_tag="$target_tag"

  if [[ "$target_tag" == "production" ]]; then
    local channel_file="$tmp_dir/production.env"
    log_pkg "Mengambil manifest channel 'production' dari GitLab Package Registry..."
    if ! gitlab_download_file "${base_url}/channel/production.env" "$channel_file" "$token"; then
      rm -rf "$tmp_dir"
      if [[ "$GITLAB_LAST_HTTP_CODE" == "401" || "$GITLAB_LAST_HTTP_CODE" == "403" ]]; then
        die_pkg "Autentikasi GitLab Package Registry gagal (HTTP $GITLAB_LAST_HTTP_CODE). Periksa GITLAB_PACKAGE_TOKEN (scope minimal read_package_registry)."
      elif [[ "$GITLAB_LAST_HTTP_CODE" == "404" ]]; then
        die_pkg "Manifest 'channel/production.env' belum ada di $base_url (HTTP 404). Jalankan ./publish-package-prod.sh dari mesin dev terlebih dahulu."
      else
        die_pkg "Gagal mengambil 'channel/production.env' dari GitLab (HTTP ${GITLAB_LAST_HTTP_CODE:-network_error})."
      fi
    fi

    backend_tag="$(read_env_var BACKEND_TAG "$channel_file")"
    frontend_tag="$(read_env_var FRONTEND_TAG "$channel_file")"
    if [[ "$mode" == "all" && -z "$backend_tag" ]]; then
      rm -rf "$tmp_dir"
      die_pkg "BACKEND_TAG kosong di channel/production.env."
    fi
    if [[ -z "$frontend_tag" ]]; then
      rm -rf "$tmp_dir"
      die_pkg "FRONTEND_TAG kosong di channel/production.env."
    fi
  fi

  local components=()
  if [[ "$mode" == "frontend" ]]; then
    components=(frontend)
  else
    components=(backend frontend)
  fi

  local comp comp_tag immutable_ref active_ref tar_file sha_file native_tar load_out loaded_ref
  for comp in "${components[@]}"; do
    if [[ "$comp" == "backend" ]]; then
      comp_tag="$backend_tag"
    else
      comp_tag="$frontend_tag"
    fi

    immutable_ref="${image_prefix}-${comp}:${comp_tag}"
    active_ref="${image_prefix}-${comp}:${target_tag}"

    if docker image inspect "$immutable_ref" >/dev/null 2>&1; then
      log_pkg "Image ${immutable_ref} sudah ada di Docker lokal; melewati download."
    else
      tar_file="$tmp_dir/${comp}.tar.gz"
      sha_file="$tmp_dir/${comp}.sha256"

      log_pkg "Mengunduh ${comp}.sha256 (${comp_tag})..."
      if ! gitlab_download_file "${base_url}/${comp_tag}/${comp}.sha256" "$sha_file" "$token"; then
        rm -rf "$tmp_dir"
        die_pkg "Gagal mengunduh ${comp}.sha256 versi '${comp_tag}' (HTTP ${GITLAB_LAST_HTTP_CODE:-error}). Pastikan tag/paket sudah dipublish."
      fi

      log_pkg "Mengunduh ${comp}.tar.gz (${comp_tag})..."
      if ! gitlab_download_file "${base_url}/${comp_tag}/${comp}.tar.gz" "$tar_file" "$token"; then
        rm -rf "$tmp_dir"
        die_pkg "Gagal mengunduh ${comp}.tar.gz versi '${comp_tag}' (HTTP ${GITLAB_LAST_HTTP_CODE:-error})."
      fi

      verify_sha256_file "$tar_file" "$sha_file"
      log_pkg "Checksum ${comp}.tar.gz valid. Menjalankan docker load..."

      native_tar="$(to_native_path "$tar_file")"
      if ! load_out="$(docker load -i "$native_tar" 2>&1)"; then
        rm -rf "$tmp_dir"
        printf '%s\n' "$load_out" >&2
        die_pkg "docker load gagal untuk ${comp}.tar.gz."
      fi
      printf '%s\n' "$load_out"

      loaded_ref="$(printf '%s\n' "$load_out" | tr -d '\r' | sed -n 's/^Loaded image:[[:space:]]*//p' | tail -n 1)"
      [[ -n "$loaded_ref" ]] || {
        rm -rf "$tmp_dir"
        die_pkg "Tidak dapat membaca nama image hasil 'docker load' untuk ${comp}."
      }

      if [[ "$loaded_ref" != "$immutable_ref" ]]; then
        docker tag "$loaded_ref" "$immutable_ref"
      fi

      rm -f "$tar_file" "$sha_file"
    fi

    if [[ "$target_tag" != "$comp_tag" ]]; then
      docker tag "$immutable_ref" "$active_ref"
    fi
    log_pkg "Siap: ${active_ref} -> ${immutable_ref}"
  done

  rm -rf "$tmp_dir"
}
