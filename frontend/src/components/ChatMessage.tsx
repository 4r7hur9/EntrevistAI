/**
 * Arquivo: ChatMessage.tsx
 * Funcao geral: exibir mensagens individuais no historico do chat.
 * Descricao: aplica variacoes visuais por papel (`user`, `assistant`, `system`) para leitura rapida.
 */
export type MessageRole = "user" | "assistant" | "system";

interface ChatMessageProps {
  role: MessageRole;
  text: string;
}

// Define alinhamento e estilo de bolha conforme o tipo da mensagem.
export function ChatMessage({ role, text }: ChatMessageProps) {
  const isUser = role === "user";
  const isSystem = role === "system";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm md:max-w-[75%] ${
          isUser
            ? "bg-gradient-to-br from-sky-400 to-cyan-300 text-slate-950 ring-1 ring-cyan-200/30"
            : isSystem
              ? "border border-amber-500/40 bg-amber-500/10 text-amber-200"
              : "border border-app-border/70 bg-app-assistant/85 text-slate-100"
        }`}
      >
        {text}
      </div>
    </div>
  );
}
