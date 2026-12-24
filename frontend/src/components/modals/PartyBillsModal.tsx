import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Printer, RefreshCw } from 'lucide-react';
import { tallyApi, type TallyVoucherDTO } from '../../lib/api';
import { addDaysISO, formatDateIN, formatINR, todayISO } from '../../lib/format';
import type { InvoiceTemplateStyle, Party } from '../../types/domain';
import { Badge } from '../ui/Badge';
import { Dialog } from '../ui/Dialog';

interface PartyBillsModalProps {
  party: Party | null;
  onClose: () => void;
  defaultTemplateStyle: InvoiceTemplateStyle;
  onPreviewTallyVoucher: (v: TallyVoucherDTO) => void;
  onExportBatchPdfs: (
    bills: TallyVoucherDTO[],
    label: string,
    templateStyle: InvoiceTemplateStyle,
  ) => Promise<void>;
}

function getCurrentFyStart(): string {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}-04-01`;
}

export function PartyBillsModal({
  party,
  onClose,
  defaultTemplateStyle,
  onPreviewTallyVoucher,
  onExportBatchPdfs,
}: PartyBillsModalProps) {
  const [fromDate, setFromDate] = useState(() => addDaysISO(todayISO(), -30));
  const [toDate, setToDate] = useState(() => todayISO());
  const [bills, setBills] = useState<TallyVoucherDTO[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [templateStyle, setTemplateStyle] = useState<InvoiceTemplateStyle>(defaultTemplateStyle);
  const [error, setError] = useState<string | null>(null);

  const billKey = (v: TallyVoucherDTO) => `${v.date}|${v.type}|${v.voucherNumber}`;

  const fetchBills = useCallback(
    async (targetParty: Party, from: string, to: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await tallyApi.getVouchers(from, to);
        const partyLower = targetParty.name.trim().toLowerCase();
        const matches = res.vouchers
          .filter((v) => v.partyName.trim().toLowerCase() === partyLower)
          .sort((a, b) => b.date.localeCompare(a.date) || b.voucherNumber.localeCompare(a.voucherNumber));
        setBills(matches);
        setSelectedKeys(new Set(matches.map(billKey)));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not fetch bills from Tally.');
        setBills([]);
        setSelectedKeys(new Set());
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!party) return;
    setTemplateStyle(defaultTemplateStyle);
    const from = addDaysISO(todayISO(), -30);
    const to = todayISO();
    setFromDate(from);
    setToDate(to);
    void fetchBills(party, from, to);
  }, [party, defaultTemplateStyle, fetchBills]);

  const selectedBills = useMemo(
    () => bills.filter((b) => selectedKeys.has(billKey(b))),
    [bills, selectedKeys],
  );

  const selectedTotalPaise = useMemo(
    () => selectedBills.reduce((sum, b) => sum + b.amountPaise, 0),
    [selectedBills],
  );

  function toggleOne(v: TallyVoucherDTO) {
    const key = billKey(v);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function applyQuickRange(kind: 'month' | 'prev_month' | '90d' | 'fy') {
    if (!party) return;
    const now = new Date();
    let f = fromDate;
    let t = todayISO();
    if (kind === 'month') {
      f = `${t.slice(0, 7)}-01`;
    } else if (kind === 'prev_month') {
      const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const pmEnd = new Date(now.getFullYear(), now.getMonth(), 0);
      f = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}-01`;
      t = `${pmEnd.getFullYear()}-${String(pmEnd.getMonth() + 1).padStart(2, '0')}-${String(pmEnd.getDate()).padStart(2, '0')}`;
    } else if (kind === '90d') {
      f = addDaysISO(t, -90);
    } else {
      f = getCurrentFyStart();
    }
    setFromDate(f);
    setToDate(t);
    void fetchBills(party, f, t);
  }

  async function handleExportSelected() {
    if (!party || selectedBills.length === 0) return;
    setExporting(true);
    try {
      const safeName = party.name.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 28);
      await onExportBatchPdfs(selectedBills, `${safeName}_${fromDate}_to_${toDate}`, templateStyle);
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog
      open={Boolean(party)}
      onClose={onClose}
      title={party ? `Ledger Bills — ${party.name}` : 'Ledger Bills'}
      subtitle="Pick any timeframe, select bills, and download them all as a single PDF ZIP archive."
      wide
    >
      {party && (
        <div className="p-5 space-y-4">
          {/* Date range + Quick presets */}
          <div className="flex flex-wrap items-end justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label htmlFor="pb-from" className="block text-xs font-semibold text-slate-600 mb-1">
                  From
                </label>
                <input
                  id="pb-from"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
                />
              </div>
              <div>
                <label htmlFor="pb-to" className="block text-xs font-semibold text-slate-600 mb-1">
                  To
                </label>
                <input
                  id="pb-to"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
                />
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchBills(party, fromDate, toDate)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Load Bills
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'month', label: 'This Month' },
                  { id: 'prev_month', label: 'Last Month' },
                  { id: '90d', label: '90 Days' },
                  { id: 'fy', label: 'This FY' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyQuickRange(preset.id)}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Selection toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-sm">
              <button
                type="button"
                onClick={() => setSelectedKeys(new Set(bills.map(billKey)))}
                className="text-xs font-bold text-brand-700 hover:underline cursor-pointer"
              >
                Select All ({bills.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedKeys(new Set())}
                className="text-xs font-semibold text-slate-600 hover:underline cursor-pointer"
              >
                Clear
              </button>
              <span className="text-xs text-slate-600">
                Selected: <strong>{selectedBills.length}</strong> ·{' '}
                <strong className="tabular-nums">{formatINR(selectedTotalPaise)}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="PDF Template Style"
                value={templateStyle}
                onChange={(e) => setTemplateStyle(e.target.value as InvoiceTemplateStyle)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="classic">Classic Tally PDF</option>
                <option value="modern">Modern PDF</option>
              </select>
              <button
                type="button"
                disabled={exporting || selectedBills.length === 0}
                onClick={() => void handleExportSelected()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting
                  ? 'Building PDFs…'
                  : `Export ${selectedBills.length} Selected PDF${selectedBills.length === 1 ? '' : 's'} (ZIP)`}
              </button>
            </div>
          </div>

          {/* Bills table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[380px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      aria-label="Toggle select all"
                      checked={bills.length > 0 && selectedKeys.size === bills.length}
                      onChange={(e) =>
                        setSelectedKeys(e.target.checked ? new Set(bills.map(billKey)) : new Set())
                      }
                      className="w-4 h-4 accent-brand-600"
                    />
                  </th>
                  <th className="py-2.5 px-3 text-left">Voucher No.</th>
                  <th className="py-2.5 px-3 text-left">Date</th>
                  <th className="py-2.5 px-3 text-left">Type</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 px-3 text-right">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bills.map((b) => {
                  const k = billKey(b);
                  return (
                    <tr key={k} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedKeys.has(k)}
                          onChange={() => toggleOne(b)}
                          className="w-4 h-4 accent-brand-600"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-bold tabular-nums text-slate-900">
                        {b.voucherNumber}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                        {formatDateIN(b.date)}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge tone={b.type === 'sale' ? 'emerald' : 'amber'}>
                          {b.type === 'sale' ? 'Sale' : 'Purchase'}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums text-slate-900">
                        {formatINR(b.amountPaise)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onPreviewTallyVoucher(b)}
                          aria-label={`Preview ${b.voucherNumber}`}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {bills.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      {loading
                        ? 'Fetching bills from TallyPrime…'
                        : 'No bills found for this party in the selected timeframe.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Dialog>
  );
}
