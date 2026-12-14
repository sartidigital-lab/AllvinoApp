export type FirstVisitStep = 'registration' | 'age' | 'underage' | 'install' | 'notifications' | 'done';

export const FIRST_VISIT_STORAGE_KEY = 'allvino:first-visit:v1';

const savedSteps: FirstVisitStep[] = ['age', 'underage', 'install', 'done'];

export function readFirstVisitStep(value: string | null): FirstVisitStep {
  if (value === 'location') return 'install';
  // Older versions queued notifications even after skipping installation.
  if (value === 'notifications') return 'done';
  return value && savedSteps.includes(value as FirstVisitStep) ? value as FirstVisitStep : 'registration';
}

type VisitEntry = 'store' | 'product' | 'first-product';

const VISIT_ENTRY_KEY = 'allvino:visit-entry:v1';

export function startVisit(pathname: string, step: FirstVisitStep): VisitEntry {
  const isProduct = /^\/catalogo\/[^/]+\/?$/.test(pathname);
  const needsAge = step === 'registration' || step === 'age' || step === 'underage';
  const initialEntry = isProduct ? (needsAge ? 'first-product' : 'product') : 'store';

  try {
    const entry = sessionStorage.getItem(VISIT_ENTRY_KEY);
    if (entry === 'store' || entry === 'first-product' || entry === 'product') return entry;
    sessionStorage.setItem(VISIT_ENTRY_KEY, initialEntry);
  } catch {
    // A newly opened product still starts with the age check if storage is unavailable.
  }
  return initialEntry;
}

export function isDirectProductVisit() {
  try {
    const entry = sessionStorage.getItem(VISIT_ENTRY_KEY);
    return entry === 'first-product' || entry === 'product';
  } catch {
    return false;
  }
}

const INVITES_KEY = 'allvino:push-invites:v1';
const TWENTY_DAYS = 20 * 24 * 60 * 60 * 1000;

export function reserveNotificationInvite(now = Date.now()) {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(INVITES_KEY) || '[]');
    const recent = Array.isArray(saved)
      ? saved.filter(time => typeof time === 'number' && time > now - TWENTY_DAYS && time <= now)
      : [];
    if (recent.length >= 2) return false;
    window.localStorage.setItem(INVITES_KEY, JSON.stringify([...recent, now]));
    return true;
  } catch {
    // Don't keep prompting if the device can't persist the frequency limit.
    return false;
  }
}
