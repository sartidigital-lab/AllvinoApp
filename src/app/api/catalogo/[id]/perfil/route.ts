import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSameOrigin } from '@/lib/push/subscription';
import { createClient } from '@/utils/supabase/server';
import { wineProfileSchema } from '@/lib/catalog/wineProfile';

type Context = { params: Promise<{ id: string }> };
const payload = z.object({ published: z.boolean(), profile: wineProfileSchema }).strict();
const respond = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const failure = (error: string, status: number) => respond({ error }, status);

async function authorize(db: Awaited<ReturnType<typeof createClient>>) {
  const user = await db.auth.getUser();
  if (user.error || !user.data.user) return failure('Entre novamente para editar.', 401);
  const admin = await db.rpc('is_admin');
  if (admin.error || admin.data !== true) return failure('Acesso administrativo necessário.', 403);
}

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return failure('Produto inválido.', 400);
  const editor = new URL(request.url).searchParams.get('editor') === '1';
  const db = await createClient();
  if (editor) {
    const denied = await authorize(db);
    if (denied) return denied;
  }
  let query = db.from('product_wine_profiles').select('profile,published').eq('product_id', id);
  if (!editor) query = query.eq('published', true);
  const { data, error } = await query.maybeSingle();
  if (error) return failure('Não foi possível carregar a ficha.', 503);
  if (!data) return respond({ profile: { gallery: [], pairings: [] }, published: false });
  const parsed = payload.safeParse(data);
  if (!parsed.success) return failure('Formato de ficha inválido.', 422);
  if (editor || !['body','sweetness','acidity','intensity'].some(k => data.profile[k])) return respond(parsed.data);

  // The recommendation list only needs four measurements, never the full gallery.
  const peers = await db.from('product_wine_profiles')
    .select('product_id,body:profile->body,sweetness:profile->sweetness,acidity:profile->acidity,intensity:profile->intensity')
    .eq('published', true).neq('product_id', id);
  const scores = Object.fromEntries((peers.data ?? []).map(({ product_id, ...values }) => [product_id, values]));
  return respond({ ...parsed.data, scores });
}

export async function PUT(request: Request, context: Context) {
  if (!isSameOrigin(request)) return failure('Origem inválida.', 403);
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return failure('Produto inválido.', 400);
  const db = await createClient();
  const denied = await authorize(db);
  if (denied) return denied;
  const parsed = payload.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure('Confira os campos da ficha.', 400);
  const { error } = await db.from('product_wine_profiles')
    .upsert({ product_id: id, ...parsed.data }, { onConflict: 'product_id' });
  if (error) return failure('Não foi possível salvar a ficha. Confira o produto e tente novamente.', 503);
  return respond(parsed.data);
}
