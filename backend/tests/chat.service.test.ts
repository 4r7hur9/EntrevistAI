/**
 * Arquivo: chat.service.test.ts
 * Funcao geral: validar fluxo de negocio da entrevista na camada de service.
 * Descricao: testa inicio, processamento de rodada, finalizacao e condicoes de erro da sessao.
 */
import { SessionStoreUnavailableError, interviewSessionStore } from "../src/data/session.store";
import {
  finalizeInterviewService,
  processMessageService,
  startInterviewService
} from "../src/services/chat.service";
import * as aiService from "../src/services/ai.service";
import { IntegrationError } from "../src/utils/errors";

jest.mock("../src/services/ai.service");

// Testa regras centrais de orquestracao do fluxo de entrevista sem depender de IA real.
describe("chat service unit flow", () => {
  const mockedGenerateInterviewQuestion = jest.mocked(aiService.generateInterviewQuestion);
  const mockedEvaluateCandidateAnswer = jest.mocked(aiService.evaluateCandidateAnswer);
  const mockedGenerateFinalReport = jest.mocked(aiService.generateFinalReport);

  // Reseta estado e configura respostas mockadas para manter os testes deterministicos.
  beforeEach(async () => {
    await interviewSessionStore.clear();
    jest.clearAllMocks();

    let questionCounter = 0;
    mockedGenerateInterviewQuestion.mockImplementation(async () => {
      questionCounter += 1;
      return `Pergunta mock ${questionCounter}`;
    });

    mockedEvaluateCandidateAnswer.mockResolvedValue({
      feedback: "Feedback mock",
      softSkills: {
        comunicacao: 4,
        clareza: 4,
        adaptabilidade: 3,
        resolucao_problemas: 4,
        trabalho_equipe: 3,
        pensamento_critico: 4
      }
    });

    mockedGenerateFinalReport.mockImplementation(async ({ session }) => ({
      summary: "Resumo mock",
      overallScore: 4.0,
      approved: false,
      approvalStatus: "not_approved",
      approvalThreshold: 6,
      softSkills: {
        comunicacao: 4,
        clareza: 4,
        adaptabilidade: 3,
        resolucao_problemas: 4,
        trabalho_equipe: 3,
        pensamento_critico: 4
      },
      strengths: ["comunicacao"],
      improvements: ["adaptabilidade"],
      profession: session.profession,
      level: session.level,
      answeredQuestions: session.answers.length,
      evaluatedAnswers: session.evaluations.length
    }));
  });

  // Start deve criar sessao e retornar primeira pergunta vinda da camada de IA.
  it("starts interview and returns first question from ai service", async () => {
    const result = await startInterviewService({
      profession: "Desenvolvedor Front-end Junior"
    });

    expect(result.sessionId).toEqual(expect.any(String));
    expect(result.message).toBe("Pergunta mock 1");
    expect(result.maxQuestions).toBe(8);
    expect(mockedGenerateInterviewQuestion).toHaveBeenCalledTimes(1);
  });

  // Politica de profissao deve bloquear carreiras fora de escopo.
  it("rejects unsupported professions with orientation message", async () => {
    await expect(
      startInterviewService({
        profession: "Piloto de aviao comercial"
      })
    ).rejects.toMatchObject({
      code: "UNSUPPORTED_PROFESSION",
      statusCode: 422
    });
    expect(mockedGenerateInterviewQuestion).not.toHaveBeenCalled();
  });

  // Termo aleatorio sem semantica de cargo deve ser rejeitado com motivo objetivo.
  it("rejects non-profession random terms with objective reason", async () => {
    await expect(
      startInterviewService({
        profession: "banana"
      })
    ).rejects.toMatchObject({
      code: "UNSUPPORTED_PROFESSION",
      statusCode: 422,
      message: expect.stringContaining("nao representa uma profissao corporativa")
    });
    expect(mockedGenerateInterviewQuestion).not.toHaveBeenCalled();
  });

  // Profissoes comuns devem seguir via heuristica local mesmo sem provedor configurado.
  it("starts interview with local validation when profession provider is unavailable", async () => {
    const originalProviderMode = process.env.PROFESSION_VALIDATION_PROVIDER_MODE;
    const originalApiKey = process.env.GEMINI_API_KEY;

    try {
      process.env.PROFESSION_VALIDATION_PROVIDER_MODE = "gemini";
      delete process.env.GEMINI_API_KEY;

      const result = await startInterviewService({
        profession: "Engenheiro de Software"
      });

      expect(result.sessionId).toEqual(expect.any(String));
      expect(result.message).toBe("Pergunta mock 1");
      expect(result.maxQuestions).toBe(8);
    } finally {
      if (originalProviderMode === undefined) {
        delete process.env.PROFESSION_VALIDATION_PROVIDER_MODE;
      } else {
        process.env.PROFESSION_VALIDATION_PROVIDER_MODE = originalProviderMode;
      }

      if (originalApiKey === undefined) {
        delete process.env.GEMINI_API_KEY;
      } else {
        process.env.GEMINI_API_KEY = originalApiKey;
      }
    }
  });

  // Falha da IA ao gerar pergunta inicial deve propagar erro de integracao.
  it("propagates integration error on start when ai service fails", async () => {
    mockedGenerateInterviewQuestion.mockRejectedValueOnce(
      new IntegrationError("AI provider unavailable")
    );

    await expect(
      startInterviewService({
        profession: "QA Junior"
      })
    ).rejects.toMatchObject({
      code: "INTEGRATION_ERROR"
    });
  });

  // Rodada valida deve avaliar resposta, registrar estado e devolver proxima pergunta.
  it("processes message and returns next question while session is active", async () => {
    const started = await startInterviewService({
      profession: "Back-end Junior"
    });

    const result = await processMessageService({
      sessionId: started.sessionId,
      message: "Analisei o problema com o time e propus uma solucao simples."
    });

    expect(result.reply).toMatch(/pr.xima pergunta:/i);
    expect(result.shouldFinalize).toBe(false);
    expect(result.remainingQuestions).toBeGreaterThan(0);
    expect(result.evaluation.feedback).toBe("Feedback mock");
    expect(mockedEvaluateCandidateAnswer).toHaveBeenCalledTimes(1);
  });

  // Sem lock de processamento disponivel, a rodada deve falhar com conflito de estado.
  it("returns state conflict before invoking AI when session lock is unavailable", async () => {
    const started = await startInterviewService({
      profession: "Software Engineer"
    });

    const acquireLockSpy = jest
      .spyOn(interviewSessionStore, "acquireProcessingLock")
      .mockResolvedValueOnce(null);

    await expect(
      processMessageService({
        sessionId: started.sessionId,
        message: "Resposta para teste de lock em concorrencia."
      })
    ).rejects.toMatchObject({
      code: "SESSION_STATE_CONFLICT",
      statusCode: 409
    });

    expect(mockedEvaluateCandidateAnswer).not.toHaveBeenCalled();
    acquireLockSpy.mockRestore();
  });

  // Se a camada de sessao falhar ao adquirir lock, deve retornar erro de integracao.
  it("returns integration error when session store is unavailable during lock acquisition", async () => {
    const started = await startInterviewService({
      profession: "Software Engineer"
    });

    const acquireLockSpy = jest
      .spyOn(interviewSessionStore, "acquireProcessingLock")
      .mockRejectedValueOnce(new SessionStoreUnavailableError("Redis unavailable"));

    await expect(
      processMessageService({
        sessionId: started.sessionId,
        message: "Resposta para teste de indisponibilidade do store."
      })
    ).rejects.toMatchObject({
      code: "INTEGRATION_ERROR",
      statusCode: 502
    });

    expect(mockedEvaluateCandidateAnswer).not.toHaveBeenCalled();
    acquireLockSpy.mockRestore();
  });

  // Ao atingir o limite de perguntas, a sessao deve ir para awaiting_finalize.
  it("marks session as awaiting finalize when question limit is reached", async () => {
    const started = await startInterviewService({
      profession: "Product Manager Junior"
    });

    for (let index = 0; index < started.maxQuestions; index += 1) {
      const result = await processMessageService({
        sessionId: started.sessionId,
        message: `Resposta longa ${index + 1} para manter a entrevista em andamento.`
      });

      if (index === started.maxQuestions - 1) {
        expect(result.shouldFinalize).toBe(true);
        expect(result.remainingQuestions).toBe(0);
      }
    }

    const storedSession = await interviewSessionStore.getSession(started.sessionId);
    expect(storedSession?.status).toBe("awaiting_finalize");
  });

  // Mensagens com sessionId invalido devem retornar sessao nao encontrada.
  it("rejects message when session is not found", async () => {
    await expect(
      processMessageService({
        sessionId: "invalid-session-id",
        message: "Mensagem valida para teste de erro."
      })
    ).rejects.toMatchObject({
      code: "SESSION_NOT_FOUND",
      statusCode: 404
    });
  });

  // Conflito atomico no commit da rodada deve ser mapeado para SESSION_STATE_CONFLICT.
  it("returns state conflict when round commit detects stale session state", async () => {
    const started = await startInterviewService({
      profession: "Backend Engineer"
    });

    const recordRoundSpy = jest
      .spyOn(interviewSessionStore, "recordRound")
      .mockResolvedValueOnce({ status: "state_conflict" });

    await expect(
      processMessageService({
        sessionId: started.sessionId,
        message: "Resposta consistente para simular disputa de concorrencia."
      })
    ).rejects.toMatchObject({
      code: "SESSION_STATE_CONFLICT",
      statusCode: 409
    });

    recordRoundSpy.mockRestore();
  });

  // TTL expirado deve remover sessao antiga e impedir continuidade da entrevista.
  it("expires stale sessions based on ttl and returns not found", async () => {
    const started = await startInterviewService({
      profession: "Desenvolvedor de Software"
    });

    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 8_000_000);

    await expect(
      processMessageService({
        sessionId: started.sessionId,
        message: "Resposta depois de um longo periodo sem atividade."
      })
    ).rejects.toMatchObject({
      code: "SESSION_NOT_FOUND",
      statusCode: 404
    });

    nowSpy.mockRestore();
  });

  // Finalizacao com respostas validas deve retornar relatorio e status finalized.
  it("finalizes interview and returns generated report", async () => {
    const started = await startInterviewService({
      profession: "Analista de Dados Junior"
    });

    await processMessageService({
      sessionId: started.sessionId,
      message: "Trabalhei com SQL e dashboards para apoiar decisoes do time."
    });

    const result = await finalizeInterviewService({
      sessionId: started.sessionId
    });

    expect(result).toEqual(
      expect.objectContaining({
        sessionStatus: "finalized",
        report: expect.objectContaining({
          summary: "Resumo mock"
        })
      })
    );
    expect(mockedGenerateFinalReport).toHaveBeenCalledTimes(1);
  });

  // Nao pode finalizar sessao sem ao menos uma resposta avaliada.
  it("does not finalize interview without answers", async () => {
    const started = await startInterviewService({
      profession: "UX Designer Junior"
    });

    await expect(
      finalizeInterviewService({
        sessionId: started.sessionId
      })
    ).rejects.toMatchObject({
      code: "SESSION_NOT_READY",
      statusCode: 422
    });
  });
});



