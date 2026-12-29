import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nextProvider } from 'react-i18next'
import { FAMILYQUEST_BUILD } from './buildInfo'
import './index.css'
import {
  installServiceWorkerControllerListener,
  installServiceWorkerUpdateHandler,
  LEGACY_SW_MIGRATION_ID,
} from './serviceWorkerUpdate'
import { installChunkLoadErrorMonitor } from './chunkLoadErrorMonitor'
import i18n, { bootstrapI18n } from './i18n'
import { markStartupStage, resetStartupMetrics } from './startupDiagnostics'
import { useAppearanceStore } from './store/appearanceStore'
import { isDevPreviewQueryActive } from './components/preview/engagementPreviewUrl'
import { installEarlyNotificationClickBridge } from './lib/pushClickBridge'

// `App.tsx` is intentionally NOT statically imported. The dev-only preview
// surface mounts directly from this entry point so it can never be blocked
// by a broken transitive import (e.g. an unrelated module error) in the
// main app graph. Production routing is unaffected: when the URL does not
// carry `?dev-preview=engagement`, we lazy-load the main `App` module just
// like before.

function isSharedTabletRoute(): boolean {
  if (typeof window === 'undefined' || !window.location) return false
  const path = window.location.pathname || ''
  return path === '/tablet' || path === '/tablet/'
}

const isTabletBoot = isSharedTabletRoute()

resetStartupMetrics()
markStartupStage('APP_SCRIPT_READY')

// ONE RELEASE ONLY: observe migration takeover and keep a guarded fallback
// reload. The migration worker normally navigates legacy clients itself; the
// listener's session marker prevents a second reload during that race.
try {
  installServiceWorkerControllerListener(undefined, { migrationId: LEGACY_SW_MIGRATION_ID })
} catch {
  // Never let SW listener setup crash startup on legacy WebViews.
}

function registerServiceWorkerAndInstallUpdate(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  if (import.meta.env.MODE === 'development') return
  try {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        installServiceWorkerUpdateHandler(registration)
      })
      .catch(() => {
        // Registration failure is non-fatal: the app still works online.
      })
  } catch {
    // Guard against older WebViews throwing synchronously on SW registration.
  }
}

registerServiceWorkerAndInstallUpdate()
if (!isTabletBoot) {
  installEarlyNotificationClickBridge()
}

// Classify chunk-load failures (e.g. a stale hashed asset after a deploy) as a
// distinct, non-sensitive diagnostic rather than a generic timeout.
try {
  installChunkLoadErrorMonitor()
} catch {
  // Non-fatal on legacy browsers.
}

// Apply the persisted appearance (Light/Dark/System) for the main app.
// Standalone `/tablet` always uses its own high-contrast dark theme.
if (!isTabletBoot) {
  useAppearanceStore.getState().initAppearance()
}

console.info(`[FamilyQuest Build SHA:${__FAMILYQUEST_BUILD_SHA__}]`, {
  commit: FAMILYQUEST_BUILD.sha,
  builtAt: FAMILYQUEST_BUILD.builtAt,
  createTaskAtomic: true,
})

if (!isTabletBoot) {
  void bootstrapI18n()
}

markStartupStage('REACT_MOUNT_START')

/**
 * Narrow DEV-only preview entry point. When the URL carries
 * `?dev-preview=engagement` AND we are NOT in a production build, mount the
 * fixture browser directly from `main.tsx`. This deliberately bypasses
 * `<App />` so the preview never imports:
 *
 *   - Firebase / AuthRoutingGate
 *   - Firestore / membership / onboarding guards
 *   - The full route surface (only the preview surface is needed)
 *
 * The same guard is re-asserted inside `EngagementPreviewRoute.tsx`, so this
 * entry point cannot leak the preview into a production bundle.
 *
 * The URL contract is owned by `engagementPreviewUrl.ts` — that file is
 * the single source of truth for what "preview active" means and how the
 * marker is preserved across fixture navigation.
 */
function isDevPreviewRequestedFromUrl(): boolean {
  if (typeof window === 'undefined') return false
  return isDevPreviewQueryActive(window.location?.search ?? '')
}

async function mountPreviewIfRequested(root: HTMLElement): Promise<boolean> {
  if (!isDevPreviewRequestedFromUrl()) return false
  // Lazy-import the preview module so production bundles never load it.
  const mod = await import('./components/preview/EngagementPreviewRoute')
  if (mod.DevPreviewRoot == null) return false
  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <mod.DevPreviewRoot />
      </I18nextProvider>
    </StrictMode>,
  )
  return true
}

function renderTabletBootFallback(root: HTMLElement): void {
  root.innerHTML =
    '<div style="min-height:100vh;background:#020617;color:#f8fafc;display:flex;align-items:center;justify-content:center;padding:24px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;box-sizing:border-box;">' +
    '<div style="max-width:420px;width:100%;background:#111c2e;border:1px solid rgba(148,163,184,0.35);border-radius:20px;padding:24px;text-align:center;">' +
    '<h1 style="margin:0 0 10px 0;font-size:22px;color:#ffffff;">Queki Kitchen Tablet</h1>' +
    '<p style="margin:0 0 18px 0;font-size:14px;line-height:1.5;color:#cbd5e1;">Could not start the tablet screen. Please reload.<br/>Tablet ekranı başlatılamadı. Lütfen yenileyin.</p>' +
    '<button type="button" onclick="window.location.reload()" style="background:#fbbf24;color:#020617;border:0;border-radius:12px;padding:12px 24px;font-size:15px;font-weight:800;cursor:pointer;">Reload / Yenile</button>' +
    '</div></div>'
}

async function bootstrap() {
  const root = document.getElementById('root')!
  const mountedPreview = await mountPreviewIfRequested(root)
  if (mountedPreview) return
  if (isTabletBoot) {
    // Standalone /tablet entry: avoids pulling Firestore/Auth/Push/App.tsx into
    // older Android Chrome & Fire Silk browsers.
    const { default: SharedTabletEntry } = await import('./pages/SharedTabletEntry')
    createRoot(root).render(
      <StrictMode>
        <SharedTabletEntry />
      </StrictMode>,
    )
    return
  }
  // Lazy-load the main app module so a broken transitive import in the
  // app graph can never block preview rendering.
  const { default: App } = await import('./App.tsx')
  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <App />
      </I18nextProvider>
    </StrictMode>,
  )
}

void bootstrap().catch(() => {
  if (isTabletBoot) {
    const root = document.getElementById('root')
    if (root) renderTabletBootFallback(root)
  }
})
