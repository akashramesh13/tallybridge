import type { AppState } from '../types/domain';

export const SCHEMA_VERSION = 2;

function env(key: string, fallback = ''): string {
  const val = import.meta.env[key] as string | undefined;
  return typeof val === 'string' && val.trim() ? val.trim() : fallback;
}

function envInt(key: string, fallback: number): number {
  const parsed = Number.parseInt(env(key, ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Loads business & bank details from gitignored `frontend/.env` (VITE_* variables).
 * No real customer, product, bank, or GSTIN secrets are hardcoded in source control.
 */
export function createSeedState(): AppState {
  const businessName = env('VITE_BUSINESS_NAME', 'Your Company');
  const upiId = env('VITE_BANK_UPI_ID', '');
  const accountNumber = env('VITE_BANK_ACCOUNT_NUMBER', '');

  return {
    schemaVersion: SCHEMA_VERSION,
    business: {
      name: businessName,
      tagline: env('VITE_BUSINESS_TAGLINE', ''),
      gstin: env('VITE_BUSINESS_GSTIN', ''),
      pan: env('VITE_BUSINESS_PAN', ''),
      phone: env('VITE_BUSINESS_PHONE', ''),
      email: env('VITE_BUSINESS_EMAIL', ''),
      address: env('VITE_BUSINESS_ADDRESS', ''),
      city: env('VITE_BUSINESS_CITY', ''),
      pincode: env('VITE_BUSINESS_PINCODE', ''),
      stateCode: env('VITE_BUSINESS_STATE_CODE', '33'),
      bankAccountHolder: env('VITE_BANK_ACCOUNT_HOLDER', businessName),
      bankName: env('VITE_BANK_NAME', ''),
      bankBranch: env('VITE_BANK_BRANCH', ''),
      accountNumber,
      ifsc: env('VITE_BANK_IFSC', ''),
      upiId,
      invoicePrefix: env('VITE_INVOICE_PREFIX', 'INV/'),
      invoiceSuffix: env('VITE_INVOICE_SUFFIX', '/26-27'),
      purchasePrefix: env('VITE_PURCHASE_PREFIX', 'PUR/'),
      purchaseSuffix: env('VITE_PURCHASE_SUFFIX', '/26-27'),
      nextInvoiceSeq: envInt('VITE_INVOICE_NEXT_SEQ', 1),
      nextPurchaseSeq: envInt('VITE_PURCHASE_NEXT_SEQ', 1),
      defaultTerms: '',
      defaultDueDays: 30,
      showUpiQr: Boolean(upiId),
      showBankDetails: Boolean(accountNumber),
      largeText: false,
    },
    parties: [],
    products: [],
    vouchers: [],
  };
}
