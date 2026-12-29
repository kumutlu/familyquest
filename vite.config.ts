import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { firebaseReservedNavigationDenylist } from './pwaNavigation.js'

// Build metadata is resolved once, at config load time, and injected as
// compile-time constants. Git may be unavailable (e.g. CI tarball builds), so
// resolution must never throw and fail the build.
function resolveBuildSha(): string {
  if (process.env.VITE_SW_E2E_HOOK === '1' && process.env.VITE_SW_E2E_BUILD_SHA) {
    return process.env.VITE_SW_E2E_BUILD_SHA
  }
  try {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return sha || 'unknown'
  } catch {
    return 'unknown'
  }
}

const buildSha = resolveBuildSha()
const builtAt = new Date().toISOString()
const appVersion: string = JSON.parse(readFileSync('package.json', 'utf8')).version ?? 'unknown'
// ONE RELEASE ONLY: rescue clients still controlled by pre-lifecycle workers
// such as production build 82422c8. Set QUEKI_LEGACY_SW_MIGRATION=0 when
// building the following normal safe-lifecycle release, then remove this block.
const legacySwMigrationId = 'legacy-82422c8-2026-08'
const legacySwMigrationEnabled = process.env.QUEKI_LEGACY_SW_MIGRATION !== '0'

// Deterministic production config: when building, force the production mode so
// Vite explicitly loads the committed `.env.production` and embeds the Firebase
// Web SDK values in the bundle (never dependent on a local `.env` existing).
const isBuild = process.argv.includes('build')
const envPrefix = 'VITE_'

export default defineConfig(({ mode }) => {
  // For builds, force-load `.env.production` regardless of the passed mode.
  const resolvedMode = isBuild ? 'production' : mode
  const loadedEnv = loadEnv(resolvedMode, process.cwd(), envPrefix)
  // Vitest integration suites connect these Web SDK instances exclusively to
  // the local Auth/Firestore emulators. Firebase still requires a syntactically
  // complete public client config before those connections can be established.
  const emulatorTestEnv = resolvedMode === 'test' ? {
    VITE_FIREBASE_API_KEY: 'emulator-test-key',
    VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
    VITE_FIREBASE_PROJECT_ID: 'familyquest-beta-402cb',
    VITE_FIREBASE_STORAGE_BUCKET: 'familyquest-beta-402cb.appspot.com',
    VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
    VITE_FIREBASE_APP_ID: '1:000000000000:web:emulator-test',
    VITE_USE_FIREBASE_EMULATOR: 'true',
  } : {}
  // Test isolation is non-overridable: a developer or CI `.env.test` must not
  // be able to point integration tests at live Firebase services.
  const env = { ...loadedEnv, ...emulatorTestEnv }

  // Explicitly define every VITE_ var so the production bundle always contains
  // the Firebase config, independent of any local `.env` on the build machine.
  const envDefines = Object.fromEntries(
    Object.entries(env).map(([key, value]) => [
      `import.meta.env.${key}`,
      JSON.stringify(value),
    ])
  )

  return {
  build: {
    // Emit ES2019-compatible syntax so older Android Chrome and Amazon Fire/Silk
    // WebViews do not fail with SyntaxError on `??=`, `||=`, `&&=`, or `?.`.
    target: 'es2019',
  },
  define: {
    __FAMILYQUEST_BUILD_SHA__: JSON.stringify(buildSha),
    __FAMILYQUEST_BUILT_AT__: JSON.stringify(builtAt),
    __FAMILYQUEST_APP_VERSION__: JSON.stringify(appVersion),
    ...envDefines,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    // Firestore rules suites share one emulator process. Serial files prevent
    // parallel project initialization from exhausting the emulator and
    // turning valid assertions into hook/test timeouts.
    fileParallelism: false,
    // The `functions/` directory is a separate deployable package with its own
    // test runner; exclude it (and its nested node_modules) from the web app's
    // test run. Root-level `tests/functions/**` is still included.
    exclude: ['node_modules', 'dist', '.worktrees/**', 'tests/e2e/**', 'functions/**', 'tests/firestore/bootstrapQueries.rules.test.ts', 'tests/firestore/goalReturn.integration.test.ts'],
  },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      // `injectRegister: null` — registration is owned by src/main.tsx (which
      // calls `navigator.serviceWorker.register` and wires the safe update
      // handler). This prevents the plugin from injecting its own registration
      // script, which would double-register the SW and bypass our update logic.
      injectRegister: null,
      // `selfDestroying` is only for the dev server: in development we don't want
      // a stale precache SW interfering with HMR. In a production build it MUST
      // be false — otherwise vite-plugin-pwa (see its `generateServiceWorker`)
      // writes a self-destructing stub that unregisters itself and clears all
      // caches on activate, and never generates the real Workbox precache SW.
      // That would disable PWA/offline entirely and leave no service worker to
      // manage updates.
      selfDestroying: mode === 'development',
      // `prompt` (waiting strategy) instead of `autoUpdate`: a newly deployed
      // service worker installs in the background and stays in the `waiting`
      // state. It does NOT call `skipWaiting()` and does NOT take control of an
      // already-open tab. The open tab keeps running one consistent app/SW
      // version; the new worker only becomes active on a safe reload/new
      // navigation. This removes the deployment-time race where an old
      // app shell was served new chunks (or vice-versa) and bootstrap stalled
      // into a generic "Connection problem".
      //
      // NOTE: `autoUpdate` would force `skipWaiting` via its injected register
      // script (it messages the SW to skip waiting), overriding the workbox
      // `skipWaiting` option below. `prompt` does not do that, so the
      // `skipWaiting: false` / `clientsClaim: false` settings below are
      // honoured. Verify the generated `dist/sw.js` after each build.
      registerType: 'prompt',
      includeAssets: [
        'favicon.ico',
        'favicon-16x16.png',
        'favicon-32x32.png',
        'apple-touch-icon.png',
        'mask-icon.svg',
      ],
      manifest: {
        name: 'Queki',
        short_name: 'Queki',
        description: 'Gamify your family chores and routines',
        theme_color: '#0f766e',
        background_color: '#0f766e',
        display: 'standalone',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        // Normally disabled for the safe waiting lifecycle. This one migration
        // release enables both settings so pre-lifecycle workers cannot strand
        // clients on 82422c8. Build the following release with
        // QUEKI_LEGACY_SW_MIGRATION=0 and remove the migration script/config.
        skipWaiting: legacySwMigrationEnabled,
        clientsClaim: legacySwMigrationEnabled,
        importScripts: legacySwMigrationEnabled
          ? [`legacy-sw-migration.js?migration=${legacySwMigrationId}`, 'push-sw.js']
          : ['push-sw.js'],
        cleanupOutdatedCaches: true,
        // Firebase Hosting reserves `/__/` for Auth helpers and other platform
        // endpoints. Let those navigations reach Hosting rather than serving
        // the cached React shell through Workbox's SPA fallback.
        navigateFallbackDenylist: firebaseReservedNavigationDenylist,
        // The main app bundle exceeds Workbox's 2 MiB default precache limit.
        // Raise it so the real SW can precache the app shell for offline use.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        globIgnores: [
          '**/push-sw.js',
          '**/firebase-messaging-sw.js',
          '**/legacy-sw-migration.js',
        ],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      }
    })
  ],
  }
})
