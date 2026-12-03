import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), lookup: vi.fn(), getUserById: vi.fn() }));
vi.mock('@/utils/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.lookup }) }) }) }) }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: () => ({ auth: { admin: { getUserById: mocks.getUserById } } }) }));
import { GET } from '@/app/api/admin/pedidos/cliente/route';

describe('dados cadastrais no pedido', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.getUser.mockResolvedValue({ data: { user: { id: 'admin' } }, error: null }); mocks.rpc.mockResolvedValue({ data: true, error: null }); });
  const request = () => new Request('https://example.com/api/admin/pedidos/cliente?id=8d8e633f-e45a-4cdf-bede-666255a51818');
  it('nega acesso sem papel administrativo', async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    expect((await GET(request())).status).toBe(403);
    expect(mocks.getUserById).not.toHaveBeenCalled();
  });
  it('mostra dados do cliente vinculado ao pedido para administrador', async () => {
    mocks.lookup.mockResolvedValue({ data: { user_id: 'cliente' }, error: null });
    mocks.getUserById.mockResolvedValue({ data: { user: { email: 'a@example.com', user_metadata: { cpf: '52998224725', endereco_cadastro: 'Rua A, 1' } } }, error: null });
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ customer: { email: 'a@example.com', cpf: '52998224725', address: 'Rua A, 1' } });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
