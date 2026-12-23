/**
 * KuroTV - Unified Secure Cloudflare Worker for Multi-Platform Private R2 OTA Delivery
 * Worker Name: kuro-tv
 *
 * Serves protected release manifests and binaries from a private Cloudflare R2 bucket:
 * 1. Health check (public):
 *    - GET /, GET /health
 * 2. KuroTV (Android TV Client — isolated tv/ prefix):
 *    - GET /tv/manifest.json
 *    - GET /tv/<file>.apk
 * 3. KuroTV Legacy Root Aliases (TV migration — checks tv/ first, falls back to root):
 *    - GET /manifest.json
 *    - GET /<file>.apk
 *    - GET /download/<file>.apk
 * 4. KuroTV Mobile (Android Touch Client — isolated mobile/ prefix):
 *    - GET /mobile/manifest.json
 *    - GET /mobile/<file>.apk
 * 5. KuroTV Desktop (Windows & Linux Tauri v2 Client — isolated desktop/ prefix):
 *    - GET /desktop/latest.json (tauri-plugin-updater manifest)
 *    - GET /desktop/manifest.json (unified Kuro ecosystem metadata)
 *    - GET /desktop/<file>.{exe,msi,AppImage,deb,rpm,zip,tar.gz}(.sig)?
 *
 * Security:
 * - Positive Whitelist per platform prefix (strict isolation: no cross-platform fallback).
 * - Explicit 403 Forbidden on secure-backups/ (root, tv/, mobile/, desktop/), dotfiles,
 *   traversal / encoded traversal attempts, backslashes, null bytes, and secret extensions.
 * - Constant-time secret verification via SHA-256 + timingSafeEqual against:
 *   KURO-TV_SECRET_TOKEN -> KURO_TV_SECRET_TOKEN -> OTA_SECRET_TOKEN.
 * - Supports both RELEASES_BUCKET and R2_BUCKET bindings.
 */

export interface Env {
  RELEASES_BUCKET?: R2Bucket;
  R2_BUCKET?: R2Bucket;
  'KURO-TV_SECRET_TOKEN'?: string;
  KURO_TV_SECRET_TOKEN?: string;
  OTA_SECRET_TOKEN?: string;
  ENVIRONMENT?: string;
}

const SAFE_APK_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_\-.]*\.apk$/;
const ALLOWED_DESKTOP_PATH =
  /^\/desktop\/(latest\.json|manifest\.json|[a-zA-Z0-9][a-zA-Z0-9_\-.]*\.(?:exe|msi|AppImage|deb|rpm|zip|tar\.gz)(?:\.sig)?)$/;
const SAFE_DESKTOP_ASSET_REGEX =
  /^[a-zA-Z0-9][a-zA-Z0-9_\-.]*\.(?:exe|msi|AppImage|deb|rpm|zip|tar\.gz)(?:\.sig)?$/;

type ResolvedRoute =
  | { kind: 'health' }
  | { kind: 'manifest'; candidateKeys: string[] }
  | { kind: 'asset'; fileName: string; candidateKeys: string[] }
  | { kind: 'forbidden' }
  | { kind: 'bad_request' }
  | { kind: 'not_found' };

function resolveBucket(env: Env): R2Bucket | undefined {
  return env.RELEASES_BUCKET || env.R2_BUCKET;
}

function resolveSecret(env: Env): string | undefined {
  return (
    env['KURO-TV_SECRET_TOKEN']?.trim() ||
    env.KURO_TV_SECRET_TOKEN?.trim() ||
    env.OTA_SECRET_TOKEN?.trim() ||
    undefined
  );
}

/**
 * Constant-time comparison of two equal-length or arbitrary-length byte arrays.
 */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Constant-time secret verification using SHA-256 digests + crypto.subtle.timingSafeEqual
 * (with bit-wise fallback for runtimes without subtle.timingSafeEqual).
 */
async function verifySecretToken(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);

  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: ArrayBufferView | ArrayBuffer, b: ArrayBufferView | ArrayBuffer) => boolean;
  };
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(providedHash, expectedHash);
  }

  return timingSafeEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash));
}

/**
 * Validate incoming authentication token against the configured secret.
 */
async function isAuthorized(
  request: Request,
  env: Env
): Promise<{ authorized: boolean; tokenUsed?: string }> {
  const secret = resolveSecret(env);
  if (!secret) {
    return { authorized: true };
  }

  const url = new URL(request.url);

  // 1. Bearer token in Authorization header
  const authHeader = request.headers.get('Authorization')?.trim();
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken.length > 0 && (await verifySecretToken(bearerToken, secret))) {
      return { authorized: true, tokenUsed: bearerToken };
    }
  }

  // 2. X-OTA-Token custom header
  const customHeader = request.headers.get('X-OTA-Token')?.trim();
  if (customHeader && (await verifySecretToken(customHeader, secret))) {
    return { authorized: true, tokenUsed: customHeader };
  }

  // 3. ?token= query parameter (needed for Android Package Installer direct downloads)
  const queryToken = url.searchParams.get('token')?.trim();
  if (queryToken && (await verifySecretToken(queryToken, secret))) {
    return { authorized: true, tokenUsed: queryToken };
  }

  return { authorized: false };
}

function corsHeaders(): HeadersInit {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, X-OTA-Token, Range, Content-Type, Cache-Control',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, ETag, Accept-Ranges',
  };
}

function jsonResponse(payload: unknown, status: number, extraHeaders: HeadersInit = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(),
      ...extraHeaders,
    },
  });
}

function getArtifactMetadata(fileName: string): {
  contentType: string;
  cacheControl: string;
  isAttachment: boolean;
} {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.apk')) {
    return {
      contentType: 'application/vnd.android.package-archive',
      cacheControl: 'private, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.sig')) {
    return {
      contentType: 'text/plain; charset=utf-8',
      cacheControl: 'private, max-age=3600',
      isAttachment: false,
    };
  }
  if (lower.endsWith('.exe')) {
    return {
      contentType: 'application/vnd.microsoft.portable-executable',
      cacheControl: 'private, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.msi')) {
    return {
      contentType: 'application/x-msi',
      cacheControl: 'private, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.deb')) {
    return {
      contentType: 'application/vnd.debian.binary-package',
      cacheControl: 'private, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.rpm')) {
    return {
      contentType: 'application/x-rpm',
      cacheControl: 'private, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.tar.gz')) {
    return {
      contentType: 'application/gzip',
      cacheControl: 'private, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.zip')) {
    return {
      contentType: 'application/zip',
      cacheControl: 'private, max-age=3600',
      isAttachment: true,
    };
  }

  // .AppImage and fallback binary
  return {
    contentType: 'application/octet-stream',
    cacheControl: 'private, max-age=3600',
    isAttachment: true,
  };
}

function isSafeApkFilename(fileName: string): boolean {
  return (
    SAFE_APK_REGEX.test(fileName) &&
    !fileName.includes('..') &&
    !fileName.includes('/') &&
    !fileName.includes('\\') &&
    !fileName.includes('\0')
  );
}

function isSafeDesktopAssetFilename(fileName: string): boolean {
  return (
    SAFE_DESKTOP_ASSET_REGEX.test(fileName) &&
    !fileName.includes('..') &&
    !fileName.includes('/') &&
    !fileName.includes('\\') &&
    !fileName.includes('\0')
  );
}

function resolveRoute(pathname: string): ResolvedRoute {
  if (pathname === '/' || pathname === '/health') {
    return { kind: 'health' };
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return { kind: 'bad_request' };
  }

  // Security Gate: strictly block backup prefixes (root, tv/, mobile/, desktop/),
  // traversal attempts, backslashes, null bytes, dotfiles, and secret extensions.
  if (
    /secure-backups/i.test(pathname) ||
    /secure-backups/i.test(decodedPath) ||
    pathname.includes('..') ||
    decodedPath.includes('..') ||
    pathname.includes('\\') ||
    decodedPath.includes('\\') ||
    pathname.includes('\0') ||
    decodedPath.includes('\0') ||
    /\/\./.test(decodedPath) ||
    /\.(env|keystore|jks|pem|key|enc)$/i.test(decodedPath)
  ) {
    return { kind: 'forbidden' };
  }

  // Strict TV prefix
  if (pathname === '/tv/manifest.json' && decodedPath === '/tv/manifest.json') {
    return { kind: 'manifest', candidateKeys: ['tv/manifest.json'] };
  }
  if (pathname.startsWith('/tv/') && decodedPath.startsWith('/tv/')) {
    const rawFile = pathname.slice('/tv/'.length);
    const decodedFile = decodedPath.slice('/tv/'.length);
    return isSafeApkFilename(rawFile) && isSafeApkFilename(decodedFile) && rawFile === decodedFile
      ? { kind: 'asset', fileName: decodedFile, candidateKeys: [`tv/${decodedFile}`] }
      : { kind: 'forbidden' };
  }

  // Strict Mobile prefix
  if (pathname === '/mobile/manifest.json' && decodedPath === '/mobile/manifest.json') {
    return { kind: 'manifest', candidateKeys: ['mobile/manifest.json'] };
  }
  if (pathname.startsWith('/mobile/') && decodedPath.startsWith('/mobile/')) {
    const rawFile = pathname.slice('/mobile/'.length);
    const decodedFile = decodedPath.slice('/mobile/'.length);
    return isSafeApkFilename(rawFile) && isSafeApkFilename(decodedFile) && rawFile === decodedFile
      ? { kind: 'asset', fileName: decodedFile, candidateKeys: [`mobile/${decodedFile}`] }
      : { kind: 'forbidden' };
  }

  // Strict Desktop prefix (Tauri v2 updater + installers + Minisign .sig)
  if (pathname.startsWith('/desktop/') || decodedPath.startsWith('/desktop/')) {
    if (!ALLOWED_DESKTOP_PATH.test(pathname) || !ALLOWED_DESKTOP_PATH.test(decodedPath)) {
      return { kind: 'forbidden' };
    }
    const rawFile = pathname.slice('/desktop/'.length);
    const decodedFile = decodedPath.slice('/desktop/'.length);
    if (rawFile !== decodedFile) {
      return { kind: 'forbidden' };
    }
    if (decodedFile === 'latest.json' || decodedFile === 'manifest.json') {
      return { kind: 'manifest', candidateKeys: [`desktop/${decodedFile}`] };
    }
    return isSafeDesktopAssetFilename(decodedFile)
      ? { kind: 'asset', fileName: decodedFile, candidateKeys: [`desktop/${decodedFile}`] }
      : { kind: 'forbidden' };
  }

  // Legacy root TV aliases (checks tv/ first, falls back to root keys)
  if (pathname === '/manifest.json' && decodedPath === '/manifest.json') {
    return { kind: 'manifest', candidateKeys: ['tv/manifest.json', 'manifest.json'] };
  }
  if (pathname.startsWith('/download/') || decodedPath.startsWith('/download/')) {
    const rawFile = pathname.slice('/download/'.length);
    const decodedFile = decodedPath.slice('/download/'.length);
    return isSafeApkFilename(rawFile) && isSafeApkFilename(decodedFile) && rawFile === decodedFile
      ? { kind: 'asset', fileName: decodedFile, candidateKeys: [`tv/${decodedFile}`, decodedFile] }
      : { kind: 'forbidden' };
  }
  if (pathname.endsWith('.apk') || decodedPath.endsWith('.apk')) {
    const rawFile = pathname.slice(1);
    const decodedFile = decodedPath.slice(1);
    return isSafeApkFilename(rawFile) && isSafeApkFilename(decodedFile) && rawFile === decodedFile
      ? { kind: 'asset', fileName: decodedFile, candidateKeys: [`tv/${decodedFile}`, decodedFile] }
      : { kind: 'forbidden' };
  }

  return { kind: 'not_found' };
}

function rewriteAssetUrl(rawUrl: string, workerOrigin: string, token: string): string {
  const itemUrl = new URL(rawUrl, workerOrigin);
  const targetUrl = new URL(itemUrl.pathname, workerOrigin);
  itemUrl.searchParams.forEach((val, key) => {
    if (key !== 'token') {
      targetUrl.searchParams.set(key, val);
    }
  });
  if (token) {
    targetUrl.searchParams.set('token', token);
  }
  return targetUrl.toString();
}

async function getFromR2(
  bucket: R2Bucket,
  candidateKeys: string[],
  options?: R2GetOptions
): Promise<{ key: string; object: R2Object | R2ObjectBody } | null> {
  for (const key of candidateKeys) {
    const obj = options ? await bucket.get(key, options) : await bucket.get(key);
    if (obj) {
      return { key, object: obj };
    }
  }
  return null;
}

async function headFromR2(
  bucket: R2Bucket,
  candidateKeys: string[]
): Promise<{ key: string; object: R2Object } | null> {
  if (typeof bucket.head !== 'function') {
    return null;
  }
  for (const key of candidateKeys) {
    const obj = await bucket.head(key);
    if (obj) {
      return { key, object: obj };
    }
  }
  return null;
}

async function handleManifestRequest(
  method: string,
  url: URL,
  bucket: R2Bucket,
  candidateKeys: string[],
  token: string
): Promise<Response> {
  const resolved = await getFromR2(bucket, candidateKeys);
  if (!resolved || !('text' in resolved.object)) {
    return jsonResponse({ error: 'Manifest not found in private releases bucket' }, 404);
  }

  const rawText = await resolved.object.text();
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Corrupted manifest payload in bucket' }, 500);
  }

  const platformPrefix = resolved.key.startsWith('tv/')
    ? 'tv/'
    : resolved.key.startsWith('mobile/')
      ? 'mobile/'
      : resolved.key.startsWith('desktop/')
        ? 'desktop/'
        : '';

  // TV & Mobile manifest rewriting (apkUrl + apks map)
  if (platformPrefix !== 'desktop/') {
    const rawApkUrl =
      typeof manifest.apkUrl === 'string' && manifest.apkUrl.trim()
        ? manifest.apkUrl
        : `${url.origin}/${platformPrefix}latest.apk`;
    manifest.apkUrl = rewriteAssetUrl(rawApkUrl, url.origin, token);

    if (manifest.apks && typeof manifest.apks === 'object' && !Array.isArray(manifest.apks)) {
      const apksMap = manifest.apks as Record<string, unknown>;
      for (const [arch, entry] of Object.entries(apksMap)) {
        if (!entry) continue;
        const defaultPath = `${platformPrefix}${arch === 'universal' ? 'latest.apk' : `latest-${arch}.apk`}`;
        if (typeof entry === 'object') {
          const entryObj = entry as Record<string, unknown>;
          const rawUrl =
            typeof entryObj.url === 'string' && entryObj.url.trim()
              ? entryObj.url
              : `${url.origin}/${defaultPath}`;
          entryObj.url = rewriteAssetUrl(rawUrl, url.origin, token);
        } else if (typeof entry === 'string') {
          apksMap[arch] = rewriteAssetUrl(entry, url.origin, token);
        }
      }
    }
  } else if (
    manifest.platforms &&
    typeof manifest.platforms === 'object' &&
    !Array.isArray(manifest.platforms)
  ) {
    // Desktop Tauri updater (latest.json) & Kuro metadata (manifest.json) URL rewriting
    const platformsMap = manifest.platforms as Record<string, unknown>;
    for (const entry of Object.values(platformsMap)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const entryObj = entry as Record<string, unknown>;
      if (typeof entryObj.url === 'string' && entryObj.url.trim()) {
        entryObj.url = rewriteAssetUrl(entryObj.url, url.origin, token);
      }
      if (
        entryObj.installers &&
        typeof entryObj.installers === 'object' &&
        !Array.isArray(entryObj.installers)
      ) {
        const installers = entryObj.installers as Record<string, unknown>;
        for (const [instKey, instUrl] of Object.entries(installers)) {
          if (typeof instUrl === 'string' && instUrl.trim()) {
            installers[instKey] = rewriteAssetUrl(instUrl, url.origin, token);
          }
        }
      }
    }
  }

  const cacheControl = token
    ? 'private, max-age=60'
    : 'public, max-age=60, s-maxage=60, stale-while-revalidate=300';

  return new Response(method === 'HEAD' ? null : JSON.stringify(manifest, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ETag:
        resolved.object.httpEtag ||
        `"${String(manifest.version ?? '0')}-${String(manifest.versionCode ?? '0')}"`,
      ...corsHeaders(),
    },
  });
}

async function handleAssetRequest(
  request: Request,
  method: string,
  bucket: R2Bucket,
  fileName: string,
  candidateKeys: string[]
): Promise<Response> {
  const meta = getArtifactMetadata(fileName);

  if (method === 'HEAD') {
    const headResolved =
      typeof bucket.head === 'function'
        ? await headFromR2(bucket, candidateKeys)
        : await getFromR2(bucket, candidateKeys);
    if (!headResolved) {
      return jsonResponse({ error: `Release file '${fileName}' not found in private bucket` }, 404);
    }

    const r2Object = headResolved.object;
    const headers = new Headers(corsHeaders());
    r2Object.writeHttpMetadata(headers);
    if (r2Object.httpEtag) {
      headers.set('ETag', r2Object.httpEtag);
    }
    headers.set('Content-Type', meta.contentType);
    headers.set('Cache-Control', meta.cacheControl);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Length', String(r2Object.size));
    if (meta.isAttachment) {
      headers.set('Content-Disposition', `attachment; filename="${fileName}"`);
    }
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = request.headers.get('range');
  const getOptions: R2GetOptions = rangeHeader
    ? { range: request.headers, onlyIf: request.headers }
    : { onlyIf: request.headers };

  const resolved = await getFromR2(bucket, candidateKeys, getOptions);
  if (!resolved) {
    return jsonResponse({ error: `Release file '${fileName}' not found in private bucket` }, 404);
  }

  const r2Object = resolved.object;

  // R2 conditional check return (e.g. If-None-Match / If-Modified-Since)
  if (!('body' in r2Object)) {
    return new Response(null, {
      status: 304,
      headers: corsHeaders(),
    });
  }

  const headers = new Headers(corsHeaders());
  r2Object.writeHttpMetadata(headers);
  if (r2Object.httpEtag) {
    headers.set('ETag', r2Object.httpEtag);
  }
  headers.set('Content-Type', meta.contentType);
  headers.set('Cache-Control', meta.cacheControl);
  headers.set('Accept-Ranges', 'bytes');
  if (meta.isAttachment) {
    headers.set('Content-Disposition', `attachment; filename="${fileName}"`);
  }

  // Only emit 206 Partial Content when the client actually sent a Range header
  if (rangeHeader && r2Object.range) {
    const range = r2Object.range as { offset?: number; length?: number; suffix?: number };
    const offset = range.offset ?? (range.suffix !== undefined ? r2Object.size - range.suffix : 0);
    const rangeLength =
      range.length ?? (range.suffix !== undefined ? range.suffix : r2Object.size - offset);
    headers.set('Content-Range', `bytes ${offset}-${offset + rangeLength - 1}/${r2Object.size}`);
    headers.set('Content-Length', String(rangeLength));
    return new Response(r2Object.body as BodyInit, {
      status: 206,
      headers,
    });
  }

  headers.set('Content-Length', String(r2Object.size));
  return new Response(r2Object.body as BodyInit, {
    status: 200,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405);
    }

    const bucket = resolveBucket(env);

    // Health check endpoint (always public)
    if (pathname === '/' || pathname === '/health') {
      return jsonResponse(
        {
          status: 'ok',
          service: 'kuro-tv',
          platforms: ['tv', 'mobile', 'desktop'],
          environment: env.ENVIRONMENT || 'production',
          bucketBound: Boolean(bucket),
          authConfigured: Boolean(resolveSecret(env)),
          timestamp: new Date().toISOString(),
        },
        200,
        { 'Cache-Control': 'no-cache, no-store' }
      );
    }

    // Authenticate protected endpoints
    const authResult = await isAuthorized(request, env);
    if (!authResult.authorized) {
      console.warn(
        JSON.stringify({
          event: 'unauthorized_access_attempt',
          ip: request.headers.get('cf-connecting-ip'),
          path: pathname,
          userAgent: request.headers.get('user-agent'),
          timestamp: new Date().toISOString(),
        })
      );

      return jsonResponse(
        {
          error: 'Unauthorized',
          message:
            'Valid OTA token required via X-OTA-Token header, Bearer Authorization, or ?token= parameter.',
        },
        401,
        { 'WWW-Authenticate': 'Bearer realm="kuro-tv-ota"' }
      );
    }

    const route = resolveRoute(pathname);
    if (route.kind === 'bad_request') {
      return jsonResponse({ error: 'Bad Request' }, 400);
    }
    if (route.kind === 'forbidden') {
      return new Response(
        JSON.stringify({
          error:
            'Access Denied: Only valid release assets can be downloaded from this worker endpoint.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders() } }
      );
    }
    if (route.kind === 'not_found') {
      return jsonResponse({ error: 'Not Found', path: pathname }, 404);
    }

    if (!bucket) {
      console.error(JSON.stringify({ event: 'missing_r2_bucket_binding', path: pathname }));
      return jsonResponse({ error: 'R2 bucket binding not configured' }, 500);
    }

    try {
      if (route.kind === 'manifest') {
        const token = authResult.tokenUsed || url.searchParams.get('token') || '';
        return await handleManifestRequest(method, url, bucket, route.candidateKeys, token);
      }

      if (route.kind === 'asset') {
        return await handleAssetRequest(request, method, bucket, route.fileName, route.candidateKeys);
      }

      return jsonResponse({ error: 'Not Found', path: pathname }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(JSON.stringify({ event: 'worker_error', path: pathname, error: message }));
      return jsonResponse({ error: 'Internal Server Error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
