import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderArchive,
  HardDriveUpload,
  Building2,
} from 'lucide-react';
import type { BackendSettings, TallyCompanyInfo, TallyCompanyOnDiskInfo } from '../../lib/api';
import { formatDateIN } from '../../lib/format';
import { Badge } from '../ui/Badge';

interface BackupsViewProps {
  backendSettings: BackendSettings | null;
  companies: TallyCompanyInfo[];
  companiesOnDisk: TallyCompanyOnDiskInfo[];
  tallyConnected: boolean;
  onRunBackup: (payload: {
    tallyDataPath: string;
    cloudFolderPath: string;
  }) => Promise<void>;
  onExportTallyXml: () => Promise<void>;
  onDownloadLocalJson: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function nowStampLabel(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
}

export function BackupsView({
  backendSettings,
  companies,
  companiesOnDisk,
  tallyConnected,
  onRunBackup,
  onExportTallyXml,
  onDownloadLocalJson,
}: BackupsViewProps) {
  const [tallyDataPath, setTallyDataPath] = useState(
    backendSettings?.backup.tallyDataPath ?? '',
  );
  const [localFolderPath, setLocalFolderPath] = useState(
    backendSettings?.backup.cloudFolderPath ?? '',
  );
  const [running, setRunning] = useState(false);
  const [exportingXml, setExportingXml] = useState(false);

  useEffect(() => {
    if (!backendSettings) return;
    setTallyDataPath(backendSettings.backup.tallyDataPath || '');
    setLocalFolderPath(backendSettings.backup.cloudFolderPath || '');
  }, [backendSettings]);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    try {
      await onRunBackup({
        tallyDataPath,
        cloudFolderPath: localFolderPath,
      });
    } finally {
      setRunning(false);
    }
  }

  const history = backendSettings?.backup.history ?? [];
  const stampPreview = nowStampLabel();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Local Backups
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Save a timestamped backup of all companies present in Tally — right on your computer.
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadLocalJson}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Download JSON Snapshot
        </button>
      </div>

      {/* Live Company Summary */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-brand-700" />
          <h2 className="font-display text-base font-bold text-slate-900">
            Companies Found in Tally ({companiesOnDisk.length || companies.length})
          </h2>
        </div>

        {companiesOnDisk.length > 0 ? (
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {companiesOnDisk.map((c) => {
              const isOpen = companies.some(
                (oc) => oc.name.toLowerCase() === c.name.toLowerCase() && (oc.startingFrom === c.startingFrom || !c.startingFrom),
              );
              return (
                <li
                  key={`${c.companyNumber}-${c.name}`}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{c.name}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      #{c.companyNumber} · {c.startingFrom ? formatDateIN(c.startingFrom) : ''}
                    </div>
                  </div>
                  <Badge tone={isOpen ? 'emerald' : 'slate'}>{isOpen ? 'Open' : 'On Disk'}</Badge>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">
            {tallyConnected ? 'Open companies detected and ready for backup.' : 'Connect to TallyPrime to list all companies on disk.'}
          </p>
        )}
      </section>

      {/* Option 1: One-click Backup ALL Open Companies via Tally XML */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="font-display text-lg font-bold text-slate-900">
            1. Backup Open Companies (ZIP via Tally Port 9000)
          </h2>
          <p className="text-sm text-slate-600">
            Exports <strong>Masters.xml</strong> + <strong>Vouchers.xml</strong> for all open companies into{' '}
            <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded font-mono">
              TallyBackup_AllCompanies_{stampPreview}.zip
            </code>
            . Lets you choose the exact save folder on Chrome/Edge.
          </p>
        </div>
        <button
          type="button"
          disabled={!tallyConnected || exportingXml}
          onClick={async () => {
            setExportingXml(true);
            try {
              await onExportTallyXml();
            } finally {
              setExportingXml(false);
            }
          }}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold shadow-sm cursor-pointer shrink-0"
        >
          <Download className="w-4 h-4" />
          {exportingXml ? 'Exporting All…' : 'Backup Open Companies (ZIP)'}
        </button>
      </section>

      {/* Option 2: Backup ENTIRE Tally Data Folder (.900 files — ALL open + closed companies!) */}
      <form
        onSubmit={handleRun}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <FolderArchive className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              2. Backup Entire Tally Data Folder (ALL Companies — Open &amp; Closed)
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Zips every company&apos;s <code className="text-xs bg-slate-100 px-1 rounded">.900</code> folder inside your Tally <strong>Data</strong> directory (including closed/previous-year companies) stamped with today&apos;s date &amp; time.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="bk-tally-dir" className="block text-sm font-medium text-slate-700 mb-1">
              Tally Data Folder (parent folder containing 10000, 10001…)
            </label>
            <input
              id="bk-tally-dir"
              type="text"
              value={tallyDataPath}
              onChange={(e) => setTallyDataPath(e.target.value)}
              placeholder="e.g. C:\Users\Public\TallyPrime\Data"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div>
            <label htmlFor="bk-local-dir" className="block text-sm font-medium text-slate-700 mb-1">
              Save Backup To (Local Folder) <span className="text-red-600">*</span>
            </label>
            <input
              id="bk-local-dir"
              required
              type="text"
              value={localFolderPath}
              onChange={(e) => setLocalFolderPath(e.target.value)}
              placeholder="e.g. D:\TallyBackups"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <span className="text-xs text-slate-500">
            Backup file: <strong className="font-mono">TallyBackup_ALL_{stampPreview}.zip</strong>
          </span>
          <button
            type="submit"
            disabled={running || !localFolderPath.trim()}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
          >
            <HardDriveUpload className="w-4 h-4" />
            {running ? 'Creating Backup ZIP…' : 'Backup All Companies Now'}
          </button>
        </div>
      </form>

      {/* Backup History */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-bold text-slate-900">Recent Local Backups</h2>
        </div>
        {history.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            No backups created yet.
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
                    {item.includedTallyData ? 'Full .900 Data' : 'Summary Only'}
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
