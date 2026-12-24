import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CloudUpload,
  FilePlus2,
  Package,
  Pencil,
  Printer,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  Users,
} from 'lucide-react';
import type { TallyVoucherDTO } from '../../lib/api';
import {
  formatDateIN,
  formatINR,
  formatINRCompact,
  todayISO,
} from '../../lib/format';
import type { AppView, Product, Voucher } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface DashboardViewProps {
  vouchers: Voucher[];
  tallyVouchers: TallyVoucherDTO[];
  products: Product[];
  partyCount: number;
  tallyConnected: boolean;
  activeCompanyName: string | null;
  pendingSyncCount: number;
  lastBackupAt: string | null;
  retryingSync: boolean;
  onRetrySync: () => void;
  onNavigate: (view: AppView) => void;
  onOpenPreview: (voucher: Voucher) => void;
  onEditLocalVoucher: (voucher: Voucher) => void;
  onPreviewTallyVoucher: (voucher: TallyVoucherDTO) => void;
  onEditTallyVoucher: (voucher: TallyVoucherDTO) => void;
}

interface UnifiedBill {
  key: string;
  voucherNumber: string;
  date: string;
  type: 'sale' | 'purchase';
  partyName: string;
  amountPaise: number;
  source: 'tally' | 'local';
  localRef?: Voucher;
  tallyRef?: TallyVoucherDTO;
}

export function DashboardView({
  vouchers,
  tallyVouchers,
  products,
  partyCount,
  tallyConnected,
  activeCompanyName,
  pendingSyncCount,
  lastBackupAt,
  retryingSync,
  onRetrySync,
  onNavigate,
  onOpenPreview,
  onEditLocalVoucher,
  onPreviewTallyVoucher,
  onEditTallyVoucher,
}: DashboardViewProps) {
  const today = todayISO();

  // Merge real Tally bills with any local bills (deduplicated by voucherNumber + type)
  const unifiedBills: UnifiedBill[] = (() => {
    const byKey = new Map<string, UnifiedBill>();
    for (const tv of tallyVouchers) {
      const k = `${tv.type}|${tv.voucherNumber}`;
      byKey.set(k, {
        key: k,
        voucherNumber: tv.voucherNumber,
        date: tv.date,
        type: tv.type,
        partyName: tv.partyName,
        amountPaise: tv.amountPaise,
        source: 'tally',
        tallyRef: tv,
      });
    }
    for (const lv of vouchers) {
      const k = `${lv.type}|${lv.voucherNumber}`;
      byKey.set(k, {
        key: k,
        voucherNumber: lv.voucherNumber,
        date: lv.date,
        type: lv.type,
        partyName: lv.partySnapshot.name,
        amountPaise: lv.totals.grandTotalPaise,
        source: 'local',
        localRef: lv,
      });
    }
    return Array.from(byKey.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || b.voucherNumber.localeCompare(a.voucherNumber),
    );
  })();

  const todaySales = unifiedBills
    .filter((v) => v.type === 'sale' && v.date === today)
    .reduce((sum, v) => sum + v.amountPaise, 0);

  const todayPurchases = unifiedBills
    .filter((v) => v.type === 'purchase' && v.date === today)
    .reduce((sum, v) => sum + v.amountPaise, 0);

  const todaySalesCount = unifiedBills.filter((v) => v.type === 'sale' && v.date === today).length;
  const todayPurchaseCount = unifiedBills.filter((v) => v.type === 'purchase' && v.date === today).length;

  const lowStockProducts = products.filter((p) => !p.isService && p.stockQty <= p.lowStockAlert);
  const recentBills = unifiedBills.slice(0, 10);

  return (
    <div className="space-y-6">
      {/* Live Tally Banner */}
      <section
        className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 ${
          tallyConnected
            ? 'bg-emerald-50 border-emerald-200'
            : 'bg-amber-50 border-amber-200'
        }`}
      >
        <div className="flex items-start gap-3">
          <span
            className={`mt-1 w-3.5 h-3.5 rounded-full shrink-0 ring-4 ${
              tallyConnected ? 'bg-emerald-500 ring-emerald-200' : 'bg-red-500 ring-red-200'
            }`}
          />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              {tallyConnected
                ? `Connected to Tally${activeCompanyName ? ` — ${activeCompanyName}` : ''}`
                : 'Tally Offline — Local Cache Mode'}
            </h2>
            <p className="text-sm text-slate-700 mt-0.5">
              {tallyConnected
                ? 'Synced live with TallyPrime. Click any bill below to edit, print, or download PDF.'
                : 'Bills wait safely in the Pending Sync Queue until TallyPrime opens.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {pendingSyncCount > 0 && (
            <button
              type="button"
              disabled={retryingSync}
              onClick={onRetrySync}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${retryingSync ? 'animate-spin' : ''}`} />
              Sync {pendingSyncCount} Pending
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="text-sm font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-4 cursor-pointer"
          >
            Settings
          </button>
        </div>
      </section>

      {/* Quick Actions */}
      <section aria-label="Quick actions" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('new-sale')}
          className="rounded-2xl bg-brand-600 hover:bg-brand-700 text-white p-5 text-left shadow-sm transition-all cursor-pointer flex flex-col justify-between min-h-[118px]"
        >
          <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
            <FilePlus2 className="w-5 h-5" />
          </div>
          <div className="mt-3">
            <div className="font-display font-bold text-base">New Sales Invoice</div>
            <div className="text-xs text-brand-100 mt-0.5">Bill a customer · Alt+S</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('new-purchase')}
          className="rounded-2xl bg-white hover:border-amber-400 border border-slate-200 p-5 text-left shadow-xs transition-all cursor-pointer flex flex-col justify-between min-h-[118px]"
        >
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <div className="mt-3">
            <div className="font-display font-bold text-base text-slate-900">New Purchase Entry</div>
            <div className="text-xs text-slate-500 mt-0.5">Add supplier bill · Alt+P</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('parties')}
          className="rounded-2xl bg-white hover:border-brand-400 border border-slate-200 p-5 text-left shadow-xs transition-all cursor-pointer flex flex-col justify-between min-h-[118px]"
        >
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div className="mt-3">
            <div className="font-display font-bold text-base text-slate-900">Customers / Suppliers</div>
            <div className="text-xs text-slate-500 mt-0.5">{partyCount} synced ledgers</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="rounded-2xl bg-white hover:border-brand-400 border border-slate-200 p-5 text-left shadow-xs transition-all cursor-pointer flex flex-col justify-between min-h-[118px]"
        >
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
            <Package className="w-5 h-5" />
          </div>
          <div className="mt-3">
            <div className="font-display font-bold text-base text-slate-900">Products / Stock</div>
            <div className="text-xs text-slate-500 mt-0.5">{products.length} catalog items</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('backups')}
          className="rounded-2xl bg-white hover:border-brand-400 border border-slate-200 p-5 text-left shadow-xs transition-all cursor-pointer flex flex-col justify-between min-h-[118px]"
        >
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <CloudUpload className="w-5 h-5" />
          </div>
          <div className="mt-3">
            <div className="font-display font-bold text-base text-slate-900">Backups</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {lastBackupAt ? `Last: ${formatDateIN(lastBackupAt.slice(0, 10))}` : 'Tally XML / Drive zip'}
            </div>
          </div>
        </button>
      </section>

      {/* Today's KPI Cards (Live from Tally) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Today&apos;s Sales</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-display text-2xl font-extrabold text-slate-900 tabular-nums mt-2">
            {formatINRCompact(todaySales)}
          </div>
          <div className="text-xs text-slate-500 mt-1">{todaySalesCount} bill(s) today</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Today&apos;s Purchases</span>
            <ArrowDownLeft className="w-4 h-4 text-amber-600" />
          </div>
          <div className="font-display text-2xl font-extrabold text-slate-900 tabular-nums mt-2">
            {formatINRCompact(todayPurchases)}
          </div>
          <div className="text-xs text-slate-500 mt-1">{todayPurchaseCount} bill(s) today</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Synced Bills</span>
            <ReceiptText className="w-4 h-4 text-sky-600" />
          </div>
          <div className="font-display text-2xl font-extrabold text-slate-900 tabular-nums mt-2">
            {unifiedBills.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">From TallyPrime + TallyBridge</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Pending Sync Queue</span>
            <RefreshCw className={`w-4 h-4 ${pendingSyncCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`} />
          </div>
          <div className="font-display text-2xl font-extrabold text-slate-900 tabular-nums mt-2">
            {pendingSyncCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {pendingSyncCount === 0 ? 'Everything up to date' : 'Waiting to sync to Tally'}
          </div>
        </div>
      </section>

      {/* Recent Bills (Live from Tally — clickable to edit!) + Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Recent Bills</h2>
              <p className="text-xs text-slate-500">Click any row to edit it</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('vouchers')}
              className="text-sm font-semibold text-brand-700 hover:text-brand-800 cursor-pointer"
            >
              View all →
            </button>
          </div>
          <div className="table-scroll-region">
            <table className="w-full min-w-[540px] text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 px-4">Voucher</th>
                  <th className="py-2.5 px-3">Party</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentBills.map((b) => (
                  <tr
                    key={b.key}
                    onClick={() => {
                      if (b.localRef) onEditLocalVoucher(b.localRef);
                      else if (b.tallyRef) onEditTallyVoucher(b.tallyRef);
                    }}
                    className="hover:bg-brand-50/50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 tabular-nums">{b.voucherNumber}</div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <Badge tone={b.type === 'sale' ? 'emerald' : 'amber'}>
                          {b.type === 'sale' ? 'Sale' : 'Purchase'}
                        </Badge>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800 truncate max-w-[220px]">
                      {b.partyName}
                    </td>
                    <td className="py-3 px-3 text-slate-600 tabular-nums">
                      {formatDateIN(b.date)}
                    </td>
                    <td className="py-3 px-4 text-right font-bold tabular-nums text-slate-900">
                      {formatINR(b.amountPaise)}
                    </td>
                    <td
                      className="py-3 px-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (b.localRef) onEditLocalVoucher(b.localRef);
                            else if (b.tallyRef) onEditTallyVoucher(b.tallyRef);
                          }}
                          aria-label={`Edit ${b.voucherNumber}`}
                          title="Edit bill"
                          className="p-2 rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (b.localRef) onOpenPreview(b.localRef);
                            else if (b.tallyRef) onPreviewTallyVoucher(b.tallyRef);
                          }}
                          aria-label={`Preview and print ${b.voucherNumber}`}
                          title="Print / PDF"
                          className="p-2 rounded-lg text-slate-600 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {recentBills.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No bills synced yet. Check that TallyPrime is open or create your first invoice above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Low Stock Alerts
            </h2>
            <span className="text-xs font-semibold text-slate-500">{lowStockProducts.length}</span>
          </div>
          <div className="p-4 space-y-2.5">
            {lowStockProducts.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                All products are well stocked.
              </p>
            ) : (
              lowStockProducts.slice(0, 6).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-amber-50/70 border border-amber-200 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{p.name}</div>
                    <div className="text-xs text-slate-600">
                      Alert below {p.lowStockAlert} {p.unit}
                    </div>
                  </div>
                  <Badge tone="red">
                    {p.stockQty} {p.unit}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
