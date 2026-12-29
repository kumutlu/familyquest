// ---------------------------------------------------------------------------
// FAMILYQUEST (QUEKI) — SHARED KITCHEN TABLET API CLIENT
// ---------------------------------------------------------------------------
// Pure `httpsCallable` wrapper (zero `firebase/firestore` imports).
// Stores ONLY the narrow-scoped paired device handle in localStorage.
// Child session tokens and PINs are NEVER written to storage.
// ---------------------------------------------------------------------------

import { httpsCallable, type Functions } from 'firebase/functions';
import { sharedTabletFunctions as functions } from './sharedTabletFirebase';

export interface PairedTabletHandle {
  deviceId: string;
  deviceToken: string;
  deviceLabel: string;
  familyName: string;
}

export interface SharedTabletChild {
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

export interface SharedTabletTask {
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

export interface SharedTabletReward {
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

export interface PairedTabletSummary {
  deviceId: string;
  deviceLabel: string;
  status: string;
  pairedAtMs: number | null;
  lastSeenAtMs: number | null;
}

const DEVICE_STORAGE_KEY = 'queki.sharedTabletDevice.v1';
const LANG_STORAGE_KEY = 'queki.sharedTabletLang.v1';
const RETURN_URL_STORAGE_KEY = 'queki.sharedTabletReturnUrl.v1';

export type TabletLang = 'en' | 'tr';

export function readTabletLang(): TabletLang {
  try {
    const val = localStorage.getItem(LANG_STORAGE_KEY);
    if (val === 'tr' || val === 'en') return val;
  } catch {
    /* ignore */
  }
  return 'en';
}

export function storeTabletLang(lang: TabletLang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* ignore */
  }
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!normalized) return false;
  if (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  ) {
    return true;
  }
  if (
    /^[^.]+\..+\.ts\.net$/.test(normalized) ||
    /^[^.]+\.(local|lan|home)$/.test(normalized) ||
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(local|lan|home)$/.test(normalized)
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalized);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return false;
    const [a, b] = octets;
    if (a === 10 || a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Tailscale CGNAT range
  }
  return false;
}

export function sanitizeTabletReturnUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    const sameOrigin = typeof window !== 'undefined' && url.origin === window.location.origin;
    if (!sameOrigin && !isPrivateOrLocalHostname(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function readTabletReturnUrl(): string | null {
  try {
    return sanitizeTabletReturnUrl(localStorage.getItem(RETURN_URL_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function storeTabletReturnUrl(raw: string): string | null {
  const safe = sanitizeTabletReturnUrl(raw);
  if (!safe) return null;
  try {
    localStorage.setItem(RETURN_URL_STORAGE_KEY, safe);
  } catch {
    /* private mode */
  }
  return safe;
}

export function readPairedTabletHandle(): PairedTabletHandle | null {
  try {
    const raw = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PairedTabletHandle>;
    if (
      typeof parsed?.deviceId !== 'string' ||
      typeof parsed?.deviceToken !== 'string' ||
      !parsed.deviceId ||
      !parsed.deviceToken
    ) {
      return null;
    }
    return {
      deviceId: parsed.deviceId,
      deviceToken: parsed.deviceToken,
      deviceLabel: typeof parsed.deviceLabel === 'string' && parsed.deviceLabel ? parsed.deviceLabel : 'Kitchen Tablet',
      familyName: typeof parsed.familyName === 'string' && parsed.familyName ? parsed.familyName : 'My Family',
    };
  } catch {
    return null;
  }
}

export function storePairedTabletHandle(handle: PairedTabletHandle): void {
  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(handle));
  } catch {
    /* private mode */
  }
}

export function clearPairedTabletHandle(): void {
  try {
    localStorage.removeItem(DEVICE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

function call<TIn, TOut>(name: string, instance: Functions = functions) {
  return httpsCallable<TIn, TOut>(instance, name);
}

function tzOffset(): number {
  return new Date().getTimezoneOffset();
}

export function parseTabletError(
  err: unknown,
  lang: TabletLang = 'en',
): { code: string; message: string; locked?: boolean; deviceRevoked?: boolean; sessionExpired?: boolean } {
  const isTr = lang === 'tr';
  const rawMsg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : String(err || '');

  if (rawMsg.includes('PIN_LOCKED')) {
    const secMatch = rawMsg.match(/PIN_LOCKED:(\d+)/);
    const sec = secMatch ? Number(secMatch[1]) : 300;
    const mins = Math.max(1, Math.ceil(sec / 60));
    return {
      code: 'PIN_LOCKED',
      locked: true,
      message: isTr
        ? `Çok fazla hatalı PIN denemesi. Yaklaşık ${mins} dakika sonra tekrar deneyin.`
        : `Too many incorrect PIN attempts. Try again in about ${mins} minute${mins === 1 ? '' : 's'}.`,
    };
  }
  if (rawMsg.includes('INVALID_PIN')) {
    const remMatch = rawMsg.match(/INVALID_PIN:(\d+)/);
    const rem = remMatch ? Number(remMatch[1]) : null;
    return {
      code: 'INVALID_PIN',
      message: isTr
        ? (rem !== null ? `PIN hatalı. Kalan deneme: ${rem}.` : 'PIN hatalı. Lütfen tekrar deneyin.')
        : (rem !== null ? `Incorrect PIN. Attempts left: ${rem}.` : 'Incorrect PIN. Please try again.'),
    };
  }
  if (rawMsg.includes('PIN_NOT_SET')) {
    return {
      code: 'PIN_NOT_SET',
      message: isTr
        ? 'Bu profil için henüz 4 haneli tablet PIN’i tanımlanmadı. Ebeveyn ayarlarından PIN belirleyin.'
        : 'No 4-digit tablet PIN is set for this profile yet. Set one in parent settings.',
    };
  }
  if (rawMsg.includes('SESSION_EXPIRED') || rawMsg.includes('SESSION_REQUIRED')) {
    return {
      code: 'SESSION_EXPIRED',
      sessionExpired: true,
      message: isTr
        ? 'Oturum süresi dolduğu için ekran kilitlendi. Lütfen avatarınızı tekrar seçin.'
        : 'Session expired and locked. Please pick your avatar again.',
    };
  }
  if (rawMsg.includes('DEVICE_REVOKED') || rawMsg.includes('DEVICE_NOT_FOUND')) {
    return {
      code: 'DEVICE_REVOKED',
      deviceRevoked: true,
      message: isTr
        ? 'Bu tabletin eşleştirmesi iptal edildi. Ebeveyninizden yeni eşleştirme kodu isteyin.'
        : 'This tablet pairing was revoked. Ask a parent for a new pairing code.',
    };
  }
  if (rawMsg.includes('PAIRING_CODE_EXPIRED') || rawMsg.includes('INVALID_PAIRING_CODE')) {
    return {
      code: 'INVALID_PAIRING_CODE',
      message: isTr
        ? 'Eşleştirme kodu geçersiz veya süresi dolmuş. Ebeveyn ayarlarından yeni kod oluşturun.'
        : 'Pairing code is invalid or expired. Generate a new code in parent settings.',
    };
  }
  if (rawMsg.includes('TASK_NOT_ASSIGNED')) {
    return {
      code: 'TASK_NOT_ASSIGNED',
      message: isTr ? 'Bu görev sana atanmamış.' : 'This task is not assigned to you.',
    };
  }
  if (rawMsg.includes('PIN_MUST_BE_4_DIGITS')) {
    return {
      code: 'PIN_MUST_BE_4_DIGITS',
      message: isTr ? 'PIN tam olarak 4 rakamdan oluşmalıdır.' : 'PIN must be exactly 4 digits.',
    };
  }
  return {
    code: 'UNKNOWN',
    message: isTr
      ? 'İşlem tamamlanamadı. Bağlantınızı kontrol edip tekrar deneyin.'
      : 'Something went wrong. Check your connection and try again.',
  };
}

export function parseTabletErrorTurkish(err: unknown) {
  return parseTabletError(err, 'tr');
}

// --- Parent Callables ------------------------------------------------------

export async function createSharedTabletPairingCode(): Promise<{
  pairingId: string;
  pairingCode: string;
  pairingPath: string;
  expiresAtMs: number;
}> {
  const res = await call<void, { pairingId: string; pairingCode: string; pairingPath: string; expiresAtMs: number }>(
    'createSharedTabletPairingCode',
  )();
  return res.data;
}

export async function setChildTabletPin(childId: string, pin: string): Promise<{ childId: string; pinConfigured: true }> {
  const res = await call<{ childId: string; pin: string }, { childId: string; pinConfigured: true }>(
    'setChildTabletPin',
  )({ childId, pin });
  return res.data;
}

export async function listSharedTablets(): Promise<{
  tablets: PairedTabletSummary[];
  children: SharedTabletChild[];
}> {
  const res = await call<void, { tablets: PairedTabletSummary[]; children: SharedTabletChild[] }>(
    'listSharedTablets',
  )();
  return res.data;
}

export async function revokeSharedTablet(deviceId: string): Promise<{ deviceId: string; status: 'revoked' }> {
  const res = await call<{ deviceId: string }, { deviceId: string; status: 'revoked' }>(
    'revokeSharedTablet',
  )({ deviceId });
  return res.data;
}

// --- Tablet Callables ------------------------------------------------------

export async function pairSharedTablet(
  pairingCode: string,
  deviceLabel = 'Kitchen Tablet',
): Promise<PairedTabletHandle> {
  const res = await call<{ pairingCode: string; deviceLabel: string }, PairedTabletHandle>('pairSharedTablet')({
    pairingCode,
    deviceLabel,
  });
  return res.data;
}

export async function getSharedTabletRoster(deviceToken: string): Promise<{
  deviceId: string;
  deviceLabel: string;
  familyName: string;
  children: SharedTabletChild[];
}> {
  const res = await call<
    { deviceToken: string },
    { deviceId: string; deviceLabel: string; familyName: string; children: SharedTabletChild[] }
  >('getSharedTabletRoster')({ deviceToken });
  return res.data;
}

export async function unlockSharedTabletChild(
  deviceToken: string,
  childId: string,
  pin: string,
): Promise<{
  sessionToken: string;
  idleTimeoutMs: number;
  availablePoints?: number;
  child: { id: string; displayName: string; avatarUrl: string | null };
  tasks: SharedTabletTask[];
}> {
  const res = await call<
    { deviceToken: string; childId: string; pin: string; tzOffsetMinutes: number },
    {
      sessionToken: string;
      idleTimeoutMs: number;
      availablePoints?: number;
      child: { id: string; displayName: string; avatarUrl: string | null };
      tasks: SharedTabletTask[];
    }
  >('unlockSharedTabletChild')({ deviceToken, childId, pin, tzOffsetMinutes: tzOffset() });
  return res.data;
}

export async function getSharedTabletChildTasks(
  deviceToken: string,
  sessionToken: string,
): Promise<{
  idleTimeoutMs: number;
  availablePoints?: number;
  child: { id: string; displayName: string; avatarUrl: string | null };
  tasks: SharedTabletTask[];
}> {
  const res = await call<
    { deviceToken: string; sessionToken: string; tzOffsetMinutes: number },
    {
      idleTimeoutMs: number;
      availablePoints?: number;
      child: { id: string; displayName: string; avatarUrl: string | null };
      tasks: SharedTabletTask[];
    }
  >('getSharedTabletChildTasks')({ deviceToken, sessionToken, tzOffsetMinutes: tzOffset() });
  return res.data;
}

export async function getSharedTabletChildRewards(
  deviceToken: string,
  sessionToken: string,
): Promise<{
  idleTimeoutMs: number;
  availablePoints: number;
  child: { id: string; displayName: string; avatarUrl: string | null };
  rewards: SharedTabletReward[];
}> {
  const res = await call<
    { deviceToken: string; sessionToken: string },
    {
      idleTimeoutMs: number;
      availablePoints: number;
      child: { id: string; displayName: string; avatarUrl: string | null };
      rewards: SharedTabletReward[];
    }
  >('getSharedTabletChildRewards')({ deviceToken, sessionToken });
  return res.data;
}

export async function completeSharedTabletTask(
  deviceToken: string,
  sessionToken: string,
  taskId: string,
): Promise<{
  completionId: string;
  status: 'pending_approval' | 'approved';
  requiresApproval: boolean;
  alreadyCompleted: boolean;
}> {
  const res = await call<
    { deviceToken: string; sessionToken: string; taskId: string; tzOffsetMinutes: number },
    {
      completionId: string;
      status: 'pending_approval' | 'approved';
      requiresApproval: boolean;
      alreadyCompleted: boolean;
    }
  >('completeSharedTabletTask')({ deviceToken, sessionToken, taskId, tzOffsetMinutes: tzOffset() });
  return res.data;
}

export async function lockSharedTabletSession(
  deviceToken: string,
  sessionToken: string,
): Promise<{ locked: true }> {
  const res = await call<{ deviceToken: string; sessionToken: string }, { locked: true }>(
    'lockSharedTabletSession',
  )({ deviceToken, sessionToken });
  return res.data;
}
