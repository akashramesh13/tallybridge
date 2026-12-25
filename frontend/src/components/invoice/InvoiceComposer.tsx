import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { GST_RATES, INDIAN_STATES, PAYMENT_MODES, getStateName } from '../../data/indianStates';
import {
  addDaysISO,
  createId,
  formatINR,
  formatVoucherNumber,
  paiseToRupeeInput,
  parseRupeesToPaise,
  todayISO,
} from '../../lib/format';
import { calculateVoucherTotals } from '../../lib/tax';
import type {
  BusinessProfile,
  GstRate,
  LineItemDraft,
  Party,
  PaymentMode,
  Product,
  TaxMode,
  TaxTreatment,
  UnitOfMeasure,
  Voucher,
  VoucherType,
} from '../../types/domain';
import { Badge } from '../ui/Badge';
import { Combobox, type ComboboxOption } from '../ui/Combobox';

interface InvoiceComposerProps {
  mode: VoucherType;
  business: BusinessProfile;
  parties: Party[];
  products: Product[];
  tallyConnected: boolean;
  initialPartyId?: string | null;
  draftFromVoucher?: Voucher | null;
  editingVoucher?: Voucher | null;
  onCancelEdit?: () => void;
  onSwitchMode: (mode: VoucherType) => void;
  onRequestAddParty: (role: 'customer' | 'supplier', initialName: string) => void;
  onRequestAddProduct: (initialName: string, targetLineId: string) => void;
  lastCreatedPartyId: string | null;
  onConsumeLastCreatedParty: () => void;
  lastCreatedProduct: { product: Product; lineId: string } | null;
  onConsumeLastCreatedProduct: () => void;
  onSaveVoucher: (
    voucher: Voucher,
    options: { openPreview: boolean; action: 'Create' | 'Alter' },
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateProductHsn?: (product: Product, hsn: string) => Promise<void> | void;
  onPreviewDraft: (voucher: Voucher) => void;
}

function emptyLine(defaultGstRate: GstRate = 0, defaultTreatment: TaxTreatment = 'taxable'): LineItemDraft {
  return {
    id: createId('li'),
    productId: null,
    name: '',
    hsn: '',
    unit: 'pcs',
    qty: 1,
    ratePaise: 0,
    discountMode: 'percent',
    discountValue: 0,
    gstRate: defaultGstRate,
    taxTreatment: defaultTreatment,
    taxInclusive: false,
  };
}

type TaxMethodPreset =
  | 'per_item'
  | 'local_5'
  | 'local_12'
  | 'local_18'
  | 'local_28'
  | 'inter_5'
  | 'inter_12'
  | 'inter_18'
  | 'inter_28'
  | 'exempt';

const TAX_METHOD_OPTIONS: Array<{
  value: TaxMethodPreset;
  label: string;
  mode: TaxMode | null;
  rate: GstRate;
  treatment: TaxTreatment;
}> = [
  { value: 'per_item', label: 'Auto (Choose per item / state)', mode: null, rate: 0, treatment: 'taxable' },
  { value: 'local_5', label: 'Local GST 5% (CGST 2.5% + SGST 2.5%)', mode: 'intra', rate: 5, treatment: 'taxable' },
  { value: 'local_12', label: 'Local GST 12% (CGST 6% + SGST 6%)', mode: 'intra', rate: 12, treatment: 'taxable' },
  { value: 'local_18', label: 'Local GST 18% (CGST 9% + SGST 9%)', mode: 'intra', rate: 18, treatment: 'taxable' },
  { value: 'local_28', label: 'Local GST 28% (CGST 14% + SGST 14%)', mode: 'intra', rate: 28, treatment: 'taxable' },
  { value: 'inter_5', label: 'Interstate IGST 5%', mode: 'inter', rate: 5, treatment: 'taxable' },
  { value: 'inter_12', label: 'Interstate IGST 12%', mode: 'inter', rate: 12, treatment: 'taxable' },
  { value: 'inter_18', label: 'Interstate IGST 18%', mode: 'inter', rate: 18, treatment: 'taxable' },
  { value: 'inter_28', label: 'Interstate IGST 28%', mode: 'inter', rate: 28, treatment: 'taxable' },
  { value: 'exempt', label: 'Exempt / No Tax (0%)', mode: null, rate: 0, treatment: 'exempt' },
];

export function InvoiceComposer({
  mode,
  business,
  parties,
  products,
  tallyConnected,
  initialPartyId = null,
  draftFromVoucher = null,
  editingVoucher = null,
  onCancelEdit,
  onSwitchMode,
  onRequestAddParty,
  onRequestAddProduct,
  lastCreatedPartyId,
  onConsumeLastCreatedParty,
  lastCreatedProduct,
  onConsumeLastCreatedProduct,
  onSaveVoucher,
  onUpdateProductHsn,
  onPreviewDraft,
}: InvoiceComposerProps) {
  const isSale = mode === 'sale';
  const formRef = useRef<HTMLFormElement>(null);

  const [voucherNumber, setVoucherNumber] = useState(() =>
    formatVoucherNumber(
      isSale ? business.invoicePrefix : business.purchasePrefix,
      isSale ? business.nextInvoiceSeq : business.nextPurchaseSeq,
      isSale ? business.invoiceSuffix : business.purchaseSuffix,
    ),
  );
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [dcNo, setDcNo] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [patientDetails, setPatientDetails] = useState('');
  const [date, setDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDaysISO(todayISO(), business.defaultDueDays));
  const [showDueDate, setShowDueDate] = useState(false);
  const [partyId, setPartyId] = useState<string>(initialPartyId ?? '');
  const [placeOfSupply, setPlaceOfSupply] = useState(business.stateCode);
  const [taxModeOverride, setTaxModeOverride] = useState<TaxMode | null>(null);
  const [taxMethod, setTaxMethod] = useState<TaxMethodPreset>('per_item');
  const [reverseCharge, setReverseCharge] = useState(false);
  const [roundOffEnabled, setRoundOffEnabled] = useState(false);
  const [items, setItems] = useState<LineItemDraft[]>([emptyLine()]);
  const [extraLabel, setExtraLabel] = useState('Freight / Delivery');
  const [extraAmount, setExtraAmount] = useState('');
  const [extraGstRate, setExtraGstRate] = useState<GstRate>(0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode | 'credit'>('credit');
  const [paymentRef, setPaymentRef] = useState('');
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState(business.defaultTerms);
  const [saving, setSaving] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const wasEditingRef = useRef(false);

  const hasUnsavedWork = useMemo(
    () =>
      Boolean(
        items.some((i) => i.name.trim() && i.qty > 0) ||
          patientDetails.trim() ||
          notes.trim() ||
          extraAmount.trim(),
      ),
    [items, patientDetails, notes, extraAmount],
  );

  // Warn before accidental browser refresh/close when a bill has items typed in
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedWork]);

  // Populate fields when editing an existing voucher; reset cleanly when cancelling edit
  useEffect(() => {
    if (!editingVoucher) {
      if (wasEditingRef.current) {
        wasEditingRef.current = false;
        setItems([emptyLine()]);
        setPatientDetails('');
        setDcNo('');
        setPoNumber('');
        setSupplierInvoiceNumber('');
        setNotes('');
        setExtraAmount('');
        setPaymentMode('credit');
        setPaymentRef('');
        setTaxMethod('per_item');
        setTaxModeOverride(null);
        setInlineError(null);
      }
      return;
    }
    wasEditingRef.current = true;
    setVoucherNumber(editingVoucher.voucherNumber);
    setDate(editingVoucher.date);
    setDueDate(editingVoucher.dueDate);
    setPartyId(editingVoucher.partyId);
    setPlaceOfSupply(editingVoucher.placeOfSupplyStateCode);
    setTaxModeOverride(editingVoucher.taxModeOverride);
    setTaxMethod('per_item');
    setReverseCharge(editingVoucher.reverseCharge);
    setRoundOffEnabled(editingVoucher.roundOffEnabled);
    setItems(editingVoucher.items.map((item) => ({ ...item })));
    setPatientDetails(editingVoucher.patientDetails ?? '');
    setDcNo(editingVoucher.dcNo ?? '');
    setPoNumber(editingVoucher.poNumber ?? '');
    setSupplierInvoiceNumber(editingVoucher.supplierInvoiceNumber ?? '');
    setPaymentMode('credit');
    setNotes(editingVoucher.notes);
    setTerms(editingVoucher.terms || business.defaultTerms);
  }, [editingVoucher, business.defaultTerms]);

  // Reset voucher number & defaults when mode changes (only when not editing)
  useEffect(() => {
    if (editingVoucher) return;
    setVoucherNumber(
      formatVoucherNumber(
        isSale ? business.invoicePrefix : business.purchasePrefix,
        isSale ? business.nextInvoiceSeq : business.nextPurchaseSeq,
        isSale ? business.invoiceSuffix : business.purchaseSuffix,
      ),
    );
    setSupplierInvoiceNumber('');
    setInlineError(null);
    setTaxModeOverride(null);
  }, [
    editingVoucher,
    mode,
    isSale,
    business.invoicePrefix,
    business.invoiceSuffix,
    business.purchasePrefix,
    business.purchaseSuffix,
    business.nextInvoiceSeq,
    business.nextPurchaseSeq,
  ]);

  // Apply duplicate/re-bill draft if provided
  useEffect(() => {
    if (!draftFromVoucher) return;
    setPartyId(draftFromVoucher.partyId);
    setPlaceOfSupply(draftFromVoucher.placeOfSupplyStateCode);
    setTaxModeOverride(draftFromVoucher.taxModeOverride);
    setReverseCharge(draftFromVoucher.reverseCharge);
    setRoundOffEnabled(draftFromVoucher.roundOffEnabled);
    setItems(draftFromVoucher.items.map((item) => ({ ...item, id: createId('li') })));
    setPatientDetails(draftFromVoucher.patientDetails ?? '');
    setDcNo(draftFromVoucher.dcNo ?? '');
    setPoNumber(draftFromVoucher.poNumber ?? '');
    setNotes(draftFromVoucher.notes);
    setTerms(draftFromVoucher.terms || business.defaultTerms);
    setExtraAmount(
      draftFromVoucher.extraCharge ? paiseToRupeeInput(draftFromVoucher.extraCharge.amountPaise) : '',
    );
    if (draftFromVoucher.extraCharge) {
      setExtraLabel(draftFromVoucher.extraCharge.label);
      setExtraGstRate(draftFromVoucher.extraCharge.gstRate);
    }
  }, [draftFromVoucher, business.defaultTerms]);

  // Auto-select initialPartyId (e.g. clicking "New Invoice" from a customer card)
  useEffect(() => {
    if (!initialPartyId) return;
    const found = parties.find((p) => p.id === initialPartyId);
    if (found) {
      setPartyId(found.id);
      setPlaceOfSupply(found.stateCode);
    }
  }, [initialPartyId, parties]);

  // Auto-select newly created party
  useEffect(() => {
    if (!lastCreatedPartyId) return;
    const found = parties.find((p) => p.id === lastCreatedPartyId);
    if (found) {
      setPartyId(found.id);
      setPlaceOfSupply(found.stateCode);
    }
    onConsumeLastCreatedParty();
  }, [lastCreatedPartyId, parties, onConsumeLastCreatedParty]);

  // Auto-select newly created product into target row
  useEffect(() => {
    if (!lastCreatedProduct) return;
    const { product, lineId } = lastCreatedProduct;
    setItems((prev) =>
      prev.map((row) =>
        row.id === lineId
          ? {
              ...row,
              productId: product.id,
              name: product.name,
              hsn: product.hsn,
              unit: product.unit,
              ratePaise: isSale ? product.salePricePaise : product.purchasePricePaise || product.salePricePaise,
              gstRate: product.gstRate,
              taxTreatment: product.taxTreatment,
            }
          : row,
      ),
    );
    onConsumeLastCreatedProduct();
  }, [lastCreatedProduct, isSale, onConsumeLastCreatedProduct]);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === partyId) ?? null,
    [parties, partyId],
  );

  const partyOptions: ComboboxOption<Party>[] = useMemo(() => {
    const preferredRole = isSale ? 'customer' : 'supplier';
    const sorted = [...parties].sort((a, b) => {
      const aMatch = a.role === preferredRole || a.role === 'both' ? 0 : 1;
      const bMatch = b.role === preferredRole || b.role === 'both' ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });
    return sorted.map((p) => ({
      id: p.id,
      label: p.name,
      sublabel: [p.address, p.city, p.pincode, p.phone, p.gstin].filter(Boolean).join(' · '),
      meta: getStateName(p.stateCode).split(' (')[0],
      badge:
        p.role === 'supplier'
          ? 'Supplier'
          : p.role === 'both'
            ? 'Customer & Supplier'
            : undefined,
      badgeTone: p.role === 'supplier' ? 'amber' : 'emerald',
      keywords: `${p.address} ${p.city} ${p.pincode} ${getStateName(p.stateCode)} ${p.phone} ${p.email} ${p.gstin} ${p.pan} ${p.notes}`,
      data: p,
    }));
  }, [parties, isSale]);

  const productOptions: ComboboxOption<Product>[] = useMemo(
    () =>
      products.map((p) => {
        const rate = isSale ? p.salePricePaise : p.purchasePricePaise || p.salePricePaise;
        const lowStock = !p.isService && p.stockQty <= p.lowStockAlert;
        return {
          id: p.id,
          label: p.name,
          sublabel: `HSN ${p.hsn || '—'} · ${p.taxTreatment === 'taxable' ? `${p.gstRate}% GST` : p.taxTreatment} · ${p.unit}`,
          meta: formatINR(rate),
          badge: p.isService ? 'Service' : `Stock: ${p.stockQty} ${p.unit}`,
          badgeTone: p.isService ? 'slate' : lowStock ? 'red' : 'emerald',
          keywords: `${p.hsn} ${p.sku} ${p.group}`,
          data: p,
        };
      }),
    [products, isSale],
  );

  const extraCharge = useMemo(() => {
    const amt = parseRupeesToPaise(extraAmount);
    if (amt <= 0) return null;
    return { label: extraLabel.trim() || 'Other Charges', amountPaise: amt, gstRate: extraGstRate };
  }, [extraAmount, extraLabel, extraGstRate]);

  const totals = useMemo(
    () =>
      calculateVoucherTotals({
        items,
        businessStateCode: business.stateCode,
        placeOfSupplyStateCode: placeOfSupply,
        taxModeOverride,
        extraCharge,
        roundOffEnabled,
      }),
    [items, business.stateCode, placeOfSupply, taxModeOverride, extraCharge, roundOffEnabled],
  );

  function buildVoucherObject(): Voucher | null {
    if (!selectedParty) {
      setInlineError(`Please choose or add a ${isSale ? 'customer' : 'supplier'} first.`);
      return null;
    }
    const namedWithoutQtyIndex = items.findIndex((item) => item.name.trim() && !(item.qty > 0));
    if (namedWithoutQtyIndex >= 0) {
      const bad = items[namedWithoutQtyIndex]!;
      setInlineError(`Row ${namedWithoutQtyIndex + 1} ("${bad.name}"): please enter a quantity greater than 0.`);
      return null;
    }
    const validItems = items.filter((item) => item.name.trim() && item.qty > 0);
    if (validItems.length === 0) {
      setInlineError('Add at least one product or service line item.');
      return null;
    }
    const recomputed = calculateVoucherTotals({
      items: validItems,
      businessStateCode: business.stateCode,
      placeOfSupplyStateCode: placeOfSupply,
      taxModeOverride,
      extraCharge,
      roundOffEnabled,
    });
    const now = new Date().toISOString();
    const isPaidNow = paymentMode !== 'credit';

    return {
      id: editingVoucher?.id ?? createId('vch'),
      type: mode,
      voucherNumber: voucherNumber.trim() || 'DRAFT',
      supplierInvoiceNumber: isSale ? undefined : supplierInvoiceNumber.trim() || undefined,
      dcNo: dcNo.trim() || undefined,
      poNumber: poNumber.trim() || undefined,
      patientDetails: patientDetails.trim() || undefined,
      date,
      dueDate,
      partyId: selectedParty.id,
      partySnapshot: {
        name: selectedParty.name,
        gstin: selectedParty.gstin,
        phone: selectedParty.phone,
        address: selectedParty.address,
        city: selectedParty.city,
        pincode: selectedParty.pincode,
        stateCode: selectedParty.stateCode,
      },
      placeOfSupplyStateCode: placeOfSupply,
      taxModeOverride,
      reverseCharge,
      roundOffEnabled,
      items: validItems,
      extraCharge,
      paymentModeHint: paymentMode,
      paymentReference: paymentRef.trim() || undefined,
      notes: notes.trim(),
      terms: terms.trim(),
      payments: editingVoucher?.payments ?? (isPaidNow
        ? [
            {
              id: createId('pay'),
              date,
              amountPaise: recomputed.grandTotalPaise,
              mode: paymentMode,
              reference: paymentRef.trim(),
              note: 'Paid while creating bill',
            },
          ]
        : []),
      totals: recomputed,
      tallySyncState: editingVoucher?.tallySyncState ?? 'local',
      tallySyncError: null,
      createdAt: editingVoucher?.createdAt ?? now,
      updatedAt: now,
    };
  }

  async function handleSave(openPreview: boolean) {
    setInlineError(null);
    const voucher = buildVoucherObject();
    if (!voucher) return;
    setSaving(true);
    try {
      const action = editingVoucher ? 'Alter' : 'Create';
      const result = await onSaveVoucher(voucher, { openPreview, action });
      if (!result.ok) {
        setInlineError(result.error || 'Could not save voucher.');
        return;
      }
      // Reset cleanly for next bill
      setItems([emptyLine()]);
      setExtraAmount('');
      setNotes('');
      setPaymentRef('');
      setPaymentMode('credit');
      setSupplierInvoiceNumber('');
      setDcNo('');
      setPoNumber('');
      setPatientDetails('');
    } finally {
      setSaving(false);
    }
  }

  // Ctrl+S / Cmd+S to Save & Sync, Ctrl+P / Cmd+P to open Classic Tally Print Preview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        const draft = buildVoucherObject();
        if (draft) {
          onPreviewDraft(draft);
          setTimeout(() => {
            document.body.classList.add('printing-sheet');
            const cleanup = () => {
              document.body.classList.remove('printing-sheet');
              window.removeEventListener('afterprint', cleanup);
            };
            window.addEventListener('afterprint', cleanup);
            window.print();
            setTimeout(cleanup, 2500);
          }, 180);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Enter jumps to next input inside composer (like Tally!)
  function handleFormKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') return;
    if (target.getAttribute('type') === 'search') return; // Handled by Combobox
    e.preventDefault();
    const form = formRef.current;
    if (!form) return;
    const focusables = Array.from(
      form.querySelectorAll<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), select:not([disabled]), button:not([disabled])',
      ),
    ).filter((el) => el.offsetParent !== null);
    const idx = focusables.indexOf(target);
    if (idx >= 0 && idx + 1 < focusables.length) {
      focusables[idx + 1]?.focus();
    }
  }

  function updateLine(lineId: string, patch: Partial<LineItemDraft>) {
    setItems((prev) => prev.map((row) => (row.id === lineId ? { ...row, ...patch } : row)));
  }

  function handleTaxMethodChange(next: TaxMethodPreset) {
    setTaxMethod(next);
    const preset = TAX_METHOD_OPTIONS.find((o) => o.value === next);
    if (!preset) return;
    setTaxModeOverride(preset.mode);
    if (next !== 'per_item') {
      setItems((prev) =>
        prev.map((row) => ({
          ...row,
          gstRate: preset.rate,
          taxTreatment: preset.treatment,
        })),
      );
    }
  }

  function addRow() {
    const preset = TAX_METHOD_OPTIONS.find((o) => o.value === taxMethod);
    setItems((prev) => [
      ...prev,
      preset && taxMethod !== 'per_item'
        ? emptyLine(preset.rate, preset.treatment)
        : emptyLine(),
    ]);
  }

  function handleSelectProduct(lineId: string, product: Product) {
    const preset = TAX_METHOD_OPTIONS.find((o) => o.value === taxMethod);
    const usePreset = preset && taxMethod !== 'per_item';
    updateLine(lineId, {
      productId: product.id,
      name: product.name,
      hsn: product.hsn,
      unit: product.unit as UnitOfMeasure,
      ratePaise: isSale ? product.salePricePaise : product.purchasePricePaise || product.salePricePaise,
      gstRate: usePreset ? preset.rate : product.gstRate,
      taxTreatment: usePreset ? preset.treatment : product.taxTreatment,
    });
  }

  function findMatchedProduct(item: LineItemDraft): Product | null {
    if (item.productId) {
      const byId = products.find((p) => p.id === item.productId);
      if (byId) return byId;
    }
    const lower = item.name.trim().toLowerCase();
    if (!lower) return null;
    return products.find((p) => p.name.trim().toLowerCase() === lower) ?? null;
  }

  function removeLine(lineId: string) {
    setItems((prev) => (prev.length === 1 ? [emptyLine()] : prev.filter((r) => r.id !== lineId)));
  }

  return (
    <form
      ref={formRef}
      onKeyDown={handleFormKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        void handleSave(false);
      }}
      className="space-y-5 pb-28 lg:pb-8"
    >
      {/* Header & Mode Switch */}
      {editingVoucher && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 border border-sky-200 px-4 py-3 text-sm text-sky-900">
          <span>
            Editing bill <strong>{editingVoucher.voucherNumber}</strong> — saving will update it{' '}
            {tallyConnected ? 'in Tally (ACTION="Alter")' : 'locally'}.
          </span>
          {onCancelEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="text-xs font-bold underline underline-offset-2 text-sky-800 hover:text-sky-950 cursor-pointer"
            >
              Cancel edit
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1 mb-2">
            <button
              type="button"
              onClick={() => onSwitchMode('sale')}
              className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer transition-all ${
                isSale ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sales Invoice
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('purchase')}
              className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer transition-all ${
                !isSale ? 'bg-white text-amber-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Purchase Entry
            </button>
          </div>
          <p className="text-sm text-slate-600">
            Press <kbd className="px-1.5 py-0.5 text-xs bg-white border border-slate-300 rounded">Enter</kbd> to jump fields,{' '}
            <kbd className="px-1.5 py-0.5 text-xs bg-white border border-slate-300 rounded">Ctrl+S</kbd> to save &amp; preview PDF.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const draft = buildVoucherObject();
              if (draft) onPreviewDraft(draft);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            Preview A4
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-bold shadow-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            {saving ? 'Saving…' : tallyConnected ? 'Save, Sync & Print' : 'Save & Print'}
          </button>
        </div>
      </div>

      {inlineError && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="w-5 h-5 shrink-0 text-red-600 mt-0.5" />
          <span className="font-medium">{inlineError}</span>
        </div>
      )}

      {/* Top Row: Party Picker + Voucher Metadata */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900">
              {isSale ? '1. Choose Customer' : '1. Choose Supplier'}
            </h2>
            <button
              type="button"
              onClick={() => onRequestAddParty(isSale ? 'customer' : 'supplier', '')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:text-brand-800 bg-brand-50 hover:bg-brand-100 px-3 py-1.5 rounded-lg cursor-pointer transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              New {isSale ? 'Customer' : 'Supplier'}
            </button>
          </div>

          <Combobox
            valueLabel={selectedParty ? selectedParty.name : ''}
            placeholder={`Search ${isSale ? 'customer' : 'supplier'} by name, address, phone, or area…`}
            searchPlaceholder="Type name, address, phone, city, or GSTIN…"
            options={partyOptions}
            onSelect={(opt) => {
              setPartyId(opt.data.id);
              setPlaceOfSupply(opt.data.stateCode);
              setInlineError(null);
            }}
            onAddNew={(q) => onRequestAddParty(isSale ? 'customer' : 'supplier', q)}
            addNewLabel={`Add new ${isSale ? 'customer' : 'supplier'}`}
          />

          {selectedParty && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap items-start justify-between gap-3 text-sm">
              <div className="space-y-0.5 min-w-0">
                <div className="font-bold text-slate-900">{selectedParty.name}</div>
                <div className="text-xs text-slate-600">
                  {[selectedParty.address, selectedParty.city, selectedParty.pincode].filter(Boolean).join(', ') ||
                    'No address saved'}
                </div>
                {(selectedParty.gstin || selectedParty.phone) && (
                  <div className="text-xs text-slate-700 flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5">
                    {selectedParty.gstin && (
                      <span>
                        <strong>GSTIN:</strong> {selectedParty.gstin}
                      </span>
                    )}
                    {selectedParty.phone && (
                      <span>
                        <strong>Ph:</strong> {selectedParty.phone}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <Badge tone={totals.taxMode === 'intra' ? 'emerald' : 'blue'}>
                  {totals.taxMode === 'intra' ? 'CGST + SGST' : 'IGST'}
                </Badge>
                <span className="text-[11px] text-slate-500">
                  {getStateName(placeOfSupply)}
                </span>
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5">
          <h2 className="font-display text-base font-bold text-slate-900">2. Bill Details</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="vch-no" className="block text-xs font-semibold text-slate-600 mb-1">
                {isSale ? 'Invoice No.' : 'Voucher No.'}
              </label>
              <input
                id="vch-no"
                type="text"
                value={voucherNumber}
                onChange={(e) => setVoucherNumber(e.target.value)}
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold tabular-nums bg-white"
              />
            </div>
            <div>
              <label htmlFor="vch-date" className="block text-xs font-semibold text-slate-600 mb-1">
                Bill Date
              </label>
              <input
                id="vch-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setDueDate(addDaysISO(e.target.value, business.defaultDueDays));
                }}
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              />
            </div>
            <div>
              <label htmlFor="vch-pos" className="block text-xs font-semibold text-slate-600 mb-1">
                Place of Supply
              </label>
              <select
                id="vch-pos"
                value={placeOfSupply}
                onChange={(e) => setPlaceOfSupply(e.target.value)}
                className="field-input w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code} · {st.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label htmlFor="vch-taxmode" className="block text-xs font-semibold text-slate-600 mb-1">
                Tax Method (applies to Tally GST ledgers)
              </label>
              <select
                id="vch-taxmode"
                value={taxMethod}
                onChange={(e) => handleTaxMethodChange(e.target.value as TaxMethodPreset)}
                className="field-input w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white font-medium"
              >
                {TAX_METHOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            {!isSale ? (
              <div className="col-span-2">
                <label htmlFor="vch-sup-ref" className="block text-xs font-semibold text-slate-600 mb-1">
                  Supplier Invoice Number
                </label>
                <input
                  id="vch-sup-ref"
                  type="text"
                  value={supplierInvoiceNumber}
                  onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                  placeholder="e.g. SUP/2026/881"
                  className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                />
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="vch-dc" className="block text-xs font-semibold text-slate-600 mb-1">
                    DC No (optional)
                  </label>
                  <input
                    id="vch-dc"
                    type="text"
                    value={dcNo}
                    onChange={(e) => setDcNo(e.target.value)}
                    placeholder="Delivery Challan"
                    className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="vch-po" className="block text-xs font-semibold text-slate-600 mb-1">
                    PO No (optional)
                  </label>
                  <input
                    id="vch-po"
                    type="text"
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    placeholder="Purchase Order"
                    className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div className="col-span-2">
                  <label htmlFor="vch-patient" className="block text-xs font-semibold text-slate-600 mb-1">
                    Patient Details (optional)
                  </label>
                  <textarea
                    id="vch-patient"
                    rows={2}
                    value={patientDetails}
                    onChange={(e) => setPatientDetails(e.target.value)}
                    placeholder={'e.g. Patient Name / Age / Sex\nIP No. · Ward / Unit'}
                    className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                  />
                </div>
                <div className="col-span-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showDueDate}
                      onChange={(e) => setShowDueDate(e.target.checked)}
                      className="accent-brand-600"
                    />
                    Add optional Payment Due Date
                  </label>
                  {showDueDate && (
                    <input
                      id="vch-due"
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="mt-1.5 field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    />
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Line Items Table */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              3. Items &amp; Taxes
            </h2>
            <p className="text-xs text-slate-500">
              Select an existing product to auto-fill HSN, unit, rate &amp; GST — or add a new item on the spot.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={reverseCharge}
                onChange={(e) => setReverseCharge(e.target.checked)}
                className="accent-brand-600"
              />
              Reverse Charge (RCM)
            </label>
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Row
            </button>
          </div>
        </div>

        <div className="table-scroll-region">
          <table className="w-full min-w-[860px] text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-bold text-slate-600 uppercase tracking-wide">
                <th className="py-3 px-4 w-[31%]">Product / Service</th>
                <th className="py-3 px-2 w-[9%]">HSN</th>
                <th className="py-3 px-2 w-[9%] text-right">Qty</th>
                <th className="py-3 px-2 w-[12%] text-right">Rate (₹)</th>
                <th className="py-3 px-2 w-[10%] text-right">Discount %</th>
                <th className="py-3 px-2 w-[12%]">GST %</th>
                <th className="py-3 px-3 w-[12%] text-right">Amount</th>
                <th className="py-3 px-2 w-[5%]" aria-label="Remove row" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item, idx) => {
                const lineTotals = totals.lines[idx];
                return (
                  <tr key={item.id} className="align-top hover:bg-slate-50/50">
                    <td className="py-3 px-4 space-y-1.5">
                      <Combobox
                        compact
                        valueLabel={item.name}
                        placeholder="Search stock item…"
                        searchPlaceholder="Search name, HSN, or SKU…"
                        options={productOptions}
                        onSelect={(opt) => handleSelectProduct(item.id, opt.data)}
                        onAddNew={(q) => onRequestAddProduct(q, item.id)}
                        addNewLabel="Add new product"
                      />
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.taxInclusive}
                          onChange={(e) => updateLine(item.id, { taxInclusive: e.target.checked })}
                          className="accent-brand-600"
                        />
                        Rate includes GST
                      </label>
                    </td>
                    <td className="py-3 px-2">
                      <input
                        type="text"
                        aria-label={`Row ${idx + 1} HSN`}
                        value={item.hsn}
                        onChange={(e) => updateLine(item.id, { hsn: e.target.value })}
                        placeholder="HSN"
                        className={`w-full rounded-lg border px-2.5 py-2 text-sm tabular-nums ${
                          item.name.trim() && !item.hsn.trim()
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                      {(() => {
                        const matched = findMatchedProduct(item);
                        const nextHsn = item.hsn.trim();
                        if (!matched || !nextHsn || nextHsn === matched.hsn.trim()) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => void onUpdateProductHsn?.(matched, nextHsn)}
                            title={`Save HSN ${nextHsn} onto "${matched.name}"${tallyConnected ? ' in Tally' : ''}`}
                            className="mt-1 block text-left text-xs font-bold text-brand-700 hover:underline cursor-pointer leading-tight"
                          >
                            Update product
                          </button>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-2">
                      <input
                        type="number"
                        aria-label={`Row ${idx + 1} quantity`}
                        min="0"
                        step="any"
                        value={item.qty || ''}
                        onChange={(e) => updateLine(item.id, { qty: Number(e.target.value) || 0 })}
                        className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm text-right font-semibold tabular-nums bg-white"
                      />
                      <div className="text-[11px] text-right text-slate-500 mt-1">{item.unit}</div>
                    </td>
                    <td className="py-3 px-2">
                      <input
                        type="number"
                        aria-label={`Row ${idx + 1} rate`}
                        min="0"
                        step="0.01"
                        value={item.ratePaise ? (item.ratePaise / 100).toString() : ''}
                        onChange={(e) =>
                          updateLine(item.id, { ratePaise: parseRupeesToPaise(e.target.value) })
                        }
                        placeholder="0.00"
                        className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm text-right tabular-nums bg-white"
                      />
                    </td>
                    <td className="py-3 px-2">
                      <input
                        type="number"
                        aria-label={`Row ${idx + 1} discount percent`}
                        min="0"
                        max="100"
                        step="0.5"
                        value={item.discountMode === 'percent' && item.discountValue ? item.discountValue : ''}
                        onChange={(e) =>
                          updateLine(item.id, {
                            discountMode: 'percent',
                            discountValue: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                        placeholder="0%"
                        className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm text-right tabular-nums bg-white"
                      />
                    </td>
                    <td className="py-3 px-2">
                      <select
                        aria-label={`Row ${idx + 1} GST rate`}
                        value={item.taxTreatment === 'taxable' ? String(item.gstRate) : item.taxTreatment}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === 'exempt' || v === 'nil') {
                            updateLine(item.id, { taxTreatment: v as TaxTreatment, gstRate: 0 });
                          } else {
                            updateLine(item.id, {
                              taxTreatment: 'taxable',
                              gstRate: Number(v) as GstRate,
                            });
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-semibold bg-white"
                      >
                        {GST_RATES.map((rate) => (
                          <option key={rate} value={String(rate)}>
                            {rate}%
                          </option>
                        ))}
                        <option value="exempt">Exempt</option>
                        <option value="nil">Nil</option>
                      </select>
                      {lineTotals && lineTotals.totalTaxPaise > 0 && (
                        <div className="text-[11px] text-slate-500 text-right mt-1 tabular-nums">
                          Tax: {formatINR(lineTotals.totalTaxPaise)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="font-bold text-slate-900 tabular-nums pt-1.5">
                        {formatINR(lineTotals?.lineTotalPaise ?? 0)}
                      </div>
                      {lineTotals && lineTotals.discountPaise > 0 && (
                        <div className="text-[11px] text-emerald-700 tabular-nums">
                          Saved {formatINR(lineTotals.discountPaise)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => removeLine(item.id)}
                        aria-label={`Remove row ${idx + 1}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add another line item
          </button>
          <span className="text-xs text-slate-500">
            {items.filter((i) => i.name.trim()).length} item(s) added
          </span>
        </div>
      </section>

      {/* Bottom: Payment / Notes + Live GST Totals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            4. Payment, Charges &amp; Notes
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="vch-pmode" className="block text-xs font-semibold text-slate-600 mb-1">
                Payment Status / Mode
              </label>
              <select
                id="vch-pmode"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode | 'credit')}
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
              >
                <option value="credit">Unpaid / On Credit</option>
                {PAYMENT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    Paid via {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="vch-pref" className="block text-xs font-semibold text-slate-600 mb-1">
                Ref / UTR / Cheque No.
              </label>
              <input
                id="vch-pref"
                type="text"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="Optional reference"
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
              />
            </div>

            <div className="sm:col-span-2 grid grid-cols-12 gap-2.5 pt-2 border-t border-slate-100">
              <div className="col-span-5">
                <label htmlFor="vch-extra-label" className="block text-xs font-semibold text-slate-600 mb-1">
                  Extra Charge Label
                </label>
                <input
                  id="vch-extra-label"
                  type="text"
                  value={extraLabel}
                  onChange={(e) => setExtraLabel(e.target.value)}
                  className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                />
              </div>
              <div className="col-span-4">
                <label htmlFor="vch-extra-amt" className="block text-xs font-semibold text-slate-600 mb-1">
                  Amount (₹)
                </label>
                <input
                  id="vch-extra-amt"
                  type="number"
                  min="0"
                  step="0.01"
                  value={extraAmount}
                  onChange={(e) => setExtraAmount(e.target.value)}
                  placeholder="0.00"
                  className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums bg-white"
                />
              </div>
              <div className="col-span-3">
                <label htmlFor="vch-extra-gst" className="block text-xs font-semibold text-slate-600 mb-1">
                  GST %
                </label>
                <select
                  id="vch-extra-gst"
                  value={String(extraGstRate)}
                  onChange={(e) => setExtraGstRate(Number(e.target.value) as GstRate)}
                  className="field-input w-full rounded-lg border border-slate-300 px-2 py-2 text-sm bg-white"
                >
                  {GST_RATES.map((r) => (
                    <option key={r} value={String(r)}>
                      {r}%
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="vch-notes" className="block text-xs font-semibold text-slate-600 mb-1">
                Narration / Delivery Note
              </label>
              <textarea
                id="vch-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Vehicle number, delivery notes, or internal narration synced to Tally"
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="vch-terms" className="block text-xs font-semibold text-slate-600 mb-1">
                Terms printed on Invoice
              </label>
              <textarea
                id="vch-terms"
                rows={2}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="field-input w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              />
            </div>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-2.5 text-sm">
            <h2 className="font-display text-base font-bold text-slate-900 mb-3">
              Summary &amp; GST Breakdown
            </h2>
            <div className="flex justify-between text-slate-600">
              <span>Subtotal (gross)</span>
              <span className="tabular-nums font-medium">{formatINR(totals.subtotalPaise)}</span>
            </div>
            {totals.totalDiscountPaise > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="tabular-nums font-medium">
                  − {formatINR(totals.totalDiscountPaise)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-slate-700 pt-1 border-t border-slate-100">
              <span className="font-medium">Taxable Value</span>
              <span className="tabular-nums font-semibold">
                {formatINR(totals.taxableTotalPaise)}
              </span>
            </div>
            {totals.taxMode === 'intra' ? (
              <>
                <div className="flex justify-between text-slate-600">
                  <span>CGST (Central Tax)</span>
                  <span className="tabular-nums">{formatINR(totals.cgstTotalPaise)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>SGST (State Tax)</span>
                  <span className="tabular-nums">{formatINR(totals.sgstTotalPaise)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-slate-600">
                <span>IGST (Integrated Tax)</span>
                <span className="tabular-nums">{formatINR(totals.igstTotalPaise)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roundOffEnabled}
                  onChange={(e) => setRoundOffEnabled(e.target.checked)}
                  className="accent-brand-600"
                />
                <span>Round Off (to ₹1)</span>
              </label>
              <span className="tabular-nums">{formatINR(totals.roundOffPaise)}</span>
            </div>

            <div className="rounded-xl bg-brand-700 text-white px-4 py-4 flex items-center justify-between mt-3">
              <div>
                <div className="text-xs font-medium text-brand-100 uppercase tracking-wider">
                  Grand Total
                </div>
                <div className="text-[11px] text-brand-200 mt-0.5">
                  {totals.taxMode === 'intra' ? 'Intra-state GST' : 'Inter-state IGST'}
                </div>
              </div>
              <div className="font-display text-2xl sm:text-3xl font-extrabold tabular-nums">
                {formatINR(totals.grandTotalPaise)}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold text-sm shadow-sm cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving
                ? 'Syncing…'
                : editingVoucher
                  ? tallyConnected
                    ? 'Update & Sync to Tally'
                    : 'Save Changes'
                  : tallyConnected
                    ? 'Save & Sync to Tally'
                    : 'Save (Queue for Tally Sync)'}
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setItems([emptyLine()]);
                  setExtraAmount('');
                  setNotes('');
                  setInlineError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear form
              </button>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${tallyConnected ? 'text-emerald-600' : 'text-amber-500'}`}
                />
                {tallyConnected
                  ? 'Live Tally XML sync ready'
                  : 'Tally offline — saves locally & queues'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Sticky mobile/tablet footer bar so Total + Save stay visible while scrolling */}
      <div className="no-print lg:hidden fixed inset-x-0 bottom-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 shadow-lg flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Grand Total
          </div>
          <div className="font-display text-lg font-extrabold text-brand-700 tabular-nums leading-tight">
            {formatINR(totals.grandTotalPaise)}
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold text-sm shadow-sm cursor-pointer shrink-0"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving…' : editingVoucher ? 'Update Bill' : 'Save & Sync'}
        </button>
      </div>
    </form>
  );
}
