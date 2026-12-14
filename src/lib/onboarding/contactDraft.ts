import { preRegistrationSchema, type PreRegistration } from './preRegistration';

const key = 'allvino:pre-registration:v1';

export function rememberContact(contact: PreRegistration) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ contact, savedAt: Date.now() }));
  } catch { /* Prefilling is optional. */ }
}

export function takeContact(): PreRegistration | null {
  try {
    const draft = sessionStorage.getItem(key);
    if (!draft) return null;
    sessionStorage.removeItem(key);
    const { savedAt, contact } = JSON.parse(draft);
    const age = Date.now() - savedAt;
    if (!Number.isFinite(age) || age < 0 || age > 60 * 60 * 1000) return null;
    const parsed = preRegistrationSchema.safeParse(contact);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
