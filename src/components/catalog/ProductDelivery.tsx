'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, MapPin, Truck } from 'lucide-react';
import type { DeliveryZone } from '@/types/database';
import { fetchDeliveryQuote } from '@/lib/database/delivery';
import { calculateShippingFee, formatZipCode, normalizeZipCode, PICKUP_SCHEDULE_NOTICE } from '@/lib/delivery/rules';
import { PICKUP_DISCOUNT_PERCENT } from '@/lib/payments/checkoutSettings';
import { formatMoney } from './WinePrice';

const zipKey = 'allvino_delivery_zip';

export function ProductDelivery({ subtotal, pickupDiscountEnabled }: { subtotal: number; pickupDiscountEnabled: boolean }) {
  const [zip, setZip] = useState('');
  const [requested, setRequested] = useState('');
  const [zone, setZone] = useState<DeliveryZone | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const saved = normalizeZipCode(sessionStorage.getItem(zipKey) || '');
      if (saved.length === 8) {
        setZip(formatZipCode(saved));
        setRequested(saved);
      }
    } catch { /* Storage is optional. */ }
  }, []);

  // The zone depends on the CEP. Recalculate its fee locally as the basket changes.
  useEffect(() => {
    if (!requested) return;
    let active = true;
    setBusy(true);
    async function lookup() {
      try {
        const result = await fetchDeliveryQuote(requested, subtotal);
        if (!active) return;
        if (result.error) throw result.error;
        setZone(result.zone);
        if (!result.zone) setMessage('Ainda não entregamos neste CEP.');
        else {
          try { sessionStorage.setItem(zipKey, requested); } catch { /* Storage is optional. */ }
        }
      } catch {
        if (active) setMessage('Não foi possível calcular o frete agora. Tente novamente.');
      } finally {
        if (active) {
          setBusy(false);
          setRequested('');
        }
      }
    }
    void lookup();
    return () => { active = false; };
  }, [requested]);

  const fee = zone && calculateShippingFee(zone, subtotal);
  const remaining = zone?.free_shipping_min_subtotal ? zone.free_shipping_min_subtotal - subtotal : 0;
  const summaryClass = 'flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden';
  return (
    <div className="divide-y divide-stone-200 border-y border-stone-200 text-stone-800">
      <details className="group">
        <summary className={summaryClass}>
          <Truck size={19} aria-hidden="true" className="shrink-0" />
          <span aria-live="polite">
            {zone && fee !== null
              ? <>{fee === 0 ? 'Frete grátis' : 'Frete de ' + formatMoney(fee)} em até {zone.estimate_days} {zone.estimate_days === 1 ? 'dia' : 'dias'}<span className="block text-xs font-normal text-stone-600">CEP {zip} · Pedido de {formatMoney(subtotal)}</span></>
              : 'Calcular frete e prazo'}
          </span>
          <ChevronDown size={17} className="ml-auto shrink-0 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <form className="flex gap-2 pb-3" onSubmit={event => {
          event.preventDefault();
          const value = normalizeZipCode(zip);
          if (value.length !== 8) return setMessage('Informe um CEP com 8 dígitos.');
          setMessage('');
          setRequested(value);
        }}>
          <input type="text" aria-label="CEP" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 text-base" value={zip}
            onChange={event => {
              setRequested('');
              setBusy(false);
              setZone(null);
              setMessage('');
              setZip(formatZipCode(event.target.value));
              try { sessionStorage.removeItem(zipKey); } catch { /* Storage is optional. */ }
            }} />
          <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-stone-900 px-4 text-sm font-bold text-white">{busy ? 'Calculando…' : 'Calcular'}</button>
        </form>
        <div role="status" className="text-sm text-stone-600">
          {message && <p className="pb-3">{message}</p>}
          {zone && fee && remaining > 0 ? <p className="pb-3">Faltam {formatMoney(remaining)} para o frete grátis neste CEP.</p> : null}
        </div>
      </details>
      <details className="group">
        <summary className={summaryClass}>
          <MapPin size={19} className="shrink-0" aria-hidden="true" />
          <span>Retirar em Vila Velha{pickupDiscountEnabled && <span className="text-[#84192b]"> · {PICKUP_DISCOUNT_PERCENT}% de desconto</span>}</span>
          <ChevronDown size={17} className="ml-auto shrink-0 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-2 pb-4 text-sm leading-6 text-stone-600">
          <address className="not-italic">Rua Goiânia, 339 – Itapuã, Vila Velha – ES, 29101-780</address>
          <p>Para compras até as 19h30. {PICKUP_SCHEDULE_NOTICE}</p>
        </div>
      </details>
    </div>
  );
}
