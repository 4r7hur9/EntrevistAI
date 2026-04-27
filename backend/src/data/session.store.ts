/**
 * Arquivo: session.store.ts
 * Funcao geral: gerenciar persistencia de sessoes e locks de processamento.
 * Descricao: implementa armazenamento em Redis ou memoria, com TTL, backoff de reconexao e controle de concorrencia.
 */
import crypto from "crypto";
import { createClient } from "redis";
import { logWarn } from "../utils/logger";
import {
  InterviewAnswer,
  InterviewEvaluation,
  InterviewQuestion,
  InterviewSession
} from "./session.types";

interface RecordRoundInput {
  expectedCurrentQuestionId: string;
  expectedAnswerCount: number;
  answerText: string;
  evaluationInput: Omit<InterviewEvaluation, "id" | "createdAt" | "questionId">;
  nextQuestionText?: string;
  setAwaitingFinalize?: boolean;
}

export type RecordRoundResult =
  | {
      status: "ok";
      answer: InterviewAnswer;
      evaluation: InterviewEvaluation;
      nextQuestion: InterviewQuestion | null;
      session: InterviewSession;
    }
  | {
      status: "session_not_found" | "state_conflict";
    };

export class SessionStoreUnavailableError extends Error {
  // Inicializa o erro de indisponibilidade mantendo o contrato de dominio da camada de sessao.
  constructor(message = "Session store unavailable") {
    super(message);
    this.name = "SessionStoreUnavailableError";
  }
}

export interface SessionProcessingLock {
  sessionId: string;
  token: string;
}

interface InMemoryProcessingLock {
  token: string;
  expiresAt: number;
}

class InterviewSessionStore {
  private static readonly redisClientFactory = createClient;
  private readonly sessions = new Map<string, InterviewSession>();
  private readonly processingLocks = new Map<string, InMemoryProcessingLock>();
  private readonly sessionTtlMs = getSessionTtlMs();
  private readonly maxSessions = getSessionMaxEntries();
  private readonly processingLockTtlMs = getSessionProcessingLockTtlMs();
  private readonly redisUrl = process.env.REDIS_URL?.trim() || "";
  private readonly redisKeyPrefix = process.env.REDIS_SESSION_PREFIX?.trim() || "entrev-ia:session:";
  private readonly redisLockKeyPrefix = `${this.redisKeyPrefix}lock:`;
  private readonly redisEnabled = Boolean(this.redisUrl) && process.env.NODE_ENV !== "test";
  private readonly redisReconnectBaseMs = getRedisReconnectBaseMs();
  private readonly redisReconnectMaxMs = getRedisReconnectMaxMs(this.redisReconnectBaseMs);
  private redisClient: ReturnType<typeof InterviewSessionStore.redisClientFactory> | null = null;
  private redisNextRetryAtMs = 0;
  private redisFailedAttempts = 0;

  // Cria uma nova sessao de entrevista e persiste a primeira pergunta da rodada inicial.
  async createSession(profession: string, level: string, firstQuestion: string): Promise<InterviewSession> {
    if (!this.redisEnabled) {
      this.purgeExpiredSessions();
      this.enforceCapacity();
    }

    const now = new Date().toISOString();
    const sessionId = crypto.randomUUID();
    const questionId = crypto.randomUUID();

    const session: InterviewSession = {
      sessionId,
      profession,
      level,
      questions: [
        {
          id: questionId,
          content: firstQuestion,
          createdAt: now
        }
      ],
      answers: [],
      evaluations: [],
      currentQuestionId: questionId,
      status: "active",
      createdAt: now,
      updatedAt: now
    };

    await this.writeSession(session);
    return session;
  }

  // Recupera uma sessao de entrevista pelo id no backend de persistencia configurado.
  async getSession(sessionId: string): Promise<InterviewSession | undefined> {
    return this.readSession(sessionId);
  }

  // Adiciona uma nova pergunta e atualiza o ponteiro da pergunta atual da sessao.
  async addQuestion(sessionId: string, questionText: string): Promise<InterviewQuestion | undefined> {
    const session = await this.readSession(sessionId);
    if (!session) {
      return undefined;
    }

    const question: InterviewQuestion = {
      id: crypto.randomUUID(),
      content: questionText,
      createdAt: new Date().toISOString()
    };

    session.questions.push(question);
    session.currentQuestionId = question.id;
    session.updatedAt = new Date().toISOString();
    await this.writeSession(session);

    return question;
  }

  // Persiste uma resposta do candidato vinculada ao id da pergunta atual.
  async addAnswer(sessionId: string, answerText: string): Promise<InterviewAnswer | undefined> {
    const session = await this.readSession(sessionId);
    if (!session) {
      return undefined;
    }

    const answer: InterviewAnswer = {
      id: crypto.randomUUID(),
      questionId: session.currentQuestionId ?? "unknown-question",
      content: answerText,
      createdAt: new Date().toISOString()
    };

    session.answers.push(answer);
    session.updatedAt = new Date().toISOString();
    await this.writeSession(session);

    return answer;
  }

  // Armazena a avaliacao da rodada vinculada a pergunta respondida.
  async addEvaluation(
    sessionId: string,
    evaluationInput: Omit<InterviewEvaluation, "id" | "createdAt">
  ): Promise<InterviewEvaluation | undefined> {
    const session = await this.readSession(sessionId);
    if (!session) {
      return undefined;
    }

    const evaluation: InterviewEvaluation = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...evaluationInput
    };

    session.evaluations.push(evaluation);
    session.updatedAt = new Date().toISOString();
    await this.writeSession(session);

    return evaluation;
  }

  // Efetiva de forma atomica a resposta, a avaliacao e a transicao para a proxima pergunta.
  async recordRound(sessionId: string, input: RecordRoundInput): Promise<RecordRoundResult> {
    if (this.redisEnabled) {
      const redisClient = await this.getRedisClient();
      if (!redisClient) {
        throw new SessionStoreUnavailableError(
          "Redis session store is temporarily unavailable during round commit"
        );
      }

      const key = this.getRedisSessionKey(sessionId);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        await redisClient.watch(key);
        const rawSession = await redisClient.get(key);
        if (!rawSession) {
          await redisClient.unwatch();
          return { status: "session_not_found" };
        }

        const session = this.parseStoredSession(rawSession, sessionId);
        if (!session) {
          await redisClient.unwatch();
          return { status: "session_not_found" };
        }

        const hasStateConflict =
          session.status !== "active" ||
          session.currentQuestionId !== input.expectedCurrentQuestionId ||
          session.answers.length !== input.expectedAnswerCount;
        if (hasStateConflict) {
          await redisClient.unwatch();
          return { status: "state_conflict" };
        }

        const mutation = this.applyRoundMutation(session, input);
        const transaction = redisClient.multi();
        transaction.set(key, JSON.stringify(session), { PX: this.sessionTtlMs });
        const execResult = await transaction.exec();
        if (execResult === null) {
          continue;
        }

        return {
          status: "ok",
          answer: mutation.answer,
          evaluation: mutation.evaluation,
          nextQuestion: mutation.nextQuestion,
          session
        };
      }

      return { status: "state_conflict" };
    }

    this.purgeExpiredSessions();
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { status: "session_not_found" };
    }

    const hasStateConflict =
      session.status !== "active" ||
      session.currentQuestionId !== input.expectedCurrentQuestionId ||
      session.answers.length !== input.expectedAnswerCount;
    if (hasStateConflict) {
      return { status: "state_conflict" };
    }

    const mutation = this.applyRoundMutation(session, input);
    this.sessions.set(sessionId, session);

    return {
      status: "ok",
      answer: mutation.answer,
      evaluation: mutation.evaluation,
      nextQuestion: mutation.nextQuestion,
      session
    };
  }

  // Marca a sessao como finalizada e persiste o novo timestamp de atualizacao.
  async finalizeSession(sessionId: string): Promise<InterviewSession | undefined> {
    const session = await this.readSession(sessionId);
    if (!session) {
      return undefined;
    }

    session.status = "finalized";
    session.updatedAt = new Date().toISOString();
    await this.writeSession(session);

    return session;
  }

  // Atualiza o status do ciclo de vida da sessao para transicoes do fluxo.
  async setStatus(
    sessionId: string,
    status: InterviewSession["status"]
  ): Promise<InterviewSession | undefined> {
    const session = await this.readSession(sessionId);
    if (!session) {
      return undefined;
    }

    session.status = status;
    session.updatedAt = new Date().toISOString();
    await this.writeSession(session);

    return session;
  }

  // Limpa sessoes e locks de processamento no mecanismo de persistencia ativo.
  async clear(): Promise<void> {
    this.sessions.clear();
    this.processingLocks.clear();

    const redisClient = await this.getRedisClient();
    if (!redisClient) {
      return;
    }

    let cursor = "0";
    do {
      const scanResult = await redisClient.scan(cursor, {
        MATCH: `${this.redisKeyPrefix}*`,
        COUNT: 200
      });
      cursor = scanResult.cursor;

      if (scanResult.keys.length > 0) {
        await redisClient.del(scanResult.keys);
      }
    } while (cursor !== "0");
  }

  // Adquire lock por sessao para evitar corrida de processamento entre requisicoes concorrentes.
  async acquireProcessingLock(sessionId: string): Promise<SessionProcessingLock | null> {
    const token = crypto.randomUUID();
    if (this.redisEnabled) {
      const redisClient = await this.getRedisClient();
      if (!redisClient) {
        throw new SessionStoreUnavailableError(
          "Redis session store is temporarily unavailable during lock acquisition"
        );
      }

      try {
        const redisResponse = await redisClient.set(this.getRedisLockKey(sessionId), token, {
          NX: true,
          PX: this.processingLockTtlMs
        });

        if (redisResponse !== "OK") {
          return null;
        }
      } catch (error) {
        throw new SessionStoreUnavailableError(
          `Redis lock acquisition failed: ${error instanceof Error ? error.message : "unknown"}`
        );
      }

      return {
        sessionId,
        token
      };
    }

    this.purgeExpiredProcessingLocks();
    if (this.processingLocks.has(sessionId)) {
      return null;
    }

    this.processingLocks.set(sessionId, {
      token,
      expiresAt: Date.now() + this.processingLockTtlMs
    });

    return {
      sessionId,
      token
    };
  }

  // Libera o lock da sessao apenas quando o token corresponde ao dono atual.
  async releaseProcessingLock(lock: SessionProcessingLock): Promise<void> {
    if (this.redisEnabled) {
      const redisClient = await this.getRedisClient();
      if (!redisClient) {
        logWarn("Skipping Redis session processing lock release because store is unavailable", {
          details: {
            sessionId: lock.sessionId
          }
        });
        return;
      }

      const lockKey = this.getRedisLockKey(lock.sessionId);
      try {
        const currentToken = await redisClient.get(lockKey);
        if (currentToken === lock.token) {
          await redisClient.del(lockKey);
        }
      } catch (error) {
        logWarn("Failed to release Redis session processing lock", {
          details: {
            sessionId: lock.sessionId,
            cause: error instanceof Error ? error.message : "unknown"
          }
        });
      }
      return;
    }

    this.purgeExpiredProcessingLocks();
    const current = this.processingLocks.get(lock.sessionId);
    if (current?.token === lock.token) {
      this.processingLocks.delete(lock.sessionId);
    }
  }

  // Aplica em memoria as mutacoes de uma rodada antes de gravar no armazenamento.
  private applyRoundMutation(
    session: InterviewSession,
    input: RecordRoundInput
  ): { answer: InterviewAnswer; evaluation: InterviewEvaluation; nextQuestion: InterviewQuestion | null } {
    const now = new Date().toISOString();
    const answer: InterviewAnswer = {
      id: crypto.randomUUID(),
      questionId: input.expectedCurrentQuestionId,
      content: input.answerText,
      createdAt: now
    };
    const evaluation: InterviewEvaluation = {
      id: crypto.randomUUID(),
      questionId: input.expectedCurrentQuestionId,
      createdAt: now,
      ...input.evaluationInput
    };

    session.answers.push(answer);
    session.evaluations.push(evaluation);

    let nextQuestion: InterviewQuestion | null = null;
    if (input.nextQuestionText) {
      nextQuestion = {
        id: crypto.randomUUID(),
        content: input.nextQuestionText,
        createdAt: now
      };
      session.questions.push(nextQuestion);
      session.currentQuestionId = nextQuestion.id;
      session.status = "active";
    } else if (input.setAwaitingFinalize) {
      session.status = "awaiting_finalize";
    }

    session.updatedAt = now;

    return {
      answer,
      evaluation,
      nextQuestion
    };
  }

  // Le uma sessao no Redis ou em memoria aplicando higienizacao por TTL quando necessario.
  private async readSession(sessionId: string): Promise<InterviewSession | undefined> {
    if (this.redisEnabled) {
      const redisClient = await this.getRedisClient();
      if (!redisClient) {
        throw new SessionStoreUnavailableError(
          "Redis session store is temporarily unavailable during session read"
        );
      }

      const rawSession = await redisClient.get(this.getRedisSessionKey(sessionId));
      if (!rawSession) {
        return undefined;
      }

      return this.parseStoredSession(rawSession, sessionId) ?? undefined;
    }

    this.purgeExpiredSessions();
    return this.sessions.get(sessionId);
  }

  // Persiste o estado da sessao no Redis ou em memoria conforme o backend ativo.
  private async writeSession(session: InterviewSession): Promise<void> {
    if (this.redisEnabled) {
      const redisClient = await this.getRedisClient();
      if (!redisClient) {
        throw new SessionStoreUnavailableError(
          "Redis session store is temporarily unavailable during session write"
        );
      }

      await redisClient.set(this.getRedisSessionKey(session.sessionId), JSON.stringify(session), {
        PX: this.sessionTtlMs
      });
      return;
    }

    this.sessions.set(session.sessionId, session);
  }

  // Retorna cliente Redis conectado com inicializacao tardia e retentativa com backoff.
  private async getRedisClient(): Promise<ReturnType<typeof InterviewSessionStore.redisClientFactory> | null> {
    if (!this.redisEnabled) {
      return null;
    }

    if (this.redisClient?.isOpen) {
      return this.redisClient;
    }

    const now = Date.now();
    if (now < this.redisNextRetryAtMs) {
      return null;
    }

    try {
      const client = createClient({
        url: this.redisUrl
      });
      client.on("error", (error: unknown) => {
        logWarn("Redis session store connection error", {
          details: {
            cause: error instanceof Error ? error.message : "unknown"
          }
        });
      });

      await client.connect();
      this.redisClient = client;
      this.redisFailedAttempts = 0;
      this.redisNextRetryAtMs = 0;
      return client;
    } catch (error) {
      this.redisClient = null;
      this.redisFailedAttempts += 1;
      const retryDelay = Math.min(
        this.redisReconnectMaxMs,
        this.redisReconnectBaseMs * 2 ** Math.max(0, this.redisFailedAttempts - 1)
      );
      this.redisNextRetryAtMs = Date.now() + retryDelay;

      logWarn("Unable to connect to Redis session store; retrying with backoff", {
        details: {
          cause: error instanceof Error ? error.message : "unknown",
          retryInMs: retryDelay
        }
      });
      return null;
    }
  }

  // Monta a chave namespaced do Redis para armazenar o payload da sessao.
  private getRedisSessionKey(sessionId: string): string {
    return `${this.redisKeyPrefix}${sessionId}`;
  }

  // Monta a chave namespaced do Redis para armazenar o lock de processamento da sessao.
  private getRedisLockKey(sessionId: string): string {
    return `${this.redisLockKeyPrefix}${sessionId}`;
  }

  // Faz parse seguro do payload serializado da sessao e protege contra dado invalido em cache.
  private parseStoredSession(rawValue: string, sessionId: string): InterviewSession | null {
    try {
      return JSON.parse(rawValue) as InterviewSession;
    } catch {
      logWarn("Invalid session payload found in Redis", {
        details: {
          sessionId
        }
      });
      return null;
    }
  }

  // Remove sessoes expiradas em memoria com base na ultima atividade e no TTL configurado.
  private purgeExpiredSessions(now = Date.now()): void {
    for (const [sessionId, session] of this.sessions.entries()) {
      const lastActivity = Date.parse(session.updatedAt);
      const isExpired = !Number.isFinite(lastActivity) || now - lastActivity > this.sessionTtlMs;
      if (isExpired) {
        this.sessions.delete(sessionId);
      }
    }
  }

  // Remove locks expirados em memoria para liberar novas operacoes na sessao.
  private purgeExpiredProcessingLocks(now = Date.now()): void {
    for (const [sessionId, lock] of this.processingLocks.entries()) {
      if (lock.expiresAt <= now) {
        this.processingLocks.delete(sessionId);
      }
    }
  }

  // Remove sessoes menos recentes quando a capacidade maxima em memoria e excedida.
  private enforceCapacity(): void {
    if (this.sessions.size < this.maxSessions) {
      return;
    }

    const orderedByLastUpdate = [...this.sessions.entries()].sort(
      ([, sessionA], [, sessionB]) => Date.parse(sessionA.updatedAt) - Date.parse(sessionB.updatedAt)
    );
    const removeCount = this.sessions.size - this.maxSessions + 1;
    for (let index = 0; index < removeCount; index += 1) {
      const entry = orderedByLastUpdate[index];
      if (entry) {
        this.sessions.delete(entry[0]);
      }
    }
  }
}

export const interviewSessionStore = new InterviewSessionStore();

// Le e limita o valor de TTL da sessao a uma faixa operacional segura.
function getSessionTtlMs(): number {
  const configured = Number(process.env.SESSION_TTL_MS ?? "7200000");
  if (!Number.isFinite(configured)) {
    return 7_200_000;
  }

  return Math.min(604_800_000, Math.max(60_000, Math.floor(configured)));
}

// Le e limita a capacidade maxima de sessoes mantidas em memoria.
function getSessionMaxEntries(): number {
  const configured = Number(process.env.SESSION_MAX_ENTRIES ?? "2000");
  if (!Number.isFinite(configured)) {
    return 2000;
  }

  return Math.min(20_000, Math.max(100, Math.floor(configured)));
}

// Le e limita o TTL do lock usado para proteger o processamento por sessao.
function getSessionProcessingLockTtlMs(): number {
  const configured = Number(process.env.SESSION_PROCESSING_LOCK_MS ?? "30000");
  if (!Number.isFinite(configured)) {
    return 30_000;
  }

  return Math.min(120_000, Math.max(1_000, Math.floor(configured)));
}

// Le e limita o atraso base usado no backoff de reconexao com Redis.
function getRedisReconnectBaseMs(): number {
  const configured = Number(process.env.REDIS_RECONNECT_BASE_MS ?? "2000");
  if (!Number.isFinite(configured)) {
    return 2_000;
  }

  return Math.min(30_000, Math.max(500, Math.floor(configured)));
}

// Le e limita o atraso maximo permitido no backoff de reconexao com Redis.
function getRedisReconnectMaxMs(baseMs: number): number {
  const configured = Number(process.env.REDIS_RECONNECT_MAX_MS ?? "30000");
  if (!Number.isFinite(configured)) {
    return Math.max(baseMs, 30_000);
  }

  return Math.max(baseMs, Math.min(300_000, Math.max(2_000, Math.floor(configured))));
}
