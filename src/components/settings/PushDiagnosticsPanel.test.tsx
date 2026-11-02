import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '../../i18n';
import { PushDiagnosticsPanel } from './PushDiagnosticsPanel';

const diagMocks = vi.hoisted(() => ({
  inspectPushDiagnostics: vi.fn(),
  sendTestPushToCurrentDevice: vi.fn(),
}));

vi.mock('../../lib/pushDiagnosticsApi', () => ({
  inspectPushDiagnostics: (...args: unknown[]) => diagMocks.inspectPushDiagnostics(...args),
  sendTestPushToCurrentDevice: (...args: unknown[]) => diagMocks.sendTestPushToCurrentDevice(...args),
}));

describe('PushDiagnosticsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    diagMocks.inspectPushDiagnostics.mockResolvedValue({
      support: 'supported',
      permission: 'granted',
      iosDevice: true,
      standalonePwa: true,
      serviceWorker: {
        supported: true,
        hasController: true,
        rootScopeRegistered: true,
        activeScriptPath: '/sw.js',
        activeState: 'activated',
        legacyMessagingWorkerPresent: false,
      },
      hasPushSubscription: true,
      hasStoredToken: true,
      isDeviceRegistered: true,
      maskedDeviceId: 'dev_…9876',
      lastSeenAtMs: 1700000000000,
      recentDelivery: {
        notificationId: 'task_approve_1',
        status: 'completed',
        tokenCount: 1,
        successCount: 1,
        failureCount: 0,
        lastErrorCode: null,
        attemptedAtMs: 1700000005000,
      },
    });
    diagMocks.sendTestPushToCurrentDevice.mockResolvedValue({
      status: 'sent',
      tokenCount: 1,
      successCount: 1,
      failureCount: 0,
      invalidRemoved: 0,
      sentAtMs: 1700000010000,
      dryRun: false,
      errorCode: null,
      errorMessage: null,
    });
  });

  it('expands on click, displays safe diagnostic status without tokens, and sends a test push', async () => {
    const user = userEvent.setup();
    render(
      <PushDiagnosticsPanel
        familyId="fam1"
        userId="owner1"
        latestNotificationId="task_approve_1"
      />,
    );

    expect(screen.queryByTestId('push-diagnostics-panel')).toBeNull();
    expect(diagMocks.inspectPushDiagnostics).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('push-diagnostics-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('diag-permission')).toHaveTextContent('granted');
    });
    expect(screen.getByTestId('diag-app-mode')).toHaveTextContent(/Installed PWA/i);
    expect(screen.getByTestId('diag-sw-status')).toHaveTextContent('/sw.js (activated, controlling)');
    expect(screen.getByTestId('diag-token-exists')).toHaveTextContent('Yes');
    expect(screen.getByTestId('diag-device-registered')).toHaveTextContent('Yes (dev_…9876)');
    expect(screen.getByTestId('diag-recent-delivery')).toHaveTextContent('completed — sent 1/1');

    await user.click(screen.getByTestId('send-test-push-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('diag-test-push-result')).toHaveTextContent(/FCM accepted test push/i);
    });
    expect(diagMocks.sendTestPushToCurrentDevice).toHaveBeenCalledTimes(1);
  });
});
