import { getStateName } from '../data/indianStates';
import type { Voucher } from '../types/domain';
import { getBalancePaise, getPaidPaise, getPaymentStatus } from './format';

function csvCell(value: string | number): string {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportVouchersCsv(vouchers: Voucher[], filename = 'tallybridge-vouchers.csv'): void {
  const headers = [
    'Date',
    'Type',
    'Voucher No',
    'Supplier Ref',
    'Party Name',
    'Party GSTIN',
    'Place of Supply',
    'Taxable (INR)',
    'CGST (INR)',
    'SGST (INR)',
    'IGST (INR)',
    'Total (INR)',
    'Paid (INR)',
    'Balance (INR)',
    'Status',
    'Tally Sync',
  ];

  const rows = vouchers.map((v) => [
    v.date,
    v.type.toUpperCase(),
    v.voucherNumber,
    v.supplierInvoiceNumber ?? '',
    v.partySnapshot.name,
    v.partySnapshot.gstin,
    getStateName(v.placeOfSupplyStateCode),
    (v.totals.taxableTotalPaise / 100).toFixed(2),
    (v.totals.cgstTotalPaise / 100).toFixed(2),
    (v.totals.sgstTotalPaise / 100).toFixed(2),
    (v.totals.igstTotalPaise / 100).toFixed(2),
    (v.totals.grandTotalPaise / 100).toFixed(2),
    (getPaidPaise(v) / 100).toFixed(2),
    (getBalancePaise(v) / 100).toFixed(2),
    getPaymentStatus(v).toUpperCase(),
    v.tallySyncState ?? 'local',
  ]);

  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
