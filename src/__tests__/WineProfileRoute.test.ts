import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET, PUT } from '@/app/api/catalogo/[id]/perfil/route';

const calls = vi.hoisted(() => ({
  getUser: vi.fn(), rpc: vi.fn(), upsert: vi.fn(), maybeSingle: vi.fn(), eq: vi.fn(), neq: vi.fn(),
}));
vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: calls.getUser }, rpc: calls.rpc,
    from: () => ({ upsert: calls.upsert, select: () => {
      const builder = { eq: calls.eq.mockReturnThis(), maybeSingle: calls.maybeSingle, neq: calls.neq };
      return builder;
    } }),
  }),
}));
vi.mock('@/lib/push/subscription', () => ({ isSameOrigin: (r: Request) => r.headers.get('origin') === new URL(r.url).origin }));

const id = '123e4567-e89b-12d3-a456-426614174000';
const context = { params: Promise.resolve({ id }) };
const payload = { profile: { producer: 'Produtor' }, published: false };
function request(body: unknown, origin = 'https://allvino.test') {
  return new Request('https://allvino.test/api/catalogo/' + id + '/perfil', { method: 'PUT', headers: { origin }, body: JSON.stringify(body) });
}
function authorize() {
  calls.getUser.mockResolvedValue({ data: { user: { id: 'editor' } } });
  calls.rpc.mockResolvedValue({ data: true });
}

afterEach(() => vi.resetAllMocks());

describe('Acesso à ficha do vinho', () => {
  it('exige publicação e não envia dados de rascunho ao catálogo', async () => {
    calls.maybeSingle.mockResolvedValue({ data: null });
    const result = await GET(new Request('https://allvino.test/perfil'), context);
    expect(calls.eq).toHaveBeenCalledWith('published', true);
    expect(await result.json()).toEqual({ published: false, profile: { pairings: [], gallery: [] } });
  });
  it('recusa alteração externa, sessão ausente ou cliente sem perfil de administrador', async () => {
    expect((await PUT(request(payload, 'https://example.org'), context)).status).toBe(403);
    calls.getUser.mockResolvedValue({ data: { user: null } });
    expect((await PUT(request(payload), context)).status).toBe(401);
    authorize();
    calls.rpc.mockResolvedValue({ data: false });
    expect((await PUT(request(payload), context)).status).toBe(403);
    expect((await GET(new Request('https://allvino.test/perfil?editor=1'), context)).status).toBe(403);
    expect(calls.upsert).not.toHaveBeenCalled();
  });
  it('valida a ficha antes de gravar e não aceita alteração de preço', async () => {
    authorize();
    expect((await PUT(request({ ...payload, profile: { price: 1 } }), context)).status).toBe(400);
    expect(calls.upsert).not.toHaveBeenCalled();
    calls.upsert.mockResolvedValue({ error: null });
    expect((await PUT(request(payload), context)).status).toBe(200);
    expect(calls.upsert).toHaveBeenCalledWith({
      product_id: id, published: false, profile: { producer: 'Produtor', gallery: [], pairings: [] },
    }, { onConflict: 'product_id' });
  });
});
