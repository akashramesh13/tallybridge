import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { tallyApi, type TallyVoucherDTO } from '../../lib/api';
import { formatINR, formatINRCompact } from '../../lib/format';
import type { Product } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface ReportsViewProps {
  products: Product[];
  tallyConnected: boolean;
  onUpdateProductHsn: (product: Product, hsn: string) => Promise<void> | void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ReportsView({
  products,
  tallyConnected,
  onUpdateProductHsn,
  onNotify,
}: ReportsViewProps) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [bills, setBills] = useState<TallyVoucherDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [hsnDrafts, setHsnDrafts] = useState<Record<string, string>>({});
  const [savingHsnId, setSavingHsnId] = useState<string | null>(null);
  const [hsnVisibleLimit, setHsnVisibleLimit] = useState(30);

  async function loadMonth(targetMonth: string) {
    setLoading(true);
    try {
      const [yStr, mStr] = targetMonth.split('-');
      const year = Number(yStr);
      const mon = Number(mStr);
      const fromDate = `${targetMonth}-01`;
      const lastDay = new Date(year, mon, 0).getDate();
      const toDate = `${targetMonth}-${String(lastDay).padStart(2, '0')}`;

      const res = await tallyApi.getVouchers(fromDate, toDate, true);
      const monthBills = res.vouchers.filter((v) => v.date.startsWith(targetMonth));
      setBills(monthBills);
      setLoadedMonth(targetMonth);
      onNotify('success', `Loaded ${monthBills.length} bill(s) for ${targetMonth}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load report from Tally.');
    } finally {
      setLoading(false);
    }
  }

  const summary = useMemo(() => {
    const salesBills = bills.filter((b) => b.type === 'sale');
    const purchaseBills = bills.filter((b) => b.type === 'purchase');
    const totalSalesPaise = salesBills.reduce((s, b) => s + b.amountPaise, 0);
    const totalPurchasePaise = purchaseBills.reduce((s, b) => s + b.amountPaise, 0);

    const byParty = new Map<string, { party: string; count: number; totalPaise: number; type: 'sale' | 'purchase' }>();
    for (const b of salesBills) {
      const key = b.partyName.trim().toLowerCase();
      const cur = byParty.get(key) ?? { party: b.partyName, count: 0, totalPaise: 0, type: 'sale' as const };
      cur.count += 1;
      cur.totalPaise += b.amountPaise;
      byParty.set(key, cur);
    }
    const topParties = Array.from(byParty.values()).sort((a, b) => b.totalPaise - a.totalPaise);

    return {
      salesCount: salesBills.length,
      purchaseCount: purchaseBills.length,
      totalSalesPaise,
      totalPurchasePaise,
      topParties,
    };
  }, [bills]);

  const missingHsnProducts = useMemo(
    () => products.filter((p) => !p.isService && !p.hsn.trim()),
    [products],
  );

  function exportMonthlyCsv() {
    const headers = ['Date', 'Type', 'Voucher No', 'Party Name', 'Reference', 'Amount (INR)', 'Narration'];
    const rows = bills.map((b) => [
      b.date,
      b.type.toUpperCase(),
      b.voucherNumber,
      b.partyName,
      b.reference || '',
      (b.amountPaise / 100).toFixed(2),
      b.narration || '',
    ]);
    const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Monthly_Summary_${loadedMonth || month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', `Downloaded Monthly_Summary_${loadedMonth || month}.csv for your CA.`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Monthly Summary &amp; CA Report
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            One-click monthly sales &amp; purchase totals, party breakdown, Excel CSV for your CA, and missing-HSN check.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Report month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
          />
          <button
            type="button"
            disabled={!tallyConnected || loading}
            onClick={() => void loadMonth(month)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Loading…' : 'Load Month'}
          </button>
          <button
            type="button"
            disabled={bills.length === 0}
            onClick={exportMonthlyCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Total Sales ({loadedMonth || month})
          </div>
          <div className="font-display text-2xl font-extrabold text-brand-700 tabular-nums mt-2">
            {formatINRCompact(summary.totalSalesPaise)}
          </div>
          <div className="text-xs text-slate-500 mt-1">{summary.salesCount} sales invoice(s)</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Total Purchases ({loadedMonth || month})
          </div>
          <div className="font-display text-2xl font-extrabold text-slate-900 tabular-nums mt-2">
            {formatINRCompact(summary.totalPurchasePaise)}
          </div>
          <div className="text-xs text-slate-500 mt-1">{summary.purchaseCount} purchase bill(s)</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            Items Missing HSN Code
          </div>
          <div className="font-display text-2xl font-extrabold text-amber-700 tabular-nums mt-2">
            {missingHsnProducts.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Out of {products.length} catalog items</div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-brand-700" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Sales by Customer / Hospital
            </h2>
          </div>
          <div className="table-scroll-region max-h-[380px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 text-left">Party Name</th>
                  <th className="py-2.5 px-3 text-right">Bills</th>
                  <th className="py-2.5 px-4 text-right">Total Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.topParties.map((row) => (
                  <tr key={row.party} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{row.party}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">{row.count}</td>
                    <td className="py-2.5 px-4 text-right font-bold tabular-nums text-slate-900">
                      {formatINR(row.totalPaise)}
                    </td>
                  </tr>
                ))}
                {summary.topParties.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-slate-500">
                      {loadedMonth
                        ? `No sales bills found in ${loadedMonth}.`
                        : 'Click "Load Month" above to pull totals from TallyPrime.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900">
              Missing HSN Audit
            </h2>
            <Badge tone={missingHsnProducts.length > 0 ? 'amber' : 'emerald'}>
              {missingHsnProducts.length}
            </Badge>
          </div>
          <div className="p-4 max-h-[380px] overflow-y-auto space-y-2">
            {missingHsnProducts.slice(0, hsnVisibleLimit).map((p) => {
              const draft = hsnDrafts[p.id] ?? '';
              const isSaving = savingHsnId === p.id;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-800 truncate flex-1" title={p.name}>
                    {p.name}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      aria-label={`HSN code for ${p.name}`}
                      value={draft}
                      onChange={(e) =>
                        setHsnDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && draft.trim()) {
                          e.preventDefault();
                          setSavingHsnId(p.id);
                          void Promise.resolve(onUpdateProductHsn(p, draft.trim())).finally(() => {
                            setSavingHsnId(null);
                            setHsnDrafts((prev) => {
                              const next = { ...prev };
                              delete next[p.id];
                              return next;
                            });
                          });
                        }
                      }}
                      placeholder="Add HSN"
                      className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={!draft.trim() || isSaving}
                      onClick={() => {
                        setSavingHsnId(p.id);
                        void Promise.resolve(onUpdateProductHsn(p, draft.trim())).finally(() => {
                          setSavingHsnId(null);
                          setHsnDrafts((prev) => {
                            const next = { ...prev };
                            delete next[p.id];
                            return next;
                          });
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                    >
                      {isSaving ? '…' : 'Save'}
                    </button>
                  </div>
                </div>
              );
            })}
            {missingHsnProducts.length === 0 && (
              <p className="text-sm text-slate-500 py-6 text-center">
                All products have HSN codes filled in.
              </p>
            )}
            {missingHsnProducts.length > hsnVisibleLimit && (
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setHsnVisibleLimit((n) => n + 30)}
                  className="text-xs font-bold text-brand-700 hover:underline cursor-pointer"
                >
                  Show more ({missingHsnProducts.length - hsnVisibleLimit} remaining)
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
