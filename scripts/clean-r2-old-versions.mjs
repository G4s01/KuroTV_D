#!/usr/bin/env node
/**
 * KuroTV Desktop - Cloudflare R2 Storage Cleanup Tool
 *
 * Scans the private Cloudflare R2 bucket ('kuro-tv') and purges stale
 * versioned desktop artifacts inside `desktop/` to minimize storage bloat.
 *
 * Preserves strictly:
 * - TV files (tv/* including tv/manifest.json and tv/latest-*.apk) & legacy root aliases
 * - Mobile files (mobile/* including mobile/manifest.json and mobile/latest.apk)
 * - desktop/latest.json
 * - desktop/manifest.json
 * - desktop/latest-* (canonical latest updater/installer binaries & .sig)
 * - secure-backups/*, tv/secure-backups/*, mobile/secure-backups/*, desktop/secure-backups/*
 *
 * Usage:
 *   node scripts/clean-r2-old-versions.mjs [--dry-run] [--yes] [bucket-name]
 */

import fs from 'fs';
import path from 'path';
import https from 'https';
import { fileURLToPath, URL } from 'url';
import readline from 'readline';

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore read errors
  }
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(path.join(rootDir, '.env.local'));
loadEnvFile(path.join(rootDir, '.env'));

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const autoConfirm = args.includes('--yes') || args.includes('-y');
const targetBucketsFromArgs = args.filter((a) => !a.startsWith('-'));

const privateBucket = process.env.R2_PRIVATE_BUCKET_NAME || 'kuro-tv';

const bucketsToClean =
  targetBucketsFromArgs.length > 0 ? targetBucketsFromArgs : [privateBucket].filter(Boolean);

export const PROTECTED_KEYS = new Set([
  'manifest.json',
  'latest.apk',
  'tv/manifest.json',
  'tv/latest.apk',
  'tv/latest-arm64-v8a.apk',
  'tv/latest-armeabi-v7a.apk',
  'tv/latest-x86_64.apk',
  'mobile/manifest.json',
  'mobile/latest.apk',
  'desktop/latest.json',
  'desktop/manifest.json',
  'desktop/latest-linux-x86_64.AppImage',
  'desktop/latest-linux-x86_64.deb',
  'desktop/latest-linux-x86_64.rpm',
  'desktop/latest-windows-x86_64.exe',
]);

export function isDeletableOldDesktopVersion(key) {
  if (!key || typeof key !== 'string') return false;
  if (PROTECTED_KEYS.has(key)) return false;
  if (
    key.startsWith('secure-backups/') ||
    key.startsWith('tv/secure-backups/') ||
    key.startsWith('mobile/secure-backups/') ||
    key.startsWith('desktop/secure-backups/') ||
    key.toLowerCase().includes('secure-backups/')
  ) {
    return false;
  }

  // Strictly protect TV and Mobile prefixes before any matching
  if (key.startsWith('tv/') || key.startsWith('mobile/')) return false;

  // Only inspect versioned desktop artifacts under desktop/ (never touch TV or Mobile keys)
  if (!key.startsWith('desktop/')) return false;
  if (key.startsWith('desktop/latest-')) return false;

  if (/^desktop\/(?:kurotv[_-]d(?:esktop)?[-_]v|KuroTV[_-]D[_-]\d).*\.(?:exe|msi|AppImage|deb|rpm|zip|tar\.gz)(?:\.sig)?$/i.test(key)) {
    return true;
  }

  return false;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function listBucketObjects(bucket) {
  const accountId = process.env.R2_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const endpoint =
    process.env.R2_ENDPOINT_URL || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

  if (accountId && apiToken) {
    try {
      const items = [];
      let cursor = '';
      do {
        const query = new URLSearchParams({ prefix: 'desktop/' });
        if (cursor) query.set('cursor', cursor);
        const targetUrl = new URL(
          `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}/objects?${query.toString()}`
        );

        const res = await new Promise((resolve, reject) => {
          https
            .get(
              targetUrl,
              {
                headers: {
                  Authorization: `Bearer ${apiToken}`,
                  'User-Agent': 'KuroTV-Desktop-R2-Cleaner',
                },
              },
              (res) => {
                let data = '';
                res.on('data', (chunk) => (data += chunk));
                res.on('end', () => {
                  if (res.statusCode >= 200 && res.statusCode < 300) {
                    try {
                      resolve(JSON.parse(data));
                    } catch (e) {
                      reject(e);
                    }
                  } else {
                    reject(new Error(`HTTP ${res.statusCode}: ${data}`));
                  }
                });
              }
            )
            .on('error', reject);
        });

        const rawItems = res.result || [];
        for (const obj of rawItems) {
          items.push({ key: obj.key, size: obj.size || 0 });
        }
        cursor = res.result_info?.cursor || '';
      } while (cursor);

      return { source: 'cf-api', items, accountId, apiToken };
    } catch (err) {
      console.warn(`[Cleanup] Cloudflare API list failed for '${bucket}': ${err.message}. Trying S3 fallback...`);
    }
  }

  if (accessKeyId && secretAccessKey && endpoint) {
    try {
      const { S3Client, ListObjectsV2Command } = await import('@aws-sdk/client-s3');
      const s3 = new S3Client({
        region: 'auto',
        endpoint,
        forcePathStyle: true,
        credentials: { accessKeyId, secretAccessKey },
      });

      const items = [];
      let continuationToken = undefined;
      do {
        const cmd = new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: 'desktop/',
          ContinuationToken: continuationToken,
        });
        const res = await s3.send(cmd);
        if (res.Contents) {
          for (const item of res.Contents) {
            if (item.Key) {
              items.push({ key: item.Key, size: item.Size || 0 });
            }
          }
        }
        continuationToken = res.NextContinuationToken;
      } while (continuationToken);

      return { source: 's3', items, s3 };
    } catch (err) {
      console.warn(`[Cleanup] S3 list failed for '${bucket}': ${err.message}`);
    }
  }

  return { source: 'none', items: [] };
}

async function deleteBucketObject(bucket, key, listContext) {
  if (listContext.source === 's3' && listContext.s3) {
    const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
    await listContext.s3.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );
    return;
  }

  if (listContext.source === 'cf-api') {
    const { accountId, apiToken } = listContext;
    const encodedKey = key.split('/').map(encodeURIComponent).join('/');
    const targetUrl = new URL(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}/objects/${encodedKey}`
    );

    await new Promise((resolve, reject) => {
      const req = https.request(
        targetUrl,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'User-Agent': 'KuroTV-Desktop-R2-Cleaner',
          },
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            if (res.statusCode >= 200 && res.statusCode < 300) resolve();
            else reject(new Error(`HTTP ${res.statusCode}: ${data}`));
          });
        }
      );
      req.on('error', reject);
      req.end();
    });
    return;
  }

  throw new Error(`Nessun client configurato per eliminare '${key}' da '${bucket}'`);
}

async function confirmPrompt(message) {
  if (autoConfirm) return true;
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(`${message} [y/N]: `, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase() === 'y' || answer.trim().toLowerCase() === 'yes');
    });
  });
}

async function main() {
  console.log('╔═══════════════════════════════════════════════════════════════════╗');
  console.log('║        KuroTV Desktop - Cloudflare R2 Storage Cleanup Tool        ║');
  console.log('║       Rimozione Versioni Desktop Obsolete (prefisso desktop/)     ║');
  console.log('╚═══════════════════════════════════════════════════════════════════╝\n');

  if (isDryRun) {
    console.log('🔍 MODALITÀ DRY-RUN ATTIVA: Nessun file verrà effettivamente eliminato.\n');
  }

  let totalDeletedCount = 0;
  let totalFreedBytes = 0;

  for (const bucket of bucketsToClean) {
    console.log(`📦 Scansione prefisso 'desktop/' nel bucket '${bucket}'...`);
    const listResult = await listBucketObjects(bucket);

    if (listResult.source === 'none') {
      console.log(`⚠️  Impossibile elencare gli oggetti del bucket '${bucket}'. Verifica credenziali in .env.local o .env.\n`);
      continue;
    }

    const allObjects = listResult.items;
    const deletableObjects = allObjects.filter((item) => isDeletableOldDesktopVersion(item.key));

    console.log(`  Oggetti sotto desktop/: ${allObjects.length}`);
    console.log(`  Versioni vecchie da eliminare: ${deletableObjects.length}`);

    if (deletableObjects.length === 0) {
      console.log(`  ✅ Il prefisso 'desktop/' in '${bucket}' è già pulito.\n`);
      continue;
    }

    let bucketFreedBytes = 0;
    console.log('\n  File identificati per la rimozione:');
    for (const obj of deletableObjects) {
      bucketFreedBytes += obj.size;
      console.log(`   - 🗑️  ${obj.key.padEnd(50)} (${formatBytes(obj.size)})`);
    }
    console.log(`  Spazio totale recuperabile in '${bucket}': ${formatBytes(bucketFreedBytes)}\n`);

    if (isDryRun) {
      console.log(`  [DRY-RUN] Pulizia di '${bucket}' saltata.\n`);
      continue;
    }

    const confirmed = await confirmPrompt(
      `  Confermi l'eliminazione definitiva di questi ${deletableObjects.length} file da '${bucket}'?`
    );
    if (!confirmed) {
      console.log(`  Operazione annullata per '${bucket}'.\n`);
      continue;
    }

    for (const obj of deletableObjects) {
      try {
        await deleteBucketObject(bucket, obj.key, listResult);
        console.log(`   ✔ Eliminato: ${obj.key}`);
        totalDeletedCount++;
        totalFreedBytes += obj.size;
      } catch (err) {
        console.error(`   ❌ Errore durante l'eliminazione di ${obj.key}:`, err.message);
      }
    }
    console.log(`  ✅ Pulizia bucket '${bucket}' completata!\n`);
  }

  console.log('═══════════════════════════════════════════════════════════════════');
  if (isDryRun) {
    console.log('Simulazione completata.');
  } else {
    console.log('Pulizia completata con successo!');
    console.log(` - File eliminati: ${totalDeletedCount}`);
    console.log(` - Spazio liberato su Cloudflare R2: ${formatBytes(totalFreedBytes)}`);
  }
  console.log('═══════════════════════════════════════════════════════════════════');
}

const isMainModule =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  main().catch((err) => {
    console.error('\n❌ Errore irreversibile:', err.message || err);
    process.exit(1);
  });
}
