import { useEffect, useState } from 'react';
import { GST_RATES, UNITS } from '../../data/indianStates';
import { createId, paiseToRupeeInput, parseRupeesToPaise } from '../../lib/format';
import type { GstRate, Product, TaxTreatment, UnitOfMeasure } from '../../types/domain';
import { Dialog } from '../ui/Dialog';

interface ProductModalProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  editingProduct?: Product | null;
  onSave: (product: Product, syncToTally: boolean, originalProduct?: Product | null) => Promise<void> | void;
  tallyConnected: boolean;
}

export function ProductModal({
  open,
  onClose,
  initialName = '',
  editingProduct = null,
  onSave,
  tallyConnected,
}: ProductModalProps) {
  const [name, setName] = useState('');
  const [group, setGroup] = useState('Primary');
  const [sku, setSku] = useState('');
  const [hsn, setHsn] = useState('');
  const [unit, setUnit] = useState<UnitOfMeasure>('pcs');
  const [salePrice, setSalePrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [gstRate, setGstRate] = useState<GstRate>(18);
  const [taxTreatment, setTaxTreatment] = useState<TaxTreatment>('taxable');
  const [stockQty, setStockQty] = useState('0');
  const [lowStockAlert, setLowStockAlert] = useState('10');
  const [isService, setIsService] = useState(false);
  const [syncToTally, setSyncToTally] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setName(editingProduct.name);
      setGroup(editingProduct.group || 'Primary');
      setSku(editingProduct.sku);
      setHsn(editingProduct.hsn);
      setUnit(editingProduct.unit);
      setSalePrice(paiseToRupeeInput(editingProduct.salePricePaise));
      setPurchasePrice(paiseToRupeeInput(editingProduct.purchasePricePaise));
      setGstRate(editingProduct.gstRate);
      setTaxTreatment(editingProduct.taxTreatment);
      setStockQty(String(editingProduct.stockQty));
      setLowStockAlert(String(editingProduct.lowStockAlert));
      setIsService(editingProduct.isService);
      setSyncToTally(true);
    } else {
      setName(initialName);
      setGroup('Primary');
      setSku('');
      setHsn('');
      setUnit('pcs');
      setSalePrice('');
      setPurchasePrice('');
      setGstRate(18);
      setTaxTreatment('taxable');
      setStockQty('0');
      setLowStockAlert('10');
      setIsService(false);
      setSyncToTally(true);
    }
  }, [open, editingProduct, initialName]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const product: Product = {
        id: editingProduct?.id ?? createId('prd'),
        name: name.trim(),
        sku: sku.trim(),
        group: group.trim() || 'Primary',
        hsn: hsn.trim(),
        unit: isService ? 'srv' : unit,
        salePricePaise: parseRupeesToPaise(salePrice || '0'),
        purchasePricePaise: parseRupeesToPaise(purchasePrice || '0'),
        gstRate: taxTreatment === 'taxable' ? gstRate : 0,
        taxTreatment,
        stockQty: isService ? 0 : Math.max(0, Number(stockQty) || 0),
        lowStockAlert: isService ? 0 : Math.max(0, Number(lowStockAlert) || 0),
        isService,
        description: editingProduct?.description ?? '',
        source: editingProduct?.source ?? 'local',
        createdAt: editingProduct?.createdAt ?? new Date().toISOString(),
      };
      await onSave(product, syncToTally, editingProduct);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editingProduct ? 'Edit Product / Service' : 'Add New Product / Stock Item'}
      subtitle="Automatically sets HSN/SAC, default GST rate, and unit when billing."
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="prd-name" className="block text-sm font-medium text-slate-700 mb-1">
              Item Name <span className="text-red-600">*</span>
            </label>
            <input
              id="prd-name"
              autoFocus
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Copper Wire 1.5 sq.mm (90m coil)"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div className="sm:col-span-2 flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isService}
                onChange={(e) => setIsService(e.target.checked)}
                className="w-4 h-4 accent-brand-600"
              />
              This is a Service (no stock tracking)
            </label>
          </div>

          <div>
            <label htmlFor="prd-group" className="block text-sm font-medium text-slate-700 mb-1">
              Under Group
            </label>
            <input
              id="prd-group"
              type="text"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              placeholder="Primary"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>

          <div>
            <label htmlFor="prd-unit" className="block text-sm font-medium text-slate-700 mb-1">
              Unit
            </label>
            <select
              id="prd-unit"
              value={isService ? 'srv' : unit}
              disabled={isService}
              onChange={(e) => setUnit(e.target.value as UnitOfMeasure)}
              className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white disabled:bg-slate-100"
            >
              {UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="prd-hsn" className="block text-sm font-medium text-slate-700 mb-1">
              HSN / SAC Code
            </label>
            <input
              id="prd-hsn"
              type="text"
              inputMode="numeric"
              maxLength={8}
              value={hsn}
              onChange={(e) => setHsn(e.target.value)}
              placeholder="e.g. 8544"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="prd-gst" className="block text-sm font-medium text-slate-700 mb-1">
              Default GST Rate
            </label>
            <select
              id="prd-gst"
              value={taxTreatment === 'taxable' ? String(gstRate) : taxTreatment}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'exempt' || v === 'nil') {
                  setTaxTreatment(v);
                  setGstRate(0);
                } else {
                  setTaxTreatment('taxable');
                  setGstRate(Number(v) as GstRate);
                }
              }}
              className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              {GST_RATES.map((r) => (
                <option key={r} value={String(r)}>
                  {r}% GST {r > 0 ? `(${r / 2}% CGST + ${r / 2}% SGST)` : ''}
                </option>
              ))}
              <option value="exempt">Exempt</option>
              <option value="nil">Nil-rated</option>
            </select>
          </div>

          <div>
            <label htmlFor="prd-sale" className="block text-sm font-medium text-slate-700 mb-1">
              Sale Price (₹)
            </label>
            <input
              id="prd-sale"
              type="number"
              min="0"
              step="0.01"
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
              placeholder="0.00"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="prd-pur" className="block text-sm font-medium text-slate-700 mb-1">
              Purchase Rate (₹)
            </label>
            <input
              id="prd-pur"
              type="number"
              min="0"
              step="0.01"
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
              placeholder="0.00"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white tabular-nums"
            />
          </div>

          {!isService && (
            <>
              <div>
                <label htmlFor="prd-qty" className="block text-sm font-medium text-slate-700 mb-1">
                  {editingProduct ? 'Current Stock Qty' : 'Opening Stock Qty'}
                </label>
                <input
                  id="prd-qty"
                  type="number"
                  min="0"
                  step="any"
                  value={stockQty}
                  onChange={(e) => setStockQty(e.target.value)}
                  className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="prd-alert" className="block text-sm font-medium text-slate-700 mb-1">
                  Low Stock Warning Below
                </label>
                <input
                  id="prd-alert"
                  type="number"
                  min="0"
                  step="1"
                  value={lowStockAlert}
                  onChange={(e) => setLowStockAlert(e.target.value)}
                  className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white tabular-nums"
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2">
            <label htmlFor="prd-sku" className="block text-sm font-medium text-slate-700 mb-1">
              SKU / Short Code (optional)
            </label>
            <input
              id="prd-sku"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="e.g. WR-15-90"
              className="field-input w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={syncToTally}
            onChange={(e) => setSyncToTally(e.target.checked)}
            className="w-4 h-4 accent-brand-600"
          />
          <span>
            {editingProduct
              ? 'Also update this product in Tally (HSN, name, unit & GST)'
              : 'Also push to Tally as a Stock Item'}
            {!tallyConnected && ' (will wait in Sync Queue until Tally opens)'}
          </span>
        </label>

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
            disabled={saving || !name.trim()}
            className="px-5 py-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {saving ? 'Saving…' : editingProduct ? 'Save Changes' : 'Add Product'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
