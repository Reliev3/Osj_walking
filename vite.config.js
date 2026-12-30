import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Audio runtime caches: one per language, versioned from tour.json audioVersion.
// Keep these in sync with public/data/tour.json.
const AUDIO_VERSIONS = { en: 1, es: 1, fr: 1, de: 1, pt: 1 };
const audioRuntimeCaches = Object.entries(AUDIO_VERSIONS).map(([lang, v]) => ({
  urlPattern: new RegExp(`/assets/audio/${lang}/.*\\.mp3$`),
  handler: 'CacheFirst',
  options: {
    cacheName: `osj-audio-${lang}-v${v}`,
    expiration: { maxEntries: 20 },
    cacheableResponse: { statuses: [0, 200] },
    rangeRequests: true,
  },
}));

export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      // NOTE: map/osj.pmtiles is deliberately NOT precached. Workbox precache
      // returns the full 200 response ignoring Range headers, which breaks
      // PMTiles byte-range reads. It lives in a runtime cache with
      // rangeRequests instead (populated explicitly in src/main.js).
      includeAssets: ['data/tour.json', 'data/route.geojson', 'map/style.json'],
      manifest: {
        name: 'Old San Juan Walking Tour',
        short_name: 'OSJ Tour',
        description: 'Self-guided offline GPS & audio walking tour of Old San Juan',
        theme_color: '#F0EDE6',
        background_color: '#F0EDE6',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,webp,png,json,geojson}'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        runtimeCaching: [
          {
            // PMTiles archive: full file cached once, Range requests sliced
            // from cache by the range-requests plugin (offline byte serving).
            urlPattern: /\.pmtiles$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'osj-map-v1',
              expiration: { maxEntries: 4 },
              cacheableResponse: { statuses: [0, 200] },
              rangeRequests: true,
            },
          },
          ...audioRuntimeCaches,
          {
            // Map label glyphs/sprites (Protomaps assets) — cached after first load
            urlPattern: /^https:\/\/protomaps\.github\.io\/basemaps-assets\/.*/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'osj-map-assets-v1',
              expiration: { maxEntries: 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});
