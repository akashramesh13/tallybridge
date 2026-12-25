import { useMemo, useState } from 'react';
import { FilePlus2, Pencil, ReceiptText, RefreshCw, Search, Trash2, UserPlus } from 'lucide-react';
import { getStateName } from '../../data/indianStates';
import { formatINR } from '../../lib/format';
import type { Party, PartyRole } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface PartiesViewProps {
  parties: Party[];
  tallyConnected: boolean;
  syncingFromTally: boolean;
  onPullFromTally: () => void;
  onAddParty: (role: PartyRole) => void;
  onEditParty: (party: Party) => void;
  onDeleteParty: (party: Party) => void;
  onNewInvoiceForParty: (party: Party) => void;
  onViewPartyBills: (party: Party) => void;
}

const PAGE_SIZE = 60;

export function PartiesView({
  parties,
  tallyConnected,
  syncingFromTally,
  onPullFromTally,
  onAddParty,
  onEditParty,
  onDeleteParty,
  onNewInvoiceForParty,
  onViewPartyBills,
}: PartiesViewProps) {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'customer' | 'supplier'>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return parties
      .filter((p) => {
        if (roleFilter === 'customer' && p.role === 'supplier') return false;
        if (roleFilter === 'supplier' && p.role === 'customer') return false;
        if (tokens.length === 0) return true;
        const haystack = `${p.name} ${p.address} ${p.city} ${p.pincode} ${getStateName(p.stateCode)} ${p.phone} ${p.email} ${p.gstin} ${p.pan} ${p.notes}`.toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [parties, query, roleFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Customers &amp; Suppliers
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Synced with Tally&apos;s Sundry Debtors and Sundry Creditors ledgers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!tallyConnected || syncingFromTally}
            onClick={onPullFromTally}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncingFromTally ? 'animate-spin' : ''}`} />
            Pull from Tally
          </button>
          <button
            type="button"
            onClick={() => onAddParty('customer')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Add Party
          </button>
        </div>
      </div>

      <search className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Search by name, address, phone, city, or GSTIN…"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm bg-white"
          />
        </div>
        <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5">
          {(['all', 'customer', 'supplier'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setRoleFilter(tab);
                setVisibleCount(PAGE_SIZE);
              }}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-md capitalize cursor-pointer ${
                roleFilter === tab ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {tab === 'all' ? 'All' : tab === 'customer' ? 'Customers' : 'Suppliers'}
            </button>
          ))}
        </div>
      </search>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.slice(0, visibleCount).map((party) => (
          <article
            key={party.id}
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-display font-bold text-base text-slate-900 leading-snug">
                  {party.name}
                </h2>
                <Badge tone={party.role === 'supplier' ? 'amber' : 'emerald'}>
                  {party.role === 'supplier' ? 'Supplier' : party.role === 'both' ? 'Both' : 'Customer'}
                </Badge>
              </div>
              <div className="text-xs text-slate-600 space-y-0.5">
                {party.gstin && (
                  <div>
                    <strong>GSTIN:</strong>{' '}
                    <span className="tabular-nums">{party.gstin}</span>
                  </div>
                )}
                <div>
                  <strong>State:</strong> {getStateName(party.stateCode)}
                </div>
                {party.phone && (
                  <div>
                    <strong>Phone:</strong> {party.phone}
                  </div>
                )}
                {(party.address || party.city || party.pincode) && (
                  <div className="text-slate-500 pt-0.5 line-clamp-2">
                    {[party.address, party.city, party.pincode].filter(Boolean).join(', ')}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div className="text-xs text-slate-500">
                Opening:{' '}
                <strong className="text-slate-800 tabular-nums">
                  {formatINR(Math.abs(party.openingBalancePaise))}
                </strong>{' '}
                {party.openingBalancePaise > 0
                  ? 'Dr'
                  : party.openingBalancePaise < 0
                    ? 'Cr'
                    : ''}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onViewPartyBills(party)}
                  title="View all bills & export selected PDFs"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  <ReceiptText className="w-3.5 h-3.5" />
                  Bills
                </button>
                <button
                  type="button"
                  onClick={() => onNewInvoiceForParty(party)}
                  title={party.role === 'supplier' ? 'New Purchase Entry' : 'New Sales Invoice'}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-bold cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  Bill
                </button>
                <button
                  type="button"
                  onClick={() => onEditParty(party)}
                  aria-label={`Edit ${party.name}`}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteParty(party)}
                  aria-label={`Delete ${party.name}`}
                  className="p-2 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>
        ))}
        {filtered.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
            No matching parties found.
          </div>
        )}
      </div>

      {filtered.length > visibleCount && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-xs">
          <span>
            Showing <strong>{Math.min(visibleCount, filtered.length)}</strong> of{' '}
            <strong>{filtered.length}</strong> parties
          </span>
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold text-slate-800 cursor-pointer"
          >
            Show {Math.min(PAGE_SIZE, filtered.length - visibleCount)} more
          </button>
        </div>
      )}
    </div>
  );
}
