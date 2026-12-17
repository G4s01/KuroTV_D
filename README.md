<div align="center">

# 🖥️ KuroTV Desktop (KuroTV_D)

### _Client desktop multipiattaforma (Windows & Linux) per lo streaming anime, con architettura Rust + Tauri v2, UI Tablet-Style e nero assoluto OLED._

[![Rust](https://img.shields.io/badge/Rust-1.100%2B-000000?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?style=for-the-badge&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-23272F?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Platforms](https://img.shields.io/badge/Platform-Windows%20%26%20Linux-E50914?style=for-the-badge)](#)

<br />

**KuroTV Desktop (`KuroTV_D`)** è il client desktop open-source per **Windows** e **Linux** dell'ecosistema **KuroTV**. Costruito su **Rust + Tauri v2** con frontend **React 19 + Vite**, riproduce la piena parità funzionale di **KuroTV Mobile** adattata all'estetica **Tablet-Style** (Left Navigation Rail, Master-Detail e griglie estese), nero assoluto **OLED (`#000000`)** e sincronizzazione nativa **KuroSync**.

</div>

---

## 🌐 L'Ecosistema Kuro

Kuro è una suite coordinata per lo streaming anime su ogni schermo, senza dipendere da server centralizzati di terze parti:

| Progetto | Piattaforma | Focus & Caratteristiche | Repository |
| :--- | :--- | :--- | :--- |
| **📱 KuroTV_M** | **Android Phone & Tablet** | Touch-native 120 FPS, Live Scrubbing, capitoli YouTube, download SAF, AniSkip. | [**G4s01/KuroTV_M**](https://github.com/G4s01/KuroTV_M) |
| **📺 KuroTV_T** | **Android TV & Google TV** | Interfaccia leanback 100% D-Pad, navigazione spaziale fluida, ExoPlayer TV. | [**G4s01/KuroTV_T**](https://github.com/G4s01/KuroTV_T) |
| **⚡ KuroTV_S** | **Cloudflare Workers + D1 / Docker** | Backend serverless self-hosted, delta sync deterministico, profili, pairing TV. | [**G4s01/KuroTV_S**](https://github.com/G4s01/KuroTV_S) |
| **🖥️ KuroTV_D** | **Windows & Linux Desktop** | Rust + Tauri v2, UI Tablet-Style OLED, Proxy HTTP locale, OTA Minisign su R2. | [**G4s01/KuroTV_D**](https://github.com/G4s01/KuroTV_D) |

---

## ✨ Funzionalità Pianificate (Parità Totale con KuroTV_M)

### 🖥️ Esperienza Desktop in Stile Tablet
- **Left Navigation Rail (`76px`)**: barra laterale fissa stile tablet con selettore profilo KuroSync rapido, scorciatoia MyAnimeList e tab principali.
- **Scheda Anime Master-Detail**: colonna sinistra con locandina, metadati e azioni rapide; colonna destra con trama, server ed elenco/griglia episodi adattiva.
- **Ergonomia Desktop**: navigazione mouse + scorciatoie da tastiera (ricerca rapida, controlli player, fullscreen `F`, seek `←/→`, mute `M`) e conservazione stato di ricerca al ritorno dai dettagli.

### 🎬 Video Player Desktop & Proxy HTTP Rust
- **Motore Ibrido**: HTML5 `<video>` + `hls.js` alimentato da un **Proxy HTTP locale in Rust** (`127.0.0.1`) che inietta `Referer`, `Cookie` e `User-Agent` bypassando CORS e blocchi WebView, con **fallback opzionale a player esterni (`mpv` / `VLC`)**.
- **Timeline Capitoli YouTube & Live Scrubbing**: progress bar segmentata con colori dedicati per sigle, recap e post-credits, HUD temporale monospace con delta (`+02:45` / `-01:10`) e anteprima fotogrammi.
- **AniSkip & PiP Desktop**: skip manuale/automatico con durata configurabile (`5s`–`60s`/`∞`), passaggio automatico a `PROSSIMO` sulla ending e mini-finestra Picture-in-Picture *Always-on-Top*.

### 🔍 Catalogo, Ricerca Avanzata & Palinsesto
- **Scraper AnimeWorld Rust + TS**: client HTTP `reqwest` con `CookieJar` persistente lato Rust accoppiato ai parser `cheerio/slim`.
- **Home & Continua a Guardare (`IN PARI`)**: Hero Spotlight sincronizzato con i Raccomandati `#1`–`#8`, caroselli stagionali e promozione automatica ai nuovi episodi.
- **Ricerca Stile Google & Filtri**: cronologia con deduplicazione prefissi, 46 generi con logica `AND`, filtro Doppiati/Sottotitolati e palinsesto settimanale in tempo reale.

### 📥 Download Offline su Filesystem Locale
- **Coda Sequenziale FIFO in Rust**: download singolo thread ad alta velocità con validazione MP4/HLS anti-corruzione.
- **Cartella Personalizzabile**: selezione nativa della directory tramite OS file dialog e sezione dedicata `SCARICATI` (*Episodi Salvati* & *In Corso / In Coda*).

### ☁️ Sincronizzazione KuroSync & MyAnimeList (API v2)
- **KuroSync Nativo (`deviceType: 'desktop'`)**: delta sync incrementale per profilo con debounce playback 45–60s, dominanza tombstones, profilo switcher Netflix-style, connect manuale/link QR e autorizzazione Android TV via PIN a 6 cifre.
- **MyAnimeList OAuth 2.0 PKCE**: loopback HTTP locale in Rust + schema deep-link `kurotv://mal-callback`, 3 liste (*Watching*, *Plan to Watch*, *Completed*), diff `App → MAL`, auto-sync con soglia `1–24` episodi e isolamento per profilo.

### 🖤 Design System OLED & OTA Minisign
- **Nero Assoluto (`#000000`) & 5 Temi**: `OLED Puro` (`#E50914`), `Pikachu` (`#FAD61D`), `Orchidea` (`#E941FB`), `Rainbow` (`#73FEC8`) e `Personalizzato`, toggle Dark/Light istantaneo, contrasto dinamico YIQ e zero `window.alert`/`confirm` (solo `ConfirmModal`).
- **Aggiornamenti OTA Firmati**: `tauri-plugin-updater` con verifica crittografica Minisign su Cloudflare Workers/R2 (`/desktop/latest.json`).

---

## 🛠️ Stack Tecnologico

| Componente | Tecnologia | Ruolo |
| :--- | :--- | :--- |
| **Core Nativo** | **Rust** + **Tauri v2** | HTTP client/cookie jar, stream proxy locale, downloader FIFO, OAuth loopback, filesystem & finestra PiP |
| **Frontend UI** | **React 19** + **TypeScript** + **Vite** | Interfaccia Tablet-Style OLED reattiva e modulare |
| **Data Fetching** | **@tanstack/react-query v5** | Caching, deduplicazione richieste e invalidazione intelligente |
| **Video Streaming** | **HTML5 `<video>`** + **hls.js** + **mpv/VLC fallback** | Riproduzione HLS/MP4 con proxy Rust e opzione player esterno |
| **Parser HTML** | **cheerio/slim** + **htmlparser2** | Parsing DOM AnimeWorld isolato e deterministico |
| **OTA & Storage** | **Cloudflare Workers (`kuro-tv`)** + **R2** | Distribuzione `desktop/latest.json`, binari Windows/Linux e backup cifrati `desktop/secure-backups/` |

---

## 📦 Tooling & Pipeline di Release

Gli script in [`scripts/`](./scripts) gestiscono l'intero ciclo di compilazione, OTA su Cloudflare R2 e backup cifrati:

```bash
# Compilazione release desktop (Linux locale + raccolta Windows), tag Git, GitHub Release e upload OTA su R2 (/desktop):
./build-release.sh

# Finalizzazione/pubblicazione di artefatti già compilati (inclusi binari Windows da runner CI):
./build-release.sh --skip-build

# Backup cifrato AES-256-CBC di chiave privata Minisign e .env.local in desktop/secure-backups/ su R2:
./scripts/backup-secrets-r2.sh

# Pulizia di eventuali artefatti desktop versionati obsoleti su R2 (dry-run):
node ./scripts/clean-r2-old-versions.mjs --dry-run
```

> [!NOTE]
> Il Cloudflare Worker unificato risiede in [`workers/kuro-tv/`](./workers/kuro-tv) ed estende il worker condiviso con TV (`/`) e Mobile (`/mobile/`) aggiungendo la whitelist positiva `/desktop/` e il blocco `403 Forbidden` su tutte le rotte `secure-backups/`.

---

## 📚 Documentazione di Progetto

- 📋 [**Piano di Implementazione (`PLAN.md`)**](./PLAN.md) — Roadmap completa per fasi, suggerimenti d'uso per Gemini 4 Hydrogen (`Low`–`Extra High` + `/boost`) e mappa ai file di riferimento locali
- 🏛️ [**Regole Architetturali (`AGENTS.md`)**](./AGENTS.md) — Vincoli ingegneristici, standard UX/UI, sicurezza, player, sync e test per `KuroTV_D`
- ⚡ [**Specifica Backend `KuroTV_S` (`KuroSync.md`)**](./KuroSync.md) — Prompt pronto per estendere `KuroTV_S` al supporto nativo `deviceType: 'desktop'`

---

## ⚖️ Disclaimer Legale

Questo software è distribuito esclusivamente per scopi didattici, di ricerca e per uso personale.  
**KuroTV Desktop** non ospita, non memorizza e non distribuisce alcun file multimediale sui propri server; l'applicazione funge unicamente da client desktop verso sorgenti web pubblicamente accessibili. Gli utenti sono gli unici responsabili della conformità con i termini di servizio dei fornitori di contenuti e con le normative locali sul copyright.
