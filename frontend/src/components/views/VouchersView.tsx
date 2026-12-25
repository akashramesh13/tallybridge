import { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { TallyVoucherDTO } from '../../lib/api';
import { exportVouchersCsv } from '../../lib/csv';
import { formatDateIN, formatINR } from '../../lib/format';
import type { Voucher } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface VouchersViewProps {
  vouchers: Voucher[];
  tallyVouchers: TallyVoucherDTO[];
  loadingTallyVouchers: boolean;
  loadingDetailKey: string | null;
  exportingMonthProgress: string | null;
  onExportMonthPdfs: (month: string) => void;
  onRefreshTallyVouchers: (daysBack: number) => void;
  onPreviewTallyVoucher: (v: TallyVoucherDTO) => void;
  onEditTallyVoucher: (v: TallyVoucherDTO) => void;
  onCancelTallyVoucher: (v: TallyVoucherDTO) => void;
  onDuplicateTallyVoucher: (v: TallyVoucherDTO) => void;
  onOpenPreview: (voucher: Voucher) => void;
  onEditLocalVoucher: (voucher: Voucher) => void;
  onDuplicate: (voucher: Voucher) => void;
  onDelete: (voucher: Voucher) => void;
}

export function VouchersView({
  vouchers,
  tallyVouchers,
  loadingTallyVouchers,
  loadingDetailKey,
  exportingMonthProgress,
  onExportMonthPdfs,
  onRefreshTallyVouchers,
  onPreviewTallyVoucher,
  onEditTallyVoucher,
  onCancelTallyVoucher,
  onDuplicateTallyVoucher,
  onOpenPreview,
  onEditLocalVoucher,
  onDuplicate,
  onDelete,
}: VouchersViewProps) {
  const [sourceTab, setSourceTab] = useState<'tally' | 'local'>('tally');
  const [daysBack, setDaysBack] = useState(30);
  const [exportMonth, setExportMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'sale' | 'purchase'>('all');

  const filteredLocal = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...vouchers]
      .filter((v) => {
        if (typeFilter !== 'all' && v.type !== typeFilter) return false;
        if (!q) return true;
        return `${v.voucherNumber} ${v.supplierInvoiceNumber ?? ''} ${v.partySnapshot.name} ${v.partySnapshot.gstin} ${v.patientDetails ?? ''} ${v.notes}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [vouchers, query, typeFilter]);

  const filteredTally = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...tallyVouchers]
      .filter((v) => {
        if (typeFilter !== 'all' && v.type !== typeFilter) return false;
        if (!q) return true;
        return `${v.voucherNumber} ${v.partyName} ${v.reference} ${v.narration}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.voucherNumber.localeCompare(a.voucherNumber));
  }, [tallyVouchers, query, typeFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Bills &amp; History
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Click any bill row to edit it, or print/download its PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sourceTab === 'tally' ? (
            <>
              <select
                aria-label="Date range"
                value={daysBack}
                onChange={(e) => {
                  const days = Number(e.target.value);
                  setDaysBack(days);
                  onRefreshTallyVouchers(days);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium"
              >
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>
              <button
                type="button"
                disabled={loadingTallyVouchers}
                onClick={() => onRefreshTallyVouchers(daysBack)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loadingTallyVouchers ? 'animate-spin' : ''}`} />
                {loadingTallyVouchers ? 'Loading…' : 'Refresh from Tally'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => exportVouchersCsv(filteredLocal)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export CSV (for CA)
            </button>
          )}
        </div>
      </div>

      {/* Source Tabs + Sales/Purchase Count + Month PDF Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setSourceTab('tally')}
              className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer transition-all ${
                sourceTab === 'tally' ? 'bg-white text-brand-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tally History ({tallyVouchers.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('local')}
              className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer transition-all ${
                sourceTab === 'local' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Created in TallyBridge ({vouchers.length})
            </button>
          </div>
          {sourceTab === 'tally' && (
            <div className="flex items-center gap-2 text-xs">
              <Badge tone="emerald">
                Sales: {tallyVouchers.filter((x) => x.type === 'sale').length}
              </Badge>
              <Badge tone="amber">
                Purchases: {tallyVouchers.filter((x) => x.type === 'purchase').length}
              </Badge>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 shadow-xs">
          <label htmlFor="export-month" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
            Month PDFs:
          </label>
          <input
            id="export-month"
            type="month"
            value={exportMonth}
            onChange={(e) => setExportMonth(e.target.value)}
            className="text-xs font-medium text-slate-800 border border-slate-300 rounded-lg px-2 py-1 bg-white"
          />
          <button
            type="button"
            disabled={Boolean(exportingMonthProgress)}
            onClick={() => onExportMonthPdfs(exportMonth)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingMonthProgress || 'Export All Bills as PDF (ZIP)'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <search className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice no, customer, hospital, ref…"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm bg-white"
          />
        </div>

        <select
          aria-label="Filter by voucher type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | 'sale' | 'purchase')}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white font-medium"
        >
          <option value="all">All Types</option>
          <option value="sale">Sales Only</option>
          <option value="purchase">Purchases Only</option>
        </select>
      </search>

      {sourceTab === 'tally' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="table-scroll-region">
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  <th className="py-3 px-4">Voucher No.</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Party</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTally.map((v) => {
                  const rowKey = `${v.date}|${v.voucherNumber}`;
                  const busy = loadingDetailKey === rowKey;
                  return (
                    <tr
                      key={`${rowKey}|${v.partyName}`}
                      onClick={() => onEditTallyVoucher(v)}
                      className="hover:bg-brand-50/50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-bold text-slate-900 tabular-nums">
                        {v.voucherNumber || '—'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 tabular-nums">
                        {formatDateIN(v.date)}
                      </td>
                      <td className="py-3 px-3">
                        <Badge tone={v.type === 'sale' ? 'emerald' : 'amber'}>
                          {v.type === 'sale' ? 'Sales' : 'Purchase'}
                        </Badge>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{v.partyName}</div>
                        {v.narration && (
                          <div className="text-xs text-slate-500 truncate max-w-[260px]">
                            {v.narration}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-bold tabular-nums text-slate-900">
                        {formatINR(v.amountPaise)}
                      </td>
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onEditTallyVoucher(v)}
                            title="Edit bill"
                            aria-label={`Edit ${v.voucherNumber}`}
                            className="p-2 rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700 cursor-pointer disabled:opacity-50"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onPreviewTallyVoucher(v)}
                            title="Print / PDF"
                            aria-label={`Print ${v.voucherNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            {busy ? 'Loading…' : 'PDF'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onDuplicateTallyVoucher(v)}
                            title="Duplicate into new invoice"
                            aria-label={`Duplicate ${v.voucherNumber}`}
                            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onCancelTallyVoucher(v)}
                            title="Cancel this bill in Tally"
                            aria-label={`Cancel ${v.voucherNumber} in Tally`}
                            className="p-2 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredTally.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      {loadingTallyVouchers
                        ? 'Fetching bill history from TallyPrime…'
                        : 'No Tally bills found in this date range. Try "Last 30 days" or click Refresh.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="table-scroll-region">
            <table className="w-full min-w-[700px] text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  <th className="py-3 px-4">Voucher No.</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Party</th>
                  <th className="py-3 px-3">Tally Sync</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLocal.map((v) => {
                  const syncState = v.tallySyncState ?? 'local';
                  return (
                    <tr
                      key={v.id}
                      onClick={() => onEditLocalVoucher(v)}
                      className="hover:bg-brand-50/50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 tabular-nums">{v.voucherNumber}</div>
                        <div className="text-[11px] font-semibold uppercase text-slate-500">
                          {v.type === 'sale' ? 'Sales' : 'Purchase'}
                          {v.supplierInvoiceNumber ? ` · Ref ${v.supplierInvoiceNumber}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 tabular-nums">{formatDateIN(v.date)}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{v.partySnapshot.name}</div>
                        {v.partySnapshot.gstin && (
                          <div className="text-xs text-slate-500">{v.partySnapshot.gstin}</div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <Badge
                          tone={
                            syncState === 'synced'
                              ? 'emerald'
                              : syncState === 'error'
                                ? 'red'
                                : syncState === 'queued'
                                  ? 'amber'
                                  : 'slate'
                          }
                        >
                          {syncState === 'synced'
                            ? 'Synced'
                            : syncState === 'queued'
                              ? 'Queued'
                              : syncState === 'error'
                                ? 'Sync Error'
                                : 'Local'}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-right font-bold tabular-nums text-slate-900">
                        {formatINR(v.totals.grandTotalPaise)}
                      </td>
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onEditLocalVoucher(v)}
                            title="Edit bill"
                            aria-label={`Edit ${v.voucherNumber}`}
                            className="p-2 rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPreview(v)}
                            title="Print / PDF"
                            aria-label={`Print ${v.voucherNumber}`}
                            className="p-2 rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicate(v)}
                            title="Duplicate"
                            aria-label={`Duplicate ${v.voucherNumber}`}
                            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(v)}
                            title="Delete"
                            aria-label={`Delete ${v.voucherNumber}`}
                            className="p-2 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredLocal.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No bills created inside TallyBridge yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
