/**
 * Arquivo: TypingIndicator.tsx
 * Funcao geral: indicar visualmente que o assistente esta preparando resposta.
 * Descricao: reforca feedback de processamento e evita sensacao de travamento durante requisicoes.
 */
interface TypingIndicatorProps {
  label?: string;
}

// Exibe animacao de digitacao enquanto a API esta em processamento.
export function TypingIndicator({ label = "IA digitando..." }: TypingIndicatorProps) {
  return (
    <div className="flex justify-start">
      <div className="inline-flex items-center gap-1 rounded-2xl border border-app-border/70 bg-app-assistant/85 px-4 py-3 text-sm text-slate-300 shadow-sm">
        <span className="h-2 w-2 animate-bounce rounded-full bg-app-highlight [animation-delay:-0.3s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-app-highlight [animation-delay:-0.15s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-app-highlight" />
        <span className="ml-1 text-xs text-slate-400">{label}</span>
      </div>
    </div>
  );
}
