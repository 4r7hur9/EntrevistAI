/**
 * Arquivo: chat-stream.service.ts
 * Funcao geral: converter respostas completas do chat em um stream incremental para a camada HTTP.
 * Descricao: isola o transporte SSE da regra de negocio da entrevista e preserva o contrato final do endpoint.
 */
import { Response } from "express";
import { closeSseStream, initializeSseStream, isSseStreamOpen, writeSseEvent } from "../streaming/sse";
import { streamTextGradually } from "../streaming/text-stream";
import { ProcessMessageResult } from "./chat.service";

interface StreamProcessMessageResultOptions {
  shouldContinue?: () => boolean;
}

// Publica a resposta do entrevistador em SSE com chunks e um evento final contendo o payload completo.
export async function streamProcessMessageResult(
  res: Response,
  result: ProcessMessageResult,
  options: StreamProcessMessageResultOptions = {}
): Promise<void> {
  initializeSseStream(res);
  writeSseEvent(res, "ready", {
    mode: "reply"
  });

  await streamTextGradually(
    result.reply,
    ({ index, delta, accumulatedText }) => {
      if (!shouldKeepStreaming(res, options.shouldContinue)) {
        return;
      }

      writeSseEvent(res, "chunk", {
        index,
        delta,
        text: accumulatedText
      });
    },
    {
      shouldContinue: () => shouldKeepStreaming(res, options.shouldContinue)
    }
  );

  if (shouldKeepStreaming(res, options.shouldContinue)) {
    writeSseEvent(res, "complete", result);
  }

  closeSseStream(res);
}

// Avalia estado do response e callback opcional para interromper streaming quando o cliente desconectar.
function shouldKeepStreaming(res: Response, shouldContinue?: () => boolean): boolean {
  return isSseStreamOpen(res) && (shouldContinue ? shouldContinue() : true);
}
