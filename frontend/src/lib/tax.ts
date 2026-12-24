import type {
  ExtraCharge,
  GstRate,
  HsnSummaryRow,
  LineItemDraft,
  LineItemTotals,
  TaxMode,
  VoucherTotals,
} from '../types/domain';

export function resolveTaxMode(
  businessStateCode: string,
  placeOfSupplyStateCode: string,
  override: TaxMode | null,
): TaxMode {
  if (override) return override;
  const bCode = businessStateCode.trim().padStart(2, '0');
  const pCode = placeOfSupplyStateCode.trim().padStart(2, '0');
  if (!bCode || !pCode) return 'intra';
  return bCode === pCode ? 'intra' : 'inter';
}

function splitTaxPaise(
  totalTaxPaise: number,
  taxMode: TaxMode,
): { cgstPaise: number; sgstPaise: number; igstPaise: number } {
  if (taxMode === 'inter') {
    return { cgstPaise: 0, sgstPaise: 0, igstPaise: totalTaxPaise };
  }
  const half = Math.floor(totalTaxPaise / 2);
  // Assign any odd paisa to SGST so cgst + sgst strictly equals totalTaxPaise
  return { cgstPaise: half, sgstPaise: totalTaxPaise - half, igstPaise: 0 };
}

export function calculateLineItem(item: LineItemDraft, taxMode: TaxMode): LineItemTotals {
  const qty = Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 0;
  const ratePaise = Number.isFinite(item.ratePaise) && item.ratePaise >= 0 ? Math.round(item.ratePaise) : 0;
  const effectiveGstRate: GstRate = item.taxTreatment === 'taxable' ? item.gstRate : 0;

  const grossRawPaise = Math.round(qty * ratePaise);

  let discountPaise = 0;
  if (item.discountMode === 'percent') {
    const pct = Math.min(100, Math.max(0, Number.isFinite(item.discountValue) ? item.discountValue : 0));
    discountPaise = Math.round((grossRawPaise * pct) / 100);
  } else {
    const flat = Number.isFinite(item.discountValue) ? Math.max(0, Math.round(item.discountValue)) : 0;
    discountPaise = Math.min(grossRawPaise, flat);
  }

  const afterDiscountPaise = Math.max(0, grossRawPaise - discountPaise);

  let taxablePaise: number;
  let totalTaxPaise: number;
  let lineTotalPaise: number;

  if (effectiveGstRate === 0) {
    taxablePaise = afterDiscountPaise;
    totalTaxPaise = 0;
    lineTotalPaise = afterDiscountPaise;
  } else if (item.taxInclusive) {
    // Back-calculate taxable value from tax-inclusive amount
    taxablePaise = Math.round((afterDiscountPaise * 100) / (100 + effectiveGstRate));
    totalTaxPaise = afterDiscountPaise - taxablePaise;
    lineTotalPaise = afterDiscountPaise;
  } else {
    taxablePaise = afterDiscountPaise;
    totalTaxPaise = Math.round((taxablePaise * effectiveGstRate) / 100);
    lineTotalPaise = taxablePaise + totalTaxPaise;
  }

  const { cgstPaise, sgstPaise, igstPaise } = splitTaxPaise(totalTaxPaise, taxMode);

  return {
    lineId: item.id,
    grossPaise: grossRawPaise,
    discountPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalTaxPaise,
    lineTotalPaise,
    effectiveGstRate,
  };
}

export function calculateVoucherTotals(params: {
  items: LineItemDraft[];
  businessStateCode: string;
  placeOfSupplyStateCode: string;
  taxModeOverride?: TaxMode | null;
  extraCharge?: ExtraCharge | null;
  roundOffEnabled?: boolean;
}): VoucherTotals {
  const taxMode = resolveTaxMode(
    params.businessStateCode,
    params.placeOfSupplyStateCode,
    params.taxModeOverride ?? null,
  );

  const lines = params.items.map((item) => calculateLineItem(item, taxMode));

  let subtotalPaise = 0;
  let totalDiscountPaise = 0;
  let taxableTotalPaise = 0;
  let cgstTotalPaise = 0;
  let sgstTotalPaise = 0;
  let igstTotalPaise = 0;

  const hsnMap = new Map<string, HsnSummaryRow>();

  params.items.forEach((item, idx) => {
    const lineTotals = lines[idx];
    if (!lineTotals) return;

    subtotalPaise += lineTotals.grossPaise;
    totalDiscountPaise += lineTotals.discountPaise;
    taxableTotalPaise += lineTotals.taxablePaise;
    cgstTotalPaise += lineTotals.cgstPaise;
    sgstTotalPaise += lineTotals.sgstPaise;
    igstTotalPaise += lineTotals.igstPaise;

    const hsnKey = `${item.hsn.trim() || '—'}|${lineTotals.effectiveGstRate}|${item.taxTreatment}`;
    const existing = hsnMap.get(hsnKey);
    if (existing) {
      existing.taxablePaise += lineTotals.taxablePaise;
      existing.cgstPaise += lineTotals.cgstPaise;
      existing.sgstPaise += lineTotals.sgstPaise;
      existing.igstPaise += lineTotals.igstPaise;
      existing.totalTaxPaise += lineTotals.totalTaxPaise;
    } else {
      hsnMap.set(hsnKey, {
        hsn: item.hsn.trim() || '—',
        gstRate: lineTotals.effectiveGstRate,
        taxTreatment: item.taxTreatment,
        taxablePaise: lineTotals.taxablePaise,
        cgstPaise: lineTotals.cgstPaise,
        sgstPaise: lineTotals.sgstPaise,
        igstPaise: lineTotals.igstPaise,
        totalTaxPaise: lineTotals.totalTaxPaise,
      });
    }
  });

  let extraChargeTaxablePaise = 0;
  let extraChargeTaxPaise = 0;
  if (params.extraCharge && params.extraCharge.amountPaise > 0) {
    extraChargeTaxablePaise = Math.round(params.extraCharge.amountPaise);
    extraChargeTaxPaise = Math.round(
      (extraChargeTaxablePaise * params.extraCharge.gstRate) / 100,
    );
    const split = splitTaxPaise(extraChargeTaxPaise, taxMode);
    taxableTotalPaise += extraChargeTaxablePaise;
    cgstTotalPaise += split.cgstPaise;
    sgstTotalPaise += split.sgstPaise;
    igstTotalPaise += split.igstPaise;
  }

  const taxTotalPaise = cgstTotalPaise + sgstTotalPaise + igstTotalPaise;
  const preRoundGrandTotalPaise = taxableTotalPaise + taxTotalPaise;

  let roundOffPaise = 0;
  let grandTotalPaise = preRoundGrandTotalPaise;
  if (params.roundOffEnabled !== false) {
    grandTotalPaise = Math.round(preRoundGrandTotalPaise / 100) * 100;
    roundOffPaise = grandTotalPaise - preRoundGrandTotalPaise;
  }

  return {
    taxMode,
    lines,
    subtotalPaise,
    totalDiscountPaise,
    extraChargeTaxablePaise,
    extraChargeTaxPaise,
    taxableTotalPaise,
    cgstTotalPaise,
    sgstTotalPaise,
    igstTotalPaise,
    taxTotalPaise,
    preRoundGrandTotalPaise,
    roundOffPaise,
    grandTotalPaise,
    hsnSummary: Array.from(hsnMap.values()),
  };
}
