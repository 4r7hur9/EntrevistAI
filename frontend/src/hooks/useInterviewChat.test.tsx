/** @vitest-environment jsdom */

/**
 * Arquivo: useInterviewChat.test.tsx
 * Funcao geral: validar o comportamento do hook de conversa da entrevista.
 * Descricao: cobre inicio, continuidade, finalizacao, traducao de erros, streaming e reinicio de fluxo.
 */
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  finalizeInterview,
  sendInterviewMessageStream,
  startInterview
} from "../services/chatApi";
import { useInterviewChat } from "./useInterviewChat";

vi.mock("../services/chatApi", () => {
  class ApiError extends Error {
    readonly statusCode: number;
    readonly code: string;
    readonly category?: string;
    readonly details?: unknown;
    readonly requestId?: string;
    readonly timestamp?: string;

    // Replica o contrato de ApiError para testes sem depender da classe original.
    constructor(
      message: string,
      statusCode: number,
      code = "API_ERROR",
      details?: unknown,
      category?: string,
      requestId?: string,
      timestamp?: string
    ) {
      super(message);
      this.name = "ApiError";
      this.statusCode = statusCode;
      this.code = code;
      this.details = details;
      this.category = category;
      this.requestId = requestId;
      this.timestamp = timestamp;
    }
  }

  return {
    ApiError,
    startInterview: vi.fn(),
    sendInterviewMessageStream: vi.fn(),
    finalizeInterview: vi.fn()
  };
});

const mockedStartInterview = vi.mocked(startInterview);
const mockedSendInterviewMessageStream = vi.mocked(sendInterviewMessageStream);
const mockedFinalizeInterview = vi.mocked(finalizeInterview);

const EVALUATION_MOCK = {
  feedback: "Feedback consistente.",
  softSkills: {
    comunicacao: 4,
    clareza: 4,
    adaptabilidade: 4,
    resolucao_problemas: 4,
    trabalho_equipe: 4,
    pensamento_critico: 4
  }
};

describe("useInterviewChat", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("starts interview from first message and appends first question", async () => {
    mockedStartInterview.mockResolvedValueOnce({
      sessionId: "session-1",
      message: "Pergunta inicial mock",
      maxQuestions: 8
    });

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("Desenvolvedor Front-end");
    });

    expect(mockedStartInterview).toHaveBeenCalledWith({
      profession: "Desenvolvedor Front-end"
    });
    expect(result.current.messages.map((message) => message.text)).toEqual(
      expect.arrayContaining(["Pergunta inicial mock"])
    );
  });

  it("keeps session when finalize fails and retries finalization on next message", async () => {
    mockedStartInterview.mockResolvedValueOnce({
      sessionId: "session-1",
      message: "Primeira pergunta",
      maxQuestions: 8
    });

    mockedSendInterviewMessageStream
      .mockResolvedValueOnce({
        reply: "Encerramos as perguntas desta etapa.",
        evaluation: EVALUATION_MOCK,
        shouldFinalize: true,
        remainingQuestions: 0
      })
      .mockRejectedValueOnce(
        new ApiError(
          "Interview reached its question limit. Finalize to receive the report.",
          409,
          "SESSION_AWAITING_FINALIZE"
        )
      );

    mockedFinalizeInterview
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({
        sessionStatus: "finalized",
        report: {
          summary: "Resumo final",
          overallScore: 8.2,
          approved: true,
          approvalStatus: "approved",
          approvalThreshold: 6,
          softSkills: {
            comunicacao: 1.4,
            clareza: 1.35,
            adaptabilidade: 1.3,
            resolucao_problemas: 1.42,
            trabalho_equipe: 1.36,
            pensamento_critico: 1.37
          },
          strengths: ["comunicacao"],
          improvements: ["pensamento critico"],
          profession: "QA",
          level: "junior",
          answeredQuestions: 8,
          evaluatedAnswers: 8
        }
      });

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("QA");
    });

    await act(async () => {
      await result.current.sendMessage("Minha resposta de entrevista.");
    });

    expect(mockedFinalizeInterview).toHaveBeenCalledTimes(1);
    expect(result.current.messages[result.current.messages.length - 1]?.text).toMatch(
      /não foi possível concluir o relatório final/i
    );

    await act(async () => {
      await result.current.sendMessage("tentar novamente");
    });

    expect(mockedStartInterview).toHaveBeenCalledTimes(1);
    expect(mockedFinalizeInterview).toHaveBeenCalledTimes(2);
    expect(result.current.messages[result.current.messages.length - 2]?.text).toContain(
      "RELATÓRIO FINAL DA ENTREVISTA"
    );
    expect(result.current.messages[result.current.messages.length - 1]?.text).toContain(
      "Simulação encerrada. Para iniciar novamente, digite sua profissão."
    );
  });

  it("translates max-length validation errors for candidate answers", async () => {
    mockedStartInterview.mockResolvedValueOnce({
      sessionId: "session-1",
      message: "Primeira pergunta",
      maxQuestions: 8
    });

    mockedSendInterviewMessageStream.mockRejectedValueOnce(
      new ApiError("Validation error", 400, "VALIDATION_ERROR", [
        {
          path: ["message"],
          code: "too_big"
        }
      ])
    );

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("QA");
    });

    await act(async () => {
      await result.current.sendMessage("Resposta muito longa");
    });

    expect(result.current.messages[result.current.messages.length - 1]?.text).toContain(
      "no máximo 4000 caracteres"
    );
  });

  it("translates unsupported charset payload errors", async () => {
    mockedStartInterview.mockResolvedValueOnce({
      sessionId: "session-1",
      message: "Primeira pergunta",
      maxQuestions: 8
    });

    mockedSendInterviewMessageStream.mockRejectedValueOnce(
      new ApiError("Unsupported request body charset or encoding.", 415, "VALIDATION_ERROR", {
        type: "charset.unsupported"
      })
    );

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("QA");
    });

    await act(async () => {
      await result.current.sendMessage("Resposta com caractere invÃ¡lido");
    });

    expect(result.current.messages[result.current.messages.length - 1]?.text).toContain(
      "Texto inválido no corpo da requisição"
    );
  });

  it("shows an actionable message when the backend is offline", async () => {
    mockedStartInterview.mockRejectedValueOnce(
      new ApiError("Failed to fetch", 0, "NETWORK_ERROR")
    );

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("Desembargador");
    });

    expect(result.current.messages[result.current.messages.length - 1]?.text).toContain(
      "Verifique se o backend esta em execucao"
    );
  });

  it("restarts the flow with a new profession after successful finalization", async () => {
    mockedStartInterview
      .mockResolvedValueOnce({
        sessionId: "session-1",
        message: "Primeira pergunta",
        maxQuestions: 8
      })
      .mockResolvedValueOnce({
        sessionId: "session-2",
        message: "Nova pergunta apÃ³s reinÃ­cio",
        maxQuestions: 8
      });

    mockedSendInterviewMessageStream.mockResolvedValueOnce({
      reply: "Encerramos as perguntas desta etapa.",
      evaluation: EVALUATION_MOCK,
      shouldFinalize: true,
      remainingQuestions: 0
    });

    mockedFinalizeInterview.mockResolvedValueOnce({
      sessionStatus: "finalized",
      report: {
        summary: "Resumo final",
        overallScore: 8.2,
        approved: true,
        approvalStatus: "approved",
        approvalThreshold: 6,
        softSkills: {
          comunicacao: 1.4,
          clareza: 1.35,
          adaptabilidade: 1.3,
          resolucao_problemas: 1.42,
          trabalho_equipe: 1.36,
          pensamento_critico: 1.37
        },
        strengths: ["comunicacao"],
        improvements: ["pensamento critico"],
        profession: "QA",
        level: "junior",
        answeredQuestions: 8,
        evaluatedAnswers: 8
      }
    });

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("QA");
    });

    await act(async () => {
      await result.current.sendMessage("Resposta para fechar a entrevista.");
    });

    await act(async () => {
      await result.current.sendMessage("Analista de Dados");
    });

    expect(mockedStartInterview).toHaveBeenCalledTimes(2);
    expect(mockedStartInterview).toHaveBeenLastCalledWith({
      profession: "Analista de Dados"
    });
    expect(result.current.messages[result.current.messages.length - 1]?.text).toContain("Nova pergunta");
  });

  it("formats the final report in interviewer voice", async () => {
    mockedStartInterview.mockResolvedValueOnce({
      sessionId: "session-1",
      message: "Primeira pergunta",
      maxQuestions: 8
    });

    mockedSendInterviewMessageStream.mockResolvedValueOnce({
      reply: "Encerramos as perguntas desta etapa.",
      evaluation: EVALUATION_MOCK,
      shouldFinalize: true,
      remainingQuestions: 0
    });

    mockedFinalizeInterview.mockResolvedValueOnce({
      sessionStatus: "finalized",
      report: {
        summary: "Você demonstrou boa clareza e trouxe contexto suficiente para sustentar a resposta.",
        overallScore: 8.2,
        approved: true,
        approvalStatus: "approved",
        approvalThreshold: 6,
        softSkills: {
          comunicacao: 1.4,
          clareza: 1.35,
          adaptabilidade: 1.3,
          resolucao_problemas: 1.42,
          trabalho_equipe: 1.36,
          pensamento_critico: 1.37
        },
        strengths: ["comunicacao", "clareza"],
        improvements: ["pensamento critico", "adaptabilidade"],
        profession: "QA",
        level: "junior",
        answeredQuestions: 8,
        evaluatedAnswers: 8
      }
    });

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("QA");
    });

    await act(async () => {
      await result.current.sendMessage("Resposta para fechar a entrevista.");
    });

    const reportMessage = result.current.messages[result.current.messages.length - 2]?.text ?? "";

    expect(reportMessage).toContain("Fechando a sua simulação para QA, esta é a minha leitura final.");
    expect(reportMessage).toContain("Resultado final: Aprovado");
    expect(reportMessage).toContain("Critério de aprovação: nota mínima de 6,00/10.");
    expect(reportMessage).toContain("A sua nota final de desempenho foi 8,20/10.");
    expect(reportMessage).toContain("Minha leitura sobre o seu desempenho:");
    expect(reportMessage).toContain("Os seus principais pontos fortes foram: comunicacao, clareza");
    expect(reportMessage).toContain(
      "Os pontos que mais vale desenvolver agora são: pensamento critico, adaptabilidade"
    );
  });

  it("shows not approved in the final report when score is below the threshold", async () => {
    mockedStartInterview.mockResolvedValueOnce({
      sessionId: "session-1",
      message: "Primeira pergunta",
      maxQuestions: 8
    });

    mockedSendInterviewMessageStream.mockResolvedValueOnce({
      reply: "Encerramos as perguntas desta etapa.",
      evaluation: EVALUATION_MOCK,
      shouldFinalize: true,
      remainingQuestions: 0
    });

    mockedFinalizeInterview.mockResolvedValueOnce({
      sessionStatus: "finalized",
      report: {
        summary:
          "Resultado final: você não foi aprovado nesta entrevista porque a nota mínima é 6,00/10. Você ainda precisa evoluir em clareza e profundidade.",
        overallScore: 4.2,
        approved: false,
        approvalStatus: "not_approved",
        approvalThreshold: 6,
        softSkills: {
          comunicacao: 0.8,
          clareza: 0.7,
          adaptabilidade: 0.6,
          resolucao_problemas: 0.7,
          trabalho_equipe: 0.7,
          pensamento_critico: 0.7
        },
        strengths: ["comunicacao"],
        improvements: ["clareza", "pensamento critico"],
        profession: "QA",
        level: "junior",
        answeredQuestions: 8,
        evaluatedAnswers: 8
      }
    });

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("QA");
    });

    await act(async () => {
      await result.current.sendMessage("Resposta para fechar a entrevista.");
    });

    const reportMessage = result.current.messages[result.current.messages.length - 2]?.text ?? "";

    expect(reportMessage).toContain("Resultado final: Não aprovado");
    expect(reportMessage).toContain("Critério de aprovação: nota mínima de 6,00/10.");
    expect(reportMessage).toContain("A sua nota final de desempenho foi 4,20/10.");
  });

  it("updates the assistant bubble while streamed chunks arrive", async () => {
    mockedStartInterview.mockResolvedValueOnce({
      sessionId: "session-1",
      message: "Primeira pergunta",
      maxQuestions: 8
    });

    mockedSendInterviewMessageStream.mockImplementationOnce(async (_payload, handlers) => {
      handlers?.onChunk?.({
        delta: "Primeiro trecho. ",
        accumulatedText: "Primeiro trecho. "
      });
      handlers?.onChunk?.({
        delta: "Segundo trecho.",
        accumulatedText: "Primeiro trecho. Segundo trecho."
      });

      return {
        reply: "Primeiro trecho. Segundo trecho.",
        evaluation: EVALUATION_MOCK,
        shouldFinalize: false,
        remainingQuestions: 7
      };
    });

    const { result } = renderHook(() => useInterviewChat());

    await act(async () => {
      await result.current.sendMessage("QA");
    });

    await act(async () => {
      await result.current.sendMessage("Resposta para streaming");
    });

    expect(result.current.messages[result.current.messages.length - 1]?.text).toBe(
      "Primeiro trecho. Segundo trecho."
    );
    expect(mockedSendInterviewMessageStream).toHaveBeenCalledTimes(1);
  });
});
