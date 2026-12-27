import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { addFundExpense, addParentDeposit } from '../../lib/api';
import { Button } from '../ui/Button';

// Map genuine (non-balance) failures to friendly, non-technical messages.
// Insufficient balance is intentionally NOT an error: parents may record
// expenses that overdraw the Pet Box, and children later cover the deficit.
function mapExpenseError(err: any, t: TFunction<'funds'>): string {
  const message = err?.message || '';
  if (/not authenticated|fund not found/i.test(message)) return t('expenseNoPermission');
  if (/amount must be a positive integer/i.test(message)) return t('expenseInvalidAmount');
  if (/already been recorded|duplicate/i.test(message)) return t('expenseDuplicate');
  return t('expenseGeneric');
}

interface ExpenseModalProps {
  depositId?: string;
  fund: any;
  familyId: string;
  onClose: () => void;
  currencySymbol: string;
}

export function ExpenseModal({ depositId, fund, familyId, onClose, currencySymbol }: ExpenseModalProps) {
  const { t } = useTranslation(['funds', 'common']);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const pence = /^\d+([.,]\d{1,2})?$/.test(amount) ? Math.round(Number(amount.replace(',', '.')) * 100) : 0;
  const valid = Number.isSafeInteger(pence) && pence > 0 && Number.isSafeInteger(fund.balance + pence);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || (depositId && !valid)) return;
    const numAmount = depositId ? pence : Math.round(parseFloat(amount) * 100);
    if (!numAmount || numAmount <= 0) {
      alert(t('invalidAmount'));
      return;
    }

    setIsSubmitting(true);
    try {
      if (depositId) await addParentDeposit(familyId, fund.id, numAmount, depositId);
      else await addFundExpense(familyId, fund.id, {
        amount: numAmount,
        category,
        description,
        fundName: fund.name
      });
      onClose();
    } catch (err: any) {
      alert(depositId ? t('depositError') : mapExpenseError(err, t));
    } finally {
      setIsSubmitting(false);
    }
  };

  const categories = ['Food', 'Litter', 'Vet', 'Insurance', 'Toys', 'Grooming', 'Other'];

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white text-gray-900 dark:bg-gray-900 dark:text-white rounded-2xl w-full max-w-md p-6">
        <h3 className="text-xl font-bold mb-4">{depositId ? t('parentDeposit') : t('addExpenseTitle', { name: fund.name })}</h3>
        <form onSubmit={handleSubmit} className="space-y-4">
          {depositId ? (
            <>
              <p className="text-sm">{t('depositHint', { name: fund.name })}</p>
              <label className="block font-semibold">
                {t('amount', { symbol: currencySymbol })}
                <input autoFocus required disabled={isSubmitting} inputMode="decimal" value={amount}
                  onChange={e => setAmount(e.target.value)} placeholder="0.00"
                  className="mt-2 block w-full rounded-xl border border-gray-400 bg-transparent px-4 py-3 text-xl" />
              </label>
              {valid && <p aria-live="polite">{t('nextBalance')} <strong>{currencySymbol}{((fund.balance + pence) / 100).toFixed(2)}</strong></p>}
            </>
          ) : <>
          <div>
            <label className="block text-sm font-bold text-gray-700">{t('amount', { symbol: currencySymbol })}</label>
            <input type="number" step="0.01" min="0.01" required value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md" />
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700">{t('category')}</label>
            <select value={category} onChange={e => setCategory(e.target.value)} className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md bg-white">
              {categories.map(c => <option key={c} value={c.toLowerCase()}>{t(`expenseCategories.${c.toLowerCase()}` as any)}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700">{t('description')}</label>
            <input type="text" required placeholder={t('descriptionPlaceholder')} value={description} onChange={e => setDescription(e.target.value)} className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md" />
          </div>
          </>}
          <div className="flex gap-3 pt-4">
            <Button type="button" variant="secondary" disabled={isSubmitting} onClick={onClose} fullWidth>{t('common:cancel')}</Button>
            <Button type="submit" fullWidth disabled={isSubmitting || (!!depositId && !valid)}>{depositId ? t('addMoney') : t('saveExpense')}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
