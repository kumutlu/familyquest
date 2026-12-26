import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store/useStore';
import { approveChildQrJoinRequest, rejectChildQrJoinRequest } from '../lib/childQrOnboardingApi';
import { registerActivePairingSession } from '../lib/activePairingSession';
import { PairingCheck } from './PairingCheck';

export function LiveChildPairing({ sessionId, childId, name, children, onClose }: {
  sessionId: string; childId: string; name: string; children: ReactNode; onClose: () => void;
}) {
  const { t } = useTranslation('auth', { useSuspense: false });
  const familyId = useStore(s => s.currentUser?.familyId);
  const request = useStore(s => s.childQrJoinRequests?.find(r =>
    r.qrSessionId === sessionId && r.targetChildId === childId && r.familyId === familyId));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState('');
  const inFlight = useRef(false);

  useEffect(() => registerActivePairingSession(sessionId), [sessionId]);

  if (!request || !familyId) return <>{children}</>;
  const id = request.requestId || request.id;
  const status = result || (request.expiresAtMs <= Date.now() ? 'expired' : request.status);
  const deviceLabel = request.requesterDeviceLabel || t('childQr.prompt.defaultDevice', { defaultValue: 'device' });

  const respond = async (allow: boolean) => {
    if (inFlight.current || busy || status !== 'pending') return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      if (allow) await approveChildQrJoinRequest(familyId, id, childId);
      else await rejectChildQrJoinRequest(familyId, id);
      setResult(allow ? 'approved' : 'rejected');
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <div role="status" data-testid="live-child-pairing-prompt" className="space-y-4 p-6 text-center text-slate-950 dark:text-white">
      {status === 'pending' ? <>
        <h3 className="text-xl font-bold">
          {t('childQr.prompt.allowDevice', {
            device: deviceLabel,
            name,
            defaultValue: `Allow this ${deviceLabel} to access ${name}’s profile?`,
          })}
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">{deviceLabel}</p>
        <PairingCheck requestId={id} parent />
        {failed && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {t('childQr.prompt.saveFailed', { defaultValue: 'Could not save your decision. Check the Approval Center.' })}
          </p>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            disabled={busy}
            data-testid="live-pairing-reject-button"
            onClick={() => void respond(false)}
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 py-3 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {t('childQr.prompt.reject', { defaultValue: 'Reject' })}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="live-pairing-approve-button"
            onClick={() => void respond(true)}
            className="flex-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 py-3 font-bold text-white disabled:opacity-50"
          >
            {t('childQr.prompt.approve', { defaultValue: 'Approve' })}
          </button>
        </div>
      </> : <>
        <p className="font-semibold">
          {status === 'approved'
            ? t('childQr.prompt.approved', { defaultValue: 'Device approved.' })
            : status === 'rejected'
            ? t('childQr.prompt.rejected', { defaultValue: 'Request rejected.' })
            : t('childQr.prompt.expired', { defaultValue: 'Request expired.' })}
        </p>
        <button type="button" onClick={onClose} className="rounded-xl bg-indigo-600 px-6 py-3 text-white font-semibold">
          {t('childQr.prompt.done', { defaultValue: 'Done' })}
        </button>
      </>}
    </div>
  );
}
