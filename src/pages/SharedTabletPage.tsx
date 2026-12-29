import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, Delete, Home, Lock, Maximize2, Minimize2, RefreshCw, ShieldCheck, Tablet, ArrowLeft, AlertCircle } from 'lucide-react';
import { Avatar } from '../components/ui/Avatar';
import {
  clearPairedTabletHandle,
  completeSharedTabletTask,
  getSharedTabletChildTasks,
  getSharedTabletRoster,
  lockSharedTabletSession,
  pairSharedTablet,
  parseTabletError,
  readPairedTabletHandle,
  readTabletLang,
  readTabletReturnUrl,
  sanitizeTabletReturnUrl,
  storePairedTabletHandle,
  storeTabletLang,
  storeTabletReturnUrl,
  unlockSharedTabletChild,
  type PairedTabletHandle,
  type SharedTabletChild,
  type SharedTabletTask,
  type TabletLang,
} from '../lib/sharedTabletApi';

const DEFAULT_IDLE_SECONDS = 30;
const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
];

type ScreenMode = 'unpaired' | 'roster' | 'pin' | 'tasks';

const COPY = {
  en: {
    defaultDevice: 'Kitchen Tablet',
    brandTitle: 'Queki Kitchen Tablet',
    brandSub: 'Shared tablet mode — no parent session is stored',
    tasksSuffix: 'My Tasks',
    doneBtn: 'Done',
    idleUnit: 's',
    pairingTitle: 'One-Time Pairing',
    pairingDesc: 'Enter the single-use code generated from a parent device in Queki → Settings → Family → Shared Kitchen Tablet.',
    pairingCodeLabel: 'Pairing Code',
    pairingCodeMissing: 'Please enter the pairing code from parent settings.',
    deviceNameLabel: 'Tablet Name',
    pairSubmit: 'Pair Tablet',
    pairingBusy: 'Pairing…',
    pairedNotice: 'Tablet paired successfully.',
    whoTitle: "Who's signing in?",
    whoSub: 'Tap your avatar and enter your 4-digit personal PIN.',
    refreshRosterAria: 'Refresh list',
    loadingProfiles: 'Loading profiles…',
    noChildren: 'No active child profiles found in this family.',
    pinNeededBadge: 'PIN needed',
    pinNotSetMsg: (name: string) => `No 4-digit tablet PIN is set for ${name} yet. Set one in parent settings.`,
    unpairBtn: 'Unpair tablet',
    unpairedNotice: 'Local pairing cleared from this device.',
    backBtn: 'Back',
    enterPinPrompt: 'Enter your 4-digit PIN',
    clearBtn: 'Clear',
    eraseAria: 'Backspace',
    greeting: (name: string) => `Hi, ${name}!`,
    todaySub: "Today's assigned tasks",
    refreshTasksAria: 'Refresh tasks',
    emptyTasksTitle: 'No open tasks for today!',
    emptyTasksSub: 'Tap Done above to lock the screen.',
    pointsLabel: (pts: number) => `+${pts} pts`,
    doneTaskBtn: 'Done!',
    savingBtn: 'Saving…',
    statusApproved: 'Approved',
    statusPendingApproval: 'Waiting for Parent Approval',
    statusRejected: 'Try Again',
    statusPending: 'To Do',
    sideApproved: 'Approved',
    sidePending: 'Pending',
    alreadyMarkedNotice: 'This task was already marked done.',
    sentApprovalNotice: 'Great job! Sent for parent approval.',
    autoApprovedNotice: 'Great job! Task marked complete.',
    sessionLockedNotice: 'Session locked.',
    hiddenLockNotice: 'Session locked because the screen was hidden.',
    idleLockNotice: 'Session auto-locked after 30 seconds of inactivity.',
    langSwitchAria: 'Switch language to Turkish',
    langBadge: 'EN • TR',
    fullscreenEnter: 'Fullscreen',
    fullscreenExit: 'Exit',
    fullscreenEnterAria: 'Enter fullscreen',
    fullscreenExitAria: 'Exit fullscreen',
    homeBtn: 'Home',
    homeBtnAria: 'Return to home screen',
    locale: 'en-GB',
  },
  tr: {
    defaultDevice: 'Mutfak Tableti',
    brandTitle: 'Queki Mutfak Tableti',
    brandSub: 'Ortak tablet modu — ebeveyn oturumu saklanmaz',
    tasksSuffix: 'Görevlerim',
    doneBtn: 'Bitti',
    idleUnit: ' sn',
    pairingTitle: 'Bir Defalık Eşleştirme',
    pairingDesc: 'Ebeveyn telefonundan Queki → Ayarlar → Aile → Ortak Mutfak Tableti bölümünden aldığınız tek kullanımlık kodu girin.',
    pairingCodeLabel: 'Eşleştirme Kodu',
    pairingCodeMissing: 'Lütfen ebeveyn ayarlarından aldığınız eşleştirme kodunu girin.',
    deviceNameLabel: 'Tablet Adı',
    pairSubmit: 'Tableti Eşleştir',
    pairingBusy: 'Eşleştiriliyor…',
    pairedNotice: 'Tablet başarıyla eşleştirildi.',
    whoTitle: 'Kim giriş yapıyor?',
    whoSub: 'Avatarına dokun ve 4 haneli kişisel PIN’ini gir.',
    refreshRosterAria: 'Listeyi yenile',
    loadingProfiles: 'Profiller yükleniyor…',
    noChildren: 'Bu ailede aktif çocuk profili bulunamadı.',
    pinNeededBadge: 'PIN bekleniyor',
    pinNotSetMsg: (name: string) => `${name} için henüz 4 haneli tablet PIN’i ayarlanmadı. Ebeveyn ayarlarından PIN tanımlayın.`,
    unpairBtn: 'Tableti ayır',
    unpairedNotice: 'Bu cihazın yerel eşleştirmesi temizlendi.',
    backBtn: 'Geri',
    enterPinPrompt: '4 haneli PIN’ini gir',
    clearBtn: 'Temizle',
    eraseAria: 'Sil',
    greeting: (name: string) => `Merhaba, ${name}!`,
    todaySub: 'Bugün sana atanmış görevler',
    refreshTasksAria: 'Görevleri yenile',
    emptyTasksTitle: 'Bugün için açık görevin yok!',
    emptyTasksSub: 'Bitirmek için yukarıdaki Bitti düğmesine dokunabilirsin.',
    pointsLabel: (pts: number) => `+${pts} puan`,
    doneTaskBtn: 'Yaptım',
    savingBtn: 'Kaydediliyor…',
    statusApproved: 'Onaylandı',
    statusPendingApproval: 'Ebeveyn Onayı Bekliyor',
    statusRejected: 'Tekrar Dene',
    statusPending: 'Yapılacak',
    sideApproved: 'Onaylandı',
    sidePending: 'Onay Bekliyor',
    alreadyMarkedNotice: 'Bu görev zaten işaretlenmiş.',
    sentApprovalNotice: 'Harika! Ebeveyn onayına gönderildi.',
    autoApprovedNotice: 'Harika! Görev tamamlandı olarak kaydedildi.',
    sessionLockedNotice: 'Oturum kilitlendi.',
    hiddenLockNotice: 'Ekran gizlendiği için oturum kilitlendi.',
    idleLockNotice: '30 saniye hareketsizlik nedeniyle oturum otomatik kilitlendi.',
    langSwitchAria: 'Dili İngilizce yap',
    langBadge: 'TR • EN',
    fullscreenEnter: 'Tam Ekran',
    fullscreenExit: 'Çık',
    fullscreenEnterAria: 'Tam ekrana geç',
    fullscreenExitAria: 'Tam ekrandan çık',
    homeBtn: 'Ana Ekran',
    homeBtnAria: 'Ana ekrana dön',
    locale: 'tr-TR',
  },
} as const;

function initialsFor(name: string, locale: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toLocaleUpperCase(locale);
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toLocaleUpperCase(locale);
}

function statusBadge(task: SharedTabletTask, t: (typeof COPY)[TabletLang]): { label: string; className: string } {
  switch (task.status) {
    case 'approved':
      return { label: t.statusApproved, className: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' };
    case 'pending_approval':
      return { label: t.statusPendingApproval, className: 'bg-amber-500/20 text-amber-200 border-amber-400/40' };
    case 'rejected':
      return { label: t.statusRejected, className: 'bg-rose-500/20 text-rose-200 border-rose-400/40' };
    default:
      return { label: t.statusPending, className: 'bg-sky-500/20 text-sky-200 border-sky-400/40' };
  }
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type WakeLockSentinelLike = {
  release: () => Promise<void>;
  released?: boolean;
};

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
};

function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

async function requestTabletFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isFullscreenActive()) return true;
  const el = document.documentElement as FullscreenElement;
  try {
    if (typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        await el.requestFullscreen();
      }
      return isFullscreenActive();
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return isFullscreenActive();
    }
  } catch {
    /* Browser rejected fullscreen (e.g. missing gesture or unsupported). */
  }
  return false;
}

async function exitTabletFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as FullscreenDocument;
  try {
    if (typeof doc.exitFullscreen === 'function' && doc.fullscreenElement) {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function' && doc.webkitFullscreenElement) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    /* Ignore exit errors when already outside fullscreen. */
  }
}

interface SharedTabletPageProps {
  onNavigateExternal?: (url: string) => void;
}

export function SharedTabletPage({ onNavigateExternal }: SharedTabletPageProps = {}) {
  const [searchParams] = useSearchParams();
  const initialPairCode = useMemo(() => (searchParams.get('pair') || '').trim().toUpperCase(), [searchParams]);
  const queryReturnUrl = useMemo(() => sanitizeTabletReturnUrl(searchParams.get('returnUrl')), [searchParams]);

  const [lang, setLang] = useState<TabletLang>(() => readTabletLang());
  const t = COPY[lang];

  const [returnUrl, setReturnUrl] = useState<string | null>(() => queryReturnUrl ?? readTabletReturnUrl());

  useEffect(() => {
    if (queryReturnUrl) {
      const saved = storeTabletReturnUrl(queryReturnUrl);
      setReturnUrl(saved);
    }
  }, [queryReturnUrl]);

  const [device, setDevice] = useState<PairedTabletHandle | null>(() => readPairedTabletHandle());
  const [mode, setMode] = useState<ScreenMode>(() => (readPairedTabletHandle() ? 'roster' : 'unpaired'));
  const [pairCode, setPairCode] = useState(initialPairCode);
  const [deviceLabel, setDeviceLabel] = useState<string>(t.defaultDevice);

  const [children, setChildren] = useState<SharedTabletChild[]>([]);
  const [selectedChild, setSelectedChild] = useState<SharedTabletChild | null>(null);
  const [pin, setPin] = useState('');

  // Keep sessionToken strictly in React memory so refresh/close locks the screen automatically.
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [tasks, setTasks] = useState<SharedTabletTask[]>([]);
  const [idleSecondsLeft, setIdleSecondsLeft] = useState(DEFAULT_IDLE_SECONDS);
  const idleDeadlineRef = useRef<number>(0);
  const idleTimeoutSecRef = useRef<number>(DEFAULT_IDLE_SECONDS);

  const [loading, setLoading] = useState(false);
  const [submittingTaskId, setSubmittingTaskId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isFullscreenActive());

  const sessionTokenRef = useRef<string | null>(null);
  const deviceRef = useRef<PairedTabletHandle | null>(device);
  const langRef = useRef<TabletLang>(lang);
  const userExitedFullscreenRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  sessionTokenRef.current = sessionToken;
  deviceRef.current = device;
  langRef.current = lang;

  const requestWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as WakeLockNavigator;
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') return;
    if (wakeLockRef.current && !wakeLockRef.current.released) return;
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
    } catch {
      /* Wake Lock unavailable or blocked by battery saver / browser policy. */
    }
  }, []);

  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(isFullscreenActive());
    };
    const handleVisibility = () => {
      if (!document.hidden) {
        void requestWakeLock();
      }
    };

    syncFullscreen();
    void requestWakeLock();
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
      document.removeEventListener('visibilitychange', handleVisibility);
      const activeLock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (activeLock && !activeLock.released) {
        void activeLock.release().catch(() => {});
      }
    };
  }, [requestWakeLock]);

  const handleToggleFullscreen = async () => {
    if (isFullscreenActive()) {
      userExitedFullscreenRef.current = true;
      await exitTabletFullscreen();
    } else {
      userExitedFullscreenRef.current = false;
      await requestTabletFullscreen();
      void requestWakeLock();
    }
    setIsFullscreen(isFullscreenActive());
  };

  const handleContainerClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isFullscreenActive() || userExitedFullscreenRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-testid="tablet-fullscreen-toggle"], [data-testid="tablet-home-btn"]')) {
      return;
    }
    void requestTabletFullscreen();
    void requestWakeLock();
  };

  const toggleLang = () => {
    const next: TabletLang = lang === 'en' ? 'tr' : 'en';
    setLang(next);
    storeTabletLang(next);
    setErrorMsg(null);
    setNoticeMsg(null);
  };

  const lockSession = useCallback(async (reasonNotice?: string) => {
    const activeDevice = deviceRef.current;
    const activeSession = sessionTokenRef.current;
    sessionTokenRef.current = null;
    setSessionToken(null);
    setTasks([]);
    setSelectedChild(null);
    setPin('');
    setSubmittingTaskId(null);
    setErrorMsg(null);
    setIdleSecondsLeft(DEFAULT_IDLE_SECONDS);
    idleDeadlineRef.current = 0;
    setMode(activeDevice ? 'roster' : 'unpaired');
    if (reasonNotice) setNoticeMsg(reasonNotice);
    if (activeDevice && activeSession) {
      try {
        await lockSharedTabletSession(activeDevice.deviceToken, activeSession);
      } catch {
        /* Best-effort remote revoke; local state is already cleared. */
      }
    }
  }, []);

  const handleReturnHome = useCallback(async () => {
    if (!returnUrl) return;
    if (sessionTokenRef.current) {
      await lockSession();
    }
    if (onNavigateExternal) {
      onNavigateExternal(returnUrl);
    } else {
      window.location.assign(returnUrl);
    }
  }, [returnUrl, lockSession, onNavigateExternal]);

  const resetIdleTimer = useCallback((durationSec?: number) => {
    const sec = durationSec ?? idleTimeoutSecRef.current;
    idleTimeoutSecRef.current = sec;
    idleDeadlineRef.current = Date.now() + sec * 1000;
    setIdleSecondsLeft(sec);
  }, []);

  const refreshRoster = useCallback(async (activeDevice: PairedTabletHandle) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getSharedTabletRoster(activeDevice.deviceToken);
      setChildren(res.children || []);
      if (res.familyName && res.familyName !== activeDevice.familyName) {
        const updated = { ...activeDevice, familyName: res.familyName, deviceLabel: res.deviceLabel };
        storePairedTabletHandle(updated);
        setDevice(updated);
      }
    } catch (err) {
      const parsed = parseTabletError(err, langRef.current);
      if (parsed.deviceRevoked) {
        clearPairedTabletHandle();
        setDevice(null);
        setChildren([]);
        setMode('unpaired');
      }
      setErrorMsg(parsed.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (device && mode === 'roster') {
      void refreshRoster(device);
    }
  }, [device?.deviceId, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-lock countdown & activity listeners strictly while a child is unlocked.
  useEffect(() => {
    if (mode !== 'tasks' || !sessionToken) return;

    if (idleDeadlineRef.current <= Date.now()) {
      resetIdleTimer();
    }

    const onActivity = () => {
      resetIdleTimer();
    };
    const onVisibility = () => {
      if (document.hidden) {
        void lockSession(COPY[langRef.current].hiddenLockNotice);
      }
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'touchstart', 'keydown', 'scroll'];
    for (const ev of events) {
      window.addEventListener(ev, onActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibility);

    const timer = window.setInterval(() => {
      const remainingMs = idleDeadlineRef.current - Date.now();
      const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
      setIdleSecondsLeft(remainingSec);
      if (remainingMs <= 0) {
        void lockSession(COPY[langRef.current].idleLockNotice);
      }
    }, 500);

    return () => {
      window.clearInterval(timer);
      for (const ev of events) {
        window.removeEventListener(ev, onActivity);
      }
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [mode, sessionToken, lockSession, resetIdleTimer]);

  useEffect(() => {
    return () => {
      const d = deviceRef.current;
      const s = sessionTokenRef.current;
      if (d && s) {
        void lockSharedTabletSession(d.deviceToken, s).catch(() => {});
      }
    };
  }, []);

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pairCode.trim();
    if (!cleaned) {
      setErrorMsg(t.pairingCodeMissing);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const paired = await pairSharedTablet(cleaned, deviceLabel.trim() || t.defaultDevice);
      storePairedTabletHandle(paired);
      setDevice(paired);
      setPairCode('');
      setMode('roster');
      setNoticeMsg(t.pairedNotice);
    } catch (err) {
      setErrorMsg(parseTabletError(err, langRef.current).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectChild = (child: SharedTabletChild) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    if (!child.hasPin) {
      setErrorMsg(t.pinNotSetMsg(child.displayName));
      return;
    }
    setSelectedChild(child);
    setPin('');
    setMode('pin');
  };

  const submitPin = useCallback(async (nextPin: string) => {
    if (!device || !selectedChild || nextPin.length !== 4) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await unlockSharedTabletChild(device.deviceToken, selectedChild.id, nextPin);
      const sec = Math.max(10, Math.round((res.idleTimeoutMs || 30_000) / 1000));
      setSessionToken(res.sessionToken);
      setTasks(res.tasks || []);
      setPin('');
      resetIdleTimer(sec);
      setMode('tasks');
    } catch (err) {
      const parsed = parseTabletError(err, langRef.current);
      setPin('');
      if (parsed.deviceRevoked) {
        clearPairedTabletHandle();
        setDevice(null);
        setMode('unpaired');
      }
      setErrorMsg(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [device, selectedChild, resetIdleTimer]);

  const handleDigit = (digit: string) => {
    if (loading || pin.length >= 4) return;
    setErrorMsg(null);
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      void submitPin(next);
    }
  };

  const handleBackspace = () => {
    if (loading) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleRefreshTasks = async () => {
    if (!device || !sessionToken) return;
    resetIdleTimer();
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getSharedTabletChildTasks(device.deviceToken, sessionToken);
      setTasks(res.tasks || []);
      resetIdleTimer(Math.max(10, Math.round((res.idleTimeoutMs || 30_000) / 1000)));
    } catch (err) {
      const parsed = parseTabletError(err, langRef.current);
      if (parsed.sessionExpired) {
        void lockSession(parsed.message);
        return;
      }
      setErrorMsg(parsed.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteTask = async (task: SharedTabletTask) => {
    if (!device || !sessionToken || submittingTaskId) return;
    if (task.status === 'pending_approval' || task.status === 'approved') return;
    resetIdleTimer();
    setSubmittingTaskId(task.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await completeSharedTabletTask(device.deviceToken, sessionToken, task.id);
      setTasks((prev) =>
        prev.map((item) =>
          item.id === task.id
            ? { ...item, status: res.status, completionId: res.completionId }
            : item,
        ),
      );
      setNoticeMsg(
        res.alreadyCompleted
          ? t.alreadyMarkedNotice
          : res.requiresApproval
            ? t.sentApprovalNotice
            : t.autoApprovedNotice,
      );
      resetIdleTimer();
    } catch (err) {
      const parsed = parseTabletError(err, langRef.current);
      if (parsed.sessionExpired) {
        void lockSession(parsed.message);
        return;
      }
      if (parsed.deviceRevoked) {
        clearPairedTabletHandle();
        setDevice(null);
        setSessionToken(null);
        setMode('unpaired');
      }
      setErrorMsg(parsed.message);
    } finally {
      setSubmittingTaskId(null);
    }
  };

  const handleLocalUnpair = () => {
    clearPairedTabletHandle();
    setDevice(null);
    setSessionToken(null);
    setChildren([]);
    setTasks([]);
    setSelectedChild(null);
    setMode('unpaired');
    setNoticeMsg(t.unpairedNotice);
  };

  return (
    <div
      data-testid="shared-tablet-page"
      onClickCapture={handleContainerClickCapture}
      className="min-h-[100dvh] bg-slate-950 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-white px-4 py-6 sm:px-8 flex flex-col overflow-x-hidden"
    >
      {/* Top Bar */}
      <header className="max-w-4xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-300/30 flex items-center justify-center shrink-0">
            <Tablet className="w-6 h-6 text-amber-300" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight truncate">
              {device ? `${device.familyName} • ${t.tasksSuffix}` : t.brandTitle}
            </h1>
            <p className="text-xs text-slate-300 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              {t.brandSub}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {returnUrl && (
            <button
              type="button"
              data-testid="tablet-home-btn"
              onClick={() => void handleReturnHome()}
              aria-label={t.homeBtnAria}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-sky-400/20 hover:bg-sky-400/30 active:scale-95 border border-sky-300/40 text-xs font-bold tracking-wide text-sky-100 transition"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span>{t.homeBtn}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="tablet-lang-toggle"
            onClick={toggleLang}
            aria-label={t.langSwitchAria}
            className="px-3 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold tracking-wide text-slate-100"
          >
            {t.langBadge}
          </button>

          <button
            type="button"
            data-testid="tablet-fullscreen-toggle"
            onClick={() => void handleToggleFullscreen()}
            aria-label={isFullscreen ? t.fullscreenExitAria : t.fullscreenEnterAria}
            aria-pressed={isFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold tracking-wide text-slate-100 transition"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
                <span>{t.fullscreenExit}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
                <span>{t.fullscreenEnter}</span>
              </>
            )}
          </button>

          {mode === 'tasks' && (
            <>
              <span
                data-testid="tablet-idle-timer"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-semibold border tabular-nums ${
                  idleSecondsLeft <= 10
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                    : 'bg-white/10 border-white/15 text-slate-100'
                }`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
                {idleSecondsLeft}{t.idleUnit}
              </span>
              <button
                type="button"
                data-testid="tablet-done-btn"
                onClick={() => void lockSession(t.sessionLockedNotice)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-slate-950 font-bold text-base transition"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                {t.doneBtn}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl w-full mx-auto flex-1 flex flex-col">
        {errorMsg && (
          <div
            role="alert"
            data-testid="tablet-error"
            className="mb-4 rounded-2xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-sm sm:text-base text-rose-100 flex items-start gap-2.5"
          >
            <AlertCircle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {noticeMsg && (
          <div
            role="status"
            data-testid="tablet-notice"
            className="mb-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 px-4 py-3 text-sm sm:text-base text-emerald-100 flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" aria-hidden="true" />
            <span>{noticeMsg}</span>
          </div>
        )}

        {/* STATE 1: One-Time Parent Pairing */}
        {mode === 'unpaired' && (
          <section
            data-testid="tablet-pairing-view"
            className="max-w-md w-full mx-auto my-auto bg-white/5 border border-white/15 rounded-3xl p-6 sm:p-8 backdrop-blur"
          >
            <h2 className="text-2xl font-bold mb-2">{t.pairingTitle}</h2>
            <p className="text-sm text-slate-300 mb-6">{t.pairingDesc}</p>
            <form onSubmit={handlePairSubmit} className="space-y-4">
              <div>
                <label htmlFor="tablet-pair-code" className="block text-sm font-medium text-slate-200 mb-1.5">
                  {t.pairingCodeLabel}
                </label>
                <input
                  id="tablet-pair-code"
                  data-testid="tablet-pair-code-input"
                  type="text"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX"
                  autoComplete="off"
                  className="w-full px-4 py-3.5 rounded-2xl bg-slate-950/70 border border-white/20 text-center text-xl font-mono tracking-widest text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <div>
                <label htmlFor="tablet-device-label" className="block text-sm font-medium text-slate-200 mb-1.5">
                  {t.deviceNameLabel}
                </label>
                <input
                  id="tablet-device-label"
                  type="text"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  maxLength={48}
                  className="w-full px-4 py-3 rounded-2xl bg-slate-950/70 border border-white/20 text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <button
                type="submit"
                data-testid="tablet-pair-submit"
                disabled={loading}
                className="w-full py-4 rounded-2xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 active:scale-[0.99] text-slate-950 font-bold text-lg transition"
              >
                {loading ? t.pairingBusy : t.pairSubmit}
              </button>
            </form>
          </section>
        )}

        {/* STATE 2: Avatar Picker (Shared Screen) */}
        {mode === 'roster' && (
          <section data-testid="tablet-roster-view" className="flex-1 flex flex-col">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold">{t.whoTitle}</h2>
                <p className="text-slate-300 text-sm sm:text-base mt-1">{t.whoSub}</p>
              </div>
              {device && (
                <button
                  type="button"
                  onClick={() => void refreshRoster(device)}
                  disabled={loading}
                  aria-label={t.refreshRosterAria}
                  className="p-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-100 disabled:opacity-50"
                >
                  <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {children.length === 0 ? (
              <div className="rounded-3xl bg-white/5 border border-white/15 p-8 text-center text-slate-300 my-auto">
                {loading ? t.loadingProfiles : t.noChildren}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-5">
                {children.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    data-testid={`tablet-avatar-${child.id}`}
                    onClick={() => handleSelectChild(child)}
                    className="group rounded-3xl bg-white/10 hover:bg-white/15 border border-white/15 hover:border-amber-300/60 p-6 flex flex-col items-center gap-4 active:scale-[0.98] transition"
                  >
                    <Avatar
                      src={child.avatarUrl || undefined}
                      fallback={initialsFor(child.displayName, t.locale)}
                      size="xl"
                      className="ring-4 ring-white/15 group-hover:ring-amber-300/60 transition"
                    />
                    <span className="text-xl font-bold text-white truncate max-w-full">
                      {child.displayName}
                    </span>
                    {!child.hasPin && (
                      <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-300/40 text-amber-200">
                        {t.pinNeededBadge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            <footer className="mt-auto pt-8 flex items-center justify-between text-xs text-slate-400">
              <span>{device?.deviceLabel || t.defaultDevice}</span>
              <button
                type="button"
                onClick={handleLocalUnpair}
                className="underline hover:text-slate-200"
              >
                {t.unpairBtn}
              </button>
            </footer>
          </section>
        )}

        {/* STATE 3: 4-Digit Personal PIN Entry */}
        {mode === 'pin' && selectedChild && (
          <section
            data-testid="tablet-pin-view"
            className="max-w-sm w-full mx-auto my-auto bg-white/5 border border-white/15 rounded-3xl p-6 flex flex-col items-center"
          >
            <button
              type="button"
              onClick={() => {
                setMode('roster');
                setSelectedChild(null);
                setPin('');
                setErrorMsg(null);
              }}
              className="self-start inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-white mb-2"
            >
              <ArrowLeft className="w-4 h-4" />
              {t.backBtn}
            </button>

            <Avatar
              src={selectedChild.avatarUrl || undefined}
              fallback={initialsFor(selectedChild.displayName, t.locale)}
              size="lg"
              className="ring-4 ring-amber-300/40 mb-3"
            />
            <h2 className="text-2xl font-bold">{selectedChild.displayName}</h2>
            <p className="text-sm text-slate-300 mt-1 mb-5">{t.enterPinPrompt}</p>

            {/* 4-dot PIN indicator */}
            <div className="flex items-center gap-4 mb-6" aria-label={`PIN digits: ${pin.length}`}>
              {[0, 1, 2, 3].map((idx) => (
                <span
                  key={idx}
                  className={`w-5 h-5 rounded-full border-2 transition ${
                    idx < pin.length
                      ? 'bg-amber-400 border-amber-400 scale-110'
                      : 'border-white/40 bg-transparent'
                  }`}
                />
              ))}
            </div>

            {/* Large touch keypad */}
            <div className="grid grid-cols-3 gap-3 w-full">
              {KEYPAD_ROWS.flat().map((digit) => (
                <button
                  key={digit}
                  type="button"
                  data-testid={`tablet-pin-key-${digit}`}
                  disabled={loading}
                  onClick={() => handleDigit(digit)}
                  className="h-16 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-95 text-2xl font-bold border border-white/15 disabled:opacity-50 transition"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={loading}
                onClick={() => setPin('')}
                className="h-16 rounded-2xl bg-white/5 hover:bg-white/15 text-sm font-semibold text-slate-200 border border-white/10"
              >
                {t.clearBtn}
              </button>
              <button
                type="button"
                data-testid="tablet-pin-key-0"
                disabled={loading}
                onClick={() => handleDigit('0')}
                className="h-16 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-95 text-2xl font-bold border border-white/15 disabled:opacity-50 transition"
              >
                0
              </button>
              <button
                type="button"
                aria-label={t.eraseAria}
                disabled={loading || pin.length === 0}
                onClick={handleBackspace}
                className="h-16 rounded-2xl bg-white/5 hover:bg-white/15 flex items-center justify-center border border-white/10 disabled:opacity-40"
              >
                <Delete className="w-6 h-6" />
              </button>
            </div>
          </section>
        )}

        {/* STATE 4: Child Today's Assigned Tasks */}
        {mode === 'tasks' && selectedChild && (
          <section data-testid="tablet-tasks-view" className="flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  src={selectedChild.avatarUrl || undefined}
                  fallback={initialsFor(selectedChild.displayName, t.locale)}
                  size="md"
                  className="ring-2 ring-amber-300/60"
                />
                <div className="min-w-0">
                  <h2 className="text-2xl font-bold truncate">{t.greeting(selectedChild.displayName)}</h2>
                  <p className="text-sm text-slate-300">{t.todaySub}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshTasks()}
                disabled={loading}
                aria-label={t.refreshTasksAria}
                className="p-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-100 disabled:opacity-50"
              >
                <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {tasks.length === 0 ? (
              <div className="rounded-3xl bg-white/5 border border-white/15 p-10 text-center my-auto">
                <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
                <p className="text-xl font-bold">{t.emptyTasksTitle}</p>
                <p className="text-sm text-slate-300 mt-1">{t.emptyTasksSub}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {tasks.map((task) => {
                  const badge = statusBadge(task, t);
                  const canSubmit = task.status === 'pending' || task.status === 'rejected';
                  const isBusy = submittingTaskId === task.id;

                  return (
                    <article
                      key={task.id}
                      data-testid={`tablet-task-card-${task.id}`}
                      className="rounded-3xl bg-white/10 border border-white/15 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border ${badge.className}`}>
                            {badge.label}
                          </span>
                          {task.pointsReward > 0 && (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-400/15 border border-amber-300/35 text-amber-200">
                              {t.pointsLabel(task.pointsReward)}
                            </span>
                          )}
                        </div>
                        <h3 className="text-xl sm:text-2xl font-bold text-white leading-snug">
                          {task.title}
                        </h3>
                        {task.description && (
                          <p className="text-sm text-slate-300 mt-1.5">{task.description}</p>
                        )}
                      </div>

                      {canSubmit ? (
                        <button
                          type="button"
                          data-testid={`tablet-complete-btn-${task.id}`}
                          disabled={isBusy || Boolean(submittingTaskId)}
                          onClick={() => void handleCompleteTask(task)}
                          className="w-full sm:w-auto min-w-[168px] py-5 px-8 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:scale-95 disabled:opacity-60 text-slate-950 font-extrabold text-2xl shadow-lg shadow-emerald-950/50 transition"
                        >
                          {isBusy ? t.savingBtn : t.doneTaskBtn}
                        </button>
                      ) : (
                        <div
                          className="w-full sm:w-auto min-w-[168px] py-4 px-5 rounded-2xl bg-white/5 border border-white/15 text-center text-sm font-semibold text-slate-200 flex items-center justify-center gap-2"
                        >
                          <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
                          <span>{task.status === 'approved' ? t.sideApproved : t.sidePending}</span>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
