/**
 * Arquivo: chatApi.ts
 * Funcao geral: encapsular chamadas HTTP do frontend para a API de entrevistas.
 * Descricao: define contratos tipados, normaliza erros e oferece funcoes de alto nivel para o chat.
 */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api";

export interface StartInterviewPayload {
  profession: string;
  level?: string;
}

export interface StartInterviewResponse {
  sessionId: string;
  message: string;
  maxQuestions: number;
}

export interface InterviewEvaluation {
  feedback: string;
  softSkills: {
    comunicacao: number;
    clareza: number;
    adaptabilidade: number;
    resolucao_problemas: number;
    trabalho_equipe: number;
    pensamento_critico: number;
  };
}

export interface SendMessagePayload {
  sessionId: string;
  message: string;
}

export interface SendMessageResponse {
  reply: string;
  evaluation: InterviewEvaluation;
  shouldFinalize: boolean;
  remainingQuestions: number;
}

export interface InterviewMessageStreamChunk {
  delta: string;
  accumulatedText: string;
}

export interface SendInterviewMessageStreamHandlers {
  onChunk?: (chunk: InterviewMessageStreamChunk) => void;
}

export interface FinalReport {
  summary: string;
  overallScore: number;
  approved: boolean;
  approvalStatus: "approved" | "not_approved";
  approvalThreshold: number;
  softSkills: {
    comunicacao: number;
    clareza: number;
    adaptabilidade: number;
    resolucao_problemas: number;
    trabalho_equipe: number;
    pensamento_critico: number;
  };
  strengths: string[];
  improvements: string[];
  profession: string;
  level: string;
  answeredQuestions: number;
  evaluatedAnswers: number;
}

export interface FinalizeInterviewResponse {
  report: FinalReport;
  sessionStatus: "finalized";
}

interface ApiErrorShape {
  error?: {
    code?: string;
    category?: string;
    message?: string;
    details?: unknown;
    requestId?: string;
    timestamp?: string;
  };
}

/**
 * Representa falhas retornadas pela API de entrevista no frontend.
 *
 * @property statusCode - Status HTTP associado ao erro.
 * @property code - Codigo semantico da aplicacao.
 * @property category - Categoria de erro retornada pelo backend, quando disponivel.
 * @property details - Detalhes tecnicos adicionais para depuracao.
 * @property requestId - Identificador da requisicao no backend.
 * @property timestamp - Data/hora em que o backend registrou o erro.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly category?: string;
  readonly details?: unknown;
  readonly requestId?: string;
  readonly timestamp?: string;

  // Inicializa o erro tipado para manter contrato consistente em toda a UI.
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

/**
 * Inicia uma nova simulacao de entrevista no backend.
 *
 * @param payload - Dados de abertura da sessao.
 * @param payload.profession - Profissao alvo da simulacao. Obrigatorio.
 * @param payload.level - Nivel da vaga. Opcional.
 * @returns Sessao criada com identificador, primeira pergunta e limite de perguntas.
 * @throws {ApiError} Em falhas de rede ou resposta HTTP de erro.
 */
export async function startInterview(
  payload: StartInterviewPayload
): Promise<StartInterviewResponse> {
  return postJson<StartInterviewResponse>("/chat/start", payload);
}

/**
 * Envia uma resposta do candidato para processar a rodada atual.
 *
 * @param payload - Dados da rodada atual.
 * @param payload.sessionId - Identificador da sessao ativa. Obrigatorio.
 * @param payload.message - Texto da resposta do candidato. Obrigatorio.
 * @returns Feedback, avaliacao por soft skill e estado de finalizacao da sessao.
 * @throws {ApiError} Em falhas de rede ou resposta HTTP de erro.
 */
export async function sendInterviewMessage(
  payload: SendMessagePayload
): Promise<SendMessageResponse> {
  return postJson<SendMessageResponse>("/chat/message", payload);
}

/**
 * Envia uma resposta do candidato e consome o retorno incremental do backend via SSE.
 *
 * @param payload - Dados da rodada atual.
 * @param handlers - Callbacks de progresso usados para refletir o stream na interface.
 * @returns O mesmo payload final retornado pela rota tradicional de mensagem.
 * @throws {ApiError} Em falhas de rede, erro HTTP ou stream invalido/interrompido.
 */
export async function sendInterviewMessageStream(
  payload: SendMessagePayload,
  handlers: SendInterviewMessageStreamHandlers = {}
): Promise<SendMessageResponse> {
  const response = await post("/chat/message/stream", payload);
  if (!response.ok) {
    await throwApiErrorFromResponse(response);
  }

  if (!response.body) {
    throw new ApiError("Streaming response body is not available", response.status, "STREAM_ERROR");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulatedText = "";
  let completedResponse: SendMessageResponse | null = null;

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), {
      stream: !done
    });

    const { events, remainingBuffer } = extractSseEvents(buffer, done);
    buffer = remainingBuffer;

    for (const event of events) {
      switch (event.event) {
        case "chunk": {
          const payload = parseChunkEventPayload(parseJsonSafely(event.data));
          accumulatedText = payload.text ?? `${accumulatedText}${payload.delta}`;
          handlers.onChunk?.({
            delta: payload.delta,
            accumulatedText
          });
          break;
        }
        case "complete":
          completedResponse = parseCompletedResponse(parseJsonSafely(event.data));
          accumulatedText = completedResponse.reply;
          break;
        case "error":
          throw createApiErrorFromResponseShape(parseJsonSafely(event.data) as ApiErrorShape, response.status);
        default:
          break;
      }
    }

    if (done) {
      break;
    }
  }

  if (!completedResponse) {
    throw new ApiError("Streaming response ended unexpectedly", response.status, "STREAM_ERROR");
  }

  return completedResponse;
}

/**
 * Finaliza a entrevista e solicita relatorio consolidado ao backend.
 *
 * @param sessionId - Identificador da sessao ativa. Obrigatorio.
 * @returns Relatorio final da entrevista e status de encerramento da sessao.
 * @throws {ApiError} Em falhas de rede ou resposta HTTP de erro.
 */
export async function finalizeInterview(sessionId: string): Promise<FinalizeInterviewResponse> {
  return postJson<FinalizeInterviewResponse>("/chat/finalize", { sessionId });
}

/**
 * Executa requisicao POST JSON padronizada para a API.
 *
 * @typeParam TResponse - Tipo esperado no retorno de sucesso.
 * @param path - Rota relativa da API (`/chat/start`, `/chat/message`, etc.).
 * @param payload - Corpo serializavel da requisicao.
 * @returns Payload de sucesso tipado como `TResponse`.
 * @throws {ApiError} Em falha de rede ou retorno nao-2xx do backend.
 */
async function postJson<TResponse>(path: string, payload: unknown): Promise<TResponse> {
  const response = await post(path, payload);
  if (!response.ok) {
    await throwApiErrorFromResponse(response);
  }

  const responseBody = (await parseResponseBody(response)) as TResponse | ApiErrorShape;
  return responseBody as TResponse;
}

/**
 * Faz parse condicional do corpo para JSON quando o content-type e compativel.
 *
 * @param response - Resposta HTTP retornada por `fetch`.
 * @returns Corpo parseado quando possivel; `null` em conteudo nao-JSON ou parsing invalido.
 */
async function parseResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return null;
  }

  try {
    return await response.json();
  } catch {
    return null;
  }
}

// Executa POST JSON padronizado e concentra o mapeamento de falha de rede.
async function post(path: string, payload: unknown): Promise<Response> {
  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
  } catch (error) {
    throw new ApiError(
      error instanceof Error ? error.message : "Network request failed",
      0,
      "NETWORK_ERROR"
    );
  }
}

// Converte resposta HTTP de erro no contrato padronizado de ApiError do frontend.
async function throwApiErrorFromResponse(response: Response): Promise<never> {
  const apiError = (await parseResponseBody(response)) as ApiErrorShape;
  throw createApiErrorFromResponseShape(apiError, response.status);
}

// Materializa ApiError a partir do contrato de erro devolvido pelo backend.
function createApiErrorFromResponseShape(apiError: ApiErrorShape, statusCode: number): ApiError {
  return new ApiError(
    apiError.error?.message ?? "Request failed",
    statusCode,
    apiError.error?.code ?? "API_ERROR",
    apiError.error?.details,
    apiError.error?.category,
    apiError.error?.requestId,
    apiError.error?.timestamp
  );
}

interface ParsedSseEvent {
  event: string;
  data: string;
}

// Extrai blocos completos de eventos SSE, preservando sobra parcial para a proxima leitura.
function extractSseEvents(
  buffer: string,
  flushRemainingBuffer: boolean
): { events: ParsedSseEvent[]; remainingBuffer: string } {
  const normalizedBuffer =
    flushRemainingBuffer && buffer.trim() ? `${buffer}${buffer.endsWith("\n\n") ? "" : "\n\n"}` : buffer;
  const rawBlocks = normalizedBuffer.split(/\r?\n\r?\n/);
  const remainingBuffer = flushRemainingBuffer ? "" : rawBlocks.pop() ?? "";
  const events = rawBlocks.map(parseSseEventBlock).filter((event): event is ParsedSseEvent => event !== null);

  return {
    events,
    remainingBuffer
  };
}

// Interpreta um bloco SSE simples no formato `event:` + `data:`.
function parseSseEventBlock(block: string): ParsedSseEvent | null {
  const lines = block.split(/\r?\n/);
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim();
      continue;
    }

    if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trim());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  return {
    event: eventName,
    data: dataLines.join("\n")
  };
}

// Faz parse tolerante do payload JSON carregado em cada evento SSE.
function parseJsonSafely(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// Valida o payload minimo esperado de um evento de chunk.
function parseChunkEventPayload(payload: unknown): { delta: string; text?: string } {
  if (!payload || typeof payload !== "object") {
    throw new ApiError("Streaming chunk payload is invalid", 200, "STREAM_ERROR");
  }

  const delta = (payload as { delta?: unknown }).delta;
  const text = (payload as { text?: unknown }).text;
  if (typeof delta !== "string") {
    throw new ApiError("Streaming chunk delta is invalid", 200, "STREAM_ERROR");
  }

  return {
    delta,
    text: typeof text === "string" ? text : undefined
  };
}

// Valida o payload final do stream antes de entrega-lo ao hook/UI.
function parseCompletedResponse(payload: unknown): SendMessageResponse {
  if (!payload || typeof payload !== "object") {
    throw new ApiError("Streaming completion payload is invalid", 200, "STREAM_ERROR");
  }

  const reply = (payload as { reply?: unknown }).reply;
  const evaluation = (payload as { evaluation?: unknown }).evaluation;
  const shouldFinalize = (payload as { shouldFinalize?: unknown }).shouldFinalize;
  const remainingQuestions = (payload as { remainingQuestions?: unknown }).remainingQuestions;

  if (
    typeof reply !== "string" ||
    !evaluation ||
    typeof evaluation !== "object" ||
    typeof shouldFinalize !== "boolean" ||
    typeof remainingQuestions !== "number"
  ) {
    throw new ApiError("Streaming completion payload is invalid", 200, "STREAM_ERROR");
  }

  return payload as SendMessageResponse;
}
