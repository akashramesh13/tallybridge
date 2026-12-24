import { useEffect, useState } from 'react';
import { PAYMENT_MODES } from '../../data/indianStates';
import {
  createId,
  formatINR,
  getBalancePaise,
  paiseToRupeeInput,
  parseRupeesToPaise,
  todayISO,
} from '../../lib/format';
import type { PaymentMode, PaymentRecord, Voucher } from '../../types/domain';
import { Dialog } from '../ui/Dialog';

interface RecordPaymentModalProps {
  voucher: Voucher | null;
  onClose: () => void;
  onRecord: (voucherId: string, payment: PaymentRecord) => void;
}

export function RecordPaymentModal({ voucher, onClose, onRecord }: RecordPaymentModalProps) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [mode, setMode] = useState<PaymentMode>('upi');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  const balancePaise = voucher ? getBalancePaise(voucher) : 0;

  useEffect(() => {
    if (!voucher) return;
    setAmount(paiseToRupeeInput(getBalancePaise(voucher)));
    setDate(todayISO());
    setMode('upi');
    setReference('');
    setNote('');
  }, [voucher]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!voucher) return;
    const paise = parseRupeesToPaise(amount);
    if (paise <= 0) return;
    onRecord(voucher.id, {
      id: createId('pay'),
      date,
      amountPaise: paise,
      mode,
      reference: reference.trim(),
      note: note.trim(),
    });
    onClose();
  }

  return (
    <Dialog
      open={Boolean(voucher)}
      onClose={onClose}
      title={voucher?.type === 'sale' ? 'Record Payment Received' : 'Record Payment Made'}
      subtitle={voucher ? `${voucher.voucherNumber} · ${voucher.partySnapshot.name}` : undefined}
    >
      {voucher && (
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-brand-50 border border-brand-200 px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-medium text-brand-900">Balance Due</span>
            <span className="text-lg font-bold tabular-nums text-brand-800">
              {formatINR(balancePaise)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pay-amt" className="block text-sm font-medium text-slate-700 mb-1">
                Amount (₹) <span className="text-red-600">*</span>
              </label>
              <input
                id="pay-amt"
                autoFocus
                required
                type="number"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="pay-date" className="block text-sm font-medium text-slate-700 mb-1">
                Payment Date
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pay-mode" className="block text-sm font-medium text-slate-700 mb-1">
              Payment Mode
            </label>
            <select
              id="pay-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as PaymentMode)}
              className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pay-ref" className="block text-sm font-medium text-slate-700 mb-1">
              Reference / UTR / Cheque No. (optional)
            </label>
            <input
              id="pay-ref"
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. UTR 4129881092"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div>
            <label htmlFor="pay-note" className="block text-sm font-medium text-slate-700 mb-1">
              Note (optional)
            </label>
            <input
              id="pay-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold cursor-pointer"
            >
              Save Payment
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
