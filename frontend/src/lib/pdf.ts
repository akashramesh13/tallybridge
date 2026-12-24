import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { getStateName } from '../data/indianStates';
import type { BusinessProfile, CopyType, InvoiceTemplateStyle, Voucher } from '../types/domain';
import { amountInWordsINR, formatDateIN } from './format';
import { buildUpiUri } from './upi';
import { saveBlobWithPicker } from './saveFile';

function pdfMoney(paise: number): string {
  return `Rs. ${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pdfPlain(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function safeFileName(voucherNumber: string): string {
  return `${voucherNumber.replace(/[^a-zA-Z0-9-_]+/g, '_')}.pdf`;
}

async function fetchImageDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export interface PdfOptions {
  includeUpiQr?: boolean;
  templateStyle?: InvoiceTemplateStyle;
}

export async function generateVoucherPdfDoc(
  voucher: Voucher,
  business: BusinessProfile,
  copyType: CopyType = 'ORIGINAL FOR RECIPIENT',
  options: PdfOptions = {},
): Promise<jsPDF> {
  const includeUpiQr = Boolean(options.includeUpiQr);
  const style: InvoiceTemplateStyle = options.templateStyle ?? 'classic';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const isSale = voucher.type === 'sale';

  // Resolve logo & signature (uploaded browser image first, otherwise local Tally path endpoint)
  const logoData = business.logoDataUrl || (await fetchImageDataUrl('/api/assets/logo'));
  const sigData = business.signatureDataUrl || (await fetchImageDataUrl('/api/assets/signature'));

  let qrDataUrl: string | null = null;
  if (isSale && includeUpiQr && business.upiId) {
    const uri = buildUpiUri({
      upiId: business.upiId,
      payeeName: business.name,
      amountPaise: voucher.totals.grandTotalPaise,
      note: voucher.voucherNumber,
    });
    if (uri) {
      try {
        qrDataUrl = await QRCode.toDataURL(uri, { width: 180, margin: 1 });
      } catch {
        qrDataUrl = null;
      }
    }
  }

  // Rate-wise tax breakdown rows (e.g. "Output CGST @ 2.50%")
  const taxRows: Array<{ label: string; rateStr: string; amtPaise: number }> = [];
  const cgstMap = new Map<number, number>();
  const sgstMap = new Map<number, number>();
  const igstMap = new Map<number, number>();
  voucher.totals.lines.forEach((line) => {
    if (line.cgstPaise > 0) cgstMap.set(line.effectiveGstRate / 2, (cgstMap.get(line.effectiveGstRate / 2) ?? 0) + line.cgstPaise);
    if (line.sgstPaise > 0) sgstMap.set(line.effectiveGstRate / 2, (sgstMap.get(line.effectiveGstRate / 2) ?? 0) + line.sgstPaise);
    if (line.igstPaise > 0) igstMap.set(line.effectiveGstRate, (igstMap.get(line.effectiveGstRate) ?? 0) + line.igstPaise);
  });
  const taxPrefix = isSale ? 'Output' : 'Input';
  for (const [r, a] of cgstMap) taxRows.push({ label: `${taxPrefix} CGST @ ${r.toFixed(2)}%`, rateStr: `${r.toFixed(2)}`, amtPaise: a });
  for (const [r, a] of sgstMap) taxRows.push({ label: `${taxPrefix} SGST @ ${r.toFixed(2)}%`, rateStr: `${r.toFixed(2)}`, amtPaise: a });
  for (const [r, a] of igstMap) taxRows.push({ label: `${taxPrefix} IGST @ ${r.toFixed(2)}%`, rateStr: `${r.toFixed(2)}`, amtPaise: a });

  const totalQty = voucher.items.reduce((s, i) => s + (i.qty || 0), 0);
  const firstUnit = voucher.items[0]?.unit === 'pcs' ? 'Nos' : voucher.items[0]?.unit || 'Nos';

  if (style === 'classic') {
    const margin = 10;
    const w = 190;
    const midX = margin + 95;
    let y = 12;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text(isSale ? 'Tax Invoice' : 'Purchase Voucher', 105, y, { align: 'center' });
    if (copyType !== 'ORIGINAL FOR RECIPIENT') {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(`(${copyType})`, margin + w, y, { align: 'right' });
    }
    y += 3;

    const topStartY = y;
    // Seller Box (left half)
    let textX = margin + 2.5;
    if (logoData) {
      try {
        doc.addImage(logoData, logoData.includes('image/jpeg') ? 'JPEG' : 'PNG', margin + 2, y + 2, 16, 12);
        textX = margin + 20;
      } catch {
        textX = margin + 2.5;
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(business.name, textX, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const addrLines = doc.splitTextToSize(`${business.address}${business.city ? `, ${business.city}` : ''}${business.pincode ? ` - ${business.pincode}` : ''}`, midX - textX - 2);
    doc.text(addrLines, textX, y + 9.2);
    let sy = y + 9.2 + addrLines.length * 3.6;
    if (business.gstin) {
      doc.text(`GSTIN/UIN: ${business.gstin}`, textX, sy);
      sy += 3.6;
    }
    doc.text(`State Name : ${getStateName(business.stateCode).replace(' (', ', Code : ').replace(')', '')}`, textX, sy);
    sy += 3.6;
    if (business.email) {
      doc.text(`E-Mail : ${business.email}`, textX, sy);
      sy += 3.6;
    }
    const metaH = Math.max(28, sy - topStartY + 2);

    // Draw top header grid
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(margin, topStartY, w, metaH);
    doc.line(midX, topStartY, midX, topStartY + metaH);
    const metaCol2 = midX + 47.5;
    doc.line(metaCol2, topStartY, metaCol2, topStartY + metaH);
    const rowStep = metaH / 4;
    for (let i = 1; i < 4; i += 1) doc.line(midX, topStartY + rowStep * i, margin + w, topStartY + rowStep * i);

    const metaCell = (c: number, r: number, label: string, val: string, bold = false) => {
      const cx = c === 0 ? midX + 1.8 : metaCol2 + 1.8;
      const cy = topStartY + r * rowStep + 2.8;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(70, 70, 70);
      doc.text(label, cx, cy);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      doc.text(val, cx, cy + 3.2);
    };
    metaCell(0, 0, 'Invoice No', voucher.voucherNumber, true);
    metaCell(1, 0, 'Dated', formatDateIN(voucher.date), true);
    metaCell(0, 1, 'Delivery Note', voucher.deliveryNote || '');
    metaCell(1, 1, 'Mode/Terms of Payment', voucher.paymentModeHint && voucher.paymentModeHint !== 'credit' ? voucher.paymentModeHint.toUpperCase() : '');
    metaCell(0, 2, 'Reference', voucher.supplierInvoiceNumber || '');
    metaCell(1, 2, 'DC No', voucher.dcNo || '');
    metaCell(0, 3, 'Purchase Order No', voucher.poNumber || '');
    metaCell(1, 3, 'Destination', voucher.destination || '');

    y = topStartY + metaH;

    // Buyer + Patient Details Row
    const buyerH = 28;
    doc.rect(margin, y, w, buyerH);
    doc.line(midX, y, midX, y + buyerH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(70, 70, 70);
    doc.text(isSale ? 'Buyer' : 'Supplier', margin + 2.5, y + 4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text(voucher.partySnapshot.name, margin + 2.5, y + 8.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const bAddr = doc.splitTextToSize(`${voucher.partySnapshot.address}${voucher.partySnapshot.city ? `, ${voucher.partySnapshot.city}` : ''} ${voucher.partySnapshot.pincode}`.trim(), 88);
    doc.text(bAddr, margin + 2.5, y + 12.5);
    const afterB = y + 12.5 + bAddr.length * 3.5;
    if (voucher.partySnapshot.gstin) {
      doc.text(`GSTIN/UIN : ${voucher.partySnapshot.gstin}`, margin + 2.5, afterB);
    }
    doc.text(`State Name : ${getStateName(voucher.placeOfSupplyStateCode).replace(' (', ', Code : ').replace(')', '')}`, margin + 2.5, Math.min(y + buyerH - 2, afterB + (voucher.partySnapshot.gstin ? 3.8 : 0)));

    if (voucher.patientDetails) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(70, 70, 70);
      doc.text('Patient Details', midX + 2.5, y + 4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(0, 0, 0);
      const pLines = doc.splitTextToSize(voucher.patientDetails, 88);
      doc.text(pLines, midX + 2.5, y + 8.5);
    }
    y += buyerH;

    // Items Table Header
    const col = { sl: margin, desc: margin + 9, hsn: margin + 98, qty: margin + 116, rate: margin + 136, per: margin + 154, amt: margin + 164, end: margin + w };
    const hdrH = 7;
    doc.rect(margin, y, w, hdrH);
    [col.desc, col.hsn, col.qty, col.rate, col.per, col.amt].forEach((x) => doc.line(x, y, x, y + hdrH));
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Sl', col.sl + 4.5, y + 4.5, { align: 'center' });
    doc.text('Description of Goods', col.desc + 2, y + 4.5);
    doc.text('HSN/SAC', col.hsn + 9, y + 4.5, { align: 'center' });
    doc.text('Quantity', col.qty + 10, y + 4.5, { align: 'center' });
    doc.text('Rate', col.rate + 9, y + 4.5, { align: 'center' });
    doc.text('per', col.per + 5, y + 4.5, { align: 'center' });
    doc.text('Amount', col.end - 2, y + 4.5, { align: 'right' });
    y += hdrH;

    const tableBodyStart = y;
    voucher.items.forEach((item, idx) => {
      const line = voucher.totals.lines[idx];
      if (!line) return;
      const unitLabel = item.unit === 'pcs' ? 'Nos' : item.unit;
      const nameLines = doc.splitTextToSize(item.name, 85);
      const rh = Math.max(6, nameLines.length * 4 + 2);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.text(String(idx + 1), col.sl + 4.5, y + 4.5, { align: 'center' });
      doc.text(nameLines, col.desc + 2, y + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.text(item.hsn || '', col.hsn + 9, y + 4.5, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.text(`${item.qty} ${unitLabel}`, col.rate - 1.5, y + 4.5, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text(pdfPlain(item.ratePaise), col.per - 1.5, y + 4.5, { align: 'right' });
      doc.text(unitLabel, col.per + 5, y + 4.5, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.text(pdfPlain(line.taxablePaise), col.end - 2, y + 4.5, { align: 'right' });
      y += rh;
    });

    y += 3;
    for (const tr of taxRows) {
      doc.setFont('helvetica', 'bolditalic');
      doc.setFontSize(8);
      doc.text(tr.label, col.hsn - 2, y + 4, { align: 'right' });
      doc.setFont('helvetica', 'italic');
      doc.text(tr.rateStr, col.per - 1.5, y + 4, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text('%', col.per + 5, y + 4, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.text(pdfPlain(tr.amtPaise), col.end - 2, y + 4, { align: 'right' });
      y += 5;
    }

    if (voucher.totals.roundOffPaise !== 0) {
      doc.setFont('helvetica', 'italic');
      doc.text('Rounded Off', col.hsn - 2, y + 4, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text(pdfPlain(voucher.totals.roundOffPaise), col.end - 2, y + 4, { align: 'right' });
      y += 5;
    }

    const tableEndY = Math.max(y + 18, tableBodyStart + 58);
    doc.rect(margin, tableBodyStart, w, tableEndY - tableBodyStart);
    [col.desc, col.hsn, col.qty, col.rate, col.per, col.amt].forEach((x) => doc.line(x, tableBodyStart, x, tableEndY));
    y = tableEndY;

    // Total Row
    doc.rect(margin, y, w, 7);
    [col.desc, col.hsn, col.qty, col.rate, col.per, col.amt].forEach((x) => doc.line(x, y, x, y + 7));
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Total', col.hsn - 2, y + 4.7, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(`${totalQty} ${firstUnit}`, col.rate - 1.5, y + 4.7, { align: 'right' });
    doc.setFontSize(9);
    doc.text(pdfMoney(voucher.totals.grandTotalPaise), col.end - 2, y + 4.7, { align: 'right' });
    y += 7;

    // Amount in words
    doc.rect(margin, y, w, 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text('Amount Chargeable (in words)', margin + 2.5, y + 4);
    doc.setFont('helvetica', 'italic');
    doc.text('E. & O.E', margin + w - 2.5, y + 4, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`INR ${amountInWordsINR(voucher.totals.grandTotalPaise).replace(/^Rupees\s+/, '')}`, margin + 2.5, y + 9);
    y += 12;

    // HSN Summary Table
    if (voucher.totals.hsnSummary.length > 0) {
      const hx = { hsn: margin, tax: margin + 62, cRate: margin + 90, cAmt: margin + 106, sRate: margin + 128, sAmt: margin + 144, tot: margin + 166, end: margin + w };
      const isIntra = voucher.totals.taxMode === 'intra';
      doc.rect(margin, y, w, 10);
      doc.line(hx.tax, y, hx.tax, y + 10);
      doc.line(hx.cRate, y, hx.cRate, y + 10);
      if (isIntra) {
        doc.line(hx.sRate, y, hx.sRate, y + 10);
        doc.line(hx.cRate, y + 5, hx.tot, y + 5);
        doc.line(hx.cAmt, y + 5, hx.cAmt, y + 10);
        doc.line(hx.sAmt, y + 5, hx.sAmt, y + 10);
      } else {
        doc.line(hx.cRate, y + 5, hx.tot, y + 5);
        doc.line(hx.sRate, y + 5, hx.sRate, y + 10);
      }
      doc.line(hx.tot, y, hx.tot, y + 10);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text('HSN/SAC', hx.hsn + 31, y + 6, { align: 'center' });
      doc.text('Taxable Value', hx.tax + 14, y + 6, { align: 'center' });
      if (isIntra) {
        doc.text('Central Tax', (hx.cRate + hx.sRate) / 2, y + 3.5, { align: 'center' });
        doc.text('State Tax', (hx.sRate + hx.tot) / 2, y + 3.5, { align: 'center' });
        doc.text('Rate', hx.cRate + 8, y + 8.2, { align: 'center' });
        doc.text('Amount', hx.cAmt + 11, y + 8.2, { align: 'center' });
        doc.text('Rate', hx.sRate + 8, y + 8.2, { align: 'center' });
        doc.text('Amount', hx.sAmt + 11, y + 8.2, { align: 'center' });
      } else {
        doc.text('Integrated Tax', (hx.cRate + hx.tot) / 2, y + 3.5, { align: 'center' });
        doc.text('Rate', (hx.cRate + hx.sRate) / 2, y + 8.2, { align: 'center' });
        doc.text('Amount', (hx.sRate + hx.tot) / 2, y + 8.2, { align: 'center' });
      }
      doc.text('Total Tax Amt', (hx.tot + hx.end) / 2, y + 6, { align: 'center' });
      y += 10;

      for (const row of voucher.totals.hsnSummary) {
        doc.rect(margin, y, w, 5.5);
        doc.text(row.hsn === '—' ? '' : row.hsn, hx.hsn + 2, y + 3.8);
        doc.text(pdfPlain(row.taxablePaise), hx.cRate - 1.5, y + 3.8, { align: 'right' });
        if (isIntra) {
          doc.text(`${(row.gstRate / 2).toFixed(2)}%`, hx.cAmt - 1.5, y + 3.8, { align: 'right' });
          doc.text(pdfPlain(row.cgstPaise), hx.sRate - 1.5, y + 3.8, { align: 'right' });
          doc.text(`${(row.gstRate / 2).toFixed(2)}%`, hx.sAmt - 1.5, y + 3.8, { align: 'right' });
          doc.text(pdfPlain(row.sgstPaise), hx.tot - 1.5, y + 3.8, { align: 'right' });
        } else {
          doc.text(`${row.gstRate.toFixed(2)}%`, hx.sRate - 1.5, y + 3.8, { align: 'right' });
          doc.text(pdfPlain(row.igstPaise), hx.tot - 1.5, y + 3.8, { align: 'right' });
        }
        doc.text(pdfPlain(row.totalTaxPaise), hx.end - 1.5, y + 3.8, { align: 'right' });
        y += 5.5;
      }
    }

    // Tax Words + Bank Details + Optional UPI QR
    const bankBoxH = 29;
    doc.rect(margin, y, w, bankBoxH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Tax Amount (in words) : ', margin + 2.5, y + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`INR ${amountInWordsINR(voucher.totals.taxTotalPaise).replace(/^Rupees\s+/, '')}`, margin + 35, y + 4.5);

    if (business.showBankDetails && business.accountNumber) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text("Company's Bank Details", margin + 2.5, y + 10);
      doc.text("A/c Holder's Name :", margin + 2.5, y + 14.2);
      doc.setFont('helvetica', 'bold');
      doc.text(business.bankAccountHolder || business.name, margin + 33, y + 14.2);
      doc.setFont('helvetica', 'normal');
      doc.text('Bank Name :', margin + 2.5, y + 18.4);
      doc.setFont('helvetica', 'bold');
      doc.text(business.bankName, margin + 33, y + 18.4);
      doc.setFont('helvetica', 'normal');
      doc.text('A/c No. :', margin + 2.5, y + 22.6);
      doc.setFont('helvetica', 'bold');
      doc.text(business.accountNumber, margin + 33, y + 22.6);
      doc.setFont('helvetica', 'normal');
      doc.text('Branch & IFS Code :', margin + 2.5, y + 26.8);
      doc.setFont('helvetica', 'bold');
      doc.text(`${business.bankBranch} & ${business.ifsc}`, margin + 33, y + 26.8);
    }
    if (qrDataUrl) {
      doc.addImage(qrDataUrl, 'PNG', margin + w - 26, y + 3, 21, 21);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.text('Scan to Pay (UPI)', margin + w - 15.5, y + 27, { align: 'center' });
    }
    y += bankBoxH;

    // Footer Signature Row
    const sigH = 26;
    doc.rect(margin, y, w, sigH);
    doc.line(midX, y, midX, y + sigH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text("Customer's Seal and Signature", margin + 2.5, y + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`for ${business.name}`, margin + w - 2.5, y + 4.5, { align: 'right' });
    if (sigData) {
      try {
        doc.addImage(sigData, sigData.includes('image/jpeg') ? 'JPEG' : 'PNG', margin + w - 38, y + 6.5, 34, 13);
      } catch {
        // Optional
      }
    }
    doc.setFont('helvetica', 'normal');
    doc.text('Authorised Signatory', margin + w - 2.5, y + sigH - 2.5, { align: 'right' });
    y += sigH + 5;

    doc.setFontSize(7.5);
    doc.text('This is a Computer Generated Invoice', 105, y, { align: 'center' });
    return doc;
  }

  // MODERN TEMPLATE (clean royal-blue accented layout)
  const pageW = 210;
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 14;
  const brand: [number, number, number] = [29, 78, 216];
  const ink: [number, number, number] = [17, 24, 39];
  const muted: [number, number, number] = [100, 116, 139];

  doc.setFillColor(...brand);
  doc.rect(margin, y - 4, contentW, 2.5, 'F');
  y += 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...ink);
  doc.text(isSale ? 'TAX INVOICE' : 'PURCHASE VOUCHER', margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  doc.text(copyType, pageW - margin, y, { align: 'right' });
  y += 7;

  let hx = margin;
  if (logoData) {
    try {
      doc.addImage(logoData, logoData.includes('image/jpeg') ? 'JPEG' : 'PNG', margin, y - 3, 15, 15);
      hx = margin + 18;
    } catch {
      hx = margin;
    }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...brand);
  doc.text(business.name, hx, y);
  doc.setFontSize(9.5);
  doc.setTextColor(...ink);
  doc.text(`No: ${voucher.voucherNumber}`, pageW - margin, y, { align: 'right' });
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...muted);
  doc.text(`${business.address}, ${business.city} - ${business.pincode}`.slice(0, 68), hx, y);
  doc.setTextColor(...ink);
  doc.text(`Date: ${formatDateIN(voucher.date)}`, pageW - margin, y, { align: 'right' });
  y += 4.2;
  doc.setTextColor(...muted);
  doc.text(`GSTIN: ${business.gstin || '—'}  |  ${getStateName(business.stateCode)}`, hx, y);
  y += 7;

  doc.setFillColor(246, 248, 247);
  doc.rect(margin, y, contentW, 20, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text(isSale ? 'BILL TO' : 'SUPPLIER', margin + 3, y + 4.5);
  doc.setFontSize(10);
  doc.setTextColor(...ink);
  doc.text(voucher.partySnapshot.name, margin + 3, y + 9.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  doc.text(`${voucher.partySnapshot.address} ${voucher.partySnapshot.city}`.trim().slice(0, 60), margin + 3, y + 14);
  if (voucher.patientDetails) {
    doc.text(voucher.patientDetails.replace(/\r?\n/g, ' | ').slice(0, 52), margin + 105, y + 9.5);
  }
  y += 24;

  doc.setFillColor(...brand);
  doc.rect(margin, y, contentW, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('#', margin + 2, y + 5.2);
  doc.text('Description', margin + 10, y + 5.2);
  doc.text('Qty', margin + 115, y + 5.2, { align: 'right' });
  doc.text('Rate', margin + 138, y + 5.2, { align: 'right' });
  doc.text('GST', margin + 155, y + 5.2, { align: 'right' });
  doc.text('Amount', pageW - margin - 2, y + 5.2, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...ink);
  voucher.items.forEach((item, idx) => {
    const line = voucher.totals.lines[idx];
    if (!line) return;
    doc.text(String(idx + 1), margin + 2, y + 5);
    doc.text(item.name.slice(0, 46), margin + 10, y + 5);
    doc.text(`${item.qty} ${item.unit}`, margin + 115, y + 5, { align: 'right' });
    doc.text(pdfPlain(item.ratePaise), margin + 138, y + 5, { align: 'right' });
    doc.text(`${line.effectiveGstRate}%`, margin + 155, y + 5, { align: 'right' });
    doc.text(pdfPlain(line.lineTotalPaise), pageW - margin - 2, y + 5, { align: 'right' });
    doc.setDrawColor(232, 236, 239);
    doc.line(margin, y + 7.5, pageW - margin, y + 7.5);
    y += 7.5;
  });
  y += 6;

  doc.setFillColor(...brand);
  doc.rect(pageW - margin - 68, y, 68, 9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text('GRAND TOTAL', pageW - margin - 65, y + 6);
  doc.text(pdfMoney(voucher.totals.grandTotalPaise), pageW - margin - 2, y + 6, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...ink);
  doc.text(`INR ${amountInWordsINR(voucher.totals.grandTotalPaise).replace(/^Rupees\s+/, '')}`, margin, y + 5);
  y += 16;

  if (business.showBankDetails && business.accountNumber) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...ink);
    doc.text(`${business.bankName} (${business.bankBranch}) · A/c: ${business.accountNumber} · IFSC: ${business.ifsc}`, margin, y);
  }
  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', margin + 100, y - 4, 24, 24);
  }
  if (sigData) {
    try {
      doc.addImage(sigData, sigData.includes('image/jpeg') ? 'JPEG' : 'PNG', pageW - margin - 38, y - 2, 34, 12);
    } catch {
      // Optional
    }
  }
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text(`for ${business.name} · Authorised Signatory`, pageW - margin, y + 14, { align: 'right' });
  return doc;
}

export async function downloadVoucherPdf(
  voucher: Voucher,
  business: BusinessProfile,
  copyType: CopyType = 'ORIGINAL FOR RECIPIENT',
  options: PdfOptions = {},
): Promise<{ filename: string; method: 'picker' | 'download' | 'cancelled' }> {
  const doc = await generateVoucherPdfDoc(voucher, business, copyType, options);
  const filename = safeFileName(voucher.voucherNumber);
  const blob = doc.output('blob');
  const result = await saveBlobWithPicker(
    blob,
    filename,
    'application/pdf',
    '.pdf',
    'PDF Invoice',
  );
  return { filename, method: result.method };
}

export async function generateVoucherPdfBlob(
  voucher: Voucher,
  business: BusinessProfile,
  copyType: CopyType = 'ORIGINAL FOR RECIPIENT',
  options: PdfOptions = {},
): Promise<{ blob: Blob; filename: string; base64: string }> {
  const doc = await generateVoucherPdfDoc(voucher, business, copyType, options);
  const blob = doc.output('blob');
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';
  return { blob, filename: safeFileName(voucher.voucherNumber), base64 };
}
