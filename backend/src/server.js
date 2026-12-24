import fs from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { createLocalStore } from './localStore.js';
import {
  buildAlterStockItemXml,
  buildCancelVoucherXml,
  buildCreateLedgerXml,
  buildCreateStockItemXml,
  buildCreateVoucherXml,
  buildExportAllMastersXml,
  buildExportVouchersXml,
  buildGetCompaniesOnDiskXml,
  buildGetCompaniesXml,
  buildGetLedgersXml,
  buildGetStockItemsXml,
  buildGetVoucherDetailXml,
  buildGetVouchersXml,
  computeNextVoucherNumber,
  parseCompaniesOnDiskXml,
  parseCompaniesXml,
  parseLedgersXml,
  parseStockItemsXml,
  parseTallyWriteResult,
  parseVoucherDetailXml,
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
const store = createLocalStore(config.dataDir, {
  tallyUrl: config.tallyUrl,
  companyName: config.tallyCompanyName,
  ledgerNames: config.ledgerMapOverride || {},
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || config.allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} is not allowed by TallyBridge CORS policy.`));
    },
  }),
);
app.use(express.json({ limit: '20mb' }));

function getTallyOptions(req) {
  const state = store.read();
  return {
    tallyUrl: state.settings.tallyUrl || config.tallyUrl,
    companyName:
      typeof req.query.company === 'string' && req.query.company.trim()
        ? req.query.company.trim()
        : state.settings.companyName || config.tallyCompanyName || '',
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

function getDefaultFromDate(daysBack = 7) {
  const dt = new Date();
  dt.setDate(dt.getDate() - daysBack);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/* ---------- 1. Health & Live Tally Connection Status ---------- */
let lastDiskCompaniesFetchAt = 0;
const DISK_COMPANIES_TTL_MS = 60_000;

app.get('/api/status', async (req, res) => {
  const opts = getTallyOptions(req);
  const state = store.read();
  const pendingCount = state.syncQueue.filter((q) => q.status !== 'synced').length;

  try {
    const rawXml = await postToTally(buildGetCompaniesXml(), {
      tallyUrl: opts.tallyUrl,
      timeoutMs: Math.min(opts.timeoutMs, 4000),
    });
    const companies = parseCompaniesXml(rawXml);

    let companiesOnDisk = state.cache.companiesOnDisk || [];
    const shouldRefreshDisk =
      req.query.refresh === '1' ||
      companiesOnDisk.length === 0 ||
      Date.now() - lastDiskCompaniesFetchAt > DISK_COMPANIES_TTL_MS;

    if (shouldRefreshDisk) {
      // Brief pause prevents TallyPrime Silver's single-threaded HTTP server from resetting back-to-back sockets
      await new Promise((r) => setTimeout(r, 150));
      try {
        const diskXml = await postToTally(buildGetCompaniesOnDiskXml(), {
          tallyUrl: opts.tallyUrl,
          timeoutMs: Math.min(opts.timeoutMs, 6000),
        });
        const parsedDisk = parseCompaniesOnDiskXml(diskXml);
        if (parsedDisk.length > 0) {
          companiesOnDisk = parsedDisk;
          lastDiskCompaniesFetchAt = Date.now();
        }
      } catch {
        // Keep previous cached companiesOnDisk on transient reset
      }
    }

    const activeCompany =
      companies.find((c) => c.name === opts.companyName) || companies[0] || null;

    store.update((s) => {
      s.cache.companies = companies;
      s.cache.companiesOnDisk = companiesOnDisk;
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
      companiesOnDisk,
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
      companiesOnDisk: state.cache.companiesOnDisk || [],
      pendingSyncCount: pendingCount,
      lastSyncedAt: state.cache.lastSyncedAt,
      settings: state.settings,
      cloudProviders: getCloudProviderStatus(config.cloud),
    });
  }
});

/* ---------- 1b. Serve Configured Local Tally Logo & Signature Assets ---------- */
// Strictly serves ONLY the exact paths configured in backend/.env (TALLY_LOGO_PATH / TALLY_SIGN_PATH).
function sendConfiguredImage(res, filePath, label) {
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({
      ok: false,
      error: `${label} file is not readable on this computer (${filePath ? 'not found locally — upload in Settings if running over LAN' : 'not configured in backend/.env'}).`,
    });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.resolve(filePath));
}

app.get('/api/assets/logo', (_req, res) => {
  sendConfiguredImage(res, config.tallyLogoPath, 'Company logo');
});

app.get('/api/assets/signature', (_req, res) => {
  sendConfiguredImage(res, config.tallySignPath, 'Signature');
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

/* ---------- 3. Ledgers (Customers & Suppliers + Tax Ledgers) ---------- */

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
    gstRate: Number(body.gstRate ?? 5),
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

app.put('/api/stock-items', async (req, res) => {
  const opts = getTallyOptions(req);
  const body = req.body || {};
  const originalName = typeof body.originalName === 'string' ? body.originalName.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const targetName = originalName || name;
  const hsn = typeof body.hsn === 'string' ? body.hsn.trim() : '';
  const hsnOnly = Boolean(body.hsnOnly);

  if (!targetName) {
    sendError(res, 400, 'Stock item name is required.');
    return;
  }

  let xml;
  try {
    xml = buildAlterStockItemXml({
      companyName: opts.companyName,
      targetName,
      name: name || targetName,
      hsn,
      hsnOnly,
      group: typeof body.group === 'string' ? body.group.trim() : '',
      unit: typeof body.unit === 'string' ? body.unit.trim() : '',
      gstRate: body.gstRate !== undefined && body.gstRate !== null ? Number(body.gstRate) : null,
      taxability: typeof body.taxability === 'string' ? body.taxability : 'Taxable',
    });
  } catch (err) {
    sendError(res, 400, err instanceof Error ? err.message : 'Invalid stock item update.');
    return;
  }

  // Always update local cache immediately so offline UI stays consistent
  const applyLocalCacheUpdate = () => {
    store.update((s) => {
      const idx = s.cache.stockItems.findIndex(
        (item) => item.name.toLowerCase() === targetName.toLowerCase(),
      );
      if (idx >= 0) {
        const cur = s.cache.stockItems[idx];
        s.cache.stockItems[idx] = {
          ...cur,
          name: hsnOnly ? cur.name : name || cur.name,
          hsn: hsn || cur.hsn,
          group: !hsnOnly && body.group ? String(body.group).trim() : cur.group,
          unit: !hsnOnly && body.unit ? String(body.unit).trim() : cur.unit,
        };
      }
      return s;
    });
  };

  try {
    const rawXml = await postToTally(xml, opts);
    const result = parseTallyWriteResult(rawXml);
    if (!result.success) {
      sendError(res, 422, result.message, { tallyResult: result });
      return;
    }
    applyLocalCacheUpdate();
    res.json({ ok: true, synced: true, tallyResult: result });
  } catch (err) {
    applyLocalCacheUpdate();
    if (body.queueIfOffline !== false) {
      store.enqueueSyncItem({
        entityType: 'stock_item_alter',
        label: hsnOnly
          ? `Update HSN (${hsn}): ${targetName}`
          : `Update Stock Item: ${targetName}`,
        payload: {
          targetName,
          name: name || targetName,
          hsn,
          hsnOnly,
          group: typeof body.group === 'string' ? body.group.trim() : '',
          unit: typeof body.unit === 'string' ? body.unit.trim() : '',
          gstRate: body.gstRate !== undefined && body.gstRate !== null ? Number(body.gstRate) : null,
          taxability: typeof body.taxability === 'string' ? body.taxability : 'Taxable',
        },
      });
      res.status(202).json({
        ok: true,
        synced: false,
        queued: true,
        message: 'Tally is currently offline. Product update queued and will sync when Tally opens.',
      });
      return;
    }
    sendError(res, 503, err instanceof Error ? err.message : 'Could not reach Tally.');
  }
});

/* ---------- 5. Vouchers (Sales & Purchases) with single-flight coalescing & fast cache ---------- */
const voucherInFlight = new Map();
const VOUCHER_CACHE_TTL_MS = 60_000;
let lastVoucherFetchAt = 0;

app.get('/api/vouchers', async (req, res) => {
  const opts = getTallyOptions(req);
  const fromDate = typeof req.query.fromDate === 'string' && req.query.fromDate ? req.query.fromDate : getDefaultFromDate();
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : '';
  const forceRefresh = req.query.refresh === '1';

  const cached = store.read().cache.vouchers;
  const cacheIsFresh = !forceRefresh && !toDate && cached.length > 0 && Date.now() - lastVoucherFetchAt < VOUCHER_CACHE_TTL_MS;
  if (cacheIsFresh) {
    res.json({
      ok: true,
      source: 'cache',
      vouchers: cached,
      nextSale: computeNextVoucherNumber(cached, 'sale'),
      nextPurchase: computeNextVoucherNumber(cached, 'purchase'),
    });
    return;
  }

  const flightKey = `${opts.companyName}|${fromDate}|${toDate}`;
  try {
    let promise = voucherInFlight.get(flightKey);
    if (!promise) {
      promise = postToTally(
        buildGetVouchersXml({ companyName: opts.companyName, fromDate, toDate }),
        opts,
      )
        .then((rawXml) => parseVouchersXml(rawXml))
        .finally(() => voucherInFlight.delete(flightKey));
      voucherInFlight.set(flightKey, promise);
    }

    const vouchers = await promise;
    const nextSale = computeNextVoucherNumber(vouchers, 'sale');
    const nextPurchase = computeNextVoucherNumber(vouchers, 'purchase');
    lastVoucherFetchAt = Date.now();

    store.update((s) => {
      s.cache.vouchers = vouchers;
      s.cache.lastSyncedAt = new Date().toISOString();
      return s;
    });
    res.json({ ok: true, source: 'tally', vouchers, nextSale, nextPurchase });
  } catch (err) {
    const fallback = store.read().cache.vouchers;
    res.json({
      ok: true,
      source: 'cache',
      warning: err instanceof Error ? err.message : 'Showing cached vouchers while Tally is offline.',
      vouchers: fallback,
      nextSale: computeNextVoucherNumber(fallback, 'sale'),
      nextPurchase: computeNextVoucherNumber(fallback, 'purchase'),
    });
  }
});

/* ---------- 5b. Single Tally Voucher Detail (for Print / Duplicate of old Tally bills) ---------- */

app.get('/api/vouchers/detail', async (req, res) => {
  const opts = getTallyOptions(req);
  const voucherNumber = typeof req.query.voucherNumber === 'string' ? req.query.voucherNumber.trim() : '';
  const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
  if (!voucherNumber || !date) {
    sendError(res, 400, 'voucherNumber and date query parameters are required.');
    return;
  }

  try {
    const rawXml = await postToTally(
      buildGetVoucherDetailXml({ companyName: opts.companyName, voucherNumber, date }),
      opts,
    );
    const detail = parseVoucherDetailXml(rawXml);
    if (!detail) {
      sendError(res, 404, `Voucher "${voucherNumber}" not found in Tally for ${date}.`);
      return;
    }
    res.json({ ok: true, detail });
  } catch (err) {
    sendError(res, 503, err instanceof Error ? err.message : 'Could not fetch voucher detail from Tally.');
  }
});

/* ---------- 5c. Available Tax Methods / Ledgers from Tally ---------- */

app.get('/api/tax-ledgers', async (req, res) => {
  const opts = getTallyOptions(req);
  try {
    const rawXml = await postToTally(buildGetLedgersXml({ companyName: opts.companyName }), opts);
    const ledgers = parseLedgersXml(rawXml);
    const duties = ledgers.filter((l) => /duties|tax/i.test(l.parent)).map((l) => l.name);
    const salesAccounts = ledgers.filter((l) => /sales/i.test(l.parent)).map((l) => l.name);
    const purchaseAccounts = ledgers.filter((l) => /purchase/i.test(l.parent)).map((l) => l.name);
    res.json({ ok: true, source: 'tally', duties, salesAccounts, purchaseAccounts });
  } catch (err) {
    const cached = store.read().cache.ledgers;
    res.json({
      ok: true,
      source: 'cache',
      warning: err instanceof Error ? err.message : 'Using cached tax ledgers.',
      duties: cached.filter((l) => /duties|tax/i.test(l.parent)).map((l) => l.name),
      salesAccounts: cached.filter((l) => /sales/i.test(l.parent)).map((l) => l.name),
      purchaseAccounts: cached.filter((l) => /purchase/i.test(l.parent)).map((l) => l.name),
    });
  }
});

/* ---------- 5d. Safely Cancel a Voucher in Tally (keeps audit trail) ---------- */

app.post('/api/vouchers/cancel', async (req, res) => {
  const opts = getTallyOptions(req);
  const body = req.body || {};

  let xml;
  try {
    xml = buildCancelVoucherXml({
      companyName: opts.companyName,
      type: body.type === 'purchase' ? 'purchase' : 'sale',
      date: body.date,
      masterId: body.masterId,
      guid: body.guid,
      remoteId: body.remoteId,
      voucherNumber: body.voucherNumber,
    });
  } catch (err) {
    sendError(res, 400, err instanceof Error ? err.message : 'Invalid cancel request.');
    return;
  }

  try {
    const rawXml = await postToTally(xml, opts);
    const result = parseTallyWriteResult(rawXml);
    const cancelledOk =
      (result.altered > 0 || result.deleted > 0 || /cancelled/i.test(rawXml)) &&
      result.errors === 0 &&
      result.lineErrors.length === 0;
    if (!cancelledOk && !result.success) {
      sendError(res, 422, result.message, { tallyResult: result });
      return;
    }
    // Invalidate voucher cache so history refreshes cleanly
    lastVoucherFetchAt = 0;
    res.json({ ok: true, cancelled: true, tallyResult: result });
  } catch (err) {
    sendError(res, 503, err instanceof Error ? err.message : 'Could not reach Tally to cancel voucher.');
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

  const action = req.body?.action === 'Alter' ? 'Alter' : 'Create';
  let xml;
  try {
    xml = buildCreateVoucherXml({
      companyName: opts.companyName,
      voucher,
      ledgerNames: state.settings.ledgerNames,
      extensionConfig: {
        signName: config.tallySignName,
        signPath: config.tallySignPath,
      },
      action,
    });
  } catch (err) {
    sendError(res, 400, err instanceof Error ? err.message : 'Invalid voucher update request.');
    return;
  }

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
      const isSale = voucher.type === 'sale';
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
      } else if (item.entityType === 'stock_item_alter') {
        xml = buildAlterStockItemXml({ companyName: opts.companyName, ...item.payload });
      } else if (item.entityType === 'voucher') {
        xml = buildCreateVoucherXml({
          companyName: opts.companyName,
          voucher: item.payload,
          ledgerNames: state.settings.ledgerNames,
          extensionConfig: {
            signName: config.tallySignName,
            signPath: config.tallySignPath,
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

/* ---------- 7. Backups ---------- */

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

/* ---------- 7b. Local Backup — Export ALL Open Companies from Tally XML (Port 9000) ---------- */

function backupTimestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

app.post('/api/backups/tally-export', async (req, res) => {
  const opts = getTallyOptions(req);
  const body = req.body || {};
  const fromDate = typeof body.fromDate === 'string' && body.fromDate ? body.fromDate : getDefaultFromDate(365);
  const toDate = typeof body.toDate === 'string' ? body.toDate : '';

  try {
    const rawCompanies = await postToTally(buildGetCompaniesXml(), { ...opts, timeoutMs: 10000 });
    const openCompanies = parseCompaniesXml(rawCompanies);
    const targetCompanies = openCompanies.length > 0 ? openCompanies : [{ name: opts.companyName }];

    let companiesOnDisk = [];
    try {
      const diskXml = await postToTally(buildGetCompaniesOnDiskXml(), { ...opts, timeoutMs: 8000 });
      companiesOnDisk = parseCompaniesOnDiskXml(diskXml);
    } catch {
      companiesOnDisk = [];
    }

    const stamp = backupTimestamp();
    const zipName = `TallyBackup_AllCompanies_${stamp}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', () => {
      if (!res.headersSent) {
        sendError(res, 500, 'Failed to build Tally backup archive.');
      }
    });
    archive.pipe(res);

    const exportedList = [];
    for (const cmp of targetCompanies) {
      if (!cmp?.name) continue;
      const folder = cmp.name.replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 48) || 'Company';
      const mastersXml = await postToTally(
        buildExportAllMastersXml({ companyName: cmp.name }),
        { ...opts, timeoutMs: 30000 },
      );
      const vouchersXml = await postToTally(
        buildExportVouchersXml({ companyName: cmp.name, fromDate, toDate }),
        { ...opts, timeoutMs: 45000 },
      );
      archive.append(mastersXml, { name: `${folder}/Masters.xml` });
      archive.append(vouchersXml, { name: `${folder}/Vouchers.xml` });
      exportedList.push({ name: cmp.name, folder });
    }

    archive.append(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          fromDate,
          toDate: toDate || 'latest',
          exportedOpenCompanies: exportedList,
          allCompaniesOnDisk: companiesOnDisk,
          note: 'Closed companies on disk cannot be exported via Tally XML port 9000 — use Local Data Folder (.900) backup to include closed companies too.',
        },
        null,
        2,
      ),
      { name: 'backup-manifest.json' },
    );

    await archive.finalize();
  } catch (err) {
    sendError(res, 503, err instanceof Error ? err.message : 'Tally XML export failed.');
  }
});

/* ---------- 8. Server-side PDF Saving & Month ZIP Archiving ---------- */

function sanitizePdfFilename(raw) {
  const base = path.basename(String(raw || 'invoice.pdf')).replace(/[^a-zA-Z0-9._-]+/g, '_');
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function sanitizeMonthFolder(raw) {
  const m = /^(\d{4}-\d{2})$/.exec(String(raw || '').trim());
  return m ? m[1] : new Date().toISOString().slice(0, 7);
}

app.post('/api/pdfs/save', (req, res) => {
  const body = req.body || {};
  const pdfBase64 = typeof body.pdfBase64 === 'string' ? body.pdfBase64 : '';
  if (!pdfBase64) {
    sendError(res, 400, 'pdfBase64 is required.');
    return;
  }
  const monthFolder = sanitizeMonthFolder(body.month);
  const fileName = sanitizePdfFilename(body.filename);
  const targetDir = path.join(config.pdfExportDir, monthFolder);
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, fileName);

  // Confirm resolved path stays strictly inside config.pdfExportDir
  if (!targetPath.startsWith(path.resolve(config.pdfExportDir))) {
    sendError(res, 400, 'Invalid output path.');
    return;
  }

  const cleanBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  fs.writeFileSync(targetPath, buffer);

  res.status(201).json({
    ok: true,
    savedPath: targetPath,
    fileName,
    sizeBytes: buffer.length,
  });
});

app.post('/api/pdfs/zip', async (req, res) => {
  const body = req.body || {};
  const files = Array.isArray(body.files) ? body.files : [];
  if (files.length === 0) {
    sendError(res, 400, 'No PDF files provided.');
    return;
  }
  const monthFolder = sanitizeMonthFolder(body.month);
  const zipName = `TallyBridge_Bills_${monthFolder}.zip`;

  // Also keep a copy inside config.pdfExportDir/<month>/ when saveOnServer is true
  const targetDir = path.join(config.pdfExportDir, monthFolder);
  if (body.saveOnServer) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.on('error', () => {
    if (!res.headersSent) {
      sendError(res, 500, 'Could not build PDF ZIP archive.');
    }
  });
  archive.pipe(res);

  for (const f of files) {
    if (!f || typeof f.pdfBase64 !== 'string') continue;
    const fname = sanitizePdfFilename(f.filename);
    const clean = f.pdfBase64.replace(/^data:application\/pdf;base64,/, '');
    const buf = Buffer.from(clean, 'base64');
    archive.append(buf, { name: fname });
    if (body.saveOnServer) {
      fs.writeFileSync(path.join(targetDir, fname), buf);
    }
  }
  await archive.finalize();
});

app.use((err, _req, res, _next) => {
  const message = err instanceof Error ? err.message : 'Unexpected backend error';
  sendError(res, 500, message);
});

app.listen(config.port, () => {
  console.log(`TallyBridge backend proxy listening on http://localhost:${config.port}`);
  console.log(`Configured Tally HTTP Gateway: ${config.tallyUrl} (Company: ${config.tallyCompanyName})`);
});
