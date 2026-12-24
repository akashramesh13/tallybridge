import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { getStateName } from '../../data/indianStates';
import {
  amountInWordsINR,
  formatDateIN,
  formatINR,
  formatPlainNumber,
} from '../../lib/format';
import { buildUpiUri } from '../../lib/upi';
import type { BusinessProfile, CopyType, InvoiceTemplateStyle, PrintFormat, Voucher } from '../../types/domain';

interface InvoicePrintSheetProps {
  voucher: Voucher;
  business: BusinessProfile;
  format?: PrintFormat;
  copyType?: CopyType;
  includeUpiQr?: boolean;
  templateStyle?: InvoiceTemplateStyle;
}

export function InvoicePrintSheet({
  voucher,
  business,
  format = 'a4',
  copyType = 'ORIGINAL FOR RECIPIENT',
  includeUpiQr = false,
  templateStyle = 'classic',
}: InvoicePrintSheetProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [logoSrc, setLogoSrc] = useState<string | null>(business.logoDataUrl || '/api/assets/logo');
  const [sigSrc, setSigSrc] = useState<string | null>(
    business.signatureDataUrl || '/api/assets/signature',
  );
  const isSale = voucher.type === 'sale';

  useEffect(() => {
    setLogoSrc(business.logoDataUrl || '/api/assets/logo');
  }, [business.logoDataUrl]);

  useEffect(() => {
    setSigSrc(business.signatureDataUrl || '/api/assets/signature');
  }, [business.signatureDataUrl]);

  useEffect(() => {
    let active = true;
    if (!isSale || !includeUpiQr || !business.upiId) {
      setQrDataUrl(null);
      return;
    }
    const uri = buildUpiUri({
      upiId: business.upiId,
      payeeName: business.name,
      amountPaise: voucher.totals.grandTotalPaise,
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
  }, [isSale, includeUpiQr, business.upiId, business.name, voucher.totals.grandTotalPaise, voucher.voucherNumber]);

  // Build rate-wise inline tax lines matching Tally Sample.pdf (e.g. "Output CGST @ 2.50%")
  const taxBreakdownRows = (() => {
    const cgstMap = new Map<number, number>();
    const sgstMap = new Map<number, number>();
    const igstMap = new Map<number, number>();

    voucher.totals.lines.forEach((line) => {
      if (line.cgstPaise > 0) {
        const half = line.effectiveGstRate / 2;
        cgstMap.set(half, (cgstMap.get(half) ?? 0) + line.cgstPaise);
      }
      if (line.sgstPaise > 0) {
        const half = line.effectiveGstRate / 2;
        sgstMap.set(half, (sgstMap.get(half) ?? 0) + line.sgstPaise);
      }
      if (line.igstPaise > 0) {
        igstMap.set(line.effectiveGstRate, (igstMap.get(line.effectiveGstRate) ?? 0) + line.igstPaise);
      }
    });

    const rows: Array<{ label: string; rateLabel: string; amountPaise: number }> = [];
    const prefix = isSale ? 'Output' : 'Input';
    for (const [rate, amt] of cgstMap) {
      rows.push({ label: `${prefix} CGST @ ${rate.toFixed(2)}%`, rateLabel: `${rate.toFixed(2)} %`, amountPaise: amt });
    }
    for (const [rate, amt] of sgstMap) {
      rows.push({ label: `${prefix} SGST @ ${rate.toFixed(2)}%`, rateLabel: `${rate.toFixed(2)} %`, amountPaise: amt });
    }
    for (const [rate, amt] of igstMap) {
      rows.push({ label: `${prefix} IGST @ ${rate.toFixed(2)}%`, rateLabel: `${rate.toFixed(2)} %`, amountPaise: amt });
    }
    return rows;
  })();

  const totalQty = voucher.items.reduce((sum, item) => sum + (item.qty || 0), 0);
  const firstUnit = voucher.items[0]?.unit === 'pcs' ? 'Nos' : voucher.items[0]?.unit || 'Nos';

  if (format === 'thermal') {
    return (
      <article
        data-print-format="thermal"
        className="print-sheet mx-auto w-[300px] bg-white text-slate-950 font-mono text-[11px] leading-snug p-4 border border-slate-300 shadow-sm"
      >
        <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
          <div className="font-bold text-sm uppercase">{business.name}</div>
          <div className="text-[10px]">
            {business.address}, {business.city}
          </div>
          {business.gstin && <div className="text-[10px]">GSTIN: {business.gstin}</div>}
          {business.email && <div className="text-[10px]">{business.email}</div>}
        </div>
        <div className="flex justify-between text-[10px] mb-1">
          <span>{isSale ? 'TAX INVOICE' : 'PURCHASE BILL'}</span>
          <span>{formatDateIN(voucher.date)}</span>
        </div>
        <div className="text-[10px] font-bold mb-1">No: {voucher.voucherNumber}</div>
        <div className="text-[10px] border-b border-dashed border-slate-400 pb-2 mb-2">
          <div>Buyer: {voucher.partySnapshot.name}</div>
          {voucher.partySnapshot.gstin && <div>GSTIN: {voucher.partySnapshot.gstin}</div>}
          {voucher.patientDetails && (
            <div className="whitespace-pre-line mt-1">{voucher.patientDetails}</div>
          )}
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
                    {formatPlainNumber(line?.taxablePaise ?? 0)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="space-y-0.5 text-[10px]">
          {taxBreakdownRows.map((tr) => (
            <div key={tr.label} className="flex justify-between">
              <span>{tr.label}:</span>
              <span className="tabular-nums">{formatPlainNumber(tr.amountPaise)}</span>
            </div>
          ))}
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
          This is a Computer Generated Invoice
        </div>
      </article>
    );
  }

  const isCompact = format === 'a5';

  if (templateStyle === 'modern') {
    return (
      <article
        data-print-format={format}
        className={`print-sheet mx-auto bg-white text-slate-900 border border-slate-200 rounded-xl shadow-sm ${
          isCompact ? 'max-w-[560px] p-5 text-[11px]' : 'max-w-[794px] p-8 text-[12px]'
        }`}
      >
        <div className="h-1.5 bg-brand-600 rounded-full mb-4" />
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3">
            {logoSrc && (
              <img
                src={logoSrc}
                alt={`${business.name} logo`}
                onError={() => setLogoSrc(null)}
                className="w-16 h-12 object-contain shrink-0"
              />
            )}
            <div className="space-y-0.5 text-xs text-slate-600">
              <div className="font-display text-lg font-extrabold text-brand-700">
                {business.name}
              </div>
              <div>
                {business.address}
                {business.city ? `, ${business.city}` : ''}
                {business.pincode ? ` - ${business.pincode}` : ''}
              </div>
              <div>
                GSTIN: <strong className="text-slate-800">{business.gstin || '—'}</strong> ·{' '}
                {getStateName(business.stateCode)}
              </div>
              {business.email && <div>{business.email}</div>}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="font-display text-base font-extrabold text-slate-900">
              {isSale ? 'TAX INVOICE' : 'PURCHASE VOUCHER'}
            </div>
            <div className="text-xs font-bold tabular-nums mt-1">{voucher.voucherNumber}</div>
            <div className="text-xs text-slate-500 tabular-nums">{formatDateIN(voucher.date)}</div>
            {voucher.dcNo && <div className="text-[11px] text-slate-600 mt-0.5">DC: {voucher.dcNo}</div>}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-3.5 my-4 text-xs">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {isSale ? 'Bill To' : 'Supplier'}
            </div>
            <div className="font-bold text-sm text-slate-900 mt-0.5">{voucher.partySnapshot.name}</div>
            {voucher.partySnapshot.address && <div className="text-slate-600">{voucher.partySnapshot.address}</div>}
            <div className="text-slate-600 mt-0.5">{getStateName(voucher.placeOfSupplyStateCode)}</div>
          </div>
          {voucher.patientDetails && (
            <div className="sm:border-l sm:border-slate-200 sm:pl-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Patient Details
              </div>
              <div className="font-semibold text-slate-900 whitespace-pre-line mt-0.5">
                {voucher.patientDetails}
              </div>
            </div>
          )}
        </div>

        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-brand-700 text-white">
              <th className="py-2 px-2.5 text-left rounded-tl-md">#</th>
              <th className="py-2 px-2.5 text-left">Item</th>
              <th className="py-2 px-2.5 text-right">Qty</th>
              <th className="py-2 px-2.5 text-right">Rate</th>
              <th className="py-2 px-2.5 text-right">GST</th>
              <th className="py-2 px-2.5 text-right rounded-tr-md">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {voucher.items.map((item, idx) => {
              const line = voucher.totals.lines[idx];
              if (!line) return null;
              return (
                <tr key={item.id}>
                  <td className="py-2 px-2.5 text-slate-500 tabular-nums">{idx + 1}</td>
                  <td className="py-2 px-2.5 font-semibold text-slate-900">{item.name}</td>
                  <td className="py-2 px-2.5 text-right tabular-nums">
                    {item.qty} {item.unit === 'pcs' ? 'Nos' : item.unit}
                  </td>
                  <td className="py-2 px-2.5 text-right tabular-nums">{formatPlainNumber(item.ratePaise)}</td>
                  <td className="py-2 px-2.5 text-right tabular-nums">{line.effectiveGstRate}%</td>
                  <td className="py-2 px-2.5 text-right font-bold tabular-nums">
                    {formatPlainNumber(line.lineTotalPaise)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="flex flex-wrap justify-between gap-4 mt-5 items-start">
          <div className="max-w-sm text-xs space-y-2">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Amount in Words</div>
              <div className="font-bold text-slate-900 mt-0.5">
                INR {amountInWordsINR(voucher.totals.grandTotalPaise).replace(/^Rupees\s+/, '')}
              </div>
            </div>
            {business.showBankDetails && business.accountNumber && (
              <div className="text-[11px] text-slate-700 leading-snug">
                <strong>{business.bankName}</strong> ({business.bankBranch}) · A/c:{' '}
                <strong className="tabular-nums">{business.accountNumber}</strong> · IFSC:{' '}
                <strong>{business.ifsc}</strong>
              </div>
            )}
          </div>
          <div className="w-60 space-y-1 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Taxable Value</span>
              <span className="tabular-nums">{formatINR(voucher.totals.taxableTotalPaise)}</span>
            </div>
            {taxBreakdownRows.map((tr) => (
              <div key={tr.label} className="flex justify-between text-slate-600">
                <span>{tr.label}</span>
                <span className="tabular-nums">{formatINR(tr.amountPaise)}</span>
              </div>
            ))}
            <div className="flex justify-between items-center bg-brand-700 text-white rounded-lg px-3 py-2 font-bold text-sm mt-2">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatINR(voucher.totals.grandTotalPaise)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-end justify-between gap-4 mt-6 pt-4 border-t border-slate-200">
          {qrDataUrl ? (
            <div className="text-center">
              <img src={qrDataUrl} alt="UPI Payment QR code" className="w-20 h-20 border border-slate-200 rounded p-1" />
              <div className="text-[10px] text-slate-500 mt-0.5">Scan to Pay (UPI)</div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">E. &amp; O.E</div>
          )}
          <div className="text-right">
            <div className="text-xs font-bold text-slate-800">for {business.name}</div>
            {sigSrc && (
              <img
                src={sigSrc}
                alt="Authorised signatory"
                onError={() => setSigSrc(null)}
                className="h-12 ml-auto my-1 object-contain"
              />
            )}
            <div className="text-[10px] text-slate-500">Authorised Signatory</div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-print-format={format}
      className={`print-sheet mx-auto bg-white text-slate-950 border border-slate-400 shadow-sm ${
        isCompact ? 'max-w-[560px] p-5 text-[11px]' : 'max-w-[794px] p-6 text-[12px]'
      }`}
    >
      {/* Centered Title matching Tally Sample.pdf */}
      <div className="relative text-center mb-1.5">
        <span className="font-bold text-base tracking-tight">
          {isSale ? 'Tax Invoice' : 'Purchase Voucher'}
        </span>
        {copyType !== 'ORIGINAL FOR RECIPIENT' && (
          <span className="absolute right-0 top-1 text-[9px] uppercase text-slate-600">
            ({copyType})
          </span>
        )}
      </div>

      {/* Outer bordered grid matching classic clean Tally layout */}
      <div className="border border-slate-800">
        {/* Top half: Seller + Invoice Meta */}
        <div className="grid grid-cols-12 border-b border-slate-800">
          {/* Seller Header */}
          <div className="col-span-6 p-2.5 border-r border-slate-800 flex items-start gap-2.5">
            {logoSrc && (
              <img
                src={logoSrc}
                alt={`${business.name} logo`}
                onError={() => setLogoSrc(null)}
                className="w-16 h-12 object-contain shrink-0 mt-0.5"
              />
            )}
            <div className="text-[11px] leading-snug">
              <div className="font-extrabold text-sm text-slate-950">{business.name}</div>
              <div>{business.address}</div>
              <div>
                {business.city}
                {business.pincode ? ` - ${business.pincode}` : ''}
              </div>
              {business.gstin && (
                <div>
                  GSTIN/UIN: <strong>{business.gstin}</strong>
                </div>
              )}
              <div>State Name : {getStateName(business.stateCode).replace(' (', ', Code : ').replace(')', '')}</div>
              {business.email && <div>E-Mail : {business.email}</div>}
              {business.phone && <div>Phone : {business.phone}</div>}
            </div>
          </div>

          {/* Right Meta Grid */}
          <div className="col-span-6 grid grid-cols-2 text-[11px]">
            <div className="p-1.5 border-b border-r border-slate-800">
              <div className="text-[10px] text-slate-600">Invoice No</div>
              <div className="font-bold tabular-nums">{voucher.voucherNumber}</div>
            </div>
            <div className="p-1.5 border-b border-slate-800">
              <div className="text-[10px] text-slate-600">Dated</div>
              <div className="font-bold tabular-nums">{formatDateIN(voucher.date)}</div>
            </div>
            <div className="p-1.5 border-b border-r border-slate-800">
              <div className="text-[10px] text-slate-600">Delivery Note</div>
              <div className="font-medium">{voucher.deliveryNote || '\u00a0'}</div>
            </div>
            <div className="p-1.5 border-b border-slate-800">
              <div className="text-[10px] text-slate-600">Mode/Terms of Payment</div>
              <div className="font-medium">
                {voucher.paymentModeHint && voucher.paymentModeHint !== 'credit'
                  ? voucher.paymentModeHint.toUpperCase()
                  : '\u00a0'}
              </div>
            </div>
            <div className="p-1.5 border-b border-r border-slate-800">
              <div className="text-[10px] text-slate-600">Reference</div>
              <div className="font-medium">{voucher.supplierInvoiceNumber || '\u00a0'}</div>
            </div>
            <div className="p-1.5 border-b border-slate-800">
              <div className="text-[10px] text-slate-600">DC No</div>
              <div className="font-medium">{voucher.dcNo || '\u00a0'}</div>
            </div>
            <div className="p-1.5 border-r border-slate-800">
              <div className="text-[10px] text-slate-600">Purchase Order No</div>
              <div className="font-medium">{voucher.poNumber || '\u00a0'}</div>
            </div>
            <div className="p-1.5">
              <div className="text-[10px] text-slate-600">Destination</div>
              <div className="font-medium">{voucher.destination || '\u00a0'}</div>
            </div>
          </div>
        </div>

        {/* Buyer + Patient Details Row */}
        <div className="grid grid-cols-12 border-b border-slate-800 min-h-[82px]">
          <div className="col-span-6 p-2.5 border-r border-slate-800 text-[11px] leading-snug">
            <div className="text-[10px] text-slate-600">{isSale ? 'Buyer' : 'Supplier'}</div>
            <div className="font-bold text-xs text-slate-950 mt-0.5">{voucher.partySnapshot.name}</div>
            {voucher.partySnapshot.address && <div>{voucher.partySnapshot.address}</div>}
            {(voucher.partySnapshot.city || voucher.partySnapshot.pincode) && (
              <div>
                {voucher.partySnapshot.city} {voucher.partySnapshot.pincode}
              </div>
            )}
            {voucher.partySnapshot.gstin && (
              <div>
                GSTIN/UIN : <strong>{voucher.partySnapshot.gstin}</strong>
              </div>
            )}
            <div>
              State Name : {getStateName(voucher.placeOfSupplyStateCode).replace(' (', ', Code : ').replace(')', '')}
            </div>
          </div>

          <div className="col-span-6 p-2.5 text-[11px] leading-snug">
            {voucher.patientDetails ? (
              <>
                <div className="text-[10px] text-slate-600">Patient Details</div>
                <div className="font-bold text-xs text-slate-950 whitespace-pre-line mt-0.5">
                  {voucher.patientDetails}
                </div>
              </>
            ) : voucher.notes ? (
              <>
                <div className="text-[10px] text-slate-600">Narration / Notes</div>
                <div className="mt-0.5 whitespace-pre-line">{voucher.notes}</div>
              </>
            ) : null}
          </div>
        </div>

        {/* Line Items Table (matching Tally Sample.pdf with inline CGST/SGST rows!) */}
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="border-b border-slate-800 text-slate-900">
              <th className="py-1.5 px-2 text-left border-r border-slate-800 w-9">Sl No.</th>
              <th className="py-1.5 px-2 text-left border-r border-slate-800">Description of Goods</th>
              <th className="py-1.5 px-2 text-center border-r border-slate-800 w-20">HSN/SAC</th>
              <th className="py-1.5 px-2 text-right border-r border-slate-800 w-20">Quantity</th>
              <th className="py-1.5 px-2 text-right border-r border-slate-800 w-20">Rate</th>
              <th className="py-1.5 px-2 text-center border-r border-slate-800 w-12">per</th>
              <th className="py-1.5 px-2 text-right w-28">Amount</th>
            </tr>
          </thead>
          <tbody>
            {voucher.items.map((item, idx) => {
              const line = voucher.totals.lines[idx];
              if (!line) return null;
              const unitLabel = item.unit === 'pcs' ? 'Nos' : item.unit;
              return (
                <tr key={item.id} className="align-top">
                  <td className="py-1.5 px-2 border-r border-slate-800 tabular-nums">{idx + 1}</td>
                  <td className="py-1.5 px-2 border-r border-slate-800 font-bold">{item.name}</td>
                  <td className="py-1.5 px-2 border-r border-slate-800 text-center tabular-nums">
                    {item.hsn || ''}
                  </td>
                  <td className="py-1.5 px-2 border-r border-slate-800 text-right font-bold tabular-nums">
                    {item.qty} {unitLabel}
                  </td>
                  <td className="py-1.5 px-2 border-r border-slate-800 text-right tabular-nums">
                    {formatPlainNumber(item.ratePaise)}
                  </td>
                  <td className="py-1.5 px-2 border-r border-slate-800 text-center">{unitLabel}</td>
                  <td className="py-1.5 px-2 text-right font-bold tabular-nums">
                    {formatPlainNumber(line.taxablePaise)}
                  </td>
                </tr>
              );
            })}

            {/* Inline GST rows matching Tally Sample.pdf */}
            {taxBreakdownRows.map((tr) => (
              <tr key={tr.label}>
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 border-r border-slate-800 text-right font-bold italic">
                  {tr.label}
                </td>
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 border-r border-slate-800 text-right italic tabular-nums">
                  {tr.rateLabel.replace(' %', '')}
                </td>
                <td className="py-1 px-2 border-r border-slate-800 text-center">%</td>
                <td className="py-1 px-2 text-right font-bold tabular-nums">
                  {formatPlainNumber(tr.amountPaise)}
                </td>
              </tr>
            ))}

            {voucher.totals.roundOffPaise !== 0 && (
              <tr>
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 border-r border-slate-800 text-right italic">Rounded Off</td>
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 border-r border-slate-800" />
                <td className="py-1 px-2 text-right tabular-nums">
                  {formatPlainNumber(voucher.totals.roundOffPaise)}
                </td>
              </tr>
            )}

            {/* Spacer row so printed invoice has clean height */}
            <tr className="h-16">
              <td className="border-r border-slate-800" />
              <td className="border-r border-slate-800" />
              <td className="border-r border-slate-800" />
              <td className="border-r border-slate-800" />
              <td className="border-r border-slate-800" />
              <td className="border-r border-slate-800" />
              <td />
            </tr>

            {/* Total Row */}
            <tr className="border-t border-b border-slate-800 font-bold">
              <td className="py-1.5 px-2 border-r border-slate-800" />
              <td className="py-1.5 px-2 border-r border-slate-800 text-right font-normal">Total</td>
              <td className="py-1.5 px-2 border-r border-slate-800" />
              <td className="py-1.5 px-2 border-r border-slate-800 text-right tabular-nums">
                {totalQty} {firstUnit}
              </td>
              <td className="py-1.5 px-2 border-r border-slate-800" />
              <td className="py-1.5 px-2 border-r border-slate-800" />
              <td className="py-1.5 px-2 text-right text-sm tabular-nums">
                {formatINR(voucher.totals.grandTotalPaise)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Amount Chargeable in words */}
        <div className="px-2.5 py-1.5 border-b border-slate-800 flex items-start justify-between gap-2 text-[11px]">
          <div>
            <div className="text-[10px] text-slate-600">Amount Chargeable (in words)</div>
            <div className="font-bold">
              INR {amountInWordsINR(voucher.totals.grandTotalPaise).replace(/^Rupees\s+/, '')}
            </div>
          </div>
          <span className="italic text-[10px]">E. &amp; O.E</span>
        </div>

        {/* HSN / SAC Tax Summary Table */}
        {voucher.totals.hsnSummary.length > 0 && (
          <table className="w-full border-collapse text-[10px] border-b border-slate-800">
            <thead>
              <tr className="border-b border-slate-800">
                <th rowSpan={2} className="py-1 px-2 text-center border-r border-slate-800 font-normal">
                  HSN/SAC
                </th>
                <th rowSpan={2} className="py-1 px-2 text-center border-r border-slate-800 font-normal">
                  Taxable Value
                </th>
                {voucher.totals.taxMode === 'intra' ? (
                  <>
                    <th colSpan={2} className="py-0.5 px-2 text-center border-r border-b border-slate-800 font-normal">
                      Central Tax
                    </th>
                    <th colSpan={2} className="py-0.5 px-2 text-center border-r border-b border-slate-800 font-normal">
                      State Tax
                    </th>
                  </>
                ) : (
                  <th colSpan={2} className="py-0.5 px-2 text-center border-r border-b border-slate-800 font-normal">
                    Integrated Tax
                  </th>
                )}
                <th rowSpan={2} className="py-1 px-2 text-center font-normal">
                  Total Tax Amount
                </th>
              </tr>
              <tr className="border-b border-slate-800">
                {voucher.totals.taxMode === 'intra' ? (
                  <>
                    <th className="py-0.5 px-1.5 text-center border-r border-slate-800 font-normal">Rate</th>
                    <th className="py-0.5 px-1.5 text-center border-r border-slate-800 font-normal">Amount</th>
                    <th className="py-0.5 px-1.5 text-center border-r border-slate-800 font-normal">Rate</th>
                    <th className="py-0.5 px-1.5 text-center border-r border-slate-800 font-normal">Amount</th>
                  </>
                ) : (
                  <>
                    <th className="py-0.5 px-1.5 text-center border-r border-slate-800 font-normal">Rate</th>
                    <th className="py-0.5 px-1.5 text-center border-r border-slate-800 font-normal">Amount</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {voucher.totals.hsnSummary.map((row) => (
                <tr key={`${row.hsn}-${row.gstRate}`}>
                  <td className="py-1 px-2 border-r border-slate-800 tabular-nums">
                    {row.hsn === '—' ? '' : row.hsn}
                  </td>
                  <td className="py-1 px-2 text-right border-r border-slate-800 tabular-nums">
                    {formatPlainNumber(row.taxablePaise)}
                  </td>
                  {voucher.totals.taxMode === 'intra' ? (
                    <>
                      <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                        {(row.gstRate / 2).toFixed(2)}%
                      </td>
                      <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                        {formatPlainNumber(row.cgstPaise)}
                      </td>
                      <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                        {(row.gstRate / 2).toFixed(2)}%
                      </td>
                      <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                        {formatPlainNumber(row.sgstPaise)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                        {row.gstRate.toFixed(2)}%
                      </td>
                      <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                        {formatPlainNumber(row.igstPaise)}
                      </td>
                    </>
                  )}
                  <td className="py-1 px-2 text-right tabular-nums">
                    {formatPlainNumber(row.totalTaxPaise)}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-slate-800 font-bold">
                <td className="py-1 px-2 text-right border-r border-slate-800">Total</td>
                <td className="py-1 px-2 text-right border-r border-slate-800 tabular-nums">
                  {formatPlainNumber(voucher.totals.taxableTotalPaise)}
                </td>
                {voucher.totals.taxMode === 'intra' ? (
                  <>
                    <td className="py-1 px-1.5 border-r border-slate-800" />
                    <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                      {formatPlainNumber(voucher.totals.cgstTotalPaise)}
                    </td>
                    <td className="py-1 px-1.5 border-r border-slate-800" />
                    <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                      {formatPlainNumber(voucher.totals.sgstTotalPaise)}
                    </td>
                  </>
                ) : (
                  <>
                    <td className="py-1 px-1.5 border-r border-slate-800" />
                    <td className="py-1 px-1.5 text-right border-r border-slate-800 tabular-nums">
                      {formatPlainNumber(voucher.totals.igstTotalPaise)}
                    </td>
                  </>
                )}
                <td className="py-1 px-2 text-right tabular-nums">
                  {formatPlainNumber(voucher.totals.taxTotalPaise)}
                </td>
              </tr>
            </tbody>
          </table>
        )}

        {/* Tax Amount in words + Company's Bank Details */}
        <div className="p-2.5 border-b border-slate-800 text-[11px] flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div>
              <span className="text-slate-700">Tax Amount (in words) : </span>
              <strong>
                INR {amountInWordsINR(voucher.totals.taxTotalPaise).replace(/^Rupees\s+/, '')}
              </strong>
            </div>

            {business.showBankDetails && business.accountNumber && (
              <div className="leading-snug">
                <div className="text-[11px]">Company&apos;s Bank Details</div>
                <div>
                  A/c Holder&apos;s Name :{' '}
                  <strong>{business.bankAccountHolder || business.name}</strong>
                </div>
                <div>
                  Bank Name : <strong>{business.bankName}</strong>
                </div>
                <div>
                  A/c No. : <strong className="tabular-nums">{business.accountNumber}</strong>
                </div>
                <div>
                  Branch &amp; IFS Code :{' '}
                  <strong>
                    {business.bankBranch} &amp; {business.ifsc}
                  </strong>
                </div>
                {includeUpiQr && business.upiId && (
                  <div>
                    UPI ID : <strong>{business.upiId}</strong>
                  </div>
                )}
              </div>
            )}
          </div>

          {qrDataUrl && (
            <div className="text-center shrink-0">
              <img src={qrDataUrl} alt="UPI Payment QR code" className="w-20 h-20 border border-slate-300 p-0.5" />
              <div className="text-[9px] text-slate-600 mt-0.5">Scan to Pay (UPI)</div>
            </div>
          )}
        </div>

        {/* Footer Signature Row */}
        <div className="grid grid-cols-12 min-h-[96px] text-[11px]">
          <div className="col-span-6 p-2 border-r border-slate-800 flex flex-col justify-between">
            <div>Customer&apos;s Seal and Signature</div>
          </div>
          <div className="col-span-6 p-2 flex flex-col justify-between text-right">
            <div className="font-bold">for {business.name}</div>
            {sigSrc && (
              <img
                src={sigSrc}
                alt="Authorised signatory"
                onError={() => setSigSrc(null)}
                className="h-12 ml-auto my-1 object-contain"
              />
            )}
            <div className="text-[11px]">Authorised Signatory</div>
          </div>
        </div>
      </div>

      <div className="mt-2 text-center text-[10px] text-slate-700">
        This is a Computer Generated Invoice
      </div>
    </article>
  );
}
