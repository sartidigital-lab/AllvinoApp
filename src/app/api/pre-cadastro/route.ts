import { z } from 'zod';
import { preRegistrationSchema } from '@/lib/onboarding/preRegistration';
import { isSameOrigin } from '@/lib/push/subscription';
import { checkRateLimitDistributed, getClientKey, rateLimitResponse } from '@/lib/security/rateLimit';
import { createAdminClient } from '@/utils/supabase/admin';

const requestSchema = preRegistrationSchema.extend({ adultConfirmed: z.literal(true) });

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: 'Origem inválida.' }, { status: 403 });
  const limit = await checkRateLimitDistributed(getClientKey(request, 'pre-registration'), 10, 10 * 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfter);

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Confira seus dados e confirme a maioridade.' }, { status: 400 });

  const { name, email, whatsapp } = parsed.data;
  try {
    const { error } = await createAdminClient().from('pre_registrations').insert({ name, email, whatsapp });
    // A repeat submission must neither reveal nor overwrite an existing contact.
    if (error && error.code !== '23505') throw error;
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: 'Não foi possível salvar o pré-cadastro.' }, { status: 503 });
  }
}
