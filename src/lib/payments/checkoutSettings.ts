import { z } from 'zod';
import { MAX_CARD_INSTALLMENTS } from './terms';

export const PICKUP_DISCOUNT_PERCENT = 5;
export const CARD_DISABLED_MESSAGE = 'O pagamento com cartão de crédito está desativado.';
export const CHECKOUT_SETTINGS_URL = '/api/checkout/configuracoes';

export const checkoutSettingsSchema = z.object({
  creditCardEnabled: z.boolean(),
  maxCardInstallments: z.number().int().min(1).max(MAX_CARD_INSTALLMENTS),
  pickupDiscountEnabled: z.boolean(),
}).strict();

export type CheckoutSettings = z.infer<typeof checkoutSettingsSchema>;

export function calculatePickupDiscount(subtotal: number) {
  const subtotalInCents = Math.round(subtotal * 100);
  return Math.round(subtotalInCents * PICKUP_DISCOUNT_PERCENT / 100) / 100;
}
