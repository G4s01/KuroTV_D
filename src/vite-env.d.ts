/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_UPDATE_MANIFEST_URL?: string;
  readonly VITE_OTA_TOKEN?: string;
  readonly VITE_KURO_TV_SECRET_TOKEN?: string;
  readonly VITE_MAL_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
