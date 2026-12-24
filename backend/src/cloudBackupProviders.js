/**
 * cloudBackupProviders.js
 *
 * Modular hooks for uploading TallyBridge backup archives directly to Google Drive API v3
 * or Microsoft OneDrive (Graph API) via OAuth 2.0 bearer tokens.
 *
 * Security notes:
 * - Access tokens are supplied strictly via environment variables on the local backend
 *   (never hardcoded or stored in frontend localStorage).
 * - When unconfigured, providers report `{ configured: false }` clearly instead of faking uploads.
 */

import fs from 'node:fs';
import path from 'node:path';

export function getCloudProviderStatus(cloudConfig) {
  return {
    googleDrive: {
      configured: Boolean(cloudConfig?.googleDrive?.accessToken),
      hasClientId: Boolean(cloudConfig?.googleDrive?.clientId),
      folderId: cloudConfig?.googleDrive?.folderId || 'root',
      docsNote:
        'Set GOOGLE_DRIVE_ACCESS_TOKEN (and optional GOOGLE_DRIVE_FOLDER_ID) in backend/.env to enable direct API uploads.',
    },
    oneDrive: {
      configured: Boolean(cloudConfig?.oneDrive?.accessToken),
      hasClientId: Boolean(cloudConfig?.oneDrive?.clientId),
      folderPath: cloudConfig?.oneDrive?.folderPath || '/TallyBackups',
      docsNote:
        'Set ONEDRIVE_ACCESS_TOKEN (and optional ONEDRIVE_FOLDER_PATH) in backend/.env to enable direct Graph API uploads.',
    },
  };
}

/**
 * Upload a local .zip archive to Google Drive using multipart REST API v3.
 */
export async function uploadToGoogleDrive(filePath, googleConfig) {
  if (!googleConfig?.accessToken) {
    throw new Error('Google Drive API is not configured. Set GOOGLE_DRIVE_ACCESS_TOKEN in backend/.env.');
  }
  const fileName = path.basename(filePath);
  const fileBytes = fs.readFileSync(filePath);
  const metadata = {
    name: fileName,
    ...(googleConfig.folderId ? { parents: [googleConfig.folderId] } : {}),
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', new Blob([fileBytes], { type: 'application/zip' }), fileName);

  const response = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${googleConfig.accessToken}`,
      },
      body: form,
      signal: AbortSignal.timeout(30000),
    },
  );

  if (!response.ok) {
    throw new Error(`Google Drive upload failed with HTTP ${response.status}`);
  }
  const data = await response.json();
  return { provider: 'googleDrive', fileId: data.id, fileName: data.name || fileName };
}

/**
 * Upload a local .zip archive to OneDrive via Microsoft Graph simple upload API.
 */
export async function uploadToOneDrive(filePath, oneDriveConfig) {
  if (!oneDriveConfig?.accessToken) {
    throw new Error('OneDrive API is not configured. Set ONEDRIVE_ACCESS_TOKEN in backend/.env.');
  }
  const fileName = path.basename(filePath);
  const folder = String(oneDriveConfig.folderPath || '/TallyBackups')
    .replace(/^\/+|\/+$/g, '');
  const fileBytes = fs.readFileSync(filePath);
  const remotePath = encodeURI(`${folder}/${fileName}`);

  const response = await fetch(
    `https://graph.microsoft.com/v1.0/me/drive/root:/${remotePath}:/content`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${oneDriveConfig.accessToken}`,
        'Content-Type': 'application/zip',
      },
      body: fileBytes,
      signal: AbortSignal.timeout(30000),
    },
  );

  if (!response.ok) {
    throw new Error(`OneDrive upload failed with HTTP ${response.status}`);
  }
  const data = await response.json();
  return { provider: 'oneDrive', fileId: data.id, fileName: data.name || fileName };
}
