/* Queki — Web Push & Notification Click Handler (Service Worker).
 *
 * Self-contained and dependency-free so it works identically when imported
 * into the root PWA service worker (/sw.js, scope "/") and when served from
 * legacy Firebase Messaging worker paths (/firebase-messaging-sw.js and
 * /firebase-messaging/firebase-messaging-sw.js) during client migration.
 *
 * SECURITY:
 * Contains zero credentials, API secrets, or device tokens.
 */

const QUEKI_NOTIFICATION_ICON = '/pwa-192x192.png';
const QUEKI_NOTIFICATION_BADGE = '/pwa-192x192.png';

function normalizeQuekiRoute(rawRoute, origin) {
  if (typeof rawRoute !== 'string' || !rawRoute.trim()) {
    return '/';
  }
  const trimmed = rawRoute.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, origin);
    if (parsed.origin === origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
    }
  } catch (_err) {
    // Ignore malformed URLs and fall back to root.
  }
  return '/';
}

function isWebKitStrictPushEnvironment() {
  const ua = (self.navigator && self.navigator.userAgent) || '';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return true;
  }
  return /Safari\//i.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|Edg\/|OPR\//i.test(ua);
}

function parsePushEventData(event) {
  if (!event || !event.data) {
    return {};
  }
  try {
    const parsed = event.data.json();
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_jsonErr) {
    try {
      const text = event.data.text();
      return text ? { notification: { title: 'Queki', body: text } } : {};
    } catch (_textErr) {
      return {};
    }
  }
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const rawPayload = parsePushEventData(event);
        const notification =
          rawPayload.notification && typeof rawPayload.notification === 'object'
            ? rawPayload.notification
            : {};
        const data =
          rawPayload.data && typeof rawPayload.data === 'object'
            ? rawPayload.data
            : {};
        const fcmOptions =
          rawPayload.fcmOptions && typeof rawPayload.fcmOptions === 'object'
            ? rawPayload.fcmOptions
            : {};

        const title =
          (typeof notification.title === 'string' && notification.title.trim()) ||
          (typeof data.title === 'string' && data.title.trim()) ||
          'Queki';
        const body =
          (typeof notification.body === 'string' && notification.body) ||
          (typeof data.body === 'string' && data.body) ||
          '';
        const route = normalizeQuekiRoute(
          data.route || fcmOptions.link || '/',
          self.location.origin,
        );
        const tag =
          (typeof notification.tag === 'string' && notification.tag) ||
          (typeof data.dedupeKey === 'string' && data.dedupeKey) ||
          (typeof data.notificationId === 'string' && data.notificationId) ||
          'queki-notification';
        const icon =
          (typeof notification.icon === 'string' && notification.icon) ||
          QUEKI_NOTIFICATION_ICON;
        const badge =
          (typeof notification.badge === 'string' && notification.badge) ||
          QUEKI_NOTIFICATION_BADGE;

        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });

        let hasFocusedVisibleClient = false;
        for (const client of windowClients) {
          try {
            const clientUrl = new URL(client.url);
            if (clientUrl.origin !== self.location.origin) continue;
            if (client.visibilityState === 'visible' && client.focused === true) {
              hasFocusedVisibleClient = true;
            }
            client.postMessage({
              isFirebaseMessaging: true,
              messageType: 'push-received',
              notification: { title, body, icon, badge, tag },
              data: { ...data, route, title, body },
              fcmOptions: { link: route },
            });
            client.postMessage({
              type: 'QUEKI_PUSH_RECEIVED',
              notificationId: typeof data.notificationId === 'string' ? data.notificationId : '',
              notificationType: typeof data.type === 'string' ? data.type : '',
              route,
              title,
              body,
            });
          } catch (_clientErr) {
            // Ignore stale client messaging errors.
          }
        }

        // WebKit (iOS/iPadOS Home Screen PWAs and macOS Safari) strictly enforces
        // userVisibleOnly: true on every push event and revokes the PushSubscription
        // after 3 suppressed pushes. Always call showNotification() on WebKit.
        const mustShowNotification =
          isWebKitStrictPushEnvironment() || !hasFocusedVisibleClient;

        if (mustShowNotification) {
          await self.registration.showNotification(title, {
            body,
            icon,
            badge,
            tag,
            data: {
              ...data,
              route,
            },
          });
        }
      } catch (_err) {
        // Fallback so WebKit never penalises an unhandled push event.
        await self.registration.showNotification('Queki', {
          body: 'You have a new update in Queki.',
          icon: QUEKI_NOTIFICATION_ICON,
          badge: QUEKI_NOTIFICATION_BADGE,
          tag: 'queki-fallback',
          data: { route: '/' },
        });
      }
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const notificationData = (event.notification && event.notification.data) || {};
  const legacyFcmMsg =
    notificationData.FCM_MSG && typeof notificationData.FCM_MSG === 'object'
      ? notificationData.FCM_MSG
      : null;
  const rawRoute =
    notificationData.route ||
    (legacyFcmMsg && legacyFcmMsg.data && legacyFcmMsg.data.route) ||
    (legacyFcmMsg && legacyFcmMsg.fcmOptions && legacyFcmMsg.fcmOptions.link) ||
    '/';
  const route = normalizeQuekiRoute(rawRoute, self.location.origin);
  const targetUrl = new URL(route, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      const sameOriginClients = windowClients.filter((client) => {
        try {
          return new URL(client.url).origin === self.location.origin;
        } catch (_err) {
          return false;
        }
      });

      const preferredClient =
        sameOriginClients.find((c) => c.visibilityState === 'visible') ||
        sameOriginClients[0];

      if (preferredClient) {
        let activeClient = preferredClient;
        if (typeof preferredClient.focus === 'function') {
          try {
            const focused = await preferredClient.focus();
            if (focused) activeClient = focused;
          } catch (_focusErr) {
            // Continue even if programmatic focus is restricted.
          }
        }

        try {
          activeClient.postMessage({
            type: 'QUEKI_NOTIFICATION_CLICK',
            route,
          });
          return;
        } catch (_msgErr) {
          if (typeof activeClient.navigate === 'function') {
            await activeClient.navigate(targetUrl).catch(() => undefined);
            return;
          }
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
