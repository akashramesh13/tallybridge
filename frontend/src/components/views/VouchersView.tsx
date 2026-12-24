import { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  IndianRupee,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { exportVouchersCsv } from '../../lib/csv';
import {
  formatDateIN,
  formatINR,
  getBalancePaise,
  getPaymentStatus,
} from '../../lib/format';
import type { Voucher } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface VouchersViewProps {
  vouchers: Voucher[];
  onOpenPreview: (voucher: Voucher) => void;
  onDuplicate: (voucher: Voucher) => void;
  onRecordPayment: (voucher: Voucher) => void;
  onDelete: (voucher: Voucher) => void;
}

export function VouchersView({
  vouchers,
  onOpenPreview,
  onDuplicate,
  onRecordPayment,
  onDelete,
}: VouchersViewProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'sale' | 'purchase'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partial' | 'unpaid'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...vouchers]
      .filter((v) => {
        if (typeFilter !== 'all' && v.type !== typeFilter) return false;
        if (statusFilter !== 'all' && getPaymentStatus(v) !== statusFilter) return false;
        if (!q) return true;
        return `${v.voucherNumber} ${v.supplierInvoiceNumber ?? ''} ${v.partySnapshot.name} ${v.partySnapshot.gstin} ${v.notes}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [vouchers, query, typeFilter, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Recent Invoices &amp; Purchases
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Search, re-print PDFs, duplicate repeat orders, or record payments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => exportVouchersCsv(filtered)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Export CSV (for CA)
        </button>
      </div>

      {/* Filters */}
      <search className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice no, customer, GSTIN, notes…"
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

        <select
          aria-label="Filter by payment status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'paid' | 'partial' | 'unpaid')}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white font-medium"
        >
          <option value="all">All Statuses</option>
          <option value="paid">Paid</option>
          <option value="partial">Partial</option>
          <option value="unpaid">Unpaid</option>
        </select>
      </search>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="table-scroll-region">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="py-3 px-4">Voucher No.</th>
                <th className="py-3 px-3">Date</th>
                <th className="py-3 px-3">Party</th>
                <th className="py-3 px-3">Payment</th>
                <th className="py-3 px-3">Tally Sync</th>
                <th className="py-3 px-3 text-right">Total</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((v) => {
                const status = getPaymentStatus(v);
                const balance = getBalancePaise(v);
                const syncState = v.tallySyncState ?? 'local';
                return (
                  <tr key={v.id} className="hover:bg-slate-50/70">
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
                      <div className="text-xs text-slate-500">
                        {v.partySnapshot.gstin || 'B2C Unregistered'}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <Badge
                        tone={status === 'paid' ? 'emerald' : status === 'partial' ? 'amber' : 'red'}
                      >
                        {status}
                      </Badge>
                      {balance > 0 && (
                        <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          Due: {formatINR(balance)}
                        </div>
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
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        {balance > 0 && (
                          <button
                            type="button"
                            onClick={() => onRecordPayment(v)}
                            title="Record payment"
                            aria-label={`Record payment for ${v.voucherNumber}`}
                            className="p-2 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                          >
                            <IndianRupee className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenPreview(v)}
                          title="Preview / Print / PDF"
                          aria-label={`Print ${v.voucherNumber}`}
                          className="p-2 rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicate(v)}
                          title="Duplicate for re-billing"
                          aria-label={`Duplicate ${v.voucherNumber}`}
                          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(v)}
                          title="Delete voucher"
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
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No matching vouchers found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
