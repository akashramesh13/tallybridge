import type { Voucher } from '../types/domain';
import { saveBlobWithPicker } from './saveFile';

export interface TallyCompanyInfo {
  name: string;
  guid?: string;
  stateName?: string;
  pincode?: string;
  phone?: string;
  email?: string;
  address?: string;
  startingFrom?: string;
  booksFrom?: string;
}

export interface BackendSettings {
  tallyUrl: string;
  companyName: string;
  ledgerNames: {
    salesLedger: string;
    purchaseLedger: string;
    cgstLedger: string;
    sgstLedger: string;
    igstLedger: string;
    inputCgstLedger: string;
    inputSgstLedger: string;
    inputIgstLedger: string;
    roundOffLedger: string;
    salesByRate?: Record<string, string>;
    interSalesByRate?: Record<string, string>;
    purchaseByRate?: Record<string, string>;
    interPurchaseByRate?: Record<string, string>;
    outputCgstByRate?: Record<string, string>;
    outputSgstByRate?: Record<string, string>;
    outputIgstByRate?: Record<string, string>;
    inputCgstByRate?: Record<string, string>;
    inputSgstByRate?: Record<string, string>;
    inputIgstByRate?: Record<string, string>;
  };
  backup: {
    tallyDataPath: string;
    cloudFolderPath: string;
    dailyReminderEnabled: boolean;
    dailyReminderTime: string;
    lastBackupAt: string | null;
    lastBackupFile: string | null;
    history: Array<{
      backupId: string;
      createdAt: string;
      destinationDir: string;
      primaryZipName: string | null;
      includedTallyData: boolean;
      fileCount: number;
      totalSizeBytes: number;
      warnings: string[];
    }>;
  };
}

export interface CloudProviderStatus {
  googleDrive: { configured: boolean; hasClientId: boolean; folderId: string; docsNote: string };
  oneDrive: { configured: boolean; hasClientId: boolean; folderPath: string; docsNote: string };
}

export interface TallyCompanyOnDiskInfo {
  name: string;
  companyNumber: string;
  startingFrom?: string;
  endingAt?: string;
}

export interface BackendStatusResponse {
  ok: boolean;
  connected: boolean;
  tallyUrl: string;
  error?: string;
  activeCompany: TallyCompanyInfo | null;
  companies: TallyCompanyInfo[];
  companiesOnDisk?: TallyCompanyOnDiskInfo[];
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  settings: BackendSettings;
  cloudProviders: CloudProviderStatus;
}

export interface SyncQueueItem {
  queueId: string;
  entityType: 'ledger' | 'stock_item' | 'stock_item_alter' | 'voucher';
  label: string;
  status: 'pending' | 'failed' | 'synced';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TallyLedgerDTO {
  name: string;
  parent: string;
  role: 'customer' | 'supplier' | 'other';
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  address: string;
  stateName: string;
  pincode: string;
  openingBalancePaise: number;
  closingBalancePaise: number;
}

export interface TallyStockItemDTO {
  name: string;
  group: string;
  unit: string;
  hsn: string;
  stockQty: number;
  ratePaise: number;
}

export interface TallyVoucherDTO {
  date: string;
  type: 'sale' | 'purchase';
  voucherTypeName: string;
  voucherNumber: string;
  partyName: string;
  reference: string;
  narration: string;
  amountPaise: number;
}

export interface NextVoucherNumberDTO {
  prefix: string;
  suffix: string;
  nextSeq: number;
  nextNumber: string;
}

export interface TallyVoucherDetailDTO {
  masterId?: string;
  guid?: string;
  remoteId?: string;
  date: string;
  type: 'sale' | 'purchase';
  voucherTypeName: string;
  voucherNumber: string;
  partyName: string;
  partyAddress: string;
  partyGstin: string;
  placeOfSupply: string;
  reference: string;
  narration: string;
  patientDetails: string;
  amountPaise: number;
  taxMode: 'intra' | 'inter';
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  items: Array<{
    id: string;
    name: string;
    unit: string;
    qty: number;
    ratePaise: number;
    discountMode: 'percent';
    discountValue: number;
    gstRate: number;
    amountPaise: number;
    salesLedger: string;
  }>;
  ledgerEntries: Array<{ ledgerName: string; amountPaise: number }>;
}

export interface TaxLedgersDTO {
  duties: string[];
  salesAccounts: string[];
  purchaseAccounts: string[];
}

export interface WriteApiResponse {
  ok: boolean;
  synced?: boolean;
  queued?: boolean;
  message?: string;
  error?: string;
  tallyResult?: {
    success: boolean;
    created: number;
    altered: number;
    lineErrors: string[];
    message: string;
  };
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    signal: init?.signal ?? AbortSignal.timeout(12000),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Request failed with status ${response.status}`);
  }
  return data;
}

export const tallyApi = {
  getStatus: () =>
    apiRequest<BackendStatusResponse>('/api/status', { signal: AbortSignal.timeout(4000) }),

  saveSettings: (payload: Partial<BackendSettings>) =>
    apiRequest<{ ok: boolean; settings: BackendSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getLedgers: (group?: string) =>
    apiRequest<{ ok: boolean; source: 'tally' | 'cache'; ledgers: TallyLedgerDTO[]; warning?: string }>(
      `/api/ledgers${group ? `?group=${encodeURIComponent(group)}` : ''}`,
    ),

  createLedger: (payload: {
    name: string;
    group: 'Sundry Debtors' | 'Sundry Creditors';
    phone?: string;
    email?: string;
    address?: string;
    stateName?: string;
    pincode?: string;
    gstin?: string;
    pan?: string;
    openingBalancePaise?: number;
    queueIfOffline?: boolean;
  }) =>
    apiRequest<WriteApiResponse>('/api/ledgers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getStockItems: () =>
    apiRequest<{
      ok: boolean;
      source: 'tally' | 'cache';
      stockItems: TallyStockItemDTO[];
      warning?: string;
    }>('/api/stock-items'),

  createStockItem: (payload: {
    name: string;
    group?: string;
    unit: string;
    hsn?: string;
    gstRate: number;
    openingQty?: number;
    openingRatePaise?: number;
    queueIfOffline?: boolean;
  }) =>
    apiRequest<WriteApiResponse>('/api/stock-items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStockItem: (payload: {
    originalName?: string;
    name: string;
    hsn: string;
    hsnOnly?: boolean;
    group?: string;
    unit?: string;
    gstRate?: number;
    taxability?: string;
    queueIfOffline?: boolean;
  }) =>
    apiRequest<WriteApiResponse>('/api/stock-items', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getVouchers: (fromDate?: string, toDate?: string, forceRefresh = false) =>
    apiRequest<{
      ok: boolean;
      source: 'tally' | 'cache';
      vouchers: TallyVoucherDTO[];
      nextSale: NextVoucherNumberDTO;
      nextPurchase: NextVoucherNumberDTO;
      warning?: string;
    }>(
      `/api/vouchers?${new URLSearchParams({
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
        ...(forceRefresh ? { refresh: '1' } : {}),
      }).toString()}`,
      {
        signal: AbortSignal.timeout(25000),
      },
    ),

  getVoucherDetail: (voucherNumber: string, date: string) =>
    apiRequest<{ ok: boolean; detail: TallyVoucherDetailDTO }>(
      `/api/vouchers/detail?voucherNumber=${encodeURIComponent(voucherNumber)}&date=${encodeURIComponent(date)}`,
      { signal: AbortSignal.timeout(12000) },
    ),

  getTaxLedgers: () =>
    apiRequest<{ ok: boolean; source: 'tally' | 'cache' } & TaxLedgersDTO>('/api/tax-ledgers'),

  pushVoucher: (
    voucher: Voucher & { placeOfSupplyStateName?: string },
    queueIfOffline = true,
    action: 'Create' | 'Alter' = 'Create',
  ) =>
    apiRequest<WriteApiResponse>('/api/vouchers', {
      method: 'POST',
      body: JSON.stringify({ voucher, queueIfOffline, action }),
    }),

  cancelVoucher: (payload: {
    type: 'sale' | 'purchase';
    date: string;
    masterId?: string;
    guid?: string;
    remoteId?: string;
    voucherNumber?: string;
  }) =>
    apiRequest<{ ok: boolean; cancelled: boolean; tallyResult: WriteApiResponse['tallyResult'] }>(
      '/api/vouchers/cancel',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      },
    ),

  downloadTallyXmlBackup: async (fromDate?: string) => {
    const response = await fetch('/api/backups/tally-export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromDate }),
      signal: AbortSignal.timeout(90000),
    });
    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Tally backup failed (${response.status})`);
    }
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || `TallyBackup_AllCompanies_${new Date().toISOString().slice(0, 10)}.zip`;
    await saveBlobWithPicker(blob, filename, 'application/zip', '.zip', 'ZIP Backup');
    return filename;
  },

  getSyncQueue: () => apiRequest<{ ok: boolean; queue: SyncQueueItem[] }>('/api/sync-queue'),

  retrySyncQueue: () =>
    apiRequest<{
      ok: boolean;
      results: Array<{ queueId: string; success: boolean; message: string }>;
      queue: SyncQueueItem[];
    }>('/api/sync-queue/retry', { method: 'POST' }),

  deleteQueueItem: (queueId: string) =>
    apiRequest<{ ok: boolean; queue: SyncQueueItem[] }>(
      `/api/sync-queue/${encodeURIComponent(queueId)}`,
      { method: 'DELETE' },
    ),

  savePdfToServer: (payload: { pdfBase64: string; filename: string; month: string }) =>
    apiRequest<{ ok: boolean; savedPath: string; fileName: string; sizeBytes: number }>(
      '/api/pdfs/save',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      },
    ),

  downloadMonthPdfsZip: async (payload: {
    month: string;
    files: Array<{ filename: string; pdfBase64: string }>;
    saveOnServer?: boolean;
  }) => {
    const response = await fetch('/api/pdfs/zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `PDF ZIP export failed (${response.status})`);
    }
    const blob = await response.blob();
    const filename = `TallyBridge_Bills_${payload.month}.zip`;
    await saveBlobWithPicker(blob, filename, 'application/zip', '.zip', 'ZIP Archive');
    return filename;
  },

  runBackup: (payload: {
    tallyDataPath: string;
    cloudFolderPath: string;
    companyName?: string;
    uploadToGoogleDrive?: boolean;
    uploadToOneDrive?: boolean;
    frontendSnapshot?: unknown;
  }) =>
    apiRequest<{
      ok: boolean;
      result: {
        backupId: string;
        createdAt: string;
        destinationDir: string;
        primaryZipName: string | null;
        includedTallyData: boolean;
        files: Array<{ name: string; path: string; kind: string; sizeBytes: number }>;
        warnings: string[];
      };
      cloudUploads: Array<{ provider: string; fileId: string; fileName: string }>;
      backup: BackendSettings['backup'];
    }>('/api/backups/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
