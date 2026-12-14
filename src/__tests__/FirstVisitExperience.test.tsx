import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstVisitExperience } from '@/components/onboarding/FirstVisitExperience';
import { FIRST_VISIT_STORAGE_KEY, readFirstVisitStep } from '@/lib/onboarding/firstVisit';

vi.mock('@/lib/push/client', () => ({ registerPushSubscription: vi.fn().mockResolvedValue('login-required') }));

const navigation = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const requestPermission = vi.fn().mockResolvedValue('granted');
const originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');

function fillContact(phone = '+55 (27) 99999-9999') {
  fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Ana' } });
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'Ana@example.org' } });
  fireEvent.change(screen.getByLabelText('WhatsApp'), { target: { value: phone } });
  click('Continuar');
}

function installedVisit() {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  return render(<FirstVisitExperience />);
}

describe('first visit flow', () => {
  beforeEach(() => {
    navigation.pathname = '/';
    window.localStorage.clear();
    Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 14; Mobile)' });
    sessionStorage.clear();
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'default', requestPermission });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ available: true }) }));
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: Object.assign(new EventTarget(), {
      register: async () => ({ update: vi.fn() }),
    }) });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0' });
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker);
    else Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('validates contact details, sends them only after confirming age and keeps them out of persistent storage', async () => {
    render(<FirstVisitExperience />);
    expect(screen.getByRole('heading', { name: 'Faça seu pré-cadastro' })).toBeInTheDocument();
    fillContact('123');
    expect(screen.getByRole('alert')).toHaveTextContent('DDD');
    fillContact();
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(localStorage)).not.toContain('example.org');
    click('Tenho 18 anos ou mais');
    expect(await screen.findByText('Leve a Allvino com você')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/pre-cadastro', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ name: 'Ana', email: 'ana@example.org', whatsapp: '27999999999', adultConfirmed: true }),
    }));
    expect(JSON.stringify(localStorage)).not.toContain('example.org');
  });

  it('persists denial and discards contact details even if the visitor corrects the answer', () => {
    render(<FirstVisitExperience />);
    fillContact();
    click('Sou menor de 18');
    expect(localStorage.getItem(FIRST_VISIT_STORAGE_KEY)).toBe('underage');
    click('Corrigir resposta');
    click('Tenho 18 anos ou mais');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('allows continuing after a failed save', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    render(<FirstVisitExperience />);
    fillContact();
    click('Tenho 18 anos ou mais');
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar');
    click('Continuar sem cadastro');
    expect(screen.getByText('Leve a Allvino com você')).toBeInTheDocument();
  });

  it('never prompts for notifications after skipping installation', () => {
    const view = render(<FirstVisitExperience />);
    click('Continuar sem cadastro');
    click('Tenho 18 anos ou mais');
    click('Continuar sem instalar');
    expect(screen.queryByRole('dialog')).toBeNull();
    view.unmount();
    render(<FirstVisitExperience />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['accepted', 'dismissed'])('waits for actual installation after %s', async outcome => {
    localStorage.setItem(FIRST_VISIT_STORAGE_KEY, 'install');
    render(<FirstVisitExperience />);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event('beforeinstallprompt'), { prompt, userChoice: Promise.resolve({ outcome }) });
    act(() => { window.dispatchEvent(event); });
    expect(prompt).not.toHaveBeenCalled();
    await act(async () => { click('Baixar aplicativo'); });
    expect(prompt).toHaveBeenCalledOnce();
    expect(screen.queryByText('Permitir notificações')).toBeNull();
    if (outcome === 'dismissed') return;
    act(() => { window.dispatchEvent(new Event('appinstalled')); });
    expect(requestPermission).not.toHaveBeenCalled();
    click('Permitir notificações');
    await waitFor(() => expect(requestPermission).toHaveBeenCalledOnce());
  });

  it('limits invitations to two distinct visits in a rolling 20-day window', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    localStorage.setItem(FIRST_VISIT_STORAGE_KEY, 'done');
    const start = Date.now();
    for (const day of [0, 3, 4, 19, 20, 21, 23]) {
      vi.setSystemTime(start + day * 86400000);
      const view = installedVisit();
      if ([0, 3, 20, 23].includes(day)) click('Agora não');
      expect(screen.queryByRole('dialog')).toBeNull();
      view.unmount();
    }
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it.each(['denied', 'granted'])('does not prompt when permission is %s', permission => {
    vi.stubGlobal('Notification', { permission, requestPermission });
    localStorage.setItem(FIRST_VISIT_STORAGE_KEY, 'done');
    installedVisit();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('preserves previous progress and starts new visitors at registration', () => {
    expect(readFirstVisitStep(null)).toBe('registration');
    expect(readFirstVisitStep('unknown')).toBe('registration');
    expect(readFirstVisitStep('location')).toBe('install');
    expect(readFirstVisitStep('age')).toBe('age');
    expect(readFirstVisitStep('notifications')).toBe('done');
    expect(readFirstVisitStep('underage')).toBe('underage');
  });
  it('shows only the age gate on a direct product visit, even after a reload in the same tab', () => {
    navigation.pathname = '/catalogo/malbec-123';
    const firstVisit = render(<FirstVisitExperience />);
    expect(screen.getByRole('heading', { name: 'Você tem 18 anos ou mais?' })).toBeInTheDocument();
    expect(screen.queryByText('Faça seu pré-cadastro')).toBeNull();
    click('Tenho 18 anos ou mais');
    expect(screen.queryByRole('dialog')).toBeNull();
    firstVisit.unmount();

    navigation.pathname = '/catalogo';
    const sameVisit = installedVisit();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Instalar aplicativo Allvino' })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    sameVisit.unmount();

    sessionStorage.clear();
    installedVisit();
    expect(screen.getByText('Deseja permitir notificações?')).toBeInTheDocument();
  });

  it('offers installation in a new session without interrupting checkout', () => {
    navigation.pathname = '/catalogo/malbec-123';
    const firstVisit = render(<FirstVisitExperience />);
    click('Tenho 18 anos ou mais');
    firstVisit.unmount();
    sessionStorage.clear();

    navigation.pathname = '/checkout';
    const secondVisit = render(<FirstVisitExperience />);
    expect(screen.queryByRole('dialog')).toBeNull();
    navigation.pathname = '/catalogo';
    secondVisit.rerender(<FirstVisitExperience />);
    expect(screen.getByText('Leve a Allvino com você')).toBeInTheDocument();
  });

  it('keeps the usual onboarding when the product was reached from the storefront', () => {
    const visit = render(<FirstVisitExperience />);
    navigation.pathname = '/catalogo/malbec-123';
    visit.rerender(<FirstVisitExperience />);
    expect(screen.getByText('Faça seu pré-cadastro')).toBeInTheDocument();
  });

  it('offers the native installation prompt to returning visitors and remembers a dismissal', async () => {
    window.localStorage.setItem(FIRST_VISIT_STORAGE_KEY, 'done');
    const prompt = vi.fn().mockResolvedValue(undefined);
    render(<FirstVisitExperience />);
    expect(screen.queryByRole('complementary', { name: 'Instalar aplicativo Allvino' })).not.toBeInTheDocument();
    await act(async () => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), {
      preventDefault: vi.fn(), prompt, userChoice: Promise.resolve({ outcome: 'dismissed' }),
    })));
    expect(screen.getByRole('button', { name: 'Instalar aplicativo' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar convite para instalar' }));
    expect(screen.queryByRole('complementary', { name: 'Instalar aplicativo Allvino' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem('allvino:install-reminder:v1')).toBeTruthy();
    expect(prompt).not.toHaveBeenCalled();
  });

  it('provides manual installation instructions on iPhone', async () => {
    window.localStorage.setItem(FIRST_VISIT_STORAGE_KEY, 'done');
    Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
    render(<FirstVisitExperience />);
    fireEvent.click(await screen.findByRole('button', { name: 'Como instalar' }));
    expect(screen.getByText(/Adicionar à Tela de Início/)).toBeInTheDocument();
  });

  it('does not interrupt checkout or an installed app with the invitation', async () => {
    window.localStorage.setItem(FIRST_VISIT_STORAGE_KEY, 'done');
    navigation.pathname = '/checkout';
    const { unmount } = render(<FirstVisitExperience />);
    await act(async () => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), {
      preventDefault: vi.fn(), prompt: vi.fn(), userChoice: Promise.resolve({ outcome: 'accepted' }),
    })));
    expect(screen.queryByRole('complementary', { name: 'Instalar aplicativo Allvino' })).not.toBeInTheDocument();
    unmount();
    navigation.pathname = '/';
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: 'iPhone' });
    render(<FirstVisitExperience />);
    expect(screen.queryByRole('complementary', { name: 'Instalar aplicativo Allvino' })).not.toBeInTheDocument();
  });
});
