export type AudienceUser = {
  user_id: string;
  user_name: string;
  user_email: string | null;
  user_phone: string | null;
  registered_at: string;
  notifications_enabled: boolean;
  device_count: number;
  device_types: string[] | null;
  has_orders: boolean;
  last_order_at: string | null;
  days_without_purchase: number | null;
  average_bottle_price: number | string | null;
  average_order_ticket: number | string | null;
  registration_status: 'account' | 'pending' | 'converted';
};

type Contact = { id: string; name: string; email: string; whatsapp: string; created_at: string };

export function mergeAudience(accounts: Omit<AudienceUser, 'registration_status'>[], contacts: Contact[]): AudienceUser[] {
  const pending = new Map(contacts.map(contact => [contact.email, contact]));
  const users = accounts.map<AudienceUser>(account => {
    const email = account.user_email?.trim().toLowerCase();
    const contact = email && pending.get(email);
    if (email) pending.delete(email);
    // An anonymous form must never change the identity or permissions of an existing account.
    const converted = contact && Date.parse(contact.created_at) <= Date.parse(account.registered_at);
    return { ...account, registration_status: converted ? 'converted' : 'account' };
  });
  for (const contact of pending.values()) {
    users.push({
      user_id: 'pre-' + contact.id,
      user_name: contact.name,
      user_email: contact.email,
      user_phone: contact.whatsapp,
      registered_at: contact.created_at,
      registration_status: 'pending',
      notifications_enabled: false,
      device_count: 0,
      device_types: [],
      has_orders: false,
      last_order_at: null,
      days_without_purchase: null,
      average_bottle_price: null,
      average_order_ticket: null,
    });
  }
  return users.sort((a, b) => Date.parse(b.registered_at) - Date.parse(a.registered_at));
}
