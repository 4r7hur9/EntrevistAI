/**
 * Arquivo: chatApi.test.ts
 * Funcao geral: validar contratos da camada HTTP do frontend.
 * Descricao: cobre sucesso, erros de dominio e falhas de rede sem depender do backend real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  finalizeInterview,
  sendInterviewMessage,
  sendInterviewMessageStream,
  startInterview
} from "./chatApi";

const fetchMock = vi.fn();

// Cria respostas JSON controladas para simular o contrato HTTP da API.
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

// Cria uma resposta SSE simples para exercitar o parser incremental do frontend.
function sseResponse(events: string[], status = 200): Response {
  return new Response(events.join(""), {
    status,
    headers: {
      "Content-Type": "text/event-stream"
    }
  });
}

describe("chatApi", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("starts interview and returns API payload", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          sessionId: "session-1",
          message: "Primeira pergunta",
          maxQuestions: 8
        },
        201
      )
    );

    const response = await startInterview({ profession: "Desenvolvedor Front-end" });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chat/start",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" }
      })
    );
    expect(response).toEqual({
      sessionId: "session-1",
      message: "Primeira pergunta",
      maxQuestions: 8
    });
  });

  it("throws ApiError with backend error contract", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "SESSION_NOT_FOUND",
            category: "business",
            message: "Interview session not found",
            details: { sessionId: "missing" },
            requestId: "req-123",
            timestamp: "2026-04-01T00:00:00.000Z"
          }
        },
        404
      )
    );

    await expect(
      sendInterviewMessage({
        sessionId: "missing",
        message: "Resposta válida para teste."
      })
    ).rejects.toEqual(
      expect.objectContaining({
        name: "ApiError",
        statusCode: 404,
        code: "SESSION_NOT_FOUND",
        category: "business",
        details: { sessionId: "missing" },
        requestId: "req-123"
      })
    );
  });

  it("maps network failures to NETWORK_ERROR", async () => {
    fetchMock.mockRejectedValueOnce(new Error("socket hang up"));

    await expect(finalizeInterview("session-1")).rejects.toEqual(
      expect.objectContaining({
        name: "ApiError",
        code: "NETWORK_ERROR",
        statusCode: 0
      })
    );
  });

  it("streams assistant reply chunks and returns the final payload", async () => {
    fetchMock.mockResolvedValueOnce(
      sseResponse([
        'event: ready\ndata: {"mode":"reply"}\n\n',
        'event: chunk\ndata: {"index":0,"delta":"Ol\\u00e1 ","text":"Ol\\u00e1 "}\n\n',
        'event: chunk\ndata: {"index":1,"delta":"mundo","text":"Ol\\u00e1 mundo"}\n\n',
        'event: complete\ndata: {"reply":"Ol\\u00e1 mundo","evaluation":{"feedback":"Feedback consistente.","softSkills":{"comunicacao":4,"clareza":4,"adaptabilidade":4,"resolucao_problemas":4,"trabalho_equipe":4,"pensamento_critico":4}},"shouldFinalize":false,"remainingQuestions":7}\n\n'
      ])
    );

    const onChunk = vi.fn();
    const response = await sendInterviewMessageStream(
      {
        sessionId: "session-1",
        message: "Minha resposta"
      },
      {
        onChunk
      }
    );

    expect(onChunk).toHaveBeenNthCalledWith(1, {
      delta: "Olá ",
      accumulatedText: "Olá "
    });
    expect(onChunk).toHaveBeenNthCalledWith(2, {
      delta: "mundo",
      accumulatedText: "Olá mundo"
    });
    expect(response).toEqual(
      expect.objectContaining({
        reply: "Olá mundo",
        shouldFinalize: false,
        remainingQuestions: 7
      })
    );
  });
});
