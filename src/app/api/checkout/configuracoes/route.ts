import { NextResponse } from 'next/server';
import { checkoutSettingsSchema } from '@/lib/payments/checkoutSettings';
import { isSameOrigin } from '@/lib/push/subscription';
import { createClient } from '@/utils/supabase/server';

const columns =
  'creditCardEnabled:credit_card_enabled,maxCardInstallments:max_card_installments,pickupDiscountEnabled:pickup_discount_enabled';
const headers = { 'Cache-Control': 'no-store' };

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

export async function GET() {
  const supabase = await createClient();
  const { data, error } = await supabase.from('checkout_settings').select(columns).eq('singleton', true).single();
  if (error) return errorResponse('Não foi possível carregar as configurações do checkout.', 503);
  return NextResponse.json(data, { headers });
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return errorResponse('Origem inválida.', 403);

  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return errorResponse('Não autenticado.', 401);

  const { data: isAdmin, error: adminError } = await supabase.rpc('is_admin');
  if (adminError || isAdmin !== true) return errorResponse('Acesso administrativo necessário.', 403);

  const parsed = checkoutSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse('Configurações do checkout inválidas.', 400);

  const { data, error } = await supabase.from('checkout_settings').update({
    credit_card_enabled: parsed.data.creditCardEnabled,
    max_card_installments: parsed.data.maxCardInstallments,
    pickup_discount_enabled: parsed.data.pickupDiscountEnabled,
  }).eq('singleton', true).select(columns).single();

  if (error) return errorResponse('Não foi possível salvar as configurações do checkout.', 503);
  return NextResponse.json(data, { headers });
}
