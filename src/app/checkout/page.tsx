"use client";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import { CurrentUser, getCurrentUserFast } from '@/lib/auth/currentUser';
import { formatPhone } from '@/lib/auth/customerRegistration';
import { AUTH_STATE_EVENT } from '@/lib/auth/browserSession';
import { isDirectProductVisit } from '@/lib/onboarding/firstVisit';
import { normalizeCheckoutPhone } from '@/lib/auth/checkoutPhone';
import { saveCheckoutDraft, takeCheckoutDraft, type CheckoutDraft } from '@/lib/auth/checkoutDraft';
import { createOrder, getUserOrders } from '@/lib/database/orders';
import {
  calculatePromotionDiscount,
  fetchActivePromotionByCode,
  getPromotionBottleCount,
  getPromotionEligibleSubtotal,
  normalizePromotionCode,
} from '@/lib/database/promotions';
import { fetchDeliveryQuote } from '@/lib/database/delivery';
import { calculateShippingFee, formatZipCode, normalizeZipCode, PICKUP_SCHEDULE_NOTICE } from '@/lib/delivery/rules';
import { lookupCepAddress } from '@/lib/address/cep';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { calculatePickupDiscount, CARD_DISABLED_MESSAGE, PICKUP_DISCOUNT_PERCENT } from '@/lib/payments/checkoutSettings';
import {
  calculatePixDiscount,
  getCardInstallmentOptions,
  normalizeCardInstallments,
} from '@/lib/payments/terms';
import { createPaymentCheckout } from '@/lib/database/payments';
import { trackConversionEvent } from '@/lib/analytics/conversionEvents';
import { DeliveryZone, Promotion } from '@/types/database';

const SALES_WHATSAPP_NUMBER = '5527992770952';

type AddressFields = {
  logradouro: string;
  numero: string;
  bairro: string;
  localidade: string;
  uf: string;
};

const EMPTY_ADDRESS: AddressFields = {
  logradouro: '',
  numero: '',
  bairro: '',
  localidade: '',
  uf: '',
};

function formatDeliveryAddress(address: AddressFields) {
  const streetAndNumber = [address.logradouro, address.numero].filter(Boolean).join(', ');
  const cityAndState = [address.localidade, address.uf].filter(Boolean).join('/');

  return [streetAndNumber, address.bairro, cityAndState].filter(Boolean).join(' - ');
}

function checkoutSignupUrl() {
  const params = new URLSearchParams(window.location.search);
  params.delete('login');
  params.delete('mode');
  params.delete('redirectTo');
  const query = params.toString();
  const returnTo = query ? `/checkout?${query}` : '/checkout';
  params.set('login', 'true');
  params.set('mode', 'signup');
  params.set('redirectTo', returnTo);
  return `/checkout?${params}`;
}

export default function CheckoutPage() {
  const router = useRouter();
  const { cart, cartTotal, clearCart } = useCart();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [draftToResume, setDraftToResume] = useState<CheckoutDraft | null>(null);
  const restoredDraftRef = useRef(false);
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const [entrega, setEntrega] = useState('entrega');
  const [address, setAddress] = useState<AddressFields>(EMPTY_ADDRESS);
  const [cep, setCep] = useState('');
  const [isLookingUpAddress, setIsLookingUpAddress] = useState(false);
  const [addressLookupMessage, setAddressLookupMessage] = useState<string | null>(null);
  const [deliveryZone, setDeliveryZone] = useState<DeliveryZone | null>(null);
  const [deliveryMessage, setDeliveryMessage] = useState<string | null>(null);
  const [unsupportedZip, setUnsupportedZip] = useState<string | null>(null);
  const [isCheckingDelivery, setIsCheckingDelivery] = useState(false);
  const { settings, error: settingsError, reload: reloadSettings } = useCheckoutSettings(cart.length > 0);
  const [preferredPayment, setPreferredPayment] = useState('Pix');
  const pagamento = settings?.creditCardEnabled ? preferredPayment : 'Pix';
  const [installments, setInstallments] = useState(1);
  const [promotionCode, setPromotionCode] = useState('');
  const [isCouponOpen, setIsCouponOpen] = useState(false);
  const [appliedPromotion, setAppliedPromotion] = useState<Promotion | null>(null);
  const [promotionMessage, setPromotionMessage] = useState<string | null>(null);
  const [isCheckingPromotion, setIsCheckingPromotion] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const addressLookupControllerRef = useRef<AbortController | null>(null);
  const addressLookupRequestRef = useRef(0);
  const deliveryRequestRef = useRef(0);
  const numberInputRef = useRef<HTMLInputElement>(null);
  const numberFocusTimeoutRef = useRef<number | null>(null);
  const trackedCheckoutStartRef = useRef(false);
  const openedProductSignup = useRef(false);

  useEffect(() => {
    if (cart.length > 0 && !trackedCheckoutStartRef.current) {
      trackedCheckoutStartRef.current = true;
      trackConversionEvent('checkout_started', { item_count: cart.length, cart_total: cartTotal });
    }
  }, [cart.length, cartTotal]);

  useEffect(() => {
    let active = true;
    let requestId = 0;
    const fetchUser = async () => {
      const id = ++requestId;
      try {
        const currentUser = await getCurrentUserFast();
        if (active && requestId === id) setUser(currentUser);
      } catch {
        // Keep checkout accessible if the session cannot be loaded.
      } finally {
        if (active && requestId === id) setAuthChecked(true);
      }
    };

    void fetchUser();
    window.addEventListener(AUTH_STATE_EVENT, fetchUser);
    return () => {
      active = false;
      window.removeEventListener(AUTH_STATE_EVENT, fetchUser);
    };
  }, []);

  useEffect(() => {
    if (!authChecked || user || cart.length === 0 || openedProductSignup.current || !isDirectProductVisit()) return;
    openedProductSignup.current = true;
    if (new URLSearchParams(window.location.search).get('login') === 'true') return;

    trackConversionEvent('checkout_auth_required', { item_count: cart.length, cart_total: cartTotal });
    router.replace(checkoutSignupUrl(), { scroll: false });
  }, [authChecked, user, cart.length, cartTotal, router]);

  useEffect(() => {
    let draft: CheckoutDraft | null = null;
    try { draft = takeCheckoutDraft(window.sessionStorage); } catch { return; }
    if (!draft) return;
    restoredDraftRef.current = true;
    setEntrega(draft.entrega);
    setAddress(draft.address);
    setCep(draft.cep);
    setPreferredPayment(draft.pagamento);
    setInstallments(draft.installments);
    setPromotionCode(draft.promotionCode);
    setIsCouponOpen(Boolean(draft.promotionCode));
    setDraftToResume(draft);
  }, []);

  useEffect(() => {
    if (restoredDraftRef.current) return;
    const couponCode = new URLSearchParams(window.location.search).get('cupom');
    if (couponCode) {
      setPromotionCode(normalizePromotionCode(couponCode));
      setIsCouponOpen(true);
    }
  }, []);

  useEffect(() => () => {
    addressLookupControllerRef.current?.abort();
    if (numberFocusTimeoutRef.current !== null) {
      window.clearTimeout(numberFocusTimeoutRef.current);
    }
  }, []);

  const pickupDiscount = entrega === 'retirada' && settings?.pickupDiscountEnabled ? calculatePickupDiscount(cartTotal) : 0;
  const promotionDiscount = appliedPromotion ? calculatePromotionDiscount(appliedPromotion, cart) : 0;
  const nonPaymentDiscount = Math.min(cartTotal, pickupDiscount + promotionDiscount);
  const pixDiscount = pagamento === 'Pix'
    ? Math.min(calculatePixDiscount(cartTotal), cartTotal - nonPaymentDiscount)
    : 0;
  const discount = nonPaymentDiscount + pixDiscount;
  const shippingFee = entrega === 'entrega' && deliveryZone ? calculateShippingFee(deliveryZone, cartTotal) : 0;
  const finalTotal = cartTotal - discount + shippingFee;
  const isShippingPending = entrega === 'entrega' && !deliveryZone;
  const cardInstallmentOptions = getCardInstallmentOptions(finalTotal, settings?.maxCardInstallments);
  const selectedCardInstallments = normalizeCardInstallments(finalTotal, installments, settings?.maxCardInstallments);
  const cartItemsMessage = cart.map((item) => `${item.quantity}x ${item.name}`).join('\n');
  const unsupportedZipWhatsAppUrl = unsupportedZip
    ? `https://wa.me/${SALES_WHATSAPP_NUMBER}?text=${encodeURIComponent(
        `Olá, Allvino! Quero consultar entrega para o CEP ${formatZipCode(unsupportedZip)}.\n\nItens no carrinho:\n${cartItemsMessage || 'Carrinho ainda sem itens'}\n\nSubtotal: R$ ${cartTotal.toFixed(2).replace('.', ',')}`
      )}`
    : null;

  const handleApplyPromotion = async () => {
    const normalizedCode = normalizePromotionCode(promotionCode);

    if (!normalizedCode) {
      setPromotionMessage('Informe um cupom.');
      return;
    }

    setIsCheckingPromotion(true);
    setPromotionMessage(null);

    const { promotion, error } = await fetchActivePromotionByCode(normalizedCode);

    if (error) {
      setPromotionMessage('Não foi possível validar o cupom agora.');
      setAppliedPromotion(null);
      setIsCheckingPromotion(false);
      return;
    }

    if (!promotion) {
      setPromotionMessage('Cupom inválido ou expirado.');
      setAppliedPromotion(null);
      setIsCheckingPromotion(false);
      return;
    }

    if (promotion.requires_first_purchase) {
      if (!user) {
        setPromotionMessage('Entre na sua conta para validar este cupom de primeira compra.');
        setAppliedPromotion(null);
        setIsCheckingPromotion(false);
        return;
      }

      const { orders, error: ordersError } = await getUserOrders(user.id, 1);
      if (ordersError) {
        setPromotionMessage('Não foi possível validar o histórico de compras agora.');
        setAppliedPromotion(null);
        setIsCheckingPromotion(false);
        return;
      }

      if (orders.length > 0) {
        setPromotionMessage('Este cupom é válido somente para a primeira compra.');
        setAppliedPromotion(null);
        setIsCheckingPromotion(false);
        return;
      }
    }

    if (promotion.min_item_quantity && getPromotionBottleCount(cart) < promotion.min_item_quantity) {
      setPromotionMessage(`Cupom válido a partir de ${promotion.min_item_quantity} garrafa(s) no carrinho.`);
      setAppliedPromotion(null);
      setIsCheckingPromotion(false);
      return;
    }

    if (promotion.scope === 'selected_products' && getPromotionEligibleSubtotal(promotion, cart) <= 0) {
      setPromotionMessage('Este cupom é válido somente para os produtos selecionados pela campanha.');
      setAppliedPromotion(null);
      setIsCheckingPromotion(false);
      return;
    }

    const nextDiscount = calculatePromotionDiscount(promotion, cart);
    if (nextDiscount <= 0) {
      setPromotionMessage(`Cupom válido para pedidos a partir de R$ ${promotion.min_subtotal.toFixed(2).replace('.', ',')}.`);
      setAppliedPromotion(null);
      setIsCheckingPromotion(false);
      return;
    }

    setPromotionCode(promotion.code);
    setAppliedPromotion(promotion);
    setPromotionMessage(`${promotion.title} aplicado.`);
    setIsCheckingPromotion(false);
  };

  const clearPromotion = () => {
    setAppliedPromotion(null);
    setPromotionCode('');
    setPromotionMessage(null);
  };

  const handleCalculateDelivery = async (zipCodeOverride?: string) => {
    const normalizedZip = normalizeZipCode(zipCodeOverride ?? cep);
    const requestId = deliveryRequestRef.current + 1;
    deliveryRequestRef.current = requestId;

    if (normalizedZip.length !== 8) {
      setDeliveryMessage('Informe um CEP com 8 dígitos.');
      setDeliveryZone(null);
      setUnsupportedZip(null);
      return;
    }

    setIsCheckingDelivery(true);
    setDeliveryMessage(null);

    const { zone, shippingFee: nextShippingFee, error } = await fetchDeliveryQuote(normalizedZip, cartTotal);
    if (deliveryRequestRef.current !== requestId) return;

    if (error) {
      setDeliveryMessage('Não foi possível calcular o frete agora.');
      setDeliveryZone(null);
      setUnsupportedZip(null);
      setIsCheckingDelivery(false);
      return;
    }

    if (!zone) {
      setDeliveryMessage('Ainda não entregamos neste CEP.');
      setDeliveryZone(null);
      setUnsupportedZip(normalizedZip);
      setIsCheckingDelivery(false);
      return;
    }

    setCep(formatZipCode(normalizedZip));
    setDeliveryZone(zone);
    setUnsupportedZip(null);
    setDeliveryMessage(
      `${zone.name}: ${nextShippingFee === 0 ? 'frete grátis' : `frete R$ ${nextShippingFee.toFixed(2).replace('.', ',')}`} em até ${zone.estimate_days} dia(s).`
    );
    setIsCheckingDelivery(false);
  };

  const handleAddressFieldChange = (field: keyof AddressFields, value: string) => {
    setAddress((currentAddress) => ({
      ...currentAddress,
      [field]: field === 'uf' ? value.toUpperCase().slice(0, 2) : value,
    }));
  };

  const lookupAddressByZipCode = async (zipCode: string) => {
    addressLookupControllerRef.current?.abort();
    const controller = new AbortController();
    const requestId = addressLookupRequestRef.current + 1;

    addressLookupControllerRef.current = controller;
    addressLookupRequestRef.current = requestId;
    setIsLookingUpAddress(true);
    setAddressLookupMessage(null);

    try {
      const data = await lookupCepAddress(zipCode, controller.signal);
      if (addressLookupRequestRef.current !== requestId) return;

      setAddress((currentAddress) => ({
        ...currentAddress,
        logradouro: data.logradouro,
        bairro: data.bairro,
        localidade: data.localidade,
        uf: data.uf,
      }));
      setAddressLookupMessage('Endereço preenchido automaticamente.');

      if (numberFocusTimeoutRef.current !== null) {
        window.clearTimeout(numberFocusTimeoutRef.current);
      }
      numberFocusTimeoutRef.current = window.setTimeout(() => {
        numberInputRef.current?.focus();
        numberFocusTimeoutRef.current = null;
      }, 0);
    } catch {
      if (controller.signal.aborted || addressLookupRequestRef.current !== requestId) return;

      setAddress(EMPTY_ADDRESS);
      setAddressLookupMessage('CEP não encontrado. Preencha o endereço manualmente.');
    } finally {
      if (addressLookupRequestRef.current === requestId) {
        setIsLookingUpAddress(false);
      }
    }
  };

  const handleZipCodeChange = (value: string) => {
    const normalizedZip = normalizeZipCode(value);
    const currentZip = normalizeZipCode(cep);

    deliveryRequestRef.current += 1;
    setIsCheckingDelivery(false);
    setCep(formatZipCode(normalizedZip));
    setDeliveryZone(null);
    setUnsupportedZip(null);
    setDeliveryMessage(null);
    addressLookupControllerRef.current?.abort();
    setIsLookingUpAddress(false);

    if (normalizedZip.length < 8) {
      setAddressLookupMessage(null);
      return;
    }

    if (normalizedZip === currentZip) return;

    void lookupAddressByZipCode(normalizedZip);
    if (cart.length > 0) void handleCalculateDelivery(normalizedZip);
  };

  const handleFinalizar = async () => {
    if (!settings || settingsError) return;
    setCheckoutMessage(null);
    if (isCheckingDelivery || isCheckingPromotion || (draftToResume && user)) return;
    const deliveryAddress = formatDeliveryAddress(address);

    if (cart.length === 0) {
      setCheckoutMessage('Carrinho vazio. Adicione pelo menos um vinho antes de finalizar.');
      return;
    }

    const needsProductSignup = !user && isDirectProductVisit();
    if (needsProductSignup && !authChecked) return;

    if (!needsProductSignup && entrega === 'entrega' && !deliveryAddress) {
      setCheckoutMessage('Informe o seu endereço para entrega.');
      return;
    }

    if (!needsProductSignup && entrega === 'entrega' && !deliveryZone) {
      setCheckoutMessage('Calcule o frete para o CEP de entrega.');
      return;
    }

    if (!user) {
      trackConversionEvent('checkout_auth_required', { item_count: cart.length, cart_total: finalTotal });
      try {
        saveCheckoutDraft(window.sessionStorage, {
          savedAt: Date.now(), entrega: entrega === 'retirada' ? 'retirada' : 'entrega', address, cep,
          pagamento: pagamento === 'Cartao (Link)' ? 'Cartao (Link)' : 'Pix', installments,
          promotionCode, promotionApplied: Boolean(appliedPromotion) || Boolean(draftToResume?.promotionApplied && draftToResume.promotionCode === promotionCode),
        });
      } catch { /* Continue to sign-in if browser storage is unavailable. */ }
      if (needsProductSignup) {
        router.replace(checkoutSignupUrl(), { scroll: false });
        return;
      }
      const returnTo = `/checkout${window.location.search}`;
      const params = new URLSearchParams({ login: 'true', mode: 'signup', redirectTo: returnTo });
      window.location.assign(`/catalogo?${params.toString()}`);
      return;
    }

    if (!normalizeCheckoutPhone(user.phone)) {
      const phone = normalizeCheckoutPhone(checkoutPhone);
      if (!phone) {
        setCheckoutMessage('Informe um WhatsApp válido com DDD para finalizar o pedido.');
        phoneInputRef.current?.focus();
        return;
      }
      setIsLoading(true);
      try {
        const response = await fetch('/api/cliente/whatsapp', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ whatsapp: phone }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Não foi possível salvar seu WhatsApp.');
        setUser({ ...user, phone: payload.phone });
      } catch (error) {
        setCheckoutMessage(error instanceof Error ? error.message : 'Não foi possível salvar seu WhatsApp. Tente novamente.');
        setIsLoading(false);
        return;
      }
    }

    const isCardPayment = pagamento === 'Cartao (Link)';
    trackConversionEvent('order_submission_started', { item_count: cart.length, total: finalTotal, delivery_method: entrega, payment_method: pagamento });
    setIsLoading(true);

    const { order, error } = await createOrder(
      user.id,
      cart,
      finalTotal,
      entrega === 'retirada' ? 'Retirada na Loja' : 'Entrega no Endereço',
      pagamento,
      entrega === 'entrega' ? deliveryAddress : undefined,
      appliedPromotion?.code,
      entrega === 'entrega' ? normalizeZipCode(cep) : undefined
    );

    if (error || !order) {
      if (error?.message === CARD_DISABLED_MESSAGE) {
        setPreferredPayment('Pix');
        reloadSettings();
      }
      setCheckoutMessage(error?.message || 'Erro ao criar pedido. Tente novamente.');
      setIsLoading(false);
      return;
    }

    trackConversionEvent('order_created', { order_id: order.id, total: order.total_amount, delivery_method: entrega, payment_method: pagamento });

    const orderInstallments = isCardPayment
      ? normalizeCardInstallments(order.total_amount, selectedCardInstallments, settings.maxCardInstallments)
      : 1;
    const { paymentUrl, error: paymentError } = await createPaymentCheckout(
      order.id,
      isCardPayment ? 'Cartao (Link)' : 'Pix',
      orderInstallments
    );

    if (paymentError || !paymentUrl) {
      setCheckoutMessage(paymentError?.message || 'Não foi possível iniciar o pagamento. Tente novamente.');
      setIsLoading(false);
      return;
    }

    clearCart();
    window.location.assign(paymentUrl);
  };

  useEffect(() => {
    if (!draftToResume || !authChecked || !user || cart.length === 0) return;
    setDraftToResume(null);
    if (draftToResume.entrega === 'entrega' && normalizeZipCode(draftToResume.cep).length === 8) {
      void handleCalculateDelivery(draftToResume.cep);
    }
    if (draftToResume.promotionApplied && draftToResume.promotionCode) void handleApplyPromotion();
    // Revalidate only once after the stored fields, session and cart have all been restored.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftToResume, authChecked, user, cart.length]);

  return (
    <main className="mx-auto max-w-xl space-y-8 px-5 pb-32 pt-8 animate-in fade-in duration-300 lg:max-w-6xl lg:px-8 lg:pb-16">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold font-serif text-black text-center">Finalizar Pedido</h1>
        <p className="text-stone-500 text-sm text-center">Confirme os seus dados para enviarmos o pedido.</p>
      </div>

      {cart.length === 0 ? (
        <section className="rounded-3xl border border-stone-100 bg-white p-6 text-center shadow-sm">
          <h2 className="font-serif text-xl font-bold">Seu carrinho está vazio</h2>
          <Link href="/catalogo" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-brand-primary px-5 font-bold text-white hover:bg-brand-primary-hover">Voltar ao catálogo</Link>
        </section>
      ) : (
      <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] lg:items-start lg:gap-10 lg:space-y-0">
      <div className="bg-white rounded-3xl p-4 border border-stone-100 shadow-sm space-y-3 sm:p-6 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1">
        <details>
        <summary className="cursor-pointer py-2 text-sm font-bold text-stone-800">Seus itens ({cart.reduce((total, item) => total + item.quantity, 0)})</summary>
        <div className="space-y-3 pb-3">
          {cart.map((item) => (
              <div key={item.id} className="flex justify-between items-center text-sm">
                <div className="flex gap-2 items-center">
                  <span className="font-bold text-stone-400">{item.quantity}x</span>
                  <span className="font-bold text-black">{item.name}</span>
                </div>
                <div className="text-right">
                  {item.discount_percent && item.original_price > item.price && (
                    <p className="text-[10px] text-stone-400 line-through">R$ {(item.original_price * item.quantity).toFixed(2).replace('.', ',')}</p>
                  )}
                  <span className="font-bold">R$ {(item.price * item.quantity).toFixed(2).replace('.', ',')}</span>
                  {item.discount_percent && <p className="text-[10px] font-black text-[#B91C1C]">-{item.discount_percent}% aplicado</p>}
                </div>
              </div>
          ))}
        </div>
        </details>
        <div className="border-t pt-4 space-y-2">
          <div className="flex justify-between text-sm text-stone-500">
            <span>Subtotal</span>
            <span>R$ {cartTotal.toFixed(2).replace('.', ',')}</span>
          </div>
          {nonPaymentDiscount > 0 && (
            <div className="flex justify-between text-sm text-green-600">
              <span>Outros descontos</span>
              <span>- R$ {nonPaymentDiscount.toFixed(2).replace('.', ',')}</span>
            </div>
          )}
          {pixDiscount > 0 && (
            <div className="flex justify-between text-sm font-bold text-green-600">
              <span>Desconto PIX (5%)</span>
              <span>- R$ {pixDiscount.toFixed(2).replace('.', ',')}</span>
            </div>
          )}
          {entrega === 'entrega' && (
            <div className="flex justify-between text-sm text-stone-500">
              <span>Frete</span>
              <span>{isShippingPending ? 'A calcular' : shippingFee === 0 ? 'Grátis' : `R$ ${shippingFee.toFixed(2).replace('.', ',')}`}</span>
            </div>
          )}
          <div className="flex justify-between text-xl font-bold pt-2">
            <span>{isShippingPending ? 'Total estimado' : 'Total'}</span>
            <span>R$ {finalTotal.toFixed(2).replace('.', ',')}</span>
          </div>
        </div>
      </div>

      <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
        <div className="bg-white rounded-3xl p-6 border border-stone-100 shadow-sm space-y-5">
          <h2 className="text-xs font-bold text-stone-400 uppercase tracking-widest border-b pb-2">Entrega ou retirada</h2>
          <div className="space-y-3">
            <label className="flex items-center gap-3 p-4 border rounded-2xl border-stone-200 cursor-pointer has-[:checked]:border-black has-[:checked]:bg-stone-50 transition">
              <input type="radio" name="entrega" value="entrega" checked={entrega === 'entrega'} onChange={() => setEntrega('entrega')} className="text-black focus:ring-0" />
              <div className="flex-1 text-sm font-bold">Entrega no Endereço</div>
            </label>
            <label className="flex items-center gap-3 p-4 border rounded-2xl border-stone-200 cursor-pointer has-[:checked]:border-black has-[:checked]:bg-stone-50 transition">
              <input type="radio" name="entrega" value="retirada" checked={entrega === 'retirada'} onChange={() => setEntrega('retirada')} className="text-black focus:ring-0" />
              <div className="flex-1"><p className="text-sm font-bold">Retirada na Loja {settings?.pickupDiscountEnabled && <span className="ml-2 text-[10px] text-green-600">{PICKUP_DISCOUNT_PERCENT}% OFF</span>}</p><p className="mt-1 text-xs font-medium leading-5 text-stone-500">{PICKUP_SCHEDULE_NOTICE}</p></div>
            </label>
          </div>
          {entrega === 'entrega' && (
            <div className="space-y-3">
              <label htmlFor="checkout-cep" className="block text-sm font-bold text-stone-700">CEP para calcular frete</label>
              <div className="flex gap-2">
                <input
                  id="checkout-cep"
                  value={cep}
                  onChange={(event) => handleZipCodeChange(event.target.value)}
                  placeholder="00000-000"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={9}
                  aria-describedby="cep-status"
                  className="min-w-0 flex-1 border-stone-200 rounded-2xl p-4 text-sm font-bold outline-none focus:border-black transition-colors"
                />
                <button
                  type="button"
                  onClick={() => void handleCalculateDelivery()}
                  disabled={isCheckingDelivery || cart.length === 0}
                  className="rounded-2xl bg-black px-4 text-sm font-bold text-white disabled:opacity-50"
                >
                  {isCheckingDelivery ? 'Calculando...' : 'Calcular'}
                </button>
              </div>
              <div id="cep-status" aria-live="polite">
                {isLookingUpAddress && (
                  <p className="flex items-center gap-2 text-xs font-bold text-stone-500">
                    <span className="material-symbols-outlined animate-spin text-base" aria-hidden="true">progress_activity</span>
                    Buscando endereço pelo CEP...
                  </p>
                )}
                {addressLookupMessage && (
                  <p role={addressLookupMessage.startsWith('CEP não encontrado') ? 'alert' : 'status'} className={`text-xs font-bold ${addressLookupMessage.startsWith('CEP não encontrado') ? 'text-red-700' : 'text-emerald-700'}`}>
                    {addressLookupMessage}
                  </p>
                )}
              </div>
              {deliveryMessage && (
                <p className={`text-xs font-bold ${deliveryZone ? 'text-emerald-700' : 'text-stone-500'}`}>
                  {deliveryMessage}
                </p>
              )}
              {unsupportedZipWhatsAppUrl && (
                <a
                  href={unsupportedZipWhatsAppUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700"
                >
                  <span className="material-symbols-outlined text-[18px]">chat</span>
                  Consultar atendimento pelo WhatsApp
                </a>
              )}
              <fieldset disabled={isLookingUpAddress} aria-busy={isLookingUpAddress} className="grid grid-cols-1 gap-3 disabled:opacity-60 sm:grid-cols-2">
                <label className="space-y-1 sm:col-span-2">
                  <span className="ml-1 text-[10px] font-bold uppercase tracking-widest text-stone-400">Rua/Avenida</span>
                  <input
                    value={address.logradouro}
                    onChange={(event) => handleAddressFieldChange('logradouro', event.target.value)}
                    placeholder="Rua, avenida ou travessa"
                    autoComplete="street-address"
                    className="w-full rounded-2xl border-stone-200 p-4 text-sm outline-none transition-colors focus:border-black"
                  />
                </label>
                <label className="space-y-1">
                  <span className="ml-1 text-[10px] font-bold uppercase tracking-widest text-stone-400">Número</span>
                  <input
                    ref={numberInputRef}
                    value={address.numero}
                    onChange={(event) => handleAddressFieldChange('numero', event.target.value)}
                    placeholder="Número"
                    inputMode="numeric"
                    autoComplete="address-line2"
                    className="w-full rounded-2xl border-stone-200 p-4 text-sm outline-none transition-colors focus:border-black"
                  />
                </label>
                <label className="space-y-1">
                  <span className="ml-1 text-[10px] font-bold uppercase tracking-widest text-stone-400">Bairro</span>
                  <input
                    value={address.bairro}
                    onChange={(event) => handleAddressFieldChange('bairro', event.target.value)}
                    placeholder="Bairro"
                    autoComplete="address-level3"
                    className="w-full rounded-2xl border-stone-200 p-4 text-sm outline-none transition-colors focus:border-black"
                  />
                </label>
                <label className="space-y-1">
                  <span className="ml-1 text-[10px] font-bold uppercase tracking-widest text-stone-400">Cidade</span>
                  <input
                    value={address.localidade}
                    onChange={(event) => handleAddressFieldChange('localidade', event.target.value)}
                    placeholder="Cidade"
                    autoComplete="address-level2"
                    className="w-full rounded-2xl border-stone-200 p-4 text-sm outline-none transition-colors focus:border-black"
                  />
                </label>
                <label className="space-y-1">
                  <span className="ml-1 text-[10px] font-bold uppercase tracking-widest text-stone-400">Estado</span>
                  <input
                    value={address.uf}
                    onChange={(event) => handleAddressFieldChange('uf', event.target.value)}
                    placeholder="UF"
                    autoComplete="address-level1"
                    maxLength={2}
                    className="w-full rounded-2xl border-stone-200 p-4 text-sm uppercase outline-none transition-colors focus:border-black"
                  />
                </label>
              </fieldset>
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl p-6 border border-stone-100 shadow-sm space-y-5">
          <h2 className="text-xs font-bold text-stone-400 uppercase tracking-widest border-b pb-2">Seus Dados</h2>
          {user ? (
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label htmlFor="checkout-name" className="text-xs font-bold text-stone-600 ml-1">Nome</label>
                <input id="checkout-name" type="text" readOnly value={user.name} className="w-full border-stone-200 bg-stone-50 rounded-xl text-sm font-bold text-stone-500 mt-1 focus:ring-0" />
              </div>
              <div>
                <label htmlFor="checkout-whatsapp" className="text-[10px] font-bold text-stone-400 uppercase tracking-widest ml-1">WhatsApp</label>
                {normalizeCheckoutPhone(user.phone) ? (
                  <input id="checkout-whatsapp" type="text" readOnly value={user.phone} className="w-full border-stone-200 bg-stone-50 rounded-xl text-sm font-bold text-stone-500 mt-1 focus:ring-0" />
                ) : (
                  <>
                    <input ref={phoneInputRef} id="checkout-whatsapp" type="tel" inputMode="tel" autoComplete="tel-national" value={checkoutPhone} onChange={(event) => setCheckoutPhone(formatPhone(event.target.value))} placeholder="(00) 00000-0000" aria-describedby="checkout-whatsapp-help" className="w-full border-stone-300 bg-white rounded-xl text-sm font-bold text-stone-800 mt-1 focus:ring-brand-primary" />
                    <p id="checkout-whatsapp-help" className="mt-2 text-xs text-stone-500">Informe seu WhatsApp com DDD para acompanharmos seu pedido.</p>
                  </>
                )}
              </div>
            </div>
          ) : (
            <p className="rounded-2xl bg-stone-50 p-4 text-sm font-bold text-stone-500">
              Você pode montar o pedido sem cadastro. Ao enviar para pagamento, pediremos seu nome, WhatsApp, e-mail e senha para criar a conta.
            </p>
          )}
        </div>

        <details open={isCouponOpen} onToggle={(event) => setIsCouponOpen(event.currentTarget.open)} className="rounded-3xl border border-stone-100 bg-white px-5 py-2.5 shadow-sm">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-stone-700">{appliedPromotion ? `Cupom ${appliedPromotion.code} aplicado` : 'Tenho um cupom'}</summary>
          <div className="space-y-4 pb-3">
          <div className="flex gap-2">
            <input
              value={promotionCode}
              onChange={(event) => {
                setPromotionCode(event.target.value.toUpperCase());
                if (appliedPromotion) setAppliedPromotion(null);
              }}
              placeholder="Digite seu cupom"
              className="min-w-0 flex-1 border-stone-200 rounded-2xl p-4 text-sm font-bold uppercase outline-none focus:border-black transition-colors"
            />
            {appliedPromotion ? (
              <button
                type="button"
                onClick={clearPromotion}
                className="rounded-2xl border border-stone-200 px-4 text-sm font-bold text-stone-600"
              >
                Remover
              </button>
            ) : (
              <button
                type="button"
                onClick={handleApplyPromotion}
                disabled={isCheckingPromotion || cart.length === 0}
                className="rounded-2xl bg-black px-4 text-sm font-bold text-white disabled:opacity-50"
              >
                {isCheckingPromotion ? 'Validando...' : 'Aplicar'}
              </button>
            )}
          </div>
          {promotionMessage && (
            <p className={`text-xs font-bold ${appliedPromotion ? 'text-emerald-700' : 'text-stone-500'}`}>
              {promotionMessage}
            </p>
          )}
          {appliedPromotion && (
            <div className="rounded-2xl bg-emerald-50 p-3 text-xs font-bold text-emerald-800">
              Desconto do cupom: - R$ {promotionDiscount.toFixed(2).replace('.', ',')}
            </div>
          )}
          </div>
        </details>

        <div className="bg-white rounded-3xl p-6 border border-stone-100 shadow-sm space-y-5">
          <h2 className="text-xs font-bold text-stone-400 uppercase tracking-widest border-b pb-2">Pagamento</h2>
          <select
            aria-label="Forma de pagamento"
            value={pagamento}
            onChange={(event) => setPreferredPayment(event.target.value)}
            className="w-full border-stone-200 rounded-2xl p-4 text-sm outline-none focus:border-black transition-colors font-bold"
          >
            <option value="Pix">Pix (Rápido e Seguro)</option>
            {settings?.creditCardEnabled && <option value="Cartao (Link)">Cartão de Crédito</option>}
          </select>
          {pagamento === 'Pix' ? (
            <div className="space-y-2 rounded-2xl bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
              <p>Pagamento via PIX recebe 5% de desconto adicional.</p>
              <p>Você será direcionado ao checkout seguro da Stone/Pagar.me para gerar e pagar o PIX. A confirmação é automática.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Parcelamento desejado</span>
                <select
                  value={selectedCardInstallments}
                  onChange={(event) => setInstallments(Number(event.target.value))}
                  className="w-full rounded-2xl border-stone-200 p-4 text-sm font-bold outline-none transition-colors focus:border-black"
                >
                  {cardInstallmentOptions.map((count) => (
                    <option key={count} value={count}>
                      {count}x sem juros — R$ {(finalTotal / count).toFixed(2).replace('.', ',')} por parcela
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs font-bold text-stone-500">
                Até {cardInstallmentOptions.length}x sem juros, sem valor mínimo de pedido. Você será direcionado ao checkout seguro da Stone/Pagar.me; não coletamos dados do seu cartão.
              </p>
            </div>
          )}
        </div>

      <div className="space-y-3">
        {settingsError && (
          <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-center text-sm text-red-700">
            <p role="alert">Não foi possível carregar as condições de pagamento.</p>
            <button type="button" onClick={reloadSettings} className="mt-2 font-bold underline">Tentar novamente</button>
          </div>
        )}
        {checkoutMessage && (
          <div role="alert" className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-center text-sm font-bold text-red-700">
            {checkoutMessage}
          </div>
        )}
        <p className="text-center text-sm font-bold text-stone-500">
          {pagamento === 'Pix'
            ? 'O pedido será registrado e você seguirá para o PIX dinâmico.'
            : 'O pedido será registrado e você seguirá para o checkout seguro.'}
        </p>
        <button
          onClick={handleFinalizar}
          disabled={!settings || settingsError || isLoading || isCheckingDelivery || isCheckingPromotion || Boolean(draftToResume && user)}
          className="flex w-full items-center justify-center gap-3 rounded-3xl bg-lime-400 py-5 text-lg font-bold text-stone-950 shadow-xl shadow-lime-500/20 transition-colors hover:bg-lime-300 active:scale-95 disabled:opacity-50"
        >
          {pagamento === 'Pix' ? (
            <span aria-hidden="true" className="material-symbols-outlined text-[26px]">qr_code_2</span>
          ) : (
            <svg aria-hidden="true" viewBox="0 0 32 32" className="hidden">
              <path d="M16.03 4C9.39 4 4 9.28 4 15.78c0 2.24.65 4.34 1.78 6.12L4.61 28l6.29-1.62A12.2 12.2 0 0 0 16.03 27C22.67 27 28 21.72 28 15.22 28 8.72 22.67 4 16.03 4Zm0 20.83c-1.66 0-3.28-.43-4.7-1.25l-.34-.2-3.73.96.99-3.55-.23-.37a9.36 9.36 0 0 1-1.49-5.07c0-5.3 4.38-9.62 9.76-9.62 5.37 0 9.19 4.02 9.19 9.49 0 5.3-4.09 9.61-9.45 9.61Zm5.37-7.2c-.29-.14-1.72-.83-1.99-.92-.27-.1-.46-.14-.66.14-.19.28-.76.92-.93 1.11-.17.19-.34.21-.63.07-.29-.14-1.23-.44-2.34-1.4-.86-.75-1.44-1.68-1.61-1.96-.17-.28-.02-.43.13-.57.13-.13.29-.34.43-.51.14-.16.19-.28.29-.47.1-.19.05-.35-.02-.5-.07-.14-.66-1.55-.9-2.13-.24-.56-.49-.49-.66-.5h-.56c-.19 0-.5.07-.76.35-.27.28-1 1-1 2.42 0 1.42 1.03 2.79 1.17 2.98.14.19 2.03 3.02 4.91 4.24.69.29 1.22.46 1.64.59.69.21 1.31.18 1.8.11.55-.08 1.72-.69 1.96-1.35.24-.67.24-1.24.17-1.35-.07-.11-.26-.18-.55-.32Z" />
            </svg>
          )}
          {!settings && !settingsError
            ? 'CARREGANDO PAGAMENTO...'
            : isCheckingDelivery || isCheckingPromotion || Boolean(draftToResume && user)
            ? 'ATUALIZANDO PEDIDO...'
            : isLoading
            ? 'PROCESSANDO...'
            : pagamento === 'Pix'
              ? 'IR PARA PAGAMENTO PIX'
              : 'IR PARA PAGAMENTO SEGURO'}
        </button>
      </div>
      </div>
      </div>
      )}
    </main>
  );
}
