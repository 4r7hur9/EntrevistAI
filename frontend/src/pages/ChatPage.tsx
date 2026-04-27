/**
 * Arquivo: ChatPage.tsx
 * Funcao geral: montar a tela principal do simulador de entrevista.
 * Descricao: integra layout, lista de mensagens, input, auto scroll e fundo animado com tsParticles.
 */
import { ChatInput } from "../components/ChatInput";
import { ChatMessage } from "../components/ChatMessage";
import { ParticlesBackground } from "../components/ParticlesBackground";
import { TypingIndicator } from "../components/TypingIndicator";
import { useAutoScroll } from "../hooks/useAutoScroll";
import { useInterviewChat } from "../hooks/useInterviewChat";

// Coordena renderizacao da interface e o ciclo de interacao do chat.
export function ChatPage() {
  const { messages, isTyping, sendMessage } = useInterviewChat();
  const messagesRef = useAutoScroll<HTMLDivElement>([messages, isTyping]);

  return (
    <div className="relative flex h-[100dvh] min-h-[100dvh] flex-col overflow-hidden bg-app-bg text-slate-100">
      <ParticlesBackground />
      <div className="pointer-events-none fixed inset-0 z-10 bg-gradient-to-b from-slate-950/78 via-slate-950/66 to-slate-900/84" />
      <div className="pointer-events-none absolute -left-20 -top-20 z-10 h-52 w-52 rounded-full bg-app-accent/30 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 top-0 z-10 h-56 w-56 rounded-full bg-app-highlight/25 blur-3xl" />

      <main className="relative z-20 mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3 px-3 pb-[5.25rem] pt-3 sm:gap-4 sm:px-4 sm:pb-20 sm:pt-4">
        <header className="animate-slide-fade-up shrink-0 rounded-2xl border border-app-border bg-app-panel/72 p-3 text-center shadow-[0_12px_35px_rgba(2,6,23,0.5)] backdrop-blur-md sm:p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.26em] text-slate-300 sm:text-[11px] sm:tracking-[0.34em]">
            Simulador de Entrevistas
          </p>
          <h1 className="brand-title-glow mt-2 inline-flex items-baseline justify-center whitespace-nowrap font-display text-[clamp(1.82rem,9.2vw,3.9rem)] leading-none tracking-[0.005em] min-[376px]:text-[clamp(2.08rem,9.8vw,3.9rem)] sm:tracking-[0.04em] md:text-6xl">
            <span className="text-slate-100">ENTREVIST</span>
            <span className="bg-gradient-to-r from-app-accent via-cyan-300 to-app-highlight bg-clip-text text-transparent">
              AI
            </span>
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-slate-200 sm:mt-3">
            Treine respostas em um chat realista, receba feedback por soft skills e evolua a
            cada rodada.
          </p>
        </header>

        <div
          ref={messagesRef}
          className="chat-depth-surface animate-slide-fade-up relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-2xl border border-app-border p-3 sm:p-4"
        >
          {messages.map((message) => (
            <ChatMessage key={message.id} role={message.role} text={message.text} />
          ))}
          {isTyping && <TypingIndicator label="Entrevistador escrevendo..." />}
        </div>
      </main>

      <footer className="fixed bottom-0 left-0 right-0 z-20 border-t border-app-border bg-app-panel/85 backdrop-blur-md">
        <div className="mx-auto w-full max-w-4xl px-3 py-2.5 sm:px-4 sm:py-3">
          <ChatInput
            onSend={sendMessage}
            disabled={isTyping}
            placeholder="Digite sua mensagem..."
            submitLabel="Enviar"
          />
        </div>
      </footer>
    </div>
  );
}
