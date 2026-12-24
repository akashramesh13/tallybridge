import { describe, expect, it } from 'vitest';
import { amountInWordsINR } from '../format';
import { validateGstin } from '../gstin';
import { calculateLineItem, calculateVoucherTotals } from '../tax';
import type { LineItemDraft } from '../../types/domain';

function sampleLine(overrides: Partial<LineItemDraft> = {}): LineItemDraft {
  return {
    id: 'l1',
    productId: 'p1',
    name: 'Test Item',
    hsn: '8544',
    unit: 'pcs',
    qty: 10,
    ratePaise: 10000, // Rs 100
    discountMode: 'percent',
    discountValue: 0,
    gstRate: 18,
    taxTreatment: 'taxable',
    taxInclusive: false,
    ...overrides,
  };
}

describe('GST tax engine (exact integer paise math)', () => {
  it('splits intra-state GST equally into CGST and SGST', () => {
    const totals = calculateVoucherTotals({
      items: [sampleLine()],
      businessStateCode: '29',
      placeOfSupplyStateCode: '29',
      roundOffEnabled: true,
    });
    expect(totals.taxMode).toBe('intra');
    expect(totals.taxableTotalPaise).toBe(100000);
    expect(totals.cgstTotalPaise).toBe(9000);
    expect(totals.sgstTotalPaise).toBe(9000);
    expect(totals.igstTotalPaise).toBe(0);
    expect(totals.grandTotalPaise).toBe(118000);
  });

  it('applies IGST for inter-state supply', () => {
    const totals = calculateVoucherTotals({
      items: [sampleLine()],
      businessStateCode: '29',
      placeOfSupplyStateCode: '33',
      roundOffEnabled: true,
    });
    expect(totals.taxMode).toBe('inter');
    expect(totals.cgstTotalPaise).toBe(0);
    expect(totals.sgstTotalPaise).toBe(0);
    expect(totals.igstTotalPaise).toBe(18000);
    expect(totals.grandTotalPaise).toBe(118000);
  });

  it('back-calculates taxable value accurately when rate is tax-inclusive', () => {
    const line = calculateLineItem(
      sampleLine({ qty: 1, ratePaise: 11800, taxInclusive: true, gstRate: 18 }),
      'intra',
    );
    expect(line.taxablePaise).toBe(10000);
    expect(line.totalTaxPaise).toBe(1800);
    expect(line.lineTotalPaise).toBe(11800);
  });

  it('applies discount and groups HSN summary accurately', () => {
    const totals = calculateVoucherTotals({
      items: [
        sampleLine({ id: 'a', hsn: '8544', discountValue: 10 }), // Rs 900 taxable + 18% = 1062
        sampleLine({ id: 'b', hsn: '8544', qty: 1, ratePaise: 50000 }), // Rs 500 taxable + 18% = 590
      ],
      businessStateCode: '29',
      placeOfSupplyStateCode: '29',
    });
    expect(totals.totalDiscountPaise).toBe(10000);
    expect(totals.taxableTotalPaise).toBe(140000);
    expect(totals.hsnSummary).toHaveLength(1);
    expect(totals.hsnSummary[0]?.totalTaxPaise).toBe(25200);
  });

  it('rounds grand total to nearest rupee when round-off is enabled', () => {
    const totals = calculateVoucherTotals({
      items: [sampleLine({ qty: 1, ratePaise: 10035, gstRate: 0 })],
      businessStateCode: '29',
      placeOfSupplyStateCode: '29',
      roundOffEnabled: true,
    });
    expect(totals.preRoundGrandTotalPaise).toBe(10035);
    expect(totals.roundOffPaise).toBe(-35);
    expect(totals.grandTotalPaise).toBe(10000);
  });
});

describe('amountInWordsINR', () => {
  it('formats Indian lakhs and paise cleanly', () => {
    expect(amountInWordsINR(12456050)).toBe(
      'Rupees One Lakh Twenty Four Thousand Five Hundred Sixty and Fifty Paise Only',
    );
    expect(amountInWordsINR(0)).toBe('Rupees Zero Only');
  });
});

describe('validateGstin', () => {
  it('detects state code and validates format', () => {
    const ok = validateGstin('29AABCS1429B1Z5');
    expect(ok.valid).toBe(true);
    expect(ok.stateCode).toBe('29');
    expect(ok.stateName).toBe('Karnataka');

    const bad = validateGstin('12345');
    expect(bad.valid).toBe(false);
  });
});
