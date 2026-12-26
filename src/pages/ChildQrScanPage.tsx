import { ChildPairCamera, pairingToken } from '../components/ChildPairCamera';
import { PairingCheck } from '../components/PairingCheck';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { signInWithCustomToken } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  scanChildQrToken,
  submitChildQrJoinRequest,
  getChildQrJoinStatus,
  exchangeApprovedChildQrRequest,
  mapChildQrErrorKey,
  storeQrJoinRequestHandle,
  readQrJoinRequestHandle,
  clearQrJoinRequestHandle,
  type ChildQrRequestHandle,
} from '../lib/childQrOnboardingApi';
import { QrCode, Smartphone, Clock, RefreshCw, CheckCircle2, XCircle, ArrowRight, ShieldCheck } from 'lucide-react';

type Step = 'scan' | 'submitting' | 'waiting' | 'approved' | 'rejected' | 'expired' | 'error';

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Device';
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  return 'Web Browser';
}

export function ChildQrScanPage() {
  const { t } = useTranslation('auth', { useSuspense: false });
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('scan');
  const [tokenInput, setTokenInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [handle, setHandle] = useState<ChildQrRequestHandle | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nameWarning, setNameWarning] = useState<string | null>(null);

  const submitted = useRef<ChildQrRequestHandle | null>(null);
  const generation = useRef(0);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const formatQrError = useCallback((err: unknown, fallback: string) => {
    const key = mapChildQrErrorKey(err);
    const shortKey = key.replace(/^auth:/, '');
    return t(shortKey, { defaultValue: fallback });
  }, [t]);

  const stopPolling = useCallback(() => {
    generation.current++;
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  const handleApprovedExchange = useCallback(async (h: ChildQrRequestHandle) => {
    stopPolling();
    setStep('approved');
    try {
      const exchangeRes = await exchangeApprovedChildQrRequest(h);
      await signInWithCustomToken(auth, exchangeRes.customToken);
      clearQrJoinRequestHandle();
      setTimeout(() => {
        navigate('/', { replace: true });
      }, 1000);
    } catch (err: any) {
      setErrorMessage(formatQrError(err, 'Failed to complete device binding.'));
      setStep('error');
    }
  }, [stopPolling, navigate, formatQrError]);

  const startPolling = useCallback((h: ChildQrRequestHandle) => {
    stopPolling();
    setHandle(h);
    setStep('waiting');

    const current = generation.current;
    let pending = false;
    const checkStatus = async () => {
      if (pending || current !== generation.current) return;
      pending = true;
      try {
        const res = await getChildQrJoinStatus(h);
        if (current !== generation.current) return;
        if (res.status === 'approved') {
          void handleApprovedExchange(h);
        } else if (res.status === 'rejected') {
          stopPolling();
          clearQrJoinRequestHandle();
          setStep('rejected');
        } else if (res.status === 'expired' || res.status === 'revoked') {
          stopPolling();
          clearQrJoinRequestHandle();
          setStep('expired');
        }
      } catch (err: any) {
        if (current === generation.current && err?.code === 'functions/not-found') {
          stopPolling();
          clearQrJoinRequestHandle();
          setStep('expired');
        }
      } finally {
        pending = false;
      }
    };

    void checkStatus();
    pollingRef.current = setInterval(checkStatus, 2500);
  }, [stopPolling, handleApprovedExchange]);

  const processToken = useCallback(async (token: string, name: string) => {
    if (auth.currentUser) {
      setErrorMessage(t('childQr.signOutFirst', { defaultValue: 'Sign out first, then scan the code on the child’s device.' }));
      setStep('error');
      return;
    }
    const trimmedName = name.trim();
    if (trimmedName.length > 40) {
      setErrorMessage(t('childQr.errors.nameTooLong', { defaultValue: 'Name must be 40 characters or less.' }));
      setStep('error');
      return;
    }
    setErrorMessage(null);
    setNameWarning(null);
    setStep('submitting');
    try {
      const preview = await scanChildQrToken(token);
      if (!trimmedName && preview.intent !== 'existing_child_device_bind') {
        setTokenInput(token);
        setNameWarning(t('childQr.errors.nameRequired', { defaultValue: 'Please enter your name before continuing.' }));
        setStep('scan');
        return;
      }
      const deviceLabel = getDeviceLabel();
      const subRes = await submitChildQrJoinRequest(token, trimmedName || deviceLabel, deviceLabel);
      const newHandle: ChildQrRequestHandle = {
        requestId: subRes.requestId,
        requestSecret: subRes.requestSecret,
      };
      storeQrJoinRequestHandle(newHandle);
      if (searchParams.has('token')) {
        submitted.current = newHandle;
        navigate('/join-qr', { replace: true });
      } else startPolling(newHandle);
    } catch (err: any) {
      setErrorMessage(formatQrError(err, 'This QR code or invitation link isn\'t valid. Please try again.'));
      setStep('error');
    }
  }, [startPolling, navigate, searchParams, t, formatQrError]);

  // Initial check for URL token or saved local handle
  useEffect(() => {
    const rawUrlToken = searchParams.get('token');
    const urlToken = typeof rawUrlToken === 'string' ? rawUrlToken.trim() : '';

    if (urlToken) {
      // Fresh QR token explicitly provided in URL takes precedence over any stale persisted handle
      stopPolling();
      clearQrJoinRequestHandle();
      setHandle(null);
      setTokenInput(urlToken);
      setStep('scan');
    } else {
      // Only restore previous pending handle if NO token is present in the URL
      const savedHandle = submitted.current ?? readQrJoinRequestHandle();
      submitted.current = null;
      if (savedHandle) {
        startPolling(savedHandle);
      }
    }

    return () => stopPolling();
  }, [searchParams, startPolling, stopPolling]);

  const handleSubmitInput = (e: React.FormEvent) => {
    e.preventDefault();
    const token = searchParams.get('token') || tokenInput.trim();
    if (!token) return;
    void processToken(pairingToken(token) ?? token, displayNameInput);
  };

  const handleReset = () => {
    stopPolling();
    clearQrJoinRequestHandle();
    setHandle(null);
    if (searchParams.has('token')) navigate('/join-qr', { replace: true });
    setTokenInput('');
    setDisplayNameInput('');
    setErrorMessage(null);
    setNameWarning(null);
    setStep('scan');
  };

  const activeToken = searchParams.get('token') || tokenInput.trim();

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-white flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-800/80 backdrop-blur-xl border border-slate-200 dark:border-slate-700/60 rounded-3xl p-5 sm:p-8 shadow-xl dark:shadow-2xl">
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-3 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30 shrink-0">
            <Smartphone className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-slate-900 dark:text-white">Queki</h1>
            <p className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold uppercase tracking-wider">
              {t('childQr.headerSubtitle', { defaultValue: 'Child Device Join' })}
            </p>
          </div>
        </div>

        {/* Step 1: Scan / Enter Link */}
        {step === 'scan' && (
          <div className="space-y-5">
            <div className="text-center space-y-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {t('childQr.connectTitle', { defaultValue: 'Connect Your Device' })}
              </h2>
              {!searchParams.has('token') && <ChildPairCamera onScan={token => void processToken(token, '')} />}
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {activeToken
                  ? t('childQr.hintWithLink', { defaultValue: 'Ask your parent to approve this device. Enter your name only if you are new.' })
                  : t('childQr.hintWithoutLink', { defaultValue: 'Scan the code from your parent’s phone, or paste the invitation link.' })}
              </p>
            </div>

            <form onSubmit={handleSubmitInput} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('childQr.nameLabel', { defaultValue: "What's your name?" })}
                </label>
                <input
                  data-testid="qr-display-name-input"
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => {
                    setDisplayNameInput(e.target.value);
                    if (nameWarning) setNameWarning(null);
                  }}
                  placeholder="e.g. Alex"
                  maxLength={40}
                  className="w-full py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {nameWarning ? (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-medium">{nameWarning}</p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('childQr.nameOptionalHint', { defaultValue: 'Optional when connecting to an existing child profile.' })}
                  </p>
                )}
              </div>

              {!searchParams.get('token') && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('childQr.linkLabel', { defaultValue: 'Invitation link' })}
                  </label>
                  <div className="relative">
                    <input
                      data-testid="qr-token-input"
                      type="text"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder={t('childQr.linkPlaceholder', { defaultValue: 'Paste your Queki link here' })}
                      className="w-full py-3 pl-3.5 pr-10 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 placeholder:font-sans text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                    />
                    <QrCode className="absolute right-3.5 top-3.5 w-4 h-4 text-slate-400 dark:text-slate-500" />
                  </div>
                </div>
              )}

              <button
                data-testid="submit-qr-token-button"
                type="submit"
                disabled={!activeToken}
                className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25"
              >
                <span>{t('childQr.sendRequest', { defaultValue: 'Send Join Request' })}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* Step 2: Submitting */}
        {step === 'submitting' && (
          <div className="py-8 text-center space-y-4">
            <RefreshCw className="w-10 h-10 text-indigo-500 dark:text-indigo-400 animate-spin mx-auto" />
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {t('childQr.submittingTitle', { defaultValue: 'Submitting Request...' })}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t('childQr.submittingBody', { defaultValue: 'Connecting to your family server' })}
              </p>
            </div>
          </div>
        )}

        {/* Step 3: Waiting for Parent Approval */}
        {step === 'waiting' && (
          <div className="py-6 text-center space-y-6">
            <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
              <div className="absolute inset-0 rounded-full bg-indigo-500/20 animate-ping" />
              <div className="relative w-16 h-16 rounded-full bg-indigo-100 dark:bg-indigo-600/30 border border-indigo-300 dark:border-indigo-400/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Clock className="w-8 h-8 animate-spin" style={{ animationDuration: '6s' }} />
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {t('childQr.waitingTitle', { defaultValue: 'Waiting for Parent Approval' })}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-xs mx-auto">
                {t('childQr.waitingBody', { defaultValue: 'Ask your parent to check this device in their' })}{' '}
                <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                  {t('childQr.waitingApprovalCenter', { defaultValue: 'Approval Center' })}
                </span>.
              </p>
            </div>

            {handle && <PairingCheck requestId={handle.requestId} />}
            <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/50 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{t('childQr.waitingHint', { defaultValue: 'Your profile opens only after approval.' })}</span>
            </div>

            <button
              type="button"
              data-testid="scan-another-qr-button"
              onClick={handleReset}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 dark:hover:text-white font-medium text-xs transition-colors border border-slate-200 dark:border-slate-600/50"
            >
              {t('childQr.scanAnother', { defaultValue: 'Scan another QR' })}
            </button>
          </div>
        )}

        {/* Step 4: Approved */}
        {step === 'approved' && (
          <div className="py-8 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {t('childQr.approvedTitle', { defaultValue: 'Request Approved!' })}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {t('childQr.approvedBody', { defaultValue: 'Signing you into your family account...' })}
              </p>
            </div>
          </div>
        )}

        {/* Step 5: Rejected */}
        {step === 'rejected' && (
          <div className="py-6 text-center space-y-6">
            <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <XCircle className="w-10 h-10" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {t('childQr.rejectedTitle', { defaultValue: 'Request Declined' })}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {t('childQr.rejectedBody', { defaultValue: 'Your parent rejected this join request.' })}
              </p>
            </div>
            <button
              onClick={handleReset}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-900 dark:text-white font-medium text-xs transition-colors"
            >
              {t('childQr.scanNew', { defaultValue: 'Scan New QR Code' })}
            </button>
          </div>
        )}

        {/* Step 6: Expired */}
        {step === 'expired' && (
          <div className="py-6 text-center space-y-6">
            <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <Clock className="w-10 h-10" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {t('childQr.expiredTitle', { defaultValue: 'QR Code Expired' })}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {t('childQr.expiredBody', { defaultValue: 'This QR code or join request has expired. Please request a new QR code from your parent.' })}
              </p>
            </div>
            <button
              onClick={handleReset}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-900 dark:text-white font-medium text-xs transition-colors"
            >
              {t('childQr.scanNew', { defaultValue: 'Scan New QR Code' })}
            </button>
          </div>
        )}

        {/* Error */}
        {step === 'error' && (
          <div className="py-6 text-center space-y-6">
            <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <XCircle className="w-10 h-10" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {t('childQr.errorTitle', { defaultValue: 'Unable to Join' })}
              </h2>
              <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-medium">
                {errorMessage || t('childQr.errorBody', { defaultValue: 'Something went wrong while connecting this device.' })}
              </p>
            </div>
            <button
              onClick={handleReset}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-900 dark:text-white font-medium text-xs transition-colors"
            >
              {t('childQr.tryAgain', { defaultValue: 'Try Scanning Again' })}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
