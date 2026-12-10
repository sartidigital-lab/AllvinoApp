import { useEffect, useState } from 'react';
import { CHECKOUT_SETTINGS_URL, checkoutSettingsSchema, type CheckoutSettings } from '@/lib/payments/checkoutSettings';

export function useCheckoutSettings(enabled = true) {
  const [settings, setSettings] = useState<CheckoutSettings | null>(null);
  const [error, setError] = useState(false);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(CHECKOUT_SETTINGS_URL, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Checkout settings unavailable.');
        const result = checkoutSettingsSchema.parse(await response.json());
        if (!controller.signal.aborted) {
          setSettings(result);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSettings(null);
          setError(true);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [enabled, request]);

  return {
    settings, error, setSettings,
    reload() {
      setError(false);
      setRequest((value) => value + 1);
    },
  };
}
