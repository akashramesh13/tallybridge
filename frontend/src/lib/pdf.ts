import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { getStateName } from '../data/indianStates';
import type { BusinessProfile, CopyType, Voucher } from '../types/domain';
import { amountInWordsINR, formatDateIN, getBalancePaise, getPaidPaise } from './format';
import { buildUpiUri } from './upi';

function pdfMoney(paise: number): string {
  return `Rs. ${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Generates a crisp, selectable vector-text A4 GST Tax Invoice / Purchase Bill PDF
 * and downloads it straight to the user's Downloads folder (no print dialog confusion).
 */
export async function downloadVoucherPdf(
  voucher: Voucher,
  business: BusinessProfile,
  copyType: CopyType = 'ORIGINAL FOR RECIPIENT',
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 14;

  const isSale = voucher.type === 'sale';
  const brand: [number, number, number] = [15, 107, 78];
  const ink: [number, number, number] = [17, 24, 39];
  const muted: [number, number, number] = [100, 116, 139];
  const border: [number, number, number] = [214, 219, 224];

  // Top Header Band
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
  // Seller / Business Details
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...brand);
  doc.text(business.name, margin, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...ink);
  doc.text(`No: ${voucher.voucherNumber}`, pageW - margin, y, { align: 'right' });

  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  const sellerAddr = `${business.address}${business.city ? `, ${business.city}` : ''}${business.pincode ? ` - ${business.pincode}` : ''}`;
  doc.text(sellerAddr.slice(0, 72), margin, y);
  doc.setTextColor(...ink);
  doc.text(`Date: ${formatDateIN(voucher.date)}`, pageW - margin, y, { align: 'right' });

  y += 4.2;
  doc.setTextColor(...muted);
  doc.text(
    `GSTIN: ${business.gstin || 'Unregistered'}  |  State: ${getStateName(business.stateCode)}`,
    margin,
    y,
  );
  doc.text(`Due: ${formatDateIN(voucher.dueDate)}`, pageW - margin, y, { align: 'right' });

  y += 4.2;
  doc.text(`Ph: ${business.phone || '-'}  |  ${business.email || ''}`, margin, y);
  if (voucher.supplierInvoiceNumber) {
    doc.text(`Ref: ${voucher.supplierInvoiceNumber}`, pageW - margin, y, { align: 'right' });
  }

  y += 5;
  doc.setDrawColor(...border);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  // Party & Supply Details Box
  doc.setFillColor(246, 248, 247);
  doc.rect(margin, y - 3, contentW, 22, 'F');
  doc.rect(margin, y - 3, contentW, 22, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text(isSale ? 'BILL TO' : 'SUPPLIER', margin + 3, y + 1.5);
  doc.text('PLACE OF SUPPLY', margin + contentW * 0.62, y + 1.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...ink);
  doc.text(voucher.partySnapshot.name, margin + 3, y + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(getStateName(voucher.placeOfSupplyStateCode), margin + contentW * 0.62, y + 6.5);

  doc.setTextColor(...muted);
  const pAddr = `${voucher.partySnapshot.address}${voucher.partySnapshot.city ? `, ${voucher.partySnapshot.city}` : ''} ${voucher.partySnapshot.pincode}`.trim();
  doc.text(pAddr.slice(0, 62), margin + 3, y + 11.5);
  doc.text(
    `Tax Type: ${voucher.totals.taxMode === 'intra' ? 'CGST + SGST (Intra-State)' : 'IGST (Inter-State)'}`,
    margin + contentW * 0.62,
    y + 11.5,
  );
  doc.text(
    `GSTIN: ${voucher.partySnapshot.gstin || 'Unregistered (B2C)'}   Ph: ${voucher.partySnapshot.phone || '-'}`,
    margin + 3,
    y + 16,
  );
  doc.text(`Reverse Charge: ${voucher.reverseCharge ? 'Yes' : 'No'}`, margin + contentW * 0.62, y + 16);

  if (voucher.patientDetails || voucher.dcNo || voucher.poNumber) {
    y += 22;
    const extraMeta = [
      voucher.dcNo ? `DC No: ${voucher.dcNo}` : '',
      voucher.poNumber ? `PO No: ${voucher.poNumber}` : '',
      voucher.patientDetails ? `Patient: ${voucher.patientDetails.replace(/\r?\n/g, ' | ')}` : '',
    ]
      .filter(Boolean)
      .join('   ·   ');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...ink);
    doc.text(extraMeta.slice(0, 110), margin + 2, y);
    y += 4;
  } else {
    y += 24;
  }

  // Line Items Table Header
  const colX = {
    idx: margin + 2,
    item: margin + 10,
    hsn: margin + 84,
    qty: margin + 104,
    rate: margin + 123,
    disc: margin + 141,
    gst: margin + 156,
    total: pageW - margin - 2,
  };

  doc.setFillColor(...brand);
  doc.rect(margin, y, contentW, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('#', colX.idx, y + 5.3);
  doc.text('Description of Goods / Services', colX.item, y + 5.3);
  doc.text('HSN', colX.hsn, y + 5.3);
  doc.text('Qty', colX.qty, y + 5.3, { align: 'right' });
  doc.text('Rate', colX.rate, y + 5.3, { align: 'right' });
  doc.text('Disc', colX.disc, y + 5.3, { align: 'right' });
  doc.text('GST', colX.gst, y + 5.3, { align: 'right' });
  doc.text('Amount', colX.total, y + 5.3, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...ink);

  voucher.items.forEach((item, index) => {
    const line = voucher.totals.lines[index];
    if (!line) return;
    if (y > 240) {
      doc.addPage();
      y = 16;
    }

    if (index % 2 === 1) {
      doc.setFillColor(250, 251, 250);
      doc.rect(margin, y, contentW, 7.5, 'F');
    }
    doc.text(String(index + 1), colX.idx, y + 5);
    doc.text(item.name.slice(0, 42), colX.item, y + 5);
    doc.text(item.hsn || '—', colX.hsn, y + 5);
    doc.text(`${item.qty} ${item.unit}`, colX.qty, y + 5, { align: 'right' });
    doc.text((item.ratePaise / 100).toFixed(2), colX.rate, y + 5, { align: 'right' });
    const discLabel =
      line.discountPaise > 0
        ? item.discountMode === 'percent'
          ? `${item.discountValue}%`
          : (line.discountPaise / 100).toFixed(0)
        : '—';
    doc.text(discLabel, colX.disc, y + 5, { align: 'right' });
    doc.text(`${line.effectiveGstRate}%`, colX.gst, y + 5, { align: 'right' });
    doc.text((line.lineTotalPaise / 100).toFixed(2), colX.total, y + 5, { align: 'right' });

    doc.setDrawColor(235, 238, 240);
    doc.line(margin, y + 7.5, pageW - margin, y + 7.5);
    y += 7.5;
  });

  y += 5;

  // Totals Section (Right) & Amount in Words (Left)
  const leftW = 104;
  const rightX = margin + leftW + 8;
  const rightW = contentW - leftW - 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text('AMOUNT IN WORDS', margin, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...ink);
  const wordsLines = doc.splitTextToSize(amountInWordsINR(voucher.totals.grandTotalPaise), leftW);
  doc.text(wordsLines, margin, y + 5);

  const summaryRows: Array<[string, string]> = [
    ['Taxable Value', pdfMoney(voucher.totals.taxableTotalPaise)],
  ];
  if (voucher.totals.totalDiscountPaise > 0) {
    summaryRows.unshift(['Total Discount', `- ${pdfMoney(voucher.totals.totalDiscountPaise)}`]);
  }
  if (voucher.totals.taxMode === 'intra') {
    summaryRows.push(['CGST', pdfMoney(voucher.totals.cgstTotalPaise)]);
    summaryRows.push(['SGST', pdfMoney(voucher.totals.sgstTotalPaise)]);
  } else {
    summaryRows.push(['IGST', pdfMoney(voucher.totals.igstTotalPaise)]);
  }
  if (voucher.totals.roundOffPaise !== 0) {
    summaryRows.push(['Round Off', pdfMoney(voucher.totals.roundOffPaise)]);
  }

  let ry = y;
  doc.setFontSize(8.5);
  for (const [label, value] of summaryRows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...muted);
    doc.text(label, rightX, ry);
    doc.setTextColor(...ink);
    doc.text(value, rightX + rightW, ry, { align: 'right' });
    ry += 5;
  }

  doc.setFillColor(...brand);
  doc.rect(rightX - 2, ry - 1, rightW + 4, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text('GRAND TOTAL', rightX, ry + 4.8);
  doc.text(pdfMoney(voucher.totals.grandTotalPaise), rightX + rightW, ry + 4.8, { align: 'right' });
  ry += 11;

  const paid = getPaidPaise(voucher);
  const balance = getBalancePaise(voucher);
  if (paid > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text(`Paid: ${pdfMoney(paid)}   |   Balance Due: ${pdfMoney(balance)}`, rightX + rightW, ry, {
      align: 'right',
    });
    ry += 5;
  }

  y = Math.max(y + wordsLines.length * 4.5 + 10, ry + 4);

  // HSN Tax Summary Table
  if (voucher.totals.hsnSummary.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    doc.text('HSN / SAC TAX SUMMARY', margin, y);
    y += 2;
    doc.setFillColor(241, 245, 244);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setFontSize(7.5);
    doc.setTextColor(...ink);
    doc.text('HSN/SAC', margin + 2, y + 4.5);
    doc.text('Rate', margin + 35, y + 4.5, { align: 'right' });
    doc.text('Taxable Amt', margin + 72, y + 4.5, { align: 'right' });
    if (voucher.totals.taxMode === 'intra') {
      doc.text('CGST', margin + 108, y + 4.5, { align: 'right' });
      doc.text('SGST', margin + 144, y + 4.5, { align: 'right' });
    } else {
      doc.text('IGST', margin + 144, y + 4.5, { align: 'right' });
    }
    doc.text('Total Tax', pageW - margin - 2, y + 4.5, { align: 'right' });
    y += 6.5;

    doc.setFont('helvetica', 'normal');
    for (const row of voucher.totals.hsnSummary) {
      doc.text(row.hsn, margin + 2, y + 4.5);
      doc.text(`${row.gstRate}%`, margin + 35, y + 4.5, { align: 'right' });
      doc.text((row.taxablePaise / 100).toFixed(2), margin + 72, y + 4.5, { align: 'right' });
      if (voucher.totals.taxMode === 'intra') {
        doc.text((row.cgstPaise / 100).toFixed(2), margin + 108, y + 4.5, { align: 'right' });
        doc.text((row.sgstPaise / 100).toFixed(2), margin + 144, y + 4.5, { align: 'right' });
      } else {
        doc.text((row.igstPaise / 100).toFixed(2), margin + 144, y + 4.5, { align: 'right' });
      }
      doc.text((row.totalTaxPaise / 100).toFixed(2), pageW - margin - 2, y + 4.5, { align: 'right' });
      doc.setDrawColor(...border);
      doc.line(margin, y + 6, pageW - margin, y + 6);
      y += 6;
    }
    y += 6;
  }

  // Footer: Bank + UPI QR + Signatory
  if (y > 235) {
    doc.addPage();
    y = 18;
  }

  if (business.showBankDetails && business.accountNumber && isSale) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text("COMPANY'S BANK DETAILS", margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...ink);
    doc.setFontSize(8.2);
    doc.text(`A/c Holder's Name: ${business.bankAccountHolder || business.name}`, margin, y + 5);
    doc.text(`Bank Name: ${business.bankName}`, margin, y + 9.2);
    doc.text(`A/c No.: ${business.accountNumber}`, margin, y + 13.4);
    doc.text(`Branch & IFS Code: ${business.bankBranch} & ${business.ifsc}`, margin, y + 17.6);
    if (business.upiId) {
      doc.text(`UPI ID: ${business.upiId}`, margin, y + 21.8);
    }
  }

  if (isSale && business.showUpiQr && business.upiId) {
    const uri = buildUpiUri({
      upiId: business.upiId,
      payeeName: business.name,
      amountPaise: balance > 0 ? balance : voucher.totals.grandTotalPaise,
      note: voucher.voucherNumber,
    });
    if (uri) {
      try {
        const dataUrl = await QRCode.toDataURL(uri, { width: 180, margin: 1 });
        doc.addImage(dataUrl, 'PNG', margin + 96, y - 2, 26, 26);
        doc.setFontSize(6.8);
        doc.setTextColor(...muted);
        doc.text('Scan to Pay (UPI)', margin + 109, y + 26.5, { align: 'center' });
      } catch {
        // Optional QR failure does not block PDF generation.
      }
    }
  }

  // Signatory Box
  doc.setDrawColor(...border);
  doc.rect(pageW - margin - 52, y - 2, 52, 26, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...ink);
  doc.text(`For ${business.name}`.slice(0, 28), pageW - margin - 26, y + 3, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text('Authorised Signatory', pageW - margin - 26, y + 21, { align: 'center' });

  // Terms
  if (voucher.terms) {
    const termsY = y + 32;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...muted);
    doc.text('TERMS & CONDITIONS', margin, termsY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    const termsLines = doc.splitTextToSize(voucher.terms, contentW);
    doc.text(termsLines, margin, termsY + 4);
  }

  const safeFile = voucher.voucherNumber.replace(/[^a-zA-Z0-9-_]+/g, '_');
  doc.save(`${safeFile}.pdf`);
}
