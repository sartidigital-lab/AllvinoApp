import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readSheet } from 'read-excel-file/browser';
import { afterEach, expect, it, vi } from 'vitest';
import AdminNotificationsPage from '@/app/admin/notificacoes/page';
import type { AudienceUser } from '@/lib/push/audience';

vi.mock('@/components/push/PushPreferences', () => ({ PushPreferences: () => null }));

const customer: AudienceUser = {
  user_id: 'ana',
  registration_status: 'account',
  user_name: '=Ana & <Sócia>',
  user_email: 'ana@example.org',
  user_phone: '0055550100',
  registered_at: '2026-12-04T14:00:00Z',
  notifications_enabled: false,
  device_count: 0,
  device_types: [],
  has_orders: true,
  last_order_at: '2026-12-16T14:00:00Z',
  days_without_purchase: 12,
  average_bottle_price: '52.30',
  average_order_ticket: '104.60',
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens the contact chat and downloads all customers in a readable Excel workbook', async () => {
  const users = [
    customer,
    { ...customer, user_id: 'bia', user_name: 'Bia', registration_status: 'pending' as const, user_phone: ' (55) 99999-1234 ' },
    { ...customer, user_id: 'caio', user_name: 'Caio', user_phone: '+55 (27) 98888-1234' },
    { ...customer, user_id: 'davi', user_name: 'Davi', user_phone: null, user_email: null },
  ];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ users, ownCount: 0, count: 0, configured: true })));
  const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue('blob:clientes');
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = vi.fn();
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(<AdminNotificationsPage />);

  const localContact = await screen.findByRole('link', { name: 'Enviar mensagem pelo WhatsApp para Bia' });
  expect(localContact).toHaveAttribute('href', 'https://wa.me/5555999991234');
  expect(localContact).toHaveAttribute('target', '_blank');
  expect(screen.getByRole('link', { name: 'Enviar mensagem pelo WhatsApp para Caio' }))
    .toHaveAttribute('href', 'https://wa.me/5527988881234');
  expect(screen.getAllByRole('link', { name: /Enviar mensagem pelo WhatsApp para/ })).toHaveLength(2);

  fireEvent.change(screen.getByPlaceholderText('Buscar usuário, e-mail ou WhatsApp'), { target: { value: 'Bia' } });
  expect(screen.queryByText(customer.user_name)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Exportar base em Excel' }));

  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(click.mock.contexts[0]).toHaveAttribute('download', 'allvino-base-clientes.xlsx');
  const [[workbook]] = createObjectURL.mock.calls;
  const rows = await readSheet(workbook);
  expect(rows).toHaveLength(5);
  expect(rows[0].slice(0, 4)).toEqual(['Nome', 'E-mail', 'WhatsApp', 'Data do cadastro']);
  expect(rows[1]).toEqual([customer.user_name, 'ana@example.org', '0055550100', '2026-12-04', 'Não habilitadas', 0, 'Sim', '2026-12-16', 12, 52.3, 104.6, 'Conta cadastrada']);
  expect(rows[2][11]).toBe('Pré-cadastro');
  expect(rows[4].slice(0, 3)).toEqual(['Davi', null, null]);
});
