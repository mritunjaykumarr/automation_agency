import type { MetadataRoute } from 'next';

/** Lets phones install the app, and is what the Android app (APK) is built from. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'The Dev Scales Outreach desk',
    short_name: 'Dev Scales',
    description: 'Find businesses, write to them and follow up, from your phone or computer.',
    start_url: '/?source=app',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#EEF0F3',
    theme_color: '#23408F',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
