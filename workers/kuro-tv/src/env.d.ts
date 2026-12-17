/**
 * Ambient secret declarations merged with `wrangler types` output (`worker-configuration.d.ts`).
 * Secrets are provisioned via `wrangler secret put OTA_SECRET_TOKEN` and never committed.
 */
interface Env {
  OTA_SECRET_TOKEN?: string;
}
