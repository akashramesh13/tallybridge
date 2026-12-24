import type { Voucher } from '../types/domain';

export interface TallyCompanyInfo {
  name: string;
  guid?: string;
  stateName?: string;
  pincode?: string;
  phone?: string;
  email?: string;
  address?: string;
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

export interface BackendStatusResponse {
  ok: boolean;
  connected: boolean;
  tallyUrl: string;
  error?: string;
  activeCompany: TallyCompanyInfo | null;
  companies: TallyCompanyInfo[];
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  settings: BackendSettings;
  cloudProviders: CloudProviderStatus;
}

export interface SyncQueueItem {
  queueId: string;
  entityType: 'ledger' | 'stock_item' | 'voucher';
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
  getStatus: () => apiRequest<BackendStatusResponse>('/api/status'),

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

  getVouchers: (fromDate?: string) =>
    apiRequest<{
      ok: boolean;
      source: 'tally' | 'cache';
      vouchers: TallyVoucherDTO[];
      nextSale: NextVoucherNumberDTO;
      nextPurchase: NextVoucherNumberDTO;
      warning?: string;
    }>(`/api/vouchers${fromDate ? `?fromDate=${encodeURIComponent(fromDate)}` : ''}`),

  pushVoucher: (voucher: Voucher & { placeOfSupplyStateName?: string }, queueIfOffline = true) =>
    apiRequest<WriteApiResponse>('/api/vouchers', {
      method: 'POST',
      body: JSON.stringify({ voucher, queueIfOffline }),
    }),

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
