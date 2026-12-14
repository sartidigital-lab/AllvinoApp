import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/pre-cadastro/route';

const insert = vi.hoisted(() => vi.fn());
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: () => ({ from: () => ({ insert }) }) }));
vi.mock('@/lib/security/rateLimit', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/security/rateLimit')>(),
  checkRateLimitDistributed: async () => ({ allowed: true }),
}));

const contact = { name: ' Ana ', email: 'Ana@example.org', whatsapp: '+55 (27) 99999-9999', adultConfirmed: true };
function submit(body: object, origin = 'https://allvino.com.br') {
  return POST(new Request('https://allvino.com.br/api/pre-cadastro', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

describe('pré-cadastro', () => {
  beforeEach(() => { insert.mockReset(); });

  it('rejects other origins, invalid data and missing age confirmation before writing', async () => {
    expect((await submit(contact, 'https://other.example')).status).toBe(403);
    for (const patch of [{ adultConfirmed: undefined }, { adultConfirmed: false }, { email: 'a' }, { whatsapp: '123' }, { name: ' ' }]) {
      expect((await submit({ ...contact, ...patch })).status).toBe(400);
    }
    expect(insert).not.toHaveBeenCalled();
  });

  it('normalizes values, ignores extra fields and returns the same success for a duplicate', async () => {
    insert.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: '23505' } });
    const first = await submit({ ...contact, id: 'ignored' });
    expect(insert).toHaveBeenCalledWith({ name: 'Ana', email: 'ana@example.org', whatsapp: '27999999999' });
    const repeat = await submit(contact);
    expect(first.status).toBe(200);
    expect(repeat.status).toBe(200);
    expect(await repeat.json()).toEqual(await first.json());
  });

  it('allows retry without disclosing database details', async () => {
    insert.mockResolvedValue({ error: { code: '42501', message: contact.email } });
    const response = await submit(contact);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(contact.email);
  });
});
