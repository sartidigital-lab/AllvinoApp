'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { usePathname } from 'next/navigation';
import { AUTH_STATE_EVENT, announceAuthStateChange } from '@/lib/auth/browserSession';
import { formatCpf, formatPhone, getLocalToday } from '@/lib/auth/customerRegistration';

export function CompleteProfile() {
  const pathname = usePathname();
  const [needed, setNeeded] = useState(false);
  const [form, setForm] = useState({ name: '', cpf: '', phone: '', birthDate: '', address: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const check = () => fetch('/api/auth/session', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(data => {
      if (!active) return;
      setNeeded(data?.needsProfile === true);
      if (data?.needsProfile) setForm(current => ({ ...current, name: current.name || data.user?.name || '' }));
    }).catch(() => {});
    check();
    window.addEventListener(AUTH_STATE_EVENT, check);
    return () => { active = false; window.removeEventListener(AUTH_STATE_EVENT, check); };
  }, [pathname]);
  if (!needed || pathname?.startsWith('/admin')) return null;
  const update = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/auth/complete-profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const result = await response.json();
      if (!response.ok) { setError(result.error || 'Não foi possível salvar.'); return; }
      setNeeded(false); announceAuthStateChange();
    } catch { setError('Não foi possível salvar. Tente novamente.'); } finally { setBusy(false); }
  };
  return <div className="fixed inset-0 z-[500] flex items-center justify-center bg-black/60 p-4"><form onSubmit={submit} role="dialog" aria-modal="true" aria-label="Complete seu cadastro" className="max-h-[90dvh] w-full max-w-lg space-y-3 overflow-auto rounded-2xl bg-white p-6">
    <h2 className="text-xl font-bold">Complete seu cadastro</h2><p>Informe seus dados para continuar usando sua conta.</p>
    <label className="block">Nome completo<input className="block w-full rounded border p-2" required minLength={2} maxLength={120} value={form.name} onChange={e => update('name', e.target.value)} /></label>
    <label className="block">CPF<input className="block w-full rounded border p-2" required value={form.cpf} onChange={e => update('cpf', formatCpf(e.target.value))} /></label>
    <label className="block">Telefone / WhatsApp<input className="block w-full rounded border p-2" required value={form.phone} onChange={e => update('phone', formatPhone(e.target.value))} /></label>
    <label className="block">Data de nascimento<input className="block w-full rounded border p-2" required type="date" max={getLocalToday()} value={form.birthDate} onChange={e => update('birthDate', e.target.value)} /></label>
    <label className="block">Endereço completo, incluindo CEP<input className="block w-full rounded border p-2" required minLength={10} maxLength={250} value={form.address} onChange={e => update('address', e.target.value)} /></label>
    {error && <p role="alert">{error}</p>}<button disabled={busy} className="rounded bg-black px-4 py-2 text-white">Salvar cadastro</button>
    <button type="button" className="ml-4 underline" onClick={async () => { await fetch('/api/auth/logout', { method: 'POST' }); setNeeded(false); announceAuthStateChange(); }}>Sair</button>
  </form></div>;
}
