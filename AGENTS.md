# 🖥️ AGENTS.md — Regole, Standard Architetturali & Linee Guida per KuroTV Desktop (`KuroTV_D`)

Questo documento stabilisce le regole architetturali, i vincoli UX/UI, gli standard di sicurezza e le convenzioni ingegneristiche per il codebase **KuroTV Desktop (`KuroTV_D`)**, client desktop multipiattaforma (**Windows** e **Linux**) costruito con **Rust + Tauri v2 + React 19 + TypeScript + Vite**.

---

## 🎯 1. Filosofia di Progetto: Desktop Tablet-Style & Cross-Platform (Windows + Linux)

KuroTV Desktop riproduce la parità funzionale completa di **KuroTV Mobile (`_KuroTV_M_ref`)** offrendo un'esperienza desktop nativa di tipo **Tablet-Style**: **Left Navigation Rail (`76px`)**, schede **Master-Detail**, nero assoluto **OLED (`#000000`)**, ergonomia **mouse + tastiera** e zero compromessi su Windows (WebView2) e Linux (WebKitGTK).

### 🚫 Divieti Tassativi (Anti-Pattern)
1. **Zero Dipendenze React Native / Expo / Android o Electron**:
   - È severamente vietato installare o importare pacchetti `react-native`, `expo-*`, `react-native-mmkv`, `@shopify/flash-list`, `react-native-unistyles`, `electron` o runtime pesanti equivalenti.
   - Tutte le capacità OS native passano esclusivamente attraverso **Rust (`src-tauri/src/`)** e i plugin ufficiali **Tauri v2** (`tauri-plugin-updater`, `tauri-plugin-dialog`, `tauri-plugin-deep-link`, `tauri-plugin-opener`, `tauri-plugin-single-instance`, ecc.).
2. **Divieto di Chiamate Dirette CORS-Bloccate dallo Scraper in WebView**:
   - È vietato eseguire scraping AnimeWorld o download stream multimediali direttamente tramite `fetch()`/`axios` dal browser della WebView quando soggetti a CORS, cookie anti-bot o header protetti (`Cookie`, `Referer`, `User-Agent`).
   - Tutte le richieste HTTP di scraping e risoluzione flussi verso AnimeWorld devono transitare per il client HTTP Rust (`reqwest` + `CookieStore` persistente) esposto via Tauri Command IPC, e i flussi video devono passare dal **Proxy HTTP locale in Rust (`127.0.0.1`)**.
3. **Divieto Assoluto di Alert/Prompt Nativi del Browser (`window.alert`, `window.confirm`, `window.prompt`)**:
   - È tassativamente vietato usare `window.alert()`, `window.confirm()`, `window.prompt()` o dialoghi di sistema non temizzati per conferme ed errori in-app.
   - Ogni richiesta di conferma (rimozione preferiti, svuotamento cronologia, annullamento batch download, conferma deep-link, logout, revoca dispositivi) deve usare esclusivamente il componente in-app **`ConfirmModal`**, preservando estetica OLED, contrasto YIQ e tipografia monospace.
4. **Divieto Assoluto di Componenti Monolitici ('God Components')**:
   - Vietato accumulare logiche eterogenee, CSS massivi e decine di sezioni in un singolo file route/pagina.
   - Separare rigorosamente UI per domini (`src/components/home/`, `anime/`, `player/`, `downloads/`, `explore/`, `history/`, `mal/`, `settings/`, `skeleton/`), logica di stato in hook/servizi (`src/services/`, `src/hooks/`), e stili dedicati (`*.module.css` o `*.styles.ts` con CSS custom properties `--kuro-*`).
5. **Divieto di Esecuzione Silenziosa di Deep-Link (`kurotv://` / `kurosync://`) & Protezione CSRF**:
   - Qualsiasi deep link (`kurosync://pair`, `kurosync://connect`, `kurotv://sync`, `kurotv://pair`, `kurotv://connect`) che comporti pairing TV o modifica dell'endpoint/credenziali KuroSync deve mostrare un `ConfirmModal` esplicito con azione e host target prima di eseguire mutazioni di rete o storage.
   - I deep-link AnimeWorld (`https://.../play/<slug>(/<episodeToken>)`) e i callback OAuth MAL (`kurotv://mal-callback`) vanno instradati nei rispettivi handler isolati senza mai innescare schermate `Not Found`.
6. **Divieto di Auto-Logout Distruttivo su Errori Offline / Rete / 5xx**:
   - È vietato cancellare token o credenziali KuroSync/MAL in presenza di timeout, errori DNS, rete offline o HTTP `5xx`. La revoca della sessione locale (`disconnect()`) è consentita **esclusivamente** su errori di autenticazione certi (`isSyncAuthError`: HTTP `401` o `403`, o `invalid_grant` su MAL senza emettere tombstone distruttivi).
7. **Divieto di Segreti Hardcoded & File Sensibili nel Repository**:
   - È fatto divieto assoluto di committare `.env`, `.env.local`, `credentials/`, chiavi Minisign (`*.key`), certificati (`*.pfx`, `*.p12`), backup (`*.enc`), token TMDB (`VITE_TMDB_READ_TOKEN`) o `Client ID` privati MAL nel codice o in `tauri.conf.json`.
8. **Divieto di Dipendenze Runtime da File Markdown (`docs/`, `PLAN.md`) o Changelog Duplicati**:
   - Vietato leggere/includere `docs/*.md`, `CHANGELOG.md` o `PLAN.md` a runtime nell'app.
   - Il changelog in-app deriva unicamente da `src/constants/changelog.ts` (`CURRENT_CHANGELOG`), generato automaticamente da `scripts/build-release.sh`, e da `manifest.releaseNotes` / `latest.json` OTA.
9. **Divieto di Spoofing `deviceType` Legacy dopo l'Aggiornamento `KuroTV_S`**:
   - `KuroTV_D` si registra e identifica verso `KuroTV_S` con **`deviceType: 'desktop'`**, `platform: 'windows' | 'linux'` e `deviceName` dinamico (hostname/OS reale, filtrando nomi generici come `"localhost"` o `"desktop"`).
10. **Divieto di Input Ricerca con Reset Spuri / Blocchi IME**:
    - I campi di ricerca ad alta frequenza (header Home) mantengono stato locale disaccoppiato con debounce controllato (`200–450ms`), preservazione intatta della query e dei filtri quando si entra in una scheda anime e si torna indietro, e zero re-render dell'intera griglia ad ogni battitura.

---

## 🛠️ 2. Stack Tecnologico & Architettura Tauri v2

### Backend Nativo Rust (`src-tauri/src/`)
- **Core Tauri v2**: gestione finestra principale (`minWidth: 960`, `minHeight: 640`), finestra mini-player PiP *Always-on-Top*, tray opzionale e gestione istanza singola (`tauri-plugin-single-instance` per forwarding deep-link su Windows/Linux).
- **HTTP Scraper Bridge (`reqwest` + `reqwest_cookie_store` / `cookie_store`)**: client HTTP asincrono condiviso con cookie jar per dominio, header realistici e gestione redirect sicura per interrogare AnimeWorld senza limitazioni CORS della WebView.
- **Local Stream Proxy (`127.0.0.1:<ephemeral_port>`)**: server HTTP locale leggero (`hyper` / `axum` / `tokio`) protetto da **token di sessione random per-avvio**, che proxa i flussi `.mp4` / `.m3u8` / segmenti `.ts` iniettando `Referer`, `Origin`, `User-Agent` e `Cookie`, con supporto completo a `Range: bytes=...` (`206 Partial Content`) per live scrubbing e seek istantaneo su HTML5 `<video>` e `hls.js`.
- **OAuth Loopback Server (`127.0.0.1:<ephemeral_port>/mal-callback`)**: listener HTTP temporaneo effimero avviato solo durante il login MyAnimeList per ricevere il `code` OAuth 2.0 PKCE dal browser di sistema, rispondere con una pagina OLED di conferma e chiudersi automaticamente dopo il callback o timeout.
- **Download Manager FIFO (`tokio` + `reqwest` streaming)**: coda sequenziale a 1 download attivo per volta, validazione `Content-Type` / magic bytes (blocco file `.m3u8` salvati come `.mp4`), scrittura atomica `.part` -> `.mp4` su cartella predefinita `app_data_dir/downloads` o cartella personalizzata selezionata tramite `tauri-plugin-dialog`, sanitizzazione anti-path-traversal e emissione eventi progresso throttled verso il frontend.
- **Storage Locale Persistente**: persistenza affidabile in `app_data_dir` (SQLite via `rusqlite` / `tauri-plugin-sql` oppure store atomico JSON/KV con mirror sincrono in memoria lato React per compatibilità con la semantica sincrona di `AppStorage` di `_KuroTV_M_ref`).
- **External Player Launcher (Fallback)**: comando Rust controllato (whitelist argomenti, zero shell injection) per aprire uno stream proxato o file locale in `mpv` o `vlc` qualora lo stream usi codec non supportati dalla WebView (es. HEVC 10-bit su Linux WebKitGTK).

### Frontend React 19 (`src/`)
- **Framework**: React 19 + TypeScript strict + Vite.
- **Routing & State**: Router client-side persistente (preservazione stato tab Home/ricerca al ritorno dai dettagli, stile `useFocusEffect` di `_KuroTV_M_ref`), `@tanstack/react-query v5` con stale-time ottimizzati (`5m` home, `10m` detail/schedule).
- **Virtualizzazione**: `@tanstack/react-virtual` per griglie e liste lunghe (ricerca, preferiti, cronologia, episodi, download) mantenendo 60+ FPS anche su cataloghi estesi.
- **Parser HTML**: `cheerio/slim` + `htmlparser2` in TypeScript puro (100% allineato ai parser testati di `_KuroTV_M_ref/src/services/scraper/parsers/`).
- **Sfondi 16:9 TMDB (Opzionale)**: `src/services/tmdb/index.ts` risolve backdrop `w1280`/`w780` tramite `VITE_TMDB_READ_TOKEN` (Bearer token solo in `.env.local` / GitHub Actions secret, mai hardcoded), con priorità animazione (`genre_ids: 16`), cache locale (`tmdb.backdrops.v1`: 7g hit / 6h miss) e fallback trasparente alle immagini AnimeWorld.

---

## 🖥️ 3. UX, Layout Tablet-Style, Navigazione & Tastiera/Mouse

1. **Left Navigation Rail Permanente (`76px`)**:
   - Replica fedele di `TabletNavigationRail.tsx` (`_KuroTV_M_ref`): posizionata a sinistra a tutta altezza su sfondo `#000000` con bordo destro `#2A2A2A` e separatore profilo/navigazione a **`64px`** (`border-bottom`).
   - In cima: pulsante **Profilo Rapido KuroSync** (avatar circolare con iniziale monospace + pallino verde/ambra stato connessione; apre `SyncProfileModal` se connesso o `SyncConnectModal` se disconnesso).
   - Sezioni principali a sole icone con tooltip hover ed etichetta accessibile, nell'ordine esatto: **Home** → **Palinsesto** (`explore`) → **MAL** (icona circolare `#2E51A2`) → **Preferiti** → **Cronologia** (nascosta dinamicamente se retention = `OFF`) → **Impostazioni**.
   - L'intestazione della Home (`HomeAppBar`) è `sticky` a **`height: 64px`**, priva del pulsante Palinsesto, con bordo inferiore perfettamente allineato al separatore a `64px` della sidebar.
2. **Layout Responsivo Desktop (`computeResponsiveLayout`)**:
   - Griglie adattive da `3` a `6+` colonne in base alla larghezza della finestra, con aspect ratio locandine `1:1.45` coerente con `AnimeCard`.
   - **Scheda Dettaglio Anime Master-Detail**: attiva automaticamente quando la finestra è larga (`width >= 900px` in stile landscape tablet), con colonna sinistra fissa/sticky (`~35%`, `340–420px`) contenente locandina, titolo, badge, pulsanti `RIPRODUCI`/`PREFERITI`/`SCARICA`/pill `MAL` e tabella metadati, e colonna destra (`~65%`) con trama, selettore server/batch e griglia episodi `4–8` colonne. Sotto `900px` ripiega fluidamente a layout verticale a colonna singola.
3. **Ergonomia Desktop (Mouse, Hover, Wheel, Hero/Raccomandati & Ricerca)**:
   - Stati `:hover` e `:focus-visible` nitidi con bordo primario `#E50914` (o accento tema attivo). Nei caroselli orizzontali **non** intercettare `deltaY` con la rotellina verticale del mouse (che deve scorrere solo la pagina): lo scorrimento orizzontale avviene con frecce laterali cliccabili al passaggio del mouse, trackpad/`deltaX` o `Shift + rotellina`. `.carouselTrack` riserva padding verticale (`padding: 8px 4px 10px; margin: -8px -4px 0;`) affinché il bordo superiore e l'ombra delle card evidenziate non vengano tagliati, e `.tabPane` / `.heroContainer` / `.section` mantengono `flex-shrink: 0` contro il collasso flexbox in WebKitGTK.
   - **Hero Banner & Raccomandati 16:9**: entrambi in formato `16:9` con backdrop TMDB prioritari (fallback AnimeWorld) e overlay sfumati leggeri per preservare vividezza delle copertine e leggibilità del testo.
   - **Ricerca Desktop & Filtri**: `FilterBottomSheet` adattato a desktop (`.dialog[open] { display: flex; }`, `flex-shrink: 0` anti-compressione WebKitGTK, griglia `2×2` per Audio/Stato/Formato/Ordinamento e griglia generi con ricerca rapida). I risultati di ricerca usano `useInfiniteQuery` con paginazione robusta (`search.parser.ts`), deduplicazione tra pagine, pulsante `CARICA ALTRI RISULTATI` e `IntersectionObserver`.
   - Scorciatoie da tastiera globali (disattivate dentro `<input>`/`<textarea>`): `Ctrl+K` / `/` focus ricerca, `Esc` chiude modali o ricerca/fullscreen, `Alt+Left` / tasto Indietro del mouse per navigare indietro preservando lo stato della Home.
   - Tutta la UI mantiene la tipografia monospace con titoli, badge, pulsanti ed etichette in **CAPS LOCK** e aree cliccabili comode (`>= 40–44px`).

---

## 🎬 4. Video Player Desktop (`<video>` + `hls.js` + Proxy Rust + Fallback `mpv`/`VLC`)

1. **Motore & Proxy Locale**:
   - Risoluzione stream da AnimeWorld Server 9 (prioritario 1080p MP4) o server secondari HLS/MP4.
   - Tutti gli stream remoti passano per `http://127.0.0.1:<port>/stream?...&token=<session_token>` in modo che HTML5 `<video>` e `hls.js` ricevano sempre `Access-Control-Allow-Origin`, `Range` (`206 Partial Content`) e gli header `Referer`/`Cookie`/`User-Agent` richiesti dall'host video.
   - Gli episodi scaricati in locale hanno priorità assoluta (`LOCALE / OFFLINE` badge nell'OSD) e non effettuano richieste di rete.
   - Pulsante discreto nell'header/menu server del player per **"APRI IN PLAYER ESTERNO (`MPV` / `VLC`)"** in caso di codec non supportato da WebKitGTK/WebView2 o preferenza utente.
2. **Controlli Desktop, Scorciatoie & OSD**:
   - Singolo click / movimento mouse mostra l'OSD con auto-hide a `3.5–4s` (congelato durante scrubbing o hover sui controlli); doppio click o `F` commuta il Fullscreen nativo Tauri (`window.setFullscreen`).
   - Tastiera player: `Space`/`K` Play/Pausa, `←`/`→` seek `±10s` (o `J`/`L`), `↑`/`↓` volume (`0–100%` persistito localmente), `M` mute, `N` episodio successivo, `P` episodio precedente, `S` attiva skip AniSkip se visibile.
   - **Floating Time-Scrubbing HUD OLED & Timeline Capitoli YouTube**:
     - Segmentazione visiva `PlayerTimeline` con `computeTimelineChapters` & `findChapterAtTime` per `[SIGLA INIZIALE]` (`#FBBF24`), `[SIGLA FINALE]` (`#A78BFA`), `[RECAP]` (`#38BDF8`), `[POST-CREDITS]` (`#34D399`) e colore tema primario per `[EPISODIO]`.
     - Hover/drag sulla barra mostra bolla OLED con orario target monospace, delta colorato (`+02:45` / `-01:10`), badge capitolo e miniatura frame (per file locali o seek preview sicura).
3. **AniSkip & Picture-in-Picture Desktop**:
   - Stessa macchina a stati di `_KuroTV_M_ref/src/services/aniskip/index.ts` (`computeAniSkipOverlayState`): `'SALTA'` vs `'PROSSIMO'` mutuamente esclusivi (sostituzione diretta su ending entro `5s` dalla fine, altrimenti `'PROSSIMO'` dopo la sigla), durata configurabile (`5s`–`60s` / `∞`), modalità `OFF` / `MANUALE` / `AUTO`.
   - **PiP Desktop**: finestra secondaria Tauri compatta `alwaysOnTop`, ridimensionabile e priva di decorazioni superflue (o mini-player floating in-app) con pausa/ripristino stato sincronizzato.
4. **Stall Recovery & Salvaguardia Unmount**:
   - State machine `playback-state.ts`: distinzione pausa utente vs buffering, `soft_kick` a `5s`, pulsante `RICARICA STREAM` a `6s`, reload stream a `11s`, e ref `hasNavigatedRef` per impedire scritture a `0s` al cambio episodio.

---

## 🎨 5. Design System OLED Puro (`#000000`), Temi Dinamici & YIQ

1. **Sfondo Nero Assoluto (`#000000`)**:
   - Il tema scuro usa `#000000` puro come background principale, `#0D0D0D` per card, `#171717` per superfici, `#262626` / `#2A2A2A` per bordi.
2. **5 Palette Supportate**:
   - `oled` (`#E50914`), `pikachu` (`#FAD61D`), `orchid` (`#E941FB`), `rainbow` (`#73FEC8`) e `custom` (hex configurabile), con switch istantaneo Dark OLED ↔ Light ad Alto Contrasto (`#FFFFFF` / `#F5F5F5`) al click sul tema attivo.
3. **Contrasto Dinamico YIQ**:
   - Ogni testo o icona sopra sfondi accentati (`primary`) usa `getContrastTextColor(color)` (testo `#000000` su tinte chiare come Pikachu/Rainbow, `#FFFFFF` su tinte scure).
4. **Zero CLS & Skeleton**:
   - Skeleton animati CSS (`#161616`) per Home, Palinsesto, Dettaglio Anime e Episodi per azzerare salti visivi al caricamento.

---

## 📥 6. Download Offline Desktop

1. **Coda FIFO Sequenziale (1 Download Attivo)**: evita rate-limit AnimeWorld e saturazione socket.
2. **Storage & Scelta Cartella**: cartella predefinita in `app_data_dir/downloads/<animeId>/ep_<num>.mp4` oppure cartella personalizzata selezionata tramite `tauri-plugin-dialog` (`open({ directory: true })`), con controllo spazio libero su disco (`sysinfo` / `fs2` in Rust).
3. **Schermata `SCARICATI`**: replica esatta della gerarchia di `KuroTV_M`: barra uso spazio disco, sezione `EPISODI SALVATI` e sezione `IN CORSO & IN CODA` raggruppata per serie con annullamento singolo o batch protetto da `ConfirmModal`.

---

## ☁️ 7. Sincronizzazione KuroSync (`KuroTV_S`) & Device Identity

1. **Identità Dispositivo (`deviceType: 'desktop'`)**:
   - Invia `deviceType: 'desktop'`, `platform: 'windows' | 'linux'` (rilevati a runtime da Rust `std::env::consts::OS`), e `deviceName` leggibile (hostname/modello OS da Rust).
2. **Efficienza Cloudflare Free-Tier D1**:
   - Debounce del playback a **45–60 secondi** (`>= 45000ms`), con flush immediato su pausa, fine episodio (`>= 90%` o ending), cambio puntata e chiusura app/player (`tauri::WindowEvent::CloseRequested`).
   - Cursori `lastSyncTimestamp` strettamente scoped per `profileId` e provenienti unicamente dal `serverTime` restituito da `GET /api/sync/pull` (mai `Date.now()` locale).
   - Cache `SYNC_KNOWN_TOMBSTONES` + `prunePendingMutationsAgainstTombstones` + dominanza tombstones in `mergeLocalAndRemote()`.
3. **Flussi di Connessione & Gestione Accessi**:
   - Connessione tramite URL + Master Password (con selettore profili Netflix-style), incolla link/stringa QR o decodifica immagine QR (`jsQR` / Rust `rqrr`), switch profilo atomico senza logout (`pullDelta(0)` prima di mutare lo storage locale), creazione profili in-app, autorizzazione Android TV (codice 6 caratteri) e gestione sessioni Web/Desktop/Mobile/TV (`GET/PUT/DELETE /api/devices`).
   - La sezione `GESTIONE ACCESSI` (route `settings-subpage/devices`) **non** appare nell'hub principale Impostazioni: risiede esclusivamente dentro `SINCRONIZZAZIONE` (pulsante nella card KuroSync), è visibile e accessibile solo a sessione KuroSync attiva (`syncStatus.isConnected`), e con utente disconnesso la route ripiega su `SyncSettingsPageView`.

---

## 📊 8. Integrazione MyAnimeList (API v2, OAuth 2.0 PKCE)

1. **OAuth PKCE Desktop**: `code_challenge_method=plain`, zero `Client ID` privati hardcoded (configurabile dall'utente in-app, fallback opzionale `VITE_MAL_CLIENT_ID`). Usa primariamente il **server loopback HTTP locale Rust (`http://127.0.0.1:<port>/mal-callback`)** con supporto aggiuntivo al deep-link `kurotv://mal-callback` (`tauri-plugin-deep-link`) e fallback copia/incolla URL.
2. **Invariante `detail.malId`**: mai usare `detail.anilistId` verso MAL.
3. **Scope & Isolamento**: chiavi locali isolate per profilo (`local` vs `<profileId>`), highwater locale (`MAL_WATCHED_HIGHWATER`), `autoSyncMode` (`off` | `episodes` | `completed_only`), soglia *Watching* `1–24` (default `3`), e sincronizzazione su KuroSync limitata **esclusivamente** a `malAuth` (+ tombstone `'mal_auth'`) e `sharedSettings.malSettings`.

---

## 🚀 9. Pipeline OTA (`tauri-plugin-updater` + R2 `/desktop/`), Sicurezza & Backup

1. **Worker & Bucket Isolati**:
   - L'app desktop interroga gli aggiornamenti esclusivamente su `https://kuro-tv.<subdomain>.workers.dev/desktop/latest.json` (read-only, autenticato tramite `X-OTA-Token` / `Authorization: Bearer`).
   - Il Cloudflare Worker unificato (`workers/kuro-tv/src/index.ts`) applica Positive Whitelist per TV (`/`), Mobile (`/mobile/`) e Desktop (`/desktop/`), verifica token **constant-time** via Web Crypto `timingSafeEqual` e risponde tassativamente `403 Forbidden` su qualsiasi path contenente `secure-backups`.
2. **Firme Minisign, Release Pulite & Script (`scripts/`)**:
   - **Windows**: solo installer NSIS (`-setup.exe`, **niente `.msi`**).
   - **Linux**: `.AppImage` (con `bundleMediaFramework: true` e runtime GStreamer verificato in CI su `libgstautodetect.so`), `.deb` e `.rpm`.
   - **GitHub Releases**: **solo gli installer** (niente `.sig`, `latest.json` o `manifest.json`).
   - **Cloudflare R2 (`/desktop/`)**: installer + `latest.json` + `manifest.json` (firme Minisign incorporate inline in `latest.json`, niente `.sig` standalone).
   - I segreti (chiave privata Minisign, eventuali certificati `.pfx`, `.env.local`) vengono salvati cifrati client-side con AES-256-CBC (PBKDF2 100k iterazioni) tramite `./scripts/backup-secrets-r2.sh` nel bucket reale **`kuro-tv`** sotto **`desktop/secure-backups/`**.
3. **Runtime Linux AppImage & Hardening Corrente**:
   - `src-tauri/src/main.rs` imposta di default `WEBKIT_DISABLE_DMABUF_RENDERER=1` quando `APPIMAGE` è definita e la variabile non è già valorizzata dall'utente.
   - `validate_upstream_url` condivisa tra `stream_proxy.rs` e `downloader.rs` blocca SSRF verso loopback/RFC1918/link-local/metadata anche sui redirect; CORS del proxy locale ristretto alle sole origin WebView/Tauri fidate.
   - Impostazioni organizzate in Hub & Spoke a tutta larghezza desktop (`container: settings-page / inline-size`, senza `max-width` rigidi che restringono `.pageContainer` in flex column): `SettingsHubView` espone 8 card bilanciate (`1 → 2 → 4` colonne: 7 sottopagine + scorciatoia `MYANIMELIST`), sottopagine multi-colonna (`cardsGrid` / `splitColumns`) con `devices` annidata dentro `sync` (vedi §7.3), `UpdateModal` e `detect_external_players`.
   - `relaunch_app` (`src-tauri/src/lib.rs`) **non** si limita a `app.restart()`: risolve il binario reale tramite `resolve_relaunch_executable()` (preferendo `$APPIMAGE` su Linux al posto del mount temporaneo `/tmp/.mount_*`), avvia un helper detached senza interpolazione di stringa (argomenti posizionali `/bin/sh` su Unix, PowerShell `CREATE_NO_WINDOW` con env vars su Windows) che attende la terminazione del PID precedente prima di rilanciare l'eseguibile — evitando la race condition con `tauri-plugin-single-instance` — ed esce con `app.exit(0)` (fallback `app.restart()` se lo spawn fallisce).

---

## 🧪 10. Standard di Test & Verifica Qualità

Prima di ogni commit, push o release, eseguire e verificare senza errori:

```bash
# 1. Verifica Worker Cloudflare (se modificato)
npm --prefix workers/kuro-tv run typecheck
(cd workers/kuro-tv && npx wrangler deploy --dry-run)

# 2. Verifica Frontend TypeScript & Test Suite
npm run typecheck
npm test
npm run build

# 3. Verifica Backend Rust (unit test proxy, scraper client, downloader, path safety)
cargo check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# 4. Verifica Packaging Tauri (senza firma/upload in dev)
npx tauri build --debug --no-bundle
```
