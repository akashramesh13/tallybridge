import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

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

export const config = {
  port: parsePositiveInt(process.env.PORT, 3001),
  tallyUrl: (process.env.TALLY_URL || 'http://localhost:9000').replace(/\/+$/, ''),
  tallyTimeoutMs: parsePositiveInt(process.env.TALLY_TIMEOUT_MS, 6000),
  allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS),
  dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT_DIR, 'data'),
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
