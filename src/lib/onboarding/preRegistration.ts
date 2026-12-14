import { z } from 'zod';
import { isValidPhone, onlyDigits } from '@/lib/auth/customerRegistration';

export const preRegistrationSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome.').max(120),
  email: z.string().trim().max(255).email('Informe um e-mail válido.').toLowerCase(),
  whatsapp: z.string().trim().max(30)
    .regex(/^\+?[\d\s().-]+$/, 'Informe um WhatsApp com DDD.')
    .transform(value => onlyDigits(value).replace(/^55(?=\d{10,11}$)/, ''))
    .refine(isValidPhone, 'Informe um WhatsApp com DDD.'),
});

export type PreRegistration = z.infer<typeof preRegistrationSchema>;
