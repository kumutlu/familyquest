// ---------------------------------------------------------------------------
// MEMBER LIFECYCLE — client API
// ---------------------------------------------------------------------------
// Thin wrappers around the server-authoritative lifecycle callables. The
// client only invokes these; all authorization is enforced server-side.
// ---------------------------------------------------------------------------

import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

export interface LifecycleTargetInput {
  targetUid: string;
  clientReqId: string;
}

export interface ChangeRoleInput {
  targetUid: string;
  newRole: 'adult' | 'parent';
  clientReqId: string;
}

export interface TransferOwnershipInput {
  targetUid: string;
  clientReqId: string;
}

export async function archiveMember(targetUid: string, clientReqId: string): Promise<{ targetUid: string; lifecycle: string }> {
  const callable = httpsCallable<LifecycleTargetInput, { targetUid: string; lifecycle: string }>(
    functions,
    'archiveMember',
  );
  const result = await callable({ targetUid, clientReqId });
  return result.data;
}

export async function restoreMember(targetUid: string, clientReqId: string): Promise<{ targetUid: string; lifecycle: string }> {
  const callable = httpsCallable<LifecycleTargetInput, { targetUid: string; lifecycle: string }>(
    functions,
    'restoreMember',
  );
  const result = await callable({ targetUid, clientReqId });
  return result.data;
}

export async function removeMemberFromFamily(targetUid: string, clientReqId: string): Promise<{ targetUid: string; lifecycle: string }> {
  const callable = httpsCallable<LifecycleTargetInput, { targetUid: string; lifecycle: string }>(
    functions,
    'removeMemberFromFamily',
  );
  const result = await callable({ targetUid, clientReqId });
  return result.data;
}

export async function changeMemberRole(targetUid: string, newRole: 'adult' | 'parent', clientReqId: string): Promise<{ targetUid: string; role: string }> {
  const callable = httpsCallable<ChangeRoleInput, { targetUid: string; role: string }>(
    functions,
    'changeMemberRole',
  );
  const result = await callable({ targetUid, newRole, clientReqId });
  return result.data;
}

export async function transferOwnership(targetUid: string, clientReqId: string): Promise<{ targetUid: string; previousOwnerUid: string }> {
  const callable = httpsCallable<TransferOwnershipInput, { targetUid: string; previousOwnerUid: string }>(
    functions,
    'transferOwnership',
  );
  const result = await callable({ targetUid, clientReqId });
  return result.data;
}

function extractLifecycleErrorReason(error: unknown): { code: string; reason: string } {
  const raw = error as { code?: unknown; message?: unknown; details?: unknown } | undefined;
  const code = typeof raw?.code === 'string' ? raw.code : '';
  const message = typeof raw?.message === 'string' ? raw.message : '';
  const stripped = message.replace(/^.*?:\s*/, '').trim();
  return { code, reason: stripped || message };
}

export function isTargetNotInFamilyError(error: unknown): boolean {
  const { reason } = extractLifecycleErrorReason(error);
  return (
    reason === 'TARGET_NOT_IN_FAMILY' ||
    reason === 'CHILD_NOT_FOUND' ||
    reason === 'CHILD_NOT_IN_FAMILY' ||
    reason === 'CHILD_NO_LONGER_MANAGED'
  );
}

export type MemberLifecycleErrorKey =
  | 'settings:familySettings.lifecycleErrors.targetNotInFamily'
  | 'settings:familySettings.lifecycleErrors.notAuthorized'
  | 'settings:familySettings.lifecycleErrors.cannotArchiveSelf'
  | 'settings:familySettings.lifecycleErrors.cannotArchiveOwner'
  | 'settings:familySettings.lifecycleErrors.cannotRemoveSelf'
  | 'settings:familySettings.lifecycleErrors.cannotRemoveOwner'
  | 'settings:familySettings.lifecycleErrors.childRemoveNotSupported'
  | 'settings:familySettings.lifecycleErrors.targetInactive'
  | 'settings:familySettings.lifecycleErrors.targetNotArchived'
  | 'settings:familySettings.lifecycleErrors.targetNotEligible'
  | 'settings:familySettings.lifecycleErrors.alreadyOwner'
  | 'settings:familySettings.lifecycleErrors.invalidRole'
  | 'settings:familySettings.lifecycleErrors.network'
  | 'settings:familySettings.lifecycleErrors.generic';

export function mapMemberLifecycleErrorKey(error: unknown): MemberLifecycleErrorKey {
  const { code, reason } = extractLifecycleErrorReason(error);

  if (code === 'functions/unavailable' || code === 'functions/deadline-exceeded') {
    return 'settings:familySettings.lifecycleErrors.network';
  }
  if (isTargetNotInFamilyError(error)) {
    return 'settings:familySettings.lifecycleErrors.targetNotInFamily';
  }
  if (reason === 'NOT_AUTHORIZED') return 'settings:familySettings.lifecycleErrors.notAuthorized';
  if (reason === 'CANNOT_ARCHIVE_SELF') return 'settings:familySettings.lifecycleErrors.cannotArchiveSelf';
  if (reason === 'CANNOT_ARCHIVE_OWNER' || reason === 'CANNOT_RESTORE_OWNER') {
    return 'settings:familySettings.lifecycleErrors.cannotArchiveOwner';
  }
  if (reason === 'CANNOT_REMOVE_SELF') return 'settings:familySettings.lifecycleErrors.cannotRemoveSelf';
  if (reason === 'CANNOT_REMOVE_OWNER') return 'settings:familySettings.lifecycleErrors.cannotRemoveOwner';
  if (reason === 'CHILD_REMOVE_NOT_SUPPORTED') return 'settings:familySettings.lifecycleErrors.childRemoveNotSupported';
  if (reason === 'TARGET_INACTIVE') return 'settings:familySettings.lifecycleErrors.targetInactive';
  if (reason === 'TARGET_NOT_ARCHIVED') return 'settings:familySettings.lifecycleErrors.targetNotArchived';
  if (reason === 'TARGET_NOT_ELIGIBLE') return 'settings:familySettings.lifecycleErrors.targetNotEligible';
  if (reason === 'ALREADY_OWNER') return 'settings:familySettings.lifecycleErrors.alreadyOwner';
  if (reason === 'INVALID_ROLE') return 'settings:familySettings.lifecycleErrors.invalidRole';

  return 'settings:familySettings.lifecycleErrors.generic';
}
