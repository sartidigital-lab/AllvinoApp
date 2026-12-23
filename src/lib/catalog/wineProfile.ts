import { z } from 'zod';
import type { Wine } from '@/types/database';
import { parseGrapes } from './grapes';

export const senses = {
  body: ['Corpo', 'Leve', 'Encorpado'],
  sweetness: ['Doçura', 'Seco', 'Doce'],
  acidity: ['Acidez', 'Baixa', 'Alta'],
  intensity: ['Intensidade', 'Delicado', 'Intenso'],
} as const;
export const senseKeys = Object.keys(senses) as Array<keyof typeof senses>;

export const facts = {
  producer: 'Produtor', vintage: 'Safra', alcohol: 'Teor alcoólico (%)',
  volume: 'Volume (ml)', serving: 'Temperatura de serviço (°C)', aging: 'Amadurecimento',
};
export const factKeys = Object.keys(facts) as Array<keyof typeof facts>;
const level = z.number().int().min(1).max(5).optional();
const copy = (limit: number) => z.string().trim().max(limit).optional();
// Only normalized files from the existing product upload endpoint.
const photo = z.string().regex(/^[0-9a-f-]{36}\.webp$/i, 'Imagem inválida.');
export const wineProfileSchema = z.object({
  introduction: copy(180),
  tasting: copy(600),
  producer: copy(100),
  vintage: z.string().regex(/^(?:[12]\d{3}|NV|)$/, 'Use o ano da safra ou NV.').optional(),
  alcohol: z.string().regex(/^(?:(?:[0-9]|[1-9][0-9])(?:[.,]\d{1,2})?|100|)$/, 'Confira o teor alcoólico.').optional(),
  volume: z.string().regex(/^(?:[1-9]\d{0,4}|)$/, 'Informe o volume em ml.').optional(),
  serving: copy(30), aging: copy(160),
  body: level, sweetness: level, acidity: level, intensity: level,
  gallery: z.array(z.object({ path: photo, alt: z.string().trim().min(1, 'Descreva cada foto da galeria.').max(100) })).max(4).default([]),
  pairings: z.array(z.object({
    name: z.string().trim().min(1, 'Informe o nome de cada prato.').max(64),
    note: copy(150), path: photo.optional(),
  })).max(4).default([]),
}).strict();

export type WineProfile = z.infer<typeof wineProfileSchema>;
export type SensoryProfile = Pick<WineProfile, keyof typeof senses>;
export type ProfileResponse = { profile: WineProfile; published: boolean; scores?: Record<string, SensoryProfile> };
export function photoUrl(path: string) {
  return process.env.NEXT_PUBLIC_SUPABASE_URL + '/storage/v1/object/public/produtos/' + path;
}

export function recommendedWines(wine: Wine, catalog: Wine[], info?: ProfileResponse) {
  const normalize = (value: string | null) => value?.trim().toLocaleLowerCase('pt-BR');
  const grapes = new Set(parseGrapes(wine.grape).map(normalize));
  const matches = (a: string | null, b: string | null) => Boolean(normalize(a) && normalize(a) === normalize(b));
  return catalog.filter(other => other.id !== wine.id && other.stock > 0 && other.published)
    .map(item => {
      const candidate = info?.scores?.[item.id];
      const shared = senseKeys.filter(key => info?.profile?.[key] && candidate?.[key]);
      const distance = shared.reduce((sum, key) => sum + Math.abs(info!.profile[key]! - candidate![key]!), 0);
      const taste = shared.length >= 2 ? Math.max(0, 6 - 3 * distance / shared.length) : 0;
      const grape = parseGrapes(item.grape).find(g => grapes.has(normalize(g)));
      const sameType = matches(wine.type, item.type);
      const region = matches(wine.region, item.region);
      const score = taste + (grape ? 3 : 0) + (sameType ? 4 : 0) + (region ? 2 : 0) + (matches(wine.category, item.category) ? 1 : 0);
      const reason = taste >= 4 ? 'Perfil sensorial parecido' : grape ? 'Também com ' + grape
        : region ? item.region : sameType ? item.type : item.category;
      return { item, score, reason };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || Math.abs(a.item.price - wine.price) - Math.abs(b.item.price - wine.price))
    .slice(0, 3);
}
