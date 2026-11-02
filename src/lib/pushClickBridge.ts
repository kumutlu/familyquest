// ---------------------------------------------------------------------------
// QUEKI — EARLY SERVICE WORKER -> REACT ROUTER NOTIFICATION CLICK BRIDGE
// ---------------------------------------------------------------------------
//
// Zero external imports so `src/main.tsx` can install the listener at
// `APP_SCRIPT_READY` before lazy `App.tsx` finishes downloading on cold/waking
// iOS Home Screen PWAs, while preserving the dev-preview entry isolation.
// ---------------------------------------------------------------------------

let bridgeInstalled = false;
let pendingClickRoute: string | null = null;
const clickSubscribers = new Set<(route: string) => void>();

export function normalizeSafeAppRoute(rawRoute: unknown): string | null {
  if (typeof rawRoute !== 'string') return null;
  const trimmed = rawRoute.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  return trimmed;
}

export function installEarlyNotificationClickBridge(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const swContainer = navigator.serviceWorker as ServiceWorkerContainer & {
    __quekiClickBridgeInstalled?: boolean;
  };
  if (!swContainer || typeof swContainer.addEventListener !== 'function') return;
  if (swContainer.__quekiClickBridgeInstalled && bridgeInstalled) return;

  bridgeInstalled = true;
  swContainer.__quekiClickBridgeInstalled = true;
  swContainer.addEventListener('message', (event: MessageEvent) => {
    const data = event?.data as { type?: unknown; route?: unknown } | undefined;
    if (data?.type !== 'QUEKI_NOTIFICATION_CLICK') return;
    const safeRoute = normalizeSafeAppRoute(data.route);
    if (!safeRoute) return;

    if (clickSubscribers.size === 0) {
      pendingClickRoute = safeRoute;
      return;
    }
    for (const handler of clickSubscribers) {
      handler(safeRoute);
    }
  });
  if (typeof swContainer.startMessages === 'function') {
    try {
      swContainer.startMessages();
    } catch {
      // Ignore in test doubles.
    }
  }
}

export function subscribeNotificationClicks(
  onNavigate: (route: string) => void,
): () => void {
  installEarlyNotificationClickBridge();
  clickSubscribers.add(onNavigate);
  if (pendingClickRoute) {
    const routeToFlush = pendingClickRoute;
    pendingClickRoute = null;
    queueMicrotask(() => onNavigate(routeToFlush));
  }
  return () => {
    clickSubscribers.delete(onNavigate);
  };
}
