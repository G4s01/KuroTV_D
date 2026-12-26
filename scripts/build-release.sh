#!/usr/bin/env bash
# ==============================================================================
# KuroTV Desktop (KuroTV_D) - Automated Release & Cloudflare R2 OTA Pipeline
# ==============================================================================
# Handles:
#   SemVer bump -> Checks -> Tauri v2 Build (Linux & Windows) -> Minisign &
#   SHA256 -> latest.json + manifest.json -> Git + GitHub Release -> R2 /desktop
# ==============================================================================

set -euo pipefail

if [ -d "${HOME:-}/.cargo/bin" ]; then
  export PATH="${HOME}/.cargo/bin:${PATH}"
fi

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
PURPLE='\033[0;35m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

# ── Project Root Resolution ──────────────────────────────────────────────────
CALL_DIR="$(pwd)"
SRC_PATH="${BASH_SOURCE[0]:-}"
while [ -L "${SRC_PATH}" ] && [[ "${SRC_PATH}" != /dev/fd/* ]]; do
  DIR="$(cd -P "$(dirname "${SRC_PATH}")" 2>/dev/null && pwd || echo "${CALL_DIR}")"
  TARGET="$(readlink "${SRC_PATH}" 2>/dev/null || echo "")"
  [ -z "${TARGET}" ] && break
  [[ "${TARGET}" != /* ]] && TARGET="${DIR}/${TARGET}"
  SRC_PATH="${TARGET}"
done
SCRIPT_DIR="$(cd -P "$(dirname "${SRC_PATH}")" 2>/dev/null && pwd || echo "")"

if [ -f "${SCRIPT_DIR}/package.json" ] && [ -d "${SCRIPT_DIR}/src-tauri" ]; then
  ROOT_DIR="${SCRIPT_DIR}"
elif [ -f "${SCRIPT_DIR}/../package.json" ]; then
  ROOT_DIR="$(cd -P "${SCRIPT_DIR}/.." && pwd)"
elif [ -f "${CALL_DIR}/package.json" ]; then
  ROOT_DIR="${CALL_DIR}"
else
  ROOT_DIR="$(cd -P "${SCRIPT_DIR}/.." && pwd)"
fi
cd "${ROOT_DIR}"

SCRIPTS_DIR="${ROOT_DIR}/scripts"
[ ! -d "${SCRIPTS_DIR}" ] && SCRIPTS_DIR="${ROOT_DIR}"

_step=0
step() {
  _step=$((_step + 1))
  echo ""
  echo -e "${PURPLE}${BOLD}── ${_step}. $1 ──${NC}"
}
log() { echo -e "   ${DIM}›${NC} $1"; }
ok() { echo -e "   ${GREEN}✓${NC} $1"; }
warn() { echo -e "   ${YELLOW}⚠${NC} $1"; }
err() { echo -e "   ${RED}✗${NC} $1"; }

banner() {
  echo ""
  echo -e "${PURPLE}${BOLD}╔═══════════════════════════════════════════════════════════════════╗${NC}"
  echo -e "${PURPLE}${BOLD}║         KuroTV Desktop (KuroTV_D) Release Tool (Win/Linux)        ║${NC}"
  echo -e "${PURPLE}${BOLD}║        Tauri v2 Updater, GitHub Releases & R2 (/desktop)          ║${NC}"
  echo -e "${PURPLE}${BOLD}╚═══════════════════════════════════════════════════════════════════╝${NC}"
  echo ""
}

MISSING_PREREQS=0
check_cmd() {
  if ! command -v "$1" &> /dev/null; then
    err "Comando mancante: ${BOLD}$1${NC} ($2)"
    MISSING_PREREQS=1
  fi
}

update_cargo_version() {
  local cargo_toml="$1"
  local new_ver="$2"
  node -e '
    const fs = require("fs");
    const [p, v] = process.argv.slice(1);
    if (!fs.existsSync(p)) process.exit(0);
    let text = fs.readFileSync(p, "utf8");
    text = text.replace(/(\[package\][\s\S]*?\nversion\s*=\s*")([^"]+)(")/, `$1${v}$3`);
    fs.writeFileSync(p, text);
  ' "${cargo_toml}" "${new_ver}"
}

read_common_lock_state() {
  node -e '
    const fs = require("fs");
    const lockPath = process.argv[1];
    const themesDist = process.argv[2];
    const syncDist = process.argv[3];
    let resolved = "";
    let sha = "";
    if (fs.existsSync(lockPath)) {
      try {
        const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
        const entry = lock?.packages?.["node_modules/@kurotv/common"];
        resolved = typeof entry?.resolved === "string" ? entry.resolved : "";
        const m = resolved.match(/^git\+https:\/\/[^#]+#([0-9a-f]{40})$/i);
        if (m) sha = m[1].toLowerCase();
      } catch {}
    }
    const distOk = fs.existsSync(themesDist) && fs.existsSync(syncDist) ? "1" : "0";
    process.stdout.write(`${resolved}\t${sha}\t${distOk}`);
  ' "${ROOT_DIR}/package-lock.json" \
    "${ROOT_DIR}/node_modules/@kurotv/common/dist/themes/index.js" \
    "${ROOT_DIR}/node_modules/@kurotv/common/dist/sync/index.js"
}

restore_common_symbolic_spec() {
  local spec="$1"
  node -e '
    const fs = require("fs");
    const [pkgPath, lockPath, spec] = process.argv.slice(1);
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    pkg.dependencies = pkg.dependencies || {};
    pkg.dependencies["@kurotv/common"] = spec;
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
    if (fs.existsSync(lockPath)) {
      const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      if (lock.packages && lock.packages[""]) {
        lock.packages[""].dependencies = lock.packages[""].dependencies || {};
        lock.packages[""].dependencies["@kurotv/common"] = spec;
        fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
      }
    }
  ' "${ROOT_DIR}/package.json" "${ROOT_DIR}/package-lock.json" "${spec}"
}

detect_npm_allow_git_args() {
  local help_out=""
  help_out="$(npm install --help 2>&1 || true)"
  if [[ "${help_out}" == *"--allow-git"* ]]; then
    echo "--allow-git=root"
  fi
}

sync_kurotv_common() {
  local repo_url="$1"
  local branch="$2"
  local spec="$3"
  local ref="refs/heads/${branch}"

  if [[ "${spec}" == git+ssh://* ]]; then
    err "KUROTV_COMMON_SPEC non può usare git+ssh:// (${spec}). Usa git+https://."
    exit 1
  fi

  log "Controllo remoto ${BOLD}${repo_url}#${branch}${NC}..."
  local ls_remote_out=""
  if ! ls_remote_out="$(git ls-remote "${repo_url}" "${ref}" 2>&1)"; then
    err "Impossibile interrogare ${repo_url} (${ref})."
    err "Dettaglio: ${ls_remote_out}"
    err "Verifica la connessione o riesegui con ${BOLD}--skip-common-update${NC}."
    exit 1
  fi

  local remote_sha=""
  remote_sha="$(printf '%s\n' "${ls_remote_out}" | awk -v target="${ref}" '$2 == target { print $1; exit }')"
  if [[ ! "${remote_sha}" =~ ^[0-9a-f]{40}$ ]]; then
    err "SHA remoto non valido o branch '${branch}' non trovato su ${repo_url} (ottenuto: '${remote_sha:-vuoto}')."
    err "Riesegui con ${BOLD}--skip-common-update${NC} se intendi saltare il sync."
    exit 1
  fi

  local lock_resolved=""
  local lock_sha=""
  local dist_ok="0"
  IFS=$'\t' read -r lock_resolved lock_sha dist_ok <<< "$(read_common_lock_state)"

  local has_https_match=0
  if [[ "${lock_resolved}" == git+https://* ]] && [ "${lock_sha}" = "${remote_sha}" ]; then
    has_https_match=1
  fi

  if [ "${has_https_match}" -eq 1 ] && [ "${dist_ok}" = "1" ]; then
    ok "@kurotv/common già allineato a ${BOLD}${remote_sha:0:12}${NC} (git+https://, dist/ presente)."
    return 0
  fi

  local allow_git_flag=""
  allow_git_flag="$(detect_npm_allow_git_args || true)"
  local npm_install_args=(--no-audit --no-fund)
  if [ -n "${allow_git_flag}" ]; then
    npm_install_args=("${allow_git_flag}" "${npm_install_args[@]}")
  fi

  log "Aggiornamento @kurotv/common (${lock_sha:-assente} → ${remote_sha:0:12})..."
  npm install "${npm_install_args[@]}" "${spec}"

  local post_resolved=""
  local post_sha=""
  local post_dist_ok="0"
  IFS=$'\t' read -r post_resolved post_sha post_dist_ok <<< "$(read_common_lock_state)"

  if [ "${post_sha}" != "${remote_sha}" ] || [[ "${post_resolved}" != git+https://* ]] || [ "${post_dist_ok}" != "1" ]; then
    warn "Cache npm ha restituito SHA '${post_sha:-vuoto}' (atteso '${remote_sha:0:12}'); forzo installazione su SHA esatto..."
    npm install "${npm_install_args[@]}" "git+${repo_url}#${remote_sha}"
    restore_common_symbolic_spec "${spec}"
    IFS=$'\t' read -r post_resolved post_sha post_dist_ok <<< "$(read_common_lock_state)"
  fi

  if [[ "${post_resolved}" != git+https://* ]] || [[ "${post_resolved}" == git+ssh://* ]]; then
    err "Verifica post-install fallita: resolved '${post_resolved:-vuoto}' non usa git+https://."
    exit 1
  fi

  if [ "${post_sha}" != "${remote_sha}" ]; then
    err "Verifica post-install fallita: SHA lockfile '${post_sha:-vuoto}' != SHA remoto '${remote_sha}'."
    exit 1
  fi

  if [ "${post_dist_ok}" != "1" ]; then
    err "Verifica post-install fallita: mancano node_modules/@kurotv/common/dist/{themes,sync}/index.js."
    exit 1
  fi

  ok "@kurotv/common aggiornato e verificato su ${BOLD}${remote_sha:0:12}${NC}."

  if [ "${lock_sha}" != "${remote_sha}" ]; then
    log "Esecuzione fail-fast gate post-update (typecheck + test + build)..."
    npm run typecheck && npm test && npm run build
    ok "Fail-fast gate post-update @kurotv/common superato."
  fi
}

main() {
  SKIP_BUILD=0
  SKIP_CHECKS=0
  SKIP_COMMON_UPDATE=0
  LINUX_ONLY=0
  WINDOWS_ONLY=0
  CI_MODE=0
  AUTO_YES=0
  CLI_VERSION=""

  while [ $# -gt 0 ]; do
    case "$1" in
      --skip-build|--no-build)
        SKIP_BUILD=1
        shift
        ;;
      --skip-checks)
        SKIP_CHECKS=1
        shift
        ;;
      --skip-common-update)
        SKIP_COMMON_UPDATE=1
        shift
        ;;
      --linux-only)
        LINUX_ONLY=1
        shift
        ;;
      --windows-only)
        WINDOWS_ONLY=1
        shift
        ;;
      --ci)
        CI_MODE=1
        SKIP_BUILD=1
        shift
        ;;
      -y|--yes)
        AUTO_YES=1
        shift
        ;;
      -v|--version)
        CLI_VERSION="$2"
        shift 2
        ;;
      --version=*)
        CLI_VERSION="${1#*=}"
        shift
        ;;
      -h|--help)
        banner
        echo "Uso: ./build-release.sh [opzioni] [versione]"
        echo "     oppure ./scripts/build-release.sh [opzioni] [versione]"
        echo ""
        echo "Opzioni:"
        echo "  -v, --version <ver>   Specifica direttamente la nuova versione SemVer (es. 1.2.0)"
        echo "  --linux-only          Compila/raccoglie solo artefatti Linux"
        echo "  --windows-only        Compila/raccoglie solo artefatti Windows"
        echo "  --skip-build          Salta la compilazione Tauri e usa gli artefatti esistenti in target/release/bundle o release-artifacts/"
        echo "  --skip-checks         Salta typecheck, test e cargo check pre-build"
        echo "  --skip-common-update  Salta la sincronizzazione automatica di @kurotv/common (KuroTV_C#main)"
        echo "  --ci                  Modalità CI: bump, changelog, tag & push per delegare la build a GitHub Actions"
        echo "  -y, --yes             Accetta automaticamente i prompt di pubblicazione"
        echo "  -h, --help            Mostra questa guida ed esce"
        echo ""
        echo "Variabili env opzionali per @kurotv/common:"
        echo "  KUROTV_COMMON_REPO_URL  URL Git HTTPS (default: https://github.com/G4s01/KuroTV_C.git)"
        echo "  KUROTV_COMMON_BRANCH    Branch target (default: main)"
        echo "  KUROTV_COMMON_SPEC      Spec simbolico npm (default: git+\${REPO_URL}#\${BRANCH})"
        echo ""
        echo "Artefatti precompilati opzionali (es. da runner Windows):"
        echo "  Posiziona eventuali installer/updater Windows in release-artifacts/windows/"
        echo "  e artefatti Linux in release-artifacts/linux/ prima di eseguire con --skip-build."
        exit 0
        ;;
      *)
        if [[ "$1" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+ ]]; then
          CLI_VERSION="$1"
        fi
        shift
        ;;
    esac
  done

  banner

  # ── 1. Prerequisiti ────────────────────────────────────────────────────────
  step "Prerequisiti"

  MISSING_PREREQS=0
  check_cmd "git" "Necessario per versioning e tag"
  check_cmd "node" "Node.js runtime"
  check_cmd "npm" "Node Package Manager"
  check_cmd "gh" "GitHub CLI (per pubblicare le GitHub Releases)"
  check_cmd "sha256sum" "Calcolo integrità SHA-256"

  if [ "${SKIP_BUILD}" -eq 0 ]; then
    check_cmd "cargo" "Rust Cargo toolchain"
    check_cmd "rustc" "Rust compiler"
  fi

  if [ ! -f "${ROOT_DIR}/package.json" ] || [ ! -d "${ROOT_DIR}/src-tauri" ]; then
    err "App Tauri non ancora inizializzata (mancano package.json e/o src-tauri/)."
    err "Completa prima le fasi iniziali di PLAN.md prima di eseguire build-release.sh."
    exit 1
  fi

  TAURI_CMD=""
  if cargo tauri --version &> /dev/null; then
    TAURI_CMD="cargo tauri"
    ok "Tauri CLI (cargo tauri)"
  elif npx --no-install tauri --version &> /dev/null; then
    TAURI_CMD="npx tauri"
    ok "Tauri CLI (npx tauri)"
  elif [ "${SKIP_BUILD}" -eq 0 ]; then
    err "Tauri CLI non trovata (installa @tauri-apps/cli o cargo install tauri-cli)."
    MISSING_PREREQS=1
  fi

  if [ "$MISSING_PREREQS" -ne 0 ]; then
    err "Prerequisiti mancanti. Risolvi le dipendenze sopra indicate e riprova."
    exit 1
  fi

  if ! gh auth status &> /dev/null; then
    warn "GitHub CLI non autenticato. Esegui ${BOLD}gh auth login${NC} prima di pubblicare."
  fi

  # ── 2. Variabili d'ambiente ────────────────────────────────────────────────
  step "Ambiente"

  if [ -f "${ROOT_DIR}/.env.local" ]; then
    log "Caricamento credenziali da .env.local"
    set -a
    # shellcheck source=/dev/null
    source "${ROOT_DIR}/.env.local"
    set +a
  elif [ -f "${ROOT_DIR}/.env" ]; then
    log "Caricamento credenziali da .env"
    set -a
    # shellcheck source=/dev/null
    source "${ROOT_DIR}/.env"
    set +a
  else
    warn "Nessun file .env.local o .env trovato."
  fi

  R2_PRIVATE_BUCKET_NAME="${R2_PRIVATE_BUCKET_NAME:-kuro-tv}"
  OTA_WORKER_URL="${OTA_WORKER_URL:-https://kuro-tv.g4s01.workers.dev}"

  if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ] && [ -z "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" ] && [ -f "${ROOT_DIR}/credentials/kurotv-desktop.key" ]; then
    export TAURI_SIGNING_PRIVATE_KEY_PATH="${ROOT_DIR}/credentials/kurotv-desktop.key"
  elif [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ] && [ -f "${TAURI_SIGNING_PRIVATE_KEY}" ]; then
    export TAURI_SIGNING_PRIVATE_KEY_PATH="${TAURI_SIGNING_PRIVATE_KEY}"
    unset TAURI_SIGNING_PRIVATE_KEY
  fi

  if [ -z "${TAURI_SIGNING_PUBLIC_KEY:-}" ]; then
    if [ -n "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" ] && [ -f "${TAURI_SIGNING_PRIVATE_KEY_PATH}.pub" ]; then
      TAURI_SIGNING_PUBLIC_KEY="$(cat "${TAURI_SIGNING_PRIVATE_KEY_PATH}.pub")"
    elif [ -f "${ROOT_DIR}/credentials/kurotv-desktop.key.pub" ]; then
      TAURI_SIGNING_PUBLIC_KEY="$(cat "${ROOT_DIR}/credentials/kurotv-desktop.key.pub")"
    fi
  elif [ -f "${TAURI_SIGNING_PUBLIC_KEY}" ]; then
    TAURI_SIGNING_PUBLIC_KEY="$(cat "${TAURI_SIGNING_PUBLIC_KEY}")"
  fi
  TAURI_SIGNING_PUBLIC_KEY="$(printf '%s' "${TAURI_SIGNING_PUBLIC_KEY:-}" | tr -d '\r\n')"
  if [ -n "${TAURI_SIGNING_PUBLIC_KEY}" ]; then
    export TAURI_SIGNING_PUBLIC_KEY
  fi

  HAS_SIGNING_PRIVATE_KEY=0
  if [ -n "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" ] && [ -f "${TAURI_SIGNING_PRIVATE_KEY_PATH}" ]; then
    HAS_SIGNING_PRIVATE_KEY=1
    log "Chiave Minisign rilevata (file): ${TAURI_SIGNING_PRIVATE_KEY_PATH}"
  elif [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
    HAS_SIGNING_PRIVATE_KEY=1
    log "Chiave Minisign rilevata da variabile d'ambiente TAURI_SIGNING_PRIVATE_KEY."
  elif [ "${SKIP_BUILD}" -eq 0 ]; then
    warn "TAURI_SIGNING_PRIVATE_KEY non trovata: build senza firma updater (createUpdaterArtifacts=false)."
  fi

  if [ "${HAS_SIGNING_PRIVATE_KEY}" -eq 1 ]; then
    if [ -z "${TAURI_SIGNING_PUBLIC_KEY:-}" ] && [ "${SKIP_BUILD}" -eq 0 ]; then
      err "TAURI_SIGNING_PUBLIC_KEY mancante: necessaria per generare firme e manifest updater."
      exit 1
    fi
    if [ "${AUTO_YES}" -eq 1 ] || [ "${CI_MODE}" -eq 1 ]; then
      export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
    fi
  fi

  log "Bucket R2:  ${BOLD}${R2_PRIVATE_BUCKET_NAME}${NC}"
  log "Worker URL: ${BOLD}${OTA_WORKER_URL}${NC}"

  KUROTV_COMMON_REPO_URL="${KUROTV_COMMON_REPO_URL:-https://github.com/G4s01/KuroTV_C.git}"
  KUROTV_COMMON_BRANCH="${KUROTV_COMMON_BRANCH:-main}"
  KUROTV_COMMON_SPEC="${KUROTV_COMMON_SPEC:-git+${KUROTV_COMMON_REPO_URL}#${KUROTV_COMMON_BRANCH}}"

  # Ensure Desktop Vite builds embed the OTA token matching kuro-tv Worker resolution order:
  # KURO-TV_SECRET_TOKEN -> KURO_TV_SECRET_TOKEN -> OTA_SECRET_TOKEN
  RESOLVED_OTA_TOKEN="${VITE_OTA_TOKEN:-${VITE_KURO_TV_SECRET_TOKEN:-}}"
  if [ -z "${RESOLVED_OTA_TOKEN}" ]; then
    RESOLVED_OTA_TOKEN="$(node -p '(process.env["KURO-TV_SECRET_TOKEN"] || process.env.KURO_TV_SECRET_TOKEN || process.env.OTA_SECRET_TOKEN || "").trim()' 2>/dev/null || true)"
  fi
  if [ -n "${RESOLVED_OTA_TOKEN}" ]; then
    export VITE_OTA_TOKEN="${VITE_OTA_TOKEN:-${RESOLVED_OTA_TOKEN}}"
    export VITE_KURO_TV_SECRET_TOKEN="${VITE_KURO_TV_SECRET_TOKEN:-${RESOLVED_OTA_TOKEN}}"
    log "Token OTA configurato per la build Desktop (valore nascosto)."
  elif [ "${SKIP_BUILD}" -eq 0 ]; then
    warn "Nessun token OTA rilevato (VITE_OTA_TOKEN / VITE_KURO_TV_SECRET_TOKEN / KURO-TV_SECRET_TOKEN / KURO_TV_SECRET_TOKEN / OTA_SECRET_TOKEN): il client potrebbe ricevere 401 dal Worker kuro-tv."
  fi

  # ── 3. Aggiornamento @kurotv/common (KuroTV_C) ─────────────────────────────
  step "Sincronizzazione @kurotv/common"

  if [ "${SKIP_COMMON_UPDATE}" -eq 1 ]; then
    warn "Aggiornamento @kurotv/common saltato (--skip-common-update)."
  elif [ "${SKIP_BUILD}" -eq 1 ] && [ "${CI_MODE}" -eq 0 ]; then
    log "Aggiornamento @kurotv/common saltato (--skip-build riutilizza artefatti esistenti)."
  else
    sync_kurotv_common "${KUROTV_COMMON_REPO_URL}" "${KUROTV_COMMON_BRANCH}" "${KUROTV_COMMON_SPEC}"
  fi

  # ── 4. Versioning SemVer ───────────────────────────────────────────────────
  step "Versioning"

  CURRENT_VERSION=$(node -p '
    const fs = require("fs");
    try {
      const pkg = JSON.parse(fs.readFileSync("./package.json", "utf8"));
      if (pkg.version) { console.log(pkg.version); process.exit(0); }
    } catch {}
    try {
      const tauri = JSON.parse(fs.readFileSync("./src-tauri/tauri.conf.json", "utf8"));
      if (tauri.version) { console.log(tauri.version); process.exit(0); }
    } catch {}
    console.log("0.1.0");
  ')

  log "Versione corrente: ${BOLD}v${CURRENT_VERSION}${NC}"

  SEMVER_PARTS=$(node -e '
    const v = (process.argv[1] || "0.1.0").replace(/^[vV]/, "");
    const [main] = v.split("-");
    const [maj, min, pat] = (main || "0.1.0").split(".").map(n => parseInt(n, 10) || 0);
    console.log([maj, min, pat].join(" "));
  ' "${CURRENT_VERSION}")
  read -r MAJOR MINOR PATCH <<< "${SEMVER_PARTS}"

  NEXT_PATCH="${MAJOR}.${MINOR}.$((PATCH + 1))"
  NEXT_MINOR="${MAJOR}.$((MINOR + 1)).0"
  NEXT_MAJOR="$((MAJOR + 1)).0.0"

  echo ""
  echo -e "   ${BOLD}Seleziona la nuova versione:${NC}"
  echo "     0) Mantieni v${CURRENT_VERSION}"
  echo "     1) +0.0.1   → v${NEXT_PATCH} [Default]"
  echo "     2) +0.1.0   → v${NEXT_MINOR}"
  echo "     3) +1.0.0   → v${NEXT_MAJOR}"
  echo "     Oppure digita versione SemVer manuale (es. 1.2.0)"
  echo ""

  NEW_VERSION=""
  while true; do
    if [ -n "${CLI_VERSION:-}" ]; then
      VERSION_INPUT="${CLI_VERSION}"
      CLI_VERSION=""
    elif [ "${AUTO_YES}" -eq 1 ]; then
      VERSION_INPUT="1"
    else
      read -rp "   Scelta [INVIO=1 / 0 / 2 / 3 / manuale]: " VERSION_INPUT || true
    fi
    VERSION_INPUT="$(echo -e "${VERSION_INPUT:-}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"

    if [ -z "${VERSION_INPUT}" ] || [ "${VERSION_INPUT}" = "1" ]; then
      NEW_VERSION="${NEXT_PATCH}"
      break
    elif [ "${VERSION_INPUT}" = "0" ]; then
      NEW_VERSION="${CURRENT_VERSION}"
      break
    elif [ "${VERSION_INPUT}" = "2" ]; then
      NEW_VERSION="${NEXT_MINOR}"
      break
    elif [ "${VERSION_INPUT}" = "3" ]; then
      NEW_VERSION="${NEXT_MAJOR}"
      break
    else
      RAW_MANUAL="${VERSION_INPUT#v}"
      if [[ "${RAW_MANUAL}" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
        NEW_VERSION="${RAW_MANUAL}"
        break
      else
        err "Versione '${VERSION_INPUT}' non valida. Formato atteso: X.Y.Z"
      fi
    fi
  done

  ok "Release target: ${BOLD}v${NEW_VERSION}${NC}"

  # ── 4. Note di rilascio & Changelog ────────────────────────────────────────
  step "Note di rilascio"

  LAST_TAG=$(git describe --tags --abbrev=0 2>/dev/null || echo "")
  if [ -n "${LAST_TAG}" ]; then
    RECENT_COMMITS=$(git log "${LAST_TAG}"..HEAD --pretty=format:"- %s" 2>/dev/null || echo "")
  else
    RECENT_COMMITS=$(git log -n 10 --pretty=format:"- %s" 2>/dev/null || echo "")
  fi
  [ -z "${RECENT_COMMITS}" ] && RECENT_COMMITS="- Aggiornamento e miglioramenti per KuroTV Desktop."

  RELEASE_DATE=$(date "+%Y-%m-%d")
  ISO_DATE=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

  TMP_NOTES=$(mktemp)
  TMP_UPDATER_CONFIG=""
  trap 'rm -f "${TMP_NOTES:-}" "${TMP_UPDATER_CONFIG:-}"' EXIT

  PREV_CHANGELOG_BODY=""
  PREV_CHANGELOG_BODY=$(node -e '
    const fs = require("fs");
    const stripLeadingHeader = (raw) => {
      const lines = raw.split(/\r?\n/);
      while (lines.length > 0 && (lines[0].trim() === "" || lines[0].trim().startsWith("## ["))) {
        lines.shift();
      }
      return lines.join("\n").trim();
    };
    try {
      const tsContent = fs.readFileSync(process.argv[1], "utf8");
      const match = tsContent.match(/releaseNotes:\s*("(?:[^"\\]|\\.)*")/);
      if (match) {
        const body = stripLeadingHeader(JSON.parse(match[1]));
        if (body.length > 0) {
          process.stdout.write(body);
          process.exit(0);
        }
      }
    } catch {}
    try {
      const mdContent = fs.readFileSync(process.argv[2], "utf8");
      const curVer = (process.argv[3] || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (curVer) {
        const re = new RegExp("(?:^|\\n)(##\\s+\\[" + curVer + "\\][^\\n]*[\\s\\S]*?)(?=\\n##\\s+\\[|$)");
        const m = mdContent.match(re);
        if (m) {
          const body = stripLeadingHeader(m[1]);
          if (body.length > 0) process.stdout.write(body);
        }
      }
    } catch {}
  ' "${ROOT_DIR}/src/constants/changelog.ts" "${ROOT_DIR}/CHANGELOG.md" "${CURRENT_VERSION}" 2>/dev/null || echo "")

  PREV_HAS_BODY=0
  [ -n "${PREV_CHANGELOG_BODY}" ] && PREV_HAS_BODY=1

  if [ "${AUTO_YES}" -eq 1 ]; then
    NOTES_TRIMMED=""
  else
    echo -e "   ${BOLD}Opzioni:${NC}"
    if [ "${PREV_HAS_BODY}" -eq 1 ]; then
      echo "     [INVIO]  Mantieni changelog precedente con header aggiornato (## [${NEW_VERSION}] - ${RELEASE_DATE})"
      echo "     'n'      Apri editor con changelog precedente da modificare"
    else
      echo "     [INVIO]  Usa commit recenti con header (## [${NEW_VERSION}] - ${RELEASE_DATE})"
      echo "     'n'      Apri editor per scrivere le note di rilascio"
    fi
    echo "     <testo>  Inserisci direttamente le note"
    echo ""
    read -rp "   Note di rilascio [INVIO / n / testo]: " NOTES_INPUT || true
    NOTES_TRIMMED="$(echo -e "${NOTES_INPUT:-}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
  fi

  if [ -z "${NOTES_TRIMMED}" ]; then
    if [ "${PREV_HAS_BODY}" -eq 1 ]; then
      cat <<EOF > "${TMP_NOTES}"
## [${NEW_VERSION}] - ${RELEASE_DATE}

${PREV_CHANGELOG_BODY}
EOF
    else
      cat <<EOF > "${TMP_NOTES}"
## [${NEW_VERSION}] - ${RELEASE_DATE}

${RECENT_COMMITS}
EOF
    fi
  elif [ "${NOTES_TRIMMED}" = "n" ] || [ "${NOTES_TRIMMED}" = "N" ]; then
    if [ "${PREV_HAS_BODY}" -eq 1 ]; then
      cat <<EOF > "${TMP_NOTES}"
## [${NEW_VERSION}] - ${RELEASE_DATE}

${PREV_CHANGELOG_BODY}
EOF
    else
      cat <<EOF > "${TMP_NOTES}"
## [${NEW_VERSION}] - ${RELEASE_DATE}

${RECENT_COMMITS}

### Dettagli Tecnici
- Client desktop Rust + Tauri v2 (Windows & Linux)
- Interfaccia OLED Tablet-Style con Left Navigation Rail e Master-Detail
- Sincronizzazione KuroSync, MyAnimeList OAuth 2.0 PKCE e AniSkip
EOF
    fi
    EDITOR_TO_USE="${EDITOR:-nano}"
    ! command -v "${EDITOR_TO_USE}" &> /dev/null && EDITOR_TO_USE="vi"
    "${EDITOR_TO_USE}" "${TMP_NOTES}"
  else
    cat <<EOF > "${TMP_NOTES}"
## [${NEW_VERSION}] - ${RELEASE_DATE}

${NOTES_INPUT}
EOF
  fi

  # Aggiorna CHANGELOG.md
  CHANGELOG_FILE="${ROOT_DIR}/CHANGELOG.md"
  if [ ! -f "${CHANGELOG_FILE}" ]; then
    cat <<EOF > "${CHANGELOG_FILE}"
# Changelog

Tutte le modifiche degne di nota a questo progetto saranno documentate in questo file.

Il formato è basato su [Keep a Changelog](https://keepachangelog.com/it/1.0.0/)
e questo progetto aderisce al [Semantic Versioning](https://semver.org/lang/it/).
EOF
  fi

  node -e '
    const fs = require("fs");
    const changelogPath = process.argv[1];
    const notes = fs.readFileSync(process.argv[2], "utf8").trim();
    const newVersion = process.argv[3];
    let content = fs.readFileSync(changelogPath, "utf8");
    const versionEscaped = newVersion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const versionRegex = new RegExp("(?:^|\\n)##\\s+\\[" + versionEscaped + "\\](?:[\\s\\S]*?)(?=\\n##\\s+\\[|$)");
    if (versionRegex.test(content)) {
      content = content.replace(versionRegex, "\n\n" + notes + "\n");
    } else {
      const match = content.match(/\n##\s+\[/);
      if (match && typeof match.index === "number") {
        content = content.slice(0, match.index) + "\n\n" + notes + "\n\n" + content.slice(match.index + 1);
      } else {
        content = content.trimEnd() + "\n\n" + notes + "\n";
      }
    }
    content = content.replace(/\n{3,}/g, "\n\n").trim() + "\n";
    fs.writeFileSync(changelogPath, content);
  ' "${CHANGELOG_FILE}" "${TMP_NOTES}" "${NEW_VERSION}"
  ok "CHANGELOG.md aggiornato."

  # Aggiorna src/constants/changelog.ts
  mkdir -p "${ROOT_DIR}/src/constants"
  CHANGELOG_TS="${ROOT_DIR}/src/constants/changelog.ts"
  node -e '
    const fs = require("fs");
    const changelogTsPath = process.argv[1];
    const notes = fs.readFileSync(process.argv[2], "utf8").trim();
    const newVersion = process.argv[3];
    const releaseDate = process.argv[4];
    const highlights = [];
    for (const line of notes.split("\n")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        highlights.push(trimmed.slice(2).trim());
      }
    }
    if (highlights.length === 0) {
      highlights.push("RELEASE UFFICIALE V" + newVersion);
    }
    const content = `/**
 * KuroTV Desktop (KuroTV_D) — Changelog & Release Notes Constants
 * Aggiornato automaticamente da build-release.sh durante il rilascio.
 */

export interface ChangelogEntry {
  version: string;
  releaseDate: string;
  title: string;
  highlights: string[];
  releaseNotes?: string;
}

export const CURRENT_CHANGELOG: ChangelogEntry = {
  version: ${JSON.stringify(newVersion)},
  releaseDate: ${JSON.stringify(releaseDate)},
  title: "RELEASE UFFICIALE KUROTV DESKTOP",
  highlights: ${JSON.stringify(highlights, null, 2)},
  releaseNotes: ${JSON.stringify(notes)},
};

export function formatChangelog(entry: ChangelogEntry): string {
  if (entry.releaseNotes && entry.releaseNotes.trim().length > 0) {
    const raw = entry.releaseNotes.trim();
    const nonHeaderLines = raw.split("\\n").filter((l) => l.trim().length > 0 && !l.trim().startsWith("## ["));
    if (nonHeaderLines.length > 0) {
      return raw.toUpperCase();
    }
  }
  const lines: string[] = [
    \`=== \${entry.title} (V\${entry.version}) ===\`,
    \`DATA DI RILASCIO: \${entry.releaseDate}\`,
    "",
    ...entry.highlights.map((h, i) => \`\${i + 1}. \${h}\`),
  ];
  return lines.join("\\n");
}
`;
    fs.writeFileSync(changelogTsPath, content);
  ' "${CHANGELOG_TS}" "${TMP_NOTES}" "${NEW_VERSION}" "${RELEASE_DATE}"
  ok "src/constants/changelog.ts aggiornato."

  # ── 5. Version Bump ────────────────────────────────────────────────────────
  step "Version Bump"

  node -e '
    const fs = require("fs");
    const [p, v] = process.argv.slice(1);
    const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
    pkg.version = v;
    fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
  ' "${ROOT_DIR}/package.json" "${NEW_VERSION}"

  if [ -f "${ROOT_DIR}/package-lock.json" ]; then
    node -e '
      const fs = require("fs");
      const [p, v] = process.argv.slice(1);
      const lock = JSON.parse(fs.readFileSync(p, "utf8"));
      lock.version = v;
      if (lock.packages && lock.packages[""]) lock.packages[""].version = v;
      fs.writeFileSync(p, JSON.stringify(lock, null, 2) + "\n");
    ' "${ROOT_DIR}/package-lock.json" "${NEW_VERSION}"
  fi

  if [ -f "${ROOT_DIR}/src-tauri/tauri.conf.json" ]; then
    node -e '
      const fs = require("fs");
      const [p, v] = process.argv.slice(1);
      const conf = JSON.parse(fs.readFileSync(p, "utf8"));
      conf.version = v;
      fs.writeFileSync(p, JSON.stringify(conf, null, 2) + "\n");
    ' "${ROOT_DIR}/src-tauri/tauri.conf.json" "${NEW_VERSION}"
  fi

  update_cargo_version "${ROOT_DIR}/src-tauri/Cargo.toml" "${NEW_VERSION}"
  ok "v${NEW_VERSION} allineata su package.json, tauri.conf.json e Cargo.toml."

  # ── 6. Verifiche Pre-Build ─────────────────────────────────────────────────
  if [ "${SKIP_CHECKS}" -eq 0 ] && [ "${SKIP_BUILD}" -eq 0 ]; then
    step "Verifiche Pre-Build"
    if npm run | grep -q "typecheck"; then
      log "Esecuzione npm run typecheck..."
      npm run typecheck
      ok "TypeScript typecheck superato."
    fi
    if npm run | grep -q "test"; then
      log "Esecuzione npm test..."
      npm test
      ok "Test suite frontend/SDK superata."
    fi
    if [ -f "${ROOT_DIR}/src-tauri/Cargo.toml" ]; then
      log "Esecuzione cargo check & cargo test..."
      cargo test --manifest-path "${ROOT_DIR}/src-tauri/Cargo.toml"
      ok "Test Rust superati."
    fi
  fi

  # ── 7. Compilazione Tauri v2 (Linux & Windows) ─────────────────────────────
  if [ "${CI_MODE}" -eq 1 ]; then
    step "Modalità CI (--ci)"
    log "Compilazione, generazione manifest e upload release delegati a GitHub Actions (.github/workflows/release.yml)."
  else
  step "Compilazione & Raccolta Artefatti Desktop"

  BUNDLE_DIR="${ROOT_DIR}/src-tauri/target/release/bundle"
  CUSTOM_ART_DIR="${ROOT_DIR}/release-artifacts"
  OTA_DIR="${ROOT_DIR}/dist/ota"
  mkdir -p "${OTA_DIR}" "${CUSTOM_ART_DIR}/linux" "${CUSTOM_ART_DIR}/windows"

  if [ "${SKIP_BUILD}" -eq 0 ]; then
    TAURI_BUILD_ARGS=()
    if [ "${AUTO_YES}" -eq 1 ] || [ "${CI_MODE}" -eq 1 ]; then
      TAURI_BUILD_ARGS+=(--ci)
    fi
    if [ "${HAS_SIGNING_PRIVATE_KEY}" -eq 1 ] && [ -n "${TAURI_SIGNING_PUBLIC_KEY:-}" ]; then
      TMP_UPDATER_CONFIG=$(mktemp --suffix=.json)
      node -e '
        const fs = require("fs");
        const updater = { pubkey: process.argv[2] };
        const ep = (process.argv[3] || "").trim();
        if (ep) updater.endpoints = [ep];
        fs.writeFileSync(process.argv[1], JSON.stringify({ plugins: { updater } }));
      ' "${TMP_UPDATER_CONFIG}" "${TAURI_SIGNING_PUBLIC_KEY}" "${VITE_UPDATE_MANIFEST_URL:-${OTA_WORKER_URL%/}/desktop/latest.json}"
      TAURI_BUILD_ARGS+=(--config "${TMP_UPDATER_CONFIG}")
    else
      TAURI_BUILD_ARGS+=(--config '{"bundle":{"createUpdaterArtifacts":false}}')
    fi

    if [ "${WINDOWS_ONLY}" -eq 0 ]; then
      log "Compilazione Linux Tauri v2 (${TAURI_CMD} build)..."
      ${TAURI_CMD} build "${TAURI_BUILD_ARGS[@]}"
      ok "Build Linux completata."
    fi

    if [ "${LINUX_ONLY}" -eq 0 ]; then
      RUST_SYSROOT=$(rustc --print sysroot 2>/dev/null || true)
      HAS_WIN_TARGET=0
      if command -v rustup &>/dev/null && rustup target list --installed 2>/dev/null | grep -qx "x86_64-pc-windows-msvc"; then
        HAS_WIN_TARGET=1
      elif [ -n "${RUST_SYSROOT}" ] && [ -d "${RUST_SYSROOT}/lib/rustlib/x86_64-pc-windows-msvc" ]; then
        HAS_WIN_TARGET=1
      fi

      if command -v cargo-xwin &>/dev/null && command -v makensis &>/dev/null && [ "${HAS_WIN_TARGET}" -eq 1 ]; then
        HOST_UNAME="$(uname -s 2>/dev/null || echo Linux)"
        WIN_BUNDLES="nsis"
        WIN_EXTRA_ARGS=()
        NSIS_STUBS_DIR="${NSISDIR:-/usr/share/nsis}/Stubs"
        if [[ ! "${HOST_UNAME}" =~ ^(MINGW|MSYS|CYGWIN) ]] && [ ! -f "${NSIS_STUBS_DIR}/zlib-x86-unicode" ] && [ -f "${NSIS_STUBS_DIR}/zlib-amd64-unicode" ]; then
          warn "Stub NSIS x86-unicode assenti (${NSIS_STUBS_DIR}): uso installerTarget=amd64-unicode."
          WIN_EXTRA_ARGS=(--config '{"bundle":{"windows":{"nsis":{"installerTarget":"amd64-unicode"}}}}')
        fi
        log "Cross-compilazione Windows x86_64 via cargo-xwin (--bundles ${WIN_BUNDLES})..."
        ${TAURI_CMD} build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles "${WIN_BUNDLES}" "${TAURI_BUILD_ARGS[@]}" "${WIN_EXTRA_ARGS[@]}"
        ok "Cross-compilazione Windows completata."
      else
        if [ "${HAS_WIN_TARGET}" -eq 0 ]; then
          warn "Target Rust x86_64-pc-windows-msvc non installato (sysroot: ${RUST_SYSROOT:-n/d}): salto cross-compilazione Windows locale."
          warn "Su Arch Linux, installa rustup oppure delega la build Windows a GitHub Actions (--ci)."
        else
          warn "cargo-xwin / makensis non rilevati: salto cross-compilazione Windows locale."
        fi
        warn "Puoi compilare su runner Windows (GitHub Actions) o depositare i file in release-artifacts/windows/."
      fi
    fi
  else
    log "Compilazione saltata (--skip-build). Ricerca artefatti esistenti..."
  fi

  # Locate updater & installer artifacts (Linux & Windows)
  find_first_file() {
    local search_dirs=("$@")
    local pattern="${search_dirs[-1]}"
    unset 'search_dirs[-1]'
    for d in "${search_dirs[@]}"; do
      if [ -d "$d" ]; then
        local found
        found=$(find "$d" -maxdepth 4 -type f -not -path '*/tools/*' -name "${pattern}" 2>/dev/null | head -n 1 || true)
        if [ -n "${found}" ]; then
          echo "${found}"
          return 0
        fi
      fi
    done
    return 0
  }

  LINUX_SEARCH_DIRS=("${CUSTOM_ART_DIR}/linux" "${BUNDLE_DIR}/appimage" "${BUNDLE_DIR}/deb" "${BUNDLE_DIR}/rpm" "${BUNDLE_DIR}")
  WIN_SEARCH_DIRS=("${CUSTOM_ART_DIR}/windows" "${ROOT_DIR}/src-tauri/target/x86_64-pc-windows-msvc/release/bundle" "${BUNDLE_DIR}/nsis" "${BUNDLE_DIR}/msi")

  LINUX_UPDATER_BIN=$(find_first_file "${LINUX_SEARCH_DIRS[@]}" "*.AppImage.tar.gz")
  [ -z "${LINUX_UPDATER_BIN}" ] && LINUX_UPDATER_BIN=$(find_first_file "${LINUX_SEARCH_DIRS[@]}" "*.AppImage")
  LINUX_UPDATER_SIG=""
  [ -n "${LINUX_UPDATER_BIN}" ] && [ -f "${LINUX_UPDATER_BIN}.sig" ] && LINUX_UPDATER_SIG="${LINUX_UPDATER_BIN}.sig"
  LINUX_APPIMAGE=$(find_first_file "${LINUX_SEARCH_DIRS[@]}" "*.AppImage")
  LINUX_DEB=$(find_first_file "${LINUX_SEARCH_DIRS[@]}" "*.deb")
  LINUX_DEB_SIG=""
  [ -n "${LINUX_DEB}" ] && [ -f "${LINUX_DEB}.sig" ] && LINUX_DEB_SIG="${LINUX_DEB}.sig"
  LINUX_RPM=$(find_first_file "${LINUX_SEARCH_DIRS[@]}" "*.rpm")
  LINUX_RPM_SIG=""
  [ -n "${LINUX_RPM}" ] && [ -f "${LINUX_RPM}.sig" ] && LINUX_RPM_SIG="${LINUX_RPM}.sig"

  WIN_UPDATER_BIN=$(find_first_file "${WIN_SEARCH_DIRS[@]}" "*-setup.nsis.zip")
  [ -z "${WIN_UPDATER_BIN}" ] && WIN_UPDATER_BIN=$(find_first_file "${WIN_SEARCH_DIRS[@]}" "*-setup.exe")
  [ -z "${WIN_UPDATER_BIN}" ] && WIN_UPDATER_BIN=$(find_first_file "${WIN_SEARCH_DIRS[@]}" "*.msi")
  WIN_UPDATER_SIG=""
  [ -n "${WIN_UPDATER_BIN}" ] && [ -f "${WIN_UPDATER_BIN}.sig" ] && WIN_UPDATER_SIG="${WIN_UPDATER_BIN}.sig"
  WIN_EXE=$(find_first_file "${WIN_SEARCH_DIRS[@]}" "*-setup.exe")
  [ -z "${WIN_EXE}" ] && WIN_EXE=$(find_first_file "${WIN_SEARCH_DIRS[@]}" "*.exe")
  WIN_MSI=$(find_first_file "${WIN_SEARCH_DIRS[@]}" "*.msi")

  log "Linux AppImage: ${LINUX_APPIMAGE:-non trovato}"
  log "Linux .deb/.rpm: ${LINUX_DEB:-nessuno} / ${LINUX_RPM:-nessuno}"
  log "Linux Updater:  ${LINUX_UPDATER_BIN:-non trovato}"
  log "Windows EXE/MSI: ${WIN_EXE:-non trovato} / ${WIN_MSI:-non trovato}"
  log "Windows Updater: ${WIN_UPDATER_BIN:-non trovato}"

  # ── 8. Manifest OTA Cloudflare R2 (latest.json & manifest.json) ────────────
  step "Manifest Cloudflare R2 (/desktop)"

  # `tauri build` esegue `vite build`, che ricrea `dist/` eliminando cartelle create prima della build.
  mkdir -p "${OTA_DIR}"
  NOTES_RAW=$(cat "${TMP_NOTES}")
  LATEST_JSON_PATH="${OTA_DIR}/latest.json"
  MANIFEST_JSON_PATH="${OTA_DIR}/manifest.json"

  node -e '
    const fs = require("fs");
    const path = require("path");
    const crypto = require("crypto");
    const [
      latestOut,
      manifestOut,
      version,
      notes,
      isoDate,
      workerUrl,
      linuxUpdater,
      linuxSig,
      linuxAppImage,
      linuxDeb,
      linuxRpm,
      winUpdater,
      winSig,
      winExe,
      winMsi
    ] = process.argv.slice(1);

    const base = workerUrl.replace(/\/+$/, "");
    const sha256Of = (p) => {
      if (!p || !fs.existsSync(p)) return "";
      const hash = crypto.createHash("sha256");
      hash.update(fs.readFileSync(p));
      return hash.digest("hex");
    };
    const sizeOf = (p) => (p && fs.existsSync(p) ? fs.statSync(p).size : 0);
    const sigOf = (p) => (p && fs.existsSync(p) ? fs.readFileSync(p, "utf8").trim() : "");

    const platforms = {};
    const manifestPlatforms = {};

    if (linuxUpdater && fs.existsSync(linuxUpdater)) {
      const ext = linuxUpdater.endsWith(".tar.gz") ? ".AppImage.tar.gz" : ".AppImage";
      const targetName = `latest-linux-x86_64${ext}`;
      const sigStr = sigOf(linuxSig);
      platforms["linux-x86_64"] = {
        signature: sigStr,
        url: `${base}/desktop/${targetName}`
      };
      if (ext === ".AppImage") {
        platforms["linux-x86_64-appimage"] = {
          signature: sigStr,
          url: `${base}/desktop/${targetName}`
        };
      }
      if (linuxDeb && fs.existsSync(`${linuxDeb}.sig`)) {
        platforms["linux-x86_64-deb"] = {
          signature: sigOf(`${linuxDeb}.sig`),
          url: `${base}/desktop/latest-linux-x86_64.deb`
        };
      }
      if (linuxRpm && fs.existsSync(`${linuxRpm}.sig`)) {
        platforms["linux-x86_64-rpm"] = {
          signature: sigOf(`${linuxRpm}.sig`),
          url: `${base}/desktop/latest-linux-x86_64.rpm`
        };
      }
      manifestPlatforms["linux-x86_64"] = {
        url: `${base}/desktop/${targetName}`,
        signature: sigStr,
        sha256: sha256Of(linuxUpdater),
        size: sizeOf(linuxUpdater),
        installers: {
          appimage: linuxAppImage ? `${base}/desktop/latest-linux-x86_64.AppImage` : undefined,
          deb: linuxDeb ? `${base}/desktop/latest-linux-x86_64.deb` : undefined,
          rpm: linuxRpm ? `${base}/desktop/latest-linux-x86_64.rpm` : undefined
        }
      };
    }

    if (winUpdater && fs.existsSync(winUpdater)) {
      const ext = winUpdater.endsWith(".nsis.zip")
        ? ".nsis.zip"
        : winUpdater.endsWith(".msi")
          ? ".msi"
          : ".exe";
      const targetName = `latest-windows-x86_64${ext}`;
      const sigStr = sigOf(winSig);
      platforms["windows-x86_64"] = {
        signature: sigStr,
        url: `${base}/desktop/${targetName}`
      };
      if (ext === ".exe" && winExe && fs.existsSync(`${winExe}.sig`)) {
        platforms["windows-x86_64-nsis"] = {
          signature: sigOf(`${winExe}.sig`),
          url: `${base}/desktop/latest-windows-x86_64.exe`
        };
      }
      if (winMsi && fs.existsSync(`${winMsi}.sig`)) {
        platforms["windows-x86_64-msi"] = {
          signature: sigOf(`${winMsi}.sig`),
          url: `${base}/desktop/latest-windows-x86_64.msi`
        };
      }
      manifestPlatforms["windows-x86_64"] = {
        url: `${base}/desktop/${targetName}`,
        signature: sigStr,
        sha256: sha256Of(winUpdater),
        size: sizeOf(winUpdater),
        installers: {
          exe: winExe ? `${base}/desktop/latest-windows-x86_64.exe` : undefined,
          msi: winMsi ? `${base}/desktop/latest-windows-x86_64.msi` : undefined
        }
      };
    }

    const tauriUpdaterJson = {
      version,
      notes: notes.trim(),
      pub_date: isoDate,
      platforms
    };

    const kuroManifestJson = {
      version,
      releaseNotes: notes.trim(),
      publishedAt: isoDate,
      mandatory: false,
      platforms: manifestPlatforms
    };

    fs.mkdirSync(path.dirname(latestOut), { recursive: true });
    fs.mkdirSync(path.dirname(manifestOut), { recursive: true });
    fs.writeFileSync(latestOut, JSON.stringify(tauriUpdaterJson, null, 2) + "\n");
    fs.writeFileSync(manifestOut, JSON.stringify(kuroManifestJson, null, 2) + "\n");
  ' \
    "${LATEST_JSON_PATH}" "${MANIFEST_JSON_PATH}" "${NEW_VERSION}" "${NOTES_RAW}" "${ISO_DATE}" "${OTA_WORKER_URL}" \
    "${LINUX_UPDATER_BIN}" "${LINUX_UPDATER_SIG}" "${LINUX_APPIMAGE}" "${LINUX_DEB}" "${LINUX_RPM}" \
    "${WIN_UPDATER_BIN}" "${WIN_UPDATER_SIG}" "${WIN_EXE}" "${WIN_MSI}"

  ok "Generati ${LATEST_JSON_PATH} e ${MANIFEST_JSON_PATH}."
  fi # end CI_MODE -eq 0 (build + manifest)

  # ── 9. Git Commit & Tag ────────────────────────────────────────────────────
  step "Git Commit & Tag"

  git add -A
  if git diff --staged --quiet; then
    log "Nessuna modifica da committare."
  else
    git commit -m "chore(release): v${NEW_VERSION}"
    ok "Commit: chore(release): v${NEW_VERSION}"
  fi

  TAG_NAME="v${NEW_VERSION}"
  if git rev-parse "${TAG_NAME}" >/dev/null 2>&1; then
    git tag -f -a "${TAG_NAME}" -m "Release ${TAG_NAME}"
    ok "Tag ${TAG_NAME} aggiornato su HEAD."
  else
    git tag -a "${TAG_NAME}" -m "Release ${TAG_NAME}"
    ok "Tag ${TAG_NAME} creato."
  fi

  # ── 10. GitHub Release ─────────────────────────────────────────────────────
  step "GitHub Release"

  GH_CONFIRM="y"
  if [ "${AUTO_YES}" -eq 0 ]; then
    read -rp "   Pubblicare su GitHub? [Y/n]: " GH_CONFIRM || true
    GH_CONFIRM="${GH_CONFIRM:-y}"
  fi

  if [[ "${GH_CONFIRM}" =~ ^[Yy]$ ]]; then
    CURRENT_BRANCH=$(git branch --show-current 2>/dev/null || echo "main")
    [ -z "${CURRENT_BRANCH}" ] && CURRENT_BRANCH="main"

    git push origin "${CURRENT_BRANCH}" --progress
    git push origin "refs/tags/${TAG_NAME}:refs/tags/${TAG_NAME}" --force --progress

    if [ "${CI_MODE}" -eq 1 ]; then
      ok "Tag ${TAG_NAME} inviato a GitHub: GitHub Actions eseguirà build, release e sync R2."
    else
    if ! gh release view "${TAG_NAME}" &>/dev/null; then
      gh release create "${TAG_NAME}" --title "KuroTV Desktop ${TAG_NAME}" --notes-file "${TMP_NOTES}"
    else
      gh release edit "${TAG_NAME}" --title "KuroTV Desktop ${TAG_NAME}" --notes-file "${TMP_NOTES}"
    fi

    upload_gh_asset() {
      local src="$1"
      local name="$2"
      if [ -n "${src}" ] && [ -f "${src}" ]; then
        node "${SCRIPTS_DIR}/upload-github-release.mjs" "${TAG_NAME}" "${src}" "${name}"
      fi
    }

    # GitHub Releases: solo gli installer (niente .sig, latest.json o manifest.json)
    upload_gh_asset "${LINUX_APPIMAGE}" "KuroTV_D-v${NEW_VERSION}-linux-x86_64.AppImage"
    upload_gh_asset "${LINUX_DEB}" "KuroTV_D-v${NEW_VERSION}-linux-amd64.deb"
    upload_gh_asset "${LINUX_RPM}" "KuroTV_D-v${NEW_VERSION}-linux-x86_64.rpm"
    upload_gh_asset "${WIN_EXE}" "KuroTV_D-v${NEW_VERSION}-windows-x86_64-setup.exe"

    ok "GitHub Release ${TAG_NAME} sincronizzata."
    fi # end CI_MODE -eq 0 (local GitHub Release upload)
  else
    log "Pubblicazione GitHub ignorata."
  fi

  # ── 11. Cloudflare R2 OTA (/desktop) ───────────────────────────────────────
  if [ "${CI_MODE}" -eq 0 ]; then
    step "Cloudflare R2 OTA (/desktop)"

    R2_CONFIRM="y"
    if [ "${AUTO_YES}" -eq 0 ]; then
      read -rp "   Caricare OTA Desktop su Cloudflare R2 (${R2_PRIVATE_BUCKET_NAME}/desktop/)? [Y/n]: " R2_CONFIRM || true
      R2_CONFIRM="${R2_CONFIRM:-y}"
    fi

    if [[ "${R2_CONFIRM}" =~ ^[Yy]$ ]]; then
      upload_r2_file() {
        local key="$1"
        local file="$2"
        if [[ "${key}" != desktop/* ]] || [[ "${key}" == *".."* ]]; then
          err "Upload R2 bloccato: la chiave '${key}' non è confinata al prefisso 'desktop/'."
          exit 1
        fi
        if [ -n "${file}" ] && [ -f "${file}" ]; then
          node "${SCRIPTS_DIR}/upload-r2.mjs" "${R2_PRIVATE_BUCKET_NAME}" "${key}" "${file}" || {
            warn "Fallback Wrangler per ${key}..."
            npm --prefix "${ROOT_DIR}/workers/kuro-tv" exec -- wrangler r2 object put "${R2_PRIVATE_BUCKET_NAME}/${key}" --file="${file}" --remote
          }
        fi
      }

      # Cloudflare R2 (/desktop/): installer + latest.json + manifest.json (firme Minisign inline in latest.json)
      upload_r2_file "desktop/latest-linux-x86_64.AppImage" "${LINUX_APPIMAGE}"
      upload_r2_file "desktop/latest-linux-x86_64.deb" "${LINUX_DEB}"
      upload_r2_file "desktop/latest-linux-x86_64.rpm" "${LINUX_RPM}"
      upload_r2_file "desktop/latest-windows-x86_64.exe" "${WIN_EXE}"

      upload_r2_file "desktop/latest.json" "${LATEST_JSON_PATH}"
      upload_r2_file "desktop/manifest.json" "${MANIFEST_JSON_PATH}"

      if [ -f "${SCRIPTS_DIR}/clean-r2-old-versions.mjs" ]; then
        node "${SCRIPTS_DIR}/clean-r2-old-versions.mjs" --yes || true
      fi
      ok "Artefatti OTA caricati su ${R2_PRIVATE_BUCKET_NAME}/desktop/."
    else
      log "Upload R2 ignorato."
    fi
  fi

  # ── 12. Backup Cloud Sicuro ────────────────────────────────────────────────
  step "Backup Cloud"

  if [ "${AUTO_YES}" -eq 0 ]; then
    BACKUP_CONFIRM="n"
    read -rp "   Eseguire backup cifrato di chiavi Minisign e .env.local su R2 (desktop/secure-backups/)? [y/N]: " BACKUP_CONFIRM || true
    if [[ "${BACKUP_CONFIRM:-n}" =~ ^[Yy]$ ]]; then
      bash "${SCRIPTS_DIR}/backup-secrets-r2.sh"
    else
      log "Backup ignorato."
    fi
  fi

  echo ""
  echo -e "${GREEN}${BOLD}✓ Release KuroTV Desktop v${NEW_VERSION} completata!${NC}"
  echo -e "   ${BOLD}Updater JSON:${NC} ${OTA_WORKER_URL}/desktop/latest.json"
  echo -e "   ${BOLD}Manifest:${NC}     ${OTA_WORKER_URL}/desktop/manifest.json"
  echo ""
}

main "$@"
exit $?
