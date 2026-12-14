'use client';

import Image from 'next/image';
import { Bell, Download, ShieldCheck, Wine, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/Input';
import { FIRST_VISIT_STORAGE_KEY, readFirstVisitStep, reserveNotificationInvite, startVisit, type FirstVisitStep } from '@/lib/onboarding/firstVisit';
import { rememberContact } from '@/lib/onboarding/contactDraft';
import { preRegistrationSchema, type PreRegistration } from '@/lib/onboarding/preRegistration';
import { registerPushSubscription } from '@/lib/push/client';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const INSTALL_REMINDER_KEY = 'allvino:install-reminder:v1';
const REMINDER_DELAY = 7 * 24 * 60 * 60 * 1000;

function postponeInstallReminder() {
  try { window.localStorage.setItem(INSTALL_REMINDER_KEY, String(Date.now())); } catch { /* Continue without persistence. */ }
}

function canShowInstallReminder() {
  try {
    const dismissedAt = Number(window.localStorage.getItem(INSTALL_REMINDER_KEY));
    return !dismissedAt || Date.now() - dismissedAt >= REMINDER_DELAY;
  } catch { return false; }
}

function isInstalled() {
  return (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

function isMobileDevice() {
  return /android|iphone|ipod|ipad|mobile|iemobile|opera mini/i.test(navigator.userAgent);
}

const INSTALLED_KEY = 'allvino:installed:v1';

function saveStep(step: FirstVisitStep) {
  try {
    window.localStorage.setItem(FIRST_VISIT_STORAGE_KEY, step);
  } catch {
    // Private browsing may prevent persistence; the current visit can still continue.
  }
}

export function FirstVisitExperience() {
  const pathname = usePathname();
  const [reminderAllowed, setReminderAllowed] = useState(false);
  const [iosDevice, setIosDevice] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [step, setStep] = useState<FirstVisitStep>('done');
  const [deferInvites, setDeferInvites] = useState(false);
  const [ready, setReady] = useState(false);
  const [installAvailable, setInstallAvailable] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [contact, setContact] = useState<PreRegistration | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const inviteChecked = useRef(false);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [permissionMessage, setPermissionMessage] = useState('');
  const installPrompt = useRef<InstallPromptEvent | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const modalStep = pathname === '/checkout' && (step === 'install' || step === 'notifications') ? 'done' : step;
  const initialPathname = useRef(pathname);

  useEffect(() => {
    let removeServiceWorkerListener: (() => void) | undefined;
    if ('serviceWorker' in navigator && window.isSecureContext) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloadedAfterUpdate = false;
      const reloadAfterUpdate = () => {
        if (!hadController || reloadedAfterUpdate) return;
        reloadedAfterUpdate = true;
        window.location.reload();
      };

      navigator.serviceWorker.addEventListener('controllerchange', reloadAfterUpdate);
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((registration) => registration.update())
        .catch(() => undefined);

      removeServiceWorkerListener = () => navigator.serviceWorker.removeEventListener('controllerchange', reloadAfterUpdate);
    }

    setInstalled(isInstalled());
    let initialStep: FirstVisitStep = 'registration';
    try {
      initialStep = readFirstVisitStep(window.localStorage.getItem(FIRST_VISIT_STORAGE_KEY));
      if (window.localStorage.getItem(INSTALLED_KEY)) setInstalled(true);
    } catch { /* Keep the first-visit flow usable without local storage. */ }
    const firstProductVisit = startVisit(initialPathname.current, initialStep) === 'first-product';
    setDeferInvites(firstProductVisit);
    if (firstProductVisit && initialStep === 'registration') initialStep = 'age';
    if (firstProductVisit && initialStep === 'install') initialStep = 'done';
    setStep(initialStep);
    setReady(true);
    setReminderAllowed(canShowInstallReminder());
    setIosDevice(/iphone|ipod|ipad/i.test(navigator.userAgent));

    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      installPrompt.current = event as InstallPromptEvent;
      setInstallAvailable(true);
      setInstalled(false);
      try { window.localStorage.removeItem(INSTALLED_KEY); } catch { /* session only */ }
    };
    const onInstalled = () => {
      setReminderAllowed(false);
      postponeInstallReminder();
      installPrompt.current = null;
      setInstallAvailable(false);
      setInstalled(true);
      try { window.localStorage.setItem(INSTALLED_KEY, '1'); } catch { /* session only */ }
    };
    if (!isInstalled()) {
      window.addEventListener('beforeinstallprompt', onInstallPrompt);
      window.addEventListener('appinstalled', onInstalled);
    }
    return () => {
      removeServiceWorkerListener?.();
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!ready || modalStep === 'done') return;
    previousFocus.current = document.activeElement as HTMLElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled), a[href]')];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (document.activeElement === dialogRef.current || !dialogRef.current.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      previousFocus.current?.focus();
    };
  }, [ready, modalStep]);

  useEffect(() => {
    if (!ready || deferInvites || pathname === '/checkout' || !installed ||
        (step !== 'install' && step !== 'done') || inviteChecked.current) return;
    inviteChecked.current = true;
    saveStep('done');
    const canAsk = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window &&
      'Notification' in window && Notification.permission === 'default';
    setStep(canAsk && reserveNotificationInvite() ? 'notifications' : 'done');
  }, [ready, deferInvites, pathname, installed, step]);

  const goTo = (next: FirstVisitStep) => {
    setPermissionMessage('');
    setFormError('');
    saveStep(next);
    setStep(next);
  };

  const prepareContact = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = preRegistrationSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!parsed.success) {
      setFormError(parsed.error.issues[0].message);
      return;
    }
    setContact(parsed.data);
    // A reload before age confirmation should restart the form, without saving personal data locally.
    setFormError('');
    setStep('age');
  };

  const confirmAge = async () => {
    if (deferInvites) {
      saveStep('install');
      setStep('done');
      return;
    }
    if (contact) {
      setSaving(true);
      setFormError('');
      try {
        const response = await fetch('/api/pre-cadastro', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...contact, adultConfirmed: true }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error();
      } catch {
        setFormError('Não foi possível salvar seu pré-cadastro. Tente novamente ou continue sem cadastro.');
        return;
      } finally {
        setSaving(false);
      }
      rememberContact(contact);
      setContact(null);
    }
    goTo('install');
  };

  const requestInstall = async () => {
    const prompt = installPrompt.current;
    if (!prompt) return;
    postponeInstallReminder();
    setReminderAllowed(false);
    installPrompt.current = null;
    setInstallAvailable(false);
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted' && !inviteChecked.current) goTo('done');
    } catch {
      // Browser may no longer allow the prompt; manual instructions remain available.
    }
  };

  const requestNotifications = async () => {
    if (!('Notification' in window) || !window.isSecureContext) {
      goTo('done');
      return;
    }
    setNotificationBusy(true);
    setPermissionMessage('');
    try {
      const response = await fetch('/api/push/config', { cache: 'no-store' });
      const config = response.ok ? await response.json() as { available: boolean } : { available: false };
      if (!config.available) {
        setPermissionMessage('As notificações ainda não estão disponíveis. Você pode continuar sem elas.');
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission === 'granted') await registerPushSubscription();
      goTo('done');
    } catch {
      setPermissionMessage('Não foi possível ativar as notificações agora. Tente novamente mais tarde.');
    } finally {
      setNotificationBusy(false);
    }
  };

  if (!ready) return null;

  if (modalStep === 'done') {
    if (deferInvites || installed || !reminderAllowed || !isMobileDevice() || isInstalled() || (pathname !== '/' && pathname !== '/catalogo') || (!installAvailable && !iosDevice)) return null;
    const dismiss = () => { postponeInstallReminder(); setReminderAllowed(false); };
    return (
      <aside aria-label="Instalar aplicativo Allvino" className="fixed inset-x-3 bottom-24 z-40 mx-auto max-w-md rounded-brand-xl border border-brand-border bg-brand-surface p-4 shadow-brand-lg sm:hidden">
        <div className="flex items-start gap-3">
          <Image src="/icon-192.png" alt="" width={44} height={44} className="shrink-0 rounded-brand-lg" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-brand-ink">Allvino na sua tela inicial</p>
            <p className="mt-1 text-sm leading-5 text-brand-ink-light">Acesse seus vinhos e o catálogo com mais praticidade.</p>
            {showInstructions && <p className="mt-2 text-sm leading-5 text-brand-ink-light">Toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.</p>}
            <button type="button" onClick={() => { if (installAvailable) { void requestInstall(); } else { setShowInstructions(true); } }} className="mt-3 min-h-11 rounded-brand-lg bg-brand-primary px-4 text-sm font-bold text-white hover:bg-brand-primary-hover">{installAvailable ? 'Instalar aplicativo' : 'Como instalar'}</button>
          </div>
          <button type="button" onClick={dismiss} aria-label="Fechar convite para instalar" className="flex h-11 w-11 shrink-0 items-center justify-center text-brand-muted"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </aside>
    );
  }

  const isAgeStep = step === 'age' || step === 'underage';
  const title = step === 'registration' ? 'Faça seu pré-cadastro'
    : step === 'age' ? 'Você tem 18 anos ou mais?'
    : step === 'underage' ? 'Acesso restrito a maiores de 18 anos'
    : step === 'install' ? 'Leve a Allvino com você'
    : 'Deseja permitir notificações?';

  return (
    <div className="fixed inset-0 z-[800] flex items-center justify-center bg-brand-ink/75 p-4 backdrop-blur-sm">
      <div key={step} ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="first-visit-title" aria-describedby="first-visit-description" className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-brand-2xl border border-brand-border bg-brand-bg px-6 py-6 text-center shadow-brand-lg outline-none sm:px-9">
        {step === 'registration' ? (
          <Image src="/logo-allvino-header.png" alt="Allvino" width={132} height={40} className="mx-auto mb-5 h-auto w-32" />
        ) : <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
          {step === 'install' ? <Image src="/icon-192.png" alt="" width={48} height={48} className="rounded-brand-lg" />
            : step === 'notifications' ? <Bell className="h-8 w-8" aria-hidden="true" />
            : <Wine className="h-8 w-8" aria-hidden="true" />}
        </div>}
        <p className="mb-3 text-[10px] font-extrabold uppercase tracking-[0.3em] text-brand-primary">
          {isAgeStep ? 'Verificação de idade' : 'Boas-vindas à Allvino'}
        </p>
        <h2 id="first-visit-title" className="font-serif text-2xl font-bold leading-snug text-brand-ink sm:text-3xl">{title}</h2>
        {step !== 'registration' && <div className="mx-auto my-5 h-px w-16 bg-brand-primary/50" aria-hidden="true" />}

        {step === 'registration' && <>
          <p id="first-visit-description" className="mt-2 text-sm leading-5 text-brand-ink-light">Salvamos seu contato após a confirmação de idade. Você completa o cadastro com CPF e endereço na primeira compra.</p>
          <form onSubmit={prepareContact} className="mt-5 space-y-3 text-left">
            <Input id="visitor-name" label="Nome" name="name" required minLength={2} maxLength={120} autoComplete="name" placeholder="Seu nome" className="text-base" />
            <Input id="visitor-email" label="E-mail" name="email" type="email" required maxLength={255} autoComplete="email" placeholder="voce@exemplo.com" className="text-base" />
            <Input id="visitor-whatsapp" label="WhatsApp" name="whatsapp" type="tel" required maxLength={30} autoComplete="tel" placeholder="(00) 00000-0000" className="text-base" />
            {formError && <p role="alert" className="text-sm text-brand-primary">{formError}</p>}
            <button type="submit" className="mt-2 min-h-12 w-full rounded-brand-lg bg-brand-primary font-bold text-white hover:bg-brand-primary-hover">Continuar</button>
          </form>
          <button type="button" onClick={() => goTo('age')} className="mt-2 min-h-11 w-full text-sm font-bold text-brand-ink-light">Continuar sem cadastro</button>
        </>}

        {step === 'age' && <>
          <p id="first-visit-description" className="text-sm leading-6 text-brand-ink-light">A Allvino comercializa bebidas alcoólicas. Confirme sua idade para continuar navegando.</p>
          <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button type="button" disabled={saving} onClick={() => { setContact(null); goTo('underage'); }} className="min-h-12 rounded-brand-lg border border-brand-primary/30 bg-brand-surface px-3 text-sm font-bold text-brand-ink">Sou menor de 18</button>
            <button type="button" disabled={saving} onClick={confirmAge} className="min-h-12 rounded-brand-lg bg-brand-primary px-3 text-sm font-bold text-white shadow-brand-sm hover:bg-brand-primary-hover">{saving ? 'Salvando...' : 'Tenho 18 anos ou mais'}</button>
          </div>
          {formError && <>
            <p role="alert" className="mt-4 text-sm text-brand-primary">{formError}</p>
            <button type="button" onClick={() => { setContact(null); goTo('install'); }} className="min-h-11 text-sm font-bold text-brand-ink-light">Continuar sem cadastro</button>
          </>}
          <p className="mt-7 text-xs leading-5 text-brand-muted">Beba com moderação. Venda proibida para menores de 18 anos.</p>
        </>}

        {step === 'underage' && <>
          <p id="first-visit-description" className="text-sm leading-6 text-brand-ink-light">A venda de bebidas alcoólicas é proibida para menores de 18 anos. Você não pode continuar no catálogo.</p>
          <button type="button" onClick={() => goTo('age')} className="mt-7 min-h-12 w-full rounded-brand-lg border border-brand-primary/30 bg-brand-surface px-4 font-bold text-brand-primary">Corrigir resposta</button>
        </>}

        {step === 'install' && <>
          <p id="first-visit-description" className="text-sm leading-6 text-brand-ink-light">Instale o aplicativo Allvino para acessar o catálogo diretamente da tela inicial do seu dispositivo.</p>
          {installAvailable ? (
            <button type="button" onClick={requestInstall} className="mt-7 flex min-h-12 w-full items-center justify-center gap-2 rounded-brand-lg bg-brand-primary px-4 font-bold text-white hover:bg-brand-primary-hover"><Download className="h-5 w-5" aria-hidden="true" />Baixar aplicativo</button>
          ) : (
            <p className="mt-6 rounded-brand-lg border border-brand-border bg-brand-surface-elevated p-4 text-left text-xs leading-5 text-brand-ink-light">Se o navegador não oferecer a instalação automática, abra o menu do navegador e escolha <strong>Instalar aplicativo</strong> ou, no Safari do iPhone, <strong>Compartilhar → Adicionar à Tela de Início</strong>.</p>
          )}
          <button type="button" onClick={() => { postponeInstallReminder(); setReminderAllowed(false); goTo('done'); }} className="mt-4 min-h-11 w-full text-sm font-bold text-brand-muted">Continuar sem instalar</button>
        </>}

        {step === 'notifications' && <>
          <p id="first-visit-description" className="text-sm leading-6 text-brand-ink-light">Você pode autorizar notificações da Allvino. O dispositivo será inscrito quando você entrar na sua conta, e poderá receber avisos enviados pela nossa equipe.</p>
          <p className="mt-4 text-xs leading-5 text-brand-muted">O navegador controla a permissão. No iPhone, ela pode exigir que o aplicativo esteja instalado na tela inicial.</p>
          {permissionMessage && <p role="status" className="mt-4 text-xs font-bold text-brand-primary">{permissionMessage}</p>}
          <button type="button" onClick={requestNotifications} disabled={notificationBusy} className="mt-7 flex min-h-12 w-full items-center justify-center gap-2 rounded-brand-lg bg-brand-primary px-4 font-bold text-white hover:bg-brand-primary-hover disabled:opacity-60"><ShieldCheck className="h-5 w-5" aria-hidden="true" />{notificationBusy ? 'Ativando...' : 'Permitir notificações'}</button>
          <button type="button" disabled={notificationBusy} onClick={() => goTo('done')} className="mt-3 min-h-11 w-full text-sm font-bold text-brand-muted">Agora não</button>
        </>}
      </div>
    </div>
  );
}
