import { useState, useMemo, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Badge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { useStore } from '../../store/useStore';
import { CurrencyDisplay } from '../ui/CurrencyDisplay';
import { Clock } from 'lucide-react';
import { approvalKey, type ApprovalType } from '../../lib/approvalContracts';
import {
  approveGoalWithdrawal,
  rejectGoalWithdrawal,
  mapApprovalError,
} from '../../lib/api';
import { HistoryActionControl } from '../reversals/HistoryActionControl';
import type { ReversalSourceKind } from '../../lib/reversalApi';
import { currencySymbolFromCode, formatDate, resolveFamilyCurrencyCode } from '../../i18n/format';
import { RequestCard } from '../requests/RequestCard';
import { WalletMoneyText } from '../privacy/WalletMoneyText';
import { useRequestDetail } from '../requests/RequestDetailContext';
import { normalizeRequest, type RequestCategory, type RequestContext } from '../../lib/requestModel';
import { isPendingApprovalStatus } from '../../lib/requestStatus';
import { getRequestActions } from '../../lib/requestActions';
import {
  canAcceptMoneyRequest,
  canApproveMoneyRequest,
  canRejectMoneyRequest,
  type MoneyRequestIdentity,
} from '../../lib/moneyRequestContracts';
import { isPetBoxEnabled } from '../../lib/familyFeatures';
import { approveChildJoinRequest, rejectChildJoinRequest } from '../../lib/childJoinApi';
import { approveChildQrJoinRequest, rejectChildQrJoinRequest as rejectChildQrJoinRequestApi } from '../../lib/childQrOnboardingApi';
import { ChildQrDeviceJoinApprovalCard } from '../ChildQrDeviceJoinApprovalCard';
import { resolveAvatarImage } from '../../config/avatarCatalog';
import { isActiveMember } from '../../lib/roles';


export function ApprovalCenter() {
  const { t } = useTranslation('approvals');
  const { currentUser, tasks, familyMembers, familyData, rewards, taskCompletions, transferRequests, moneyRequests, petboxRequests, profileUpdateRequests, goalRequests, savingsGoals, childJoinRequests, childQrJoinRequests, bootstrapStatus, featureErrors } = useStore();
  const { openRequest } = useRequestDetail();

  const qrStatus = bootstrapStatus?.['childQrJoinRequests'];
  const isQrLoading =
    Boolean(bootstrapStatus) &&
    (qrStatus === 'loading' || qrStatus === 'idle');
  const isQrError = qrStatus === 'error' || Boolean(featureErrors?.['childQrJoinRequests']);

  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');
  const [processing, setProcessing] = useState<Record<string, 'approve' | 'reject' | 'accept'>>({});
  const inFlightKeys = useRef(new Set<string>());
  const [optimisticallyRemovedIds, setOptimisticallyRemovedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');

  const timeline = useMemo(() => {
    let items: any[] = [];

    // 1. Task Completions
    items.push(...taskCompletions.map(c => ({
      ...c,
      category: 'task',
      sortDate: c.completedAt?.toDate ? c.completedAt.toDate() : new Date(),
      isPending: c.status === 'pending_approval'
    })));

    // 2. Transfer Requests
    items.push(...(transferRequests || []).map(r => ({
      ...r,
      category: 'transfer',
      sortDate: r.createdAt?.toDate ? r.createdAt.toDate() : new Date(),
      isPending: r.status === 'pending'
    })));

    // 3. Money Requests (from sibling or to parent)
    items.push(...(moneyRequests || []).map(r => ({
      ...r,
      category: 'money_request',
      sortDate: r.createdAt?.toDate ? r.createdAt.toDate() : new Date(),
      isPending: isPendingApprovalStatus(r.status)
    })));

    // 4. Pet Box Requests
    if (isPetBoxEnabled(familyData)) items.push(...(petboxRequests || []).map(r => ({
      ...r,
      category: 'petbox',
      sortDate: r.createdAt?.toDate ? r.createdAt.toDate() : new Date(),
      isPending: r.status === 'pending'
    })));

    // 5. Profile Update Requests
    items.push(...(profileUpdateRequests || []).map(r => ({
      ...r,
      category: 'profile_update',
      sortDate: r.createdAt?.toDate ? r.createdAt.toDate() : new Date(),
      isPending: r.status === 'pending'
    })));

    // 6. Goal Requests (contribution approvals + withdrawal requests)
    items.push(...(goalRequests || []).map(r => {
      const goal = savingsGoals.find(g => g.id === r.goalId || g.goalId === r.goalId);
      return {
        ...r,
        category: 'goal',
        goalTitle: goal?.title ?? 'goal',
        sortDate: r.createdAt?.toDate ? r.createdAt.toDate() : new Date(),
        isPending: r.status === 'pending',
      };
    }));

    // 7. Child join requests (mandatory parent approval before a managed-child
    // identity is created). The documents carry no credential material.
    items.push(...(childJoinRequests || []).map(r => ({
      id: r.id,
      category: 'child_join',
      requestedUsername: r.displayUsername || r.normalizedUsername || '',
      status: r.status,
      sortDate: r.createdAt?.toDate
        ? r.createdAt.toDate()
        : new Date(typeof r.createdAtMs === 'number' ? r.createdAtMs : Date.now()),
      isPending: r.status === 'pending',
    })));

    // 8. Child QR Device Join requests
    items.push(...(childQrJoinRequests || []).filter((r: any) => {
      if (r.status === 'pending' && r.expiresAtMs && r.expiresAtMs <= Date.now()) return false;
      if (r.status === 'pending' && r.targetChildId && familyMembers.length > 0) {
        const target = familyMembers.find(m => m.id === r.targetChildId);
        if (!target || !isActiveMember(target)) return false;
      }
      return true;
    }).map((r: any) => {
      const intent = r.intent === 'new_child_join' ? 'new_child_join' : 'existing_child_device_bind';
      const targetChild = r.targetChildId ? familyMembers.find(m => m.id === r.targetChildId) : undefined;
      return {
        id: r.id || r.requestId,
        category: 'child_qr_join',
        status: r.status,
        intent,
        targetChildId: r.targetChildId,
        targetChildName: r.targetChildName || targetChild?.displayName,
        requesterDisplayName: r.requesterDisplayName,
        requesterDeviceLabel: r.requesterDeviceLabel,
        sortDate: r.createdAt?.toDate
          ? r.createdAt.toDate()
          : new Date(typeof r.createdAtMs === 'number' ? r.createdAtMs : Date.now()),
        isPending: r.status === 'pending',
      };
    }));

    items.sort((a, b) => b.sortDate.getTime() - a.sortDate.getTime());
    return items;
  }, [taskCompletions, transferRequests, moneyRequests, petboxRequests, profileUpdateRequests, goalRequests, savingsGoals, childJoinRequests, childQrJoinRequests, familyData, familyMembers]);


  const itemKey = (item: any) => approvalKey(item.category as ApprovalType, item.id);
  const pendingApprovals = timeline.filter(item => item.isPending && !optimisticallyRemovedIds.has(itemKey(item)));
  const historyApprovals = timeline.filter(item => !item.isPending).slice(0, 20);

  useEffect(() => {
    const stillPending = new Set(timeline.filter(item => item.isPending).map(itemKey));
    setOptimisticallyRemovedIds(previous => {
      const reconciled = new Set([...previous].filter(key => stillPending.has(key)));
      return reconciled.size === previous.size ? previous : reconciled;
    });
  }, [timeline]);

  /**
   * Technical context attached to developer logs for any approval failure.
   * Never rendered to the user.
   */
  const errorContext = (item: any, operation: string) => ({
    requestPath: `families/${currentUser?.familyId}/${item.category}/${item.id}`,
    actorId: currentUser?.id,
    actorRole: currentUser?.role,
    actorFamilyId: currentUser?.familyId,
    requestFamilyId: item.familyId ?? currentUser?.familyId,
    requestStatus: item.status,
    operation,
  });

  /**
   * A stale card (already approved/rejected/cancelled/expired/deleted) is simply
   * dropped from Pending with a neutral message — never a permission error.
   */
  const handleActionError = (err: unknown, item: any, key: string, operation: string) => {
    const mapped = mapApprovalError(err, errorContext(item, operation));
    if (mapped.stale) setOptimisticallyRemovedIds(prev => new Set(prev).add(key));
    setError(mapped.message);
  };

  const handleApprove = async (item: any) => {
    if (!currentUser) return;
    const key = itemKey(item);
    if (inFlightKeys.current.has(key)) return;
    inFlightKeys.current.add(key);
    setProcessing(previous => ({ ...previous, [key]: 'approve' }));
    setError('');
    try {
      if (item.category === 'goal') {
        // Only withdrawal requests require parent approval; contribution
        // requests are also surfaced here when approvalRequired was set.
        await approveGoalWithdrawal(currentUser.familyId, item.id, `${Date.now()}-${item.id}`);
      } else if (item.category === 'child_join') {
        await approveChildJoinRequest(currentUser.familyId, item.id);
      } else {
        await getRequestActions(item.category as RequestCategory).approve?.(currentUser.familyId, item.id);
      }
      setOptimisticallyRemovedIds(prev => new Set(prev).add(key));
    } catch (err: unknown) {
      handleActionError(err, item, key, 'approve');
    } finally {
      inFlightKeys.current.delete(key);
      setProcessing(previous => { const next = { ...previous }; delete next[key]; return next; });
    }
  };

  const handleReject = async (item: any) => {
    if (!currentUser) return;
    const key = itemKey(item);
    if (inFlightKeys.current.has(key)) return;
    const rejectionReason = 'Rejected';
    inFlightKeys.current.add(key);
    setProcessing(previous => ({ ...previous, [key]: 'reject' }));
    setError('');
    try {
      if (item.category === 'goal') {
        await rejectGoalWithdrawal(currentUser.familyId, item.id, rejectionReason);
      } else if (item.category === 'child_join') {
        await rejectChildJoinRequest(currentUser.familyId, item.id);
      } else {
        await getRequestActions(item.category as RequestCategory).reject?.(currentUser.familyId, item.id, rejectionReason);
      }
      setOptimisticallyRemovedIds(prev => new Set(prev).add(key));
    } catch (err: unknown) {
      handleActionError(err, item, key, 'reject');
    } finally {
      inFlightKeys.current.delete(key);
      setProcessing(previous => { const next = { ...previous }; delete next[key]; return next; });
    }
  };

  const handleAccept = async (item: any) => {
    if (!currentUser) return;
    const key = itemKey(item);
    if (inFlightKeys.current.has(key)) return;
    inFlightKeys.current.add(key);
    setProcessing(previous => ({ ...previous, [key]: 'accept' }));
    setError('');
    try {
      await getRequestActions('money_request').accept?.(currentUser.familyId, item.id);
      setOptimisticallyRemovedIds(previous => new Set(previous).add(key));
    } catch (err: unknown) {
      handleActionError(err, item, key, 'accept');
    } finally {
      inFlightKeys.current.delete(key);
      setProcessing(previous => { const next = { ...previous }; delete next[key]; return next; });
    }
  };

  const requestContext: RequestContext = {
    currency: currencySymbolFromCode(resolveFamilyCurrencyCode(familyData)),
    resolveMember: id => {
      const member = familyMembers.find(candidate => candidate.id === id);
      return member
        ? { id: member.id, name: member.displayName, avatarUrl: member.avatarUrl, role: member.role }
        : undefined;
    },
    resolveTask: id => {
      const task = tasks.find(candidate => candidate.id === id);
      return task ? { title: task.title, pointsReward: task.pointsReward } : undefined;
    },
    rewards: (rewards || []).reduce<Record<string, { title: string }>>((result, reward) => {
      result[reward.id] = { title: reward.title };
      return result;
    }, {}),
  };

  const renderApprovalCard = (item: any) => {
    if (item.category === 'money_request') {
      const request = normalizeRequest(item, requestContext);
      const identity: MoneyRequestIdentity = {
        familyId: currentUser?.familyId,
        requesterId: request.requestedBy?.id,
        requestedFromId: request.recipient?.id,
        amountPence: request.amountPence,
        status: request.status,
      };
      const canAccept = canAcceptMoneyRequest(identity, currentUser);
      const canReject = canRejectMoneyRequest(identity, currentUser);
      const canApprove = canApproveMoneyRequest(identity, currentUser);
      const key = itemKey(item);
      const sourceKind: ReversalSourceKind = 'money_request';
      const actions = item.isPending ? (
        <>
          {canReject && (
            <Button size="sm" variant="danger" disabled={key in processing} onClick={() => handleReject(item)}>
              {processing[key] === 'reject' ? t('rejecting') : t('reject')}
            </Button>
          )}
          {canAccept && (
            <Button size="sm" className="bg-success-700 hover:bg-success-800 active:bg-success-900 text-white" disabled={key in processing} onClick={() => handleAccept(item)}>
              {processing[key] === 'accept' ? t('accepting') : t('accept')}
            </Button>
          )}
          {canApprove && (
            <Button size="sm" className="bg-success-700 hover:bg-success-800 active:bg-success-900 text-white" disabled={key in processing} onClick={() => handleApprove(item)}>
              {processing[key] === 'approve' ? t('approving') : t('approve')}
            </Button>
          )}
        </>
      ) : (
        <HistoryActionControl sourceKind={sourceKind} source={item} />
      );

      return (
        <RequestCard
          key={`${item.category}-${item.id}`}
          request={request}
          onOpen={() => openRequest(item)}
          actions={actions}
          className={item.isPending ? undefined : 'opacity-75'}
        />
      );
    }

    if (item.category === 'child_qr_join') {
      const managedChildren = familyMembers
        .filter(m => m.role === 'child' && (m as any).isManaged !== false && isActiveMember(m))
        .map(c => ({ id: c.id, displayName: c.displayName, avatarUrl: c.avatarUrl }));
      const key = itemKey(item);
      return (
        <ChildQrDeviceJoinApprovalCard
          key={key}
          request={item}
          managedChildren={managedChildren}
          onApprove={async (selectedChildId) => {
            if (!currentUser) return;
            setProcessing(prev => ({ ...prev, [key]: 'approve' }));
            try {
              await approveChildQrJoinRequest(currentUser.familyId, item.id, selectedChildId);
              setOptimisticallyRemovedIds(prev => new Set(prev).add(key));
            } catch (err) {
              handleActionError(err, item, key, 'approve');
            } finally {
              setProcessing(prev => { const next = { ...prev }; delete next[key]; return next; });
            }
          }}
          onReject={async () => {
            if (!currentUser) return;
            setProcessing(prev => ({ ...prev, [key]: 'reject' }));
            try {
              await rejectChildQrJoinRequestApi(currentUser.familyId, item.id);
              setOptimisticallyRemovedIds(prev => new Set(prev).add(key));
            } catch (err) {
              handleActionError(err, item, key, 'reject');
            } finally {
              setProcessing(prev => { const next = { ...prev }; delete next[key]; return next; });
            }
          }}
          isProcessing={key in processing}
        />
      );
    }


    let title = '';
    let description = '';
    let amount = 0;
    let badge = null;
    let avatarSrc = '';
    let fallback = '';
    const sourceKindMap: Partial<Record<string, ReversalSourceKind>> = {
      task: 'task_completion',
      transfer: 'transfer_request',
      money_request: 'money_request',
      petbox: 'petbox_request',
      goal: 'goal_request',
    };
    const sourceKind = sourceKindMap[item.category];

    if (item.category === 'task') {
      const task = tasks.find(t => t.id === item.taskId);
      const child = familyMembers.find(c => c.id === item.assigneeId);
      title = t('type.taskCompletion');
      description = t('desc.taskCompletion', { childName: child?.displayName || '', taskTitle: task?.title || '' });
      badge = <Badge variant="primary" className="text-[10px]">+{task?.pointsReward} pts</Badge>;
      avatarSrc = child?.avatarUrl || '';
      fallback = child?.displayName[0] || '?';
    } else if (item.category === 'transfer') {
      const fromChild = familyMembers.find(c => c.id === item.fromChildId);
      const toChild = familyMembers.find(c => c.id === item.toChildId);
      title = t('type.transferRequest');
      description = item.message
        ? t('desc.transferRequestMessage', { fromName: fromChild?.displayName || '', toName: toChild?.displayName || '', message: item.message })
        : t('desc.transferRequest', { fromName: fromChild?.displayName || '', toName: toChild?.displayName || '' });
      amount = item.amountPence;
      avatarSrc = fromChild?.avatarUrl || '';
      fallback = fromChild?.displayName[0] || '?';
    } else if (item.category === 'money_request') {
      const requestedFrom = familyMembers.find(member => member.id === item.requestedFromId);
      const isFromParent = requestedFrom?.role === 'parent' || requestedFrom?.role === 'owner';
      title = isFromParent ? t('type.moneyRequest') : t('type.siblingMoneyRequest');

      if (isFromParent) {
        description = item.message
          ? t('desc.moneyRequestFromParentMessage', { requesterName: item.requesterName || '', message: item.message })
          : t('desc.moneyRequestFromParent', { requesterName: item.requesterName || '' });
      } else {
        description = item.message
          ? t('desc.moneyRequestSiblingMessage', { requestedFromName: item.requestedFromName || '', requesterName: item.requesterName || '', message: item.message })
          : t('desc.moneyRequestSibling', { requestedFromName: item.requestedFromName || '', requesterName: item.requesterName || '' });
      }
      amount = item.amountPence;
      avatarSrc = '';
      fallback = item.requesterName?.[0] || '?';
    } else if (item.category === 'petbox') {
      title = t('type.petBoxDonation');
      description = t('desc.petBoxDonation', { childName: item.childName || '', fundName: item.fundName || '' });
      amount = item.amountPence;
      avatarSrc = '';
      fallback = item.childName?.[0] || '?';
    } else if (item.category === 'profile_update') {
      const child = familyMembers.find(c => c.id === item.childId);
      const requestedName = item.requestedDisplayName || item.childName || child?.displayName || 'A child';
      const currentName = child?.displayName || item.childName || '';
      const nameChanged = requestedName && currentName && requestedName !== currentName;
      const avatarChanged = Boolean(item.requestedAvatarId) || Boolean(item.requestedAvatar) || Object.prototype.hasOwnProperty.call(item, 'requestedAvatarConfig');
      const changes: string[] = [];
      if (nameChanged) changes.push(t('change.name', { name: requestedName }));
      if (avatarChanged) changes.push(t('change.avatar'));
      title = t('type.profileUpdateRequest');
      description = t('desc.profileUpdate', {
        childName: item.childName || child?.displayName || 'A child',
        changes: changes.length ? ` (${changes.join(', ')})` : '',
      });
      avatarSrc = resolveAvatarImage(item.requestedAvatarId, item.requestedAvatar || child?.avatarUrl, item.requestedAvatarConfig) || '';
      fallback = (item.childName || child?.displayName || '?')[0] || '?';
    } else if (item.category === 'child_join') {
      title = t('type.childJoinRequest');
      description = t('desc.childJoin', { username: item.requestedUsername });
      avatarSrc = '';
      fallback = (item.requestedUsername || '?')[0] || '?';
    } else if (item.category === 'goal') {
      const child = familyMembers.find(c => c.id === item.childId);
      const isWithdrawal = item.requestType === 'withdrawal';
      title = isWithdrawal ? t('type.goalWithdrawal') : t('type.goalContribution');
      description = isWithdrawal
        ? t('desc.goalWithdrawal', { childName: child?.displayName ?? 'A child', goalTitle: item.goalTitle || '' })
        : t('desc.goalContribution', { childName: child?.displayName ?? 'A child', goalTitle: item.goalTitle || '' });
      amount = item.amountPence;
      avatarSrc = child?.avatarUrl || '';
      fallback = (child?.displayName ?? '?')[0] || '?';
    }

    return (
      <Card key={`${item.category}-${item.id}`} className={item.isPending ? "border-warning-200 bg-warning-50/30" : "opacity-75"}>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Avatar src={avatarSrc} fallback={fallback} size="sm" />
            <div>
              <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">{title}</h4>
              <p className="font-semibold text-gray-900 leading-tight mb-1">
                {item.category === 'transfer'
                  ? <WalletMoneyText>{description}</WalletMoneyText>
                  : description}
              </p>
              <div className="flex items-center gap-2">
                {amount > 0 && (
                  <span className="font-bold text-gray-900">
                    <CurrencyDisplay
                      amountPence={amount}
                      forceColor={false}
                      privacy={item.category === 'transfer' ? 'wallet' : undefined}
                    />
                  </span>
                )}
                {badge}
              </div>
              <p className="text-xs text-gray-400 mt-2">{formatDate(item.sortDate)}</p>
            </div>
          </div>

          <div className="flex gap-2 shrink-0 self-end md:self-center">
            {item.isPending ? (
              <>
                <Button size="sm" variant="danger" disabled={itemKey(item) in processing} onClick={() => handleReject(item)}>
                  {processing[itemKey(item)] === 'reject' ? t('rejecting') : t('reject')}
                </Button>
                <Button size="sm" className="bg-success-700 hover:bg-success-800 active:bg-success-900 text-white" disabled={itemKey(item) in processing} onClick={() => handleApprove(item)}>
                  {processing[itemKey(item)] === 'approve' ? t('approving') : t('approve')}
                </Button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Badge variant={item.status === 'approved' ? 'success' : 'danger'}>{item.status}</Badge>
                {sourceKind ? (
                  <HistoryActionControl sourceKind={sourceKind} source={item} />
                ) : null}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <section>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-3">
        <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
          <Clock size={20} className="text-warning-500" />
          {t('title')}
        </h2>
        <div className="flex bg-gray-100 p-1 rounded-lg self-start sm:self-auto">
          <button
            onClick={() => setActiveTab('pending')}
            className={`px-3 py-1 text-sm font-medium rounded-md transition-colors ${activeTab === 'pending' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'}`}
          >
            {isQrLoading || isQrError ? t('pendingTab') : t('pendingCount', { count: pendingApprovals.length })}
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`px-3 py-1 text-sm font-medium rounded-md transition-colors ${activeTab === 'history' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'}`}
          >
            {t('historyTab')}
          </button>
        </div>
      </div>

      {(error || (isQrError && featureErrors?.['childQrJoinRequests'])) && (
        <div className="mb-4 p-3 bg-danger-50 text-danger-600 rounded-xl text-sm font-medium" role="alert">
          {error || featureErrors?.['childQrJoinRequests']}
        </div>
      )}

      {activeTab === 'pending' ? (
        isQrLoading ? (
          <div className="space-y-3 py-2" data-testid="approval-center-loading" aria-busy="true">
            <div className="h-32 animate-pulse rounded-card qk-bg-inset" aria-hidden="true" />
          </div>
        ) : pendingApprovals.length === 0 ? (
          isQrError ? (
            <div className="text-center py-8 text-gray-500 text-sm" role="status" data-testid="approval-center-error">
              Unable to load device join requests.
            </div>
          ) : (
            <EmptyState title={t('emptyPending')} className="shadow-sm" />
          )
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map(renderApprovalCard)}
          </div>
        )
      ) : (
        historyApprovals.length === 0 ? (
          <EmptyState title={t('emptyHistory')} className="shadow-sm" />
        ) : (
          <div className="space-y-3">
            {historyApprovals.map(renderApprovalCard)}
          </div>
        )
      )}
    </section>
  );
}
