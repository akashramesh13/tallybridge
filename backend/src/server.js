import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { createLocalStore } from './localStore.js';
import {
  buildCreateLedgerXml,
  buildCreateStockItemXml,
  buildCreateVoucherXml,
  buildGetCompaniesXml,
  buildGetLedgersXml,
  buildGetStockItemsXml,
  buildGetVouchersXml,
  parseCompaniesXml,
  parseLedgersXml,
  parseStockItemsXml,
  parseTallyWriteResult,
  parseVouchersXml,
  postToTally,
} from './tallyXmlService.js';
import { runLocalFolderBackup } from './backupService.js';
import {
  getCloudProviderStatus,
  uploadToGoogleDrive,
  uploadToOneDrive,
} from './cloudBackupProviders.js';

const app = express();
const store = createLocalStore(config.dataDir);

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / curl / desktop requests without Origin header
      if (!origin || config.allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} is not allowed by TallyBridge CORS policy.`));
    },
  }),
);
app.use(express.json({ limit: '5mb' }));

function getTallyOptions(req) {
  const state = store.read();
  return {
    tallyUrl: state.settings.tallyUrl || config.tallyUrl,
    companyName:
      typeof req.query.company === 'string' && req.query.company.trim()
        ? req.query.company.trim()
        : state.settings.companyName || '',
    timeoutMs: config.tallyTimeoutMs,
  };
}

function sendError(res, status, message, details = undefined) {
  res.status(status).json({
    ok: false,
    error: message,
    ...(details ? { details } : {}),
  });
}

/* ---------- 1. Health & Live Tally Connection Status ---------- */

app.get('/api/status', async (req, res) => {
  const opts = getTallyOptions(req);
  const state = store.read();
  const pendingCount = state.syncQueue.filter((q) => q.status !== 'synced').length;

  try {
    const rawXml = await postToTally(buildGetCompaniesXml(), {
      tallyUrl: opts.tallyUrl,
      timeoutMs: Math.min(opts.timeoutMs, 3500),
    });
    const companies = parseCompaniesXml(rawXml);
    const activeCompany =
      companies.find((c) => c.name === opts.companyName) || companies[0] || null;

    store.update((s) => {
      s.cache.companies = companies;
      if (activeCompany && !s.settings.companyName) {
        s.settings.companyName = activeCompany.name;
      }
      return s;
    });

    res.json({
      ok: true,
      connected: true,
      tallyUrl: opts.tallyUrl,
      activeCompany,
      companies,
      pendingSyncCount: pendingCount,
      lastSyncedAt: state.cache.lastSyncedAt,
      settings: state.settings,
      cloudProviders: getCloudProviderStatus(config.cloud),
    });
  } catch (err) {
    res.json({
      ok: true,
      connected: false,
      tallyUrl: opts.tallyUrl,
      error: err instanceof Error ? err.message : 'Unable to reach Tally HTTP Gateway.',
      activeCompany: null,
      companies: state.cache.companies,
      pendingSyncCount: pendingCount,
      lastSyncedAt: state.cache.lastSyncedAt,
      settings: state.settings,
      cloudProviders: getCloudProviderStatus(config.cloud),
    });
  }
});

/* ---------- 2. Settings ---------- */

app.get('/api/settings', (_req, res) => {
  const state = store.read();
  res.json({
    ok: true,
    settings: state.settings,
    cloudProviders: getCloudProviderStatus(config.cloud),
  });
});

app.put('/api/settings', (req, res) => {
  const body = req.body || {};
  const next = store.update((s) => {
    if (typeof body.tallyUrl === 'string' && body.tallyUrl.trim()) {
      try {
        const parsed = new URL(body.tallyUrl.trim());
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          throw new Error('Only HTTP/HTTPS URLs are supported');
        }
        s.settings.tallyUrl = body.tallyUrl.trim().replace(/\/+$/, '');
      } catch {
        throw new Error('Invalid Tally Server URL. Example: http://localhost:9000');
      }
    }
    if (typeof body.companyName === 'string') {
      s.settings.companyName = body.companyName.trim();
    }
    if (body.ledgerNames && typeof body.ledgerNames === 'object') {
      for (const [k, v] of Object.entries(body.ledgerNames)) {
        if (k in s.settings.ledgerNames && typeof v === 'string' && v.trim()) {
          s.settings.ledgerNames[k] = v.trim();
        }
      }
    }
    if (body.backup && typeof body.backup === 'object') {
      if (typeof body.backup.tallyDataPath === 'string') {
        s.settings.backup.tallyDataPath = body.backup.tallyDataPath.trim();
      }
      if (typeof body.backup.cloudFolderPath === 'string') {
        s.settings.backup.cloudFolderPath = body.backup.cloudFolderPath.trim();
      }
      if (typeof body.backup.dailyReminderEnabled === 'boolean') {
        s.settings.backup.dailyReminderEnabled = body.backup.dailyReminderEnabled;
      }
      if (typeof body.backup.dailyReminderTime === 'string') {
        s.settings.backup.dailyReminderTime = body.backup.dailyReminderTime.trim();
      }
    }
    return s;
  });

  res.json({ ok: true, settings: next.settings });
});

/* ---------- 3. Ledgers (Customers & Suppliers) ---------- */

app.get('/api/ledgers', async (req, res) => {
  const opts = getTallyOptions(req);
  const groupFilter = typeof req.query.group === 'string' ? req.query.group.trim() : '';

  try {
    const rawXml = await postToTally(
      buildGetLedgersXml({ companyName: opts.companyName, groupFilter }),
      opts,
    );
    const ledgers = parseLedgersXml(rawXml);
    if (!groupFilter) {
      store.update((s) => {
        s.cache.ledgers = ledgers;
        s.cache.lastSyncedAt = new Date().toISOString();
        return s;
      });
    }
    res.json({ ok: true, source: 'tally', ledgers });
  } catch (err) {
    const cached = store.read().cache.ledgers;
    res.json({
      ok: true,
      source: 'cache',
      warning: err instanceof Error ? err.message : 'Showing cached ledgers while Tally is offline.',
      ledgers: cached,
    });
  }
});

app.post('/api/ledgers', async (req, res) => {
  const opts = getTallyOptions(req);
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const group = body.group === 'Sundry Creditors' ? 'Sundry Creditors' : 'Sundry Debtors';

  if (!name) {
    sendError(res, 400, 'Ledger name is required.');
    return;
  }

  const xml = buildCreateLedgerXml({
    companyName: opts.companyName,
    name,
    group,
    phone: String(body.phone || ''),
    email: String(body.email || ''),
    address: String(body.address || ''),
    stateName: String(body.stateName || ''),
    pincode: String(body.pincode || ''),
    gstin: String(body.gstin || ''),
    pan: String(body.pan || ''),
    openingBalancePaise: Number(body.openingBalancePaise || 0),
  });

  try {
    const rawXml = await postToTally(xml, opts);
    const result = parseTallyWriteResult(rawXml);
    if (!result.success) {
      sendError(res, 422, result.message, { tallyResult: result });
      return;
    }
    res.status(201).json({ ok: true, synced: true, tallyResult: result });
  } catch (err) {
    if (body.queueIfOffline !== false) {
      store.enqueueSyncItem({
        entityType: 'ledger',
        label: `Ledger: ${name} (${group})`,
        payload: { ...body, name, group },
      });
      res.status(202).json({
        ok: true,
        synced: false,
        queued: true,
        message: 'Tally is currently offline. Saved to Pending Sync Queue and will push when Tally opens.',
      });
      return;
    }
    sendError(res, 503, err instanceof Error ? err.message : 'Could not reach Tally.');
  }
});

/* ---------- 4. Stock Items (Products) ---------- */

app.get('/api/stock-items', async (req, res) => {
  const opts = getTallyOptions(req);
  try {
    const rawXml = await postToTally(buildGetStockItemsXml({ companyName: opts.companyName }), opts);
    const stockItems = parseStockItemsXml(rawXml);
    store.update((s) => {
      s.cache.stockItems = stockItems;
      s.cache.lastSyncedAt = new Date().toISOString();
      return s;
    });
    res.json({ ok: true, source: 'tally', stockItems });
  } catch (err) {
    const cached = store.read().cache.stockItems;
    res.json({
      ok: true,
      source: 'cache',
      warning: err instanceof Error ? err.message : 'Showing cached stock items while Tally is offline.',
      stockItems: cached,
    });
  }
});

app.post('/api/stock-items', async (req, res) => {
  const opts = getTallyOptions(req);
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) {
    sendError(res, 400, 'Stock item name is required.');
    return;
  }

  const xml = buildCreateStockItemXml({
    companyName: opts.companyName,
    name,
    group: String(body.group || 'Primary').trim() || 'Primary',
    unit: String(body.unit || 'Nos').trim() || 'Nos',
    hsn: String(body.hsn || '').trim(),
    gstRate: Number(body.gstRate ?? 18),
    openingQty: Number(body.openingQty ?? 0),
    openingRatePaise: Number(body.openingRatePaise ?? 0),
    taxability: String(body.taxability || 'Taxable'),
  });

  try {
    const rawXml = await postToTally(xml, opts);
    const result = parseTallyWriteResult(rawXml);
    if (!result.success) {
      sendError(res, 422, result.message, { tallyResult: result });
      return;
    }
    res.status(201).json({ ok: true, synced: true, tallyResult: result });
  } catch (err) {
    if (body.queueIfOffline !== false) {
      store.enqueueSyncItem({
        entityType: 'stock_item',
        label: `Stock Item: ${name}`,
        payload: { ...body, name },
      });
      res.status(202).json({
        ok: true,
        synced: false,
        queued: true,
        message: 'Tally is currently offline. Saved to Pending Sync Queue.',
      });
      return;
    }
    sendError(res, 503, err instanceof Error ? err.message : 'Could not reach Tally.');
  }
});

/* ---------- 5. Vouchers (Sales & Purchases) ---------- */

app.get('/api/vouchers', async (req, res) => {
  const opts = getTallyOptions(req);
  const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : '';
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : '';

  try {
    const rawXml = await postToTally(
      buildGetVouchersXml({ companyName: opts.companyName, fromDate, toDate }),
      opts,
    );
    const vouchers = parseVouchersXml(rawXml);
    store.update((s) => {
      s.cache.vouchers = vouchers;
      s.cache.lastSyncedAt = new Date().toISOString();
      return s;
    });
    res.json({ ok: true, source: 'tally', vouchers });
  } catch (err) {
    const cached = store.read().cache.vouchers;
    res.json({
      ok: true,
      source: 'cache',
      warning: err instanceof Error ? err.message : 'Showing cached vouchers while Tally is offline.',
      vouchers: cached,
    });
  }
});

app.post('/api/vouchers', async (req, res) => {
  const opts = getTallyOptions(req);
  const state = store.read();
  const voucher = req.body?.voucher || req.body;

  if (!voucher || !['sale', 'purchase'].includes(voucher.type)) {
    sendError(res, 400, 'Voucher type must be "sale" or "purchase".');
    return;
  }
  if (!Array.isArray(voucher.items) || voucher.items.length === 0) {
    sendError(res, 400, 'Voucher must contain at least one line item.');
    return;
  }

  const isSale = voucher.type === 'sale';
  const ledgerNames = {
    salesLedger: state.settings.ledgerNames.salesLedger,
    purchaseLedger: state.settings.ledgerNames.purchaseLedger,
    cgstLedger: isSale
      ? state.settings.ledgerNames.cgstLedger
      : state.settings.ledgerNames.inputCgstLedger,
    sgstLedger: isSale
      ? state.settings.ledgerNames.sgstLedger
      : state.settings.ledgerNames.inputSgstLedger,
    igstLedger: isSale
      ? state.settings.ledgerNames.igstLedger
      : state.settings.ledgerNames.inputIgstLedger,
    roundOffLedger: state.settings.ledgerNames.roundOffLedger,
  };

  const xml = buildCreateVoucherXml({
    companyName: opts.companyName,
    voucher,
    ledgerNames,
  });

  try {
    const rawXml = await postToTally(xml, opts);
    const result = parseTallyWriteResult(rawXml);
    if (!result.success) {
      sendError(res, 422, result.message, { tallyResult: result });
      return;
    }
    res.status(201).json({ ok: true, synced: true, tallyResult: result });
  } catch (err) {
    if (req.body?.queueIfOffline !== false) {
      const label = `${isSale ? 'Sales' : 'Purchase'} ${voucher.voucherNumber || ''} — ${voucher.partySnapshot?.name || ''}`.trim();
      store.enqueueSyncItem({
        entityType: 'voucher',
        label,
        payload: voucher,
      });
      res.status(202).json({
        ok: true,
        synced: false,
        queued: true,
        message: 'Tally is currently offline. Voucher saved to Pending Sync Queue and ready to sync when Tally opens.',
      });
      return;
    }
    sendError(res, 503, err instanceof Error ? err.message : 'Could not reach Tally.');
  }
});

/* ---------- 6. Pending Sync Queue ---------- */

app.get('/api/sync-queue', (_req, res) => {
  const state = store.read();
  res.json({ ok: true, queue: state.syncQueue });
});

app.post('/api/sync-queue/retry', async (req, res) => {
  const opts = getTallyOptions(req);
  const state = store.read();
  const pending = state.syncQueue.filter((item) => item.status !== 'synced');
  const results = [];

  for (const item of pending) {
    try {
      let xml = '';
      if (item.entityType === 'ledger') {
        xml = buildCreateLedgerXml({ companyName: opts.companyName, ...item.payload });
      } else if (item.entityType === 'stock_item') {
        xml = buildCreateStockItemXml({ companyName: opts.companyName, ...item.payload });
      } else if (item.entityType === 'voucher') {
        const isSale = item.payload?.type === 'sale';
        xml = buildCreateVoucherXml({
          companyName: opts.companyName,
          voucher: item.payload,
          ledgerNames: {
            salesLedger: state.settings.ledgerNames.salesLedger,
            purchaseLedger: state.settings.ledgerNames.purchaseLedger,
            cgstLedger: isSale
              ? state.settings.ledgerNames.cgstLedger
              : state.settings.ledgerNames.inputCgstLedger,
            sgstLedger: isSale
              ? state.settings.ledgerNames.sgstLedger
              : state.settings.ledgerNames.inputSgstLedger,
            igstLedger: isSale
              ? state.settings.ledgerNames.igstLedger
              : state.settings.ledgerNames.inputIgstLedger,
            roundOffLedger: state.settings.ledgerNames.roundOffLedger,
          },
        });
      }

      const rawXml = await postToTally(xml, opts);
      const parsed = parseTallyWriteResult(rawXml);
      results.push({ queueId: item.queueId, success: parsed.success, message: parsed.message });
    } catch (err) {
      results.push({
        queueId: item.queueId,
        success: false,
        message: err instanceof Error ? err.message : 'Connection failed.',
      });
    }
  }

  const next = store.update((s) => {
    for (const r of results) {
      const target = s.syncQueue.find((q) => q.queueId === r.queueId);
      if (target) {
        target.attempts += 1;
        target.updatedAt = new Date().toISOString();
        if (r.success) {
          target.status = 'synced';
          target.lastError = null;
        } else {
          target.status = 'failed';
          target.lastError = r.message;
        }
      }
    }
    return s;
  });

  res.json({ ok: true, results, queue: next.syncQueue });
});

app.delete('/api/sync-queue/:queueId', (req, res) => {
  const { queueId } = req.params;
  const next = store.update((s) => {
    s.syncQueue = s.syncQueue.filter((q) => q.queueId !== queueId);
    return s;
  });
  res.json({ ok: true, queue: next.syncQueue });
});

/* ---------- 7. Backups (Local Folder ZIP + Google Drive / OneDrive hooks) ---------- */

app.get('/api/backups/status', (_req, res) => {
  const state = store.read();
  res.json({
    ok: true,
    backup: state.settings.backup,
    cloudProviders: getCloudProviderStatus(config.cloud),
  });
});

app.post('/api/backups/run', async (req, res) => {
  const state = store.read();
  const body = req.body || {};
  const tallyDataPath =
    typeof body.tallyDataPath === 'string'
      ? body.tallyDataPath
      : state.settings.backup.tallyDataPath;
  const cloudFolderPath =
    typeof body.cloudFolderPath === 'string'
      ? body.cloudFolderPath
      : state.settings.backup.cloudFolderPath;

  if (!cloudFolderPath || !cloudFolderPath.trim()) {
    sendError(
      res,
      400,
      'Please enter your Google Drive Desktop, OneDrive, or local backup folder path first.',
    );
    return;
  }

  try {
    const result = await runLocalFolderBackup({
      tallyDataPath: tallyDataPath || '',
      cloudFolderPath,
      ledgers: body.ledgers || state.cache.ledgers,
      stockItems: body.stockItems || state.cache.stockItems,
      vouchers: body.vouchers || state.cache.vouchers,
      companyName: body.companyName || state.settings.companyName || 'TallyCompany',
      frontendSnapshot: body.frontendSnapshot || null,
    });

    const cloudUploads = [];
    if (body.uploadToGoogleDrive && result.primaryZipPath) {
      try {
        cloudUploads.push(await uploadToGoogleDrive(result.primaryZipPath, config.cloud.googleDrive));
      } catch (err) {
        result.warnings.push(err instanceof Error ? err.message : 'Google Drive API upload failed.');
      }
    }
    if (body.uploadToOneDrive && result.primaryZipPath) {
      try {
        cloudUploads.push(await uploadToOneDrive(result.primaryZipPath, config.cloud.oneDrive));
      } catch (err) {
        result.warnings.push(err instanceof Error ? err.message : 'OneDrive API upload failed.');
      }
    }

    const updated = store.update((s) => {
      s.settings.backup.tallyDataPath = tallyDataPath || '';
      s.settings.backup.cloudFolderPath = cloudFolderPath;
      s.settings.backup.lastBackupAt = result.createdAt;
      s.settings.backup.lastBackupFile = result.primaryZipName;
      s.settings.backup.history = [
        {
          backupId: result.backupId,
          createdAt: result.createdAt,
          destinationDir: result.destinationDir,
          primaryZipName: result.primaryZipName,
          includedTallyData: result.includedTallyData,
          fileCount: result.files.length,
          totalSizeBytes: result.files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0),
          warnings: result.warnings,
        },
        ...(s.settings.backup.history || []),
      ].slice(0, 20);
      return s;
    });

    res.json({
      ok: true,
      result,
      cloudUploads,
      backup: updated.settings.backup,
    });
  } catch (err) {
    sendError(res, 400, err instanceof Error ? err.message : 'Backup failed.');
  }
});

/* ---------- Error Handler ---------- */

app.use((err, _req, res, _next) => {
  const message = err instanceof Error ? err.message : 'Unexpected backend error';
  sendError(res, 500, message);
});

app.listen(config.port, () => {
  console.log(`TallyBridge backend proxy listening on http://localhost:${config.port}`);
  console.log(`Configured Tally HTTP Gateway: ${config.tallyUrl}`);
});
