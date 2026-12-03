import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const { data: isAdmin, error: roleError } = await supabase.rpc('is_admin');
  if (roleError || isAdmin !== true) return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 });
  const orderId = z.uuid().safeParse(new URL(request.url).searchParams.get('id'));
  if (!orderId.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  const { data: order, error: orderError } = await supabase.from('orders').select('user_id').eq('id', orderId.data).maybeSingle();
  if (orderError || !order?.user_id) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
  const { data, error: customerError } = await createAdminClient().auth.admin.getUserById(order.user_id);
  if (customerError || !data.user) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
  const metadata = data.user.user_metadata || {};
  return NextResponse.json({ customer: {
    name: metadata.nome_completo || '', cpf: metadata.cpf || '', email: data.user.email || '',
    phone: metadata.telefone || '', whatsapp: metadata.whatsapp || '', address: metadata.endereco_cadastro || '',
  } }, { headers: { 'Cache-Control': 'no-store' } });
}
