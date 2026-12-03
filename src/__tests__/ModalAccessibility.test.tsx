import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Modal, ModalHeader } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';

describe('Acessibilidade dos componentes', () => {
  it('nomeia a janela, mantém o foco e devolve o foco ao fechar', () => {
    const onClose = vi.fn();
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    const { rerender } = render(<Modal isOpen onClose={onClose}><ModalHeader title="Entrar" onClose={onClose} /><button>Continuar</button></Modal>);
    expect(screen.getByRole('dialog', { name: 'Entrar' })).toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Fechar janela' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Continuar' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<Modal isOpen={false} onClose={onClose}><ModalHeader title="Entrar" /></Modal>);
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('associa a mensagem de erro ao campo', () => {
    render(<Input label="E-mail" error="Informe um e-mail válido" />);
    const input = screen.getByLabelText('E-mail');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Informe um e-mail válido');
  });
});
