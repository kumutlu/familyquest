// ---------------------------------------------------------------------------
// FAMILYQUEST (QUEKI) — SHARED KITCHEN TABLET MODE (Backend Cloud Functions)
// ---------------------------------------------------------------------------
//
// Server-authoritative callables for a single shared kitchen tablet where
// children can ONLY mark their own assigned today's tasks as done.
//
// SECURITY INVARIANTS
// -------------------
//  * No parent session is ever stored on the tablet.
//  * One-time pairing codes (15 min TTL) issue a narrow-scoped device token
//    stored strictly as a SHA-256 hash.
//  * Child PINs (4 digits) use per-child random salt + scrypt + timingSafeEqual.
//  * PIN brute-force protection: 5 consecutive failed attempts lock the child's
//    tablet PIN for 5 minutes server-side.
//  * Child unlock sessions auto-expire after 30 seconds of inactivity server-side
//    (hard max 15 minutes) and can be revoked immediately via "Bitti".
//  * `completeSharedTabletTask` derives `familyId` and `childId` strictly from
//    the verified server session, enforces `task.assigneeId === childId`,
//    performs atomic duplicate protection matching `src/lib/api.ts`, and
//    preserves Queki's existing parent approval (`requiresApproval`) and
//    server-side gamification/reward triggers (`onTaskCompletionWritten`).
//  * NEVER writes `rewardPoints`, `lifetimeXP`, `wallets`, or `currentStreak`.
// ---------------------------------------------------------------------------

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getFirestore, FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';

export const REGION = 'europe-west1';
export const PAIRING_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const TABLET_SESSION_IDLE_TIMEOUT_MS = 30 * 1000; // 30 seconds inactivity lock
export const TABLET_SESSION_MAX_TTL_MS = 15 * 60 * 1000; // 15 minutes absolute cap
export const PIN_MAX_FAILED_ATTEMPTS = 5;
export const PIN_LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes lockout

const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PIN_REGEX = /^\d{4}$/;

export interface SharedTabletContext {
  db: Firestore;
  nowMs?: () => number;
  generateToken?: () => string;
  generatePairingCode?: () => string;
  generateSalt?: () => string;
}

export interface SharedTabletChildSummary {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  hasPin: boolean;
}

export type SharedTabletTaskStatus =
  | 'pending'
  | 'pending_approval'
  | 'approved'
  | 'rejected';

export interface SharedTabletTaskView {
  id: string;
  title: string;
  description: string | null;
  type: string;
  pointsReward: number;
  requiresApproval: boolean;
  status: SharedTabletTaskStatus;
  completionId: string | null;
  dueDate: string | null;
}

export interface SharedTabletRewardView {
  id: string;
  title: string;
  description: string | null;
  cost: number;
  icon: string;
  imageUrl: string | null;
  inventory: number | null;
  availability: 'available' | 'out_of_stock';
  affordable: boolean;
  missingPoints: number;
  hasPendingRequest: boolean;
  pendingRequestCount: number;
}

// --- Pure Helpers ----------------------------------------------------------

export function hashSha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function normalizePairingCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatPairingCode(code: string): string {
  const clean = normalizePairingCode(code);
  if (clean.length === 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return clean;
}

export function createPairingCode(): string {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += PAIRING_ALPHABET[bytes[i]! % PAIRING_ALPHABET.length];
  }
  return out;
}

export function createOpaqueToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashPin(pin: string, saltHex: string): string {
  return scryptSync(pin, Buffer.from(saltHex, 'hex'), 32).toString('hex');
}

export function verifyPinHash(pin: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const derived = Buffer.from(hashPin(pin, saltHex), 'hex');
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length || derived.length === 0) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function getNowMs(ctx: SharedTabletContext): number {
  return ctx.nowMs ? ctx.nowMs() : Date.now();
}

function isInactiveUser(data: Record<string, any> | undefined | null): boolean {
  if (!data) return true;
  return (
    data.lifecycle === 'archived' ||
    data.lifecycle === 'removed' ||
    data.status === 'deleted' ||
    data.status === 'disabled' ||
    data.disabled === true
  );
}

/** Shifts epoch ms into a wall-clock Date view matching client tzOffsetMinutes. */
function localWallDate(nowMs: number, tzOffsetMinutes: unknown): Date {
  const offset =
    typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
      ? Math.max(-840, Math.min(840, Math.round(tzOffsetMinutes)))
      : 0;
  // JS getTimezoneOffset() is UTC - local in minutes.
  return new Date(nowMs - offset * 60_000);
}

function utcDateKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function utcWeekKey(d: Date): string {
  const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = copy.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = (dow + 6) % 7;
  copy.setUTCDate(copy.getUTCDate() - diffToMonday);
  return utcDateKey(copy);
}

export function periodKeyForTaskType(type: string | undefined | null, localDate: Date): string {
  switch (type) {
    case 'daily':
    case 'weekdays':
    case 'weekends':
      return utcDateKey(localDate);
    case 'weekly':
      return `week:${utcWeekKey(localDate)}`;
    case 'one-time':
    case 'custom':
    default:
      return 'one-time';
  }
}

export function isEligibleDayForTaskType(type: string | undefined | null, localDate: Date): boolean {
  const dow = localDate.getUTCDay();
  switch (type) {
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'weekends':
      return dow === 0 || dow === 6;
    default:
      return true;
  }
}

function toTimestampMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: number; nanoseconds?: number };
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d instanceof Date && Number.isFinite(d.getTime()) ? d.getTime() : null;
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    }
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function completionPeriodKey(c: Record<string, any>, type: string | undefined, tzOffsetMinutes: unknown): string {
  if (typeof c.periodKey === 'string' && c.periodKey.trim()) return c.periodKey.trim();
  const completedMs = toTimestampMs(c.completedAt);
  if (completedMs === null) return periodKeyForTaskType(type, new Date(0));
  return periodKeyForTaskType(type, localWallDate(completedMs, tzOffsetMinutes));
}

export function isSharedAllChildrenTask(assigneeId: unknown): boolean {
  return (
    assigneeId === undefined ||
    assigneeId === null ||
    (typeof assigneeId === 'string' && assigneeId.trim() === '')
  );
}

export function isTaskAssignedToChild(assigneeId: unknown, childId: string): boolean {
  return assigneeId === childId || isSharedAllChildrenTask(assigneeId);
}

export function normalizeSpendablePoints(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

export function sanitizeRewardImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isPendingRedemptionStatus(status: unknown): boolean {
  return status === 'pending' || status === 'pending_approval' || status === 'requested';
}

export function isRewardVisibleToChild(data: Record<string, any>, childId: string): boolean {
  if (data.isActive === false) return false;
  if (typeof data.assigneeId === 'string' && data.assigneeId.trim() !== '' && data.assigneeId !== childId) {
    return false;
  }
  if (typeof data.childId === 'string' && data.childId.trim() !== '' && data.childId !== childId) {
    return false;
  }
  return true;
}

export function selectChildVisibleRewards(
  rewards: Array<{ id: string; data: Record<string, any> }>,
  redemptions: Array<{ id: string; data: Record<string, any> }>,
  childId: string,
  availablePoints: number,
): SharedTabletRewardView[] {
  const safePoints = normalizeSpendablePoints(availablePoints);
  const out: SharedTabletRewardView[] = [];

  for (const { id, data } of rewards) {
    if (!isRewardVisibleToChild(data, childId)) continue;

    const inventory =
      typeof data.inventory === 'number' && Number.isFinite(data.inventory)
        ? data.inventory
        : null;
    const availability: 'available' | 'out_of_stock' =
      inventory !== null && inventory <= 0 ? 'out_of_stock' : 'available';
    const cost =
      typeof data.cost === 'number' && Number.isFinite(data.cost)
        ? Math.max(0, data.cost)
        : 0;
    const affordable = availability === 'available' && safePoints >= cost;
    const missingPoints =
      affordable || availability !== 'available' ? 0 : Math.max(0, cost - safePoints);

    let pendingRequestCount = 0;
    for (const r of redemptions) {
      if (
        r.data.userId === childId &&
        r.data.rewardId === id &&
        isPendingRedemptionStatus(r.data.status)
      ) {
        pendingRequestCount += 1;
      }
    }

    const description =
      typeof data.description === 'string' && data.description.trim()
        ? data.description.trim()
        : null;
    const icon =
      typeof data.icon === 'string' && data.icon.trim()
        ? data.icon.trim()
        : 'Gift';

    out.push({
      id: String(id),
      title: String(data.title || '').trim(),
      description,
      cost,
      icon,
      imageUrl: sanitizeRewardImageUrl(data.imageUrl),
      inventory,
      availability,
      affordable,
      missingPoints,
      hasPendingRequest: pendingRequestCount > 0,
      pendingRequestCount,
    });
  }

  // Deterministic ordering matching main Queki's `orderShopRewards`:
  // available before out_of_stock, affordable before unaffordable, cheaper first, title, id.
  out.sort((a, b) => {
    const availDiff = (a.availability === 'available' ? 0 : 1) - (b.availability === 'available' ? 0 : 1);
    if (availDiff !== 0) return availDiff;
    const affordDiff = Number(!a.affordable) - Number(!b.affordable);
    if (affordDiff !== 0) return affordDiff;
    if (a.cost !== b.cost) return a.cost - b.cost;
    const titleDiff = a.title.localeCompare(b.title);
    if (titleDiff !== 0) return titleDiff;
    return a.id.localeCompare(b.id);
  });

  return out;
}

export function selectTodayAssignedTasks(
  tasks: Array<{ id: string; data: Record<string, any> }>,
  completions: Array<{ id: string; data: Record<string, any> }>,
  childId: string,
  nowMs: number,
  tzOffsetMinutes?: number,
): SharedTabletTaskView[] {
  const localNow = localWallDate(nowMs, tzOffsetMinutes);
  const todayKey = utcDateKey(localNow);
  const out: SharedTabletTaskView[] = [];

  for (const { id, data } of tasks) {
    if (data.isActive === false) continue;
    // Allow personal tasks assigned to this child and shared "All Children" tasks (null, missing, or legacy "").
    // Sibling-assigned tasks are strictly excluded server-side and never leave the server.
    if (!isTaskAssignedToChild(data.assigneeId, childId)) continue;
    const type = typeof data.type === 'string' ? data.type : 'one-time';
    if (!isEligibleDayForTaskType(type, localNow)) continue;

    const dueMs = toTimestampMs(data.dueDate);
    if (type === 'one-time' && dueMs !== null) {
      const dueDayKey = utcDateKey(localWallDate(dueMs, tzOffsetMinutes));
      if (dueDayKey > todayKey) continue; // Future one-time task
    }

    const currentPeriod = periodKeyForTaskType(type, localNow);
    const matching = completions
      .filter((c) => {
        if (c.data.taskId !== id) return false;
        if (c.data.assigneeId !== childId) return false;
        if (type === 'one-time' || type === 'custom') return true;
        return completionPeriodKey(c.data, type, tzOffsetMinutes) === currentPeriod;
      })
      .sort((a, b) => (toTimestampMs(b.data.completedAt) ?? 0) - (toTimestampMs(a.data.completedAt) ?? 0));

    const latest = matching[0];
    let status: SharedTabletTaskStatus = 'pending';
    if (latest) {
      const s = String(latest.data.status || 'pending');
      if (s === 'approved' || s === 'pending_approval' || s === 'rejected') {
        status = s;
      }
    }

    // Hide historical one-time tasks approved on a previous day.
    if ((type === 'one-time' || type === 'custom') && status === 'approved' && latest) {
      const approvedMs = toTimestampMs(latest.data.approvedAt ?? latest.data.completedAt);
      if (approvedMs !== null && utcDateKey(localWallDate(approvedMs, tzOffsetMinutes)) < todayKey) {
        continue;
      }
    }

    out.push({
      id,
      title: String(data.title || '').trim(),
      description: typeof data.description === 'string' && data.description.trim() ? data.description.trim() : null,
      type,
      pointsReward: typeof data.pointsReward === 'number' && Number.isFinite(data.pointsReward) ? data.pointsReward : 0,
      requiresApproval: data.requiresApproval !== false,
      status,
      completionId: latest ? latest.id : null,
      dueDate: dueMs !== null ? new Date(dueMs).toISOString() : null,
    });
  }

  const order: Record<SharedTabletTaskStatus, number> = {
    pending: 0,
    rejected: 1,
    pending_approval: 2,
    approved: 3,
  };
  out.sort((a, b) => order[a.status] - order[b.status] || a.title.localeCompare(b.title, 'tr'));
  return out;
}

// --- Auth & Lookup Helpers -------------------------------------------------

async function requireParentCaller(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{ uid: string; familyId: string }> {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  const snap = await ctx.db.doc(`users/${uid}`).get();
  if (!snap.exists) throw new HttpsError('permission-denied', 'PARENT_REQUIRED');
  const data = snap.data() as Record<string, any>;
  if (isInactiveUser(data) || !data.familyId || (data.role !== 'parent' && data.role !== 'owner')) {
    throw new HttpsError('permission-denied', 'PARENT_REQUIRED');
  }
  return { uid, familyId: String(data.familyId) };
}

async function requireActiveDevice(
  rawDeviceToken: unknown,
  ctx: SharedTabletContext,
): Promise<{ deviceId: string; familyId: string; deviceLabel: string; lookupRef: any; deviceRef: any }> {
  if (typeof rawDeviceToken !== 'string' || rawDeviceToken.trim().length < 24) {
    throw new HttpsError('unauthenticated', 'DEVICE_TOKEN_REQUIRED');
  }
  const tokenHash = hashSha256(rawDeviceToken.trim());
  const lookupRef = ctx.db.doc(`sharedTabletDeviceLookup/${tokenHash}`);
  const lookupSnap = await lookupRef.get();
  if (!lookupSnap.exists) {
    throw new HttpsError('unauthenticated', 'DEVICE_NOT_FOUND');
  }
  const lookup = lookupSnap.data() as Record<string, any>;
  if (lookup.status !== 'active' || !lookup.familyId || !lookup.deviceId) {
    throw new HttpsError('permission-denied', 'DEVICE_REVOKED');
  }
  const deviceRef = ctx.db.doc(`families/${lookup.familyId}/shared_tablets/${lookup.deviceId}`);
  const deviceSnap = await deviceRef.get();
  if (!deviceSnap.exists) {
    throw new HttpsError('permission-denied', 'DEVICE_REVOKED');
  }
  const device = deviceSnap.data() as Record<string, any>;
  if (device.status !== 'active') {
    throw new HttpsError('permission-denied', 'DEVICE_REVOKED');
  }
  return {
    deviceId: String(lookup.deviceId),
    familyId: String(lookup.familyId),
    deviceLabel: String(device.deviceLabel || 'Kitchen Tablet'),
    lookupRef,
    deviceRef,
  };
}

async function requireActiveChildSession(
  rawDeviceToken: unknown,
  rawSessionToken: unknown,
  ctx: SharedTabletContext,
): Promise<{
  deviceId: string;
  familyId: string;
  childId: string;
  sessionId: string;
  sessionRef: any;
  lookupRef: any;
  maxExpiresAtMs: number;
}> {
  const device = await requireActiveDevice(rawDeviceToken, ctx);
  if (typeof rawSessionToken !== 'string' || rawSessionToken.trim().length < 24) {
    throw new HttpsError('unauthenticated', 'SESSION_REQUIRED');
  }
  const sessionHash = hashSha256(rawSessionToken.trim());
  const lookupRef = ctx.db.doc(`sharedTabletSessionLookup/${sessionHash}`);
  const lookupSnap = await lookupRef.get();
  if (!lookupSnap.exists) {
    throw new HttpsError('unauthenticated', 'SESSION_EXPIRED');
  }
  const lookup = lookupSnap.data() as Record<string, any>;
  if (
    lookup.status !== 'active' ||
    lookup.familyId !== device.familyId ||
    lookup.deviceId !== device.deviceId ||
    !lookup.sessionId ||
    !lookup.childId
  ) {
    throw new HttpsError('unauthenticated', 'SESSION_EXPIRED');
  }

  const sessionRef = ctx.db.doc(`families/${device.familyId}/shared_tablet_sessions/${lookup.sessionId}`);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) {
    throw new HttpsError('unauthenticated', 'SESSION_EXPIRED');
  }
  const session = sessionSnap.data() as Record<string, any>;
  const now = getNowMs(ctx);
  if (
    session.status !== 'active' ||
    (typeof session.idleExpiresAtMs === 'number' && session.idleExpiresAtMs <= now) ||
    (typeof session.maxExpiresAtMs === 'number' && session.maxExpiresAtMs <= now)
  ) {
    await ctx.db.runTransaction(async (tx) => {
      tx.update(sessionRef, { status: 'expired', expiredAtMs: now });
      tx.update(lookupRef, { status: 'expired' });
    });
    throw new HttpsError('unauthenticated', 'SESSION_EXPIRED');
  }

  return {
    deviceId: device.deviceId,
    familyId: device.familyId,
    childId: String(session.childId),
    sessionId: String(lookup.sessionId),
    sessionRef,
    lookupRef,
    maxExpiresAtMs: typeof session.maxExpiresAtMs === 'number' ? session.maxExpiresAtMs : now + TABLET_SESSION_MAX_TTL_MS,
  };
}

async function listActiveFamilyChildren(
  familyId: string,
  ctx: SharedTabletContext,
): Promise<SharedTabletChildSummary[]> {
  const [usersSnap, pinsSnap] = await Promise.all([
    ctx.db.collection('users').where('familyId', '==', familyId).get(),
    ctx.db.collection(`families/${familyId}/child_tablet_pins`).get(),
  ]);
  const pinIds = new Set<string>();
  for (const doc of pinsSnap.docs) {
    const d = doc.data() as Record<string, any>;
    if (d.pinHash && d.pinSalt) pinIds.add(doc.id);
  }
  const children: SharedTabletChildSummary[] = [];
  for (const doc of usersSnap.docs) {
    const d = doc.data() as Record<string, any>;
    if (d.role !== 'child' || isInactiveUser(d)) continue;
    children.push({
      id: doc.id,
      displayName: String(d.displayName || 'Child').trim().slice(0, 40),
      avatarUrl: typeof d.avatarUrl === 'string' && d.avatarUrl.trim() ? d.avatarUrl.trim() : null,
      hasPin: pinIds.has(doc.id),
    });
  }
  children.sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr'));
  return children;
}

async function loadChildTasksSnapshot(
  familyId: string,
  childId: string,
  nowMs: number,
  tzOffsetMinutes: unknown,
  ctx: SharedTabletContext,
): Promise<SharedTabletTaskView[]> {
  const [tasksSnap, compsSnap] = await Promise.all([
    ctx.db.collection(`families/${familyId}/tasks`).get(),
    ctx.db.collection(`families/${familyId}/task_completions`).where('assigneeId', '==', childId).get(),
  ]);
  const tasks = tasksSnap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, any> }));
  const comps = compsSnap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, any> }));
  return selectTodayAssignedTasks(
    tasks,
    comps,
    childId,
    nowMs,
    typeof tzOffsetMinutes === 'number' ? tzOffsetMinutes : undefined,
  );
}

// --- 1. Parent: Create One-Time Pairing Code -------------------------------

export async function createSharedTabletPairingCodeImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{ pairingId: string; pairingCode: string; pairingPath: string; expiresAtMs: number }> {
  const { uid, familyId } = await requireParentCaller(request, ctx);
  const now = getNowMs(ctx);
  const expiresAtMs = now + PAIRING_CODE_TTL_MS;
  const rawCode = normalizePairingCode(ctx.generatePairingCode ? ctx.generatePairingCode() : createPairingCode());
  const codeHash = hashSha256(rawCode);
  const pairingId = ctx.db.collection('x').doc().id;

  const pairingRef = ctx.db.doc(`families/${familyId}/shared_tablet_pairings/${pairingId}`);
  const lookupRef = ctx.db.doc(`sharedTabletPairingLookup/${codeHash}`);

  const activePairings = await ctx.db
    .collection(`families/${familyId}/shared_tablet_pairings`)
    .where('status', '==', 'active')
    .get();

  await ctx.db.runTransaction(async (tx) => {
    for (const snap of activePairings.docs) {
      const data = snap.data() as Record<string, any>;
      tx.update(snap.ref, { status: 'revoked', revokedAtMs: now });
      if (data.codeHash) {
        tx.update(ctx.db.doc(`sharedTabletPairingLookup/${data.codeHash}`), { status: 'revoked' });
      }
    }
    tx.set(pairingRef, {
      pairingId,
      familyId,
      codeHash,
      createdBy: uid,
      status: 'active',
      createdAtMs: now,
      expiresAtMs,
      consumedAtMs: null,
      consumedByDeviceId: null,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(lookupRef, {
      pairingId,
      familyId,
      status: 'active',
      expiresAtMs,
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  const formatted = formatPairingCode(rawCode);
  return {
    pairingId,
    pairingCode: formatted,
    pairingPath: `/tablet?pair=${encodeURIComponent(rawCode)}`,
    expiresAtMs,
  };
}

// --- 2. Parent: Set Child 4-Digit Tablet PIN -------------------------------

export async function setChildTabletPinImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{ childId: string; pinConfigured: true }> {
  const { uid, familyId } = await requireParentCaller(request, ctx);
  const payload = (request.data || {}) as Record<string, unknown>;
  const childId = typeof payload.childId === 'string' ? payload.childId.trim() : '';
  const pin = typeof payload.pin === 'string' ? payload.pin.trim() : '';

  if (!childId) throw new HttpsError('invalid-argument', 'CHILD_ID_REQUIRED');
  if (!PIN_REGEX.test(pin)) throw new HttpsError('invalid-argument', 'PIN_MUST_BE_4_DIGITS');

  const childSnap = await ctx.db.doc(`users/${childId}`).get();
  if (!childSnap.exists) throw new HttpsError('not-found', 'CHILD_NOT_FOUND');
  const child = childSnap.data() as Record<string, any>;
  if (child.familyId !== familyId || child.role !== 'child' || isInactiveUser(child)) {
    throw new HttpsError('permission-denied', 'INVALID_TARGET_CHILD');
  }

  const saltHex = ctx.generateSalt ? ctx.generateSalt() : randomBytes(16).toString('hex');
  const pinHashHex = hashPin(pin, saltHex);
  const now = getNowMs(ctx);

  await ctx.db.doc(`families/${familyId}/child_tablet_pins/${childId}`).set({
    childId,
    familyId,
    pinSalt: saltHex,
    pinHash: pinHashHex,
    failedAttempts: 0,
    lockedUntilMs: null,
    updatedBy: uid,
    updatedAtMs: now,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return { childId, pinConfigured: true };
}

// --- 3. Parent: List Paired Tablets & Child PIN Readiness ------------------

export async function listSharedTabletsImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{
  tablets: Array<{
    deviceId: string;
    deviceLabel: string;
    status: string;
    pairedAtMs: number | null;
    lastSeenAtMs: number | null;
  }>;
  children: SharedTabletChildSummary[];
}> {
  const { familyId } = await requireParentCaller(request, ctx);
  const [tabletsSnap, children] = await Promise.all([
    ctx.db.collection(`families/${familyId}/shared_tablets`).get(),
    listActiveFamilyChildren(familyId, ctx),
  ]);
  const tablets = tabletsSnap.docs.map((doc) => {
    const d = doc.data() as Record<string, any>;
    return {
      deviceId: doc.id,
      deviceLabel: String(d.deviceLabel || 'Mutfak Tableti'),
      status: String(d.status || 'unknown'),
      pairedAtMs: typeof d.pairedAtMs === 'number' ? d.pairedAtMs : null,
      lastSeenAtMs: typeof d.lastSeenAtMs === 'number' ? d.lastSeenAtMs : null,
    };
  });
  return { tablets, children };
}

// --- 4. Parent: Revoke a Shared Tablet -------------------------------------

export async function revokeSharedTabletImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{ deviceId: string; status: 'revoked' }> {
  const { uid, familyId } = await requireParentCaller(request, ctx);
  const payload = (request.data || {}) as Record<string, unknown>;
  const deviceId = typeof payload.deviceId === 'string' ? payload.deviceId.trim() : '';
  if (!deviceId) throw new HttpsError('invalid-argument', 'DEVICE_ID_REQUIRED');

  const deviceRef = ctx.db.doc(`families/${familyId}/shared_tablets/${deviceId}`);
  const sessionsSnap = await ctx.db
    .collection(`families/${familyId}/shared_tablet_sessions`)
    .where('deviceId', '==', deviceId)
    .get();
  const now = getNowMs(ctx);

  await ctx.db.runTransaction(async (tx) => {
    const deviceSnap = await tx.get(deviceRef);
    if (!deviceSnap.exists) throw new HttpsError('not-found', 'DEVICE_NOT_FOUND');
    const device = deviceSnap.data() as Record<string, any>;
    tx.update(deviceRef, { status: 'revoked', revokedBy: uid, revokedAtMs: now });
    if (device.deviceTokenHash) {
      tx.update(ctx.db.doc(`sharedTabletDeviceLookup/${device.deviceTokenHash}`), { status: 'revoked' });
    }
    for (const sSnap of sessionsSnap.docs) {
      const sData = sSnap.data() as Record<string, any>;
      if (sData.status === 'active') {
        tx.update(sSnap.ref, { status: 'revoked', revokedAtMs: now });
        if (sData.sessionTokenHash) {
          tx.update(ctx.db.doc(`sharedTabletSessionLookup/${sData.sessionTokenHash}`), { status: 'revoked' });
        }
      }
    }
  });

  return { deviceId, status: 'revoked' };
}

// --- 5. Tablet (Public): One-Time Pair With Parent Code --------------------

export async function pairSharedTabletImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{ deviceId: string; deviceToken: string; deviceLabel: string; familyName: string }> {
  const payload = (request.data || {}) as Record<string, unknown>;
  const code = normalizePairingCode(payload.pairingCode);
  if (code.length < 6 || code.length > 16) {
    throw new HttpsError('invalid-argument', 'INVALID_PAIRING_CODE');
  }
  const rawLabel = typeof payload.deviceLabel === 'string' ? payload.deviceLabel.trim() : '';
  const deviceLabel = (rawLabel || 'Kitchen Tablet').slice(0, 48);
  const now = getNowMs(ctx);
  const codeHash = hashSha256(code);
  const lookupRef = ctx.db.doc(`sharedTabletPairingLookup/${codeHash}`);
  const deviceToken = ctx.generateToken ? ctx.generateToken() : createOpaqueToken();
  const deviceTokenHash = hashSha256(deviceToken);
  const deviceId = ctx.db.collection('x').doc().id;

  const result = await ctx.db.runTransaction(async (tx) => {
    const lookupSnap = await tx.get(lookupRef);
    if (!lookupSnap.exists) throw new HttpsError('not-found', 'INVALID_PAIRING_CODE');
    const lookup = lookupSnap.data() as Record<string, any>;
    if (lookup.status !== 'active' || (typeof lookup.expiresAtMs === 'number' && lookup.expiresAtMs <= now)) {
      throw new HttpsError('failed-precondition', 'PAIRING_CODE_EXPIRED');
    }
    const familyId = String(lookup.familyId);
    const pairingRef = ctx.db.doc(`families/${familyId}/shared_tablet_pairings/${lookup.pairingId}`);
    const pairingSnap = await tx.get(pairingRef);
    if (!pairingSnap.exists) throw new HttpsError('failed-precondition', 'PAIRING_CODE_EXPIRED');
    const pairing = pairingSnap.data() as Record<string, any>;
    if (pairing.status !== 'active' || (typeof pairing.expiresAtMs === 'number' && pairing.expiresAtMs <= now)) {
      throw new HttpsError('failed-precondition', 'PAIRING_CODE_EXPIRED');
    }

    const familySnap = await tx.get(ctx.db.doc(`families/${familyId}`));
    const familyName = String(familySnap.exists ? (familySnap.data() as Record<string, any>)?.name || 'My Family' : 'My Family');

    tx.update(pairingRef, { status: 'consumed', consumedAtMs: now, consumedByDeviceId: deviceId });
    tx.update(lookupRef, { status: 'consumed' });

    tx.set(ctx.db.doc(`families/${familyId}/shared_tablets/${deviceId}`), {
      deviceId,
      familyId,
      deviceLabel,
      deviceTokenHash,
      status: 'active',
      pairedAtMs: now,
      lastSeenAtMs: now,
      pairedAt: FieldValue.serverTimestamp(),
    });
    tx.set(ctx.db.doc(`sharedTabletDeviceLookup/${deviceTokenHash}`), {
      deviceId,
      familyId,
      status: 'active',
      createdAt: FieldValue.serverTimestamp(),
    });

    return { familyName };
  });

  return { deviceId, deviceToken, deviceLabel, familyName: result.familyName };
}

// --- 6. Tablet: Fetch Child Avatar Roster ----------------------------------

export async function getSharedTabletRosterImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{
  deviceId: string;
  deviceLabel: string;
  familyName: string;
  children: SharedTabletChildSummary[];
}> {
  const payload = (request.data || {}) as Record<string, unknown>;
  const device = await requireActiveDevice(payload.deviceToken, ctx);
  const [familySnap, children] = await Promise.all([
    ctx.db.doc(`families/${device.familyId}`).get(),
    listActiveFamilyChildren(device.familyId, ctx),
  ]);
  const familyName = String(familySnap.exists ? (familySnap.data() as Record<string, any>)?.name || 'Ailem' : 'Ailem');
  await ctx.db.runTransaction(async (tx) => {
    tx.update(device.deviceRef, { lastSeenAtMs: getNowMs(ctx) });
  });
  return {
    deviceId: device.deviceId,
    deviceLabel: device.deviceLabel,
    familyName,
    children,
  };
}

// --- 7. Tablet: Unlock Child Session With 4-Digit PIN ----------------------

export async function unlockSharedTabletChildImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{
  sessionToken: string;
  idleTimeoutMs: number;
  availablePoints: number;
  child: { id: string; displayName: string; avatarUrl: string | null };
  tasks: SharedTabletTaskView[];
}> {
  const payload = (request.data || {}) as Record<string, unknown>;
  const device = await requireActiveDevice(payload.deviceToken, ctx);
  const childId = typeof payload.childId === 'string' ? payload.childId.trim() : '';
  const pin = typeof payload.pin === 'string' ? payload.pin.trim() : '';
  if (!childId) throw new HttpsError('invalid-argument', 'CHILD_ID_REQUIRED');
  if (!PIN_REGEX.test(pin)) throw new HttpsError('invalid-argument', 'PIN_MUST_BE_4_DIGITS');

  const now = getNowMs(ctx);
  const childRef = ctx.db.doc(`users/${childId}`);
  const pinRef = ctx.db.doc(`families/${device.familyId}/child_tablet_pins/${childId}`);
  const existingSessions = await ctx.db
    .collection(`families/${device.familyId}/shared_tablet_sessions`)
    .where('deviceId', '==', device.deviceId)
    .get();

  const sessionToken = ctx.generateToken ? ctx.generateToken() : createOpaqueToken();
  const sessionTokenHash = hashSha256(sessionToken);
  const sessionId = ctx.db.collection('x').doc().id;

  const outcome = await ctx.db.runTransaction(async (tx) => {
    const [childSnap, pinSnap] = await Promise.all([tx.get(childRef), tx.get(pinRef)]);
    if (!childSnap.exists) throw new HttpsError('not-found', 'CHILD_NOT_FOUND');
    const childData = childSnap.data() as Record<string, any>;
    if (childData.familyId !== device.familyId || childData.role !== 'child' || isInactiveUser(childData)) {
      throw new HttpsError('permission-denied', 'INVALID_TARGET_CHILD');
    }
    if (!pinSnap.exists) {
      return { ok: false as const, code: 'failed-precondition', message: 'PIN_NOT_SET' };
    }
    const pinData = pinSnap.data() as Record<string, any>;
    if (typeof pinData.lockedUntilMs === 'number' && pinData.lockedUntilMs > now) {
      const retryAfterSec = Math.max(1, Math.ceil((pinData.lockedUntilMs - now) / 1000));
      return { ok: false as const, code: 'resource-exhausted', message: `PIN_LOCKED:${retryAfterSec}` };
    }

    const matches = verifyPinHash(pin, String(pinData.pinSalt || ''), String(pinData.pinHash || ''));
    if (!matches) {
      const nextFailed = (typeof pinData.failedAttempts === 'number' ? pinData.failedAttempts : 0) + 1;
      if (nextFailed >= PIN_MAX_FAILED_ATTEMPTS) {
        tx.update(pinRef, {
          failedAttempts: nextFailed,
          lockedUntilMs: now + PIN_LOCKOUT_DURATION_MS,
          lastFailedAtMs: now,
        });
        return {
          ok: false as const,
          code: 'resource-exhausted',
          message: `PIN_LOCKED:${Math.ceil(PIN_LOCKOUT_DURATION_MS / 1000)}`,
        };
      }
      tx.update(pinRef, { failedAttempts: nextFailed, lastFailedAtMs: now });
      return {
        ok: false as const,
        code: 'permission-denied',
        message: `INVALID_PIN:${PIN_MAX_FAILED_ATTEMPTS - nextFailed}`,
      };
    }

    // Valid PIN: reset attempts, revoke prior active sessions on this tablet, issue new 30s-idle session.
    tx.update(pinRef, { failedAttempts: 0, lockedUntilMs: null, lastUnlockedAtMs: now });
    for (const sSnap of existingSessions.docs) {
      const s = sSnap.data() as Record<string, any>;
      if (s.status === 'active') {
        tx.update(sSnap.ref, { status: 'revoked', revokedAtMs: now });
        if (s.sessionTokenHash) {
          tx.update(ctx.db.doc(`sharedTabletSessionLookup/${s.sessionTokenHash}`), { status: 'revoked' });
        }
      }
    }
    tx.set(ctx.db.doc(`families/${device.familyId}/shared_tablet_sessions/${sessionId}`), {
      sessionId,
      familyId: device.familyId,
      deviceId: device.deviceId,
      childId,
      sessionTokenHash,
      status: 'active',
      createdAtMs: now,
      lastActivityAtMs: now,
      idleExpiresAtMs: now + TABLET_SESSION_IDLE_TIMEOUT_MS,
      maxExpiresAtMs: now + TABLET_SESSION_MAX_TTL_MS,
    });
    tx.set(ctx.db.doc(`sharedTabletSessionLookup/${sessionTokenHash}`), {
      sessionId,
      familyId: device.familyId,
      deviceId: device.deviceId,
      childId,
      status: 'active',
    });
    tx.update(device.deviceRef, { lastSeenAtMs: now });

    return {
      ok: true as const,
      availablePoints: normalizeSpendablePoints(childData.rewardPoints),
      child: {
        id: childId,
        displayName: String(childData.displayName || 'Child').trim().slice(0, 40),
        avatarUrl: typeof childData.avatarUrl === 'string' && childData.avatarUrl.trim() ? childData.avatarUrl.trim() : null,
      },
    };
  });

  if (!outcome.ok) {
    throw new HttpsError(outcome.code as any, outcome.message);
  }

  const tasks = await loadChildTasksSnapshot(
    device.familyId,
    childId,
    now,
    payload.tzOffsetMinutes,
    ctx,
  );

  return {
    sessionToken,
    idleTimeoutMs: TABLET_SESSION_IDLE_TIMEOUT_MS,
    availablePoints: outcome.availablePoints,
    child: outcome.child,
    tasks,
  };
}

// --- 8. Tablet: Refresh Child Today Tasks (Extends 30s Idle Timer) ---------

export async function getSharedTabletChildTasksImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{
  idleTimeoutMs: number;
  availablePoints: number;
  child: { id: string; displayName: string; avatarUrl: string | null };
  tasks: SharedTabletTaskView[];
}> {
  const payload = (request.data || {}) as Record<string, unknown>;
  const session = await requireActiveChildSession(payload.deviceToken, payload.sessionToken, ctx);
  const now = getNowMs(ctx);

  const [childSnap, tasks] = await Promise.all([
    ctx.db.doc(`users/${session.childId}`).get(),
    loadChildTasksSnapshot(session.familyId, session.childId, now, payload.tzOffsetMinutes, ctx),
  ]);
  if (!childSnap.exists) throw new HttpsError('not-found', 'CHILD_NOT_FOUND');
  const childData = childSnap.data() as Record<string, any>;
  if (isInactiveUser(childData) || childData.familyId !== session.familyId || childData.role !== 'child') {
    throw new HttpsError('permission-denied', 'INVALID_TARGET_CHILD');
  }

  const nextIdle = Math.min(now + TABLET_SESSION_IDLE_TIMEOUT_MS, session.maxExpiresAtMs);
  await ctx.db.runTransaction(async (tx) => {
    tx.update(session.sessionRef, { lastActivityAtMs: now, idleExpiresAtMs: nextIdle });
  });

  return {
    idleTimeoutMs: TABLET_SESSION_IDLE_TIMEOUT_MS,
    availablePoints: normalizeSpendablePoints(childData.rewardPoints),
    child: {
      id: session.childId,
      displayName: String(childData.displayName || 'Çocuk').trim().slice(0, 40),
      avatarUrl: typeof childData.avatarUrl === 'string' && childData.avatarUrl.trim() ? childData.avatarUrl.trim() : null,
    },
    tasks,
  };
}

// --- 8b. Tablet: Read-Only Child Rewards (Extends 30s Idle Timer) ----------

export async function getSharedTabletChildRewardsImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{
  idleTimeoutMs: number;
  availablePoints: number;
  child: { id: string; displayName: string; avatarUrl: string | null };
  rewards: SharedTabletRewardView[];
}> {
  const payload = (request.data || {}) as Record<string, unknown>;
  // Strictly derive familyId & childId from the verified active tablet session.
  // Any familyId/childId supplied by the client is ignored.
  const session = await requireActiveChildSession(payload.deviceToken, payload.sessionToken, ctx);
  const now = getNowMs(ctx);

  const [childSnap, rewardsSnap, redemptionsSnap] = await Promise.all([
    ctx.db.doc(`users/${session.childId}`).get(),
    ctx.db.collection(`families/${session.familyId}/rewards`).get(),
    ctx.db
      .collection(`families/${session.familyId}/redemptions`)
      .where('userId', '==', session.childId)
      .get(),
  ]);

  if (!childSnap.exists) throw new HttpsError('not-found', 'CHILD_NOT_FOUND');
  const childData = childSnap.data() as Record<string, any>;
  if (isInactiveUser(childData) || childData.familyId !== session.familyId || childData.role !== 'child') {
    throw new HttpsError('permission-denied', 'INVALID_TARGET_CHILD');
  }

  const availablePoints = normalizeSpendablePoints(childData.rewardPoints);
  const rawRewards = rewardsSnap.docs.map((d) => ({
    id: d.id,
    data: d.data() as Record<string, any>,
  }));
  const rawRedemptions = redemptionsSnap.docs.map((d) => ({
    id: d.id,
    data: d.data() as Record<string, any>,
  }));
  const rewards = selectChildVisibleRewards(
    rawRewards,
    rawRedemptions,
    session.childId,
    availablePoints,
  );

  const nextIdle = Math.min(now + TABLET_SESSION_IDLE_TIMEOUT_MS, session.maxExpiresAtMs);
  await ctx.db.runTransaction(async (tx) => {
    tx.update(session.sessionRef, { lastActivityAtMs: now, idleExpiresAtMs: nextIdle });
  });

  return {
    idleTimeoutMs: TABLET_SESSION_IDLE_TIMEOUT_MS,
    availablePoints,
    child: {
      id: session.childId,
      displayName: String(childData.displayName || 'Child').trim().slice(0, 40),
      avatarUrl: typeof childData.avatarUrl === 'string' && childData.avatarUrl.trim() ? childData.avatarUrl.trim() : null,
    },
    rewards,
  };
}

// --- 9. Tablet: Complete Assigned Task (Atomic, Duplicate-Safe) ------------

export async function completeSharedTabletTaskImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{
  completionId: string;
  status: 'pending_approval' | 'approved';
  requiresApproval: boolean;
  alreadyCompleted: boolean;
}> {
  const payload = (request.data || {}) as Record<string, unknown>;
  const taskId = typeof payload.taskId === 'string' ? payload.taskId.trim() : '';
  if (!taskId) throw new HttpsError('invalid-argument', 'TASK_ID_REQUIRED');

  const session = await requireActiveChildSession(payload.deviceToken, payload.sessionToken, ctx);
  const now = getNowMs(ctx);
  const localNow = localWallDate(now, payload.tzOffsetMinutes);

  const taskRef = ctx.db.doc(`families/${session.familyId}/tasks/${taskId}`);
  const childRef = ctx.db.doc(`users/${session.childId}`);
  const preTaskSnap = await taskRef.get();
  if (!preTaskSnap.exists) throw new HttpsError('not-found', 'TASK_NOT_FOUND');
  const preTask = preTaskSnap.data() as Record<string, any>;
  if (!isTaskAssignedToChild(preTask.assigneeId, session.childId)) {
    throw new HttpsError('permission-denied', 'TASK_NOT_ASSIGNED');
  }
  const currentPeriodKey = periodKeyForTaskType(preTask.type as string | undefined, localNow);

  // Compatibility guard for historical random-ID completion docs.
  const [legacyCompsSnap, familyMembersSnap] = await Promise.all([
    ctx.db
      .collection(`families/${session.familyId}/task_completions`)
      .where('periodKey', '==', currentPeriodKey)
      .get(),
    ctx.db.collection('users').where('familyId', '==', session.familyId).get(),
  ]);

  const activeLegacy = legacyCompsSnap.docs.find((d) => {
    const c = d.data() as Record<string, any>;
    return (
      c.taskId === taskId &&
      c.assigneeId === session.childId &&
      (c.status === 'approved' || c.status === 'pending_approval')
    );
  });

  const approverIds = familyMembersSnap.docs
    .filter((d) => {
      const m = d.data() as Record<string, any>;
      return (m.role === 'parent' || m.role === 'owner') && !isInactiveUser(m);
    })
    .map((d) => d.id);

  if (activeLegacy) {
    const existingStatus = activeLegacy.data().status as 'pending_approval' | 'approved';
    return {
      completionId: activeLegacy.id,
      status: existingStatus,
      requiresApproval: existingStatus === 'pending_approval',
      alreadyCompleted: true,
    };
  }

  return await ctx.db.runTransaction(async (tx) => {
    const [childSnap, taskSnap] = await Promise.all([tx.get(childRef), tx.get(taskRef)]);
    if (!childSnap.exists) throw new HttpsError('not-found', 'CHILD_NOT_FOUND');
    const childData = childSnap.data() as Record<string, any>;
    if (isInactiveUser(childData) || childData.familyId !== session.familyId || childData.role !== 'child') {
      throw new HttpsError('permission-denied', 'INVALID_TARGET_CHILD');
    }

    if (!taskSnap.exists) throw new HttpsError('not-found', 'TASK_NOT_FOUND');
    const taskData = taskSnap.data() as Record<string, any>;
    if (taskData.isActive === false) {
      throw new HttpsError('failed-precondition', 'TASK_INACTIVE');
    }
    // Authoritative check inside transaction: allow personal tasks for this child and shared "All Children" tasks;
    // strictly deny sibling-assigned tasks.
    if (!isTaskAssignedToChild(taskData.assigneeId, session.childId)) {
      throw new HttpsError('permission-denied', 'TASK_NOT_ASSIGNED');
    }

    const taskType = typeof taskData.type === 'string' ? taskData.type : 'one-time';
    if (!isEligibleDayForTaskType(taskType, localNow)) {
      throw new HttpsError('failed-precondition', 'TASK_NOT_DUE_TODAY');
    }

    const periodKey = periodKeyForTaskType(taskType, localNow);
    const baseId = `${session.childId}__${taskId}__${periodKey}`;
    let attempt = 1;
    let completionRef = ctx.db.doc(`families/${session.familyId}/task_completions/${baseId}`);
    let existing = await tx.get(completionRef);

    while (existing.exists) {
      const existingStatus = String(existing.data()?.status || '');
      if (existingStatus === 'approved' || existingStatus === 'pending_approval') {
        const nextIdle = Math.min(now + TABLET_SESSION_IDLE_TIMEOUT_MS, session.maxExpiresAtMs);
        tx.update(session.sessionRef, { lastActivityAtMs: now, idleExpiresAtMs: nextIdle });
        return {
          completionId: completionRef.id,
          status: existingStatus as 'pending_approval' | 'approved',
          requiresApproval: existingStatus === 'pending_approval',
          alreadyCompleted: true,
        };
      }
      if (existingStatus !== 'rejected' && existingStatus !== 'cancelled') {
        throw new HttpsError('failed-precondition', 'INVALID_EXISTING_COMPLETION');
      }
      attempt += 1;
      if (attempt > 50) throw new HttpsError('resource-exhausted', 'TOO_MANY_ATTEMPTS');
      completionRef = ctx.db.doc(`families/${session.familyId}/task_completions/${baseId}__attempt-${attempt}`);
      existing = await tx.get(completionRef);
    }

    const requiresApproval = taskData.requiresApproval !== false;
    const status: 'pending_approval' | 'approved' = requiresApproval ? 'pending_approval' : 'approved';

    // Write canonical completion record ONLY — existing server triggers handle gamification/rewards!
    tx.set(completionRef, {
      taskId,
      assigneeId: session.childId,
      status,
      periodKey,
      completedAt: FieldValue.serverTimestamp(),
      approvedAt: requiresApproval ? null : FieldValue.serverTimestamp(),
      submittedVia: 'shared_tablet',
      deviceId: session.deviceId,
    });

    if (requiresApproval && approverIds.length > 0) {
      const dedupeKey = `task_submitted:${completionRef.id}`;
      const notifRef = ctx.db.doc(`families/${session.familyId}/notifications/${dedupeKey}`);
      tx.set(notifRef, {
        type: 'task_submitted',
        actorId: session.childId,
        recipientIds: approverIds,
        title: `${String(childData.displayName || 'A child')} completed a task`,
        body: `Waiting for approval: “${String(taskData.title || '')}”`,
        entityType: 'task_completion',
        entityId: completionRef.id,
        actionUrl: '/',
        dedupeKey,
        readBy: [],
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    const nextIdle = Math.min(now + TABLET_SESSION_IDLE_TIMEOUT_MS, session.maxExpiresAtMs);
    tx.update(session.sessionRef, { lastActivityAtMs: now, idleExpiresAtMs: nextIdle });

    return {
      completionId: completionRef.id,
      status,
      requiresApproval,
      alreadyCompleted: false,
    };
  });
}

// --- 10. Tablet: Explicit Lock ("Bitti") -----------------------------------

export async function lockSharedTabletSessionImpl(
  request: CallableRequest<unknown>,
  ctx: SharedTabletContext,
): Promise<{ locked: true }> {
  const payload = (request.data || {}) as Record<string, unknown>;
  try {
    const session = await requireActiveChildSession(payload.deviceToken, payload.sessionToken, ctx);
    const now = getNowMs(ctx);
    await ctx.db.runTransaction(async (tx) => {
      tx.update(session.sessionRef, { status: 'revoked', revokedAtMs: now });
      tx.update(session.lookupRef, { status: 'revoked' });
    });
  } catch {
    // Idempotent lock: always report locked to avoid stranding child UI on expired session.
  }
  return { locked: true };
}

// --- Exported Cloud Functions (v2 Callables, europe-west1) -----------------

function defaultContext(): SharedTabletContext {
  return { db: getFirestore() };
}

export const createSharedTabletPairingCode = onCall({ region: REGION }, (req) =>
  createSharedTabletPairingCodeImpl(req, defaultContext()),
);
export const setChildTabletPin = onCall({ region: REGION }, (req) =>
  setChildTabletPinImpl(req, defaultContext()),
);
export const listSharedTablets = onCall({ region: REGION }, (req) =>
  listSharedTabletsImpl(req, defaultContext()),
);
export const revokeSharedTablet = onCall({ region: REGION }, (req) =>
  revokeSharedTabletImpl(req, defaultContext()),
);
export const pairSharedTablet = onCall({ region: REGION }, (req) =>
  pairSharedTabletImpl(req, defaultContext()),
);
export const getSharedTabletRoster = onCall({ region: REGION }, (req) =>
  getSharedTabletRosterImpl(req, defaultContext()),
);
export const unlockSharedTabletChild = onCall({ region: REGION }, (req) =>
  unlockSharedTabletChildImpl(req, defaultContext()),
);
export const getSharedTabletChildTasks = onCall({ region: REGION }, (req) =>
  getSharedTabletChildTasksImpl(req, defaultContext()),
);
export const getSharedTabletChildRewards = onCall({ region: REGION }, (req) =>
  getSharedTabletChildRewardsImpl(req, defaultContext()),
);
export const completeSharedTabletTask = onCall({ region: REGION }, (req) =>
  completeSharedTabletTaskImpl(req, defaultContext()),
);
export const lockSharedTabletSession = onCall({ region: REGION }, (req) =>
  lockSharedTabletSessionImpl(req, defaultContext()),
);
