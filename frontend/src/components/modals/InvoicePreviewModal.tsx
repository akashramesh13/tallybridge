import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, HardDriveDownload, MessageCircle, Printer } from 'lucide-react';
import { tallyApi } from '../../lib/api';
import { formatDateIN, formatINR } from '../../lib/format';
import { downloadVoucherPdf, generateVoucherPdfBlob } from '../../lib/pdf';
import { buildWhatsAppShareUrl } from '../../lib/upi';
import type {
  BusinessProfile,
  CopyType,
  InvoiceTemplateStyle,
  PrintFormat,
  Voucher,
} from '../../types/domain';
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
  'DUPLICATE FOR SUPPLIER',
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
  const [templateStyle, setTemplateStyle] = useState<InvoiceTemplateStyle>(
    business.defaultTemplateStyle ?? 'classic',
  );
  const [copyType, setCopyType] = useState<CopyType>('ORIGINAL FOR RECIPIENT');
  const [includeUpiQr, setIncludeUpiQr] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [savingServer, setSavingServer] = useState(false);
  const [sharingWa, setSharingWa] = useState(false);

  if (!voucher) return null;

  const summaryMessage = [
    `Hello ${voucher.partySnapshot.name},`,
    `Please find attached your ${voucher.type === 'sale' ? 'Tax Invoice' : 'Purchase Voucher'} from *${business.name}*:`,
    `• Invoice No: ${voucher.voucherNumber}`,
    `• Date: ${formatDateIN(voucher.date)}`,
    `• Total: ${formatINR(voucher.totals.grandTotalPaise)}`,
    includeUpiQr && business.upiId && voucher.type === 'sale' ? `• UPI ID: ${business.upiId}` : '',
    'Thank you!',
  ]
    .filter(Boolean)
    .join('\n');

  async function handleDownloadPdf() {
    if (!voucher) return;
    setDownloading(true);
    try {
      const result = await downloadVoucherPdf(voucher, business, copyType, {
        includeUpiQr,
        templateStyle,
      });
      if (result.method === 'cancelled') return;
      onNotify(
        'success',
        result.method === 'picker'
          ? `Saved ${result.filename} to your chosen folder.`
          : `Downloaded ${result.filename} (tip: use Chrome/Edge to pick a custom folder).`,
      );
    } catch {
      onNotify('error', 'Could not generate PDF. You can also use Print → Save as PDF.');
    } finally {
      setDownloading(false);
    }
  }

  async function handleSaveToServer() {
    if (!voucher) return;
    setSavingServer(true);
    try {
      const { base64, filename } = await generateVoucherPdfBlob(voucher, business, copyType, {
        includeUpiQr,
        templateStyle,
      });
      const res = await tallyApi.savePdfToServer({
        pdfBase64: base64,
        filename,
        month: voucher.date.slice(0, 7),
      });
      onNotify('success', `Saved on server laptop: ${res.savedPath}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save PDF on server laptop.');
    } finally {
      setSavingServer(false);
    }
  }

  async function handleWhatsAppPdf() {
    if (!voucher) return;
    setSharingWa(true);
    try {
      const { blob, filename } = await generateVoucherPdfBlob(voucher, business, copyType, {
        includeUpiQr,
        templateStyle,
      });
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });

      // If browser supports native file sharing (phones, macOS Safari, Chrome 124+), attach PDF directly!
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [pdfFile] })
      ) {
        await navigator.share({
          files: [pdfFile],
          title: filename,
          text: summaryMessage,
        });
        return;
      }

      // Desktop fallback: download PDF + copy summary + open WhatsApp Web straight to customer's chat
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);

      try {
        await navigator.clipboard.writeText(summaryMessage);
      } catch {
        // Clipboard optional
      }

      window.open(
        buildWhatsAppShareUrl({ phone: voucher.partySnapshot.phone, message: summaryMessage }),
        '_blank',
        'noopener,noreferrer',
      );
      onNotify(
        'info',
        `Downloaded ${filename} and opened WhatsApp Web. Browsers cannot auto-attach files to WhatsApp Web — drag ${filename} from your Downloads bar into the chat!`,
      );
    } catch (err) {
      // Ignore user cancel in native share sheet
      if (err instanceof Error && err.name === 'AbortError') return;
      onNotify('error', 'Could not prepare PDF for WhatsApp.');
    } finally {
      setSharingWa(false);
    }
  }

  const handlePrintClassic = useCallback((forceClassic = false) => {
    const prevStyle = templateStyle;
    if (forceClassic && prevStyle !== 'classic') {
      setTemplateStyle('classic');
    }
    const trigger = () => {
      document.body.classList.add('printing-sheet');
      const cleanup = () => {
        document.body.classList.remove('printing-sheet');
        window.removeEventListener('afterprint', cleanup);
        if (forceClassic && prevStyle !== 'classic') {
          setTemplateStyle(prevStyle);
        }
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
      setTimeout(cleanup, 2500);
    };
    if (forceClassic && prevStyle !== 'classic') {
      setTimeout(trigger, 60);
    } else {
      trigger();
    }
  }, [templateStyle]);

  // Intercept Ctrl+P / Cmd+P so browser printing prints ONLY the Classic Tally invoice sheet
  useEffect(() => {
    if (!voucher) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrintClassic(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [voucher, handlePrintClassic]);

  function handlePrint() {
    handlePrintClassic(false);
  }

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(summaryMessage);
      onNotify('success', 'Invoice summary copied to clipboard.');
    } catch {
      onNotify('error', 'Could not copy automatically.');
    }
  }

  return (
    <Dialog
      open={Boolean(voucher)}
      onClose={onClose}
      title={`${voucher.type === 'sale' ? 'Invoice Preview' : 'Purchase Voucher'} — ${voucher.voucherNumber}`}
      subtitle="Switch between Classic Tally and Modern layouts, download or save PDF to the server laptop, print, or send via WhatsApp."
      wide
    >
      <div className="no-print sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Classic vs Modern Style Toggle */}
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            {(
              [
                { value: 'classic', label: 'Classic Tally' },
                { value: 'modern', label: 'Modern' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTemplateStyle(opt.value)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  templateStyle === opt.value
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Paper size */}
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            {(
              [
                { value: 'a4', label: 'A4' },
                { value: 'a5', label: 'A5' },
                { value: 'thermal', label: '80mm' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFormat(opt.value)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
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
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700"
          >
            {COPY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {voucher.type === 'sale' && business.upiId && (
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeUpiQr}
                onChange={(e) => setIncludeUpiQr(e.target.checked)}
                className="accent-brand-600"
              />
              UPI QR
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopySummary}
            title="Copy summary text"
            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy
          </button>

          <button
            type="button"
            disabled={sharingWa}
            onClick={() => void handleWhatsAppPdf()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            {sharingWa ? 'Preparing…' : 'WhatsApp PDF'}
          </button>

          <button
            type="button"
            disabled={savingServer}
            onClick={() => void handleSaveToServer()}
            title="Save PDF straight onto the laptop running the backend server"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
          >
            <HardDriveDownload className="w-3.5 h-3.5" />
            {savingServer ? 'Saving…' : 'Save to Server'}
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-brand-600 bg-white text-brand-700 hover:bg-brand-50 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? 'Building…' : 'PDF'}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-brand-600 hover:bg-brand-700 text-white cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-6 bg-slate-100/80 min-h-[500px]">
        <InvoicePrintSheet
          voucher={voucher}
          business={business}
          format={format}
          copyType={copyType}
          includeUpiQr={includeUpiQr}
          templateStyle={templateStyle}
        />
      </div>
    </Dialog>
  );
}
