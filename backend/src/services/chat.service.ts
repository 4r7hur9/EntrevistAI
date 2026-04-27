/**
 * Arquivo: chat.service.ts
 * Funcao geral: implementar o fluxo de negocio da entrevista por sessao.
 * Descricao: coordena validacoes, estado da sessao, chamadas de IA, persistencia e regras de finalizacao.
 */
import {
  FinalizeInterviewInput,
  MessageInput,
  StartInterviewInput,
  finalizeInterviewSchema,
  messageSchema,
  startInterviewSchema
} from "../schemas/chat.schema";
import {
  SessionProcessingLock,
  SessionStoreUnavailableError,
  interviewSessionStore
} from "../data/session.store";
import { SOFT_SKILLS, SoftSkill } from "../data/session.types";
import { BusinessRuleError, IntegrationError } from "../utils/errors";
import { evaluateProfessionForInterview } from "../utils/profession-policy";
import {
  CandidateEvaluation,
  ConsolidatedReport,
  evaluateCandidateAnswer,
  generateFinalReport,
  generateInterviewQuestion
} from "./ai.service";

const QUESTION_SKILL_SEQUENCE: ReadonlyArray<SoftSkill> = [
  "comunicacao",
  "clareza",
  "adaptabilidade",
  "resolucao_problemas",
  "trabalho_equipe",
  "pensamento_critico",
  "resolucao_problemas",
  "pensamento_critico"
];
const MAX_QUESTIONS_PER_SESSION = QUESTION_SKILL_SEQUENCE.length;

export interface StartInterviewResult {
  sessionId: string;
  message: string;
  maxQuestions: number;
}

export interface ProcessMessageResult {
  reply: string;
  evaluation: CandidateEvaluation;
  shouldFinalize: boolean;
  remainingQuestions: number;
}

export interface FinalizeInterviewResult {
  report: ConsolidatedReport;
  sessionStatus: "finalized";
}

/**
 * Inicia uma nova sessão de entrevista com validação de payload e primeira pergunta.
 *
 * @param payload - Corpo bruto recebido na API.
 * `profession` é obrigatório; `level` é opcional e recebe padrão no schema (`junior`).
 * @returns Sessão inicial com `sessionId`, primeira `message` e `maxQuestions`.
 * @throws {ZodError} Quando o payload não atende o schema.
 * @throws {BusinessRuleError} Quando a profissão está fora do escopo suportado.
 * @throws {IntegrationError} Quando a camada de persistência da sessão está indisponível.
 */
export async function startInterviewService(payload: unknown): Promise<StartInterviewResult> {
  try {
    // Valida e normaliza o payload de inicio da entrevista.
    const parsedPayload: StartInterviewInput = startInterviewSchema.parse(payload);

    // Verifica se a profissao pode ser simulada no contexto corporativo.
    const professionDecision = await evaluateProfessionForInterview(parsedPayload.profession);
    if (!professionDecision.supported) {
      throw new BusinessRuleError(
        professionDecision.message ?? "Profissao fora do escopo de simulacao de entrevista.",
        "UNSUPPORTED_PROFESSION",
        422,
        {
          profession: parsedPayload.profession,
          category: professionDecision.category,
          matchedKeyword: professionDecision.matchedKeyword
        }
      );
    }

    // Gera a primeira pergunta com foco inicial de soft skill e abre a sessao.
    const firstQuestion = await generateInterviewQuestion({
      profession: parsedPayload.profession,
      level: parsedPayload.level,
      askedQuestions: [],
      givenAnswers: [],
      priorEvaluations: [],
      focusSkill: getFocusSkillForQuestionIndex(0)
    });
    const session = await interviewSessionStore.createSession(
      parsedPayload.profession,
      parsedPayload.level,
      firstQuestion
    );

    return {
      sessionId: session.sessionId,
      message: firstQuestion,
      maxQuestions: MAX_QUESTIONS_PER_SESSION
    };
  } catch (error) {
    // Traduz falhas de persistencia para erro de integracao padronizado.
    return rethrowSessionStoreError(error);
  }
}

/**
 * Processa uma resposta da entrevista, registra avaliação e decide próxima ação da sessão.
 *
 * @param payload - Corpo bruto recebido na API.
 * `sessionId` e `message` são obrigatórios conforme schema.
 * @returns Objeto com `reply`, `evaluation`, `shouldFinalize` e `remainingQuestions`.
 * @throws {ZodError} Quando o payload não atende o schema.
 * @throws {BusinessRuleError} Para sessão inexistente, finalizada, aguardando finalização
 * ou conflito de estado/processamento.
 * @throws {IntegrationError} Quando a camada de persistência da sessão está indisponível.
 */
export async function processMessageService(payload: unknown): Promise<ProcessMessageResult> {
  let processingLock: SessionProcessingLock | null = null;

  try {
    // Valida payload da rodada e tenta adquirir lock para evitar processamento concorrente.
    const parsedPayload: MessageInput = messageSchema.parse(payload);
    processingLock = await interviewSessionStore.acquireProcessingLock(parsedPayload.sessionId);
    if (!processingLock) {
      throw new BusinessRuleError(
        "Interview session is already being processed. Please try again.",
        "SESSION_STATE_CONFLICT",
        409
      );
    }

    // Carrega a sessao e aplica guardas de estado antes de processar a resposta.
    const session = await interviewSessionStore.getSession(parsedPayload.sessionId);

    if (!session) {
      throw new BusinessRuleError("Interview session not found", "SESSION_NOT_FOUND", 404);
    }

    if (session.status === "finalized") {
      throw new BusinessRuleError(
        "Interview session already finalized",
        "SESSION_FINALIZED",
        409
      );
    }

    if (session.status === "awaiting_finalize") {
      throw new BusinessRuleError(
        "Interview reached its question limit. Finalize to receive the report.",
        "SESSION_AWAITING_FINALIZE",
        409
      );
    }

    const expectedQuestionId =
      session.currentQuestionId ?? session.questions[session.questions.length - 1]?.id ?? null;
    if (!expectedQuestionId) {
      throw new BusinessRuleError(
        "Interview session is missing the current question",
        "SESSION_NOT_READY",
        422
      );
    }

    // Resolve pergunta atual e skill foco para orientar a avaliacao da rodada.
    const currentQuestion =
      session.questions.find((question) => question.id === expectedQuestionId)?.content ??
      session.questions[session.questions.length - 1]?.content ??
      "Pergunta indisponivel";
    const currentQuestionIndex = session.questions.findIndex(
      (question) => question.id === expectedQuestionId
    );
    const resolvedQuestionIndex =
      currentQuestionIndex >= 0 ? currentQuestionIndex : Math.max(0, session.questions.length - 1);
    const focusSkillForCurrentRound = getFocusSkillForQuestionIndex(resolvedQuestionIndex);

    // Avalia a resposta do candidato com base no contexto acumulado da entrevista.
    const evaluation = await evaluateCandidateAnswer({
      profession: session.profession,
      level: session.level,
      question: currentQuestion,
      answer: parsedPayload.message,
      priorEvaluations: session.evaluations.map((item) => item.feedback).slice(-3),
      roundIndex: resolvedQuestionIndex,
      focusSkill: focusSkillForCurrentRound
    });

    // Enquanto houver perguntas restantes, gera proxima pergunta e comita rodada atomica.
    const canAskMoreQuestions = session.questions.length < MAX_QUESTIONS_PER_SESSION;
    if (canAskMoreQuestions) {
      const nextQuestionIndex = session.questions.length;
      const focusSkill = getFocusSkillForQuestionIndex(nextQuestionIndex);
      const nextQuestion = await generateInterviewQuestion({
        profession: session.profession,
        level: session.level,
        askedQuestions: session.questions.map((item) => item.content),
        givenAnswers: [...session.answers.map((item) => item.content), parsedPayload.message],
        priorEvaluations: [...session.evaluations.map((item) => item.feedback), evaluation.feedback],
        focusSkill
      });
      const commitResult = await interviewSessionStore.recordRound(parsedPayload.sessionId, {
        expectedCurrentQuestionId: expectedQuestionId,
        expectedAnswerCount: session.answers.length,
        answerText: parsedPayload.message,
        evaluationInput: {
          feedback: evaluation.feedback,
          softSkills: evaluation.softSkills
        },
        nextQuestionText: nextQuestion
      });

      // Converte conflitos de commit em erros de negocio coerentes para o cliente.
      if (commitResult.status !== "ok") {
        if (commitResult.status === "session_not_found") {
          throw new BusinessRuleError("Interview session not found", "SESSION_NOT_FOUND", 404);
        }

        throw new BusinessRuleError(
          "Interview session changed during processing. Please try again.",
          "SESSION_STATE_CONFLICT",
          409
        );
      }

      return {
        reply: `${evaluation.feedback}\n\nPróxima pergunta:\n${commitResult.nextQuestion?.content ?? nextQuestion}`,
        evaluation,
        shouldFinalize: false,
        remainingQuestions: MAX_QUESTIONS_PER_SESSION - commitResult.session.answers.length
      };
    }

    // Se nao houver mais perguntas, salva ultima avaliacao e marca sessao aguardando finalizacao.
    const commitResult = await interviewSessionStore.recordRound(parsedPayload.sessionId, {
      expectedCurrentQuestionId: expectedQuestionId,
      expectedAnswerCount: session.answers.length,
      answerText: parsedPayload.message,
      evaluationInput: {
        feedback: evaluation.feedback,
        softSkills: evaluation.softSkills
      },
      setAwaitingFinalize: true
    });

    // Trata condicoes de corrida da mesma forma para manter contrato de erro consistente.
    if (commitResult.status !== "ok") {
      if (commitResult.status === "session_not_found") {
        throw new BusinessRuleError("Interview session not found", "SESSION_NOT_FOUND", 404);
      }

      throw new BusinessRuleError(
        "Interview session changed during processing. Please try again.",
        "SESSION_STATE_CONFLICT",
        409
      );
    }

    return {
      reply: evaluation.feedback,
      evaluation,
      shouldFinalize: true,
      remainingQuestions: 0
    };
  } catch (error) {
    // Traduz indisponibilidade do store para erro de integracao padronizado.
    return rethrowSessionStoreError(error);
  } finally {
    // Sempre libera o lock da sessao para nao bloquear novas mensagens.
    if (processingLock) {
      await interviewSessionStore.releaseProcessingLock(processingLock);
    }
  }
}

/**
 * Finaliza a entrevista e consolida o relatório final da sessão.
 *
 * @param payload - Corpo bruto recebido na API contendo `sessionId` obrigatório.
 * @returns Objeto com `report` consolidado e `sessionStatus` definido como `"finalized"`.
 * @throws {ZodError} Quando o payload não atende o schema.
 * @throws {BusinessRuleError} Para sessão inexistente, já finalizada ou sem respostas válidas.
 * @throws {IntegrationError} Quando a camada de persistência da sessão está indisponível.
 */
export async function finalizeInterviewService(payload: unknown): Promise<FinalizeInterviewResult> {
  try {
    // Valida payload de finalizacao e carrega sessao alvo.
    const parsedPayload: FinalizeInterviewInput = finalizeInterviewSchema.parse(payload);
    const session = await interviewSessionStore.getSession(parsedPayload.sessionId);

    // Garante pre-condicoes de encerramento antes de gerar relatorio.
    if (!session) {
      throw new BusinessRuleError("Interview session not found", "SESSION_NOT_FOUND", 404);
    }

    if (session.status === "finalized") {
      throw new BusinessRuleError(
        "Interview session already finalized",
        "SESSION_FINALIZED",
        409
      );
    }

    if (session.answers.length === 0) {
      throw new BusinessRuleError(
        "Cannot finalize interview without at least one answer",
        "SESSION_NOT_READY",
        422
      );
    }

    // Gera relatorio consolidado e finaliza a sessao em seguida.
    const report = await generateFinalReport({
      session
    });
    await interviewSessionStore.finalizeSession(parsedPayload.sessionId);

    return {
      report,
      sessionStatus: "finalized"
    };
  } catch (error) {
    // Padroniza falhas de persistencia como erro de integracao na camada HTTP.
    return rethrowSessionStoreError(error);
  }
}

/**
 * Resolve a soft skill foco de uma rodada com base na sequência planejada.
 *
 * @param questionIndex - Índice da pergunta (base zero). Obrigatório.
 * @returns Soft skill definida para a rodada; usa fallback cíclico quando necessário.
 */
function getFocusSkillForQuestionIndex(questionIndex: number): SoftSkill {
  return QUESTION_SKILL_SEQUENCE[questionIndex] ?? SOFT_SKILLS[questionIndex % SOFT_SKILLS.length];
}

/**
 * Padroniza falhas da camada de sessão para erro de integração HTTP.
 *
 * @param error - Erro capturado no fluxo de serviço.
 * @throws {IntegrationError} Quando o erro é `SessionStoreUnavailableError`.
 * @throws {unknown} Relança o erro original quando não é erro de indisponibilidade do store.
 */
function rethrowSessionStoreError(error: unknown): never {
  if (error instanceof SessionStoreUnavailableError) {
    throw new IntegrationError("Session persistence layer is temporarily unavailable.", {
      cause: error.message
    });
  }

  throw error;
}
