import { useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Cloud,
  Download,
  FolderArchive,
  HardDriveUpload,
  ShieldCheck,
} from 'lucide-react';
import type { BackendSettings, CloudProviderStatus } from '../../lib/api';
import { formatDateIN } from '../../lib/format';
import type { AppState } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface BackupsViewProps {
  appState: AppState;
  backendSettings: BackendSettings | null;
  cloudProviders: CloudProviderStatus | null;
  onRunBackup: (payload: {
    tallyDataPath: string;
    cloudFolderPath: string;
    uploadToGoogleDrive: boolean;
    uploadToOneDrive: boolean;
  }) => Promise<void>;
  onExportTallyXml: () => Promise<void>;
  onSaveReminder: (enabled: boolean, time: string, tallyDataPath: string, cloudFolderPath: string) => Promise<void>;
  onDownloadLocalJson: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupsView({
  appState,
  backendSettings,
  cloudProviders,
  onRunBackup,
  onExportTallyXml,
  onSaveReminder,
  onDownloadLocalJson,
}: BackupsViewProps) {
  const [tallyDataPath, setTallyDataPath] = useState(
    backendSettings?.backup.tallyDataPath ?? '',
  );
  const [cloudFolderPath, setCloudFolderPath] = useState(
    backendSettings?.backup.cloudFolderPath ?? '',
  );
  const [reminderEnabled, setReminderEnabled] = useState(
    backendSettings?.backup.dailyReminderEnabled ?? true,
  );
  const [reminderTime, setReminderTime] = useState(
    backendSettings?.backup.dailyReminderTime ?? '20:00',
  );
  const [uploadGoogle, setUploadGoogle] = useState(false);
  const [uploadOneDrive, setUploadOneDrive] = useState(false);
  const [running, setRunning] = useState(false);
  const [exportingXml, setExportingXml] = useState(false);

  useEffect(() => {
    if (!backendSettings) return;
    setTallyDataPath(backendSettings.backup.tallyDataPath || '');
    setCloudFolderPath(backendSettings.backup.cloudFolderPath || '');
    setReminderEnabled(backendSettings.backup.dailyReminderEnabled);
    setReminderTime(backendSettings.backup.dailyReminderTime || '20:00');
  }, [backendSettings]);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    try {
      await onRunBackup({
        tallyDataPath,
        cloudFolderPath,
        uploadToGoogleDrive: uploadGoogle,
        uploadToOneDrive: uploadOneDrive,
      });
    } finally {
      setRunning(false);
    }
  }

  const history = backendSettings?.backup.history ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Backups &amp; Cloud Safety
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Keep a timestamped ZIP of your Tally Data (`.900` files) plus JSON/CSV reports in Google Drive or OneDrive.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingXml}
            onClick={async () => {
              setExportingXml(true);
              try {
                await onExportTallyXml();
              } finally {
                setExportingXml(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {exportingXml ? 'Exporting from Tally…' : 'Export Tally XML Backup (ZIP)'}
          </button>
          <button
            type="button"
            onClick={onDownloadLocalJson}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download Browser Snapshot
          </button>
        </div>
      </div>

      {/* Option 1: One-Click Local Cloud Folder Backup */}
      <form
        onSubmit={handleRun}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5"
      >
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
            <FolderArchive className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Option 1: One-Click Google Drive / OneDrive Folder Backup
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Point to your synced desktop folder (Google Drive Desktop or OneDrive automatically uploads everything dropped inside).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="bk-tally-dir" className="block text-sm font-medium text-slate-700 mb-1">
              Tally Data Folder Path (optional, zips `.900` files)
            </label>
            <input
              id="bk-tally-dir"
              type="text"
              value={tallyDataPath}
              onChange={(e) => setTallyDataPath(e.target.value)}
              placeholder="e.g. C:\TallyPrime\Data\10000"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
            <p className="text-xs text-slate-500 mt-1">
              Leave blank to back up only the JSON/CSV summary ZIP from TallyBridge.
            </p>
          </div>

          <div>
            <label htmlFor="bk-cloud-dir" className="block text-sm font-medium text-slate-700 mb-1">
              Google Drive / OneDrive Backup Folder <span className="text-red-600">*</span>
            </label>
            <input
              id="bk-cloud-dir"
              required
              type="text"
              value={cloudFolderPath}
              onChange={(e) => setCloudFolderPath(e.target.value)}
              placeholder="e.g. C:\Users\Parent\Google Drive\TallyBackups"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
            <p className="text-xs text-slate-500 mt-1">
              On Mac: e.g. `/Users/name/Library/CloudStorage/GoogleDrive-.../TallyBackups`
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!cloudProviders?.googleDrive.configured}
                checked={uploadGoogle}
                onChange={(e) => setUploadGoogle(e.target.checked)}
                className="accent-brand-600"
              />
              Also upload via Google Drive API
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!cloudProviders?.oneDrive.configured}
                checked={uploadOneDrive}
                onChange={(e) => setUploadOneDrive(e.target.checked)}
                className="accent-brand-600"
              />
              Also upload via OneDrive API
            </label>
          </div>

          <button
            type="submit"
            disabled={running || !cloudFolderPath.trim()}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold shadow-sm cursor-pointer"
          >
            <HardDriveUpload className="w-4 h-4" />
            {running ? 'Creating ZIP Backup…' : 'Backup Now'}
          </button>
        </div>

        <div className="text-xs text-slate-500 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          Current snapshot includes {appState.vouchers.length} vouchers, {appState.parties.length} parties, and {appState.products.length} products.
        </div>
      </form>

      {/* Option 2: Direct Cloud OAuth Hooks + Daily Reminder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-5 h-5 text-sky-600" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Option 2: Direct Cloud API Setup (Optional)
            </h2>
          </div>

          <div className="space-y-3 text-sm">
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Google Drive API v3</span>
                <Badge tone={cloudProviders?.googleDrive.configured ? 'emerald' : 'slate'}>
                  {cloudProviders?.googleDrive.configured ? 'Configured' : 'Not set'}
                </Badge>
              </div>
              <p className="text-xs text-slate-600">
                {cloudProviders?.googleDrive.docsNote ??
                  'Set GOOGLE_DRIVE_ACCESS_TOKEN in backend/.env to enable direct uploads.'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Microsoft OneDrive (Graph API)</span>
                <Badge tone={cloudProviders?.oneDrive.configured ? 'emerald' : 'slate'}>
                  {cloudProviders?.oneDrive.configured ? 'Configured' : 'Not set'}
                </Badge>
              </div>
              <p className="text-xs text-slate-600">
                {cloudProviders?.oneDrive.docsNote ??
                  'Set ONEDRIVE_ACCESS_TOKEN in backend/.env to enable direct uploads.'}
              </p>
            </div>
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <BellRing className="w-5 h-5 text-amber-600" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Daily Backup Reminder
            </h2>
          </div>
          <label className="flex items-center gap-3 cursor-pointer text-sm text-slate-800">
            <input
              type="checkbox"
              checked={reminderEnabled}
              onChange={(e) => setReminderEnabled(e.target.checked)}
              className="w-4 h-4 accent-brand-600"
            />
            Show a gentle reminder before closing shop each evening
          </label>
          <div className="flex items-center gap-3">
            <label htmlFor="bk-time" className="text-sm font-medium text-slate-700">
              Reminder time:
            </label>
            <input
              id="bk-time"
              type="time"
              value={reminderTime}
              onChange={(e) => setReminderTime(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            />
            <button
              type="button"
              onClick={() => void onSaveReminder(reminderEnabled, reminderTime, tallyDataPath, cloudFolderPath)}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
            >
              Save Schedule
            </button>
          </div>
        </section>
      </div>

      {/* Backup History */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-bold text-slate-900">Recent Backups</h2>
        </div>
        {history.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            No backups created yet. Enter your Drive or OneDrive folder path above and click Backup Now.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {history.map((item) => (
              <li key={item.backupId} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                      {item.primaryZipName || 'Backup archive'}
                    </div>
                    <div className="text-xs text-slate-500 truncate">{item.destinationDir}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <Badge tone={item.includedTallyData ? 'emerald' : 'slate'}>
                    {item.includedTallyData ? '.900 Data + Summary' : 'Summary Only'}
                  </Badge>
                  <span className="text-xs font-medium text-slate-600 tabular-nums">
                    {formatBytes(item.totalSizeBytes)}
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {formatDateIN(item.createdAt.slice(0, 10))}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
