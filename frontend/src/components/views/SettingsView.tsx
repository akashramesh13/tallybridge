import { useEffect, useState } from 'react';
import { RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import { INDIAN_STATES } from '../../data/indianStates';
import type { BackendSettings, SyncQueueItem } from '../../lib/api';
import { formatDateIN } from '../../lib/format';
import type { BusinessProfile } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface SettingsViewProps {
  business: BusinessProfile;
  backendSettings: BackendSettings | null;
  companies: Array<{ name: string; stateName?: string }>;
  tallyConnected: boolean;
  syncQueue: SyncQueueItem[];
  retryingSync: boolean;
  onSaveBusiness: (next: BusinessProfile) => void;
  onSaveBackendSettings: (next: Partial<BackendSettings>) => Promise<void>;
  onRetrySync: () => void;
  onDeleteQueueItem: (queueId: string) => void;
  onImportJsonBackup: (file: File) => void;
  onResetDemoData: () => void;
}

export function SettingsView({
  business,
  backendSettings,
  companies,
  tallyConnected,
  syncQueue,
  retryingSync,
  onSaveBusiness,
  onSaveBackendSettings,
  onRetrySync,
  onDeleteQueueItem,
  onImportJsonBackup,
  onResetDemoData,
}: SettingsViewProps) {
  const [form, setForm] = useState<BusinessProfile>(business);
  const [tallyUrl, setTallyUrl] = useState(backendSettings?.tallyUrl ?? 'http://localhost:9000');
  const [companyName, setCompanyName] = useState(backendSettings?.companyName ?? '');
  const [salesLedger, setSalesLedger] = useState(backendSettings?.ledgerNames.salesLedger ?? 'Sales Accounts');
  const [purchaseLedger, setPurchaseLedger] = useState(backendSettings?.ledgerNames.purchaseLedger ?? 'Purchase Accounts');
  const [cgstLedger, setCgstLedger] = useState(backendSettings?.ledgerNames.cgstLedger ?? 'Output CGST');
  const [sgstLedger, setSgstLedger] = useState(backendSettings?.ledgerNames.sgstLedger ?? 'Output SGST');
  const [igstLedger, setIgstLedger] = useState(backendSettings?.ledgerNames.igstLedger ?? 'Output IGST');

  useEffect(() => {
    setForm(business);
  }, [business]);

  useEffect(() => {
    if (!backendSettings) return;
    setTallyUrl(backendSettings.tallyUrl);
    setCompanyName(backendSettings.companyName);
    setSalesLedger(backendSettings.ledgerNames.salesLedger);
    setPurchaseLedger(backendSettings.ledgerNames.purchaseLedger);
    setCgstLedger(backendSettings.ledgerNames.cgstLedger);
    setSgstLedger(backendSettings.ledgerNames.sgstLedger);
    setIgstLedger(backendSettings.ledgerNames.igstLedger);
  }, [backendSettings]);

  function handleImageUpload(file: File, field: 'logoDataUrl' | 'signatureDataUrl') {
    if (file.size > 1_500_000) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateField(field, reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function updateField<K extends keyof BusinessProfile>(key: K, value: BusinessProfile[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-slate-900">
          Settings &amp; Tally Connection
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Configure your invoice header, UPI payment QR, Tally XML Gateway, and tax ledger mapping.
        </p>
      </div>

      {/* Tally Connection & Ledger Mapping */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onSaveBackendSettings({
            tallyUrl,
            companyName,
            ledgerNames: {
              salesLedger,
              purchaseLedger,
              cgstLedger,
              sgstLedger,
              igstLedger,
              inputCgstLedger: backendSettings?.ledgerNames.inputCgstLedger ?? 'Input CGST',
              inputSgstLedger: backendSettings?.ledgerNames.inputSgstLedger ?? 'Input SGST',
              inputIgstLedger: backendSettings?.ledgerNames.inputIgstLedger ?? 'Input IGST',
              roundOffLedger: backendSettings?.ledgerNames.roundOffLedger ?? 'Round Off',
            },
          });
        }}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900">Tally HTTP/XML Gateway</h2>
          <Badge tone={tallyConnected ? 'emerald' : 'red'}>
            {tallyConnected ? 'Connected' : 'Disconnected'}
          </Badge>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 leading-relaxed">
          <strong>How to enable in TallyPrime:</strong> Press <kbd className="px-1 bg-white border rounded">F1</kbd> Help → Settings → Connectivity → Client/Server Configuration → Set <em>TallyPrime acts as</em> to <strong>Both</strong> (or Server) and <strong>Port: 9000</strong>. Restart Tally.
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-turl" className="block text-sm font-medium text-slate-700 mb-1">
              Tally Server URL
            </label>
            <input
              id="set-turl"
              type="url"
              value={tallyUrl}
              onChange={(e) => setTallyUrl(e.target.value)}
              placeholder="http://localhost:9000"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="set-cname" className="block text-sm font-medium text-slate-700 mb-1">
              Active Tally Company
            </label>
            {companies.length > 0 ? (
              <select
                id="set-cname"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
              >
                {companies.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} {c.stateName ? `(${c.stateName})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="set-cname"
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Your open Tally company name"
                className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
              />
            )}
          </div>
          <div>
            <label htmlFor="set-sales-l" className="block text-xs font-semibold text-slate-600 mb-1">
              Sales Ledger Name in Tally
            </label>
            <input
              id="set-sales-l"
              type="text"
              value={salesLedger}
              onChange={(e) => setSalesLedger(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="set-pur-l" className="block text-xs font-semibold text-slate-600 mb-1">
              Purchase Ledger Name in Tally
            </label>
            <input
              id="set-pur-l"
              type="text"
              value={purchaseLedger}
              onChange={(e) => setPurchaseLedger(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="set-cgst-l" className="block text-xs font-semibold text-slate-600 mb-1">
              Output CGST Ledger
            </label>
            <input
              id="set-cgst-l"
              type="text"
              value={cgstLedger}
              onChange={(e) => setCgstLedger(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="set-sgst-l" className="block text-xs font-semibold text-slate-600 mb-1">
              Output SGST Ledger
            </label>
            <input
              id="set-sgst-l"
              type="text"
              value={sgstLedger}
              onChange={(e) => setSgstLedger(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="set-igst-l" className="block text-xs font-semibold text-slate-600 mb-1">
              Output IGST Ledger
            </label>
            <input
              id="set-igst-l"
              type="text"
              value={igstLedger}
              onChange={(e) => setIgstLedger(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Save Tally Connection
          </button>
        </div>
      </form>

      {/* Pending Sync Queue */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Pending Sync Queue ({syncQueue.filter((q) => q.status !== 'synced').length})
            </h2>
            <p className="text-xs text-slate-500">
              Items created while Tally was closed wait safely here until synced.
            </p>
          </div>
          <button
            type="button"
            disabled={retryingSync || syncQueue.every((q) => q.status === 'synced')}
            onClick={onRetrySync}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retryingSync ? 'animate-spin' : ''}`} />
            Retry Sync Now
          </button>
        </div>
        {syncQueue.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Sync queue is empty.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {syncQueue.map((item) => (
              <li key={item.queueId} className="px-6 py-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{item.label}</div>
                  <div className="text-xs text-slate-500">
                    {formatDateIN(item.createdAt.slice(0, 10))} · {item.attempts} attempt(s)
                    {item.lastError && <span className="text-red-600 ml-2">{item.lastError}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge
                    tone={
                      item.status === 'synced'
                        ? 'emerald'
                        : item.status === 'failed'
                          ? 'red'
                          : 'amber'
                    }
                  >
                    {item.status}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => onDeleteQueueItem(item.queueId)}
                    aria-label={`Remove ${item.label} from queue`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Business Header, Bank & UPI QR */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveBusiness(form);
        }}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <h2 className="font-display text-lg font-bold text-slate-900">
          Invoice Header, Bank Details &amp; Display
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="biz-name" className="block text-sm font-medium text-slate-700 mb-1">
              Business Name
            </label>
            <input
              id="biz-name"
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="biz-gstin" className="block text-sm font-medium text-slate-700 mb-1">
              Business GSTIN
            </label>
            <input
              id="biz-gstin"
              type="text"
              value={form.gstin}
              onChange={(e) => updateField('gstin', e.target.value.toUpperCase())}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase bg-white"
            />
          </div>
          <div>
            <label htmlFor="biz-state" className="block text-sm font-medium text-slate-700 mb-1">
              Home State
            </label>
            <select
              id="biz-state"
              value={form.stateCode}
              onChange={(e) => updateField('stateCode', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.code} — {st.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="biz-phone" className="block text-sm font-medium text-slate-700 mb-1">
              Phone
            </label>
            <input
              id="biz-phone"
              type="text"
              value={form.phone}
              onChange={(e) => updateField('phone', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="biz-addr" className="block text-sm font-medium text-slate-700 mb-1">
              Address
            </label>
            <input
              id="biz-addr"
              type="text"
              value={form.address}
              onChange={(e) => updateField('address', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="biz-bank" className="block text-sm font-medium text-slate-700 mb-1">
              Bank Name
            </label>
            <input
              id="biz-bank"
              type="text"
              value={form.bankName}
              onChange={(e) => updateField('bankName', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="biz-ac" className="block text-sm font-medium text-slate-700 mb-1">
              Account Number
            </label>
            <input
              id="biz-ac"
              type="text"
              value={form.accountNumber}
              onChange={(e) => updateField('accountNumber', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
          <div>
            <label htmlFor="biz-ifsc" className="block text-sm font-medium text-slate-700 mb-1">
              IFSC Code
            </label>
            <input
              id="biz-ifsc"
              type="text"
              value={form.ifsc}
              onChange={(e) => updateField('ifsc', e.target.value.toUpperCase())}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase bg-white"
            />
          </div>
          <div>
            <label htmlFor="biz-upi" className="block text-sm font-medium text-slate-700 mb-1">
              UPI ID (for printable Payment QR)
            </label>
            <input
              id="biz-upi"
              type="text"
              value={form.upiId}
              onChange={(e) => updateField('upiId', e.target.value)}
              placeholder="business@upi"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
            <div className="text-sm font-semibold text-slate-800">Company Logo (for Print &amp; PDF)</div>
            <p className="text-xs text-slate-500">Stored privately in this browser only — never pushed to Git.</p>
            {form.logoDataUrl && (
              <img src={form.logoDataUrl} alt="Uploaded company logo" className="h-14 object-contain rounded border border-slate-200 bg-white p-1" />
            )}
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload Logo
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImageUpload(f, 'logoDataUrl');
                    e.target.value = '';
                  }}
                />
              </label>
              {form.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => updateField('logoDataUrl', undefined)}
                  className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
            <div className="text-sm font-semibold text-slate-800">Authorised Signatory Image</div>
            <p className="text-xs text-slate-500">Printed above Authorised Signatory on PDF &amp; A4 bills.</p>
            {form.signatureDataUrl && (
              <img src={form.signatureDataUrl} alt="Uploaded signature" className="h-14 object-contain rounded border border-slate-200 bg-white p-1" />
            )}
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload Signature
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImageUpload(f, 'signatureDataUrl');
                    e.target.value = '';
                  }}
                />
              </label>
              {form.signatureDataUrl && (
                <button
                  type="button"
                  onClick={() => updateField('signatureDataUrl', undefined)}
                  className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-2">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.autoSavePdfOnServer)}
              onChange={(e) => updateField('autoSavePdfOnServer', e.target.checked)}
              className="w-4 h-4 accent-brand-600"
            />
            Auto-save PDF on server laptop when saving a bill (`backend/exports/pdfs/YYYY-MM/`)
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.showUpiQr}
              onChange={(e) => updateField('showUpiQr', e.target.checked)}
              className="w-4 h-4 accent-brand-600"
            />
            Enable optional UPI QR option on Sales Invoices
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.largeText}
              onChange={(e) => updateField('largeText', e.target.checked)}
              className="w-4 h-4 accent-brand-600"
            />
            Larger comfortable text size (recommended for elders)
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Restore JSON Backup
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportJsonBackup(file);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={onResetDemoData}
              className="px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
            >
              Reset Local Cache &amp; Re-sync
            </button>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Save Business Profile
          </button>
        </div>
      </form>
    </div>
  );
}
