import type { Wine } from '@/types/database';
import { ProductImage } from '@/components/ui';
import { facts, factKeys, photoUrl, senses, senseKeys, type WineProfile } from '@/lib/catalog/wineProfile';

export function WineGuide({ wine, profile, story }: { wine: Wine; profile?: WineProfile; story?: string }) {
  const rows = [
    ['Tipo', wine.type], ['País', wine.category], ['Região', wine.region], ['Uvas', wine.grape],
    ['Composição', wine.kit_item_count ? wine.kit_item_count + (wine.kit_item_count === 1 ? ' garrafa' : ' garrafas') : null],
  ];
  for (const key of factKeys) {
    const value = profile?.[key];
    if (!value) continue;
    const unit = key === 'volume' ? ' ml' : key === 'alcohol' ? '%' : key === 'serving' ? ' °C' : '';
    rows.push([facts[key].split(' (')[0], key === 'vintage' && value === 'NV' ? 'Sem safra' : value + unit]);
  }
  const details = rows.filter(([, value]) => value);
  const scales = senseKeys.filter(key => profile?.[key]);
  const hasStory = story || scales.length > 0 || profile?.tasting;
  const pairings = profile?.pairings ?? [];
  if (!hasStory && !details.length && !pairings.length) return null;

  return (
    <section id="guia" aria-label="Guia do produto" className="mt-9 scroll-mt-24 border-t border-[#ddd4c9] pt-8 lg:mt-14 lg:pt-11">
      <div className={hasStory && details.length ? 'grid gap-9 lg:grid-cols-[1.06fr_1fr] lg:gap-14' : 'max-w-3xl'}>
        {hasStory && (
          <div>
            <h2 className="font-serif text-2xl font-bold">{scales.length || profile?.tasting ? 'Perfil sensorial' : wine.kit_item_count ? 'Sobre o kit' : 'Sobre o vinho'}</h2>
            {[profile?.tasting, story].filter(Boolean).map((text, i) =>
              <p key={i} className="mt-4 whitespace-pre-line break-words text-[15px] leading-7 text-stone-700">{text}</p>
            )}
            {scales.map(key => {
              const [label, low, high] = senses[key];
              const value = profile![key]!;
              return (
                <div key={key} className="mt-6" role="meter" aria-label={label} aria-valuemin={1} aria-valuemax={5} aria-valuenow={value}
                  aria-valuetext={value + ' de 5, de ' + low + ' a ' + high}>
                  <div className="flex items-center justify-between text-sm font-bold"><span>{label}</span><span className="text-[#84192b]">{value}/5</span></div>
                  <div aria-hidden="true" className="relative mx-1.5 my-3 h-0.5 bg-[#d3c5b8]">
                    {[1,2,3,4,5].map(point => (
                      <span key={point} style={{ left: (point - 1) * 25 + '%' }}
                        className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${point === value ? 'size-3 bg-[#84192b] ring-4 ring-[#84192b]/10' : 'size-1.5 bg-[#b8a99d]'}`} />
                    ))}
                  </div>
                  <div className="flex justify-between text-xs text-stone-600"><span>{low}</span><span>{high}</span></div>
                </div>
              );
            })}
          </div>
        )}
        {!!details.length && (
          <div>
            <h2 className="font-serif text-2xl font-bold">Ficha técnica</h2>
            <dl className="mt-3 divide-y divide-[#e5ded4] text-sm">
              {details.map(([name, value]) => (
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-3" key={name}>
                  <dt className="text-stone-600">{name}</dt>
                  <dd className="break-words text-right font-bold">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
      {!!pairings.length && (
        <section className="mt-10 border-t border-[#ddd4c9] pt-8">
          <h2 className="font-serif text-2xl font-bold">O que servir com este vinho</h2>
          <ul className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {pairings.map((dish, index) => (
              <li key={index} className="flex min-w-0 items-center gap-4 sm:block">
                {dish.path && <ProductImage src={photoUrl(dish.path)} alt={dish.name} width={480} height={320}
                  className="aspect-[4/3] w-24 rounded-md object-cover sm:mb-4 sm:w-full" sizes="(min-width: 1024px) 250px, (min-width: 640px) 45vw, 96px" />}
                <div className="min-w-0 break-words">
                  <h3 className="font-serif text-lg font-bold text-[#84192b]">{dish.name}</h3>
                  {dish.note && <p className="mt-1 text-sm leading-6 text-stone-600">{dish.note}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
