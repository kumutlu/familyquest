import { lazy, Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { generateChildQrToken, mapChildQrErrorKey } from '../lib/childQrOnboardingApi';
import { useStore } from '../store/useStore';
import { QRCodeSVG } from 'qrcode.react';
import { X, RefreshCw, Copy, Check, QrCode, Smartphone, ShieldCheck, Clock } from 'lucide-react';

const LiveChildPairing = lazy(() => import('./LiveChildPairing').then(m => ({ default: m.LiveChildPairing })));

interface ConnectChildDeviceQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  intent?: 'new_child_join' | 'existing_child_device_bind';
  targetChildId?: string;
  targetChildName?: string;
}

export function ConnectChildDeviceQrModal({
  isOpen,
  onClose,
  intent,
  targetChildId,
  targetChildName,
}: ConnectChildDeviceQrModalProps) {
  const { t } = useTranslation('auth', { useSuspense: false });
  const [loading, setLoading] = useState(false);
  const [retryable, setRetryable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string>();
  const [rawToken, setRawToken] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(900);
  const [copied, setCopied] = useState(false);
  const fetchedRef = useRef(false);

  const fetchToken = useCallback(async () => {
    setSessionId(undefined);
    setLoading(true);
    setError(null);
    try {
      const res = await generateChildQrToken(intent ? { intent, targetChildId } : undefined);
      setSessionId(res.qrSessionId);
      setRawToken(res.rawToken);
      setExpiresAtMs(res.expiresAtMs);
      setRemainingSeconds(Math.max(0, Math.floor((res.expiresAtMs - Date.now()) / 1000)));
    } catch (err: any) {
      const key = mapChildQrErrorKey(err);
      if (key === 'auth:childQr.errors.childNotFound' && targetChildId) {
        useStore.setState(s => ({
          familyMembers: s.familyMembers.filter(m => m.id !== targetChildId),
        }));
      }
      setRetryable(key === 'auth:childQr.errors.generic' || key === 'auth:childQr.errors.network');
      const displayKey =
        key === 'auth:childQr.errors.generic'
          ? 'childQr.errors.generateFailed'
          : key.replace(/^auth:/, '');
      setError(t(displayKey, { defaultValue: "We couldn't create the QR code. Please try again." }));
    } finally {
      setLoading(false);
    }
  }, [intent, targetChildId, t]);

  useEffect(() => {
    if (isOpen) {
      if (!fetchedRef.current) {
        fetchedRef.current = true;
        fetchToken();
      }
    } else {
      fetchedRef.current = false;
      setRawToken(null);
      setExpiresAtMs(null);
      setCopied(false);
    }
  }, [isOpen, fetchToken]);

  useEffect(() => {
    if (!expiresAtMs) return;
    const interval = setInterval(() => {
      const diff = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
      setRemainingSeconds(diff);
      if (diff === 0) {
        clearInterval(interval);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [expiresAtMs]);

  if (!isOpen) return null;

  const joinLink = rawToken ? `${window.location.origin}/join-qr?token=${rawToken}` : '';

  const handleCopy = async () => {
    if (!joinLink) return;
    try {
      await navigator.clipboard.writeText(joinLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  };

  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const timeFormatted = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;

  const isNewChild = intent === 'new_child_join';
  const title = isNewChild
    ? t('childQr.modal.newTitle', { defaultValue: 'Add Child via QR Code' })
    : targetChildName
    ? t('childQr.modal.childTitle', { name: targetChildName, defaultValue: `Connect Device for ${targetChildName}` })
    : t('childQr.modal.defaultTitle', { defaultValue: 'Connect Child Device' });

  const description = isNewChild
    ? t('childQr.modal.newDesc', { defaultValue: "Scan this QR code from your child's device to join your family." })
    : targetChildName
    ? t('childQr.modal.childDesc', {
        name: targetChildName,
        defaultValue: `On ${targetChildName}'s phone, choose Join Family → Scan QR code. Keep this window open.`,
      })
    : t('childQr.modal.defaultDesc', { defaultValue: "Scan this QR code from your child's device to start pairing." });

  const step3 = isNewChild
    ? t('childQr.modal.step3New', { defaultValue: 'Approve to add your child to the family' })
    : targetChildName
    ? t('childQr.modal.step3Child', { name: targetChildName, defaultValue: `Approve to connect device for ${targetChildName}` })
    : t('childQr.modal.step3Default', { defaultValue: 'Select existing child profile & approve' });

  const content = (
    <div className="p-4 sm:p-6 text-center">
      {loading ? (
        <div className="py-12 flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin" />
          <p className="text-sm font-medium text-slate-500 dark:text-slate-300">
            {t('childQr.modal.loading', { defaultValue: 'Loading one-time QR code...' })}
          </p>
        </div>
      ) : error ? (
        <div className="py-8 flex flex-col items-center gap-3">
          <div className="p-3 rounded-full bg-red-50 dark:bg-red-950/50 text-red-600">
            <X className="w-6 h-6" />
          </div>
          <p role="alert" className="text-sm text-red-600 dark:text-red-400 font-medium">{error}</p>
          <button
            onClick={retryable ? fetchToken : onClose}
            className="mt-2 px-4 py-2 rounded-xl bg-indigo-600 text-white font-medium text-sm hover:bg-indigo-700 transition-colors"
          >
            {retryable ? t('childQr.modal.tryAgain', { defaultValue: 'Try Again' }) : t('childQr.prompt.dismiss')}
          </button>
        </div>
      ) : rawToken ? (
        <div className="flex flex-col items-center gap-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {description}
          </p>

          {/* QR Container with Standards-Compliant ISO/IEC 18004 QRCodeSVG */}
          <div
            data-testid="qr-code-container"
            className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-center max-w-full"
          >
            <QRCodeSVG
              value={joinLink}
              size={200}
              level="M"
              marginSize={2}
              aria-label={t('childQr.modal.qrAriaLabel', { defaultValue: 'Child device onboarding QR code' })}
            />
          </div>

          {/* Hidden payload input for link test inspection */}
          <input
            type="hidden"
            data-testid="qr-copy-link-input"
            value={joinLink}
            readOnly
          />
          <span data-testid="qr-raw-token" className="hidden">
            {rawToken}
          </span>

          {/* Timer & Security Note */}
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 text-xs font-semibold">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/50">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{t('childQr.modal.expiresIn', { time: timeFormatted, defaultValue: `Expires in: ${timeFormatted}` })}</span>
            </div>
            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{t('childQr.modal.oneTime', { defaultValue: 'One-Time Secure Link' })}</span>
            </div>
          </div>

          {/* Actions */}
          <div className="w-full pt-2 flex flex-col gap-2">
            <button
              data-testid="copy-join-link-button"
              onClick={handleCopy}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>{t('childQr.modal.copied', { defaultValue: 'Link Copied!' })}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>{t('childQr.modal.copyLink', { defaultValue: 'Copy Join Link' })}</span>
                </>
              )}
            </button>

            <button
              data-testid="refresh-qr-button"
              onClick={fetchToken}
              className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl text-indigo-600 dark:text-indigo-400 font-medium text-xs hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('childQr.modal.generateNew', { defaultValue: 'Generate New QR Code' })}</span>
            </button>
          </div>

          {/* Step indicator */}
          <div className="w-full mt-2 pt-4 border-t border-slate-100 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
              <Smartphone className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>{t('childQr.modal.nextTitle', { defaultValue: 'What happens next?' })}</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 pl-1">
              <li>{t('childQr.modal.step1', { defaultValue: 'Child scans QR code on their device' })}</li>
              <li>{t('childQr.modal.step2', { defaultValue: 'Join request appears on your screen and in Approval Center' })}</li>
              <li>{step3}</li>
            </ol>
          </div>
        </div>
      ) : null}
    </div>
  );

  return (
    <div
      data-testid="connect-child-qr-modal"
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
    >
      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 max-h-[90dvh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white truncate">
              {title}
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label={t('childQr.prompt.dismiss', { defaultValue: 'Close' })}
            className="p-2 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {sessionId && targetChildId ? (
          <Suspense fallback={content}>
            <LiveChildPairing sessionId={sessionId} childId={targetChildId} name={targetChildName || t('childQr.prompt.defaultChild', { defaultValue: 'your child' })} onClose={onClose}>
              {content}
            </LiveChildPairing>
          </Suspense>
        ) : content}
      </div>
    </div>
  );
}
