import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WineDetailPage from '@/app/catalogo/[id]/page';
import { CartProvider, useCart } from '@/context/CartContext';
import { COOKIE_CONSENT_COOKIE_NAME, createCookieConsent, saveCookieConsent } from '@/lib/privacy/cookieConsent';
import type { Wine } from '@/types/database';

const fixture = vi.hoisted(() => ({
  product: {} as Wine,
  others: [] as Wine[],
  settings: { creditCardEnabled: true, maxCardInstallments: 4, pickupDiscountEnabled: true },
  quote: vi.fn(),
  trackView: vi.fn(),
}));

vi.mock('@/hooks/useCheckoutSettings', () => ({ useCheckoutSettings: () => ({ settings: fixture.settings }) }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: fixture.product.id }) }));
vi.mock('@/hooks/useWines', () => ({
  useWine: () => ({ wine: fixture.product, isLoading: false }),
  useWines: () => ({ wines: fixture.others }),
}));
vi.mock('@/lib/database/wines', () => ({ fetchWinesFromSupabase: async () => [] }));
vi.mock('@/lib/database/delivery', () => ({ fetchDeliveryQuote: fixture.quote }));
vi.mock('@/context/FavoritesContext', () => ({ useFavorites: () => ({ isFavorite: () => false, toggleFavorite: vi.fn() }) }));
vi.mock('@/context/RecentlyViewedContext', () => ({ useRecentlyViewed: () => ({ trackView: fixture.trackView }) }));
vi.mock('@/context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

function Basket() {
  const { cart, isCartOpen, addToCart } = useCart();
  return (
    <>
      <span data-testid="basket">{isCartOpen ? 'aberto' : 'fechado'} {cart[0]?.quantity ?? 0}</span>
      <button onClick={() => addToCart(fixture.product, 2)}>Adicionar duas</button>
    </>
  );
}

async function display() {
  await act(async () => { render(<CartProvider><WineDetailPage /><Basket /></CartProvider>); });
}

beforeEach(() => {
  fixture.product = {
    id: '123e4567-e89b-12d3-a456-426614174000', name: 'Arkos Branco', description: null,
    price: 52.43, base_price: 69.9, discount_percent: 25, promotion_id: null, promotion_title: null,
    promotion_slug: null, image_url: null, type: 'Branco', region: 'Vinho Verde', grape: null,
    category: 'Portugal', stock: 3, product_code: null, published: true, created_at: '2026-01-01',
  };
  localStorage.clear();
  sessionStorage.clear();
  fixture.others = [];
  fixture.settings = { creditCardEnabled: true, maxCardInstallments: 4, pickupDiscountEnabled: true };
  window.dataLayer = [];
  saveCookieConsent(createCookieConsent({ analytics: true }));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({
    summary: { reviewCount: 2, averageRating: 4.5 }, reviews: [], viewer: { isAuthenticated: false, canReview: false },
  }) })));
});

afterEach(() => {
  window.dataLayer = undefined;
  document.cookie = COOKIE_CONSENT_COOKIE_NAME + '=; Path=/; Max-Age=0';
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function additions() {
  return (window.dataLayer ?? []).filter(entry => (entry as { event?: string }).event === 'add_to_cart_ecommerce');
}

describe('Página do produto', () => {
  it('respeita a desativação do cartão e do desconto de retirada', async () => {
    fixture.settings.creditCardEnabled = false;
    fixture.settings.pickupDiscountEnabled = false;
    await display();
    expect(screen.queryByText(/sem juros no cartão/)).toBeNull();
    expect(screen.getByText('Retirar em Vila Velha')).not.toHaveTextContent('5%');
  });

  it('apresenta o preço Pix, as avaliações e adiciona duas garrafas em um único evento', async () => {
    await display();
    expect(screen.getByText(/49,81 no Pix/)).toBeVisible();
    expect(screen.getByRole('link', { name: /4,5 · 2 avaliações/ })).toHaveAttribute('href', '#avaliacoes');
    expect(screen.getAllByRole('button', { name: 'Adicionar ao carrinho' })).toHaveLength(1);
    fireEvent.click(screen.getByLabelText('Aumentar quantidade'));
    fireEvent.click(screen.getByRole('button', { name: /Adicionar · .*104,86/ }));
    expect(screen.getByTestId('basket')).toHaveTextContent('aberto 2');
    expect(screen.getByLabelText('Aumentar quantidade')).toBeDisabled();
    expect(screen.getByText(/4x sem juros no cartão/)).toBeVisible();
    expect(additions()).toEqual([expect.objectContaining({
      ecommerce: expect.objectContaining({ value: 104.86, items: [expect.objectContaining({ quantity: 2 })] }),
    })]);
    expect(window.dataLayer).toContainEqual(expect.objectContaining({ event: 'product_view', product_id: fixture.product.id }));
    expect(window.dataLayer).toContainEqual(expect.objectContaining({ event: 'add_to_cart', quantity: 2 }));
  });

  it('limita ao estoque restante e não conta tentativas de compra sem estoque', async () => {
    await display();
    const add = screen.getByText('Adicionar duas');
    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.click(add);
    expect(screen.getByTestId('basket')).toHaveTextContent('fechado 3');
    expect(screen.getByText('Ver carrinho')).toBeVisible();
    expect(additions()).toHaveLength(2);
    expect(additions()[1]).toMatchObject({ ecommerce: { value: 52.43 } });
  });

  it('preserva preços por garrafa em kits e bloqueia produtos indisponíveis', async () => {
    fixture.product = { ...fixture.product, stock: 0, kit_item_count: 2, price: 100, discount_percent: null };
    await display();
    expect(screen.getByText(/50,00 por garrafa/)).toBeVisible();
    expect(screen.getByText(/47,50 por garrafa no Pix/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Indisponível' })).toBeDisabled();
    fireEvent.click(screen.getByText('Adicionar duas'));
    expect(additions()).toHaveLength(0);
  });

  it('recalcula o frete com o carrinho e a seleção sem nova consulta de CEP', async () => {
    fixture.product.stock = 5;
    fixture.quote.mockResolvedValue({ zone: { fee: 12, estimate_days: 1, free_shipping_min_subtotal: 180 }, error: null });
    await display();
    fireEvent.click(screen.getByText('Adicionar duas'));
    fireEvent.click(screen.getByText('Calcular frete e prazo'));
    const cep = screen.getByLabelText('CEP');
    fireEvent.change(cep, { target: { value: '29101780' } });
    fireEvent.click(screen.getByRole('button', { name: 'Calcular' }));
    await waitFor(() => expect(screen.getByText(/Frete de .*12,00 em até 1 dia/)).toBeVisible());
    expect(fixture.quote).toHaveBeenCalledWith('29101780', 157.29);
    fireEvent.click(screen.getByLabelText('Aumentar quantidade'));
    expect(screen.getByText(/Frete grátis em até 1 dia/)).toBeVisible();
    expect(fixture.quote).toHaveBeenCalledTimes(1);
    fireEvent.change(cep, { target: { value: '123' } });
    expect(screen.queryByText(/Frete grátis em até/)).toBeNull();
  });

  it('evita recomendar produtos esgotados ou com coincidências apenas em campos vazios', async () => {
    fixture.others = [
      { ...fixture.product, id: 'outra', name: 'Outra região', region: null, type: null, category: null },
      { ...fixture.product, id: 'esgotado', name: 'Esgotado', stock: 0 },
      { ...fixture.product, id: 'similar', name: 'Outro branco' },
    ];
    await display();
    expect(screen.getByText('Outro branco')).toBeVisible();
    expect(screen.queryByText('Esgotado')).toBeNull();
    expect(screen.queryByText('Outra região')).toBeNull();
  });
});
