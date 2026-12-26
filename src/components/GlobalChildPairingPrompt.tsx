import { useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Smartphone, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import { isActiveMember, isParentRole } from '../lib/roles';
import { approveChildQrJoinRequest, rejectChildQrJoinRequest } from '../lib/childQrOnboardingApi';
import { useIsPairingSessionActive } from '../lib/activePairingSession';
import { PairingCheck } from './PairingCheck';

export function GlobalChildPairingPrompt() {
  const { t } = useTranslation('auth', { useSuspense: false });
  const location = useLocation();
  const currentUser = useStore(s => s.currentUser);
  const familyMembers = useStore(s => s.familyMembers);
  const childQrJoinRequests = useStore(s => s.childQrJoinRequests);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const isParent = isParentRole(currentUser?.role);
  const familyId = currentUser?.familyId;
  const onReviewPage = location.pathname.startsWith('/review');

  const pendingRequest = isParent && familyId && !onReviewPage
    ? (childQrJoinRequests || []).find((r: any) => {
        const id = r.requestId || r.id;
        if (!id || dismissedIds.has(id)) return false;
        if (r.status !== 'pending') return false;
        if (typeof r.expiresAtMs === 'number' && r.expiresAtMs <= Date.now()) return false;
        if (r.targetChildId && familyMembers.length > 0) {
          const target = familyMembers.find(m => m.id === r.targetChildId);
          if (!target || !isActiveMember(target)) return false;
        }
        return true;
      })
    : undefined;

  const isHandledByModal = useIsPairingSessionActive(pendingRequest?.qrSessionId);

  if (!pendingRequest || !familyId || isHandledByModal) return null;

  const requestId: string = pendingRequest.requestId || pendingRequest.id;
  const isNewChild = pendingRequest.intent === 'new_child_join';
  const targetChild = pendingRequest.targetChildId
    ? familyMembers.find(m => m.id === pendingRequest.targetChildId)
    : undefined;
  const childName =
    targetChild?.displayName ||
    pendingRequest.targetChildName ||
    pendingRequest.requesterDisplayName ||
    t('childQr.prompt.defaultChild', { defaultValue: 'your child' });
  const deviceLabel =
    pendingRequest.requesterDeviceLabel ||
    t('childQr.prompt.defaultDevice', { defaultValue: 'device' });

  const dismiss = () => {
    setErrorMsg(null);
    setDismissedIds(prev => new Set(prev).add(requestId));
  };

  const respond = async (allow: boolean) => {
    if (inFlightRef.current || busyId) return;
    inFlightRef.current = true;
    setBusyId(requestId);
    setErrorMsg(null);
    try {
      if (allow) {
        await approveChildQrJoinRequest(
          familyId,
          requestId,
          isNewChild ? undefined : pendingRequest.targetChildId,
        );
      } else {
        await rejectChildQrJoinRequest(familyId, requestId);
      }
      setDismissedIds(prev => new Set(prev).add(requestId));
    } catch {
      setErrorMsg(t('childQr.prompt.saveFailed', { defaultValue: 'Could not save your decision. Check the Approval Center.' }));
    } finally {
      inFlightRef.current = false;
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-live="assertive"
      data-testid="global-child-pairing-prompt"
      className="fixed bottom-20 right-3 sm:bottom-6 sm:right-6 z-[70] w-[calc(100vw-1.5rem)] max-w-sm rounded-2xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 p-4 shadow-2xl text-slate-900 dark:text-white"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300 shrink-0">
            <Smartphone className="w-4 h-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-bold leading-snug">
            {isNewChild
              ? t('childQr.prompt.newChildWantsJoin', {
                  name: pendingRequest.requesterDisplayName || childName,
                  defaultValue: `${pendingRequest.requesterDisplayName || childName} wants to join your family?`,
                })
              : t('childQr.prompt.allowDevice', {
                  device: deviceLabel,
                  name: childName,
                  defaultValue: `Allow this ${deviceLabel} to access ${childName}’s profile?`,
                })}
          </h3>
        </div>
        <button
          type="button"
          aria-label={t('childQr.prompt.dismiss', { defaultValue: 'Dismiss' })}
          onClick={dismiss}
          className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <PairingCheck requestId={requestId} parent />

      {errorMsg && (
        <p role="alert" className="mb-2 text-xs text-red-600 dark:text-red-400 text-center">
          {errorMsg}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          data-testid="global-pairing-reject-button"
          disabled={Boolean(busyId)}
          onClick={() => void respond(false)}
          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          {t('childQr.prompt.reject', { defaultValue: 'Reject' })}
        </button>
        <button
          type="button"
          data-testid="global-pairing-approve-button"
          disabled={Boolean(busyId)}
          onClick={() => void respond(true)}
          className="flex-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          {t('childQr.prompt.approve', { defaultValue: 'Approve' })}
        </button>
      </div>
    </div>
  );
}
