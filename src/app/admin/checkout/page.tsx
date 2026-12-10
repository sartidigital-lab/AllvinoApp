'use client';

import { useState, type FormEvent } from 'react';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { CHECKOUT_SETTINGS_URL, PICKUP_DISCOUNT_PERCENT, checkoutSettingsSchema } from '@/lib/payments/checkoutSettings';
import { MAX_CARD_INSTALLMENTS } from '@/lib/payments/terms';

export default function AdminCheckoutPage() {
  const { settings, setSettings, error, reload } = useCheckoutSettings();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saving) return;

    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      const response = await fetch(CHECKOUT_SETTINGS_URL, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      setSettings(checkoutSettingsSchema.parse(payload));
      setSaved(true);
    } catch {
      setSaveError('Não foi possível salvar as configurações. Tente novamente.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="font-serif text-3xl font-bold text-stone-950 sm:text-4xl">Configurações do checkout</h1>
      {error ? (
        <div className="admin-surface space-y-3 p-5">
          <p role="alert">Não foi possível carregar as configurações do checkout.</p>
          <button type="button" onClick={reload} className="admin-button bg-black px-4 text-white">Tentar novamente</button>
        </div>
      ) : settings ? (
        <form onSubmit={save} onChange={() => setSaved(false)} className="space-y-4">
          <fieldset disabled={saving} className="admin-surface space-y-4 p-5 sm:p-6">
            <legend className="px-1 font-bold text-stone-900">Cartão de crédito</legend>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-stone-800">
              <input
                type="checkbox"
                className="h-5 w-5 accent-stone-900"
                checked={settings.creditCardEnabled}
                onChange={(event) => setSettings({ ...settings, creditCardEnabled: event.target.checked })}
              />
              Oferecer cartão de crédito no checkout
            </label>
            <label className="block space-y-2 text-sm font-semibold text-stone-800">
              <span>Máximo de parcelas sem juros</span>
              <select
                value={settings.maxCardInstallments}
                disabled={!settings.creditCardEnabled}
                onChange={(event) => setSettings({ ...settings, maxCardInstallments: Number(event.target.value) })}
                className="block min-h-11 w-full max-w-xs rounded-xl border border-stone-200 bg-white px-3 disabled:opacity-50"
              >
                {Array.from({ length: MAX_CARD_INSTALLMENTS }, (_, index) => index + 1).map((count) => (
                  <option key={count} value={count}>{count}x sem juros</option>
                ))}
              </select>
            </label>
          </fieldset>
          <fieldset disabled={saving} className="admin-surface p-5 sm:p-6">
            <legend className="px-1 font-bold text-stone-900">Retirada na loja</legend>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-stone-800">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-stone-900"
                checked={settings.pickupDiscountEnabled}
                onChange={(event) => setSettings({ ...settings, pickupDiscountEnabled: event.target.checked })}
              />
              Aplicar {PICKUP_DISCOUNT_PERCENT}% de desconto na retirada
            </label>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className="admin-button bg-black px-5 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-50">
              {saving ? 'Salvando…' : 'Salvar configurações'}
            </button>
            {saved && <p role="status" className="text-sm font-semibold text-emerald-800">Configurações salvas.</p>}
          </div>
          {saveError && <p role="alert" className="text-sm font-semibold text-red-800">{saveError}</p>}
        </form>
      ) : (
        <p role="status" className="text-sm text-stone-600">Carregando configurações…</p>
      )}
    </div>
  );
}
