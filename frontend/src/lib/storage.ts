import { createSeedState, SCHEMA_VERSION } from '../data/seedData';
import type { AppState } from '../types/domain';

const STORAGE_KEY = 'tallybridge_state_v1';

export function loadAppState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!parsed || typeof parsed !== 'object' || !parsed.business || !Array.isArray(parsed.vouchers)) {
      return createSeedState();
    }
    const seed = createSeedState();
    return {
      schemaVersion: SCHEMA_VERSION,
      business: { ...seed.business, ...parsed.business },
      parties: Array.isArray(parsed.parties) ? parsed.parties : seed.parties,
      products: Array.isArray(parsed.products) ? parsed.products : seed.products,
      vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : seed.vouchers,
    };
  } catch {
    return createSeedState();
  }
}

export function saveAppState(state: AppState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota exceeded or unavailable; UI stays functional in memory.
  }
}

export function clearAppState(): AppState {
  const seed = createSeedState();
  saveAppState(seed);
  return seed;
}
