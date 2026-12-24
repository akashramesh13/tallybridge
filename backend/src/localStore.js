import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_LEDGER_MAP = {
  salesLedger: 'Sales Accounts',
  purchaseLedger: 'Purchase Accounts',
  cgstLedger: 'Output CGST',
  sgstLedger: 'Output SGST',
  igstLedger: 'Output IGST',
  inputCgstLedger: 'Input CGST',
  inputSgstLedger: 'Input SGST',
  inputIgstLedger: 'Input IGST',
  roundOffLedger: 'Round Off',
  salesByRate: {},
  interSalesByRate: {},
  purchaseByRate: {},
  interPurchaseByRate: {},
  outputCgstByRate: {},
  outputSgstByRate: {},
  outputIgstByRate: {},
  inputCgstByRate: {},
  inputSgstByRate: {},
  inputIgstByRate: {},
};

function createDefaultStore(initialOverrides = {}) {
  return {
    schemaVersion: 2,
    settings: {
      tallyUrl: initialOverrides.tallyUrl || 'http://localhost:9000',
      companyName: initialOverrides.companyName || '',
      ledgerNames: deepMerge(DEFAULT_LEDGER_MAP, initialOverrides.ledgerNames || {}),
      backup: {
        tallyDataPath: '',
        cloudFolderPath: '',
        dailyReminderEnabled: true,
        dailyReminderTime: '20:00',
        lastBackupAt: null,
        lastBackupFile: null,
        history: [],
      },
    },
    cache: {
      companies: [],
      ledgers: [],
      stockItems: [],
      vouchers: [],
      lastSyncedAt: null,
    },
    syncQueue: [],
  };
}

function deepMerge(target, source) {
  const out = { ...target };
  for (const key of Object.keys(source || {})) {
    const val = source[key];
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      target[key] &&
      typeof target[key] === 'object'
    ) {
      out[key] = deepMerge(target[key], val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

export function createLocalStore(dataDir, initialOverrides = {}) {
  const storePath = path.join(dataDir, 'tallybridge-store.json');
  const defaults = createDefaultStore(initialOverrides);

  function ensureDir() {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  }

  function load() {
    ensureDir();
    if (!fs.existsSync(storePath)) {
      return structuredClone(defaults);
    }
    try {
      const raw = fs.readFileSync(storePath, 'utf8');
      const parsed = JSON.parse(raw);
      return deepMerge(defaults, parsed);
    } catch {
      return structuredClone(defaults);
    }
  }

  function save(state) {
    ensureDir();
    const tmpPath = `${storePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, storePath);
  }

  return {
    getPath: () => storePath,
    read: load,
    update(mutator) {
      const current = load();
      const next = mutator(current) || current;
      save(next);
      return next;
    },
    enqueueSyncItem(item) {
      return this.update((state) => {
        const entry = {
          queueId: item.queueId || `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          entityType: item.entityType,
          label: item.label,
          payload: item.payload,
          status: 'pending',
          attempts: 0,
          lastError: null,
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        state.syncQueue.unshift(entry);
        return state;
      });
    },
  };
}
