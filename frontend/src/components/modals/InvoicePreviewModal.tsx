import { useState } from 'react';
import { Copy, Download, MessageCircle, Printer } from 'lucide-react';
import { formatDateIN, formatINR, getBalancePaise } from '../../lib/format';
import { downloadVoucherPdf } from '../../lib/pdf';
import { buildWhatsAppShareUrl } from '../../lib/upi';
import type { BusinessProfile, CopyType, PrintFormat, Voucher } from '../../types/domain';
import { InvoicePrintSheet } from '../invoice/InvoicePrintSheet';
import { Dialog } from '../ui/Dialog';

interface InvoicePreviewModalProps {
  voucher: Voucher | null;
  business: BusinessProfile;
  onClose: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const COPY_OPTIONS: CopyType[] = [
  'ORIGINAL FOR RECIPIENT',
  'DUPLICATE FOR TRANSPORTER',
  'TRIPLICATE FOR SUPPLIER',
];

export function InvoicePreviewModal({
  voucher,
  business,
  onClose,
  onNotify,
}: InvoicePreviewModalProps) {
  const [format, setFormat] = useState<PrintFormat>('a4');
  const [copyType, setCopyType] = useState<CopyType>('ORIGINAL FOR RECIPIENT');
  const [downloading, setDownloading] = useState(false);

  if (!voucher) return null;

  const balancePaise = getBalancePaise(voucher);
  const summaryMessage = [
    `Hello ${voucher.partySnapshot.name},`,
    `Here is your ${voucher.type === 'sale' ? 'Tax Invoice' : 'Purchase Bill'} from *${business.name}*:`,
    `• Bill No: ${voucher.voucherNumber}`,
    `• Date: ${formatDateIN(voucher.date)}`,
    `• Total: ${formatINR(voucher.totals.grandTotalPaise)}`,
    balancePaise > 0 ? `• Balance Due: ${formatINR(balancePaise)}` : '• Status: Paid',
    business.upiId && voucher.type === 'sale' ? `• UPI ID: ${business.upiId}` : '',
    'Thank you for your business!',
  ]
    .filter(Boolean)
    .join('\n');

  async function handleDownloadPdf() {
    if (!voucher) return;
    setDownloading(true);
    try {
      await downloadVoucherPdf(voucher, business, copyType);
      onNotify('success', `Downloaded ${voucher.voucherNumber}.pdf`);
    } catch {
      onNotify('error', 'Could not generate PDF. You can also use Print → Save as PDF.');
    } finally {
      setDownloading(false);
    }
  }

  function handlePrint() {
    document.body.classList.add('printing-sheet');
    const cleanup = () => {
      document.body.classList.remove('printing-sheet');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 2000);
  }

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(summaryMessage);
      onNotify('success', 'Invoice summary copied to clipboard.');
    } catch {
      onNotify('error', 'Could not copy automatically. Use the WhatsApp button instead.');
    }
  }

  return (
    <Dialog
      open={Boolean(voucher)}
      onClose={onClose}
      title={`${voucher.type === 'sale' ? 'Invoice Preview' : 'Purchase Voucher Preview'} — ${voucher.voucherNumber}`}
      subtitle="Choose paper size, download a vector PDF, send directly to your printer, or share on WhatsApp."
      wide
    >
      <div className="no-print sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            {(
              [
                { value: 'a4', label: 'A4' },
                { value: 'a5', label: 'A5' },
                { value: 'thermal', label: '80mm Thermal' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFormat(opt.value)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  format === opt.value
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Invoice copy label"
            value={copyType}
            onChange={(e) => setCopyType(e.target.value as CopyType)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            {COPY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Summary
          </button>

          <a
            href={buildWhatsAppShareUrl({ phone: voucher.partySnapshot.phone, message: summaryMessage })}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp
          </a>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-brand-600 bg-white text-brand-700 hover:bg-brand-50 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? 'Building PDF…' : 'Download PDF'}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-brand-600 hover:bg-brand-700 text-white cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-6 bg-slate-100/80 min-h-[500px]">
        <InvoicePrintSheet voucher={voucher} business={business} format={format} copyType={copyType} />
      </div>
    </Dialog>
  );
}
