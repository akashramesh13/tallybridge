export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountPaise?: number;
  note?: string;
}): string | null {
  const pa = params.upiId.trim();
  if (!pa || !pa.includes('@')) return null;

  const qs = new URLSearchParams();
  qs.set('pa', pa);
  qs.set('pn', params.payeeName.trim() || 'Merchant');
  qs.set('cu', 'INR');

  if (params.amountPaise && params.amountPaise > 0) {
    qs.set('am', (params.amountPaise / 100).toFixed(2));
  }
  if (params.note?.trim()) {
    qs.set('tn', params.note.trim().slice(0, 60));
  }

  return `upi://pay?${qs.toString()}`;
}

export function buildWhatsAppShareUrl(params: {
  phone: string;
  message: string;
}): string {
  const digits = params.phone.replace(/\D+/g, '');
  const withCountry =
    digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : '';
  const encoded = encodeURIComponent(params.message);
  return withCountry ? `https://wa.me/${withCountry}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
