import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

/** Zero-dependency .env loader compatible with Node.js 18+ (does not overwrite existing process.env). */
function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv(path.join(ROOT_DIR, '.env'));

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOrigins(raw) {
  if (!raw || !raw.trim()) {
    return ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function parseLedgerMapJson(raw) {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    console.warn('Warning: TALLY_LEDGER_MAP_JSON in backend/.env is not valid JSON; using defaults.');
    return null;
  }
}

export const config = {
  port: parsePositiveInt(process.env.PORT, 3001),
  tallyUrl: (process.env.TALLY_URL || 'http://localhost:9000').replace(/\/+$/, ''),
  tallyCompanyName: (process.env.TALLY_COMPANY_NAME || '').trim(),
  tallyTimeoutMs: parsePositiveInt(process.env.TALLY_TIMEOUT_MS, 15000),
  tallySignName: (process.env.TALLY_SIGN_NAME || '').trim(),
  tallySignPath: (process.env.TALLY_SIGN_PATH || '').trim(),
  tallyLogoPath: (process.env.TALLY_LOGO_PATH || '').trim(),
  ledgerMapOverride: parseLedgerMapJson(process.env.TALLY_LEDGER_MAP_JSON),
  allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS),
  dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT_DIR, 'data'),
  pdfExportDir: process.env.PDF_EXPORT_DIR
    ? path.resolve(process.env.PDF_EXPORT_DIR)
    : path.join(ROOT_DIR, 'exports', 'pdfs'),
  cloud: {
    googleDrive: {
      clientId: process.env.GOOGLE_DRIVE_CLIENT_ID || '',
      accessToken: process.env.GOOGLE_DRIVE_ACCESS_TOKEN || '',
      folderId: process.env.GOOGLE_DRIVE_FOLDER_ID || '',
    },
    oneDrive: {
      clientId: process.env.ONEDRIVE_CLIENT_ID || '',
      accessToken: process.env.ONEDRIVE_ACCESS_TOKEN || '',
      folderPath: process.env.ONEDRIVE_FOLDER_PATH || '/TallyBackups',
    },
  },
};
