import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AdminNotificationsPage from '@/app/admin/notificacoes/page';
import { mergeAudience } from '@/lib/push/audience';
import { rememberContact, takeContact } from '@/lib/onboarding/contactDraft';

vi.mock('@/components/push/PushPreferences', () => ({ PushPreferences: () => null }));

const contact = { id: '1', name: 'Ana Visitante', email: 'ana@example.org', whatsapp: '27999999999', created_at: '2026-12-04' };
const account = {
  user_id: 'customer', user_email: 'Ana@example.org', user_name: 'Ana Cliente', user_phone: '27988888888',
  registered_at: '2026-12-05', notifications_enabled: true, device_count: 1, device_types: ['mobile'],
  has_orders: true, last_order_at: '2026-12-06', days_without_purchase: 8, average_bottle_price: 50, average_order_ticket: 100,
};

afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); });

it('merges by normalized email without overriding account details, orders or subscriptions', () => {
  expect(mergeAudience([account], [contact])).toEqual([{ ...account, registration_status: 'converted' }]);
  expect(mergeAudience([account], [{ ...contact, created_at: '2026-12-06' }])).toEqual([{ ...account, registration_status: 'account' }]);
});

it('lists, filters and searches pending contacts separately from the push audience', async () => {
  const users = mergeAudience([account], [{ ...contact, email: 'pending@example.org' }]);
  expect(users[1]).toMatchObject({ registration_status: 'pending', notifications_enabled: false, device_count: 0 });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ users, count: 1, configured: true, ownCount: 0 })));
  render(<AdminNotificationsPage />);
  expect(await screen.findByText('Pré-cadastro')).toBeInTheDocument();
  expect(screen.getByText('pending@example.org')).toBeInTheDocument();
  expect(screen.getByText('(27) 99999-9999')).toBeInTheDocument();
  expect(screen.getByText('Ana Cliente')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Só pré-cadastros'));
  expect(screen.queryByText('Ana Cliente')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('Buscar usuário, e-mail ou WhatsApp'), { target: { value: '(27) 99999-9999' } });
  expect(screen.getByText('Ana Visitante')).toBeInTheDocument();
  expect(screen.getByText(/1 usuário · 1 dispositivo/)).toBeInTheDocument();
});

it('reuses only fresh, self-entered contact fields, once in the current tab', () => {
  const fields = { name: contact.name, email: contact.email, whatsapp: contact.whatsapp };
  rememberContact(fields);
  expect(takeContact()).toEqual(fields);
  expect(takeContact()).toBeNull();
  vi.useFakeTimers();
  try {
    rememberContact(fields);
    vi.advanceTimersByTime(3600001);
    expect(takeContact()).toBeNull();
  } finally { vi.useRealTimers(); }
});
