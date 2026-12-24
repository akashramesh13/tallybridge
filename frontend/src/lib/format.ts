import type { PaymentStatus, Voucher } from '../types/domain';

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const INR_WHOLE_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatINR(paise: number): string {
  return INR_FORMATTER.format(paise / 100);
}

export function formatINRCompact(paise: number): string {
  if (paise % 100 === 0) {
    return INR_WHOLE_FORMATTER.format(paise / 100);
  }
  return INR_FORMATTER.format(paise / 100);
}

export function formatPlainNumber(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function parseRupeesToPaise(input: string | number): number {
  const raw = typeof input === 'number' ? input : Number.parseFloat(input.replace(/,/g, '').trim());
  if (!Number.isFinite(raw)) return 0;
  return Math.round(raw * 100);
}

export function paiseToRupeeInput(paise: number): string {
  return (paise / 100).toFixed(2).replace(/\.00$/, '');
}

export function formatDateIN(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const [year, month, day] = parts;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  dt.setDate(dt.getDate() + days);
  const ry = dt.getFullYear();
  const rm = String(dt.getMonth() + 1).padStart(2, '0');
  const rd = String(dt.getDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

export function formatVoucherNumber(prefix: string, sequence: number, suffix = ''): string {
  const padded = String(sequence).padStart(4, '0');
  return `${prefix}${padded}${suffix}`;
}

export function getPaidPaise(voucher: Voucher): number {
  return voucher.payments.reduce((sum, p) => sum + p.amountPaise, 0);
}

export function getBalancePaise(voucher: Voucher): number {
  return Math.max(0, voucher.totals.grandTotalPaise - getPaidPaise(voucher));
}

export function getPaymentStatus(voucher: Voucher): PaymentStatus {
  const paid = getPaidPaise(voucher);
  if (voucher.totals.grandTotalPaise === 0 || paid >= voucher.totals.grandTotalPaise) {
    return 'paid';
  }
  if (paid > 0) return 'partial';
  return 'unpaid';
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
] as const;

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
] as const;

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return `${TENS[ten] ?? ''}${one > 0 ? ` ${ONES[one] ?? ''}` : ''}`.trim();
}

function threeDigitsToWords(n: number): string {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundred > 0) parts.push(`${ONES[hundred] ?? ''} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(' ');
}

function integerToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  let remaining = Math.floor(Math.abs(num));
  const parts: string[] = [];

  const crore = Math.floor(remaining / 10000000);
  if (crore > 0) {
    parts.push(`${integerToIndianWords(crore)} Crore`);
    remaining %= 10000000;
  }

  const lakh = Math.floor(remaining / 100000);
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    remaining %= 100000;
  }

  const thousand = Math.floor(remaining / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    remaining %= 1000;
  }

  if (remaining > 0) {
    parts.push(threeDigitsToWords(remaining));
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Converts integer paise into Indian numbering words (Crore / Lakh / Thousand). */
export function amountInWordsINR(paise: number): string {
  const isNegative = paise < 0;
  const absPaise = Math.round(Math.abs(paise));
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;

  let text = `Rupees ${integerToIndianWords(rupees)}`;
  if (remPaise > 0) {
    text += ` and ${twoDigitsToWords(remPaise)} Paise`;
  }
  text += ' Only';
  return isNegative ? `Minus ${text}` : text;
}
