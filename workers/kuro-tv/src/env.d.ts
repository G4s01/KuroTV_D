/**
 * Ambient secret & binding declarations merged with `wrangler types` output (`worker-configuration.d.ts`).
 * Secrets are provisioned via `wrangler secret put` and never committed.
 *
 * Resolution order in `src/index.ts`:
 * - R2 bucket binding: `RELEASES_BUCKET || R2_BUCKET` (`R2_BUCKET` is generated from `wrangler.jsonc`).
 * - Secret token: `KURO-TV_SECRET_TOKEN` -> `KURO_TV_SECRET_TOKEN` -> `OTA_SECRET_TOKEN`.
 */
interface Env {
  RELEASES_BUCKET?: R2Bucket;
  'KURO-TV_SECRET_TOKEN'?: string;
  KURO_TV_SECRET_TOKEN?: string;
  OTA_SECRET_TOKEN?: string;
  ENVIRONMENT?: string;
}
