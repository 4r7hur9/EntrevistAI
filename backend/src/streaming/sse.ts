/**
 * Arquivo: sse.ts
 * Funcao geral: encapsular o transporte SSE usado pelos endpoints de resposta incremental.
 * Descricao: define inicializacao do stream, serializacao de eventos JSON e encerramento seguro.
 */
import { Response } from "express";

// Prepara headers SSE para permitir entrega incremental sem cache intermediario.
export function initializeSseStream(res: Response): void {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
}

// Serializa um evento SSE simples com payload JSON para consumo via fetch streaming.
export function writeSseEvent(res: Response, eventName: string, payload: unknown): void {
  if (!isSseStreamOpen(res)) {
    return;
  }

  res.write(`event: ${eventName}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

// Encerra o stream quando a conexao ainda esta aberta.
export function closeSseStream(res: Response): void {
  if (!res.writableEnded) {
    res.end();
  }
}

// Verifica se ainda e seguro escrever no response associado ao stream.
export function isSseStreamOpen(res: Response): boolean {
  return !res.writableEnded && !res.destroyed;
}
