import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WineGuide } from '@/components/catalog/WineGuide';
import { ProductPhoto } from '@/components/catalog/ProductPhoto';
import { WineProfileEditor } from '@/components/admin/WineProfileEditor';
import { recommendedWines, wineProfileSchema } from '@/lib/catalog/wineProfile';
import type { Wine } from '@/types/database';

vi.mock('@/context/FavoritesContext', () => ({ useFavorites: () => ({ isFavorite: () => false, toggleFavorite: vi.fn() }) }));
vi.mock('@/context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/ui', () => ({ ProductImage: ({ alt }: {alt: string}) => <span>{alt}</span> }));

const wine = {
  id: '123e4567-e89b-12d3-a456-426614174000', name: 'Teste', image_url: '/capa.webp',
  type: 'Branco', grape: 'Arinto, Loureiro', region: 'Vinho Verde', category: 'Portugal',
  price: 60, stock: 3, published: true,
} as Wine;
const photo = { path: wine.id + '.webp', alt: 'Contrarrótulo' };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Curadoria', () => {
  it('apresenta os dados originais sem criar notas ou pratos ausentes', () => {
    render(<WineGuide wine={wine} />);
    expect(screen.getByText('Arinto, Loureiro')).toBeVisible();
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.queryByText('O que servir com este vinho')).toBeNull();
  });

  it('mostra cada escala e unidade cadastrada', () => {
    const profile = wineProfileSchema.parse({ body: 2, acidity: 4, volume: '750', alcohol: '11,5', pairings: [{ name: 'Risoto' }] });
    render(<WineGuide profile={profile} wine={wine} />);
    expect(screen.getAllByRole('meter')).toHaveLength(2);
    expect(screen.getByRole('meter', { name: 'Acidez' })).toHaveAttribute('aria-valuenow', '4');
    expect(screen.getByText('750 ml')).toBeVisible();
    expect(screen.getByText('11,5%')).toBeVisible();
    expect(screen.getByText('Risoto')).toBeVisible();
  });

  it('rejeita escalas inválidas, links externos e mídia sem descrição', () => {
    for (const value of [{ acidity: 0 }, { sweetness: 6 }, { volume: '0' }, { alcohol: '123' },
      { gallery: [{ ...photo, path: 'https://example.org/photo.webp' }] }, { gallery: [{ ...photo, alt: '' }] },
      { pairings: [{ name: '  ' }] }, { gallery: Array(5).fill(photo) }]) {
      expect(wineProfileSchema.safeParse(value).success).toBe(false);
    }
  });

  it('alterna a galeria sem remover a compra ou os favoritos', () => {
    render(<ProductPhoto wine={wine} gallery={[photo]} />);
    const choice = screen.getByRole('button', { name: /Ver foto 2/ });
    fireEvent.click(choice);
    expect(choice).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Adicionar aos favoritos' })).toBeVisible();
    expect(screen.getAllByText('Contrarrótulo').length).toBeGreaterThan(0);
  });

  it('reconhece cortes com uvas em comum e requer duas escalas para comparar o perfil', () => {
    const catalog = [{ ...wine, id: '1', region: null, grape: 'Arinto' }, { ...wine, id: '2', grape: 'Chardonnay' }];
    const info = { published: true, profile: wineProfileSchema.parse({ body: 1, sweetness: 2 }), scores: { '2': { body: 1 } } };
    expect(recommendedWines(wine, catalog, info)[0].reason).toBe('Também com Arinto');
    const scores = { '2': { body: 1, sweetness: 2 } };
    expect(recommendedWines(wine, catalog, { ...info, scores })[0].reason).toBe('Perfil sensorial parecido');
  });

  it('abre, edita e publica a ficha do produto escolhido', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ profile: {}, published: false }) });
    vi.stubGlobal('fetch', request);
    const saved = vi.fn();
    await act(async () => { render(<WineProfileEditor wine={wine} close={vi.fn()} saved={saved} />); });
    fireEvent.change(screen.getByLabelText('Produtor'), { target: { value: 'Quinta de teste' } });
    fireEvent.click(screen.getByText('Adicionar prato'));
    fireEvent.change(screen.getByLabelText('Prato 1'), { target: { value: 'Risoto' } });
    fireEvent.click(screen.getByLabelText('Exibir ficha na loja'));
    fireEvent.click(screen.getByText('Salvar e publicar ficha'));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(true));
    expect(request.mock.calls[1][0]).toBe('/api/catalogo/' + wine.id + '/perfil');
    expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({
      published: true, profile: { producer: 'Quinta de teste', pairings: [{ name: 'Risoto' }] },
    });
  });
});
