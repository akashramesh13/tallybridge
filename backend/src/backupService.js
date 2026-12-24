import fs from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';

function formatTimestampForFile(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildVouchersCsv(vouchers) {
  const headers = [
    'Date',
    'Type',
    'Voucher No',
    'Party Name',
    'Reference',
    'Amount (INR)',
    'Narration',
  ];
  const rows = (vouchers || []).map((v) => [
    v.date || '',
    v.type || '',
    v.voucherNumber || '',
    v.partyName || v.partySnapshot?.name || '',
    v.reference || v.supplierInvoiceNumber || '',
    v.amountPaise !== undefined
      ? (v.amountPaise / 100).toFixed(2)
      : v.totals?.grandTotalPaise !== undefined
        ? (v.totals.grandTotalPaise / 100).toFixed(2)
        : '0.00',
    v.narration || v.notes || '',
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

function buildLedgersCsv(ledgers) {
  const headers = ['Name', 'Group', 'GSTIN', 'PAN', 'Phone', 'State', 'Address', 'Closing Balance (INR)'];
  const rows = (ledgers || []).map((l) => [
    l.name || '',
    l.parent || l.role || '',
    l.gstin || '',
    l.pan || '',
    l.phone || '',
    l.stateName || l.stateCode || '',
    l.address || '',
    l.closingBalancePaise !== undefined ? (l.closingBalancePaise / 100).toFixed(2) : '0.00',
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

function validateAbsoluteDir(rawPath, label) {
  const trimmed = String(rawPath ?? '').trim();
  if (!trimmed) return { ok: false, error: `${label} is required.` };
  if (trimmed.includes('\0')) return { ok: false, error: `${label} contains invalid characters.` };
  const resolved = path.resolve(trimmed);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) {
    return { ok: false, error: `${label} cannot be the filesystem root directory.` };
  }
  return { ok: true, resolved };
}

/**
 * Creates a timestamped backup inside `cloudFolderPath`:
 * 1. If `tallyDataPath` is provided and exists, zips the entire Tally `Data` folder (`.900` files etc.).
 * 2. Writes a structured JSON snapshot + CSV exports (vouchers & ledgers) right into the same backup folder.
 *
 * Returns exact metadata of generated files.
 */
export async function runLocalFolderBackup({
  tallyDataPath = '',
  cloudFolderPath,
  ledgers = [],
  stockItems = [],
  vouchers = [],
  companyName = '',
  frontendSnapshot = null,
}) {
  const destCheck = validateAbsoluteDir(cloudFolderPath, 'Backup destination folder');
  if (!destCheck.ok) {
    throw new Error(destCheck.error);
  }

  const destDir = destCheck.resolved;
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }
  const destStat = fs.statSync(destDir);
  if (!destStat.isDirectory()) {
    throw new Error('Backup destination path is not a directory.');
  }

  const stamp = formatTimestampForFile();
  const safeCompany = (companyName || 'TallyCompany')
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'TallyCompany';

  const generatedFiles = [];

  // 1. Export JSON snapshot (all vouchers, ledgers, stock items)
  const jsonFileName = `TallyBridge_${safeCompany}_${stamp}.json`;
  const jsonPath = path.join(destDir, jsonFileName);
  const snapshotPayload = {
    exportedAt: new Date().toISOString(),
    companyName: companyName || 'Local Snapshot',
    counts: {
      ledgers: ledgers.length,
      stockItems: stockItems.length,
      vouchers: vouchers.length,
    },
    ledgers,
    stockItems,
    vouchers,
    ...(frontendSnapshot ? { frontendSnapshot } : {}),
  };
  fs.writeFileSync(jsonPath, JSON.stringify(snapshotPayload, null, 2), 'utf8');
  generatedFiles.push({ name: jsonFileName, path: jsonPath, kind: 'json', sizeBytes: fs.statSync(jsonPath).size });

  // 2. Export CSV files for Excel / CA review
  const vouchersCsvName = `TallyBridge_Vouchers_${safeCompany}_${stamp}.csv`;
  const vouchersCsvPath = path.join(destDir, vouchersCsvName);
  fs.writeFileSync(vouchersCsvPath, buildVouchersCsv(vouchers), 'utf8');
  generatedFiles.push({
    name: vouchersCsvName,
    path: vouchersCsvPath,
    kind: 'csv',
    sizeBytes: fs.statSync(vouchersCsvPath).size,
  });

  const ledgersCsvName = `TallyBridge_Ledgers_${safeCompany}_${stamp}.csv`;
  const ledgersCsvPath = path.join(destDir, ledgersCsvName);
  fs.writeFileSync(ledgersCsvPath, buildLedgersCsv(ledgers), 'utf8');
  generatedFiles.push({
    name: ledgersCsvName,
    path: ledgersCsvPath,
    kind: 'csv',
    sizeBytes: fs.statSync(ledgersCsvPath).size,
  });

  // 3. Zip Tally Data folder (.900 files) if provided, plus include JSON/CSV summary inside the zip
  let zipFilePath = null;
  let includedTallyData = false;
  let warnings = [];

  if (tallyDataPath.trim()) {
    const srcCheck = validateAbsoluteDir(tallyDataPath, 'Tally Data folder');
    if (!srcCheck.ok) {
      warnings.push(srcCheck.error);
    } else if (!fs.existsSync(srcCheck.resolved) || !fs.statSync(srcCheck.resolved).isDirectory()) {
      warnings.push(`Tally Data folder not found at "${srcCheck.resolved}". Summary JSON/CSV backup was still saved.`);
    } else {
      const zipName = `TallyBackup_${safeCompany}_${stamp}.zip`;
      zipFilePath = path.join(destDir, zipName);
      await createZipArchive({
        outputZipPath: zipFilePath,
        tallyDataDir: srcCheck.resolved,
        extraFiles: [
          { name: jsonFileName, path: jsonPath },
          { name: vouchersCsvName, path: vouchersCsvPath },
          { name: ledgersCsvName, path: ledgersCsvPath },
        ],
      });
      includedTallyData = true;
      generatedFiles.unshift({
        name: zipName,
        path: zipFilePath,
        kind: 'zip',
        sizeBytes: fs.statSync(zipFilePath).size,
      });
    }
  } else {
    // Still create a neat summary ZIP containing JSON + CSVs for one-file portability
    const zipName = `TallyBridge_Summary_${safeCompany}_${stamp}.zip`;
    zipFilePath = path.join(destDir, zipName);
    await createZipArchive({
      outputZipPath: zipFilePath,
      tallyDataDir: null,
      extraFiles: [
        { name: jsonFileName, path: jsonPath },
        { name: vouchersCsvName, path: vouchersCsvPath },
        { name: ledgersCsvName, path: ledgersCsvPath },
      ],
    });
    generatedFiles.unshift({
      name: zipName,
      path: zipFilePath,
      kind: 'zip',
      sizeBytes: fs.statSync(zipFilePath).size,
    });
    warnings.push('No Tally Data directory path configured — created summary ZIP (JSON + CSV) without .900 files.');
  }

  return {
    backupId: `bk_${Date.now()}`,
    createdAt: new Date().toISOString(),
    destinationDir: destDir,
    primaryZipPath: zipFilePath,
    primaryZipName: zipFilePath ? path.basename(zipFilePath) : null,
    includedTallyData,
    files: generatedFiles,
    warnings,
  };
}

function createZipArchive({ outputZipPath, tallyDataDir, extraFiles }) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outputZipPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    output.on('close', () => resolve());
    output.on('error', (err) => reject(err));
    archive.on('error', (err) => reject(err));

    archive.pipe(output);

    if (tallyDataDir) {
      archive.directory(tallyDataDir, 'TallyData');
    }
    for (const file of extraFiles) {
      archive.file(file.path, { name: `Exports/${file.name}` });
    }

    archive.finalize();
  });
}
