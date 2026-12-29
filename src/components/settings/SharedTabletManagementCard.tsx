import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Check, KeyRound, Tablet, Trash2, RefreshCw } from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import {
  createSharedTabletPairingCode,
  listSharedTablets,
  parseTabletError,
  revokeSharedTablet,
  setChildTabletPin,
  type PairedTabletSummary,
  type SharedTabletChild,
  type TabletLang,
} from '../../lib/sharedTabletApi';

const COPY = {
  en: {
    title: 'Shared Kitchen Tablet',
    desc: 'Children mark only their own assigned tasks done using their avatar and 4-digit PIN. Auto-locks after 30 seconds of inactivity.',
    step1: '1. One-Time Tablet Pairing',
    generateCode: 'Generate Code',
    codeHint: 'Enter this code on the kitchen tablet',
    copied: 'Copied',
    copyLink: 'Copy Link',
    codeCreated: 'One-time pairing code generated (valid for 15 minutes).',
    step2: "2. Children's 4-Digit PIN Codes",
    noChildren: 'No active child profiles found.',
    pinSet: 'PIN configured',
    pinMissing: 'PIN not set yet',
    pinPlaceholder: '4 digits',
    pinInvalid: 'Please enter exactly 4 digits.',
    pinSaved: 'Child tablet PIN saved securely.',
    saveBtn: 'Save',
    tabletsTitle: 'Paired Tablets',
    noTablets: 'No tablets paired yet.',
    statusActive: 'Active',
    statusRevoked: 'Revoked',
    revokeBtn: 'Revoke',
    revokedMsg: 'Tablet pairing revoked.',
  },
  tr: {
    title: 'Ortak Mutfak Tableti',
    desc: 'Çocuklar yalnızca kendi atanmış görevlerini avatar ve 4 haneli PIN ile tamamlandı işaretler. 30 saniye hareketsizlikte ekran kilitlenir.',
    step1: '1. Tek Kullanımlık Tablet Eşleştirme',
    generateCode: 'Kod Oluştur',
    codeHint: 'Mutfak tabletine girilecek kod',
    copied: 'Kopyalandı',
    copyLink: 'Bağlantıyı Kopyala',
    codeCreated: 'Tek kullanımlık eşleştirme kodu oluşturuldu (15 dakika geçerli).',
    step2: '2. Çocukların 4 Haneli PIN Kodları',
    noChildren: 'Aktif çocuk profili bulunamadı.',
    pinSet: 'PIN tanımlı',
    pinMissing: 'PIN henüz tanımlanmadı',
    pinPlaceholder: '4 rakam',
    pinInvalid: 'Lütfen tam olarak 4 rakamlı bir PIN girin.',
    pinSaved: 'Çocuk tablet PIN’i güvenli şekilde kaydedildi.',
    saveBtn: 'Kaydet',
    tabletsTitle: 'Eşleştirilmiş Tabletler',
    noTablets: 'Henüz eşleştirilmiş tablet yok.',
    statusActive: 'Aktif',
    statusRevoked: 'İptal edildi',
    revokeBtn: 'İptal Et',
    revokedMsg: 'Tablet eşleştirmesi iptal edildi.',
  },
} as const;

export function SharedTabletManagementCard() {
  const { i18n } = useTranslation();
  const lang: TabletLang = i18n.language?.toLowerCase().startsWith('tr') ? 'tr' : 'en';
  const t = COPY[lang];

  const [tablets, setTablets] = useState<PairedTabletSummary[]>([]);
  const [children, setChildren] = useState<SharedTabletChild[]>([]);
  const [pairing, setPairing] = useState<{ pairingCode: string; pairingPath: string; expiresAtMs: number } | null>(null);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listSharedTablets();
      setTablets(res.tablets || []);
      setChildren(res.children || []);
    } catch (err) {
      setError(parseTabletError(err, lang).message);
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGenerateCode = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await createSharedTabletPairingCode();
      setPairing({
        pairingCode: res.pairingCode,
        pairingPath: res.pairingPath,
        expiresAtMs: res.expiresAtMs,
      });
      setMessage(t.codeCreated);
    } catch (err) {
      setError(parseTabletError(err, lang).message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!pairing) return;
    const url = `${window.location.origin}${pairing.pairingPath}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard unavailable */
    }
  };

  const handleSavePin = async (childId: string) => {
    const raw = (pinInputs[childId] || '').trim();
    if (!/^\d{4}$/.test(raw)) {
      setError(t.pinInvalid);
      return;
    }
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      await setChildTabletPin(childId, raw);
      setPinInputs((prev) => ({ ...prev, [childId]: '' }));
      setChildren((prev) => prev.map((c) => (c.id === childId ? { ...c, hasPin: true } : c)));
      setMessage(t.pinSaved);
    } catch (err) {
      setError(parseTabletError(err, lang).message);
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (deviceId: string) => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      await revokeSharedTablet(deviceId);
      setTablets((prev) => prev.map((tab) => (tab.deviceId === deviceId ? { ...tab, status: 'revoked' } : tab)));
      setMessage(t.revokedMsg);
    } catch (err) {
      setError(parseTabletError(err, lang).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="mt-4" data-testid="shared-tablet-settings-card">
      <CardContent className="p-5 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Tablet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-gray-900">{t.title}</h3>
              <p className="text-sm text-gray-600">{t.desc}</p>
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-700">
            {message}
          </div>
        )}

        {/* Pairing Code */}
        <div className="space-y-2 border-t border-gray-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-gray-900">{t.step1}</h4>
            <Button type="button" size="sm" onClick={() => void handleGenerateCode()} disabled={loading}>
              {t.generateCode}
            </Button>
          </div>
          {pairing && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs text-gray-500">{t.codeHint}</div>
                <div className="text-2xl font-mono font-bold tracking-widest text-slate-900">
                  {pairing.pairingCode}
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => void handleCopyUrl()}>
                {copied ? <Check className="w-4 h-4 mr-1" /> : <Copy className="w-4 h-4 mr-1" />}
                {copied ? t.copied : t.copyLink}
              </Button>
            </div>
          )}
        </div>

        {/* Child PINs */}
        <div className="space-y-2 border-t border-gray-100 pt-4">
          <h4 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-gray-500" />
            {t.step2}
          </h4>
          {children.length === 0 ? (
            <p className="text-sm text-gray-500">{t.noChildren}</p>
          ) : (
            <div className="space-y-2">
              {children.map((child) => (
                <div
                  key={child.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 px-3 py-2"
                >
                  <div>
                    <div className="text-sm font-medium text-gray-900">{child.displayName}</div>
                    <div className={`text-xs ${child.hasPin ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {child.hasPin ? t.pinSet : t.pinMissing}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder={t.pinPlaceholder}
                      value={pinInputs[child.id] || ''}
                      onChange={(e) =>
                        setPinInputs((prev) => ({
                          ...prev,
                          [child.id]: e.target.value.replace(/\D/g, '').slice(0, 4),
                        }))
                      }
                      className="w-24 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm text-center font-mono"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loading || (pinInputs[child.id] || '').length !== 4}
                      onClick={() => void handleSavePin(child.id)}
                    >
                      {t.saveBtn}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Paired Tablets List */}
        <div className="space-y-2 border-t border-gray-100 pt-4">
          <h4 className="text-sm font-semibold text-gray-900">{t.tabletsTitle}</h4>
          {tablets.length === 0 ? (
            <p className="text-sm text-gray-500">{t.noTablets}</p>
          ) : (
            <div className="space-y-2">
              {tablets.map((tab) => (
                <div key={tab.deviceId} className="flex items-center justify-between gap-2 rounded-xl border border-gray-200 px-3 py-2">
                  <div>
                    <div className="text-sm font-medium text-gray-900">{tab.deviceLabel}</div>
                    <div className="text-xs text-gray-500">
                      {tab.status === 'active' ? t.statusActive : t.statusRevoked}
                    </div>
                  </div>
                  {tab.status === 'active' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loading}
                      onClick={() => void handleRevoke(tab.deviceId)}
                    >
                      <Trash2 className="w-4 h-4 mr-1 text-red-600" />
                      {t.revokeBtn}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
