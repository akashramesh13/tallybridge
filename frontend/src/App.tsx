import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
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
  type SyncQueueItem,
  type TallyCompanyInfo,
  type TallyCompanyOnDiskInfo,
  type TallyVoucherDetailDTO,
  type TallyVoucherDTO,
} from './lib/api';
import { addDaysISO, createId, todayISO } from './lib/format';
import { calculateVoucherTotals } from './lib/tax';
import { generateVoucherPdfBlob } from './lib/pdf';
import { clearAppState, loadAppState, saveAppState } from './lib/storage';
import type {
  AppState,
  AppView,
  BusinessProfile,
  GstRate,
  InvoiceTemplateStyle,
  LineItemDraft,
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
import { PartyBillsModal } from './components/modals/PartyBillsModal';
import { PartyModal } from './components/modals/PartyModal';
import { ProductModal } from './components/modals/ProductModal';
import { RecordPaymentModal } from './components/modals/RecordPaymentModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { ToastStack, type ToastMessage } from './components/ui/Toast';
import { BackupsView } from './components/views/BackupsView';
import { DashboardView } from './components/views/DashboardView';
import { PartiesView } from './components/views/PartiesView';
import { ProductsView } from './components/views/ProductsView';
import { ReportsView } from './components/views/ReportsView';
import { SettingsView } from './components/views/SettingsView';
import { VouchersView } from './components/views/VouchersView';

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-sale', label: 'New Invoice', icon: FilePlus2 },
  { id: 'new-purchase', label: 'Add Purchase', icon: ShoppingCart },
  { id: 'vouchers', label: 'Bills & History', icon: ReceiptText },
  { id: 'parties', label: 'Customers / Suppliers', icon: Users },
  { id: 'products', label: 'Products / Stock', icon: Package },
  { id: 'reports', label: 'GST / CA Report', icon: BarChart3 },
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
  const [companiesOnDisk, setCompaniesOnDisk] = useState<TallyCompanyOnDiskInfo[]>([]);
  const [backendSettings, setBackendSettings] = useState<BackendSettings | null>(null);
  const autoSyncedRef = useRef(false);
  const wasConnectedRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [syncingFromTally, setSyncingFromTally] = useState(false);
  const [tallyVouchers, setTallyVouchers] = useState<TallyVoucherDTO[]>([]);
  const [loadingTallyVouchers, setLoadingTallyVouchers] = useState(false);
  const [loadingDetailKey, setLoadingDetailKey] = useState<string | null>(null);
  const [exportingMonthProgress, setExportingMonthProgress] = useState<string | null>(null);

  // Composer helpers
  const [composerPartyId, setComposerPartyId] = useState<string | null>(null);
  const [duplicateDraft, setDuplicateDraft] = useState<Voucher | null>(null);
  const [editingVoucher, setEditingVoucher] = useState<Voucher | null>(null);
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
  const [billsParty, setBillsParty] = useState<Party | null>(null);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm: () => void;
  }>({ open: false, title: '', description: '', onConfirm: () => undefined });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = createId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    const durationMs = tone === 'error' ? 10000 : 4800;
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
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
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncingFromTally(true);
    let partyCount = 0;
    let stockCount = 0;
    let voucherCount = 0;
    let nextNumberLabel = '';

    try {
      // Query TallyPrime SEQUENTIALLY (Tally Silver is single-threaded)
      // and update UI immediately after each step so nothing blocks customers/stock.
      try {
        const ledgersRes = await tallyApi.getLedgers();
        const relevant = ledgersRes.ledgers.filter(
          (l) => l.role === 'customer' || l.role === 'supplier',
        );
        partyCount = relevant.length;
        if (relevant.length > 0) {
          setAppState((prev) => {
            const partyByName = new Map(prev.parties.map((p) => [p.name.toLowerCase(), p]));
            for (const l of relevant) {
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
                role: l.role as PartyRole,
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
            return { ...prev, parties: Array.from(partyByName.values()) };
          });
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load customers from Tally.');
      }

      try {
        const stockRes = await tallyApi.getStockItems();
        stockCount = stockRes.stockItems.length;
        if (stockCount > 0) {
          setAppState((prev) => {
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
            return { ...prev, products: Array.from(prodByName.values()) };
          });
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load stock items from Tally.');
      }

      try {
        setLoadingTallyVouchers(true);
        const vchRes = await tallyApi.getVouchers();
        voucherCount = vchRes.vouchers.length;
        setTallyVouchers(vchRes.vouchers);
        const nextSale = vchRes.nextSale;
        if (nextSale && nextSale.nextSeq > 1) {
          nextNumberLabel = nextSale.nextNumber;
          setAppState((prev) => ({
            ...prev,
            business: {
              ...prev.business,
              invoicePrefix: nextSale.prefix,
              invoiceSuffix: nextSale.suffix,
              nextInvoiceSeq: nextSale.nextSeq,
            },
          }));
        }
      } catch {
        // Optional voucher sequence check shouldn't block billing.
      } finally {
        setLoadingTallyVouchers(false);
      }

      if (partyCount > 0 || stockCount > 0 || voucherCount > 0) {
        notify(
          'success',
          `Synced ${partyCount} parties, ${stockCount} items, ${voucherCount} bills${nextNumberLabel ? ` · Next: ${nextNumberLabel}` : ''}`,
        );
      } else {
        autoSyncedRef.current = false;
      }
    } finally {
      syncInFlightRef.current = false;
      setSyncingFromTally(false);
    }
  }, [notify]);

  const refreshBackendStatus = useCallback(async (silent = true) => {
    if (!silent) setCheckingStatus(true);
    try {
      const [statusRes, queueRes] = await Promise.all([
        tallyApi.getStatus(),
        tallyApi.getSyncQueue(),
      ]);
      const wasConnected = wasConnectedRef.current;
      wasConnectedRef.current = statusRes.connected;

      setBackendReachable(true);
      setTallyConnected(statusRes.connected);
      setCompanies(statusRes.companies);
      setCompaniesOnDisk(statusRes.companiesOnDisk ?? []);
      setActiveCompanyName(statusRes.activeCompany?.name ?? null);
      setBackendSettings(statusRes.settings);
      setSyncQueue(queueRes.queue);

      if (!statusRes.connected) {
        // Reset so the instant Tally comes back online, we automatically re-sync everything!
        autoSyncedRef.current = false;
      } else if (!autoSyncedRef.current || !wasConnected) {
        autoSyncedRef.current = true;
        if (!wasConnected && silent) {
          notify('info', 'Tally reconnected — refreshing customers, stock, and bills…');
        }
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
      wasConnectedRef.current = false;
      autoSyncedRef.current = false;
      setBackendReachable(false);
      setTallyConnected(false);
      if (!silent) {
        notify('info', 'Local backend proxy (port 3001) is not running. Working safely in browser-only mode.');
      }
    } finally {
      if (!silent) setCheckingStatus(false);
    }
  }, [notify, syncMastersFromTally]);

  // Adaptive polling: check every 4s while offline/reconnecting, every 10s when connected,
  // plus immediately when the browser tab regains focus!
  useEffect(() => {
    void refreshBackendStatus(true);
  }, [refreshBackendStatus]);

  useEffect(() => {
    const intervalMs = tallyConnected ? 10000 : 4000;
    const interval = setInterval(() => void refreshBackendStatus(true), intervalMs);
    const onFocus = () => void refreshBackendStatus(true);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [tallyConnected, refreshBackendStatus]);

  // If the user opens Bills & History while connected and the list is still empty, auto-fetch
  useEffect(() => {
    if (
      activeView === 'vouchers' &&
      tallyConnected &&
      tallyVouchers.length === 0 &&
      !loadingTallyVouchers &&
      !syncInFlightRef.current
    ) {
      void handleRefreshTallyVouchers(30);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, tallyConnected]);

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

  async function handleRefreshTallyVouchers(daysBack: number) {
    setLoadingTallyVouchers(true);
    try {
      const fromDate = addDaysISO(todayISO(), -daysBack);
      const res = await tallyApi.getVouchers(fromDate, undefined, true);
      setTallyVouchers(res.vouchers);
      notify('success', `Loaded ${res.vouchers.length} bill(s) from Tally (last ${daysBack} days).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not fetch bill history from Tally.');
    } finally {
      setLoadingTallyVouchers(false);
    }
  }

  function convertDetailToVoucher(detail: TallyVoucherDetailDTO): Voucher {
    const matchedParty = appState.parties.find(
      (p) => p.name.toLowerCase() === detail.partyName.toLowerCase(),
    );
    const stateCode =
      detail.partyGstin.length >= 2 && getStateByCode(detail.partyGstin.slice(0, 2))
        ? detail.partyGstin.slice(0, 2)
        : matchedParty?.stateCode ?? appState.business.stateCode;

    const lineItems: LineItemDraft[] = detail.items.map((item) => {
      const prod = appState.products.find((p) => p.name.toLowerCase() === item.name.toLowerCase());
      const rate = ([0, 5, 12, 18, 28].includes(item.gstRate) ? item.gstRate : 0) as GstRate;
      return {
        id: item.id,
        productId: prod?.id ?? null,
        name: item.name,
        hsn: prod?.hsn ?? '',
        unit: mapTallyUnit(item.unit),
        qty: item.qty,
        ratePaise: item.ratePaise,
        discountMode: 'percent',
        discountValue: item.discountValue,
        gstRate: rate,
        taxTreatment: rate > 0 ? 'taxable' : 'exempt',
        taxInclusive: false,
      };
    });

    const totals = calculateVoucherTotals({
      items: lineItems,
      businessStateCode: appState.business.stateCode,
      placeOfSupplyStateCode: stateCode,
      taxModeOverride: detail.taxMode,
      roundOffEnabled: Math.abs(detail.roundOffPaise) > 0,
    });

    return {
      id: `tally_${detail.voucherNumber}_${detail.date}`,
      type: detail.type,
      voucherNumber: detail.voucherNumber,
      dcNo: detail.reference || undefined,
      patientDetails: detail.patientDetails || undefined,
      date: detail.date,
      dueDate: addDaysISO(detail.date, appState.business.defaultDueDays),
      partyId: matchedParty?.id ?? '',
      partySnapshot: {
        name: detail.partyName,
        gstin: detail.partyGstin || matchedParty?.gstin || '',
        phone: matchedParty?.phone ?? '',
        address: detail.partyAddress || matchedParty?.address || '',
        city: matchedParty?.city ?? '',
        pincode: matchedParty?.pincode ?? '',
        stateCode,
      },
      placeOfSupplyStateCode: stateCode,
      taxModeOverride: detail.taxMode,
      reverseCharge: false,
      roundOffEnabled: Math.abs(detail.roundOffPaise) > 0,
      items: lineItems,
      extraCharge: null,
      notes: detail.narration,
      terms: appState.business.defaultTerms,
      payments: [],
      totals,
      tallySyncState: 'synced',
      tallyMasterId: detail.masterId || undefined,
      tallyGuid: detail.guid || undefined,
      tallyRemoteId: detail.remoteId || undefined,
      createdAt: `${detail.date}T00:00:00.000Z`,
      updatedAt: `${detail.date}T00:00:00.000Z`,
    };
  }

  async function loadTallyDetailAndRun(
    row: TallyVoucherDTO,
    action: 'preview' | 'duplicate' | 'edit',
  ) {
    const key = `${row.date}|${row.voucherNumber}`;
    setLoadingDetailKey(key);
    try {
      const res = await tallyApi.getVoucherDetail(row.voucherNumber, row.date);
      const voucher = convertDetailToVoucher(res.detail);
      if (action === 'preview') {
        setPreviewVoucher(voucher);
      } else if (action === 'edit') {
        setDuplicateDraft(null);
        setEditingVoucher(voucher);
        setActiveView(voucher.type === 'sale' ? 'new-sale' : 'new-purchase');
      } else {
        setEditingVoucher(null);
        setDuplicateDraft(voucher);
        setActiveView(voucher.type === 'sale' ? 'new-sale' : 'new-purchase');
        notify('info', `Copied ${voucher.voucherNumber} into a new draft.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not load voucher detail from Tally.');
    } finally {
      setLoadingDetailKey(null);
    }
  }

  async function handleExportBatchPdfs(
    bills: TallyVoucherDTO[],
    label: string,
    templateStyle: InvoiceTemplateStyle = 'classic',
  ) {
    if (bills.length === 0) {
      notify('info', 'No bills selected to export.');
      return;
    }
    setExportingMonthProgress(`PDF 0/${bills.length}…`);
    try {
      const files: Array<{ filename: string; pdfBase64: string }> = [];
      for (let i = 0; i < bills.length; i += 1) {
        const b = bills[i]!;
        setExportingMonthProgress(`PDF ${i + 1}/${bills.length}…`);
        try {
          const detailRes = await tallyApi.getVoucherDetail(b.voucherNumber, b.date);
          const v = convertDetailToVoucher(detailRes.detail);
          const { base64, filename } = await generateVoucherPdfBlob(
            v,
            appState.business,
            'ORIGINAL FOR RECIPIENT',
            { templateStyle },
          );
          files.push({ filename, pdfBase64: base64 });
        } catch {
          // Skip individual unreadable voucher
        }
      }
      if (files.length === 0) {
        notify('error', 'Could not generate PDFs for the selected bills.');
        return;
      }
      setExportingMonthProgress('Zipping…');
      const monthKey = bills[0]?.date.slice(0, 7) || todayISO().slice(0, 7);
      const zipName = await tallyApi.downloadMonthPdfsZip({
        month: monthKey,
        files,
        saveOnServer: true,
      });
      notify('success', `Exported ${files.length} PDF(s) (${label}) → ${zipName}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'PDF ZIP export failed.');
    } finally {
      setExportingMonthProgress(null);
    }
  }

  async function handleSwitchCompany(nextCompanyName: string) {
    try {
      const res = await tallyApi.saveSettings({ companyName: nextCompanyName });
      setBackendSettings(res.settings);
      setActiveCompanyName(nextCompanyName);
      setTallyVouchers([]);
      autoSyncedRef.current = false;
      notify('info', `Switching to "${nextCompanyName}" — syncing masters & bills…`);
      void refreshBackendStatus(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not switch company.');
    }
  }

  async function handleExportMonthPdfs(month: string) {
    setExportingMonthProgress('Loading month…');
    try {
      const [yStr, mStr] = month.split('-');
      const year = Number(yStr);
      const mon = Number(mStr);
      const fromDate = `${month}-01`;
      const lastDay = new Date(year, mon, 0).getDate();
      const toDate = `${month}-${String(lastDay).padStart(2, '0')}`;

      const listRes = await tallyApi.getVouchers(fromDate, toDate);
      const bills = listRes.vouchers.filter((v) => v.date.startsWith(month));
      if (bills.length === 0) {
        notify('info', `No Tally bills found for ${month}.`);
        return;
      }

      const files: Array<{ filename: string; pdfBase64: string }> = [];
      for (let i = 0; i < bills.length; i += 1) {
        const b = bills[i]!;
        setExportingMonthProgress(`PDF ${i + 1}/${bills.length}…`);
        try {
          const detailRes = await tallyApi.getVoucherDetail(b.voucherNumber, b.date);
          const v = convertDetailToVoucher(detailRes.detail);
          const { base64, filename } = await generateVoucherPdfBlob(
            v,
            appState.business,
            'ORIGINAL FOR RECIPIENT',
            { templateStyle: appState.business.defaultTemplateStyle ?? 'classic' },
          );
          files.push({ filename, pdfBase64: base64 });
        } catch {
          // Skip individual unreadable voucher without aborting whole month export
        }
      }

      if (files.length === 0) {
        notify('error', `Could not generate PDFs for ${month}.`);
        return;
      }

      setExportingMonthProgress('Zipping…');
      const zipName = await tallyApi.downloadMonthPdfsZip({
        month,
        files,
        saveOnServer: true,
      });
      notify(
        'success',
        `Saved ${files.length} PDF(s) on server laptop & downloaded ${zipName}!`,
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Month PDF export failed.');
    } finally {
      setExportingMonthProgress(null);
    }
  }

  async function handleRequestCancelTallyVoucher(row: TallyVoucherDTO) {
    const key = `${row.date}|${row.voucherNumber}`;
    setLoadingDetailKey(key);
    try {
      const res = await tallyApi.getVoucherDetail(row.voucherNumber, row.date);
      const { masterId, guid, remoteId } = res.detail;
      setConfirmState({
        open: true,
        title: `Cancel ${row.voucherNumber} in Tally?`,
        description: `This marks "${row.voucherNumber}" (${row.partyName}) as Cancelled inside TallyPrime (audit trail is preserved, amount becomes ₹0).`,
        confirmLabel: 'Yes, Cancel Bill',
        onConfirm: () => {
          setConfirmState((c) => ({ ...c, open: false }));
          void (async () => {
            try {
              await tallyApi.cancelVoucher({
                type: row.type,
                date: row.date,
                masterId,
                guid,
                remoteId,
                voucherNumber: row.voucherNumber,
              });
              notify('success', `Cancelled ${row.voucherNumber} in TallyPrime.`);
              void handleRefreshTallyVouchers(30);
            } catch (err) {
              notify('error', err instanceof Error ? err.message : 'Could not cancel voucher in Tally.');
            }
          })();
        },
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not fetch voucher ID from Tally.');
    } finally {
      setLoadingDetailKey(null);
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

  // Retroactively update HSN on an existing product (locally + in Tally)
  async function handleUpdateProductHsn(product: Product, rawHsn: string) {
    const cleanHsn = rawHsn.trim();
    if (!cleanHsn) return;

    setAppState((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        p.id === product.id ? { ...p, hsn: cleanHsn } : p,
      ),
    }));

    if (backendReachable) {
      try {
        const res = await tallyApi.updateStockItem({
          originalName: product.name,
          name: product.name,
          hsn: cleanHsn,
          hsnOnly: true,
          queueIfOffline: true,
        });
        if (res.synced) {
          notify('success', `Updated HSN (${cleanHsn}) on "${product.name}" in Tally.`);
        } else if (res.queued) {
          notify('info', `Updated HSN (${cleanHsn}) on "${product.name}". Queued for Tally sync.`);
          void refreshBackendStatus(true);
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : `Could not update HSN on "${product.name}" in Tally.`);
      }
    } else {
      notify('success', `Updated HSN (${cleanHsn}) on "${product.name}".`);
    }
  }

  // Save Product (local + optional Tally Create/Alter sync)
  async function handleSaveProduct(
    product: Product,
    syncToTally: boolean,
    originalProduct?: Product | null,
  ) {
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
        if (originalProduct) {
          const onlyHsnChanged =
            originalProduct.name === product.name &&
            originalProduct.group === product.group &&
            originalProduct.unit === product.unit &&
            originalProduct.gstRate === product.gstRate &&
            originalProduct.taxTreatment === product.taxTreatment &&
            originalProduct.hsn.trim() !== product.hsn.trim() &&
            Boolean(product.hsn.trim());

          const res = await tallyApi.updateStockItem({
            originalName: originalProduct.name,
            name: product.name,
            hsn: product.hsn,
            hsnOnly: onlyHsnChanged,
            group: product.group,
            unit: product.unit,
            gstRate: product.gstRate,
            taxability: product.taxTreatment === 'taxable' ? 'Taxable' : 'Exempt',
            queueIfOffline: true,
          });
          if (res.synced) {
            notify('success', `Updated "${product.name}" in Tally.`);
          } else if (res.queued) {
            notify('info', `Updated "${product.name}". Queued to sync to Tally when open.`);
            void refreshBackendStatus(true);
          }
        } else {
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
    options: { openPreview: boolean; action: 'Create' | 'Alter' },
  ): Promise<{ ok: boolean; error?: string }> {
    let tallySyncState: Voucher['tallySyncState'] = 'local';
    let tallySyncError: string | null = null;
    const isAlter = options.action === 'Alter';

    if (backendReachable) {
      try {
        const res = await tallyApi.pushVoucher(
          {
            ...voucher,
            placeOfSupplyStateName: getStateByCode(voucher.placeOfSupplyStateCode)?.name ?? '',
          },
          true,
          options.action,
        );
        if (res.synced) {
          tallySyncState = 'synced';
          notify(
            'success',
            `${voucher.voucherNumber} ${isAlter ? 'updated' : 'saved'} and synced to Tally!`,
          );
        } else if (res.queued) {
          tallySyncState = 'queued';
          notify('info', `${voucher.voucherNumber} saved locally & added to Tally Sync Queue.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Tally returned an error.';
        notify('error', `Tally rejected ${voucher.voucherNumber}: ${msg}. Your form items were kept so you can fix and retry.`);
        return { ok: false, error: msg };
      }
    } else {
      notify('success', `${voucher.voucherNumber} saved locally.`);
    }

    const finalVoucher: Voucher = {
      ...voucher,
      tallySyncState,
      tallySyncError,
    };

    // Detect retroactively added or changed HSN codes on line items -> update the matching products!
    const hsnUpdates = new Map<string, { product: Product; hsn: string }>();
    for (const item of finalVoucher.items) {
      const nextHsn = item.hsn.trim();
      if (!nextHsn) continue;
      const matched =
        (item.productId
          ? appState.products.find((p) => p.id === item.productId)
          : undefined) ??
        appState.products.find(
          (p) => p.name.trim().toLowerCase() === item.name.trim().toLowerCase(),
        );
      if (matched && matched.hsn.trim() !== nextHsn) {
        hsnUpdates.set(matched.id, { product: matched, hsn: nextHsn });
      }
    }

    setAppState((prev) => {
      const updatedProducts = prev.products.map((prod) => {
        const hsnPatch = hsnUpdates.get(prod.id);
        let nextProd = hsnPatch ? { ...prod, hsn: hsnPatch.hsn } : prod;
        if (!isAlter && !prod.isService) {
          const delta = finalVoucher.items
            .filter((item) => item.productId === prod.id)
            .reduce((sum, item) => sum + item.qty, 0);
          if (delta !== 0) {
            const nextQty =
              finalVoucher.type === 'sale'
                ? Math.max(0, nextProd.stockQty - delta)
                : nextProd.stockQty + delta;
            nextProd = { ...nextProd, stockQty: nextQty };
          }
        }
        return nextProd;
      });

      const existsLocally = prev.vouchers.some((v) => v.id === finalVoucher.id);
      const nextVouchers = existsLocally
        ? prev.vouchers.map((v) => (v.id === finalVoucher.id ? finalVoucher : v))
        : [finalVoucher, ...prev.vouchers];

      return {
        ...prev,
        products: updatedProducts,
        vouchers: nextVouchers,
        business: isAlter
          ? prev.business
          : {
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

    if (hsnUpdates.size > 0 && backendReachable) {
      void (async () => {
        let syncedCount = 0;
        let queuedCount = 0;
        for (const { product, hsn } of hsnUpdates.values()) {
          try {
            const res = await tallyApi.updateStockItem({
              originalName: product.name,
              name: product.name,
              hsn,
              hsnOnly: true,
              queueIfOffline: true,
            });
            if (res.synced) syncedCount += 1;
            else if (res.queued) queuedCount += 1;
          } catch {
            // Surface summary below if needed
          }
        }
        if (syncedCount > 0) {
          notify('success', `Updated HSN on ${syncedCount} product(s) in Tally.`);
        } else if (queuedCount > 0) {
          notify('info', `Queued HSN update for ${queuedCount} product(s).`);
        }
      })();
    }

    setDuplicateDraft(null);
    setEditingVoucher(null);
    setComposerPartyId(null);
    void refreshBackendStatus(true);

    if (options.openPreview) {
      setPreviewVoucher(finalVoucher);
    }

    if (appState.business.autoSavePdfOnServer && backendReachable) {
      void (async () => {
        try {
          const { base64, filename } = await generateVoucherPdfBlob(
            finalVoucher,
            appState.business,
            'ORIGINAL FOR RECIPIENT',
            { templateStyle: appState.business.defaultTemplateStyle ?? 'classic' },
          );
          await tallyApi.savePdfToServer({
            pdfBase64: base64,
            filename,
            month: finalVoucher.date.slice(0, 7),
          });
        } catch {
          // Optional auto-save failure does not interrupt billing.
        }
      })();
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
        <div className="px-5 py-4 border-b border-slate-100 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-600 text-white flex items-center justify-center font-display font-extrabold text-lg shadow-xs">
              TB
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-base text-slate-900 leading-tight">
                TallyBridge
              </div>
              <div className="text-[11px] font-medium text-slate-500 truncate">
                {activeCompanyName || appState.business.name}
              </div>
            </div>
          </div>

          {/* Always-visible Company Switcher (Open + Closed on Disk) */}
          <div>
            <label htmlFor="sidebar-company" className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Active Company
            </label>
            <select
              id="sidebar-company"
              value={activeCompanyName || backendSettings?.companyName || ''}
              onChange={(e) => void handleSwitchCompany(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              <optgroup label={`Open in Tally (${companies.length})`}>
                {companies.length > 0 ? (
                  companies.map((c) => (
                    <option key={`open-${c.name}`} value={c.name}>
                      {c.name}
                    </option>
                  ))
                ) : (
                  <option value="">{activeCompanyName || appState.business.name}</option>
                )}
              </optgroup>
              {companiesOnDisk.length > 0 && (
                <optgroup label={`On Disk — open in Tally to use (${companiesOnDisk.length})`}>
                  {companiesOnDisk.map((c) => (
                    <option key={`disk-${c.companyNumber}`} value={c.name} disabled>
                      #{c.companyNumber} {c.name} ({c.startingFrom?.slice(0, 4) || ''})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {companiesOnDisk.length > companies.length && (
              <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                {companiesOnDisk.length} on disk · open others in TallyPrime to switch
              </p>
            )}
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

        {/* Quick Text-Size + Connection Pill */}
        <div className="p-4 border-t border-slate-100 space-y-2">
          <button
            type="button"
            onClick={() =>
              setAppState((prev) => ({
                ...prev,
                business: { ...prev.business, largeText: !prev.business.largeText },
              }))
            }
            className="w-full rounded-xl border border-slate-200 bg-white hover:bg-brand-50 hover:border-brand-200 px-3 py-2 flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
          >
            <span>Text Size</span>
            <span className="px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-bold">
              {appState.business.largeText ? 'Large (A+)' : 'Normal (A)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              autoSyncedRef.current = false;
              void refreshBackendStatus(false);
            }}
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
            <button
              type="button"
              onClick={() =>
                setAppState((prev) => ({
                  ...prev,
                  business: { ...prev.business, largeText: !prev.business.largeText },
                }))
              }
              title="Toggle text size"
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold text-brand-700 cursor-pointer"
            >
              {appState.business.largeText ? 'A+' : 'A'}
            </button>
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
              tallyVouchers={tallyVouchers}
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
              onEditLocalVoucher={(v) => {
                setDuplicateDraft(null);
                setEditingVoucher(v);
                setActiveView(v.type === 'sale' ? 'new-sale' : 'new-purchase');
              }}
              onPreviewTallyVoucher={(row) => void loadTallyDetailAndRun(row, 'preview')}
              onEditTallyVoucher={(row) => void loadTallyDetailAndRun(row, 'edit')}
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
              editingVoucher={editingVoucher}
              onCancelEdit={() => setEditingVoucher(null)}
              onSwitchMode={(nextMode: VoucherType) => {
                setEditingVoucher(null);
                setActiveView(nextMode === 'sale' ? 'new-sale' : 'new-purchase');
              }}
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
              onUpdateProductHsn={handleUpdateProductHsn}
              onPreviewDraft={setPreviewVoucher}
            />
          )}

          {activeView === 'vouchers' && (
            <VouchersView
              vouchers={appState.vouchers}
              tallyVouchers={tallyVouchers}
              loadingTallyVouchers={loadingTallyVouchers}
              loadingDetailKey={loadingDetailKey}
              exportingMonthProgress={exportingMonthProgress}
              onExportMonthPdfs={(m) => void handleExportMonthPdfs(m)}
              onRefreshTallyVouchers={(days) => void handleRefreshTallyVouchers(days)}
              onPreviewTallyVoucher={(row) => void loadTallyDetailAndRun(row, 'preview')}
              onEditTallyVoucher={(row) => void loadTallyDetailAndRun(row, 'edit')}
              onCancelTallyVoucher={(row) => void handleRequestCancelTallyVoucher(row)}
              onDuplicateTallyVoucher={(row) => void loadTallyDetailAndRun(row, 'duplicate')}
              onOpenPreview={setPreviewVoucher}
              onEditLocalVoucher={(v) => {
                setDuplicateDraft(null);
                setEditingVoucher(v);
                setActiveView(v.type === 'sale' ? 'new-sale' : 'new-purchase');
              }}
              onDuplicate={(v) => {
                setEditingVoucher(null);
                setDuplicateDraft(v);
                setActiveView(v.type === 'sale' ? 'new-sale' : 'new-purchase');
                notify('info', `Copied items from ${v.voucherNumber} into a new draft.`);
              }}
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
              onViewPartyBills={(party) => setBillsParty(party)}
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

          {activeView === 'reports' && (
            <ReportsView
              products={appState.products}
              tallyConnected={tallyConnected}
              onUpdateProductHsn={handleUpdateProductHsn}
              onNotify={notify}
            />
          )}

          {activeView === 'backups' && (
            <BackupsView
              backendSettings={backendSettings}
              companies={companies}
              companiesOnDisk={companiesOnDisk}
              tallyConnected={tallyConnected}
              onRunBackup={async (payload) => {
                try {
                  const res = await tallyApi.runBackup({
                    ...payload,
                    companyName: 'ALL',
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
              onExportTallyXml={async () => {
                try {
                  const filename = await tallyApi.downloadTallyXmlBackup();
                  notify('success', `Saved backup of all open companies: ${filename}`);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Tally backup failed.');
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

      <PartyBillsModal
        party={billsParty}
        onClose={() => setBillsParty(null)}
        defaultTemplateStyle={appState.business.defaultTemplateStyle ?? 'classic'}
        onPreviewTallyVoucher={(row) => void loadTallyDetailAndRun(row, 'preview')}
        onExportBatchPdfs={handleExportBatchPdfs}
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
        confirmLabel={confirmState.confirmLabel ?? 'Yes, delete'}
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
