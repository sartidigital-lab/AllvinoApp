'use client';

import { useRef, useState } from 'react';
import { photoUrl, type WineProfile } from '@/lib/catalog/wineProfile';
import { Heart, Share2, X, ZoomIn } from 'lucide-react';
import { ProductImage } from '@/components/ui';
import { useFavorites } from '@/context/FavoritesContext';
import { useToast } from '@/context/ToastContext';
import type { Wine } from '@/types/database';
import { formatMoney } from './WinePrice';

export function ProductPhoto({ wine, gallery = [] }: { wine: Wine; gallery?: WineProfile['gallery'] }) {
  const [index, setIndex] = useState(0);
  const images = [
    ...(wine.image_url ? [{ url: wine.image_url, alt: wine.name, cover: true }] : []),
    ...gallery.map(image => ({ url: photoUrl(image.path), alt: image.alt, cover: false })),
  ];
  const image = images[index] ?? images[0];
  const dialog = useRef<HTMLDialogElement>(null);
  const { toggleFavorite, isFavorite } = useFavorites();
  const { showToast } = useToast();
  const favorite = isFavorite(wine.id);
  const type = wine.type?.toLocaleLowerCase('pt-BR') ?? '';
  const tint = type.includes('tinto') ? 'from-[#e6d5cd] via-[#faf3ea] to-[#dcc6bb]'
    : type.includes('ros') ? 'from-[#f4dfd9] via-[#fff7ee] to-[#ebcec1]'
    : 'from-[#eee4cf] via-[#fcf8ef] to-[#e8dcc4]';

  async function share() {
    const url = window.location.href;
    const text = [wine.name, wine.region, formatMoney(wine.price)].filter(Boolean).join(' · ');
    if (navigator.share) {
      try {
        await navigator.share({ title: wine.name, text, url });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(text + ' ' + url), '_blank', 'noopener,noreferrer');
  }

  const action = 'grid size-11 place-items-center rounded-full bg-white/90 text-stone-800 hover:bg-white hover:text-[#92172c]';
  return (
    <div className={`relative isolate h-[clamp(175px,28dvh,320px)] overflow-hidden rounded-lg bg-linear-to-br ${tint} lg:sticky lg:top-24 lg:h-[clamp(460px,67dvh,640px)]`}>
      <div className="absolute inset-x-0 bottom-0 h-[12%] bg-linear-to-b from-[#a18362]/10 to-white/25" />
      <div className="absolute bottom-[6%] left-1/2 h-[4%] w-[37%] -translate-x-[40%] rounded-[100%] bg-[#654523]/20 blur-md" />
      <ProductImage src={image?.url} alt={image?.alt || wine.name} width={750} height={950} preload={index === 0}
        sizes="(min-width: 1024px) 540px, 92vw"
        className={image && !image.cover
          ? 'absolute inset-0 h-full w-full bg-[#f6f0e5] object-contain'
          : 'absolute inset-0 mx-auto h-full w-full object-contain px-14 py-4 mix-blend-multiply lg:py-9'} />
      {image && (
        <button type="button" className="absolute inset-0 flex cursor-zoom-in items-end justify-end p-3 focus-visible:-outline-offset-4"
          aria-label="Ampliar imagem do produto" onClick={() => dialog.current?.showModal()}>
          <span className={action}><ZoomIn size={19} aria-hidden="true" /></span>
        </button>
      )}
      {images.length > 1 && (
        <div role="group" aria-label="Fotos do produto" className="absolute inset-y-0 left-2 flex max-h-full flex-col justify-start gap-1.5 overflow-y-auto px-1 py-3 lg:left-4 lg:justify-center">
          {images.map((photo, i) => (
            <button key={photo.url} type="button" aria-label={'Ver foto ' + (i + 1) + ' de ' + images.length + ' · ' + photo.alt}
              aria-pressed={index === i} onClick={() => setIndex(i)}
              className="size-11 shrink-0 overflow-hidden rounded-md border border-stone-300 bg-white aria-pressed:border-2 aria-pressed:border-[#84192b] lg:size-16">
              <ProductImage src={photo.url} alt="" width={80} height={80} sizes="64px" className={photo.cover ? 'size-full object-contain p-1' : 'size-full object-cover'} />
            </button>
          ))}
        </div>
      )}
      <div className="absolute right-3 top-3 flex flex-col gap-2 lg:flex-row">
        <button type="button" className={action} onClick={share} aria-label="Compartilhar produto">
          <Share2 size={18} aria-hidden="true" />
        </button>
        <button type="button" className={action} aria-pressed={favorite} aria-label={favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
          onClick={() => {
            toggleFavorite(wine);
            showToast(favorite ? 'Removido dos favoritos' : 'Adicionado aos favoritos', 'info');
          }}>
          <Heart size={20} className={favorite ? 'fill-[#a51b29] text-[#a51b29]' : ''} aria-hidden="true" />
        </button>
      </div>
      <dialog ref={dialog} aria-label={wine.name} className="m-auto h-[90dvh] w-[94vw] max-w-3xl rounded-lg bg-white backdrop:bg-stone-950/70"
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
        <ProductImage src={image?.url} alt={image?.alt || wine.name} width={1200} height={1600} sizes="(min-width: 768px) 768px, 94vw" className="pointer-events-none h-full w-full object-contain py-5" />
        <button type="button" className={`absolute right-3 top-3 ${action}`} aria-label="Fechar imagem" onClick={() => dialog.current?.close()}>
          <X aria-hidden="true" />
        </button>
      </dialog>
    </div>
  );
}
