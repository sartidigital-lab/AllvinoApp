import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from '@/app/api/checkout/configuracoes/route';

const db = vi.hoisted(() => ({
  user: vi.fn(),
  isAdmin: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: db.user },
    rpc: db.isAdmin,
    from: () => ({ update: db.update }),
  }),
}));

const url = 'https://www.allvino.com.br/api/checkout/configuracoes';
const settings = { creditCardEnabled: false, maxCardInstallments: 6, pickupDiscountEnabled: false };

function updateSettings(body = settings, origin = 'https://www.allvino.com.br') {
  return PATCH(new Request(url, { method: 'PATCH', headers: { origin }, body: JSON.stringify(body) }));
}

beforeEach(() => {
  vi.resetAllMocks();
  db.user.mockResolvedValue({ data: { user: { id: 'operator' } }, error: null });
  db.isAdmin.mockResolvedValue({ data: true, error: null });
  db.update.mockReturnValue({
    eq: () => ({ select: () => ({ single: async () => ({ data: settings, error: null }) }) }),
  });
});

describe('Admin checkout settings', () => {
  it('checks the origin and the server-side admin role before writing', async () => {
    expect((await updateSettings(settings, 'https://example.com')).status).toBe(403);
    db.isAdmin.mockResolvedValueOnce({ data: false, error: null });
    expect((await updateSettings()).status).toBe(403);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('rejects values above six before writing, and writes valid settings together', async () => {
    expect((await updateSettings({ ...settings, maxCardInstallments: 7 })).status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();

    const result = await updateSettings();
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual(settings);
    expect(db.update).toHaveBeenCalledExactlyOnceWith({
      credit_card_enabled: false,
      max_card_installments: 6,
      pickup_discount_enabled: false,
    });
  });
});
