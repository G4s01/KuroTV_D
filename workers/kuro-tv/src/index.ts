/**
 * Cloudflare Worker: kuro-tv (Multi-Platform OTA Updater & R2 Gatekeeper)
 *
 * Serves OTA update manifests and release binaries from private R2 storage for:
 * 1. KuroTV (Android TV Client)
 *    - GET /manifest.json
 *    - GET /latest.apk, /latest-arm64-v8a.apk, /kurotv-v*.apk
 * 2. KuroTV Mobile (Android Touch Client)
 *    - GET /mobile/manifest.json
 *    - GET /mobile/latest.apk, /mobile/latest-*.apk, /mobile/kurotv-mobile-v*.apk
 * 3. KuroTV Desktop (Windows & Linux Tauri v2 Client)
 *    - GET /desktop/latest.json (tauri-plugin-updater manifest)
 *    - GET /desktop/manifest.json (unified Kuro ecosystem metadata)
 *    - GET /desktop/*.exe, *.msi, *.AppImage, *.deb, *.rpm, *.tar.gz, *.zip, and *.sig
 *
 * Security:
 * - Positive Whitelist: only valid manifests, packages, and Minisign .sig files are served.
 * - Explicit 403 Forbidden on secure-backups/, mobile/secure-backups/, desktop/secure-backups/,
 *   and any path traversal / encoded traversal attempt.
 * - Constant-time OTA_SECRET_TOKEN verification via Web Crypto SHA-256 + timingSafeEqual.
 */

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, X-OTA-Token, Content-Type',
};

// Positive Whitelist Regexes per platform prefix
const ALLOWED_TV_PATH = /^\/(manifest\.json|[a-zA-Z0-9][a-zA-Z0-9_\-.]*\.apk)$/;
const ALLOWED_MOBILE_PATH = /^\/mobile\/(manifest\.json|[a-zA-Z0-9][a-zA-Z0-9_\-.]*\.apk)$/;
const ALLOWED_DESKTOP_PATH =
  /^\/desktop\/(latest\.json|manifest\.json|[a-zA-Z0-9][a-zA-Z0-9_\-.]*\.(?:exe|msi|AppImage|deb|rpm|zip|tar\.gz)(?:\.sig)?)$/;

/**
 * Constant-time token comparison using SHA-256 digests + crypto.subtle.timingSafeEqual
 * so both equal-length and mismatched tokens avoid timing side channels.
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

  const arrA = new Uint8Array(providedHash);
  const arrB = new Uint8Array(expectedHash);
  let diff = 0;
  for (let i = 0; i < arrA.length; i++) {
    diff |= arrA[i] ^ arrB[i];
  }
  return diff === 0;
}

function getArtifactMetadata(r2Key: string): {
  contentType: string;
  cacheControl: string;
  isAttachment: boolean;
} {
  const lower = r2Key.toLowerCase();

  if (lower.endsWith('.json')) {
    return {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=60, s-maxage=60, stale-while-revalidate=300',
      isAttachment: false,
    };
  }
  if (lower.endsWith('.sig')) {
    return {
      contentType: 'text/plain; charset=utf-8',
      cacheControl: 'public, max-age=3600',
      isAttachment: false,
    };
  }
  if (lower.endsWith('.apk')) {
    return {
      contentType: 'application/vnd.android.package-archive',
      cacheControl: 'public, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.exe')) {
    return {
      contentType: 'application/vnd.microsoft.portable-executable',
      cacheControl: 'public, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.msi')) {
    return {
      contentType: 'application/x-msi',
      cacheControl: 'public, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.deb')) {
    return {
      contentType: 'application/vnd.debian.binary-package',
      cacheControl: 'public, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.rpm')) {
    return {
      contentType: 'application/x-rpm',
      cacheControl: 'public, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.tar.gz')) {
    return {
      contentType: 'application/gzip',
      cacheControl: 'public, max-age=3600',
      isAttachment: true,
    };
  }
  if (lower.endsWith('.zip')) {
    return {
      contentType: 'application/zip',
      cacheControl: 'public, max-age=3600',
      isAttachment: true,
    };
  }

  // .AppImage and any other binary fallback
  return {
    contentType: 'application/octet-stream',
    cacheControl: 'public, max-age=3600',
    isAttachment: true,
  };
}

function isSafePath(rawPathname: string): { ok: true; decodedPath: string } | { ok: false; status: 400 | 403 } {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawPathname);
  } catch {
    return { ok: false, status: 400 };
  }

  const lowerRaw = rawPathname.toLowerCase();
  const lowerDecoded = decodedPath.toLowerCase();

  if (
    lowerRaw.includes('secure-backups') ||
    lowerDecoded.includes('secure-backups') ||
    rawPathname.includes('..') ||
    decodedPath.includes('..') ||
    rawPathname.includes('\\') ||
    decodedPath.includes('\\')
  ) {
    return { ok: false, status: 403 };
  }

  return { ok: true, decodedPath };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: CORS_HEADERS });
      }

      const url = new URL(request.url);
      const pathname = url.pathname;

      // Health check
      if (pathname === '/health' || pathname === '/') {
        return Response.json(
          {
            status: 'ok',
            service: 'kuro-tv-ota',
            platforms: ['tv', 'mobile', 'desktop'],
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Security Gate 1: Reject secure-backups/ (root, mobile/, desktop/) and traversal attempts
      const pathCheck = isSafePath(pathname);
      if (!pathCheck.ok) {
        return new Response(pathCheck.status === 403 ? 'Forbidden' : 'Bad Request', {
          status: pathCheck.status,
          headers: CORS_HEADERS,
        });
      }

      // Security Gate 2: Positive Whitelist verification (raw and decoded must agree)
      const isTvMatch = ALLOWED_TV_PATH.test(pathname) && ALLOWED_TV_PATH.test(pathCheck.decodedPath);
      const isMobileMatch =
        ALLOWED_MOBILE_PATH.test(pathname) && ALLOWED_MOBILE_PATH.test(pathCheck.decodedPath);
      const isDesktopMatch =
        ALLOWED_DESKTOP_PATH.test(pathname) && ALLOWED_DESKTOP_PATH.test(pathCheck.decodedPath);

      if (!isTvMatch && !isMobileMatch && !isDesktopMatch) {
        return new Response('Not Found or Forbidden', { status: 404, headers: CORS_HEADERS });
      }

      // Security Gate 3: Optional OTA Secret Token verification
      const expectedToken = env.OTA_SECRET_TOKEN?.trim() || '';
      if (expectedToken.length > 0) {
        const authHeader = request.headers.get('Authorization') || '';
        const customToken = request.headers.get('X-OTA-Token') || '';
        const queryToken = url.searchParams.get('token') || '';

        const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const providedToken = bearerToken || customToken.trim() || queryToken.trim();

        const isValid = providedToken.length > 0 && (await verifySecretToken(providedToken, expectedToken));
        if (!isValid) {
          return Response.json(
            { error: 'Unauthorized: Invalid OTA Token' },
            { status: 401, headers: CORS_HEADERS }
          );
        }
      }

      // Strip leading slash for R2 object key
      const r2Key = pathname.startsWith('/') ? pathname.slice(1) : pathname;
      const meta = getArtifactMetadata(r2Key);

      if (request.method === 'HEAD') {
        const headObject = await env.R2_BUCKET.head(r2Key);
        if (!headObject) {
          return new Response('Object Not Found', { status: 404, headers: CORS_HEADERS });
        }

        const headers = new Headers(CORS_HEADERS);
        headObject.writeHttpMetadata(headers);
        headers.set('etag', headObject.httpEtag);
        headers.set('Content-Length', String(headObject.size));
        headers.set('Content-Type', meta.contentType);
        headers.set('Cache-Control', meta.cacheControl);
        if (meta.isAttachment) {
          const filename = r2Key.split('/').pop() || 'kurotv-release';
          headers.set('Content-Disposition', `attachment; filename="${filename}"`);
        }

        return new Response(null, { status: 200, headers });
      }

      const object = await env.R2_BUCKET.get(r2Key, {
        range: request.headers,
        onlyIf: request.headers,
      });

      if (!object) {
        return new Response('Object Not Found', { status: 404, headers: CORS_HEADERS });
      }

      const headers = new Headers(CORS_HEADERS);
      object.writeHttpMetadata(headers);
      headers.set('etag', object.httpEtag);
      headers.set('Content-Type', meta.contentType);
      headers.set('Cache-Control', meta.cacheControl);

      if (meta.isAttachment) {
        const filename = r2Key.split('/').pop() || 'kurotv-release';
        headers.set('Content-Disposition', `attachment; filename="${filename}"`);
      }

      if (!('body' in object) || !object.body) {
        return new Response(null, { status: 304, headers });
      }

      return new Response(object.body, {
        status: object.range ? 206 : 200,
        headers,
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'kuro-tv worker error',
          error: error instanceof Error ? error.message : String(error),
          path: new URL(request.url).pathname,
        })
      );
      return Response.json(
        { error: 'Internal Server Error' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  },
} satisfies ExportedHandler<Env>;
