/**
 * Proves to Android that the app and this website belong together, so the
 * app opens full screen without Chrome's address bar.
 * Set on Vercel after building the APK:
 *   ANDROID_PACKAGE_NAME          e.g. online.thedevscales.app
 *   ANDROID_SHA256_FINGERPRINTS   the signing key's SHA-256, several separated by commas
 */
const DEFAULT_FINGERPRINT = '92:1C:22:FB:04:6F:3D:2C:84:48:1D:09:58:CC:2F:0D:F4:12:93:86:5F:98:01:8C:71:A6:82:F1:E1:AD:26:EF';

export function GET() {
  const packageName = (process.env.ANDROID_PACKAGE_NAME || 'online.thedevscales.app').trim();
  // The signing key of the APK built with PWABuilder (public, safe to keep here). A Vercel variable replaces it.
  const fingerprints = (process.env.ANDROID_SHA256_FINGERPRINTS || DEFAULT_FINGERPRINT)
    .split(',')
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean);
  const body = fingerprints.length
    ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: fingerprints } }]
    : [];
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
