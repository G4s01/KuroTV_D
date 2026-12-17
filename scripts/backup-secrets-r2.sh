#!/usr/bin/env bash
# ==============================================================================
# KuroTV Desktop (KuroTV_D) - Secure Cloudflare R2 Secrets & Signing Key Backup
# ==============================================================================
# Backs up into `desktop/secure-backups/`:
# 1. Tauri v2 Minisign private signing key (credentials/kurotv-desktop.key)
# 2. Optional Windows Authenticode cert (*.pfx / *.p12 in credentials/)
# 3. Signing credentials & public key metadata (signing-credentials.txt)
# 4. Environment configuration (.env.local / .env)
#
# Security & Worker Isolation:
# - Zero-Knowledge Client-Side AES-256-CBC Encryption (OpenSSL PBKDF2, 100k iter).
# - Dedicated backup bucket (R2_BACKUP_BUCKET_NAME, default: kurotv-backups) or
#   fallback private bucket under `desktop/secure-backups/` (blocked with 403
#   Forbidden by the unified `kuro-tv` Cloudflare Worker).
# ==============================================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
PURPLE='\033[0;35m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

log_info() { echo -e "${CYAN}${BOLD}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}${BOLD}[SUCCESS]${NC} $1"; }
log_warn() { echo -e "${YELLOW}${BOLD}[WARNING]${NC} $1"; }
log_error() { echo -e "${RED}${BOLD}[ERROR]${NC} $1"; }

banner() {
  echo -e "${PURPLE}${BOLD}"
  echo "╔═══════════════════════════════════════════════════════════════════╗"
  echo "║     KuroTV Desktop - Cloudflare R2 Secure Secrets Backup Tool     ║"
  echo "║    Tauri Signing Key, Credentials & .env Cloud Backup (AES-256)   ║"
  echo "╚═══════════════════════════════════════════════════════════════════╝"
  echo -e "${NC}"
}

# Load environment variables safely
if [ -f "${ROOT_DIR}/.env.local" ]; then
  set -a
  # shellcheck source=/dev/null
  source "${ROOT_DIR}/.env.local"
  set +a
elif [ -f "${ROOT_DIR}/.env" ]; then
  set -a
  # shellcheck source=/dev/null
  source "${ROOT_DIR}/.env"
  set +a
fi

R2_BACKUP_BUCKET="${R2_BACKUP_BUCKET_NAME:-${R2_PRIVATE_BUCKET_NAME:-kurotv-backups}}"
R2_BACKUP_PREFIX="desktop/secure-backups"
BACKUP_PASSPHRASE="${BACKUP_ENCRYPTION_PASSPHRASE:-}"
NON_INTERACTIVE=0
SKIP_ENCRYPTION=0
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bucket)
      R2_BACKUP_BUCKET="$2"
      shift 2
      ;;
    --passphrase)
      BACKUP_PASSPHRASE="$2"
      shift 2
      ;;
    --no-encrypt)
      SKIP_ENCRYPTION=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --yes|-y)
      NON_INTERACTIVE=1
      shift
      ;;
    -h|--help)
      banner
      echo "Uso: ./scripts/backup-secrets-r2.sh [opzioni]"
      echo ""
      echo "Opzioni:"
      echo "  --bucket <nome>        Nome del bucket R2 di destinazione (default: R2_BACKUP_BUCKET_NAME)"
      echo "  --passphrase <testo>   Passphrase per cifratura AES-256"
      echo "  --no-encrypt           Disabilita cifratura lato client (NON raccomandato)"
      echo "  --dry-run              Esegue cifratura e verifica locale senza caricare su R2"
      echo "  -y, --yes              Esecuzione non-interattiva senza conferme"
      echo "  -h, --help             Mostra questa guida ed esce"
      exit 0
      ;;
    *)
      log_error "Opzione sconosciuta: $1"
      exit 1
      ;;
  esac
done

banner

log_info "Verifica prerequisiti..."
if ! command -v openssl &>/dev/null && [ "${SKIP_ENCRYPTION}" -eq 0 ]; then
  log_error "OpenSSL non trovato. Installalo per eseguire il backup cifrato."
  exit 1
fi

if ! command -v tar &>/dev/null; then
  log_error "Utility 'tar' non trovata."
  exit 1
fi

if [ ! -f "${ROOT_DIR}/scripts/upload-r2.mjs" ]; then
  log_error "Script '${ROOT_DIR}/scripts/upload-r2.mjs' mancante."
  exit 1
fi

# Locate Tauri Minisign private key
TAURI_KEY_PATH=""
if [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ] && [ -f "${TAURI_SIGNING_PRIVATE_KEY}" ]; then
  TAURI_KEY_PATH="${TAURI_SIGNING_PRIVATE_KEY}"
elif [ -f "${ROOT_DIR}/credentials/kurotv-desktop.key" ]; then
  TAURI_KEY_PATH="${ROOT_DIR}/credentials/kurotv-desktop.key"
elif [ -f "${HOME}/.tauri/kurotv-desktop.key" ]; then
  TAURI_KEY_PATH="${HOME}/.tauri/kurotv-desktop.key"
fi

ENV_PATH=""
if [ -f "${ROOT_DIR}/.env.local" ]; then
  ENV_PATH="${ROOT_DIR}/.env.local"
elif [ -f "${ROOT_DIR}/.env" ]; then
  ENV_PATH="${ROOT_DIR}/.env"
fi

if [ -z "${TAURI_KEY_PATH}" ] && [ -z "${ENV_PATH}" ]; then
  log_error "Né chiave di firma Tauri né file .env/.env.local trovati per il backup!"
  exit 1
fi

log_success "Componenti identificati per il backup:"
echo "  - Chiave Tauri: ${TAURI_KEY_PATH:-Non presente}"
echo "  - Env file:     ${ENV_PATH:-Nessuno}"
echo "  - Bucket R2:    ${R2_BACKUP_BUCKET}"
echo "  - Prefisso R2:  ${R2_BACKUP_PREFIX}/"
echo ""

if [ "${SKIP_ENCRYPTION}" -eq 0 ] && [ -z "${BACKUP_PASSPHRASE}" ]; then
  if [ "${NON_INTERACTIVE}" -eq 1 ]; then
    log_error "Modalità non-interattiva attiva ma BACKUP_ENCRYPTION_PASSPHRASE non impostata."
    exit 1
  fi

  echo -e "${BOLD}Cifratura AES-256-CBC Zero-Knowledge lato client:${NC}"
  while true; do
    read -rsp "Inserisci la passphrase di cifratura per il backup: " PASS_1
    echo ""
    read -rsp "Conferma la passphrase di cifratura: " PASS_2
    echo ""

    if [ -z "${PASS_1}" ]; then
      log_warn "La passphrase non può essere vuota. Riprova."
      continue
    fi
    if [ "${PASS_1}" != "${PASS_2}" ]; then
      log_error "Le passphrase non coincidono. Riprova."
      continue
    fi
    BACKUP_PASSPHRASE="${PASS_1}"
    break
  done
  echo ""
fi

TMP_BACKUP_DIR=$(mktemp -d)
trap 'rm -rf "${TMP_BACKUP_DIR}"' EXIT

BACKUP_CONTENT_DIR="${TMP_BACKUP_DIR}/kurotv-desktop-backup"
mkdir -p "${BACKUP_CONTENT_DIR}/credentials"

if [ -n "${TAURI_KEY_PATH}" ]; then
  cp -f "${TAURI_KEY_PATH}" "${BACKUP_CONTENT_DIR}/credentials/kurotv-desktop.key"
fi

if [ -d "${ROOT_DIR}/credentials" ]; then
  for cert in "${ROOT_DIR}"/credentials/*.pfx "${ROOT_DIR}"/credentials/*.p12 "${ROOT_DIR}"/credentials/*.pub; do
    [ -f "${cert}" ] && cp -f "${cert}" "${BACKUP_CONTENT_DIR}/credentials/"
  done
fi

cat <<EOF > "${BACKUP_CONTENT_DIR}/signing-credentials.txt"
# ==============================================================================
# KuroTV Desktop (KuroTV_D) - Signing Credentials & Security Backup
# Timestamp: $(date -u +"%Y-%m-%dT%H:%M:%SZ")
# ==============================================================================
TAURI_SIGNING_PRIVATE_KEY_FILE=credentials/kurotv-desktop.key
TAURI_SIGNING_PUBLIC_KEY=${TAURI_SIGNING_PUBLIC_KEY:-}
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}
EOF

if [ -f "${ROOT_DIR}/.env" ]; then
  cp -f "${ROOT_DIR}/.env" "${BACKUP_CONTENT_DIR}/.env"
fi
if [ -f "${ROOT_DIR}/.env.local" ]; then
  cp -f "${ROOT_DIR}/.env.local" "${BACKUP_CONTENT_DIR}/.env.local"
fi

cat <<EOF > "${BACKUP_CONTENT_DIR}/README.md"
# KuroTV Desktop Cloud Security Backup
Creato il: $(date -u +"%Y-%m-%dT%H:%M:%SZ")

Contenuto:
1. \`credentials/kurotv-desktop.key\`: Chiave privata Minisign per firme OTA Tauri v2.
2. \`signing-credentials.txt\`: Public key, passphrase chiave privata ed eventuali metadati.
3. \`.env\` / \`.env.local\`: Token Cloudflare R2, OTA e variabili d'ambiente.
EOF

TIMESTAMP=$(date "+%Y%m%d_%H%M%S")
TAR_FILE="${TMP_BACKUP_DIR}/kurotv-desktop-secrets-backup-${TIMESTAMP}.tar.gz"
tar -czf "${TAR_FILE}" -C "${TMP_BACKUP_DIR}" "kurotv-desktop-backup"

GUIDE_PAYLOAD="${ROOT_DIR}/scripts/HOW-TO-RESTORE.txt"
REMOTE_GUIDE="${R2_BACKUP_PREFIX}/HOW-TO-RESTORE.txt"

encrypt_file() {
  local in_file="$1"
  local out_file="$2"
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt \
    -in "${in_file}" \
    -out "${out_file}" \
    -pass "pass:${BACKUP_PASSPHRASE}"
}

if [ "${SKIP_ENCRYPTION}" -eq 1 ]; then
  log_warn "Creazione backup NON cifrato (--no-encrypt)..."
  BUNDLE_PAYLOAD="${TAR_FILE}"
  REMOTE_BUNDLE_LATEST="${R2_BACKUP_PREFIX}/kurotv-desktop-secrets-backup-latest.tar.gz"
  CREDENTIALS_PAYLOAD="${BACKUP_CONTENT_DIR}/signing-credentials.txt"
  REMOTE_CREDENTIALS="${R2_BACKUP_PREFIX}/signing-credentials.txt"
  KEY_PAYLOAD="${TAURI_KEY_PATH}"
  REMOTE_KEY="${TAURI_KEY_PATH:+${R2_BACKUP_PREFIX}/kurotv-desktop.key}"
  ENV_PAYLOAD="${ENV_PATH}"
  REMOTE_ENV="${ENV_PATH:+${R2_BACKUP_PREFIX}/$(basename "${ENV_PATH}")}"
else
  log_info "Cifratura archivio e singoli file con AES-256-CBC (PBKDF2, 100k iterazioni)..."
  BUNDLE_PAYLOAD="${TMP_BACKUP_DIR}/kurotv-desktop-secrets-backup-${TIMESTAMP}.tar.gz.enc"
  encrypt_file "${TAR_FILE}" "${BUNDLE_PAYLOAD}"
  REMOTE_BUNDLE_LATEST="${R2_BACKUP_PREFIX}/kurotv-desktop-secrets-backup-latest.tar.gz.enc"

  CREDENTIALS_PAYLOAD="${TMP_BACKUP_DIR}/signing-credentials.txt.enc"
  encrypt_file "${BACKUP_CONTENT_DIR}/signing-credentials.txt" "${CREDENTIALS_PAYLOAD}"
  REMOTE_CREDENTIALS="${R2_BACKUP_PREFIX}/signing-credentials.txt.enc"

  if [ -n "${TAURI_KEY_PATH}" ]; then
    KEY_PAYLOAD="${TMP_BACKUP_DIR}/kurotv-desktop.key.enc"
    encrypt_file "${TAURI_KEY_PATH}" "${KEY_PAYLOAD}"
    REMOTE_KEY="${R2_BACKUP_PREFIX}/kurotv-desktop.key.enc"
  else
    KEY_PAYLOAD=""
    REMOTE_KEY=""
  fi

  if [ -n "${ENV_PATH}" ] && [ -f "${ENV_PATH}" ]; then
    ENV_PAYLOAD="${TMP_BACKUP_DIR}/env.enc"
    encrypt_file "${ENV_PATH}" "${ENV_PAYLOAD}"
    REMOTE_ENV="${R2_BACKUP_PREFIX}/.env.enc"
  else
    ENV_PAYLOAD=""
    REMOTE_ENV=""
  fi
fi

if [ "${DRY_RUN}" -eq 1 ]; then
  log_info "[DRY-RUN] Simulazione attiva: nessun file verrà inviato a R2."
  [ -n "${REMOTE_KEY}" ] && echo " - Chiave Tauri: ${REMOTE_KEY} ($(du -h "${KEY_PAYLOAD}" | awk '{print $1}'))"
  echo " - Credenziali:  ${REMOTE_CREDENTIALS} ($(du -h "${CREDENTIALS_PAYLOAD}" | awk '{print $1}'))"
  [ -n "${REMOTE_ENV}" ] && echo " - Env:          ${REMOTE_ENV} ($(du -h "${ENV_PAYLOAD}" | awk '{print $1}'))"
  echo " - Bundle:       ${REMOTE_BUNDLE_LATEST} ($(du -h "${BUNDLE_PAYLOAD}" | awk '{print $1}'))"
  [ -f "${GUIDE_PAYLOAD}" ] && echo " - Guida TXT:    ${REMOTE_GUIDE} [IN CHIARO]"
  log_success "[DRY-RUN] Verifica e cifratura locale completate!"
  exit 0
fi

log_info "Caricamento su Cloudflare R2 (${R2_BACKUP_BUCKET}/${R2_BACKUP_PREFIX}/)..."

if [ -n "${REMOTE_KEY}" ] && [ -f "${KEY_PAYLOAD}" ]; then
  node "${ROOT_DIR}/scripts/upload-r2.mjs" "${R2_BACKUP_BUCKET}" "${REMOTE_KEY}" "${KEY_PAYLOAD}" "application/octet-stream"
fi

node "${ROOT_DIR}/scripts/upload-r2.mjs" "${R2_BACKUP_BUCKET}" "${REMOTE_CREDENTIALS}" "${CREDENTIALS_PAYLOAD}" "application/octet-stream"

if [ -n "${REMOTE_ENV}" ] && [ -f "${ENV_PAYLOAD}" ]; then
  node "${ROOT_DIR}/scripts/upload-r2.mjs" "${R2_BACKUP_BUCKET}" "${REMOTE_ENV}" "${ENV_PAYLOAD}" "application/octet-stream"
fi

node "${ROOT_DIR}/scripts/upload-r2.mjs" "${R2_BACKUP_BUCKET}" "${REMOTE_BUNDLE_LATEST}" "${BUNDLE_PAYLOAD}" "application/octet-stream"

if [ -f "${GUIDE_PAYLOAD}" ]; then
  node "${ROOT_DIR}/scripts/upload-r2.mjs" "${R2_BACKUP_BUCKET}" "${REMOTE_GUIDE}" "${GUIDE_PAYLOAD}" "text/plain; charset=utf-8"
fi

log_success "Backup cloud di sicurezza completato in ${R2_BACKUP_BUCKET}/${R2_BACKUP_PREFIX}/!"
