export type VoucherType = 'sale' | 'purchase';

export type PartyRole = 'customer' | 'supplier' | 'both';

export type PaymentStatus = 'paid' | 'partial' | 'unpaid';

export type PaymentMode = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'card';

export type DiscountMode = 'percent' | 'flat';

export type PrintFormat = 'a4' | 'a5' | 'thermal';

export type InvoiceTemplateStyle = 'classic' | 'modern';

export type CopyType =
  | 'ORIGINAL FOR RECIPIENT'
  | 'DUPLICATE FOR SUPPLIER'
  | 'DUPLICATE FOR TRANSPORTER'
  | 'TRIPLICATE FOR SUPPLIER';

export type GstRate = 0 | 5 | 12 | 18 | 28;

export type TaxTreatment = 'taxable' | 'exempt' | 'nil';

export type UnitOfMeasure =
  | 'pcs'
  | 'box'
  | 'kg'
  | 'gm'
  | 'ltr'
  | 'mtr'
  | 'pkt'
  | 'set'
  | 'dozen'
  | 'hrs'
  | 'srv';

export type TaxMode = 'intra' | 'inter';

export type TallySyncState = 'synced' | 'queued' | 'error' | 'local';

export interface IndianState {
  code: string;
  name: string;
  shortName: string;
}

export interface BusinessProfile {
  name: string;
  tagline: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  pincode: string;
  stateCode: string;
  bankAccountHolder: string;
  bankName: string;
  bankBranch: string;
  accountNumber: string;
  ifsc: string;
  upiId: string;
  invoicePrefix: string;
  invoiceSuffix: string;
  purchasePrefix: string;
  purchaseSuffix: string;
  nextInvoiceSeq: number;
  nextPurchaseSeq: number;
  defaultTerms: string;
  defaultDueDays: number;
  showUpiQr: boolean;
  showBankDetails: boolean;
  largeText: boolean;
  logoDataUrl?: string;
  signatureDataUrl?: string;
  autoSavePdfOnServer?: boolean;
  defaultTemplateStyle?: InvoiceTemplateStyle;
}

export interface Party {
  id: string;
  name: string;
  role: PartyRole;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  pincode: string;
  stateCode: string;
  openingBalancePaise: number;
  notes: string;
  source?: 'tally' | 'local';
  createdAt: string;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  group: string;
  hsn: string;
  unit: UnitOfMeasure;
  salePricePaise: number;
  purchasePricePaise: number;
  gstRate: GstRate;
  taxTreatment: TaxTreatment;
  stockQty: number;
  lowStockAlert: number;
  isService: boolean;
  description: string;
  source?: 'tally' | 'local';
  createdAt: string;
}

export interface LineItemDraft {
  id: string;
  productId: string | null;
  name: string;
  hsn: string;
  unit: UnitOfMeasure;
  qty: number;
  ratePaise: number;
  discountMode: DiscountMode;
  discountValue: number;
  gstRate: GstRate;
  taxTreatment: TaxTreatment;
  taxInclusive: boolean;
}

export interface ExtraCharge {
  label: string;
  amountPaise: number;
  gstRate: GstRate;
}

export interface PaymentRecord {
  id: string;
  date: string;
  amountPaise: number;
  mode: PaymentMode;
  reference: string;
  note: string;
}

export interface Voucher {
  id: string;
  type: VoucherType;
  voucherNumber: string;
  supplierInvoiceNumber?: string;
  dcNo?: string;
  deliveryNote?: string;
  poNumber?: string;
  poDate?: string;
  despatchDocNo?: string;
  despatchThru?: string;
  destination?: string;
  patientDetails?: string;
  date: string;
  dueDate: string;
  partyId: string;
  partySnapshot: {
    name: string;
    gstin: string;
    phone: string;
    address: string;
    city: string;
    pincode: string;
    stateCode: string;
  };
  placeOfSupplyStateCode: string;
  taxModeOverride: TaxMode | null;
  reverseCharge: boolean;
  roundOffEnabled: boolean;
  items: LineItemDraft[];
  extraCharge: ExtraCharge | null;
  paymentModeHint?: PaymentMode | 'credit';
  paymentReference?: string;
  notes: string;
  terms: string;
  payments: PaymentRecord[];
  totals: VoucherTotals;
  tallySyncState?: TallySyncState;
  tallySyncError?: string | null;
  tallyMasterId?: string;
  tallyGuid?: string;
  tallyRemoteId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LineItemTotals {
  lineId: string;
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
  effectiveGstRate: GstRate;
}

export interface HsnSummaryRow {
  hsn: string;
  gstRate: GstRate;
  taxTreatment: TaxTreatment;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
}

export interface VoucherTotals {
  taxMode: TaxMode;
  lines: LineItemTotals[];
  subtotalPaise: number;
  totalDiscountPaise: number;
  extraChargeTaxablePaise: number;
  extraChargeTaxPaise: number;
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  taxTotalPaise: number;
  preRoundGrandTotalPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  hsnSummary: HsnSummaryRow[];
}

export interface AppState {
  schemaVersion: number;
  business: BusinessProfile;
  parties: Party[];
  products: Product[];
  vouchers: Voucher[];
}

export type AppView =
  | 'dashboard'
  | 'new-sale'
  | 'new-purchase'
  | 'vouchers'
  | 'parties'
  | 'products'
  | 'reports'
  | 'backups'
  | 'settings';
