import { getStateByCode } from '../data/indianStates';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export interface GstinValidationResult {
  valid: boolean;
  normalized: string;
  stateCode: string | null;
  stateName: string | null;
  pan: string | null;
  checksumOk: boolean;
  message: string;
}

function computeGstinCheckDigit(first14: string): string {
  let factor = 2;
  let sum = 0;
  for (let i = first14.length - 1; i >= 0; i -= 1) {
    const ch = first14[i] ?? '';
    const codePoint = CHARSET.indexOf(ch);
    if (codePoint < 0) return '';
    let addend = factor * codePoint;
    factor = factor === 2 ? 1 : 2;
    addend = Math.floor(addend / 36) + (addend % 36);
    sum += addend;
  }
  const remainder = sum % 36;
  const checkCodePoint = (36 - remainder) % 36;
  return CHARSET[checkCodePoint] ?? '';
}

export function validateGstin(raw: string): GstinValidationResult {
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!normalized) {
    return {
      valid: true,
      normalized: '',
      stateCode: null,
      stateName: null,
      pan: null,
      checksumOk: true,
      message: 'Optional (leave blank for B2C / Unregistered customer).',
    };
  }

  if (normalized.length !== 15) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      stateName: null,
      pan: null,
      checksumOk: false,
      message: `GSTIN must be 15 characters (currently ${normalized.length}).`,
    };
  }

  if (!GSTIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      stateName: null,
      pan: null,
      checksumOk: false,
      message: 'Format mismatch. Example: 29ABCDE1234F1Z5.',
    };
  }

  const stateCode = normalized.slice(0, 2);
  const state = getStateByCode(stateCode);
  if (!state) {
    return {
      valid: false,
      normalized,
      stateCode,
      stateName: null,
      pan: normalized.slice(2, 12),
      checksumOk: false,
      message: `Unknown GST state code "${stateCode}".`,
    };
  }

  const expected = computeGstinCheckDigit(normalized.slice(0, 14));
  const checksumOk = expected === normalized[14];

  return {
    valid: true,
    normalized,
    stateCode: state.code,
    stateName: state.name,
    pan: normalized.slice(2, 12),
    checksumOk,
    message: checksumOk
      ? `Valid GSTIN · ${state.name} (${state.code})`
      : `Valid format (${state.name}), but checksum digit looks unusual — please double-check.`,
  };
}

export function extractStateCodeFromGstin(raw: string): string | null {
  const normalized = raw.trim().toUpperCase();
  if (normalized.length < 2) return null;
  const code = normalized.slice(0, 2);
  return getStateByCode(code)?.code ?? null;
}
