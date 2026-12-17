# 📋 PLAN.md — Piano di Implementazione Completo per KuroTV Desktop (`KuroTV_D`)

Questo documento definisce il piano ingegneristico fase per fase per realizzare **KuroTV Desktop (`KuroTV_D`)** con **Rust + Tauri v2 + React 19 + Vite** (Windows & Linux, UI Tablet-Style OLED), con piena parità funzionale rispetto a `_KuroTV_M_ref` e integrazione nativa con `_KuroTV_S_ref` (`deviceType: 'desktop'`).

Include inoltre una **guida operativa per l'uso ottimale di Gemini 4 Hydrogen** (`Low`, `Medium`, `High`, `Extra High` con e senza `/boost`) e la **mappa completa dei riferimenti locali**.

---

## 🤖 Guida Strategica all'Uso di Gemini 4 Hydrogen (Low → Extra High & `/boost`)

In Google Antigravity, **Gemini 4 Hydrogen** supporta quattro livelli di profondità di ragionamento (**`Low`**, **`Medium`**, **`High`**, **`Extra High` / `xhigh`**), a cui si può affiancare il comando **`/boost`** quando è necessaria un'orchestrazione multi-agente di ragionamento e verifica profonda. Scegliere il livello giusto massimizza la velocità e preserva la quota token senza sacrificare la qualità architetturale.

### Quando usare ogni modalità

| Modalità | Cosa Fa in Pratica | Quando Usarla in `KuroTV_D` | Esempi Concreti |
|---|---|---|---|
| **`Low`** | Massima velocità, ragionamento minimo, bassissimo consumo token. | Operazioni meccaniche, boilerplate, rename, stili/token CSS già definiti, traduzioni copy CAPS LOCK, fix sintattici banali. | Copiare/adattare `types/*.ts`, creare icone SVG, aggiustare padding/colori CSS, aggiornare testi README/changelog. |
| **`Medium`** | Buon equilibrio velocità/contesto per codice standard e porting 1:1. | Porting diretto di componenti React già esistenti in `_KuroTV_M_ref` con struttura chiara e poche dipendenze incrociate. | `AnimeCard`, `HomeSection`, `HeroBannerSection`, `HistorySlider`, `AniSkipSlider`, sottopagine `Settings` (Apparenza, Sorgente, Cronologia, Info). |
| **`High`** *(Default consigliato per lo sviluppo core)* | Ragionamento solido multi-file, buona gestione dei vincoli incrociati Rust ↔ TypeScript. | Progettazione interfacce IPC Tauri, porting scraper + `cheerio/slim`, download queue FIFO, client KuroSync, integrazione MAL PKCE, Master-Detail responsive. | Comandi Tauri `reqwest` + `CookieJar`, `DownloadService`, `AnimeDetail` Master-Detail, `KuroSync` manager, OAuth loopback MAL, test unitari Vitest/Cargo. |
| **`Extra High` (`xhigh`) — SENZA `/boost`** | Massima profondità di ragionamento su un **unico thread/agente** con tutta la finestra da 1M token, zero overhead di spawn/coordinamento subagenti. | Problemi algoritmici o di concorrenza localizzati ma complessi, progettazione di macchine a stati delicate e debugging mirato tra Rust e WebView. | **Local Stream Proxy Rust** (`Range` 206, HLS `.m3u8` rewrite/cookies, token efimero), **Player state machine** (`playback-state.ts`, stall watchdog, Live Scrubbing + AniSkip `'PROSSIMO'`), **`mergeLocalAndRemote()`** con dominanza tombstones, fix platform-specific **WebKitGTK (Linux) vs WebView2 (Windows)**. |
| **`Extra High` (`xhigh`) — CON `/boost`** | Attiva un ciclo intensivo multi-agente (pianificazione, worker paralleli, cross-check e verifica rigorosa). Consumo token molto elevato. | **Solo** su milestone critiche multi-file, audit completi di sicurezza/parità, bug elusivi multi-modulo o verifiche end-to-end pre-release. | Audit completo parità `KuroTV_D` vs `_KuroTV_M_ref` + `_KuroTV_S_ref`, verifica cross-platform Windows/Linux di `tauri-plugin-updater` + Minisign + R2, caccia a race condition tra player unmount, sync debounce e `hasNavigatedRef`, audit di sicurezza (CSP, path traversal, proxy token, zero leak segreti). |

> [!TIP]
> **Regola pratica di budget**: usa **`Low`/`Medium`** per ~60% del porting UI (componenti puri e CSS), **`High`** per i moduli di dominio e bridge Rust, **`Extra High` senza `/boost`** per Proxy Rust, Video Player e Sync Engine, e riserva **`Extra High` + `/boost`** alle 3–4 verifiche architetturali o bug complessi ad alto impatto.

---

## 🗺️ Roadmap di Implementazione per Fasi

### Fase 0 — Ambiente, Infrastruttura & Backend Alignment *(Completata / Prerequisito)*
- **Stato**: Ambiente locale già inizializzato in questo repository (`Git`, `.gitignore`, `.env.example`, `.env.local`, `workers/kuro-tv`, `scripts/*`, `README.md`, `AGENTS.md`, `KuroSync.md`, `PLAN.md`).
- **Azioni manuali/esterne prima di testare OTA e Sync**:
  1. Generare la coppia di chiavi Minisign per Tauri v2 in `credentials/kurotv-desktop.key` (`npx tauri signer generate -w credentials/kurotv-desktop.key`) e aggiornare `TAURI_SIGNING_PUBLIC_KEY` in `.env.local`.
  2. Installare dipendenze e deployare il Worker `workers/kuro-tv` aggiornato (`npm --prefix workers/kuro-tv install && npm --prefix workers/kuro-tv run cf-typegen && npm --prefix workers/kuro-tv run deploy`) verificando `GET /health` e `403` su `/desktop/secure-backups/test`.
  3. Applicare le modifiche di **`KuroSync.md`** sul repository `KuroTV_S` (migrazione D1 `0005_desktop_device_type.sql`, route auth/pair/devices/admin, SDK e Web Console) e deployare `KuroTV_S`.
- **Hydrogen consigliato**: `Low` (solo verifiche comandi CLI).

---

### Fase 1 — Bootstrap Tauri v2 + Vite React 19 + Design System OLED Tablet-Style
- **Obiettivo**: Scheletro compilabile su Linux e Windows con finestra configurata, navigazione Tablet-Style (`TabletNavigationRail`) e Design System OLED completo.
- **Passaggi**:
  1. Inizializzare `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html` (React 19, TypeScript strict, TanStack Query v5, Lucide/SVG icons, `cheerio`, `hls.js`, `@tanstack/react-virtual`).
  2. Inizializzare `src-tauri/` (`Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `src/lib.rs`, `src/main.rs`) con plugin core: `tauri-plugin-opener`, `tauri-plugin-dialog`, `tauri-plugin-deep-link`, `tauri-plugin-single-instance`, `tauri-plugin-updater`.
  3. Implementare `src/theme/` (5 temi: `oled`, `pikachu`, `orchid`, `rainbow`, `custom`; Dark OLED `#000000` ↔ Light High-Contrast; `getContrastTextColor` YIQ; CSS variables `--kuro-*`; font monospace uppercase).
  4. Implementare componenti base: `TabletNavigationRail` (`76px` permanente a sinistra con avatar/stato KuroSync, 4 tab + icona MAL), `ConfirmModal` (unico sistema di conferma in-app), `StepSlider` (slider discreto mouse+touch+tastiera), e `src/components/skeleton/` (zero CLS).
  5. Configurare router client-side persistente con preservazione dello stato delle tab (evitando il reset di ricerca quando si torna indietro dai dettagli anime) e supporto scorciatoie da tastiera (`Ctrl+K`, `Esc`, `Alt+Left`).
- **Riferimenti locali**:
  - `_KuroTV_M_ref/src/theme/unistyles.ts` (palette, YIQ `getContrastTextColor`)
  - `_KuroTV_M_ref/src/components/TabletNavigationRail.tsx`
  - `_KuroTV_M_ref/src/components/ConfirmModal.tsx`
  - `_KuroTV_M_ref/src/components/StepSlider.tsx`
  - `_KuroTV_M_ref/src/components/skeleton/*`
  - `_KuroTV_M_ref/src/hooks/useResponsiveLayout.ts`
- **Verifica**: `npm run typecheck`, `npm run build`, `cargo check --manifest-path src-tauri/Cargo.toml`, avvio finestra dev `npx tauri dev`.
- **Hydrogen consigliato**: `Medium` per componenti UI/CSS/temi; `High` per setup `src-tauri`, capabilities e router state-preserving.

---

### Fase 2 — Storage Locale Persistente, AppStorage Bridge & Device Identity
- **Obiettivo**: Storage veloce e persistente in `app_data_dir` con API compatibili con i servizi di dominio (`favorites`, `continueWatching`, `watchHistory`, `watchProgress`, `searchHistory`, `settings`, `downloads`, `mal`).
- **Passaggi**:
  1. Implementare in Rust (`src-tauri/src/storage.rs`) uno store persistente atomico (SQLite via `rusqlite` o KV store con scrittura atomica temp+rename) esposto con comandi `storage_get_all`, `storage_set`, `storage_remove`, `storage_batch_set`.
  2. Creare `src/services/storage/app-storage.ts` con **cache sincrona in memoria caricata al bootstrap prima del mount React** + write-through asincrono verso Rust IPC: ciò permette a tutti i moduli migrati da `_KuroTV_M_ref` di mantenere letture sincrone istantanee e listener reattivi (`addSettingsListener`, `addFavoritesListener`, ecc.).
  3. Implementare `src/services/storage/continue-watching-sync.ts` per serie `IN PARI`.
  4. Implementare `src-tauri/src/device.rs` + `src/services/sync/device-info.ts` per rilevare OS reale (`"windows"` / `"linux"`) e nome leggibile del PC (es. `"Arch Linux Desktop"` / hostname filtrato da valori generici).
- **Riferimenti locali**:
  - `_KuroTV_M_ref/src/services/storage/app-storage.ts`
  - `_KuroTV_M_ref/src/services/storage/continue-watching-sync.ts`
  - `_KuroTV_M_ref/src/services/sync/device-info.ts`
- **Verifica**: Unit test Rust su persistenza/atomicità + test Vitest su `AppStorage` (retention cronologia `OFF/30g/60g/90g/ON`, deduplicazione prefissi `searchHistory`, scope chiavi).
- **Hydrogen consigliato**: `High`.

---

### Fase 3 — Rust HTTP Scraper Bridge, Parser AnimeWorld, Home, Ricerca & Palinsesto
- **Obiettivo**: Piena funzionalità catalogo, Home Hero + Raccomandati, Ricerca con 46 generi e Palinsesto settimanale senza alcun blocco CORS/Cloudflare di WebView.
- **Passaggi**:
  1. Implementare in Rust (`src-tauri/src/http_client.rs`) un client `reqwest` con `reqwest_cookie_store::CookieStoreMutex` persistito in memoria, gestione redirect manuale/controllata per catturare cookie intermedi, header browser realistici e comandi Tauri `http_fetch_page`, `http_post_form`.
  2. Portare in `src/services/scraper/` `config.ts`, `registry.ts`, `animeworld-scraper.ts` e tutti i parser TypeScript (`home.parser.ts`, `detail.parser.ts`, `search.parser.ts`, `schedule.parser.ts`, `video.parser.ts`) usando `cheerio/slim` + `htmlparser2`.
  3. Portare `src/services/queries/anime-queries.ts` (`@tanstack/react-query v5`).
  4. Costruire le schermate e subcomponenti:
     - **Home**: `HomeAppBar` (con pulsanti Download badge, Palinsesto, Ricerca), `HeroBannerSection` sincronizzata bidirezionalmente con `RecommendedCarouselSection` (`#1`–`#8`, freccette desktop hover + wheel scroll), `ContinueWatchingSection` (stato `IN PARI` + Hybrid Smart Sync ogni 4 ore e al refresh), `HomeSection` (*Ultimi Episodi*, *Tendenze*, *In Corso*, *Upcoming*, *Nuove Aggiunte*).
     - **Ricerca & Filtri**: `HomeSearchHeader` (uncontrolled input anti-reset, cronologia stile Google con rimozione singola/totale), `FilterBottomSheet` (modale centrato desktop con 46 generi `AND`, Doppiato/Sottotitolato, Formato, Stato, Ordinamento reale), `SearchResultsGrid`.
     - **Palinsesto (`Explore`)**: selettore giorni compatto (`SAB 14`, `OGGI`), card *Prossima Uscita*, timeline virtualizzata con badge `USCITO` / `IN PAUSA` / `ALLE HH:MM`.
     - **Preferiti & Cronologia**: selezione multipla (`Ctrl+Click` / long-press / checkbox hover), `SelectionAppBar`, `ConfirmModal`.
- **Riferimenti locali**:
  - `_KuroTV_M_ref/src/services/scraper/*` (in particolare `parsers/*`)
  - `_KuroTV_M_ref/src/services/queries/anime-queries.ts`
  - `_KuroTV_M_ref/src/components/home/*`, `_KuroTV_M_ref/src/components/FilterBottomSheet.tsx`
  - `_KuroTV_M_ref/app/(tabs)/index.tsx`, `explore.tsx`, `favorites.tsx`, `history.tsx`
- **Verifica**: Test Vitest sui parser con fixture HTML + test integrazione `http_fetch_page` Rust su dominio sorgente configurato.
- **Hydrogen consigliato**: `High` per Rust HTTP client + parser porting; `Medium` per componenti UI di Home/Preferiti/Cronologia/Palinsesto.

---

### Fase 4 — Rust Local Stream Proxy & Video Player Desktop (Core Engine)
- **Obiettivo**: Riproduzione fluida HLS/MP4 su Windows e Linux con header protetti, Timeline a capitoli YouTube, Live Scrubbing, AniSkip, PiP desktop e fallback player esterno.
- **Passaggi**:
  1. Implementare in Rust (`src-tauri/src/stream_proxy.rs`) un server HTTP locale (`axum` / `hyper` su `127.0.0.1:0` con porta dinamica + segreto per-sessione `X-Kuro-Proxy-Token` o query token effimero):
     - Endpoint `/stream?url=...&referer=...&token=...`: inoltra richieste `GET`/`HEAD` e header `Range`, inietta `Referer`/`Cookie`/`User-Agent` dallo `CookieJar` Rust condiviso e restituisce stream chunked `200`/`206` con CORS aperto solo per l'origin della WebView Tauri.
     - Rewrite trasparente delle playlist `.m3u8` (se necessario quando i segmenti `.ts`/key richiedono lo stesso `Referer`/cookie) in modo che `hls.js` instradi ogni segmento tramite il proxy locale!
     - Endpoint `/local?path=...&token=...` (con validazione rigorosa che il file appartenga alla cartella download autorizzata, zero path traversal) per servire file offline `.mp4` con supporto `Range`.
  2. Implementare `src/services/aniskip/index.ts` (identico a `_KuroTV_M_ref`) e `src/components/player/playback-state.ts` (stall watchdog a `5s` / `6s` / `11s`, `hasNavigatedRef`, salvataggio progresso).
  3. Implementare `VideoPlayer` con HTML5 `<video>` + `hls.js` (per `.m3u8` su WebKitGTK e WebView2):
     - `PlayerTimeline`: segmentazione capitoli (`computeTimelineChapters`, `findChapterAtTime`), preview hover/drag floating bubble OLED con delta temporale colorato e badge capitolo, throttle seek anti-stutter.
     - `AniSkipButton`: `'SALTA'` e `'PROSSIMO'` mutuamente esclusivi, durata `5s–60s/∞`, supporto rewind, modalità `OFF/MANUALE/AUTO`.
     - Controlli desktop: click play/pausa, doppio click fullscreen (`F`), scorciatoie `Space/K/J/L/←/→/↑/↓/M/N/P/S`, auto-hide OSD, selettore velocità (`0.5x–2x`), toggle volume persistito.
  4. Implementare **PiP Desktop** (finestra secondaria Tauri *Always-on-Top* o mini-player compatto sincronizzato) e **Fallback Player Esterno** (`open_external_player` in Rust per lanciare `mpv` o `vlc` con URL proxato/file locale + opzioni `--referrer`).
- **Riferimenti locali**:
  - `_KuroTV_M_ref/app/player/[id].tsx`
  - `_KuroTV_M_ref/src/components/player/*` (`playback-state.ts`, `PlayerTimeline.tsx`, `PlayerHeader.tsx`, `PlayerFooter.tsx`, `PlayerCarousel.tsx`)
  - `_KuroTV_M_ref/src/services/aniskip/index.ts`
  - `_KuroTV_M_ref/docs/VIDEO_PLAYER.md`
- **Verifica**: Test Rust sul proxy (Range `206`, blocco token mancante/errato, anti-traversal `/local`, rewrite `.m3u8`); test Vitest su `computeAniSkipOverlayState`, `computeTimelineChapters`, `playback-state.ts`; test manuale riproduzione MP4 + HLS su Linux WebKitGTK e Windows WebView2.
- **Hydrogen consigliato**: **`Extra High` (senza `/boost`)** per la progettazione di `stream_proxy.rs`, la state machine del player e la sincronizzazione Live Scrubbing + AniSkip; `Medium` per i subcomponenti grafici OSD.

---

### Fase 5 — Scheda Dettaglio Anime Master-Detail & Gestione Episodi
- **Obiettivo**: Scheda serie fedele alla versione tablet landscape (`Master-Detail`) e portrait responsiva.
- **Passaggi**:
  1. Portare `AnimeHeaderBackdrop`, `AnimeInfoTable`, `AnimeSynopsis`, `AnimeControlsBar`, `ServerBottomSheet` (modale desktop centrato), `BatchBottomSheet`, `EpisodeItem`.
  2. Implementare il layout dual-pane Master-Detail (`>= 900px`): colonna sinistra (locandina, badge, azioni `RIPRODUCI` / `PREFERITI` / `SCARICA` / `MalStatusPill`, metadati), colonna destra (trama, selector batch, server, griglia episodi virtualizzata).
  3. Gestire i deep-link AnimeWorld (`https://.../play/<slug>/<token>`) tramite `parseAnimeWorldDeepLink` per aprire direttamente la scheda o avviare l'episodio target.
- **Riferimenti locali**:
  - `_KuroTV_M_ref/app/anime/[id].tsx`
  - `_KuroTV_M_ref/src/components/anime/*`, `EpisodeItem.tsx`, `ServerBottomSheet.tsx`, `BatchBottomSheet.tsx`
- **Verifica**: Resize fluido finestra da `960px` a `1920px+`, memorizzazione stato server/batch, avvio riproduzione offline/online.
- **Hydrogen consigliato**: `High` per il layout Master-Detail e wiring; `Medium` per i singoli subcomponenti.

---

### Fase 6 — Download Manager Offline FIFO & Sezione `SCARICATI`
- **Obiettivo**: Scaricamento affidabile di singoli episodi, batch o intervalli personalizzati su filesystem desktop.
- **Passaggi**:
  1. Implementare in Rust (`src-tauri/src/downloader.rs`) la coda FIFO a 1 thread attivo: streaming chunked su `.part` -> `.mp4`, supporto pausa/ripresa (`Range`) e cancellazione istantanea tramite `CancellationToken` `tokio`, controllo MIME/magic bytes (scarta pagine HTML o manifest `.m3u8` tentando server MP4 alternativi), calcolo spazio libero e dimensione cartella.
  2. Integrare `tauri-plugin-dialog` per selezione cartella personalizzata nelle Impostazioni e ripristino cartella predefinita.
  3. Portare `DownloadOptionsSheet` (pre-menù *Scarica Tutti*, *Scarica per Batch* multi-selezione, *Intervallo Personalizzato*), e costruire la vista **`SCARICATI`** (`StorageUsageBar`, `EPISODI SALVATI` con `DownloadedAnimeCard` + `DownloadedEpisodesSheet`, `IN CORSO & IN CODA` con `ActiveDownloadGroupCard`, annullamento serie protetto da `ConfirmModal`).
- **Riferimenti locali**:
  - `_KuroTV_M_ref/src/services/downloads/download-service.ts`, `types.ts`
  - `_KuroTV_M_ref/src/components/anime/DownloadOptionsSheet.tsx`
  - `_KuroTV_M_ref/src/components/downloads/*`
  - `_KuroTV_M_ref/app/downloads/index.tsx`
- **Verifica**: Test Rust anti-path-traversal (`sanitize_filename`), prevenzione file corrotti `.m3u8`, pausa/ripresa/cancellazione coda, riproduzione offline senza rete.
- **Hydrogen consigliato**: `High` per `downloader.rs` + `DownloadService`; `Medium` per la UI `SCARICATI`.

---

### Fase 7 — Integrazione KuroSync (`KuroTV_S`) con `deviceType: 'desktop'`
- **Obiettivo**: Sincronizzazione multi-dispositivo completa e deterministica con `KuroTV_S`, inclusi profili Netflix-style, pairing TV e gestione accessi.
- **Prerequisito**: aver applicato `KuroSync.md` su `KuroTV_S` (o testare contro istanza `KuroTV_S` locale aggiornata).
- **Passaggi**:
  1. Portare/riutilizzare il client KuroSync in `src/services/sync/` (`types.ts`, `client.ts`, `merge.ts`, `deep-link.ts`, `sync-manager.ts`) estendendo `DeviceType` a `'desktop'`.
  2. Configurare `device-info.ts` per inviare sempre `deviceType: 'desktop'` e `platform: 'windows' | 'linux'`.
  3. Implementare `SyncConnectModal` desktop:
     - Tab/modalità **Manuale** (URL server + Master Password -> selettore profili Netflix-style con creazione nuovo profilo).
     - Tab/modalità **QR / Link**: incolla link `kurosync://connect...` / URL HTTPS oppure caricamento/drag-and-drop immagine QR decodificata localmente (es. `jsQR` su canvas HTML5).
  4. Implementare `SyncProfileModal` (cambio profilo atomico senza logout), `AuthorizeTvModal` (inserimento PIN 6 cifre Android TV + decode immagine QR), `SyncDevicesCard` (elenco/rinomina/riassegnazione/revoca sessioni Web, Mobile, TV, Desktop).
  5. Agganciare ciclo vita sync: pull al focus finestra / avvio (con retry progressivi `performFullSyncWithRetries`), debounce playback `45–60s`, flush immediato su pausa/chiusura finestra (`CloseRequested` Tauri) / fine episodio, gestione `SYNC_KNOWN_TOMBSTONES` e auto-logout solo su `401`/`403`.
- **Riferimenti locali**:
  - `_KuroTV_M_ref/src/services/sync/*`
  - `_KuroTV_M_ref/src/components/settings/SyncSettingsCard.tsx`, `SyncConnectModal.tsx`, `SyncProfileModal.tsx`, `AuthorizeTvModal.tsx`, `SyncDevicesCard.tsx`
  - `_KuroTV_S_ref/packages/sync-client/src/*`
  - `KuroSync.md` (specifica lato server)
- **Verifica**: Test Vitest su `mergeLocalAndRemote`, dominanza tombstones, `deviceType: 'desktop'`, retry e no-logout offline; test di integrazione contro worker locale `KuroTV_S`.
- **Hydrogen consigliato**: `High` per UI/modali/client; **`Extra High` (senza `/boost`)** per la verifica delle race condition tra `mergeLocalAndRemote`, cursori `serverTime`, pruning tombstones e flush su chiusura finestra.

---

### Fase 8 — Integrazione MyAnimeList (API v2, OAuth 2.0 PKCE)
- **Obiettivo**: Autenticazione PKCE affidabile su desktop, 3 liste MAL, diff interattivo e auto-sync con soglia.
- **Passaggi**:
  1. Implementare in Rust (`src-tauri/src/oauth_loopback.rs`) un mini-server TCP/HTTP su `127.0.0.1:0` (porta effimera o range compatibile se l'utente registra `http://127.0.0.1:<port>/mal-callback`) + gestione deep-link `kurotv://mal-callback` tramite `tauri-plugin-deep-link` + fallback copia/incolla URL callback.
  2. Portare `src/services/mal/` (`types.ts`, `config.ts`, `auth.ts`, `client.ts`, `id-map-store.ts`, `mapper.ts`, `sync.ts`) eseguendo le chiamate OAuth/API via Rust `reqwest` (evitando eventuali restrizioni CORS su `myanimelist.net/v1/oauth2/token` e `api.myanimelist.net/v2`).
  3. Portare i componenti UI `src/components/mal/` (`MalConnectCard`, `MalAnimeCard`, `MalSyncDiffModal`, `MalMatchPickerModal`, `MalEntrySheet`, `MalSettingsModal`, `MalStatusPill`, `MalSyncSummaryCard`).
  4. Garantire l'invariante `detail.malId` (mai `anilistId`), l'isolamento storage per profilo (`local` vs `<profileId>`), e la sincronia verso KuroSync dei soli `malAuth` (+ tombstone `'mal_auth'`) e `sharedSettings.malSettings`.
- **Riferimenti locali**:
  - `_KuroTV_M_ref/src/services/mal/*`
  - `_KuroTV_M_ref/src/components/mal/*`
  - `_KuroTV_M_ref/app/mal/index.tsx`
  - `_KuroTV_M_ref/docs/MAL.md`
  - `_KuroTV_M_ref/tests/mal-verification.test.ts`
- **Verifica**: Porting e esecuzione completa della suite `mal-verification.test.ts` (adattata a Vitest), test loopback HTTP Rust e flusso completo OAuth PKCE sul browser di sistema.
- **Hydrogen consigliato**: `High`.

---

### Fase 9 — Impostazioni Hub & Spoke, Updater OTA Minisign & Changelog In-App
- **Obiettivo**: Tutte le 8 sezioni Impostazioni adattate al desktop, più updater OTA nativo Tauri v2 connesso al Worker Cloudflare `/desktop/`.
- **Passaggi**:
  1. Costruire l'Hub Impostazioni (Hero Card profilo KuroSync + elenco categorie con sottotitoli live) e le sottopagine Desktop:
     - `APPEARANCE`: 5 temi + Dark/Light, opzioni finestra (es. Avvia fullscreen player, stile compatto).
     - `PLAYBACK`: `AniSkipSlider`, `AniSkipDurationSlider`, toggle Intro/Recap/Outro, scelta Player Esterno (`mpv` / `VLC` path auto-rilevato).
     - `SYNC`: KuroSync + TV Pairing + MAL summary.
     - `DEVICES`: gestione sessioni `GET/PUT/DELETE /api/devices`.
     - `DOWNLOADS`: scelta cartella locale via `tauri-plugin-dialog`, utilizzo spazio, svuotamento con `ConfirmModal`.
     - `SOURCE`: domini AnimeWorld (`.ac`, `.so`, `.tv`, URL custom).
     - `HISTORY`: retention `OFF/30g/60g/90g/ON` con `HistorySlider` e svuotamento ricerche/visioni.
     - `ABOUT`: info app/OS/architettura, `CURRENT_CHANGELOG` (da `src/constants/changelog.ts`), stato **Updater OTA**.
  2. Integrare `tauri-plugin-updater` con endpoint `VITE_UPDATE_MANIFEST_URL` (`https://kuro-tv.g4s01.workers.dev/desktop/latest.json`) e header `X-OTA-Token` / `Authorization: Bearer ...` in `tauri.conf.json` / Rust custom headers:
     - Controllo non-bloccante all'avvio + `UpdateModal` con note di rilascio, "PIÙ TARDI" (indicatore badge nell'icona Impostazioni della rail) e "AGGIORNA ORA".
     - Download con progress bar reale, verifica firma Minisign nativa e installazione/riavvio pulito.
- **Riferimenti locali**:
  - `_KuroTV_M_ref/app/(tabs)/settings.tsx`, `_KuroTV_M_ref/app/settings/*`
  - `_KuroTV_M_ref/src/components/settings/*`, `_KuroTV_M_ref/src/components/UpdateModal.tsx`
  - `_KuroTV_M_ref/src/services/updater/*`
  - `_KuroTV_M_ref/docs/OTA_AND_RELEASES.md`
- **Verifica**: Test lettura `desktop/latest.json` protetto da token, verifica verifica firma Minisign su pacchetto di test, navigazione completa Hub & Spoke.
- **Hydrogen consigliato**: `Medium` per le sottopagine UI standard; `High` per `tauri-plugin-updater` con header auth + `UpdateModal` + `build-release.sh` end-to-end.

---

### Fase 10 — Test Suite Completa, Packaging Windows & Linux, Audit & Rilascio v1.0.0
- **Obiettivo**: Verifica di parità 100%, CI multi-piattaforma Windows + Linux, audit sicurezza e prima release pubblica su GitHub & Cloudflare R2.
- **Passaggi**:
  1. Portare e ampliare la suite di verifica di `_KuroTV_M_ref/tests/core-verification.test.ts` e `tests/mal-verification.test.ts` su Vitest + Rust `cargo test`.
  2. Creare `.github/workflows/release.yml` con matrix `ubuntu-22.04` (per `.AppImage`, `.deb`, `.rpm`, `.AppImage.tar.gz` + `.sig` compatibile glibc estesa) e `windows-latest` (per `-setup.exe`, `.msi`, `.sig`) che espone i segreti Minisign da GitHub Secrets e genera `latest.json` unificato.
  3. Eseguire `./build-release.sh` su Arch Linux per validare bundling locale, GitHub Release, upload su `kuro-tv/desktop/` e backup cifrato `desktop/secure-backups/`.
  4. Eseguire verifica manuale completa su Linux (X11/Wayland, AppImage) e Windows (NSIS installer + auto-update OTA).
- **Riferimenti locali**:
  - `_KuroTV_M_ref/tests/core-verification.test.ts`
  - `_KuroTV_M_ref/tests/mal-verification.test.ts`
  - `_KuroTV_M_ref/scripts/build-release.sh`
- **Hydrogen consigliato**: **`Extra High` + `/boost`** per l'audit finale di sicurezza, parità funzionale e copertura test su tutta la codebase prima della release `v1.0.0`.

---

## 📚 Mappa Rapida dei Riferimenti Locali (`_KuroTV_M_ref` & `_KuroTV_S_ref`)

Tutti i percorsi sotto sono verificati nelle cartelle locali di riferimento:

| Dominio | File di Riferimento Esatti |
|---|---|
| **Regole & Architettura Mobile** | `_KuroTV_M_ref/AGENTS.md`, `_KuroTV_M_ref/docs/ARCHITECTURE.md` |
| **Temi OLED & YIQ** | `_KuroTV_M_ref/src/theme/unistyles.ts`, `_KuroTV_M_ref/docs/THEMES_AND_STYLING.md` |
| **Layout Tablet & Rail** | `_KuroTV_M_ref/src/hooks/useResponsiveLayout.ts`, `_KuroTV_M_ref/src/components/TabletNavigationRail.tsx` |
| **Tipi Dominio** | `_KuroTV_M_ref/src/types/anime.ts`, `_KuroTV_M_ref/src/types/aniskip.ts`, `_KuroTV_M_ref/src/types/scraper.ts` |
| **Storage & Smart Sync** | `_KuroTV_M_ref/src/services/storage/app-storage.ts`, `_KuroTV_M_ref/src/services/storage/continue-watching-sync.ts` |
| **Scraper & Parser HTML** | `_KuroTV_M_ref/src/services/scraper/animeworld-scraper.ts`, `config.ts`, `http-client.ts`, `cookie-jar.ts`, `registry.ts`, `utils.ts`, `parsers/{home,detail,search,schedule,video}.parser.ts` |
| **Query Caching** | `_KuroTV_M_ref/src/services/queries/anime-queries.ts` |
| **Home, Ricerca & Filtri** | `_KuroTV_M_ref/app/(tabs)/index.tsx`, `_KuroTV_M_ref/src/components/home/*`, `_KuroTV_M_ref/src/components/FilterBottomSheet.tsx` |
| **Palinsesto, Pref & Cronologia** | `_KuroTV_M_ref/app/(tabs)/{explore,favorites,history}.tsx`, `_KuroTV_M_ref/src/components/{explore,history}/*`, `_KuroTV_M_ref/src/hooks/useMultiSelection.ts` |
| **Dettaglio Anime & Episodi** | `_KuroTV_M_ref/app/anime/[id].tsx`, `_KuroTV_M_ref/src/components/anime/*`, `EpisodeItem.tsx`, `ServerBottomSheet.tsx`, `BatchBottomSheet.tsx` |
| **Video Player & AniSkip** | `_KuroTV_M_ref/app/player/[id].tsx`, `_KuroTV_M_ref/src/components/player/*`, `_KuroTV_M_ref/src/services/aniskip/index.ts`, `_KuroTV_M_ref/src/components/AniSkipButton.tsx`, `_KuroTV_M_ref/docs/VIDEO_PLAYER.md` |
| **Download Offline** | `_KuroTV_M_ref/src/services/downloads/download-service.ts`, `_KuroTV_M_ref/src/components/downloads/*`, `_KuroTV_M_ref/app/downloads/index.tsx` |
| **KuroSync Client & Merge** | `_KuroTV_M_ref/src/services/sync/{client,merge,sync-manager,deep-link,device-info,types}.ts`, `_KuroTV_S_ref/packages/sync-client/src/*` |
| **KuroSync Backend Contract** | `_KuroTV_S_ref/AGENTS.md`, `_KuroTV_S_ref/src/worker/schema.ts`, `_KuroTV_S_ref/src/worker/routes/{auth,pair,sync,devices,profiles,mal,backup,admin}.ts`, `_KuroTV_S_ref/migrations/*` |
| **MyAnimeList API v2** | `_KuroTV_M_ref/src/services/mal/*`, `_KuroTV_M_ref/src/components/mal/*`, `_KuroTV_M_ref/app/mal/index.tsx`, `_KuroTV_M_ref/docs/MAL.md` |
| **Impostazioni Hub & Spoke** | `_KuroTV_M_ref/app/(tabs)/settings.tsx`, `_KuroTV_M_ref/app/settings/*`, `_KuroTV_M_ref/src/components/settings/*`, `ConfirmModal.tsx`, `StepSlider.tsx` |
| **OTA & Release Pipeline** | `_KuroTV_M_ref/docs/OTA_AND_RELEASES.md`, `_KuroTV_M_ref/workers/kuro-tv/*`, `_KuroTV_M_ref/scripts/*` |
| **Suite di Verifica** | `_KuroTV_M_ref/tests/core-verification.test.ts`, `_KuroTV_M_ref/tests/mal-verification.test.ts` |
