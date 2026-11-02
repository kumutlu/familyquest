import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, ChevronDown, ChevronUp, Loader2, RefreshCw, Send } from 'lucide-react';
import { Button } from '../ui/Button';
import { formatDate } from '../../i18n/format';
import {
  inspectPushDiagnostics,
  sendTestPushToCurrentDevice,
  type PushDiagnosticsSnapshot,
  type SendTestPushResponse,
} from '../../lib/pushDiagnosticsApi';

export interface PushDiagnosticsPanelProps {
  familyId: string | null;
  userId: string | null;
  latestNotificationId: string | null;
}

export function PushDiagnosticsPanel({
  familyId,
  userId,
  latestNotificationId,
}: PushDiagnosticsPanelProps) {
  const { t } = useTranslation(['settings', 'common']);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [snapshot, setSnapshot] = useState<PushDiagnosticsSnapshot | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<SendTestPushResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const next = await inspectPushDiagnostics({
        familyId,
        userId,
        latestNotificationId,
      });
      setSnapshot(next);
    } finally {
      setLoading(false);
    }
  }, [familyId, userId, latestNotificationId]);

  useEffect(() => {
    if (open) {
      void loadSnapshot();
    }
  }, [open, loadSnapshot]);

  const handleSendTestPush = async () => {
    setSendingTest(true);
    setTestError(null);
    setTestResult(null);
    try {
      const result = await sendTestPushToCurrentDevice();
      setTestResult(result);
      await loadSnapshot();
    } catch (err) {
      const msg =
        (err as { message?: string })?.message ||
        t('pushDiag.testErrorFallback');
      setTestError(msg);
    } finally {
      setSendingTest(false);
    }
  };

  const hasTokenConfirmed = Boolean(
    snapshot && (snapshot.hasPushSubscription || snapshot.hasStoredToken),
  );

  return (
    <div className="pt-3 border-t border-gray-100" data-testid="push-diagnostics-section">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        data-testid="push-diagnostics-toggle"
        className="flex w-full items-center justify-between text-left py-1 text-xs font-semibold text-gray-600 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded"
      >
        <span className="flex items-center gap-1.5">
          <Activity size={14} className="text-primary-500" aria-hidden="true" />
          {t('pushDiag.title')}
        </span>
        {open ? (
          <ChevronUp size={14} aria-hidden="true" />
        ) : (
          <ChevronDown size={14} aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3.5 space-y-3 text-xs text-gray-700"
          data-testid="push-diagnostics-panel"
        >
          <div className="flex items-center justify-between">
            <p className="font-semibold text-gray-900">{t('pushDiag.subtitle')}</p>
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              disabled={loading}
              data-testid="refresh-push-diagnostics-btn"
              className="inline-flex items-center gap-1 text-primary-600 hover:text-primary-700 font-semibold disabled:opacity-50"
            >
              <RefreshCw
                size={12}
                className={loading ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              {t('pushDiag.refresh')}
            </button>
          </div>

          {!snapshot && loading ? (
            <div className="flex items-center gap-2 text-gray-500 py-2">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              {t('pushChecking')}
            </div>
          ) : snapshot ? (
            <dl className="divide-y divide-gray-200/70">
              <div className="flex items-center justify-between py-1.5 gap-2">
                <dt className="text-gray-500">{t('pushDiag.permission')}</dt>
                <dd className="font-semibold text-gray-900" data-testid="diag-permission">
                  {snapshot.permission}
                </dd>
              </div>
              <div className="flex items-center justify-between py-1.5 gap-2">
                <dt className="text-gray-500">{t('pushDiag.appMode')}</dt>
                <dd className="font-semibold text-gray-900" data-testid="diag-app-mode">
                  {snapshot.standalonePwa
                    ? t('pushDiag.modeStandalone')
                    : t('pushDiag.modeBrowserTab')}
                </dd>
              </div>
              <div className="flex items-center justify-between py-1.5 gap-2">
                <dt className="text-gray-500">{t('pushDiag.serviceWorker')}</dt>
                <dd className="font-semibold text-gray-900 text-right" data-testid="diag-sw-status">
                  {snapshot.serviceWorker.supported
                    ? `${snapshot.serviceWorker.activeScriptPath ?? 'none'} (${snapshot.serviceWorker.activeState}${
                        snapshot.serviceWorker.hasController ? ', controlling' : ''
                      })`
                    : 'unsupported'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-1.5 gap-2">
                <dt className="text-gray-500">{t('pushDiag.tokenPresent')}</dt>
                <dd className="font-semibold text-gray-900" data-testid="diag-token-exists">
                  {hasTokenConfirmed ? t('pushDiag.yes') : t('pushDiag.no')}
                </dd>
              </div>
              <div className="flex items-center justify-between py-1.5 gap-2">
                <dt className="text-gray-500">{t('pushDiag.deviceRegistered')}</dt>
                <dd className="font-semibold text-gray-900 text-right" data-testid="diag-device-registered">
                  {snapshot.isDeviceRegistered ? t('pushDiag.yes') : t('pushDiag.no')}
                  {snapshot.maskedDeviceId ? ` (${snapshot.maskedDeviceId})` : ''}
                </dd>
              </div>
              {snapshot.lastSeenAtMs ? (
                <div className="flex items-center justify-between py-1.5 gap-2">
                  <dt className="text-gray-500">{t('pushDiag.lastSynced')}</dt>
                  <dd className="font-semibold text-gray-900">
                    {formatDate(new Date(snapshot.lastSeenAtMs))}
                  </dd>
                </div>
              ) : null}
              <div className="py-1.5 space-y-1">
                <dt className="text-gray-500">{t('pushDiag.recentAttempt')}</dt>
                <dd className="font-medium text-gray-900" data-testid="diag-recent-delivery">
                  {snapshot.recentDelivery ? (
                    <span>
                      {`${snapshot.recentDelivery.status} — sent ${snapshot.recentDelivery.successCount}/${snapshot.recentDelivery.tokenCount}`}
                      {snapshot.recentDelivery.failureCount > 0
                        ? `, failed ${snapshot.recentDelivery.failureCount}`
                        : ''}
                      {snapshot.recentDelivery.lastErrorCode
                        ? ` (${snapshot.recentDelivery.lastErrorCode})`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-gray-500">{t('pushDiag.noRecentAttempt')}</span>
                  )}
                </dd>
              </div>
            </dl>
          ) : null}

          <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSendTestPush}
              disabled={sendingTest || !snapshot?.isDeviceRegistered}
              data-testid="send-test-push-btn"
            >
              {sendingTest ? (
                <Loader2 size={14} className="mr-1.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send size={14} className="mr-1.5" aria-hidden="true" />
              )}
              {t('pushDiag.sendTest')}
            </Button>
            {!snapshot?.isDeviceRegistered && (
              <span className="text-gray-500">{t('pushDiag.enableFirstHint')}</span>
            )}
          </div>

          {testResult && (
            <div
              role="status"
              data-testid="diag-test-push-result"
              className={`rounded-md p-2.5 text-xs ${
                testResult.status === 'sent'
                  ? 'bg-green-50 text-green-800 border border-green-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              <p className="font-semibold">
                {testResult.status === 'sent'
                  ? t('pushDiag.testSent', {
                      success: testResult.successCount,
                      total: testResult.tokenCount,
                    })
                  : t('pushDiag.testNotSent', { status: testResult.status })}
              </p>
              {(testResult.errorCode || testResult.errorMessage) && (
                <p className="mt-1">
                  {testResult.errorCode ? `${testResult.errorCode}: ` : ''}
                  {testResult.errorMessage ?? ''}
                </p>
              )}
              <p className="mt-1 text-[11px] opacity-80">{t('pushDiag.fcmAcceptanceNote')}</p>
            </div>
          )}

          {testError && (
            <div
              role="alert"
              data-testid="diag-test-push-error"
              className="rounded-md bg-red-50 border border-red-200 p-2.5 text-xs text-red-700"
            >
              {testError}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
