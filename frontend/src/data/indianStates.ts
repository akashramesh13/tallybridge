import type { GstRate, IndianState, PaymentMode, UnitOfMeasure } from '../types/domain';

export const GST_RATES: readonly GstRate[] = [0, 5, 12, 18, 28];

export const UNITS: readonly { value: UnitOfMeasure; label: string }[] = [
  { value: 'pcs', label: 'Pieces (pcs)' },
  { value: 'box', label: 'Box' },
  { value: 'pkt', label: 'Packet (pkt)' },
  { value: 'set', label: 'Set' },
  { value: 'dozen', label: 'Dozen' },
  { value: 'kg', label: 'Kilogram (kg)' },
  { value: 'gm', label: 'Gram (gm)' },
  { value: 'ltr', label: 'Litre (ltr)' },
  { value: 'mtr', label: 'Meter (mtr)' },
  { value: 'hrs', label: 'Hours (hrs)' },
  { value: 'srv', label: 'Service (srv)' },
];

export const PAYMENT_MODES: readonly { value: PaymentMode; label: string }[] = [
  { value: 'upi', label: 'UPI (GPay / PhonePe / Paytm)' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank Transfer (NEFT / IMPS / RTGS)' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'card', label: 'Debit / Credit Card' },
];

export const INDIAN_STATES: readonly IndianState[] = [
  { code: '01', name: 'Jammu & Kashmir', shortName: 'JK' },
  { code: '02', name: 'Himachal Pradesh', shortName: 'HP' },
  { code: '03', name: 'Punjab', shortName: 'PB' },
  { code: '04', name: 'Chandigarh', shortName: 'CH' },
  { code: '05', name: 'Uttarakhand', shortName: 'UK' },
  { code: '06', name: 'Haryana', shortName: 'HR' },
  { code: '07', name: 'Delhi', shortName: 'DL' },
  { code: '08', name: 'Rajasthan', shortName: 'RJ' },
  { code: '09', name: 'Uttar Pradesh', shortName: 'UP' },
  { code: '10', name: 'Bihar', shortName: 'BR' },
  { code: '11', name: 'Sikkim', shortName: 'SK' },
  { code: '12', name: 'Arunachal Pradesh', shortName: 'AR' },
  { code: '13', name: 'Nagaland', shortName: 'NL' },
  { code: '14', name: 'Manipur', shortName: 'MN' },
  { code: '15', name: 'Mizoram', shortName: 'MZ' },
  { code: '16', name: 'Tripura', shortName: 'TR' },
  { code: '17', name: 'Meghalaya', shortName: 'ML' },
  { code: '18', name: 'Assam', shortName: 'AS' },
  { code: '19', name: 'West Bengal', shortName: 'WB' },
  { code: '20', name: 'Jharkhand', shortName: 'JH' },
  { code: '21', name: 'Odisha', shortName: 'OD' },
  { code: '22', name: 'Chhattisgarh', shortName: 'CG' },
  { code: '23', name: 'Madhya Pradesh', shortName: 'MP' },
  { code: '24', name: 'Gujarat', shortName: 'GJ' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu', shortName: 'DD' },
  { code: '27', name: 'Maharashtra', shortName: 'MH' },
  { code: '29', name: 'Karnataka', shortName: 'KA' },
  { code: '30', name: 'Goa', shortName: 'GA' },
  { code: '31', name: 'Lakshadweep', shortName: 'LD' },
  { code: '32', name: 'Kerala', shortName: 'KL' },
  { code: '33', name: 'Tamil Nadu', shortName: 'TN' },
  { code: '34', name: 'Puducherry', shortName: 'PY' },
  { code: '35', name: 'Andaman & Nicobar Islands', shortName: 'AN' },
  { code: '36', name: 'Telangana', shortName: 'TS' },
  { code: '37', name: 'Andhra Pradesh', shortName: 'AP' },
  { code: '38', name: 'Ladakh', shortName: 'LA' },
];

export function getStateByCode(code: string): IndianState | undefined {
  return INDIAN_STATES.find((s) => s.code === code.padStart(2, '0'));
}

export function getStateName(code: string): string {
  const found = getStateByCode(code);
  return found ? `${found.name} (${found.code})` : code;
}
