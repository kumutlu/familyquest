import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, Delete, Home, Lock, Maximize2, Minimize2, RefreshCw, ShieldCheck, Tablet, ArrowLeft, AlertCircle } from 'lucide-react';
import './sharedTabletCompat.css';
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
const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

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

function TabletAvatar({
  src,
  fallback,
  size,
  className,
}: {
  src?: string | null;
  fallback: string;
  size: 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const showImg = Boolean(src) && !imgFailed;
  const sizeClass =
    size === 'xl' ? 'qt-avatar-xl' : size === 'lg' ? 'qt-avatar-lg' : 'qt-avatar-md';

  return (
    <div className={`qt-avatar-circle ${sizeClass}${className ? ` ${className}` : ''}`}>
      {showImg ? (
        <img
          src={src || undefined}
          alt={fallback}
          loading="eager"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="qt-avatar-img"
        />
      ) : (
        <span data-testid="tablet-avatar-fallback" className="qt-avatar-initials">
          {fallback}
        </span>
      )}
    </div>
  );
}

function statusBadge(task: SharedTabletTask, t: (typeof COPY)[TabletLang]): { label: string; className: string } {
  switch (task.status) {
    case 'approved':
      return { label: t.statusApproved, className: 'qt-badge-approved' };
    case 'pending_approval':
      return { label: t.statusPendingApproval, className: 'qt-badge-pending-approval' };
    case 'rejected':
      return { label: t.statusRejected, className: 'qt-badge-rejected' };
    default:
      return { label: t.statusPending, className: 'qt-badge-pending' };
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
    const hadClass = document.documentElement.classList.contains('queki-tablet-mode');
    document.documentElement.classList.add('queki-tablet-mode');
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
      if (!hadClass) {
        document.documentElement.classList.remove('queki-tablet-mode');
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
      className="qt-root"
    >
      {/* Top Bar */}
      <header className="qt-header">
        <div className="qt-brand">
          <div className="qt-brand-icon">
            <Tablet className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="qt-brand-text">
            <h1 className="qt-title">
              {device ? `${device.familyName} • ${t.tasksSuffix}` : t.brandTitle}
            </h1>
            <p className="qt-subtitle">
              <ShieldCheck className="w-3.5 h-3.5 qt-shield-icon" aria-hidden="true" />
              {t.brandSub}
            </p>
          </div>
        </div>

        <div className="qt-controls">
          {returnUrl && (
            <button
              type="button"
              data-testid="tablet-home-btn"
              onClick={() => void handleReturnHome()}
              aria-label={t.homeBtnAria}
              className="qt-pill-btn qt-home-btn"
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
            className="qt-pill-btn"
          >
            {t.langBadge}
          </button>

          <button
            type="button"
            data-testid="tablet-fullscreen-toggle"
            onClick={() => void handleToggleFullscreen()}
            aria-label={isFullscreen ? t.fullscreenExitAria : t.fullscreenEnterAria}
            aria-pressed={isFullscreen}
            className="qt-pill-btn"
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
                className={`qt-idle-pill${idleSecondsLeft <= 10 ? ' qt-idle-pill-warn' : ''}`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
                {idleSecondsLeft}{t.idleUnit}
              </span>
              <button
                type="button"
                data-testid="tablet-done-btn"
                onClick={() => void lockSession(t.sessionLockedNotice)}
                className="qt-cta-amber qt-done-btn"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                {t.doneBtn}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="qt-main">
        {errorMsg && (
          <div
            role="alert"
            data-testid="tablet-error"
            className="qt-error"
          >
            <AlertCircle className="w-5 h-5 qt-alert-icon-err" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {noticeMsg && (
          <div
            role="status"
            data-testid="tablet-notice"
            className="qt-notice"
          >
            <CheckCircle2 className="w-5 h-5 qt-alert-icon-ok" aria-hidden="true" />
            <span>{noticeMsg}</span>
          </div>
        )}

        {/* STATE 1: One-Time Parent Pairing */}
        {mode === 'unpaired' && (
          <section
            data-testid="tablet-pairing-view"
            className="qt-panel qt-pairing-panel"
          >
            <h2 className="qt-section-heading">{t.pairingTitle}</h2>
            <p className="qt-pairing-desc">{t.pairingDesc}</p>
            <form onSubmit={handlePairSubmit} className="qt-form">
              <div className="qt-field">
                <label htmlFor="tablet-pair-code" className="qt-label">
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
                  className="qt-input qt-input-code"
                />
              </div>
              <div className="qt-field">
                <label htmlFor="tablet-device-label" className="qt-label">
                  {t.deviceNameLabel}
                </label>
                <input
                  id="tablet-device-label"
                  type="text"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  maxLength={48}
                  className="qt-input"
                />
              </div>
              <button
                type="submit"
                data-testid="tablet-pair-submit"
                disabled={loading}
                className="qt-cta-amber qt-pair-submit"
              >
                {loading ? t.pairingBusy : t.pairSubmit}
              </button>
            </form>
          </section>
        )}

        {/* STATE 2: Avatar Picker (Shared Screen) */}
        {mode === 'roster' && (
          <section data-testid="tablet-roster-view" className="qt-view-col">
            <div className="qt-row-between">
              <div>
                <h2 className="qt-roster-heading">{t.whoTitle}</h2>
                <p className="qt-muted-copy">{t.whoSub}</p>
              </div>
              {device && (
                <button
                  type="button"
                  onClick={() => void refreshRoster(device)}
                  disabled={loading}
                  aria-label={t.refreshRosterAria}
                  className="qt-icon-btn"
                >
                  <RefreshCw className={`w-5 h-5${loading ? ' animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {children.length === 0 ? (
              <div className="qt-empty-card">
                {loading ? t.loadingProfiles : t.noChildren}
              </div>
            ) : (
              <div className="qt-roster-grid">
                {children.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    data-testid={`tablet-avatar-${child.id}`}
                    onClick={() => handleSelectChild(child)}
                    className="qt-avatar-card"
                  >
                    <TabletAvatar
                      src={child.avatarUrl}
                      fallback={initialsFor(child.displayName, t.locale)}
                      size="xl"
                    />
                    <span className="qt-avatar-name">
                      {child.displayName}
                    </span>
                    {!child.hasPin && (
                      <span className="qt-pin-needed-badge">
                        {t.pinNeededBadge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            <footer className="qt-footer">
              <span>{device?.deviceLabel || t.defaultDevice}</span>
              <button
                type="button"
                onClick={handleLocalUnpair}
                className="qt-link-btn"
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
            className="qt-panel qt-pin-panel"
          >
            <button
              type="button"
              onClick={() => {
                setMode('roster');
                setSelectedChild(null);
                setPin('');
                setErrorMsg(null);
              }}
              className="qt-back-btn"
            >
              <ArrowLeft className="w-4 h-4" />
              {t.backBtn}
            </button>

            <TabletAvatar
              src={selectedChild.avatarUrl}
              fallback={initialsFor(selectedChild.displayName, t.locale)}
              size="lg"
              className="qt-pin-avatar"
            />
            <h2 className="qt-pin-name">{selectedChild.displayName}</h2>
            <p className="qt-pin-prompt">{t.enterPinPrompt}</p>

            {/* 4-dot PIN indicator */}
            <div className="qt-pin-dots" aria-label={`PIN digits: ${pin.length}`}>
              {[0, 1, 2, 3].map((idx) => (
                <span
                  key={idx}
                  className={`qt-pin-dot${idx < pin.length ? ' qt-pin-dot-filled' : ''}`}
                />
              ))}
            </div>

            {/* Large touch keypad */}
            <div className="qt-keypad">
              {KEYPAD_DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  data-testid={`tablet-pin-key-${digit}`}
                  disabled={loading}
                  onClick={() => handleDigit(digit)}
                  className="qt-key-btn"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={loading}
                onClick={() => setPin('')}
                className="qt-key-secondary"
              >
                {t.clearBtn}
              </button>
              <button
                type="button"
                data-testid="tablet-pin-key-0"
                disabled={loading}
                onClick={() => handleDigit('0')}
                className="qt-key-btn"
              >
                0
              </button>
              <button
                type="button"
                aria-label={t.eraseAria}
                disabled={loading || pin.length === 0}
                onClick={handleBackspace}
                className="qt-key-secondary"
              >
                <Delete className="w-6 h-6" />
              </button>
            </div>
          </section>
        )}

        {/* STATE 4: Child Today's Assigned Tasks */}
        {mode === 'tasks' && selectedChild && (
          <section data-testid="tablet-tasks-view" className="qt-view-col">
            <div className="qt-row-between">
              <div className="qt-task-header-left">
                <TabletAvatar
                  src={selectedChild.avatarUrl}
                  fallback={initialsFor(selectedChild.displayName, t.locale)}
                  size="md"
                />
                <div className="qt-brand-text">
                  <h2 className="qt-roster-heading">{t.greeting(selectedChild.displayName)}</h2>
                  <p className="qt-muted-copy">{t.todaySub}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshTasks()}
                disabled={loading}
                aria-label={t.refreshTasksAria}
                className="qt-icon-btn"
              >
                <RefreshCw className={`w-5 h-5${loading ? ' animate-spin' : ''}`} />
              </button>
            </div>

            {tasks.length === 0 ? (
              <div className="qt-empty-card">
                <CheckCircle2 className="w-12 h-12 qt-empty-icon" />
                <p className="qt-empty-title">{t.emptyTasksTitle}</p>
                <p className="qt-muted-copy">{t.emptyTasksSub}</p>
              </div>
            ) : (
              <div className="qt-task-list">
                {tasks.map((task) => {
                  const badge = statusBadge(task, t);
                  const canSubmit = task.status === 'pending' || task.status === 'rejected';
                  const isBusy = submittingTaskId === task.id;

                  return (
                    <article
                      key={task.id}
                      data-testid={`tablet-task-card-${task.id}`}
                      className="qt-task-card"
                    >
                      <div className="qt-task-body">
                        <div className="qt-badges">
                          <span className={`qt-badge ${badge.className}`}>
                            {badge.label}
                          </span>
                          {task.pointsReward > 0 && (
                            <span className="qt-badge qt-badge-points">
                              {t.pointsLabel(task.pointsReward)}
                            </span>
                          )}
                        </div>
                        <h3 className="qt-task-title">
                          {task.title}
                        </h3>
                        {task.description && (
                          <p className="qt-task-desc">{task.description}</p>
                        )}
                      </div>

                      {canSubmit ? (
                        <button
                          type="button"
                          data-testid={`tablet-complete-btn-${task.id}`}
                          disabled={isBusy || Boolean(submittingTaskId)}
                          onClick={() => void handleCompleteTask(task)}
                          className="qt-cta-emerald"
                        >
                          {isBusy ? t.savingBtn : t.doneTaskBtn}
                        </button>
                      ) : (
                        <div className="qt-side-status">
                          <CheckCircle2 className="w-5 h-5 qt-alert-icon-ok" />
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
