/**
 * Arquivo: useAutoScroll.ts
 * Funcao geral: manter a visualizacao presa na ultima mensagem do chat.
 * Descricao: observa dependencias do componente e ajusta `scrollTop` apos cada atualizacao.
 */
import { MutableRefObject, useEffect, useRef } from "react";

// Retorna referencia reutilizavel para o container que deve auto-rolar no fim da lista.
export function useAutoScroll<T extends HTMLElement>(
  dependencies: unknown[]
): MutableRefObject<T | null> {
  const containerRef = useRef<T>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const animationFrameId = window.requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });

    return () => {
      window.cancelAnimationFrame(animationFrameId);
    };
  }, dependencies);

  return containerRef;
}
