/**
 * Proves to Android that the app and this website belong together, so the
 * app opens full screen without Chrome's address bar.
 * Set on Vercel after building the APK:
 *   ANDROID_PACKAGE_NAME          e.g. online.thedevscales.app
 *   ANDROID_SHA256_FINGERPRINTS   the signing key's SHA-256, several separated by commas
 */
export function GET() {
  const packageName = (process.env.ANDROID_PACKAGE_NAME || 'online.thedevscales.app').trim();
  const fingerprints = (process.env.ANDROID_SHA256_FINGERPRINTS || '')
    .split(',')
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean);
  const body = fingerprints.length
    ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: fingerprints } }]
    : [];
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
