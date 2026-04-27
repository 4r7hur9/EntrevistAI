/**
 * Arquivo: ChatInput.tsx
 * Funcao geral: renderizar o formulario de envio de mensagens do chat.
 * Descricao: controla estado local do texto, valida envio minimo e delega acao ao hook principal.
 */
import { FormEvent, useEffect, useRef, useState } from "react";

interface ChatInputProps {
  onSend: (message: string) => Promise<void> | void;
  disabled?: boolean;
  placeholder?: string;
  submitLabel?: string;
}

// Renderiza input e botao de envio com estados de bloqueio controlados pela tela.
export function ChatInput({
  onSend,
  disabled = false,
  placeholder = "Digite sua resposta...",
  submitLabel = "Enviar"
}: ChatInputProps) {
  const [message, setMessage] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!disabled) {
      inputRef.current?.focus();
    }
  }, [disabled]);

  // Interrompe submits invalidos e envia apenas texto util para a camada de orquestracao.
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedMessage = message.trim();
    if (!trimmedMessage || disabled) {
      return;
    }

    setMessage("");
    await onSend(trimmedMessage);
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-2.5 sm:gap-3">
      <input
        ref={inputRef}
        type="text"
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus
        className="h-11 flex-1 rounded-xl border border-app-border bg-slate-950/70 px-3.5 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-app-accent focus:ring-2 focus:ring-app-accent/20 disabled:cursor-not-allowed disabled:bg-slate-900/70 sm:h-12 sm:px-4"
      />
      <button
        type="submit"
        disabled={disabled || message.trim().length === 0}
        className="h-11 min-w-[5.75rem] rounded-xl bg-gradient-to-r from-app-accent to-app-highlight px-4 text-sm font-semibold text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:from-slate-600 disabled:to-slate-700 disabled:text-slate-300 sm:h-12 sm:px-5"
      >
        {submitLabel}
      </button>
    </form>
  );
}
