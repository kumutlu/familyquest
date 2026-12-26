import { useTranslation } from 'react-i18next';

export function PairingCheck({ requestId, parent = false }: { requestId: string; parent?: boolean }) {
  const { t } = useTranslation('auth', { useSuspense: false });
  return (
    <div
      data-testid="pairing-check-code"
      className="my-3 rounded-xl bg-indigo-50 p-3 text-center text-sm text-indigo-950 dark:bg-indigo-950 dark:text-indigo-100"
    >
      <strong className="block font-mono text-2xl tracking-widest">{requestId.slice(-6).toUpperCase()}</strong>
      {parent
        ? t('childQr.check.parentHint', { defaultValue: 'Approve only if this code matches the one on your child’s screen.' })
        : t('childQr.check.childHint', { defaultValue: 'Show this code to your parent. Keep this screen open.' })}
    </div>
  );
}
