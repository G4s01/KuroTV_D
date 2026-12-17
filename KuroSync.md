# ⚡ Prompt & Specifica Tecnica per Estendere KuroTV_S al Supporto `deviceType: 'desktop'` (`KuroTV_D`)

> Usa questo file come prompt diretto nella repository **KuroTV_S** per aggiungere il supporto nativo al client desktop **KuroTV_D** (`deviceType: 'desktop'`, `platform: 'windows' | 'linux'`) mantenendo il 100% della retrocompatibilità con **KuroTV_M**, **KuroTV_T**, **Web Console**, **Cloudflare Workers + D1** e **Docker (`node:sqlite`)**.

---

## 📋 Prompt Pronto da Incollare in KuroTV_S

```markdown
Dobbiamo aggiungere a `KuroTV_S` il supporto di prima classe per il nuovo client desktop `KuroTV_D` (Windows & Linux, Rust + Tauri v2), che si registra e autentica con `deviceType: 'desktop'` e `platform: 'windows' | 'linux'` (oltre a nomi dispositivo dinamici come `"Arch Linux Desktop"` o `"Windows 11 PC"`).

Oggi lo schema D1 (`src/worker/schema.ts`) limita `devices.device_type` a `CHECK(device_type IN ('mobile', 'tv', 'web'))`. Dobbiamo estendere il backend, lo SDK `@kurosync/sync-client`, la Web Console React e la suite di test Vitest rispettando tutte le regole di `AGENTS.md` (migrazioni D1 + allineamento `schema.ts`, `db.batch <= 50`, zero segreti hardcoded, CAPS LOCK UI, icone semantiche).

Esegui le seguenti modifiche in modo completo e verificato:

### 1. Database D1 & Schema (`migrations/` + `src/worker/schema.ts`)
- Crea la nuova migrazione `migrations/0005_desktop_device_type.sql`:
  - Ricostruisci in modo sicuro la tabella `devices` (come già fatto per `tombstones` in `migrations/0003_mal_auth.sql`):
    - Crea `devices_new` con tutte le colonne esistenti (`id`, `profile_id REFERENCES profiles(id) ON DELETE CASCADE`, `name`, `device_type TEXT NOT NULL CHECK(device_type IN ('mobile', 'tv', 'web', 'desktop'))`, `platform`, `token_hash TEXT NOT NULL UNIQUE`, `last_seen_at`, `created_at`, `revoked_at`).
    - Copia tutte le righe esistenti da `devices` in `devices_new` (`INSERT INTO devices_new (...) SELECT ... FROM devices`).
    - Esegui `DROP TABLE devices;` e `ALTER TABLE devices_new RENAME TO devices;`.
    - Ricrea tutti gli indici esistenti su `devices` (verifica quelli presenti in `migrations/0001_init.sql` e `src/worker/schema.ts`, es. `idx_devices_profile`, `idx_devices_token_hash`, ecc.).
- Aggiorna `src/worker/schema.ts`:
  - `export type DeviceType = 'mobile' | 'tv' | 'web' | 'desktop';`
  - Aggiorna il vincolo `CHECK(device_type IN ('mobile', 'tv', 'web', 'desktop'))` in `INIT_SCHEMA_SQL`.

### 2. Route Worker & Privilegi (`src/worker/routes/*` & `src/worker/middleware/auth.ts`)
- Verifica ogni punto in cui `device_type` viene controllato o inserito:
  - `src/worker/middleware/auth.ts`: `'desktop'` è un dispositivo client applicativo (NON `'web'`). Quindi `requestedProfileId` override (`X-Profile-Id` / `?profileId=` / `body.profileId`) deve restare riservato a `device.device_type === 'web'`, mentre `'desktop'` usa esclusivamente il `profile_id` associato al token (e può cambiarlo atomicamente via `POST /api/auth/switch-profile`).
  - `src/worker/routes/auth.ts`:
    - `handleDeviceLogin` (`/api/device-login`, `/api/auth/device-login`): accetta e normalizza `deviceType` tra `'mobile' | 'tv' | 'desktop'` (default `'mobile'`, e rifiuta con `400` eventuali `deviceType` non validi o `'web'`), preservando `platform` (`'windows'`, `'linux'`, `'android'`, ecc.) e `deviceName` (`"KuroTV Desktop"` come fallback se `deviceType === 'desktop'` e `deviceName` mancante).
    - `handleExchange` (`/api/exchange`, `/api/auth/exchange`): accetta e salva `deviceType` `'desktop'` quando passato dal client desktop durante lo scambio di un QR token, preservando `platform` (`'windows'` / `'linux'`).
    - `handleCreateQrToken` (`/api/qr-token`, `/api/auth/qr-token`): mantieni il supporto esistente; opzionalmente supporta metadati `deviceType` / `platform` se passati nel body o lascia che vengano sovrascritti al momento di `exchange`.
  - `src/worker/routes/pair.ts`:
    - `POST /api/pair/start`: consenti `normalizedType` tra `'tv' | 'mobile' | 'desktop'` (default `'tv'`, e default `platform` coerente).
    - `POST /api/pair/approve`: verifica che una sessione con `device_type === 'desktop'` possa approvare un pairing TV esattamente come `'mobile'` e `'web'`.
  - `src/worker/routes/devices.ts`:
    - Assicura che `GET /api/devices?deviceType=desktop`, `DELETE /api/devices/revoked?deviceType=desktop`, `PUT/PATCH /api/devices/:id` (rename e riassegnazione profilo) e `DELETE /api/devices/:id` funzionino integralmente per `'desktop'`, mentre `POST /api/devices/revoke-web` continua a revocare esclusivamente `device_type = 'web'`.
  - `src/worker/routes/admin.ts`:
    - Mantieni `/api/admin/*` strettamente bloccato (`403`) per `deviceType !== 'web'` (quindi anche `'desktop'` non può accedere a `/api/admin/*`).
    - In `GET /api/admin/stats`: aggiungi il conteggio `desktop`:
      `SUM(CASE WHEN revoked_at IS NULL AND device_type = 'desktop' THEN 1 ELSE 0 END) AS desktop`
      e includi `desktop: toCount(devRow.desktop)` in `counts.devices`.
  - `src/worker/routes/mal.ts`:
    - Verifica che tutte le guardie `deviceType === 'web'` vs non-web trattino `'desktop'` come client app scoped al proprio `profile_id` (identico a `'mobile'`).

### 3. Shared SDK (`packages/sync-client`)
- `packages/sync-client/src/types.ts`:
  - Aggiorna `DeviceType`: `'mobile' | 'tv' | 'web' | 'desktop'` (o ovunque `deviceType` sia tipizzato come `"mobile" | "tv" | "web"`).
  - Aggiorna `LoginDeviceRequest`, `ExchangeTokenRequest`, `StartPairingRequest`, `AdminStatsResponse` (`counts.devices.desktop?: number`).
- `packages/sync-client/src/client.ts`:
  - Verifica che `listDevices`, `purgeRevokedDevices`, `loginDevice`, `exchangeToken`, `startPairing` supportino senza errori `'desktop'` e `platform: 'windows' | 'linux'`.

### 4. Web Console React (`src/client/*` — Stile OLED/Light & CAPS LOCK)
- `src/client/api.ts`: aggiungi `'desktop'` ai tipi `DeviceType`, `DeviceRecord.device_type`, `listDevices` e `purgeRevokedDevices`.
- `src/client/components/Icons.tsx`: aggiungi un'icona vettoriale dedicata `DesktopIcon` (monitor desktop con base, stile stroke coerente con `TvIcon` e `MobileIcon`).
- `src/client/views/Dashboard/DevicesView.tsx`:
  - Aggiorna `DeviceTypeFilter` a `'' | 'mobile' | 'tv' | 'desktop' | 'web'`.
  - Aggiorna `PLATFORM_ORDER` a `['mobile', 'tv', 'desktop', 'web']`.
  - In `platformGroupLabel`: `'desktop'` -> `'DESKTOP (KUROTV_D)'`.
  - In `getDeviceIcon` / filtri / pulsanti filtro / badge piattaforma: gestisci `'desktop'` con `DesktopIcon` e colore semantico coerente (`themeVars.colors.*`, es. `info` o `warning` o `primary` rispettando il dual-theme dark/light), e consenti la modifica/riassegnazione profilo su `'desktop'` (`device.device_type !== 'web'`).
- `src/client/views/Dashboard/ProfilesView.tsx`:
  - Aggiorna il bucket di conteggio dispositivi per profilo aggiungendo `desktop` accanto a `mobile` e `tv`, mostrando il badge/contatore `DESKTOP` con `DesktopIcon` quando > 0 (o nella card riepilogo dispositivi del profilo).
- `src/client/views/Dashboard/SettingsView.tsx` (e/o card admin):
  - Mostra anche il contatore dispositivi `DESKTOP` nelle statistiche D1 admin se presenti i breakdown per piattaforma.

### 5. Test & Verifiche Obbligatorie
- Aggiorna ed estendi la suite `test/` (inclusi `test/tier1-feature-coverage/*`, `test/client-sdk/*`, `test/client-ui/console-ui.test.tsx`, `test/admin-maintenance.test.ts`):
  - Test login `deviceType: 'desktop'` con `platform: 'linux'` e `'windows'`.
  - Test exchange QR token verso `deviceType: 'desktop'`.
  - Test approvazione pairing TV (`POST /api/pair/approve`) da un token `desktop`.
  - Test switch profilo (`POST /api/auth/switch-profile`) e isolamento `X-Profile-Id` (bloccato/ignorato per `desktop`, riservato a `web`) e `403` su `/api/admin/*` per `desktop`.
  - Test `GET /api/devices?deviceType=desktop`, `GET /api/admin/stats` (`counts.devices.desktop`) e rendering `DevicesView` / `ProfilesView` per `'desktop'`.
  - Test su Docker / `node:sqlite` (`test/server/node-server.test.ts`) per verificare che la migrazione `0005_desktop_device_type.sql` si applichi correttamente anche sul database SQLite locale self-hosted.
- Prima di concludere, esegui e verifica con successo tutti i controlli richiesti da `AGENTS.md`:
  - `npx wrangler d1 migrations apply DB --local`
  - `npm run typecheck`
  - `npm run build`
  - `npm run build:docker`
  - `npm test`
  - `npx wrangler deploy --dry-run`
- Quando sei pronto per il deploy remoto su Cloudflare, applica prima la migrazione remota (`npx wrangler d1 migrations apply DB --remote`) tramite `npm run deploy`.
```

---

## 🔍 Riepilogo Impatti su `KuroTV_S` (Riferimenti Verificati in `_KuroTV_S_ref`)

| Area | File Verificati in `_KuroTV_S_ref` | Modifica Necessaria |
|---|---|---|
| **Migrazioni D1** | `migrations/0001_init.sql`, `migrations/0003_mal_auth.sql` | Nuova `migrations/0005_desktop_device_type.sql` con rebuild sicuro della tabella `devices` |
| **Schema D1** | `src/worker/schema.ts` (L26, L191) | `DeviceType = 'mobile' \| 'tv' \| 'web' \| 'desktop'` + `CHECK` constraint |
| **Auth & Exchange** | `src/worker/routes/auth.ts` (L134–200, L268–356) | Accettare/validare `'desktop'` su login & QR exchange |
| **TV Pairing** | `src/worker/routes/pair.ts` (L32–33, L200+) | Supporto `'desktop'` in start/approve pairing |
| **Devices & Admin** | `src/worker/routes/devices.ts`, `src/worker/routes/admin.ts` (L48–50, L86–92) | Filtro `'desktop'` e contatore `counts.devices.desktop` |
| **Sync Client SDK** | `packages/sync-client/src/types.ts`, `client.ts` | Estendere `DeviceType` e request/response types |
| **Web Console UI** | `src/client/api.ts`, `components/Icons.tsx`, `DevicesView.tsx`, `ProfilesView.tsx` | `DesktopIcon`, gruppo `DESKTOP (KUROTV_D)`, filtro e contatori profilo |
| **Test Suite** | `test/tier1-feature-coverage/*`, `test/client-ui/console-ui.test.tsx`, `test/server/node-server.test.ts` | Copertura end-to-end Worker D1 + `node:sqlite` + React UI |
