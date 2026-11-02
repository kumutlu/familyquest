import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const pushSwSource = readFileSync(
  resolve(__dirname, '../../public/push-sw.js'),
  'utf8',
);

interface HarnessOptions {
  userAgent: string;
  origin?: string;
  windowClients?: Array<{
    url: string;
    visibilityState?: 'visible' | 'hidden';
    focused?: boolean;
    focus?: ReturnType<typeof vi.fn>;
    navigate?: ReturnType<typeof vi.fn>;
    postMessage?: ReturnType<typeof vi.fn>;
  }>;
}

function createSwHarness(options: HarnessOptions) {
  const listeners: Record<string, Array<(event: any) => void>> = {};
  const showNotification = vi.fn(async () => undefined);
  const openWindow = vi.fn(async () => undefined);
  const origin = options.origin ?? 'https://queki.app';

  const selfMock = {
    location: { origin },
    navigator: { userAgent: options.userAgent },
    registration: { showNotification },
    clients: {
      matchAll: vi.fn(async () => options.windowClients ?? []),
      openWindow,
    },
    addEventListener: (type: string, cb: (event: any) => void) => {
      listeners[type] = listeners[type] ?? [];
      listeners[type].push(cb);
    },
  };

  vm.runInNewContext(pushSwSource, {
    self: selfMock,
    URL,
  });

  return {
    showNotification,
    openWindow,
    async dispatchPush(payload: unknown) {
      const promises: Promise<unknown>[] = [];
      const event = {
        data:
          payload === undefined
            ? null
            : {
                json: () => {
                  if (typeof payload === 'string') throw new Error('not json');
                  return payload;
                },
                text: () => (typeof payload === 'string' ? payload : JSON.stringify(payload)),
              },
        waitUntil: (p: Promise<unknown>) => promises.push(p),
      };
      for (const cb of listeners.push ?? []) cb(event);
      await Promise.all(promises);
    },
    async dispatchNotificationClick(notificationData: Record<string, unknown>) {
      const promises: Promise<unknown>[] = [];
      const close = vi.fn();
      const event = {
        notification: {
          data: notificationData,
          close,
        },
        waitUntil: (p: Promise<unknown>) => promises.push(p),
      };
      for (const cb of listeners.notificationclick ?? []) cb(event);
      await Promise.all(promises);
      return { close };
    },
  };
}

describe('public/push-sw.js service worker push & click lifecycle', () => {
  it('ALWAYS calls showNotification on iPhone/Safari WebKit even when a visible focused window exists (prevents WebKit 3-strike silent push revocation)', async () => {
    const postMessage = vi.fn();
    const sw = createSwHarness({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      windowClients: [
        {
          url: 'https://queki.app/dashboard',
          visibilityState: 'visible',
          focused: true,
          postMessage,
        },
      ],
    });

    await sw.dispatchPush({
      notification: {
        title: 'Task approved!',
        body: 'You earned 10 points',
        tag: 'task_approve_c1',
      },
      data: {
        notificationId: 'task_approve_c1',
        route: '/tasks',
      },
    });

    expect(sw.showNotification).toHaveBeenCalledTimes(1);
    expect(sw.showNotification).toHaveBeenCalledWith(
      'Task approved!',
      expect.objectContaining({
        body: 'You earned 10 points',
        tag: 'task_approve_c1',
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        data: expect.objectContaining({ route: '/tasks' }),
      }),
    );
    expect(postMessage).toHaveBeenCalled();
  });

  it('suppresses duplicate OS banner on Desktop/Android Chrome ONLY when a client is both visible AND focused', async () => {
    const chromeUa =
      'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

    const focusedSw = createSwHarness({
      userAgent: chromeUa,
      windowClients: [
        {
          url: 'https://queki.app/dashboard',
          visibilityState: 'visible',
          focused: true,
          postMessage: vi.fn(),
        },
      ],
    });
    await focusedSw.dispatchPush({
      notification: { title: 'Reward ready', body: 'Check rewards' },
      data: { route: '/rewards' },
    });
    expect(focusedSw.showNotification).not.toHaveBeenCalled();

    const unfocusedSw = createSwHarness({
      userAgent: chromeUa,
      windowClients: [
        {
          url: 'https://queki.app/dashboard',
          visibilityState: 'visible',
          focused: false,
          postMessage: vi.fn(),
        },
      ],
    });
    await unfocusedSw.dispatchPush({
      notification: { title: 'Reward ready', body: 'Check rewards' },
      data: { route: '/rewards' },
    });
    expect(unfocusedSw.showNotification).toHaveBeenCalledTimes(1);
  });

  it('focuses an open Queki window and posts QUEKI_NOTIFICATION_CLICK on notification tap', async () => {
    const postMessage = vi.fn();
    const focus = vi.fn(async () => ({ postMessage }));
    const sw = createSwHarness({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)',
      windowClients: [
        {
          url: 'https://queki.app/dashboard',
          visibilityState: 'hidden',
          focused: false,
          focus,
          postMessage,
        },
      ],
    });

    const { close } = await sw.dispatchNotificationClick({ route: '/rewards' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'QUEKI_NOTIFICATION_CLICK',
      route: '/rewards',
    });
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it('opens a new Queki window at the target route when the app is closed, sanitizing cross-origin routes', async () => {
    const sw = createSwHarness({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)',
      windowClients: [],
    });

    await sw.dispatchNotificationClick({ route: '/wallet' });
    expect(sw.openWindow).toHaveBeenCalledWith('https://queki.app/wallet');

    await sw.dispatchNotificationClick({ route: 'https://evil.example/steal' });
    expect(sw.openWindow).toHaveBeenLastCalledWith('https://queki.app/');
  });
});
