import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSheet } from 'read-excel-file/node';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  isAdmin: vi.fn(),
  selectRows: vi.fn(),
  listContacts: vi.fn(),
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
  filterByOwner: vi.fn(),
  filterByTicket: vi.fn(),
}));

vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.isAdmin,
    from: () => ({ select: () => ({
      eq: mocks.filterByOwner,
      in: mocks.filterByTicket,
      order: () => ({ limit: mocks.selectRows, range: mocks.listContacts }),
    }) }),
  }),
}));
vi.mock('@/lib/security/rateLimit', () => ({
  checkRateLimitDistributed: async () => ({ allowed: true, retryAfter: 0 }),
  getClientKey: () => 'test',
  rateLimitResponse: () => new Response(null, { status: 429 }),
}));
vi.mock('web-push', () => ({ default: { sendNotification: mocks.sendNotification, setVapidDetails: mocks.setVapidDetails } }));

import { GET, POST } from '@/app/api/admin/notificacoes/route';

const request = (body: object, origin = 'https://allvino.com.br') => new Request('https://allvino.com.br/api/admin/notificacoes', {
  method: 'POST',
  headers: { origin, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

describe('admin push delivery', () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VAPID_PUBLIC_KEY', 'public-test-key');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'private-test-key');
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'admin-id' } }, error: null });
    mocks.isAdmin.mockResolvedValue({ data: true, error: null });
    mocks.sendNotification.mockResolvedValue({ statusCode: 201 });
    mocks.filterByOwner.mockImplementation(() => ({ order: () => ({ limit: mocks.selectRows }) }));
    mocks.filterByTicket.mockImplementation(() => ({ order: () => ({ limit: mocks.selectRows }) }));
  });

  it('does not send from another origin or a non-admin account', async () => {
    expect((await POST(request({ title: 'Novidade', body: 'Confira nossa seleção', url: '/catalogo' }, 'https://evil.test'))).status).toBe(403);
    mocks.isAdmin.mockResolvedValue({ data: false, error: null });
    expect((await POST(request({ title: 'Novidade', body: 'Confira nossa seleção', url: '/catalogo' }))).status).toBe(403);
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it('exports all account pages and pre-registrations to an admin-only Excel attachment', async () => {
    const request = new Request('https://allvino.com.br/api/admin/notificacoes?formato=xlsx');
    mocks.isAdmin.mockResolvedValueOnce({ data: false, error: null });
    expect((await GET(request)).status).toBe(403);
    expect(mocks.listContacts).not.toHaveBeenCalled();

    const accounts = Array.from({ length: 501 }, (_, index) => ({
      user_id: String(index),
      user_name: 'Cliente ' + index,
      user_phone: '27999999999',
      registered_at: '2026-12-04T14:00:00Z',
      device_count: 0,
    }));
    const range = vi.fn((start: number, end: number) => Promise.resolve({ data: accounts.slice(start, end + 1), error: null }));
    const order = vi.fn(() => ({ order: () => ({ range }) }));
    mocks.isAdmin.mockImplementation((name: string) => (
      name === 'is_admin' ? Promise.resolve({ data: true, error: null }) : { order }
    ));
    mocks.listContacts.mockResolvedValueOnce({
      data: [{ id: 'lead', name: 'Pré-cadastro de teste', email: 'lead@example.org', whatsapp: '27999991234', created_at: '2026-12-05T14:00:00Z' }],
      error: null,
    });

    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="allvino-base-clientes.xlsx"');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(range.mock.calls).toEqual([[0, 499], [500, 999]]);
    const rows = await readSheet(Buffer.from(await response.arrayBuffer()));
    expect(rows).toHaveLength(503);
    expect(rows[1][11]).toBe('Pré-cadastro');
    expect(rows[502][2]).toBe('27999999999');
  });

  it('delivers a bounded same-origin campaign to a valid subscription', async () => {
    mocks.selectRows.mockResolvedValue({ data: [{
      id: 'sub-id',
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123456789012345678901234567890',
      p256dh: 'A'.repeat(60),
      auth_secret: 'B'.repeat(24),
    }], error: null });
    const response = await POST(request({ title: 'Novidade', body: 'Confira nossa seleção', url: '/catalogo' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: 1, failed: 0, expired: 0 });
    expect(mocks.sendNotification).toHaveBeenCalledOnce();
    const payload = JSON.parse(mocks.sendNotification.mock.calls[0][1]);
    expect(payload).toEqual({ title: 'Novidade', body: 'Confira nossa seleção', url: '/catalogo' });
    expect(mocks.filterByOwner).not.toHaveBeenCalled();
  });

  it('sends a test only to one subscription owned by the administrator', async () => {
    mocks.selectRows.mockResolvedValue({ data: [{
      id: 'admin-subscription',
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123456789012345678901234567890',
      p256dh: 'A'.repeat(60),
      auth_secret: 'B'.repeat(24),
    }], error: null });
    const response = await POST(request({ title: 'Teste', body: 'Mensagem de teste', url: '/catalogo', mode: 'test' }));
    expect(response.status).toBe(200);
    expect(mocks.filterByOwner).toHaveBeenCalledWith('user_id', 'admin-id');
    expect(mocks.selectRows).toHaveBeenCalledWith(1);
    expect(mocks.sendNotification).toHaveBeenCalledOnce();
  });

  it('limits a campaign to enabled buyers in the requested ticket range', async () => {
    mocks.isAdmin.mockImplementation((functionName: string) => {
      if (functionName === 'is_admin') return Promise.resolve({ data: true, error: null });
      if (functionName === 'get_notification_audience') {
        return Promise.resolve({ data: [{ user_id: 'buyer-id', notifications_enabled: true, has_orders: true }], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });
    mocks.selectRows.mockResolvedValue({ data: [{
      id: 'ticket-subscription', user_id: 'buyer-id',
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123456789012345678901234567890',
      p256dh: 'A'.repeat(60), auth_secret: 'B'.repeat(24),
    }], error: null });

    const response = await POST(request({ title: 'Seleção', body: 'Uma novidade para você', url: '/catalogo', audience: 'ticket', ticketMin: 150 }));

    expect(response.status).toBe(200);
    expect(mocks.isAdmin).toHaveBeenCalledWith('get_notification_audience', { p_ticket_min: 150, p_ticket_max: null });
    expect(mocks.filterByTicket).toHaveBeenCalledWith('user_id', ['buyer-id']);
    expect(mocks.sendNotification).toHaveBeenCalledOnce();
  });

  it('blocks general campaigns in Preview while allowing controlled tests', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    const response = await POST(request({ title: 'Novidade', body: 'Confira nossa seleção', url: '/catalogo', mode: 'campaign' }));
    expect(response.status).toBe(403);
    expect(mocks.selectRows).not.toHaveBeenCalled();
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });
});
