/**
 * Proves to Android that the app and this website belong together, so the
 * app opens full screen without Chrome's address bar.
 * Vercel variables (comma-separated lists) replace the built-in values:
 *   ANDROID_PACKAGE_NAME          e.g. online.thedevscales.app.twa
 *   ANDROID_SHA256_FINGERPRINTS   the SHA-256 of each signing key
 */
// The APKs built with PWABuilder: package names and their signing keys (public, safe to keep here).
const DEFAULT_PACKAGES = 'online.thedevscales.app.twa,online.thedevscales.app';
const DEFAULT_FINGERPRINTS =
  'B6:0D:0F:19:08:B4:34:7C:21:1F:F7:B1:57:D6:51:ED:8F:44:71:A6:6E:FD:D0:A3:37:04:9F:C5:05:4A:B3:CE,' +
  '92:1C:22:FB:04:6F:3D:2C:84:48:1D:09:58:CC:2F:0D:F4:12:93:86:5F:98:01:8C:71:A6:82:F1:E1:AD:26:EF';

const list = (value: string) => value.split(',').map((v) => v.trim()).filter(Boolean);

export function GET() {
  const packages = list(process.env.ANDROID_PACKAGE_NAME || DEFAULT_PACKAGES);
  const fingerprints = list(process.env.ANDROID_SHA256_FINGERPRINTS || DEFAULT_FINGERPRINTS).map((f) => f.toUpperCase());
  const body = fingerprints.length
    ? packages.map((packageName) => ({
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: fingerprints },
      }))
    : [];
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
