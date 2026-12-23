import Image from 'next/image';

const SALES_WHATSAPP_NUMBER = '5527992770952';
const message = encodeURIComponent('Olá, Allvino! Gostaria de falar com a equipe.');

export function WhatsAppButton({ inline = false }: { inline?: boolean }) {
  return (
    <a
      href={`https://wa.me/${SALES_WHATSAPP_NUMBER}?text=${message}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar com a Allvino pelo WhatsApp (abre em nova aba)"
      className={inline
        ? 'inline-flex min-h-11 items-center gap-2 text-sm font-bold text-stone-700 hover:underline'
        : 'fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom))] right-4 z-[80] inline-flex h-12 w-12 items-center justify-center gap-2 rounded-full bg-brand-whatsapp text-sm font-extrabold text-white shadow-brand-lg transition hover:bg-brand-whatsapp-hover focus-visible:outline-white sm:bottom-6 sm:right-6 sm:h-14 sm:w-auto sm:px-4 md:bottom-8 md:right-8'}
    >
      <Image src="/whatsapp-icon.svg" alt="" width={26} height={30} className={inline ? 'h-6 w-6 rounded-full bg-[#236042] p-1' : 'h-6 w-6'} aria-hidden="true" />
      <span className={inline ? undefined : "hidden sm:inline"}>{inline ? 'Falar com a Allvino pelo WhatsApp' : 'WhatsApp'}</span>
    </a>
  );
}
