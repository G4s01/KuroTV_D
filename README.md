<div align="center">

# 🖥️ KuroTV Desktop (KuroTV_D)

### _Client desktop multipiattaforma (Windows & Linux) per lo streaming anime, costruito con Rust + Tauri v2, layout Master-Detail e nero assoluto OLED._

[![Rust](https://img.shields.io/badge/Rust-1.100%2B-000000?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?style=for-the-badge&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-23272F?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Platforms](https://img.shields.io/badge/Platform-Windows%20%26%20Linux-E50914?style=for-the-badge)](#)

<br />

**KuroTV Desktop (`KuroTV_D`)** è il client desktop open-source per **Windows** e **Linux** dell'ecosistema **KuroTV**. Basato su **Rust + Tauri v2** con frontend **React 19 + Vite**, offre navigazione laterale persistente, viste **Master-Detail**, nero assoluto **OLED (`#000000`)**, streaming tramite proxy HTTP locale, download offline e sincronizzazione **KuroSync**.

</div>

---

## 🌐 L'Ecosistema Kuro

Kuro è una suite coordinata per lo streaming anime su ogni schermo, senza dipendere da server centralizzati di terze parti:

| Progetto | Piattaforma | Focus & Caratteristiche | Repository |
| :--- | :--- | :--- | :--- |
| **🖥️ KuroTV_D** | **Windows & Linux Desktop** | Rust + Tauri v2, UI desktop OLED, Proxy HTTP locale, OTA Minisign su R2. | [**G4s01/KuroTV_D**](https://github.com/G4s01/KuroTV_D) |
| **📱 KuroTV_M** | **Android Phone & Tablet** | Touch-native 120 FPS, Live Scrubbing, capitoli YouTube, download SAF, AniSkip. | [**G4s01/KuroTV_M**](https://github.com/G4s01/KuroTV_M) |
| **📺 KuroTV_T** | **Android TV & Google TV** | Interfaccia leanback 100% D-Pad, navigazione spaziale fluida, ExoPlayer TV. | [**G4s01/KuroTV_T**](https://github.com/G4s01/KuroTV_T) |
| **⚡ KuroTV_S** | **Cloudflare Workers + D1 / Docker** | Backend serverless self-hosted, delta sync deterministico, profili, pairing TV. | [**G4s01/KuroTV_S**](https://github.com/G4s01/KuroTV_S) |

---

## ✨ Funzionalità

### 🖥️ Esperienza Desktop OLED
- **Barra di Navigazione Laterale (`76px`)**: accesso rapido al profilo KuroSync, **Home**, **Palinsesto**, **MyAnimeList**, **Preferiti**, **Cronologia** (nascosta dinamicamente se disattivata) e **Impostazioni** con badge aggiornamento. L'intestazione Home (`sticky`, `64px`) è allineata al separatore della sidebar.
- **Scheda Anime Master-Detail**: colonna sinistra con locandina, metadati e azioni rapide; colonna destra con trama, selezione server/batch e griglia episodi adattiva (layout compatto configurabile).
- **Ergonomia Mouse & Tastiera**: scorciatoie globali (`Ctrl+K` / `/` ricerca, `Esc`, `Alt+←` / tasto indietro del mouse), scroll verticale pulito nei caroselli (orizzontale via frecce hover, trackpad o `Shift + rotellina`), preservazione dello stato di ricerca al ritorno dai dettagli e Impostazioni organizzate in hub e sottopagine dedicate.

### 🎬 Video Player Desktop & Proxy HTTP Rust
- **Motore Ibrido**: HTML5 `<video>` + `hls.js` alimentato da un **Proxy HTTP locale in Rust** (`127.0.0.1`) che inietta `Referer`, `Cookie` e `User-Agent` con supporto `Range` (`206 Partial Content`), più **rilevamento automatico e apertura opzionale in player esterni (`mpv` / `VLC`)**.
- **GStreamer integrato su Linux**: il pacchetto `.AppImage` include i plugin multimediali GStreamer (`bundleMediaFramework: true`) per la riproduzione audio/video out-of-the-box.
- **Timeline Capitoli & Live Scrubbing**: barra segmentata per sigle, recap e post-credits, HUD temporale monospace con delta (`+02:45` / `-01:10`) e controlli completi da tastiera (`Space`/`K`, `←/→`, `↑/↓`, `M`, `F`, `N`/`P`, `S`).
- **AniSkip & PiP Desktop**: modalità `OFF` / `MANUALE` / `AUTO` con durata configurabile (`5s`–`60s` / `∞`), transizione automatica `PROSSIMO` sulla ending, `autoplayNext` e modalità Picture-in-Picture *Always-on-Top*.

### 🔍 Catalogo, Ricerca Avanzata & Palinsesto
- **Scraper AnimeWorld Rust + TS**: client HTTP `reqwest` con `CookieJar` persistente lato Rust accoppiato ai parser `cheerio/slim`.
- **Home & Continua a Guardare (`IN PARI`)**: Hero Spotlight e card Raccomandati in formato **16:9** con backdrop TMDB (opzionale tramite `VITE_TMDB_READ_TOKEN`, fallback automatico AnimeWorld) e overlay leggeri, caroselli stagionali e promozione automatica ai nuovi episodi.
- **Ricerca & Filtri Desktop**: cronologia con deduplicazione prefissi, pannello filtri desktop (`2×2` + griglia 45 generi con ricerca rapida e logica `AND`), filtro Doppiati/Sottotitolati, risultati paginati con **caricamento infinito** (`CARICA ALTRI RISULTATI` / scroll) e palinsesto settimanale accessibile dalla sidebar.

### 📥 Download Offline su Filesystem Locale
- **Coda Sequenziale FIFO in Rust**: un download attivo per volta con validazione MP4/HLS anti-corruzione, resume via `Range` e blocco SSRF sui redirect.
- **Cartella Personalizzabile**: selezione nativa della directory tramite dialogo di sistema e schermata `SCARICATI` (*Episodi Salvati* & *In Corso / In Coda*).

### ☁️ Sincronizzazione KuroSync & MyAnimeList (API v2)
- **KuroSync Nativo (`deviceType: 'desktop'`)**: delta sync incrementale per profilo con debounce playback 45–60s, dominanza tombstones, profilo switcher, connect manuale/link QR e autorizzazione Android TV via PIN a 6 cifre.
- **MyAnimeList OAuth 2.0 PKCE**: loopback HTTP locale in Rust + deep-link `kurotv://mal-callback`, 3 liste (*Watching*, *Plan to Watch*, *Completed*), diff `App → MAL`, auto-sync con soglia `1–24` episodi e isolamento per profilo.

### 🖤 Design System OLED & OTA Minisign
- **Nero Assoluto (`#000000`) & 5 Temi**: `OLED Puro` (`#E50914`), `Pikachu` (`#FAD61D`), `Orchidea` (`#E941FB`), `Rainbow` (`#73FEC8`) e `Personalizzato`, toggle Dark/Light istantaneo, contrasto dinamico YIQ e conferme in-app tramite `ConfirmModal`.
- **Aggiornamenti OTA Firmati**: `tauri-plugin-updater` con verifica crittografica Minisign su Cloudflare Workers/R2 (`/desktop/latest.json`), modale di avviso all'avvio e installazione/riavvio automatico (compatibile con `single-instance` e `$APPIMAGE`) dalla sottopagina *Informazioni*.

---

## 🛠️ Stack Tecnologico

| Componente | Tecnologia | Ruolo |
| :--- | :--- | :--- |
| **Core Nativo** | **Rust** + **Tauri v2** | HTTP client/cookie jar, stream proxy locale, downloader FIFO, OAuth loopback, filesystem & finestra PiP |
| **Frontend UI** | **React 19** + **TypeScript** + **Vite** | Interfaccia desktop OLED reattiva e modulare |
| **Data Fetching** | **@tanstack/react-query v5** | Caching, deduplicazione richieste e invalidazione intelligente |
| **Video Streaming** | **HTML5 `<video>`** + **hls.js** + **mpv/VLC** | Riproduzione HLS/MP4 con proxy Rust e player esterno opzionale |
| **Parser HTML** | **cheerio/slim** + **htmlparser2** | Parsing DOM AnimeWorld isolato e deterministico |
| **OTA & Storage** | **Cloudflare Workers (`kuro-tv`)** + **R2** | Distribuzione `desktop/latest.json`, `manifest.json`, installer e backup cifrati `desktop/secure-backups/` |

---

## 📦 Download & Pipeline di Release

### Formati distribuiti
- **Windows**: installer NSIS (`-setup.exe`)
- **Linux**: `.AppImage`, `.deb`, `.rpm`
- **GitHub Releases**: solo gli installer.
- **Cloudflare R2 (`/desktop/`)**: installer + `latest.json` + `manifest.json` (con firme Minisign incorporate in `latest.json`).

### Script di sviluppo e release
```bash
# Release gestita da GitHub Actions (bump SemVer, changelog, tag e push):
bash scripts/build-release.sh --ci

# Build locale (Linux + cross-compilazione Windows se disponibile):
bash scripts/build-release.sh

# Backup cifrato AES-256-CBC di chiave privata Minisign e .env.local in kuro-tv/desktop/secure-backups/:
bash scripts/backup-secrets-r2.sh

# Pulizia di eventuali artefatti desktop versionati obsoleti su R2 (dry-run):
node scripts/clean-r2-old-versions.mjs --dry-run
```

> [!NOTE]
> Il Cloudflare Worker unificato risiede in [`workers/kuro-tv/`](./workers/kuro-tv) e applica whitelist positiva su TV (`/`), Mobile (`/mobile/`) e Desktop (`/desktop/`), rispondendo `403 Forbidden` su tutte le rotte `secure-backups/`.
>
> Per abilitare gli sfondi 16:9 TMDB in sviluppo locale o in CI, impostare `VITE_TMDB_READ_TOKEN` (API Read Access Token TMDB) in `.env.local` (escluso da git) o come GitHub Actions secret `VITE_TMDB_READ_TOKEN`. In assenza del token, l'app utilizza automaticamente le immagini di AnimeWorld.

---

## 📚 Documentazione di Progetto

- 🏛️ [**Regole Architetturali (`AGENTS.md`)**](./AGENTS.md) — Standard tecnici, sicurezza, player, sync e comandi di verifica
- 📋 [**Roadmap di Progetto (`PLAN.md`)**](./PLAN.md) — Cronologia e fasi di implementazione

---

## ⚖️ Disclaimer Legale

Questo software è distribuito esclusivamente per scopi didattici, di ricerca e per uso personale.  
**KuroTV Desktop** non ospita, non memorizza e non distribuisce alcun file multimediale sui propri server; l'applicazione funge unicamente da client desktop verso sorgenti web pubblicamente accessibili. Gli utenti sono gli unici responsabili della conformità con i termini di servizio dei fornitori di contenuti e con le normative locali sul copyright.
