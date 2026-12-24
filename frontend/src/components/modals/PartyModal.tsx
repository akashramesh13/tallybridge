import { useEffect, useState } from 'react';
import { INDIAN_STATES } from '../../data/indianStates';
import { createId, parseRupeesToPaise, paiseToRupeeInput } from '../../lib/format';
import { extractStateCodeFromGstin, validateGstin } from '../../lib/gstin';
import type { Party, PartyRole } from '../../types/domain';
import { Dialog } from '../ui/Dialog';

interface PartyModalProps {
  open: boolean;
  onClose: () => void;
  defaultRole?: PartyRole;
  initialName?: string;
  editingParty?: Party | null;
  defaultStateCode: string;
  onSave: (party: Party, syncToTally: boolean) => Promise<void> | void;
  tallyConnected: boolean;
}

export function PartyModal({
  open,
  onClose,
  defaultRole = 'customer',
  initialName = '',
  editingParty = null,
  defaultStateCode,
  onSave,
  tallyConnected,
}: PartyModalProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<PartyRole>(defaultRole);
  const [gstin, setGstin] = useState('');
  const [pan, setPan] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [stateCode, setStateCode] = useState(defaultStateCode);
  const [openingBalance, setOpeningBalance] = useState('');
  const [notes, setNotes] = useState('');
  const [syncToTally, setSyncToTally] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingParty) {
      setName(editingParty.name);
      setRole(editingParty.role);
      setGstin(editingParty.gstin);
      setPan(editingParty.pan);
      setPhone(editingParty.phone);
      setEmail(editingParty.email);
      setAddress(editingParty.address);
      setCity(editingParty.city);
      setPincode(editingParty.pincode);
      setStateCode(editingParty.stateCode);
      setOpeningBalance(
        editingParty.openingBalancePaise ? paiseToRupeeInput(editingParty.openingBalancePaise) : '',
      );
      setNotes(editingParty.notes);
      setSyncToTally(false);
    } else {
      setName(initialName);
      setRole(defaultRole);
      setGstin('');
      setPan('');
      setPhone('');
      setEmail('');
      setAddress('');
      setCity('');
      setPincode('');
      setStateCode(defaultStateCode);
      setOpeningBalance('');
      setNotes('');
      setSyncToTally(true);
    }
  }, [open, editingParty, defaultRole, initialName, defaultStateCode]);

  const gstCheck = validateGstin(gstin);

  function handleGstinChange(raw: string) {
    const upper = raw.toUpperCase();
    setGstin(upper);
    const detectedState = extractStateCodeFromGstin(upper);
    if (detectedState) {
      setStateCode(detectedState);
    }
    if (upper.length >= 12 && !pan) {
      setPan(upper.slice(2, 12));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !gstCheck.valid) return;
    setSaving(true);
    try {
      const party: Party = {
        id: editingParty?.id ?? createId('pty'),
        name: name.trim(),
        role,
        gstin: gstCheck.normalized,
        pan: pan.trim().toUpperCase() || gstCheck.pan || '',
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        city: city.trim(),
        pincode: pincode.trim(),
        stateCode,
        openingBalancePaise: openingBalance ? parseRupeesToPaise(openingBalance) : 0,
        notes: notes.trim(),
        source: editingParty?.source ?? 'local',
        createdAt: editingParty?.createdAt ?? new Date().toISOString(),
      };
      await onSave(party, syncToTally);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const groupLabel = role === 'supplier' ? 'Sundry Creditors' : 'Sundry Debtors';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editingParty ? 'Edit Party Ledger' : 'Add New Customer / Supplier'}
      subtitle={`Creates a ${groupLabel} ledger ${tallyConnected ? 'and pushes straight to Tally' : '(queued if Tally is closed)'}.`}
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="pty-name" className="block text-sm font-medium text-slate-700 mb-1">
              Business / Customer Name <span className="text-red-600">*</span>
            </label>
            <input
              id="pty-name"
              autoFocus
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kaveri Hardware & Electricals"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <fieldset className="sm:col-span-2">
            <legend className="block text-sm font-medium text-slate-700 mb-1.5">Tally Group</legend>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 'customer', label: 'Customer (Debtor)' },
                  { value: 'supplier', label: 'Supplier (Creditor)' },
                  { value: 'both', label: 'Both' },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.value}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium cursor-pointer transition-colors ${
                    role === opt.value
                      ? 'border-brand-600 bg-brand-50 text-brand-800'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="party-role"
                    value={opt.value}
                    checked={role === opt.value}
                    onChange={() => setRole(opt.value)}
                    className="accent-brand-600"
                  />
                  <span className="truncate">{opt.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label htmlFor="pty-gstin" className="block text-sm font-medium text-slate-700 mb-1">
              GSTIN
            </label>
            <input
              id="pty-gstin"
              type="text"
              maxLength={15}
              value={gstin}
              onChange={(e) => handleGstinChange(e.target.value)}
              placeholder="29ABCDE1234F1Z5"
              spellCheck={false}
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase tracking-wide bg-white"
            />
            <p
              className={`text-xs mt-1 ${
                !gstin.trim()
                  ? 'text-slate-500'
                  : gstCheck.valid && gstCheck.checksumOk
                    ? 'text-emerald-700 font-medium'
                    : gstCheck.valid
                      ? 'text-amber-700 font-medium'
                      : 'text-red-600 font-medium'
              }`}
            >
              {gstCheck.message}
            </p>
          </div>

          <div>
            <label htmlFor="pty-pan" className="block text-sm font-medium text-slate-700 mb-1">
              PAN
            </label>
            <input
              id="pty-pan"
              type="text"
              maxLength={10}
              value={pan}
              onChange={(e) => setPan(e.target.value.toUpperCase())}
              placeholder="ABCDE1234F"
              spellCheck={false}
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase tracking-wide bg-white"
            />
          </div>

          <div>
            <label htmlFor="pty-state" className="block text-sm font-medium text-slate-700 mb-1">
              State (determines CGST/SGST vs IGST) <span className="text-red-600">*</span>
            </label>
            <select
              id="pty-state"
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.code} — {st.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pty-phone" className="block text-sm font-medium text-slate-700 mb-1">
              Phone / WhatsApp Number
            </label>
            <input
              id="pty-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="9845012345"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="pty-address" className="block text-sm font-medium text-slate-700 mb-1">
              Billing Address
            </label>
            <textarea
              id="pty-address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Door no, Street, Area"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm bg-white"
            />
          </div>

          <div>
            <label htmlFor="pty-city" className="block text-sm font-medium text-slate-700 mb-1">
              City
            </label>
            <input
              id="pty-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Bengaluru"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pty-pin" className="block text-sm font-medium text-slate-700 mb-1">
                Pincode
              </label>
              <input
                id="pty-pin"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                placeholder="560002"
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
              />
            </div>
            <div>
              <label htmlFor="pty-bal" className="block text-sm font-medium text-slate-700 mb-1">
                Opening Bal (₹)
              </label>
              <input
                id="pty-bal"
                type="number"
                step="0.01"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                placeholder="0"
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pty-email" className="block text-sm font-medium text-slate-700 mb-1">
              Email (optional)
            </label>
            <input
              id="pty-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="accounts@company.in"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div>
            <label htmlFor="pty-notes" className="block text-sm font-medium text-slate-700 mb-1">
              Notes
            </label>
            <input
              id="pty-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. 30-day credit"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
        </div>

        {!editingParty && (
          <label className="flex items-center gap-2.5 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToTally}
              onChange={(e) => setSyncToTally(e.target.checked)}
              className="w-4 h-4 accent-brand-600"
            />
            <span>
              Also push to Tally as a <strong>{groupLabel}</strong> ledger
              {!tallyConnected && ' (will wait in Sync Queue until Tally opens)'}
            </span>
          </label>
        )}

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim() || !gstCheck.valid}
            className="px-5 py-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {saving ? 'Saving…' : editingParty ? 'Save Changes' : 'Save & Select'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
