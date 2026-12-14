export type FirstVisitStep = 'registration' | 'age' | 'underage' | 'install' | 'notifications' | 'done';

export const FIRST_VISIT_STORAGE_KEY = 'allvino:first-visit:v1';

const savedSteps: FirstVisitStep[] = ['age', 'underage', 'install', 'done'];

export function readFirstVisitStep(value: string | null): FirstVisitStep {
  if (value === 'location') return 'install';
  // Older versions queued notifications even after skipping installation.
  if (value === 'notifications') return 'done';
  return value && savedSteps.includes(value as FirstVisitStep) ? value as FirstVisitStep : 'registration';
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
