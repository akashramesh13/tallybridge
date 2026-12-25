import { useMemo, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { formatINR } from '../../lib/format';
import type { Product } from '../../types/domain';
import { Badge } from '../ui/Badge';

interface ProductsViewProps {
  products: Product[];
  tallyConnected: boolean;
  syncingFromTally: boolean;
  onPullFromTally: () => void;
  onAddProduct: () => void;
  onEditProduct: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
}

const PAGE_SIZE = 60;

export function ProductsView({
  products,
  tallyConnected,
  syncingFromTally,
  onPullFromTally,
  onAddProduct,
  onEditProduct,
  onDeleteProduct,
}: ProductsViewProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'missing_hsn' | 'low_stock'>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const missingHsnCount = useMemo(
    () => products.filter((p) => !p.isService && !p.hsn.trim()).length,
    [products],
  );
  const lowStockCount = useMemo(
    () => products.filter((p) => !p.isService && p.stockQty <= p.lowStockAlert).length,
    [products],
  );

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return products
      .filter((p) => {
        if (filterMode === 'missing_hsn' && (p.isService || p.hsn.trim())) return false;
        if (filterMode === 'low_stock' && (p.isService || p.stockQty > p.lowStockAlert)) return false;
        if (tokens.length === 0) return true;
        const haystack = `${p.name} ${p.hsn} ${p.sku} ${p.group}`.toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, query, filterMode]);

  const visibleProducts = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Products &amp; Stock Items
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Track HSN codes, default GST rates, sale/purchase prices, and closing stock balances.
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
            onClick={onAddProduct}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      <search className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Search item name, HSN, group, or SKU…"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm bg-white"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${products.length})` },
              { id: 'missing_hsn', label: `Missing HSN (${missingHsnCount})` },
              { id: 'low_stock', label: `Low Stock (${lowStockCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilterMode(tab.id);
                setVisibleCount(PAGE_SIZE);
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg border cursor-pointer transition-colors ${
                filterMode === tab.id
                  ? 'bg-brand-600 border-brand-600 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </search>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="table-scroll-region">
          <table className="w-full min-w-[740px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="py-3 px-4">Item Name</th>
                <th className="py-3 px-3">Group / HSN</th>
                <th className="py-3 px-3 text-right">GST</th>
                <th className="py-3 px-3 text-right">Sale Price</th>
                <th className="py-3 px-3 text-right">Purchase</th>
                <th className="py-3 px-3 text-right">Stock</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleProducts.map((p) => {
                const isLow = !p.isService && p.stockQty <= p.lowStockAlert;
                return (
                  <tr
                    key={p.id}
                    onClick={() => onEditProduct(p)}
                    className="hover:bg-brand-50/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{p.name}</div>
                      {p.sku && <div className="text-xs text-slate-500">{p.sku}</div>}
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      <div className="text-xs font-medium text-slate-800">{p.group || 'Primary'}</div>
                      <div className="text-xs tabular-nums">HSN: {p.hsn || '—'}</div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <Badge tone="slate">
                        {p.taxTreatment === 'taxable' ? `${p.gstRate}%` : p.taxTreatment}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatINR(p.salePricePaise)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600">
                      {formatINR(p.purchasePricePaise)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {p.isService ? (
                        <Badge tone="slate">Service</Badge>
                      ) : (
                        <Badge tone={isLow ? 'red' : 'emerald'}>
                          {p.stockQty} {p.unit}
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onEditProduct(p)}
                          aria-label={`Edit ${p.name}`}
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProduct(p)}
                          aria-label={`Delete ${p.name}`}
                          className="p-2 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No matching products found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > visibleCount && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-600">
            <span>
              Showing <strong>{visibleProducts.length}</strong> of <strong>{filtered.length}</strong> items
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-800 cursor-pointer"
            >
              Show {Math.min(PAGE_SIZE, filtered.length - visibleCount)} more
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
