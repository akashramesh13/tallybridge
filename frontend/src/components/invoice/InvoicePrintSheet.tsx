import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { getStateName } from '../../data/indianStates';
import {
  amountInWordsINR,
  formatDateIN,
  formatINR,
  formatPlainNumber,
  getBalancePaise,
  getPaidPaise,
} from '../../lib/format';
import { buildUpiUri } from '../../lib/upi';
import type { BusinessProfile, CopyType, PrintFormat, Voucher } from '../../types/domain';

interface InvoicePrintSheetProps {
  voucher: Voucher;
  business: BusinessProfile;
  format?: PrintFormat;
  copyType?: CopyType;
}

export function InvoicePrintSheet({
  voucher,
  business,
  format = 'a4',
  copyType = 'ORIGINAL FOR RECIPIENT',
}: InvoicePrintSheetProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const isSale = voucher.type === 'sale';
  const paidPaise = getPaidPaise(voucher);
  const balancePaise = getBalancePaise(voucher);

  useEffect(() => {
    let active = true;
    if (!isSale || !business.showUpiQr || !business.upiId) {
      setQrDataUrl(null);
      return;
    }
    const uri = buildUpiUri({
      upiId: business.upiId,
      payeeName: business.name,
      amountPaise: balancePaise > 0 ? balancePaise : voucher.totals.grandTotalPaise,
      note: voucher.voucherNumber,
    });
    if (!uri) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(uri, { width: 160, margin: 1 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [isSale, business.showUpiQr, business.upiId, business.name, balancePaise, voucher.totals.grandTotalPaise, voucher.voucherNumber]);

  if (format === 'thermal') {
    return (
      <article
        data-print-format="thermal"
        className="print-sheet mx-auto w-[300px] bg-white text-slate-950 font-mono text-[11px] leading-snug p-4 border border-slate-300 shadow-sm"
      >
        <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
          <div className="font-bold text-sm uppercase">{business.name}</div>
          <div className="text-[10px]">{business.address}, {business.city}</div>
          {business.gstin && <div className="text-[10px]">GSTIN: {business.gstin}</div>}
          {business.phone && <div className="text-[10px]">Ph: {business.phone}</div>}
        </div>
        <div className="flex justify-between text-[10px] mb-1">
          <span>{isSale ? 'TAX INVOICE' : 'PURCHASE BILL'}</span>
          <span>{formatDateIN(voucher.date)}</span>
        </div>
        <div className="text-[10px] font-bold mb-1">No: {voucher.voucherNumber}</div>
        <div className="text-[10px] border-b border-dashed border-slate-400 pb-2 mb-2">
          <div>Party: {voucher.partySnapshot.name}</div>
          {voucher.partySnapshot.gstin && <div>GSTIN: {voucher.partySnapshot.gstin}</div>}
        </div>
        <table className="w-full text-[10px] border-b border-dashed border-slate-400 pb-2 mb-2">
          <thead>
            <tr className="border-b border-slate-300">
              <th className="text-left py-1">Item</th>
              <th className="text-right py-1">Qty</th>
              <th className="text-right py-1">Amt</th>
            </tr>
          </thead>
          <tbody>
            {voucher.items.map((item, idx) => {
              const line = voucher.totals.lines[idx];
              return (
                <tr key={item.id}>
                  <td className="py-1 pr-1">{item.name}</td>
                  <td className="text-right py-1 tabular-nums">{item.qty}</td>
                  <td className="text-right py-1 tabular-nums">
                    {formatPlainNumber(line?.lineTotalPaise ?? 0)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span>Taxable:</span>
            <span className="tabular-nums">{formatPlainNumber(voucher.totals.taxableTotalPaise)}</span>
          </div>
          {voucher.totals.taxMode === 'intra' ? (
            <>
              <div className="flex justify-between">
                <span>CGST:</span>
                <span className="tabular-nums">{formatPlainNumber(voucher.totals.cgstTotalPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>SGST:</span>
                <span className="tabular-nums">{formatPlainNumber(voucher.totals.sgstTotalPaise)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between">
              <span>IGST:</span>
              <span className="tabular-nums">{formatPlainNumber(voucher.totals.igstTotalPaise)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-xs border-t border-dashed border-slate-400 pt-1.5 mt-1">
            <span>TOTAL</span>
            <span className="tabular-nums">{formatINR(voucher.totals.grandTotalPaise)}</span>
          </div>
        </div>
        {qrDataUrl && (
          <div className="mt-3 flex flex-col items-center">
            <img src={qrDataUrl} alt="UPI Payment QR Code" className="w-24 h-24" />
            <span className="text-[9px] mt-0.5">Scan to Pay via UPI</span>
          </div>
        )}
        <div className="text-center text-[10px] mt-3 pt-2 border-t border-dashed border-slate-400">
          Thank you for your business!
        </div>
      </article>
    );
  }

  const isCompact = format === 'a5';

  return (
    <article
      data-print-format={format}
      className={`print-sheet mx-auto bg-white text-slate-900 border border-slate-200 shadow-sm ${
        isCompact ? 'max-w-[560px] p-5 text-[11px]' : 'max-w-[794px] p-8 text-[12px]'
      }`}
    >
      {/* Top Accent Bar */}
      <div className="h-1.5 bg-brand-600 -mx-0 mb-4 rounded-sm" />

      {/* Title Row */}
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-xl font-extrabold text-brand-700 tracking-tight">
              {business.name}
            </h2>
          </div>
          {business.tagline && <p className="text-xs text-slate-500">{business.tagline}</p>}
          <p className="text-xs text-slate-600 max-w-md">
            {business.address}
            {business.city ? `, ${business.city}` : ''}
            {business.pincode ? ` - ${business.pincode}` : ''}
          </p>
          <p className="text-xs text-slate-700 font-medium">
            GSTIN: <span className="tabular-nums">{business.gstin || 'Unregistered'}</span> · State:{' '}
            {getStateName(business.stateCode)}
          </p>
          <p className="text-xs text-slate-600">
            Ph: {business.phone || '—'}
            {business.email ? ` · ${business.email}` : ''}
          </p>
        </div>

        <div className="text-right shrink-0">
          <div className="inline-block text-[10px] font-bold tracking-wider uppercase text-brand-700 bg-brand-50 border border-brand-200 px-2 py-0.5 rounded">
            {copyType}
          </div>
          <div className="font-display text-lg font-extrabold text-slate-900 mt-1.5">
            {isSale ? 'TAX INVOICE' : 'PURCHASE VOUCHER'}
          </div>
          <dl className="mt-1.5 space-y-0.5 text-xs">
            <div className="flex justify-end gap-2">
              <dt className="text-slate-500">No:</dt>
              <dd className="font-bold text-slate-900 tabular-nums">{voucher.voucherNumber}</dd>
            </div>
            <div className="flex justify-end gap-2">
              <dt className="text-slate-500">Date:</dt>
              <dd className="font-medium tabular-nums">{formatDateIN(voucher.date)}</dd>
            </div>
            <div className="flex justify-end gap-2">
              <dt className="text-slate-500">Due:</dt>
              <dd className="font-medium tabular-nums">{formatDateIN(voucher.dueDate)}</dd>
            </div>
            {voucher.supplierInvoiceNumber && (
              <div className="flex justify-end gap-2">
                <dt className="text-slate-500">Ref No:</dt>
                <dd className="font-medium">{voucher.supplierInvoiceNumber}</dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      {/* Party & Place of Supply */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-3.5 my-4">
        <div className="sm:col-span-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {isSale ? 'Bill To' : 'Supplier'}
          </div>
          <div className="text-sm font-bold text-slate-900 mt-0.5">{voucher.partySnapshot.name}</div>
          {(voucher.partySnapshot.address || voucher.partySnapshot.city) && (
            <div className="text-xs text-slate-600 mt-0.5">
              {voucher.partySnapshot.address}
              {voucher.partySnapshot.city ? `, ${voucher.partySnapshot.city}` : ''}
              {voucher.partySnapshot.pincode ? ` - ${voucher.partySnapshot.pincode}` : ''}
            </div>
          )}
          <div className="text-xs text-slate-700 mt-1 space-x-3">
            <span>
              <strong>GSTIN:</strong> {voucher.partySnapshot.gstin || 'Unregistered (B2C)'}
            </span>
            {voucher.partySnapshot.phone && (
              <span>
                <strong>Ph:</strong> {voucher.partySnapshot.phone}
              </span>
            )}
          </div>
        </div>
        <div className="sm:border-l sm:border-slate-200 sm:pl-4 space-y-1 text-xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Place of Supply
          </div>
          <div className="font-semibold text-slate-900">
            {getStateName(voucher.placeOfSupplyStateCode)}
          </div>
          <div className="text-slate-600">
            Tax: {voucher.totals.taxMode === 'intra' ? 'CGST + SGST' : 'IGST'}
          </div>
          {voucher.dcNo && (
            <div className="text-slate-600">
              <strong>DC No:</strong> {voucher.dcNo}
            </div>
          )}
          {voucher.poNumber && (
            <div className="text-slate-600">
              <strong>PO No:</strong> {voucher.poNumber}
            </div>
          )}
          <div className="text-slate-600">
            Reverse Charge: {voucher.reverseCharge ? 'Yes' : 'No'}
          </div>
          {voucher.patientDetails && (
            <div className="pt-1.5 mt-1.5 border-t border-slate-200">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Patient Details
              </div>
              <div className="text-[11px] font-semibold text-slate-900 whitespace-pre-line mt-0.5">
                {voucher.patientDetails}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Line Items Table */}
      <table className="w-full border-collapse border border-slate-300 text-xs">
        <thead>
          <tr className="bg-brand-700 text-white">
            <th className="py-2 px-2 text-left w-8">#</th>
            <th className="py-2 px-2 text-left">Item / Description</th>
            <th className="py-2 px-2 text-left w-20">HSN/SAC</th>
            <th className="py-2 px-2 text-right w-18">Qty</th>
            <th className="py-2 px-2 text-right w-20">Rate (₹)</th>
            <th className="py-2 px-2 text-right w-16">Disc</th>
            <th className="py-2 px-2 text-right w-14">GST</th>
            <th className="py-2 px-2 text-right w-24">Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          {voucher.items.map((item, idx) => {
            const line = voucher.totals.lines[idx];
            if (!line) return null;
            return (
              <tr key={item.id} className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                <td className="py-2 px-2 border-t border-slate-200 tabular-nums text-slate-500">
                  {idx + 1}
                </td>
                <td className="py-2 px-2 border-t border-slate-200 font-medium text-slate-900">
                  {item.name}
                  {item.taxInclusive && (
                    <span className="ml-1 text-[10px] text-slate-500 font-normal">(incl. tax)</span>
                  )}
                </td>
                <td className="py-2 px-2 border-t border-slate-200 tabular-nums text-slate-600">
                  {item.hsn || '—'}
                </td>
                <td className="py-2 px-2 border-t border-slate-200 text-right tabular-nums">
                  {item.qty} <span className="text-slate-500">{item.unit}</span>
                </td>
                <td className="py-2 px-2 border-t border-slate-200 text-right tabular-nums">
                  {formatPlainNumber(item.ratePaise)}
                </td>
                <td className="py-2 px-2 border-t border-slate-200 text-right tabular-nums text-slate-600">
                  {line.discountPaise > 0
                    ? item.discountMode === 'percent'
                      ? `${item.discountValue}%`
                      : formatPlainNumber(line.discountPaise)
                    : '—'}
                </td>
                <td className="py-2 px-2 border-t border-slate-200 text-right tabular-nums text-slate-700">
                  {item.taxTreatment === 'taxable' ? `${line.effectiveGstRate}%` : item.taxTreatment}
                </td>
                <td className="py-2 px-2 border-t border-slate-200 text-right font-semibold tabular-nums">
                  {formatPlainNumber(line.lineTotalPaise)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Totals & Words */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 mt-4">
        <div className="sm:col-span-3 space-y-3">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <span>Amount Chargeable (in words)</span>
              <span>E. &amp; O.E</span>
            </div>
            <p className="text-xs font-bold text-slate-900 mt-1">
              INR {amountInWordsINR(voucher.totals.grandTotalPaise).replace(/^Rupees\s+/, '')}
            </p>
          </div>
          {voucher.notes && (
            <div className="text-xs text-slate-600">
              <strong className="text-slate-800">Note / Narration:</strong> {voucher.notes}
            </div>
          )}
        </div>

        <div className="sm:col-span-2 text-xs space-y-1.5">
          {voucher.totals.totalDiscountPaise > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Total Discount</span>
              <span className="tabular-nums">- {formatINR(voucher.totals.totalDiscountPaise)}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-700">
            <span>Taxable Amount</span>
            <span className="tabular-nums font-medium">
              {formatINR(voucher.totals.taxableTotalPaise)}
            </span>
          </div>
          {voucher.extraCharge && voucher.extraCharge.amountPaise > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>{voucher.extraCharge.label}</span>
              <span className="tabular-nums">{formatINR(voucher.extraCharge.amountPaise)}</span>
            </div>
          )}
          {voucher.totals.taxMode === 'intra' ? (
            <>
              <div className="flex justify-between text-slate-700">
                <span>CGST</span>
                <span className="tabular-nums">{formatINR(voucher.totals.cgstTotalPaise)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>SGST</span>
                <span className="tabular-nums">{formatINR(voucher.totals.sgstTotalPaise)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between text-slate-700">
              <span>IGST</span>
              <span className="tabular-nums">{formatINR(voucher.totals.igstTotalPaise)}</span>
            </div>
          )}
          {voucher.totals.roundOffPaise !== 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Round Off</span>
              <span className="tabular-nums">{formatINR(voucher.totals.roundOffPaise)}</span>
            </div>
          )}
          <div className="flex justify-between items-center bg-brand-700 text-white rounded-md px-3 py-2 mt-2 font-bold text-sm">
            <span>Grand Total</span>
            <span className="tabular-nums">{formatINR(voucher.totals.grandTotalPaise)}</span>
          </div>
          {paidPaise > 0 && (
            <div className="flex justify-between text-[11px] text-slate-600 pt-1 px-1">
              <span>Paid: {formatINR(paidPaise)}</span>
              <span className={balancePaise > 0 ? 'font-bold text-amber-800' : 'text-emerald-700 font-semibold'}>
                Bal: {formatINR(balancePaise)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* HSN Summary */}
      {voucher.totals.hsnSummary.length > 0 && (
        <div className="mt-5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
            HSN / SAC Tax Summary
          </div>
          <table className="w-full border-collapse border border-slate-200 text-[11px]">
            <thead>
              <tr className="bg-slate-100 text-slate-700">
                <th className="py-1.5 px-2 text-left border border-slate-200">HSN/SAC</th>
                <th className="py-1.5 px-2 text-right border border-slate-200">GST %</th>
                <th className="py-1.5 px-2 text-right border border-slate-200">Taxable</th>
                {voucher.totals.taxMode === 'intra' ? (
                  <>
                    <th className="py-1.5 px-2 text-right border border-slate-200">CGST</th>
                    <th className="py-1.5 px-2 text-right border border-slate-200">SGST</th>
                  </>
                ) : (
                  <th className="py-1.5 px-2 text-right border border-slate-200">IGST</th>
                )}
                <th className="py-1.5 px-2 text-right border border-slate-200">Total Tax</th>
              </tr>
            </thead>
            <tbody>
              {voucher.totals.hsnSummary.map((row) => (
                <tr key={`${row.hsn}-${row.gstRate}`}>
                  <td className="py-1 px-2 border border-slate-200 tabular-nums">{row.hsn}</td>
                  <td className="py-1 px-2 border border-slate-200 text-right tabular-nums">
                    {row.gstRate}%
                  </td>
                  <td className="py-1 px-2 border border-slate-200 text-right tabular-nums">
                    {formatPlainNumber(row.taxablePaise)}
                  </td>
                  {voucher.totals.taxMode === 'intra' ? (
                    <>
                      <td className="py-1 px-2 border border-slate-200 text-right tabular-nums">
                        {formatPlainNumber(row.cgstPaise)}
                      </td>
                      <td className="py-1 px-2 border border-slate-200 text-right tabular-nums">
                        {formatPlainNumber(row.sgstPaise)}
                      </td>
                    </>
                  ) : (
                    <td className="py-1 px-2 border border-slate-200 text-right tabular-nums">
                      {formatPlainNumber(row.igstPaise)}
                    </td>
                  )}
                  <td className="py-1 px-2 border border-slate-200 text-right font-semibold tabular-nums">
                    {formatPlainNumber(row.totalTaxPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {voucher.totals.hsnSummary.length > 0 && (
            <p className="text-[11px] text-slate-700 mt-2">
              <span className="text-slate-500">Tax Amount (in words): </span>
              <strong className="text-slate-900">
                INR {amountInWordsINR(voucher.totals.taxTotalPaise).replace(/^Rupees\s+/, '')}
              </strong>
            </p>
          )}
        </div>
      )}

      {/* Bank + UPI QR + Signatory */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-4 border-t border-slate-200 items-end">
        <div className="text-[11px] space-y-0.5 text-slate-700">
          {isSale && business.showBankDetails && business.accountNumber && (
            <>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Company&apos;s Bank Details
              </div>
              <div>
                A/c Holder&apos;s Name: <strong className="text-slate-900">{business.bankAccountHolder || business.name}</strong>
              </div>
              <div>
                Bank Name: <strong className="text-slate-900">{business.bankName}</strong>
              </div>
              <div className="tabular-nums">
                A/c No.: <strong className="text-slate-900">{business.accountNumber}</strong>
              </div>
              <div className="tabular-nums">
                Branch &amp; IFS Code: <strong className="text-slate-900">{business.bankBranch} &amp; {business.ifsc}</strong>
              </div>
              {business.upiId && <div className="font-medium text-brand-700">UPI: {business.upiId}</div>}
            </>
          )}
        </div>

        <div className="flex flex-col items-center justify-center">
          {qrDataUrl ? (
            <>
              <img
                src={qrDataUrl}
                alt="UPI Payment QR code"
                className="w-24 h-24 border border-slate-200 rounded p-1 bg-white"
              />
              <span className="text-[10px] font-medium text-slate-600 mt-1">
                Scan to pay {formatINR(balancePaise > 0 ? balancePaise : voucher.totals.grandTotalPaise)}
              </span>
            </>
          ) : (
            <div className="w-full border border-slate-300 rounded-lg p-3 text-center flex flex-col justify-between min-h-[104px]">
              <div className="text-[10px] font-semibold text-slate-600">
                Customer&apos;s Seal and Signature
              </div>
              <div className="h-8" />
            </div>
          )}
        </div>

        <div className="border border-slate-300 rounded-lg p-3 text-center flex flex-col justify-between min-h-[104px]">
          <div className="text-[11px] font-bold text-slate-800">for {business.name}</div>
          <div className="text-[10px] text-slate-500 pt-8 border-t border-dashed border-slate-300">
            Authorised Signatory
          </div>
        </div>
      </div>

      {voucher.terms && (
        <div className="mt-4 pt-3 border-t border-slate-200 text-[10px] text-slate-500 whitespace-pre-line">
          <div className="font-bold uppercase tracking-wider text-slate-600 mb-0.5">
            Terms &amp; Conditions
          </div>
          {voucher.terms}
        </div>
      )}
      <div className="mt-3 text-center text-[10px] text-slate-500">
        This is a Computer Generated Invoice
      </div>
    </article>
  );
}
