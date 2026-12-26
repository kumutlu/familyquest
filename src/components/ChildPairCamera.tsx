import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScanLine } from 'lucide-react';

// Only decode a Queki invitation. Never navigate to a scanned URL.
export function pairingToken(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.origin !== window.location.origin || url.pathname !== '/join-qr') return null;
    const token = url.searchParams.get('token');
    return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
  } catch {
    return null;
  }
}

export function ChildPairCamera({ onScan }: { onScan: (token: string) => void }) {
  const { t } = useTranslation('auth', { useSuspense: false });
  const video = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(false);
  const [warning, setWarning] = useState('');
  const callback = useRef(onScan);
  callback.current = onScan;
  useEffect(() => {
    const element = video.current;
    if (!active || !element) return;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      element.srcObject = null;
    };
    async function start(player: HTMLVideoElement) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        player.srcObject = stream;
        await player.play();
        const { default: decode } = await import('jsqr');
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Canvas unavailable');
        function read() {
          if (cancelled || !context) return;
          const side = Math.min(player.videoWidth, player.videoHeight);
          if (side && player.readyState >= 2) {
            const size = Math.min(640, side);
            canvas.width = canvas.height = size;
            context.drawImage(player, (player.videoWidth-side)/2, (player.videoHeight-side)/2, side, side, 0, 0, size, size);
            const result = decode(context.getImageData(0, 0, size, size).data, size, size);
            if (result) {
              const token = pairingToken(result.data);
              if (token) {
                stop();
                setActive(false);
                setWarning('');
                callback.current(token);
                return;
              }
              setWarning(t('childQr.camera.wrongCode', { defaultValue: 'Scan the Queki code from your parent’s phone.' }));
            }
          }
          timer = setTimeout(read, 180);
        }
        read();
      } catch {
        if (cancelled) return;
        stop();
        setActive(false);
        setWarning(t('childQr.camera.denied', { defaultValue: 'Allow camera access or paste the link copied from your parent’s phone.' }));
      }
    }
    void start(element);
    return () => { cancelled = true; stop(); };
  }, [active, t]);
  return (
    <div className="space-y-3">
      {active && (
        <video
          ref={video}
          muted
          playsInline
          autoPlay
          aria-label={t('childQr.camera.ariaLabel', { defaultValue: 'Scan family QR code' })}
          className="aspect-square w-full max-w-full rounded-2xl object-cover bg-slate-950"
        />
      )}
      <button
        type="button"
        data-testid="toggle-camera-scan-button"
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 py-3 px-4 font-bold text-white transition-colors"
        onClick={() => { setWarning(''); setActive(!active); }}
      >
        <ScanLine aria-hidden="true" className="shrink-0" />
        <span>{active ? t('childQr.camera.stop', { defaultValue: 'Stop camera' }) : t('childQr.camera.scan', { defaultValue: 'Scan QR code' })}</span>
      </button>
      {warning && (
        <p
          role="alert"
          className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/50"
        >
          {warning}
        </p>
      )}
    </div>
  );
}
