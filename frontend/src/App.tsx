import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudUpload,
  FilePlus2,
  LayoutDashboard,
  Package,
  ReceiptText,
  RefreshCw,
  Settings,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { getStateByCode } from './data/indianStates';
import {
  tallyApi,
  type BackendSettings,
  type CloudProviderStatus,
  type SyncQueueItem,
  type TallyCompanyInfo,
} from './lib/api';
import { createId, todayISO } from './lib/format';
import { clearAppState, loadAppState, saveAppState } from './lib/storage';
import type {
  AppState,
  AppView,
  BusinessProfile,
  Party,
  PartyRole,
  PaymentRecord,
  Product,
  UnitOfMeasure,
  Voucher,
  VoucherType,
} from './types/domain';
import { InvoiceComposer } from './components/invoice/InvoiceComposer';
import { InvoicePreviewModal } from './components/modals/InvoicePreviewModal';
import { PartyModal } from './components/modals/PartyModal';
import { ProductModal } from './components/modals/ProductModal';
import { RecordPaymentModal } from './components/modals/RecordPaymentModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { ToastStack, type ToastMessage } from './components/ui/Toast';
import { BackupsView } from './components/views/BackupsView';
import { DashboardView } from './components/views/DashboardView';
import { PartiesView } from './components/views/PartiesView';
import { ProductsView } from './components/views/ProductsView';
import { SettingsView } from './components/views/SettingsView';
import { VouchersView } from './components/views/VouchersView';

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-sale', label: 'New Invoice', icon: FilePlus2 },
  { id: 'new-purchase', label: 'Add Purchase', icon: ShoppingCart },
  { id: 'vouchers', label: 'Bills & History', icon: ReceiptText },
  { id: 'parties', label: 'Customers / Suppliers', icon: Users },
  { id: 'products', label: 'Products / Stock', icon: Package },
  { id: 'backups', label: 'Backups', icon: CloudUpload },
  { id: 'settings', label: 'Settings & Tally', icon: Settings },
];

const KNOWN_UNITS = new Set<string>([
  'pcs', 'box', 'kg', 'gm', 'ltr', 'mtr', 'pkt', 'set', 'dozen', 'hrs', 'srv',
]);

function mapTallyUnit(raw: string): UnitOfMeasure {
  const lower = raw.trim().toLowerCase();
  if (lower === 'nos' || lower === 'no' || lower === 'number') return 'pcs';
  if (KNOWN_UNITS.has(lower)) return lower as UnitOfMeasure;
  return 'pcs';
}

export default function App() {
  const [appState, setAppState] = useState<AppState>(() => loadAppState());
  const [activeView, setActiveView] = useState<AppView>('dashboard');

  // Live backend / Tally status
  const [tallyConnected, setTallyConnected] = useState(false);
  const [backendReachable, setBackendReachable] = useState(true);
  const [activeCompanyName, setActiveCompanyName] = useState<string | null>(null);
  const [companies, setCompanies] = useState<TallyCompanyInfo[]>([]);
  const [backendSettings, setBackendSettings] = useState<BackendSettings | null>(null);
  const autoSyncedRef = useRef(false);
  const [cloudProviders, setCloudProviders] = useState<CloudProviderStatus | null>(null);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [syncingFromTally, setSyncingFromTally] = useState(false);

  // Composer helpers
  const [composerPartyId, setComposerPartyId] = useState<string | null>(null);
  const [duplicateDraft, setDuplicateDraft] = useState<Voucher | null>(null);
  const [lastCreatedPartyId, setLastCreatedPartyId] = useState<string | null>(null);
  const [lastCreatedProduct, setLastCreatedProduct] = useState<{ product: Product; lineId: string } | null>(null);

  // Modals
  const [partyModal, setPartyModal] = useState<{
    open: boolean;
    role: PartyRole;
    initialName: string;
    editing: Party | null;
    autoSelectInComposer: boolean;
  }>({ open: false, role: 'customer', initialName: '', editing: null, autoSelectInComposer: false });

  const [productModal, setProductModal] = useState<{
    open: boolean;
    initialName: string;
    editing: Product | null;
    targetLineId: string | null;
  }>({ open: false, initialName: '', editing: null, targetLineId: null });

  const [previewVoucher, setPreviewVoucher] = useState<Voucher | null>(null);
  const [paymentVoucher, setPaymentVoucher] = useState<Voucher | null>(null);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    onConfirm: () => void;
  }>({ open: false, title: '', description: '', onConfirm: () => undefined });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = createId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4800);
  }, []);

  // Persist local state
  useEffect(() => {
    saveAppState(appState);
  }, [appState]);

  // Apply comfortable large text toggle
  useEffect(() => {
    document.documentElement.dataset.largeText = appState.business.largeText ? 'true' : 'false';
  }, [appState.business.largeText]);

  const syncMastersFromTally = useCallback(async () => {
    try {
      const [ledgersRes, stockRes, vchRes] = await Promise.all([
        tallyApi.getLedgers(),
        tallyApi.getStockItems(),
        tallyApi.getVouchers(),
      ]);

      setAppState((prev) => {
        const partyByName = new Map(prev.parties.map((p) => [p.name.toLowerCase(), p]));
        for (const l of ledgersRes.ledgers) {
          if (l.role !== 'customer' && l.role !== 'supplier') continue;
          const existing = partyByName.get(l.name.toLowerCase());
          const stateCode =
            l.gstin.length >= 2 && getStateByCode(l.gstin.slice(0, 2))
              ? l.gstin.slice(0, 2)
              : l.stateName.toLowerCase().includes('tamil')
                ? '33'
                : prev.business.stateCode;
          partyByName.set(l.name.toLowerCase(), {
            id: existing?.id ?? createId('pty'),
            name: l.name,
            role: l.role,
            gstin: l.gstin,
            pan: l.pan,
            phone: l.phone,
            email: l.email,
            address: l.address,
            city: existing?.city ?? '',
            pincode: l.pincode,
            stateCode,
            openingBalancePaise: l.closingBalancePaise,
            notes: existing?.notes ?? '',
            source: 'tally',
            createdAt: existing?.createdAt ?? new Date().toISOString(),
          });
        }

        const prodByName = new Map(prev.products.map((p) => [p.name.toLowerCase(), p]));
        for (const item of stockRes.stockItems) {
          const existing = prodByName.get(item.name.toLowerCase());
          prodByName.set(item.name.toLowerCase(), {
            id: existing?.id ?? createId('prd'),
            name: item.name,
            sku: existing?.sku ?? '',
            group: item.group || 'Primary',
            hsn: item.hsn || existing?.hsn || '',
            unit: mapTallyUnit(item.unit),
            salePricePaise: existing?.salePricePaise || item.ratePaise,
            purchasePricePaise: item.ratePaise || existing?.purchasePricePaise || 0,
            gstRate: existing?.gstRate ?? 5,
            taxTreatment: existing?.taxTreatment ?? 'taxable',
            stockQty: item.stockQty,
            lowStockAlert: existing?.lowStockAlert ?? 5,
            isService: false,
            description: existing?.description ?? '',
            source: 'tally',
            createdAt: existing?.createdAt ?? new Date().toISOString(),
          });
        }

        const nextSale = vchRes.nextSale;
        return {
          ...prev,
          parties: Array.from(partyByName.values()),
          products: Array.from(prodByName.values()),
          business: {
            ...prev.business,
            ...(nextSale && nextSale.nextSeq > 1
              ? {
                  invoicePrefix: nextSale.prefix,
                  invoiceSuffix: nextSale.suffix,
                  nextInvoiceSeq: nextSale.nextSeq,
                }
              : {}),
          },
        };
      });

      const partyCount = ledgersRes.ledgers.filter(
        (l) => l.role === 'customer' || l.role === 'supplier',
      ).length;
      notify(
        'success',
        `Synced ${partyCount} parties, ${stockRes.stockItems.length} stock items · Next invoice: ${vchRes.nextSale.nextNumber}`,
      );
    } catch {
      // Non-fatal: manual Pull buttons remain available.
    }
  }, [notify]);

  const refreshBackendStatus = useCallback(async (silent = true) => {
    if (!silent) setCheckingStatus(true);
    try {
      const [statusRes, queueRes] = await Promise.all([
        tallyApi.getStatus(),
        tallyApi.getSyncQueue(),
      ]);
      setBackendReachable(true);
      setTallyConnected(statusRes.connected);
      setCompanies(statusRes.companies);
      setActiveCompanyName(statusRes.activeCompany?.name ?? null);
      setBackendSettings(statusRes.settings);
      setCloudProviders(statusRes.cloudProviders);
      setSyncQueue(queueRes.queue);

      if (statusRes.connected && !autoSyncedRef.current) {
        autoSyncedRef.current = true;
        void syncMastersFromTally();
      }
      if (!silent) {
        notify(
          statusRes.connected ? 'success' : 'info',
          statusRes.connected
            ? `Connected to Tally${statusRes.activeCompany ? ` (${statusRes.activeCompany.name})` : ''}.`
            : 'Tally is currently offline on port 9000. Local Cache Mode active.',
        );
      }
    } catch {
      setBackendReachable(false);
      setTallyConnected(false);
      if (!silent) {
        notify('info', 'Local backend proxy (port 3001) is not running. Working safely in browser-only mode.');
      }
    } finally {
      if (!silent) setCheckingStatus(false);
    }
  }, [notify, syncMastersFromTally]);

  useEffect(() => {
    void refreshBackendStatus(true);
    const interval = setInterval(() => void refreshBackendStatus(true), 20000);
    return () => clearInterval(interval);
  }, [refreshBackendStatus]);

  // Global keyboard shortcuts (Alt+S new sale, Alt+P new purchase, Alt+D dashboard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        setActiveView('new-sale');
      } else if (key === 'p') {
        e.preventDefault();
        setActiveView('new-purchase');
      } else if (key === 'd') {
        e.preventDefault();
        setActiveView('dashboard');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Sync handlers
  async function handleRetrySync() {
    setRetryingSync(true);
    try {
      const res = await tallyApi.retrySyncQueue();
      setSyncQueue(res.queue);
      const okCount = res.results.filter((r) => r.success).length;
      const failCount = res.results.length - okCount;
      if (okCount > 0) {
        notify('success', `Synced ${okCount} pending item(s) to Tally${failCount > 0 ? ` (${failCount} failed)` : ''}.`);
      } else if (failCount > 0) {
        notify('error', res.results[0]?.message || 'Could not sync pending items. Is Tally open?');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Backend proxy unreachable.');
    } finally {
      setRetryingSync(false);
    }
  }

  async function handlePullLedgersFromTally() {
    setSyncingFromTally(true);
    try {
      const res = await tallyApi.getLedgers();
      const filtered = res.ledgers.filter((l) => l.role === 'customer' || l.role === 'supplier');
      if (filtered.length === 0) {
        notify('info', 'No Sundry Debtors/Creditors returned from Tally.');
        return;
      }
      setAppState((prev) => {
        const byName = new Map(prev.parties.map((p) => [p.name.toLowerCase(), p]));
        for (const l of filtered) {
          const existing = byName.get(l.name.toLowerCase());
          const stateCode =
            l.gstin.length >= 2 && getStateByCode(l.gstin.slice(0, 2))
              ? l.gstin.slice(0, 2)
              : prev.business.stateCode;
          const party: Party = {
            id: existing?.id ?? createId('pty'),
            name: l.name,
            role: l.role === 'supplier' ? 'supplier' : 'customer',
            gstin: l.gstin,
            pan: l.pan,
            phone: l.phone,
            email: l.email,
            address: l.address,
            city: existing?.city ?? '',
            pincode: l.pincode,
            stateCode,
            openingBalancePaise: l.closingBalancePaise,
            notes: existing?.notes ?? '',
            source: 'tally',
            createdAt: existing?.createdAt ?? new Date().toISOString(),
          };
          byName.set(l.name.toLowerCase(), party);
        }
        return { ...prev, parties: Array.from(byName.values()) };
      });
      notify('success', `Imported ${filtered.length} ledgers from ${res.source === 'tally' ? 'Tally' : 'local cache'}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to pull ledgers from Tally.');
    } finally {
      setSyncingFromTally(false);
    }
  }

  async function handlePullStockFromTally() {
    setSyncingFromTally(true);
    try {
      const res = await tallyApi.getStockItems();
      if (res.stockItems.length === 0) {
        notify('info', 'No stock items returned from Tally.');
        return;
      }
      setAppState((prev) => {
        const byName = new Map(prev.products.map((p) => [p.name.toLowerCase(), p]));
        for (const item of res.stockItems) {
          const existing = byName.get(item.name.toLowerCase());
          const product: Product = {
            id: existing?.id ?? createId('prd'),
            name: item.name,
            sku: existing?.sku ?? '',
            group: item.group || 'Primary',
            hsn: item.hsn || existing?.hsn || '',
            unit: mapTallyUnit(item.unit),
            salePricePaise: existing?.salePricePaise || item.ratePaise,
            purchasePricePaise: item.ratePaise || existing?.purchasePricePaise || 0,
            gstRate: existing?.gstRate ?? 18,
            taxTreatment: existing?.taxTreatment ?? 'taxable',
            stockQty: item.stockQty,
            lowStockAlert: existing?.lowStockAlert ?? 10,
            isService: false,
            description: existing?.description ?? '',
            source: 'tally',
            createdAt: existing?.createdAt ?? new Date().toISOString(),
          };
          byName.set(item.name.toLowerCase(), product);
        }
        return { ...prev, products: Array.from(byName.values()) };
      });
      notify('success', `Imported ${res.stockItems.length} stock items from ${res.source === 'tally' ? 'Tally' : 'local cache'}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to pull stock items from Tally.');
    } finally {
      setSyncingFromTally(false);
    }
  }

  // Save Party (local + optional Tally sync)
  async function handleSaveParty(party: Party, syncToTally: boolean) {
    setAppState((prev) => {
      const exists = prev.parties.some((p) => p.id === party.id);
      return {
        ...prev,
        parties: exists
          ? prev.parties.map((p) => (p.id === party.id ? party : p))
          : [...prev.parties, party],
      };
    });

    if (partyModal.autoSelectInComposer) {
      setLastCreatedPartyId(party.id);
    }

    if (syncToTally && backendReachable) {
      try {
        const res = await tallyApi.createLedger({
          name: party.name,
          group: party.role === 'supplier' ? 'Sundry Creditors' : 'Sundry Debtors',
          phone: party.phone,
          email: party.email,
          address: party.address,
          stateName: getStateByCode(party.stateCode)?.name ?? '',
          pincode: party.pincode,
          gstin: party.gstin,
          pan: party.pan,
          openingBalancePaise: party.openingBalancePaise,
          queueIfOffline: true,
        });
        if (res.synced) {
          notify('success', `Saved "${party.name}" and synced to Tally.`);
        } else if (res.queued) {
          notify('info', `Saved "${party.name}". Queued to push to Tally when open.`);
          void refreshBackendStatus(true);
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Tally rejected the ledger.');
      }
    } else {
      notify('success', `Saved "${party.name}".`);
    }
  }

  // Save Product (local + optional Tally sync)
  async function handleSaveProduct(product: Product, syncToTally: boolean) {
    setAppState((prev) => {
      const exists = prev.products.some((p) => p.id === product.id);
      return {
        ...prev,
        products: exists
          ? prev.products.map((p) => (p.id === product.id ? product : p))
          : [...prev.products, product],
      };
    });

    if (productModal.targetLineId) {
      setLastCreatedProduct({ product, lineId: productModal.targetLineId });
    }

    if (syncToTally && backendReachable) {
      try {
        const res = await tallyApi.createStockItem({
          name: product.name,
          group: product.group,
          unit: product.unit,
          hsn: product.hsn,
          gstRate: product.gstRate,
          openingQty: product.stockQty,
          openingRatePaise: product.purchasePricePaise || product.salePricePaise,
          queueIfOffline: true,
        });
        if (res.synced) {
          notify('success', `Added "${product.name}" and synced to Tally.`);
        } else if (res.queued) {
          notify('info', `Added "${product.name}". Queued to push to Tally when open.`);
          void refreshBackendStatus(true);
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Tally rejected the stock item.');
      }
    } else {
      notify('success', `Saved "${product.name}".`);
    }
  }

  // Save Voucher + Stock auto-adjust + Tally Sync
  async function handleSaveVoucher(
    voucher: Voucher,
    options: { openPreview: boolean },
  ): Promise<{ ok: boolean; error?: string }> {
    let tallySyncState: Voucher['tallySyncState'] = 'local';
    let tallySyncError: string | null = null;

    if (backendReachable) {
      try {
        const res = await tallyApi.pushVoucher(
          {
            ...voucher,
            placeOfSupplyStateName: getStateByCode(voucher.placeOfSupplyStateCode)?.name ?? '',
          },
          true,
        );
        if (res.synced) {
          tallySyncState = 'synced';
          notify('success', `${voucher.voucherNumber} saved and synced to Tally!`);
        } else if (res.queued) {
          tallySyncState = 'queued';
          notify('info', `${voucher.voucherNumber} saved locally & added to Tally Sync Queue.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Tally returned an error.';
        tallySyncState = 'error';
        tallySyncError = msg;
        notify('error', `Saved locally, but Tally rejected it: ${msg}`);
      }
    } else {
      notify('success', `${voucher.voucherNumber} saved locally.`);
    }

    const finalVoucher: Voucher = {
      ...voucher,
      tallySyncState,
      tallySyncError,
    };

    setAppState((prev) => {
      const updatedProducts = prev.products.map((prod) => {
        if (prod.isService) return prod;
        const delta = finalVoucher.items
          .filter((item) => item.productId === prod.id)
          .reduce((sum, item) => sum + item.qty, 0);
        if (delta === 0) return prod;
        const nextQty =
          finalVoucher.type === 'sale'
            ? Math.max(0, prod.stockQty - delta)
            : prod.stockQty + delta;
        return { ...prod, stockQty: nextQty };
      });

      return {
        ...prev,
        products: updatedProducts,
        vouchers: [finalVoucher, ...prev.vouchers],
        business: {
          ...prev.business,
          nextInvoiceSeq:
            finalVoucher.type === 'sale'
              ? prev.business.nextInvoiceSeq + 1
              : prev.business.nextInvoiceSeq,
          nextPurchaseSeq:
            finalVoucher.type === 'purchase'
              ? prev.business.nextPurchaseSeq + 1
              : prev.business.nextPurchaseSeq,
        },
      };
    });

    setDuplicateDraft(null);
    setComposerPartyId(null);
    void refreshBackendStatus(true);

    if (options.openPreview) {
      setPreviewVoucher(finalVoucher);
    }

    return { ok: true };
  }

  function handleRecordPayment(voucherId: string, payment: PaymentRecord) {
    setAppState((prev) => ({
      ...prev,
      vouchers: prev.vouchers.map((v) =>
        v.id === voucherId
          ? { ...v, payments: [...v.payments, payment], updatedAt: new Date().toISOString() }
          : v,
      ),
    }));
    notify('success', 'Payment recorded.');
  }

  function handleDownloadBrowserSnapshot() {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TallyBridge_Snapshot_${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'Downloaded JSON backup snapshot.');
  }

  function handleImportJsonBackup(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AppState;
        if (!parsed.business || !Array.isArray(parsed.vouchers)) {
          throw new Error('Invalid backup format');
        }
        setAppState(parsed);
        notify('success', 'Restored backup snapshot successfully.');
      } catch {
        notify('error', 'Could not read that JSON file. Please pick a valid TallyBridge backup.');
      }
    };
    reader.readAsText(file);
  }

  const pendingSyncCount = syncQueue.filter((q) => q.status !== 'synced').length;

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-20">
        <div className="px-5 py-5 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-600 text-white flex items-center justify-center font-display font-extrabold text-lg shadow-xs">
              TB
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-base text-slate-900 leading-tight">
                TallyBridge
              </div>
              <div className="text-[11px] font-medium text-slate-500 truncate">
                {appState.business.name}
              </div>
            </div>
          </div>
        </div>

        <nav aria-label="Primary" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  if (item.id === 'new-sale' || item.id === 'new-purchase') {
                    setDuplicateDraft(null);
                  }
                  setActiveView(item.id);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-brand-50 text-brand-800 border border-brand-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Connection Pill */}
        <div className="p-4 border-t border-slate-100 space-y-2">
          <button
            type="button"
            onClick={() => void refreshBackendStatus(false)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2.5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    tallyConnected ? 'bg-emerald-500' : 'bg-red-500'
                  }`}
                />
                <span className="text-xs font-bold text-slate-800">
                  {tallyConnected ? 'Tally Connected' : 'Tally Offline'}
                </span>
              </div>
              <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${checkingStatus ? 'animate-spin' : ''}`} />
            </div>
            <div className="text-[11px] text-slate-500 truncate mt-0.5">
              {tallyConnected
                ? activeCompanyName || 'Port 9000 active'
                : backendReachable
                  ? `Queue: ${pendingSyncCount} pending`
                  : 'Browser-only mode'}
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Mobile Top Bar */}
        <header className="no-print lg:hidden sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-brand-600 text-white flex items-center justify-center font-display font-extrabold text-sm">
              TB
            </div>
            <span className="font-display font-extrabold text-slate-900">TallyBridge</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${tallyConnected ? 'bg-emerald-500' : 'bg-red-500'}`}
              title={tallyConnected ? 'Tally Connected' : 'Tally Offline'}
            />
            <select
              aria-label="Navigate"
              value={activeView}
              onChange={(e) => setActiveView(e.target.value as AppView)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold bg-white"
            >
              {NAV_ITEMS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activeView === 'dashboard' && (
            <DashboardView
              vouchers={appState.vouchers}
              products={appState.products}
              partyCount={appState.parties.length}
              tallyConnected={tallyConnected}
              activeCompanyName={activeCompanyName}
              pendingSyncCount={pendingSyncCount}
              lastBackupAt={backendSettings?.backup.lastBackupAt ?? null}
              retryingSync={retryingSync}
              onRetrySync={() => void handleRetrySync()}
              onNavigate={setActiveView}
              onOpenPreview={setPreviewVoucher}
            />
          )}

          {(activeView === 'new-sale' || activeView === 'new-purchase') && (
            <InvoiceComposer
              mode={activeView === 'new-sale' ? 'sale' : 'purchase'}
              business={appState.business}
              parties={appState.parties}
              products={appState.products}
              tallyConnected={tallyConnected}
              initialPartyId={composerPartyId}
              draftFromVoucher={duplicateDraft}
              onSwitchMode={(nextMode: VoucherType) =>
                setActiveView(nextMode === 'sale' ? 'new-sale' : 'new-purchase')
              }
              onRequestAddParty={(role, initialName) =>
                setPartyModal({
                  open: true,
                  role,
                  initialName,
                  editing: null,
                  autoSelectInComposer: true,
                })
              }
              onRequestAddProduct={(initialName, targetLineId) =>
                setProductModal({ open: true, initialName, editing: null, targetLineId })
              }
              lastCreatedPartyId={lastCreatedPartyId}
              onConsumeLastCreatedParty={() => setLastCreatedPartyId(null)}
              lastCreatedProduct={lastCreatedProduct}
              onConsumeLastCreatedProduct={() => setLastCreatedProduct(null)}
              onSaveVoucher={handleSaveVoucher}
              onPreviewDraft={setPreviewVoucher}
            />
          )}

          {activeView === 'vouchers' && (
            <VouchersView
              vouchers={appState.vouchers}
              onOpenPreview={setPreviewVoucher}
              onDuplicate={(v) => {
                setDuplicateDraft(v);
                setActiveView(v.type === 'sale' ? 'new-sale' : 'new-purchase');
                notify('info', `Copied items from ${v.voucherNumber} into a new draft.`);
              }}
              onRecordPayment={setPaymentVoucher}
              onDelete={(v) =>
                setConfirmState({
                  open: true,
                  title: `Delete ${v.voucherNumber}?`,
                  description:
                    'This removes the voucher from TallyBridge local history. (Entries already synced inside Tally are untouched.)',
                  onConfirm: () => {
                    setAppState((prev) => ({
                      ...prev,
                      vouchers: prev.vouchers.filter((x) => x.id !== v.id),
                    }));
                    setConfirmState((c) => ({ ...c, open: false }));
                    notify('info', `Deleted ${v.voucherNumber}.`);
                  },
                })
              }
            />
          )}

          {activeView === 'parties' && (
            <PartiesView
              parties={appState.parties}
              tallyConnected={tallyConnected}
              syncingFromTally={syncingFromTally}
              onPullFromTally={() => void handlePullLedgersFromTally()}
              onAddParty={(role) =>
                setPartyModal({
                  open: true,
                  role,
                  initialName: '',
                  editing: null,
                  autoSelectInComposer: false,
                })
              }
              onEditParty={(party) =>
                setPartyModal({
                  open: true,
                  role: party.role,
                  initialName: '',
                  editing: party,
                  autoSelectInComposer: false,
                })
              }
              onDeleteParty={(party) =>
                setConfirmState({
                  open: true,
                  title: `Delete "${party.name}"?`,
                  description: 'Past invoices will keep their saved snapshot safely.',
                  onConfirm: () => {
                    setAppState((prev) => ({
                      ...prev,
                      parties: prev.parties.filter((p) => p.id !== party.id),
                    }));
                    setConfirmState((c) => ({ ...c, open: false }));
                    notify('info', `Removed ${party.name}.`);
                  },
                })
              }
              onNewInvoiceForParty={(party) => {
                setComposerPartyId(party.id);
                setDuplicateDraft(null);
                setActiveView(party.role === 'supplier' ? 'new-purchase' : 'new-sale');
              }}
            />
          )}

          {activeView === 'products' && (
            <ProductsView
              products={appState.products}
              tallyConnected={tallyConnected}
              syncingFromTally={syncingFromTally}
              onPullFromTally={() => void handlePullStockFromTally()}
              onAddProduct={() =>
                setProductModal({ open: true, initialName: '', editing: null, targetLineId: null })
              }
              onEditProduct={(product) =>
                setProductModal({ open: true, initialName: '', editing: product, targetLineId: null })
              }
              onDeleteProduct={(product) =>
                setConfirmState({
                  open: true,
                  title: `Delete "${product.name}"?`,
                  description: 'This removes the item from your TallyBridge catalog.',
                  onConfirm: () => {
                    setAppState((prev) => ({
                      ...prev,
                      products: prev.products.filter((p) => p.id !== product.id),
                    }));
                    setConfirmState((c) => ({ ...c, open: false }));
                    notify('info', `Deleted ${product.name}.`);
                  },
                })
              }
            />
          )}

          {activeView === 'backups' && (
            <BackupsView
              appState={appState}
              backendSettings={backendSettings}
              cloudProviders={cloudProviders}
              onRunBackup={async (payload) => {
                try {
                  const res = await tallyApi.runBackup({
                    ...payload,
                    companyName: appState.business.name,
                    frontendSnapshot: appState,
                  });
                  setBackendSettings((prev) => (prev ? { ...prev, backup: res.backup } : prev));
                  notify(
                    'success',
                    `Backup saved to ${res.result.destinationDir} (${res.result.primaryZipName}).`,
                  );
                  if (res.result.warnings.length > 0) {
                    notify('info', res.result.warnings[0]!);
                  }
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Backup failed.');
                }
              }}
              onSaveReminder={async (enabled, time, tallyDataPath, cloudFolderPath) => {
                try {
                  const res = await tallyApi.saveSettings({
                    backup: {
                      tallyDataPath,
                      cloudFolderPath,
                      dailyReminderEnabled: enabled,
                      dailyReminderTime: time,
                      lastBackupAt: backendSettings?.backup.lastBackupAt ?? null,
                      lastBackupFile: backendSettings?.backup.lastBackupFile ?? null,
                      history: backendSettings?.backup.history ?? [],
                    },
                  });
                  setBackendSettings(res.settings);
                  notify('success', 'Backup schedule saved.');
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Could not save schedule.');
                }
              }}
              onDownloadLocalJson={handleDownloadBrowserSnapshot}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              business={appState.business}
              backendSettings={backendSettings}
              companies={companies}
              tallyConnected={tallyConnected}
              syncQueue={syncQueue}
              retryingSync={retryingSync}
              onSaveBusiness={(next: BusinessProfile) => {
                setAppState((prev) => ({ ...prev, business: next }));
                notify('success', 'Business profile & display settings saved.');
              }}
              onSaveBackendSettings={async (next) => {
                try {
                  const merged: Partial<BackendSettings> = {
                    ...next,
                    ...(next.ledgerNames && backendSettings?.ledgerNames
                      ? { ledgerNames: { ...backendSettings.ledgerNames, ...next.ledgerNames } }
                      : {}),
                  };
                  const res = await tallyApi.saveSettings(merged);
                  setBackendSettings(res.settings);
                  autoSyncedRef.current = false;
                  void refreshBackendStatus(false);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Could not update Tally settings.');
                }
              }}
              onRetrySync={() => void handleRetrySync()}
              onDeleteQueueItem={async (queueId) => {
                try {
                  const res = await tallyApi.deleteQueueItem(queueId);
                  setSyncQueue(res.queue);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Could not remove queue item.');
                }
              }}
              onImportJsonBackup={handleImportJsonBackup}
              onResetDemoData={() =>
                setConfirmState({
                  open: true,
                  title: 'Reset local cache & re-sync?',
                  description:
                    'This clears local browser entries back to your .env defaults and re-fetches fresh masters from TallyPrime.',
                  onConfirm: () => {
                    setAppState(clearAppState());
                    autoSyncedRef.current = false;
                    setConfirmState((c) => ({ ...c, open: false }));
                    notify('info', 'Local cache cleared. Re-syncing from Tally…');
                    void refreshBackendStatus(true);
                  },
                })
              }
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <PartyModal
        open={partyModal.open}
        onClose={() => setPartyModal((m) => ({ ...m, open: false }))}
        defaultRole={partyModal.role}
        initialName={partyModal.initialName}
        editingParty={partyModal.editing}
        defaultStateCode={appState.business.stateCode}
        onSave={handleSaveParty}
        tallyConnected={tallyConnected}
      />

      <ProductModal
        open={productModal.open}
        onClose={() => setProductModal((m) => ({ ...m, open: false }))}
        initialName={productModal.initialName}
        editingProduct={productModal.editing}
        onSave={handleSaveProduct}
        tallyConnected={tallyConnected}
      />

      <InvoicePreviewModal
        voucher={previewVoucher}
        business={appState.business}
        onClose={() => setPreviewVoucher(null)}
        onNotify={notify}
      />

      <RecordPaymentModal
        voucher={paymentVoucher}
        onClose={() => setPaymentVoucher(null)}
        onRecord={handleRecordPayment}
      />

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel="Yes, delete"
        onCancel={() => setConfirmState((c) => ({ ...c, open: false }))}
        onConfirm={confirmState.onConfirm}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
