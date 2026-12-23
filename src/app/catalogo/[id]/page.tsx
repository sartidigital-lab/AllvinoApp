"use client";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Minus, Plus, Star, Wine as WineIcon } from 'lucide-react';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { trackConversionEvent } from '@/lib/analytics/conversionEvents';
import { useWine, useWines } from '@/hooks/useWines';
import { useCart } from '@/context/CartContext';
import { useRecentlyViewed } from '@/context/RecentlyViewedContext';
import { ProductImage, WineDetailSkeleton } from '@/components/ui';
import { ProductPhoto } from '@/components/catalog/ProductPhoto';
import { WineGuide } from '@/components/catalog/WineGuide';
import { recommendedWines, type ProfileResponse } from '@/lib/catalog/wineProfile';
import { ProductDelivery } from '@/components/catalog/ProductDelivery';
import { ProductReviews } from '@/components/catalog/ProductReviews';
import { WhatsAppButton } from '@/components/layout/WhatsAppButton';
import { formatMoney, formatCatalogDiscountPercent, getKitUnitPrice } from '@/components/catalog/WinePrice';
import { getMaxCartQuantity } from '@/lib/catalog/sanitizeWine';
import { parseGrapes } from '@/lib/catalog/grapes';
import { useCatalogReturn } from '@/hooks/useCatalogReturn';
import { calculatePixDiscount, getMaximumCardInstallments, PIX_DISCOUNT_RATE } from '@/lib/payments/terms';
import type { Wine } from '@/types/database';

export default function WineDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <ProductPage key={id} id={id} />;
}

function ProductPage({ id }: { id: string }) {
  const { wine, isLoading, error } = useWine(id);
  const returnHref = useCatalogReturn(id);
  const { trackView } = useRecentlyViewed();

  useEffect(() => {
    if (wine) {
      trackView(wine);
      trackConversionEvent('product_view', { product_id: wine.id, product_kind: wine.product_kind });
    }
  }, [wine, trackView]);

  if (isLoading) return <WineDetailSkeleton />;
  if (error || !wine) {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center px-4">
        <WineIcon className="size-14 text-stone-300" aria-hidden="true" />
        <p className="mt-4 font-bold">Vinho não encontrado</p>
        <Link href={returnHref} className="mt-4 font-bold text-brand-primary">Voltar ao catálogo</Link>
      </div>
    );
  }

  return <ProductDetail wine={wine} returnHref={returnHref} />;
}

function ProductDetail({ wine, returnHref }: { wine: Wine; returnHref: string }) {
  const { cart, cartTotal, addToCart, setIsCartOpen, isCartOpen, isCartReady } = useCart();
  const { settings } = useCheckoutSettings();
  const [info, setInfo] = useState<ProfileResponse>();
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/catalogo/' + wine.id + '/perfil', { signal: controller.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (data?.published && !controller.signal.aborted) setInfo(data);
      })
      .catch(() => { /* The catalog remains usable when optional editorial data is offline. */ });
    return () => controller.abort();
  }, [wine.id]);
  const [requested, setRequested] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [summary, setSummary] = useState<{ reviewCount: number; averageRating: number } | null>(null);
  const [showBar, setShowBar] = useState(false);
  const buyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!buyRef.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      setShowBar(entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0));
    }, { rootMargin: '-73px 0px 0px 0px' });
    observer.observe(buyRef.current);
    return () => observer.disconnect();
  }, []);

  const inCart = cart.find(item => item.id === wine.id)?.quantity ?? 0;
  const available = Math.max(0, Math.min(wine.stock, getMaxCartQuantity()) - inCart);
  const quantity = Math.min(available, requested);
  const total = Number((wine.price * quantity).toFixed(2));
  const subtotal = Number((cartTotal + (justAdded && inCart ? 0 : total)).toFixed(2));
  const regularPrice = wine.base_price ?? wine.original_price ?? wine.price;
  const pixPrice = wine.price - calculatePixDiscount(wine.price);
  const perBottle = getKitUnitPrice(wine.price, wine.kit_item_count);
  const pixPerBottle = getKitUnitPrice(pixPrice, wine.kit_item_count);
  const kit = wine.product_kind === 'kit' || perBottle !== null;
  const grapes = parseGrapes(wine.grape);
  const origin = [wine.category, wine.region].filter(Boolean).join('  /  ');
  const style = [wine.type, grapes.join(', ')].filter(Boolean).join(' · ');
  const description = wine.description?.trim();
  const intro = description && description.length > 110
    ? description.match(/^.{35,108}?[.!?](?=\s)/)?.[0] ?? description.slice(0, 105).replace(/\s+\S*$/, '') + '…'
    : description;
  const lead = info?.profile.introduction || intro;
  const story = description !== lead ? description : undefined;
  const buttonClass = 'min-h-12 rounded-lg bg-[#a51b29] px-3 py-3 text-sm font-bold text-white transition-colors hover:bg-[#841324] disabled:bg-stone-400 sm:text-base';

  function buy() {
    if (available > 0) {
      const added = addToCart(wine, quantity);
      setJustAdded(added > 0);
      if (added > 0) trackConversionEvent('add_to_cart', { product_id: wine.id, source: 'product_page', quantity: added });
      setRequested(1);
    }
    setIsCartOpen(true);
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-3 text-[#251d1a] sm:px-7 lg:pt-0">
      <Link href={returnHref} className="hidden min-h-16 items-center gap-2 text-sm font-bold text-stone-600 hover:text-[#84192b] lg:inline-flex">
        <ArrowLeft size={17} aria-hidden="true" /> Voltar ao catálogo
      </Link>
      <div className="grid items-start gap-5 lg:grid-cols-[1.06fr_1fr] lg:gap-14">
        <ProductPhoto wine={wine} gallery={info?.profile.gallery} />
        <section className="min-w-0 lg:py-2" aria-labelledby="wine-name">
          {origin && <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#84192b]">{origin}</p>}
          <h1 id="wine-name" className="mt-1.5 break-words font-serif text-[2rem] font-bold leading-[1.13] tracking-tight sm:text-4xl lg:text-[2.65rem]">{wine.name}</h1>
          {summary && summary.reviewCount > 0 && (
            <a href="#avaliacoes" className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold hover:underline">
              <Star size={16} className="fill-amber-500 text-amber-600" aria-hidden="true" />
              {summary.averageRating.toFixed(1).replace('.', ',')} · {summary.reviewCount} {summary.reviewCount === 1 ? 'avaliação' : 'avaliações'}
            </a>
          )}
          {style && <p className="mt-2 text-sm font-bold text-stone-700">{style}</p>}
          {lead && (
            <p className="mt-3 break-words text-[15px] leading-6 text-stone-600 lg:text-base">
              {lead}{' '}
              {story && <a className="text-sm font-bold text-[#84192b] underline underline-offset-4" href="#guia">Ler mais</a>}
            </p>
          )}

          <div className="mt-4 border-t border-stone-200 pt-4 lg:mt-5 lg:pt-5">
            {wine.discount_percent != null && wine.discount_percent > 0 && regularPrice > wine.price && (
              <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
                <s className="text-stone-600">{formatMoney(regularPrice)}</s>
                <span className="font-bold text-[#92172c]">{formatCatalogDiscountPercent(wine.discount_percent)}% de desconto{wine.promotion_title ? ' · ' + wine.promotion_title : ''}</span>
              </p>
            )}
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-stone-600">
              <strong className="text-[2rem] leading-snug tracking-tight text-stone-900">{formatMoney(wine.price)}</strong>
              {kit ? 'por kit' : 'por garrafa'}{perBottle !== null && ' · ' + formatMoney(perBottle) + ' por garrafa'}
            </p>
            <p className="mt-1 text-[15px]"><strong className="text-[#236042]">{formatMoney(pixPrice)} no Pix</strong> com {PIX_DISCOUNT_RATE * 100}% de desconto
              {pixPerBottle !== null && <span className="block text-sm text-stone-600">{formatMoney(pixPerBottle)} por garrafa no Pix</span>}
            </p>
            {settings?.creditCardEnabled && (
              <p className="mt-1 text-sm text-stone-600">
                {settings.maxCardInstallments > 1
                  ? 'Ou em até ' + getMaximumCardInstallments(wine.price, settings.maxCardInstallments) + 'x sem juros no cartão'
                  : 'Ou à vista no cartão de crédito'}
              </p>
            )}
          </div>

          <div ref={buyRef} className="my-5 flex gap-2.5">
            {available > 0 && (
              <div className="flex items-center rounded-lg border border-stone-300" role="group" aria-label="Quantidade">
                <button type="button" aria-label="Diminuir quantidade" disabled={quantity <= 1} onClick={() => { setJustAdded(false); setRequested(quantity - 1); }} className="grid size-11 place-items-center disabled:opacity-30"><Minus size={16} /></button>
                <output className="min-w-5 text-center font-bold tabular-nums" aria-label="Quantidade selecionada">{quantity}</output>
                <button type="button" aria-label="Aumentar quantidade" disabled={quantity >= available} onClick={() => { setJustAdded(false); setRequested(quantity + 1); }} className="grid size-11 place-items-center disabled:opacity-30"><Plus size={16} /></button>
              </div>
            )}
            <button type="button" className={buttonClass + ' flex-1'} onClick={buy} disabled={!isCartReady || wine.stock <= 0}>
              {!isCartReady ? 'Carregando carrinho…' : wine.stock <= 0 ? 'Indisponível' : !available ? 'Ver carrinho' : quantity > 1 ? 'Adicionar · ' + formatMoney(total) : 'Adicionar ao carrinho'}
            </button>
          </div>
          {inCart > 0 && <p className="-mt-2 mb-4 text-sm text-stone-600">{inCart} no carrinho{!available && wine.stock > 0 ? ' · Limite de unidades atingido' : ''}</p>}
          <ProductDelivery subtotal={subtotal} pickupDiscountEnabled={settings?.pickupDiscountEnabled === true} />
          <div className="mt-2"><WhatsAppButton inline /></div>
        </section>
      </div>

      {showBar && isCartReady && !isCartOpen && available > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(3.75rem+max(1rem,env(safe-area-inset-bottom)))] z-50 flex items-center justify-between gap-3 border-t border-stone-200 bg-white px-4 py-2.5 shadow-[0_-6px_20px_#251d1a0a] lg:hidden">
          <div className="shrink-0">
            <p className="font-bold">{formatMoney(total)}</p>
            <p className="text-xs text-[#236042]">{formatMoney(total - calculatePixDiscount(total))} no Pix</p>
          </div>
          <button type="button" className={buttonClass + ' max-w-xs flex-1'} onClick={buy}>
            {quantity === 1 ? 'Adicionar ao carrinho' : 'Adicionar ' + quantity + ' unidades'}
          </button>
        </div>
      )}
      <WineGuide wine={wine} story={story} profile={info?.profile} />
      <ProductReviews productId={wine.id} onSummary={setSummary} />
      <SimilarWines wine={wine} info={info} />
      <Link href={returnHref} className="mt-8 inline-flex min-h-11 items-center gap-2 font-bold text-[#84192b] hover:underline"><ArrowLeft size={17} /> Continuar comprando</Link>
    </main>
  );
}

function SimilarWines({ wine, info }: { wine: Wine; info?: ProfileResponse }) {
  const { wines } = useWines();
  const similar = recommendedWines(wine, wines, info);

  if (!similar.length) return null;
  return (
    <section className="mt-10 border-t border-stone-200 pt-8">
      <h2 className="mb-5 font-serif text-2xl font-bold">Você também pode gostar</h2>
      <div className="grid gap-4 sm:grid-cols-3 sm:gap-6">
        {similar.map(({ item, reason }) => (
          <Link key={item.id} href={`/catalogo/${item.id}`} className="group flex items-center gap-4 sm:block">
            <div className="w-24 shrink-0 rounded-md bg-[#f2ede3] p-2 sm:mb-3 sm:w-full sm:p-5">
              <ProductImage src={item.image_url} alt={item.name} width={300} height={400} sizes="(min-width: 640px) 30vw, 96px" className="h-24 w-full object-contain mix-blend-multiply transition-transform group-hover:scale-105 sm:h-44" />
            </div>
            <div>
              <p className="text-xs text-stone-600">{reason}</p>
              <p className="mt-1 font-serif font-bold group-hover:underline">{item.name}</p>
              <p className="mt-1 font-bold text-[#84192b]">{formatMoney(item.price)}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
