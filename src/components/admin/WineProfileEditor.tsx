'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ProductImage } from '@/components/ui';
import { factKeys, facts, photoUrl, senseKeys, senses, wineProfileSchema, type WineProfile } from '@/lib/catalog/wineProfile';
import type { Wine } from '@/types/database';

const field = 'mt-1.5 block min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base font-normal';
const link = 'min-h-11 text-sm font-bold text-[#84192b] underline underline-offset-4';
const heading = 'mb-3 font-serif text-xl font-bold';

export function WineProfileEditor({ wine, close, saved }: {
  wine: Wine; close: () => void; saved: (published: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [profile, setProfile] = useState<WineProfile | null>(null);
  const [published, setPublished] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [dirty, setDirty] = useState(false);
  const endpoint = '/api/catalogo/' + wine.id + '/perfil';

  useEffect(() => {
    const controller = new AbortController();
    const panel = dialog.current!;
    panel.showModal();
    fetch(endpoint + '?editor=1', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!controller.signal.aborted) {
          setProfile(wineProfileSchema.parse(result.profile));
          setPublished(result.published === true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Não foi possível abrir a ficha. Feche e tente novamente.');
      });
    return () => { controller.abort(); panel.close(); };
  }, [endpoint]);

  function dismiss() {
    if (!busy && (!dirty || window.confirm('Sair sem salvar as alterações desta ficha?'))) close();
  }

  function change(partial: Partial<WineProfile>) {
    setProfile(current => current && ({ ...current, ...partial }));
    setDirty(true);
    setError('');
  }

  async function upload(file: File, index?: number) {
    if (!profile || busy) return;
    if (file.size > 5 * 1024 * 1024) return setError('Envie uma foto de até 5 MB.');
    setBusy('Enviando foto…');
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('productName', wine.name);
      const response = await fetch('/api/admin/produtos/imagem', { method: 'POST', body });
      const { path } = await response.json();
      if (!response.ok || !path) throw new Error();
      if (index == null) change({ gallery: [...profile.gallery, { path, alt: '' }] });
      else change({ pairings: profile.pairings.map((dish, i) => i === index ? { ...dish, path } : dish) });
    } catch {
      setError('Não foi possível enviar a foto. Use PNG, JPEG ou WebP de até 5 MB.');
    } finally { setBusy(''); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!profile || busy) return;
    const result = wineProfileSchema.safeParse(profile);
    if (!result.success) return setError(result.error.issues[0].message);
    setBusy('Salvando…');
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: result.data, published }),
      });
      if (!response.ok) throw new Error();
      saved(published);
    } catch {
      setError('Não foi possível salvar. As alterações continuam abertas para tentar novamente.');
    } finally { setBusy(''); }
  }

  function photoInput(title: string, index?: number) {
    return (
      <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-stone-300 px-3 text-sm font-bold focus-within:ring-2">
        {title}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void upload(file, index);
        }} />
      </label>
    );
  }

  return (
    <dialog ref={dialog} aria-labelledby="profile-title" onCancel={event => { event.preventDefault(); dismiss(); }}
      className="m-auto max-h-[94dvh] w-[96vw] max-w-3xl overflow-y-auto rounded-xl bg-white text-stone-900 shadow-xl backdrop:bg-black/50">
      <form onSubmit={submit}>
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-stone-200 bg-white px-5 py-4">
          <div><p className="text-xs font-bold uppercase tracking-widest text-[#84192b]">Curadoria</p>
            <h2 id="profile-title" className="font-serif text-xl font-bold">{wine.name}</h2></div>
          <button type="button" onClick={dismiss} disabled={!!busy} aria-label="Fechar ficha" className="grid size-11 place-items-center"><X /></button>
        </header>
        {!profile && !error && <p role="status" className="p-6">Carregando ficha…</p>}
        {profile && (
          <fieldset disabled={!!busy} className="min-w-0 space-y-7 px-5 py-6 text-sm font-bold sm:px-7">
            <div>
              <label>Apresentação curta
                <textarea className={field} maxLength={180} rows={2} value={profile.introduction ?? ''} onChange={e => change({ introduction: e.target.value })} />
              </label>
              <p className="mt-1 font-normal text-stone-600">Aparece junto ao preço. A descrição original continua disponível no guia.</p>
            </div>
            <section>
              <h3 className={heading}>Perfil sensorial</h3>
              <div className="mb-4 grid gap-4 sm:grid-cols-2">
                {senseKeys.map(key => {
                  const [label, low, high] = senses[key];
                  return (
                    <label key={key}>{label}
                      <select className={field} value={profile[key] ?? ''} onChange={e => change({ [key]: Number(e.target.value) || undefined })}>
                        <option value="">Não exibir</option>
                        {[1,2,3,4,5].map(value => <option key={value} value={value}>{value} de 5 · {value === 1 ? low : value === 5 ? high : low + ' a ' + high}</option>)}
                      </select>
                    </label>
                  );
                })}
              </div>
              <label>Notas de degustação
                <textarea className={field} maxLength={600} rows={3} value={profile.tasting ?? ''} onChange={e => change({ tasting: e.target.value })} />
              </label>
            </section>
            <section>
              <h3 className={heading}>Ficha técnica</h3>
              <p className="mb-4 font-normal text-stone-600">Tipo, país, região e uvas vêm do cadastro. Deixe em branco o que não estiver confirmado.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {factKeys.map(key => (
                  <label key={key}>{facts[key]}
                    <input className={field} value={profile[key] ?? ''} maxLength={key === 'aging' ? 160 : key === 'producer' ? 100 : 30}
                      placeholder={key === 'vintage' ? 'Ano ou NV' : key === 'serving' ? 'Ex. 8 a 10' : undefined}
                      onChange={e => change({ [key]: e.target.value })} />
                  </label>
                ))}
              </div>
            </section>
            <section>
              <h3 className={heading}>Harmonizações</h3>
              {profile.pairings.map((dish, i) => {
                const edit = (patch: Partial<typeof dish>) => change({ pairings: profile.pairings.map((p, j) => i === j ? { ...p, ...patch } : p) });
                return (
                  <div className="mb-4 space-y-3 border-b border-stone-200 pb-4" key={i}>
                    <label className="block">Prato {i + 1}<input className={field} required maxLength={64} value={dish.name} onChange={e => edit({ name: e.target.value })} /></label>
                    <label className="block">Por que combina?<input className={field} maxLength={150} value={dish.note ?? ''} onChange={e => edit({ note: e.target.value })} /></label>
                    <div className="flex flex-wrap items-center gap-4">
                      {dish.path ? <>
                        <ProductImage src={photoUrl(dish.path)} alt={dish.name} width={72} height={54} className="h-14 w-20 rounded object-cover" />
                        <button type="button" className={link} onClick={() => edit({ path: undefined })}>Remover foto</button>
                      </> : photoInput('Foto do prato ' + (i + 1), i)}
                      <button type="button" className={link} onClick={() => change({ pairings: profile.pairings.filter((_, j) => j !== i) })}>Remover prato</button>
                    </div>
                  </div>
                );
              })}
              {profile.pairings.length < 4 && <button type="button" className={link} onClick={() => change({ pairings: [...profile.pairings, { name: '' }] })}>Adicionar prato</button>}
            </section>
            <section>
              <h3 className={heading}>Galeria</h3>
              <p className="mb-4 font-normal text-stone-600">A imagem principal permanece no cadastro do produto. Acrescente até quatro fotos de até 5 MB cada.</p>
              {profile.gallery.map((image, i) => (
                <div key={image.path} className="mb-4 flex flex-wrap items-center gap-3">
                  <ProductImage src={photoUrl(image.path)} alt={image.alt} width={64} height={80} className="h-20 w-16 rounded object-contain" />
                  <label className="min-w-36 flex-1">Descrição da foto {i+1}
                    <input required maxLength={100} value={image.alt} className={field} onChange={e => change({ gallery: profile.gallery.map((p, j) => i === j ? { ...p, alt: e.target.value } : p) })} />
                  </label>
                  <button type="button" className={link} onClick={() => change({ gallery: profile.gallery.filter((_, j) => i !== j) })}>Remover</button>
                </div>
              ))}
              {profile.gallery.length < 4 && photoInput('Adicionar foto à galeria')}
            </section>
          </fieldset>
        )}
        <footer className="sticky bottom-0 border-t border-stone-200 bg-white px-5 py-3">
          {error && <p role="alert" className="mb-2 text-sm text-red-800">{error}</p>}
          {profile && <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
              <input type="checkbox" disabled={!!busy} checked={published} onChange={e => { setPublished(e.target.checked); setDirty(true); }} />
              Exibir ficha na loja
            </label>
            <button type="submit" disabled={!!busy} className="min-h-11 rounded-lg bg-[#84192b] px-5 text-sm font-bold text-white disabled:opacity-60">{busy || (published ? 'Salvar e publicar ficha' : 'Salvar como rascunho')}</button>
          </div>}
        </footer>
      </form>
    </dialog>
  );
}
