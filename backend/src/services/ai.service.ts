/**
 * Arquivo: ai.service.ts
 * Funcao geral: orquestrar geracao de perguntas, avaliacoes e relatorio final com IA e fallback local.
 * Descricao: encapsula prompts, parse de resposta, retries, normalizacao de score e tratamento de falhas de integracao.
 */
import { z } from "zod";
import { InterviewSession, SoftSkill, SoftSkillScores } from "../data/session.types";
import { IntegrationError } from "../utils/errors";
import { logWarn } from "../utils/logger";
import {
  buildInterviewOutcomeSummary,
  FINAL_APPROVAL_SCORE_THRESHOLD,
  getInterviewApprovalStatus,
  isInterviewApproved
} from "../utils/interview-report-policy";
import {
  buildFinalReport,
  createFirstQuestion,
  createNextQuestion,
  evaluateAnswer
} from "../utils/interview-engine";

const QUESTION_MAX_TOKENS = 240;
const ANALYSIS_MAX_TOKENS = 900;
const QUESTION_MAX_RETRIES = 2;
const EVALUATION_MAX_RETRIES = 2;
const FINAL_REPORT_MAX_RETRIES = 2;
const FEEDBACK_SENTENCE_LIMIT = 4;
const MIN_ACCEPTED_FEEDBACK_SENTENCES = 2;
const MAX_FINAL_SCORE = 10;
const MAX_WEIGHTED_SOFT_SKILL_SCORE = 1.66;
const MAX_RAW_SOFT_SKILL_SCORE = 5;
const DEFAULT_GEMINI_QUESTION_TEMPERATURE = 0.72;
const DEFAULT_GEMINI_EVALUATION_TEMPERATURE = 0.8;
const DEFAULT_GEMINI_FINAL_REPORT_TEMPERATURE = 0.68;
const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash";
const GEMINI_API_BASE_URL = (
  process.env.GEMINI_API_BASE_URL?.trim() || "https://generativelanguage.googleapis.com"
).replace(/\/+$/, "");
const GEMINI_TIMEOUT_MS = getGeminiTimeoutMs();

const evaluationSchema = z.object({
  feedback: z.string().min(3),
  softSkills: z.object({
    comunicacao: z.number().min(1).max(5),
    clareza: z.number().min(1).max(5),
    adaptabilidade: z.number().min(1).max(5),
    resolucao_problemas: z.number().min(1).max(5),
    trabalho_equipe: z.number().min(1).max(5),
    pensamento_critico: z.number().min(1).max(5)
  })
});

const reportSchema = z.object({
  summary: z.string().min(5),
  overallScore: z.number().min(0).max(10),
  softSkills: z.object({
    comunicacao: z.number().min(0).max(5),
    clareza: z.number().min(0).max(5),
    adaptabilidade: z.number().min(0).max(5),
    resolucao_problemas: z.number().min(0).max(5),
    trabalho_equipe: z.number().min(0).max(5),
    pensamento_critico: z.number().min(0).max(5)
  }),
  strengths: z.array(z.string()).min(1),
  improvements: z.array(z.string()).min(1)
});

type ParsedFinalReport = z.infer<typeof reportSchema>;

const GEMINI_EVALUATION_RESPONSE_JSON_SCHEMA = {
  type: "OBJECT",
  required: ["feedback", "softSkills"],
  properties: {
    feedback: { type: "STRING" },
    softSkills: {
      type: "OBJECT",
      required: [
        "comunicacao",
        "clareza",
        "adaptabilidade",
        "resolucao_problemas",
        "trabalho_equipe",
        "pensamento_critico"
      ],
      properties: {
        comunicacao: { type: "NUMBER" },
        clareza: { type: "NUMBER" },
        adaptabilidade: { type: "NUMBER" },
        resolucao_problemas: { type: "NUMBER" },
        trabalho_equipe: { type: "NUMBER" },
        pensamento_critico: { type: "NUMBER" }
      }
    }
  }
} as const;

const GEMINI_FINAL_REPORT_RESPONSE_JSON_SCHEMA = {
  type: "OBJECT",
  required: ["summary", "overallScore", "softSkills", "strengths", "improvements"],
  properties: {
    summary: { type: "STRING" },
    overallScore: { type: "NUMBER" },
    softSkills: {
      type: "OBJECT",
      required: [
        "comunicacao",
        "clareza",
        "adaptabilidade",
        "resolucao_problemas",
        "trabalho_equipe",
        "pensamento_critico"
      ],
      properties: {
        comunicacao: { type: "NUMBER" },
        clareza: { type: "NUMBER" },
        adaptabilidade: { type: "NUMBER" },
        resolucao_problemas: { type: "NUMBER" },
        trabalho_equipe: { type: "NUMBER" },
        pensamento_critico: { type: "NUMBER" }
      }
    },
    strengths: {
      type: "ARRAY",
      items: { type: "STRING" }
    },
    improvements: {
      type: "ARRAY",
      items: { type: "STRING" }
    }
  }
} as const;

const SKILL_LABELS: Record<keyof SoftSkillScores, string> = {
  comunicacao: "comunicação",
  clareza: "clareza",
  adaptabilidade: "adaptabilidade",
  resolucao_problemas: "resolução de problemas",
  trabalho_equipe: "trabalho em equipe",
  pensamento_critico: "pensamento crítico"
};

interface QuestionInput {
  profession: string;
  level: string;
  askedQuestions: string[];
  givenAnswers: string[];
  priorEvaluations: string[];
  focusSkill?: SoftSkill;
}

interface EvaluationInput {
  profession: string;
  level: string;
  question: string;
  answer: string;
  priorEvaluations?: string[];
  roundIndex?: number;
  focusSkill?: SoftSkill;
}

interface FinalReportInput {
  session: InterviewSession;
}

interface GeminiClientConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs: number;
}

interface GeminiGenerateInput {
  config: GeminiClientConfig;
  systemInstruction: string;
  prompt: string;
  maxOutputTokens: number;
  temperature?: number;
  responseMimeType?: "application/json" | "text/plain";
  responseSchema?: Record<string, unknown>;
}

class GeminiRequestError extends Error {
  readonly status?: number;

  // Inicializa a classe preservando o contrato de erro/dominio deste tipo.
  constructor(message: string, status?: number) {
    super(message);
    this.name = "GeminiRequestError";
    this.status = status;
  }
}

export interface CandidateEvaluation {
  feedback: string;
  softSkills: SoftSkillScores;
}

export interface ConsolidatedReport {
  summary: string;
  overallScore: number;
  approved: boolean;
  approvalStatus: "approved" | "not_approved";
  approvalThreshold: number;
  softSkills: SoftSkillScores;
  strengths: string[];
  improvements: string[];
  profession: string;
  level: string;
  answeredQuestions: number;
  evaluatedAnswers: number;
}

/**
 * Gera uma pergunta de entrevista contextualizada para a próxima rodada.
 *
 * @param input - Dados de contexto utilizados para montar o prompt e evitar repetição.
 * @param input.profession - Profissão da vaga simulada. Obrigatório.
 * @param input.level - Nível da vaga (por exemplo: `junior`, `pleno`, `senior`). Obrigatório.
 * @param input.askedQuestions - Lista de perguntas já feitas na sessão. Obrigatório.
 * @param input.givenAnswers - Lista de respostas já recebidas na sessão. Obrigatório.
 * @param input.priorEvaluations - Feedbacks recentes para calibrar a próxima pergunta. Obrigatório.
 * @param input.focusSkill - Soft skill prioritária da rodada. Opcional.
 * @returns `Promise<string>` com uma única pergunta finalizada com interrogação.
 * @throws {IntegrationError} Quando a integração com o provedor de IA falha sem condição de fallback local.
 */
export async function generateInterviewQuestion(input: QuestionInput): Promise<string> {
  const clientConfig = createGeminiClientConfig();
  if (!clientConfig) {
    return createFallbackQuestion(input);
  }

  const systemInstruction =
    "Você é um entrevistador sênior de recrutamento. Gere exatamente uma pergunta objetiva, em português do Brasil, terminando com interrogação.";

  const prompt = [
    `Profissão: ${input.profession}`,
    `Nível: ${input.level}`,
    `Perguntas já feitas: ${input.askedQuestions.join(" | ") || "nenhuma"}`,
    `Respostas anteriores: ${input.givenAnswers.join(" | ") || "nenhuma"}`,
    `Feedbacks anteriores: ${input.priorEvaluations.join(" | ") || "nenhum"}`,
    `Soft skill em foco: ${input.focusSkill ? SKILL_LABELS[input.focusSkill] : "equilibrada"}`,
    "Evite repetir tema já abordado."
  ].join("\n");

  try {
    for (let attempt = 0; attempt <= QUESTION_MAX_RETRIES; attempt += 1) {
      const generatedText = await generateGeminiText({
        config: clientConfig,
        systemInstruction,
        prompt,
        maxOutputTokens: QUESTION_MAX_TOKENS + attempt * 60,
        temperature: getGeminiTemperature(
          "GEMINI_TEMPERATURE_QUESTION",
          DEFAULT_GEMINI_QUESTION_TEMPERATURE
        )
      });

      const question = sanitizeGeneratedQuestion(generatedText);
      if (question && !isQuestionLikelyIncomplete(question)) {
        return question;
      }
    }

    return createFallbackQuestion(input);
  } catch (error) {
    if (shouldFallbackToLocal(error)) {
      logWarn("Gemini unavailable for question generation; using local fallback", {
        details: {
          cause: toErrorMessage(error)
        }
      });
      return createFallbackQuestion(input);
    }

    throw new IntegrationError("Failed to generate interview question with Gemini", {
      cause: toErrorMessage(error)
    });
  }
}

/**
 * Avalia a resposta do candidato por soft skills e retorna feedback textual.
 *
 * @param input - Dados da rodada a ser avaliada.
 * @param input.profession - Profissão da vaga em simulação. Obrigatório.
 * @param input.level - Nível da vaga. Obrigatório.
 * @param input.question - Pergunta que originou a resposta. Obrigatório.
 * @param input.answer - Resposta fornecida pelo candidato. Obrigatório.
 * @param input.priorEvaluations - Feedbacks anteriores para manter consistência de avaliação. Opcional.
 * @param input.roundIndex - Índice da rodada (base zero) para contexto analítico. Opcional.
 * @param input.focusSkill - Soft skill alvo da rodada atual. Opcional.
 * @returns `Promise<CandidateEvaluation>` com `feedback` e notas por soft skill (escala 1 a 5).
 * @throws {IntegrationError} Quando a avaliação via IA não pode ser processada e fallback não é permitido.
 */
export async function evaluateCandidateAnswer(input: EvaluationInput): Promise<CandidateEvaluation> {
  if (hasCriticalBehaviorSignal(input.answer)) {
    return buildFallbackEvaluation(input.answer, input.question, input.roundIndex, input.focusSkill);
  }

  const clientConfig = createGeminiClientConfig();
  if (!clientConfig) {
    return buildFallbackEvaluation(input.answer, input.question, input.roundIndex, input.focusSkill);
  }

  const prompt = [
    "Avalie a resposta do candidato de 1 a 5 nas soft skills: comunicacao, clareza, adaptabilidade, resolucao_problemas, trabalho_equipe, pensamento_critico.",
    "Escreva o feedback diretamente para a pessoa candidata, em segunda pessoa.",
    "Use formulacoes como 'a sua resposta' e 'voce'.",
    "Nao use expressoes em terceira pessoa como 'o candidato', 'a candidata' ou 'a resposta do candidato'.",
    "Retorne JSON puro no formato:",
    '{"feedback":string,"softSkills":{"comunicacao":number,"clareza":number,"adaptabilidade":number,"resolucao_problemas":number,"trabalho_equipe":number,"pensamento_critico":number}}',
    `Profissão: ${input.profession}`,
    `Nível: ${input.level}`,
    `Pergunta: ${input.question}`,
    `Rodada: ${typeof input.roundIndex === "number" ? input.roundIndex + 1 : "não informado"}`,
    `Foco da rodada: ${input.focusSkill ? SKILL_LABELS[input.focusSkill] : "equilibrado"}`,
    `Feedbacks recentes: ${input.priorEvaluations?.join(" | ") || "nenhum"}`,
    `Resposta: ${input.answer}`
  ].join("\n");

  try {
    for (let attempt = 0; attempt <= EVALUATION_MAX_RETRIES; attempt += 1) {
      try {
        const generatedText = await generateGeminiText({
          config: clientConfig,
          systemInstruction:
            "Você é um avaliador técnico de entrevistas. Responda apenas JSON válido em português do Brasil.",
          prompt,
          maxOutputTokens: ANALYSIS_MAX_TOKENS + attempt * 120,
          temperature: getGeminiTemperature(
            "GEMINI_TEMPERATURE_EVALUATION",
            DEFAULT_GEMINI_EVALUATION_TEMPERATURE
          ),
          responseMimeType: "application/json",
          responseSchema: GEMINI_EVALUATION_RESPONSE_JSON_SCHEMA
        });

        const parsed = parseJsonFromText(generatedText);
        const evaluation = evaluationSchema.parse(parsed);
        const feedback = normalizeEvaluationFeedback(
          evaluation.feedback,
          evaluation.softSkills,
          input.answer,
          input.focusSkill
        );

        if (!isFeedbackLikelyIncomplete(feedback)) {
          return {
            feedback,
            softSkills: evaluation.softSkills
          };
        }
      } catch (error) {
        if (error instanceof GeminiRequestError) {
          throw error;
        }
      }
    }

    return buildFallbackEvaluation(input.answer, input.question, input.roundIndex, input.focusSkill);
  } catch (error) {
    if (shouldFallbackToLocal(error)) {
      logWarn("Gemini unavailable for answer evaluation; using local fallback", {
        details: {
          cause: toErrorMessage(error)
        }
      });
      return buildFallbackEvaluation(input.answer, input.question, input.roundIndex, input.focusSkill);
    }

    throw new IntegrationError("Failed to evaluate candidate answer with Gemini", {
      cause: toErrorMessage(error)
    });
  }
}

/**
 * Consolida o relatório final da entrevista com resumo, notas e pontos de melhoria.
 *
 * @param input - Encapsula a sessão finalizada para consolidação do relatório.
 * @param input.session - Sessão completa com perguntas, respostas e avaliações. Obrigatório.
 * @returns `Promise<ConsolidatedReport>` contendo nota final (0 a 10), soft skills normalizadas,
 * destaques e melhorias.
 * @throws {IntegrationError} Quando a geração via IA falha e não há fallback aplicável.
 */
export async function generateFinalReport(input: FinalReportInput): Promise<ConsolidatedReport> {
  // Resolve configuração do provedor; sem cliente disponível, usa relatório heurístico local.
  const clientConfig = createGeminiClientConfig();
  if (!clientConfig) {
    return buildFinalReport(input.session);
  }

  // Constrói o prompt com todo o contexto da sessão para orientar a consolidação final.
  const prompt = [
    "Gere um relatório final consolidado de entrevista e retorne JSON puro no formato:",
    '{"summary":string,"overallScore":number,"softSkills":{"comunicacao":number,"clareza":number,"adaptabilidade":number,"resolucao_problemas":number,"trabalho_equipe":number,"pensamento_critico":number},"strengths":string[],"improvements":string[]}',
    "Escreva o summary diretamente para a pessoa candidata, em segunda pessoa.",
    "Use formulacoes como 'você', 'seus destaques' e 'seus pontos de melhoria'.",
    "Se strengths e improvements vierem como frases, escreva em segunda pessoa e evite expressoes como 'o candidato' ou 'a candidata'.",
    `Considere aprovado somente quem tiver nota final maior ou igual a ${FINAL_APPROVAL_SCORE_THRESHOLD.toFixed(2)}/10.`,
    `Se a nota final ficar abaixo de ${FINAL_APPROVAL_SCORE_THRESHOLD.toFixed(2)}/10, o summary nao pode soar como aprovacao.`,
    `Profissão: ${input.session.profession}`,
    `Nível: ${input.session.level}`,
    `Perguntas: ${JSON.stringify(input.session.questions.map((item) => item.content))}`,
    `Respostas: ${JSON.stringify(input.session.answers.map((item) => item.content))}`,
    `Avaliações: ${JSON.stringify(input.session.evaluations)}`,
    `Pontuação geral entre 0 e ${MAX_FINAL_SCORE}.`,
    `Cada soft skill entre 0 e ${MAX_WEIGHTED_SOFT_SKILL_SCORE}.`
  ].join("\n");

  try {
    // Reexecuta a geração quando houver saída inválida/insuficiente até o limite de tentativas.
    for (let attempt = 0; attempt <= FINAL_REPORT_MAX_RETRIES; attempt += 1) {
      try {
        const generatedText = await generateGeminiText({
          config: clientConfig,
          systemInstruction:
            "Você é um entrevistador sênior de recrutamento. Responda apenas JSON válido em português do Brasil.",
          prompt,
          maxOutputTokens: ANALYSIS_MAX_TOKENS + attempt * 180,
          temperature: getGeminiTemperature(
            "GEMINI_TEMPERATURE_FINAL_REPORT",
            DEFAULT_GEMINI_FINAL_REPORT_TEMPERATURE
          ),
          responseMimeType: "application/json",
          responseSchema: GEMINI_FINAL_REPORT_RESPONSE_JSON_SCHEMA
        });

        // Faz parse + validação estrita do JSON e converte notas para a escala final do produto.
        const parsed = parseJsonFromText(generatedText);
        const report = reportSchema.parse(parsed);
        const normalizedSoftSkills = normalizeFinalSoftSkillScores(report.softSkills);
        const overallScore = calculateFinalOverallScore(normalizedSoftSkills);
        const approved = isInterviewApproved(overallScore);
        const fallbackReport = buildFinalReport(input.session);

        return {
          summary: normalizeFinalReportSummary(report.summary, fallbackReport.summary, overallScore),
          overallScore,
          approved,
          approvalStatus: getInterviewApprovalStatus(overallScore),
          approvalThreshold: FINAL_APPROVAL_SCORE_THRESHOLD,
          softSkills: normalizedSoftSkills,
          strengths: normalizeFinalReportItems(report.strengths, fallbackReport.strengths),
          improvements: normalizeFinalReportItems(report.improvements, fallbackReport.improvements),
          profession: input.session.profession,
          level: input.session.level,
          answeredQuestions: input.session.answers.length,
          evaluatedAnswers: input.session.evaluations.length
        };
      } catch (error) {
        // Erro de transporte do Gemini interrompe o retry interno para tratamento no bloco externo.
        if (error instanceof GeminiRequestError) {
          throw error;
        }
      }
    }

    // Se todas as tentativas retornarem conteúdo inválido, degrada com fallback local.
    return buildFinalReport(input.session);
  } catch (error) {
    // Em falhas transitórias/permitidas, mantém disponibilidade entregando relatório local.
    if (shouldFallbackToLocal(error)) {
      logWarn("Gemini unavailable for final report; using local fallback", {
        details: {
          cause: toErrorMessage(error)
        }
      });
      return buildFinalReport(input.session);
    }

    // Em falhas não elegíveis para fallback, propaga erro de integração para a camada HTTP.
    throw new IntegrationError("Failed to generate final report with Gemini", {
      cause: toErrorMessage(error)
    });
  }
}

/**
 * Resolve a configuração efetiva do cliente Gemini a partir do ambiente.
 *
 * Regras:
 * - Em `NODE_ENV=test`, sempre retorna `null`.
 * - Sem `GEMINI_API_KEY`, retorna `null` em modo flexível.
 * - Sem `GEMINI_API_KEY` e com `STRICT_AI_MODE=true`, lança erro de integração.
 *
 * @returns Configuração do cliente Gemini ou `null` quando o fallback local deve ser usado.
 * @throws {IntegrationError} Quando `STRICT_AI_MODE=true` e a chave `GEMINI_API_KEY` não está configurada.
 */
function createGeminiClientConfig(): GeminiClientConfig | null {
  if (process.env.NODE_ENV === "test") {
    return null;
  }

  const strictAiModeEnabled = isStrictAiModeEnabled();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    if (strictAiModeEnabled) {
      throw new IntegrationError("STRICT_AI_MODE is enabled but GEMINI_API_KEY is not configured.");
    }

    return null;
  }

  return {
    apiKey,
    model: DEFAULT_GEMINI_MODEL,
    baseUrl: GEMINI_API_BASE_URL,
    timeoutMs: GEMINI_TIMEOUT_MS
  };
}

// Fornece pergunta local deterministica como fallback quando o provedor esta indisponivel.
function createFallbackQuestion(input: QuestionInput): string {
  const fallbackQuestionIndex = input.askedQuestions.length;
  if (fallbackQuestionIndex === 0) {
    return createFirstQuestion(input.profession, input.level);
  }

  return (
    createNextQuestion(fallbackQuestionIndex) ??
    "Descreva um aprendizado recente e como pretende aplicá-lo em contexto profissional."
  );
}

// Normaliza o payload de soft skills do provedor para os limites ponderados usados na UI.
function normalizeFinalSoftSkillScores(scores: ParsedFinalReport["softSkills"]): SoftSkillScores {
  return {
    comunicacao: normalizeFinalSoftSkillScore(scores.comunicacao),
    clareza: normalizeFinalSoftSkillScore(scores.clareza),
    adaptabilidade: normalizeFinalSoftSkillScore(scores.adaptabilidade),
    resolucao_problemas: normalizeFinalSoftSkillScore(scores.resolucao_problemas),
    trabalho_equipe: normalizeFinalSoftSkillScore(scores.trabalho_equipe),
    pensamento_critico: normalizeFinalSoftSkillScore(scores.pensamento_critico)
  };
}

// Converte uma nota bruta de skill para escala ponderada com duas casas decimais.
function normalizeFinalSoftSkillScore(score: number): number {
  if (score <= MAX_WEIGHTED_SOFT_SKILL_SCORE) {
    return roundToTwoDecimals(Math.max(0, score));
  }

  const normalizedScore = (Math.max(0, Math.min(MAX_RAW_SOFT_SKILL_SCORE, score)) /
    MAX_RAW_SOFT_SKILL_SCORE) *
    MAX_WEIGHTED_SOFT_SKILL_SCORE;

  return roundToTwoDecimals(normalizedScore);
}

// Calcula a nota final somando skills ponderadas com teto no maximo configurado.
function calculateFinalOverallScore(scores: SoftSkillScores): number {
  const weightedSum = Object.values(scores).reduce((total, current) => total + current, 0);
  return roundToTwoDecimals(Math.min(MAX_FINAL_SCORE, weightedSum));
}

// Arredonda valores numericos para duas casas decimais para estabilizar a pontuacao.
function roundToTwoDecimals(value: number): number {
  return Number(value.toFixed(2));
}

/**
 * Executa uma chamada `generateContent` no Gemini e retorna apenas o texto consolidado.
 *
 * @param input - Dados completos da requisição ao provedor.
 * @param input.config - Credenciais e parâmetros de conexão (modelo, URL base, timeout). Obrigatório.
 * @param input.systemInstruction - Instrução de sistema enviada ao modelo. Obrigatório.
 * @param input.prompt - Prompt de usuário com contexto da rodada. Obrigatório.
 * @param input.maxOutputTokens - Limite máximo de tokens de saída. Obrigatório.
 * @param input.temperature - Temperatura de geração. Opcional; padrão `0.65`.
 * @returns `Promise<string>` com o conteúdo textual retornado pelo provedor.
 * @throws {GeminiRequestError} Em timeout, erro HTTP, payload inválido ou resposta vazia do provedor.
 */
async function generateGeminiText(input: GeminiGenerateInput): Promise<string> {
  const endpoint =
    `${input.config.baseUrl}/v1beta/models/` + `${encodeURIComponent(input.config.model)}:generateContent`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), input.config.timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": input.config.apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: input.systemInstruction }]
        },
        contents: [
          {
            role: "user",
            parts: [{ text: input.prompt }]
          }
        ],
        generationConfig: {
          maxOutputTokens: input.maxOutputTokens,
          temperature: input.temperature ?? 0.65,
          ...(input.responseMimeType
            ? {
                responseMimeType: input.responseMimeType
              }
            : {}),
          ...(input.responseSchema
            ? {
                responseSchema: input.responseSchema
              }
            : {})
        }
      }),
      signal: controller.signal
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new GeminiRequestError(
        `Gemini request failed (${response.status}): ${extractGeminiErrorMessage(responseText)}`,
        response.status
      );
    }

    const parsedResponse = parseJsonSafely(responseText);
    const generatedText = extractGeminiText(parsedResponse);
    if (!generatedText) {
      throw new GeminiRequestError("Gemini returned empty content");
    }

    return generatedText;
  } catch (error) {
    if (isAbortError(error)) {
      throw new GeminiRequestError("Gemini request timed out", 408);
    }

    if (error instanceof GeminiRequestError) {
      throw error;
    }

    throw new GeminiRequestError(`Gemini request failed: ${toErrorMessage(error)}`);
  } finally {
    clearTimeout(timeoutId);
  }
}

// Faz parse do JSON retornado pelo modelo com fallback para conteudo encapsulado.
function parseJsonFromText(text: string): unknown {
  const normalizedText = normalizeText(text);
  if (!normalizedText) {
    throw new IntegrationError("Gemini returned an empty JSON payload");
  }

  try {
    return JSON.parse(normalizedText);
  } catch {
    const match = normalizedText.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new IntegrationError("Unable to parse JSON payload returned by Gemini");
    }

    return JSON.parse(match[0]);
  }
}

// Tenta converter para JSON e retorna null quando o payload e invalido.
function parseJsonSafely(text: string): unknown {
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Extrai partes textuais da estrutura de candidatos da resposta do Gemini.
function extractGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return "";
  }

  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return "";
  }

  const firstCandidate = candidates[0] as {
    content?: {
      parts?: Array<{ text?: unknown }>;
    };
  };
  const parts = firstCandidate.content?.parts;
  if (!Array.isArray(parts)) {
    return "";
  }

  return parts
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("\n")
    .trim();
}

// Deriva mensagens de erro do provedor a partir do payload HTTP de falha do Gemini.
function extractGeminiErrorMessage(responseText: string): string {
  const parsed = parseJsonSafely(responseText) as
    | {
        error?: {
          message?: string;
          status?: string;
        };
      }
    | null;

  if (parsed?.error?.message) {
    return parsed.error.message;
  }

  return normalizeText(responseText) || "Unknown Gemini API error";
}

// Decide se heuristicas locais podem substituir falhas do provedor para manter resiliencia.
function shouldFallbackToLocal(error: unknown): boolean {
  const strictAiModeEnabled = isStrictAiModeEnabled();
  const status = extractErrorStatusCode(error);
  if (status === 401 || status === 403) {
    return !strictAiModeEnabled;
  }

  if (status === 408 || status === 429) {
    return true;
  }

  if (status !== null && status >= 500) {
    return true;
  }

  const message = toErrorMessage(error).toLowerCase();
  return (
    message.includes("quota") ||
    message.includes("billing") ||
    message.includes("rate limit") ||
    message.includes("resource_exhausted") ||
    message.includes("timed out") ||
    message.includes("timeout") ||
    message.includes("network") ||
    (message.includes("api key") && !strictAiModeEnabled)
  );
}

// Le no ambiente a flag de politica estrita para uso do provedor.
function isStrictAiModeEnabled(): boolean {
  return process.env.STRICT_AI_MODE?.trim().toLowerCase() === "true";
}

// Extrai codigo de status HTTP-like de objetos de erro heterogeneos.
function extractErrorStatusCode(error: unknown): number | null {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
  ) {
    return (error as { status: number }).status;
  }

  if (
    error &&
    typeof error === "object" &&
    "statusCode" in error &&
    typeof (error as { statusCode?: unknown }).statusCode === "number"
  ) {
    return (error as { statusCode: number }).statusCode;
  }

  return null;
}

// Detecta erros de cancelamento por timeout gerados pelo AbortController.
function isAbortError(error: unknown): boolean {
  return (
    error instanceof DOMException
      ? error.name === "AbortError"
      : error instanceof Error
        ? error.name === "AbortError"
        : false
  );
}

// Remove wrappers de markdown e limpa o texto gerado antes de parsear/exibir.
function normalizeText(text: string | undefined): string {
  return (text ?? "").replace(/```json|```/g, "").trim();
}

// Normaliza erros desconhecidos em uma mensagem de texto segura.
function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "Unknown integration error";
}

// Le e limita o timeout do Gemini para evitar configuracao insegura em runtime.
function getGeminiTimeoutMs(): number {
  const configuredValue = Number(process.env.GEMINI_TIMEOUT_MS ?? "15000");
  if (!Number.isFinite(configuredValue)) {
    return 15000;
  }

  return Math.min(60000, Math.max(3000, Math.floor(configuredValue)));
}

// Le e limita temperaturas por fluxo para permitir ajuste fino via .env.
function getGeminiTemperature(envVarName: string, fallbackValue: number): number {
  const configuredValue = Number(process.env[envVarName] ?? "");
  if (!Number.isFinite(configuredValue)) {
    return fallbackValue;
  }

  return Math.min(2, Math.max(0, configuredValue));
}

// Limpa e valida o feedback da avaliacao, com fallback quando a saida estiver fraca.
function normalizeEvaluationFeedback(
  feedback: string,
  scores: SoftSkillScores,
  answerText: string,
  focusSkill?: SoftSkill
): string {
  const sanitizedFeedback = normalizeText(feedback)
    .replace(/^feedback\s*[:\-]\s*/i, "")
    .replace(/\bpr[oó]xima pergunta\s*[:\-].*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const secondPersonFeedback = convertFeedbackToSecondPerson(sanitizedFeedback);

  const sentences = splitSentences(secondPersonFeedback);
  const selectedSentences = sentences
    .filter((sentence) => sentence.length >= 16)
    .slice(0, FEEDBACK_SENTENCE_LIMIT);
  const candidateFeedback = selectedSentences.join(" ").trim();

  if (
    selectedSentences.length >= MIN_ACCEPTED_FEEDBACK_SENTENCES &&
    !isFeedbackLikelyIncomplete(candidateFeedback)
  ) {
    return candidateFeedback;
  }

  if (!isFeedbackLikelyIncomplete(secondPersonFeedback)) {
    return secondPersonFeedback;
  }

  return buildFallbackFeedbackText(scores, answerText, focusSkill);
}

// Reescreve formulacoes comuns de terceira pessoa para segunda pessoa antes da exibicao.
function convertFeedbackToSecondPerson(feedback: string): string {
  if (!feedback) {
    return feedback;
  }

  return feedback
    .replace(/\ba resposta d[ao] candidat[oa]\b/gi, "a sua resposta")
    .replace(/\ba resposta da pessoa candidata\b/gi, "a sua resposta")
    .replace(/\bessa resposta d[ao] candidat[oa]\b/gi, "essa sua resposta")
    .replace(/\bessa resposta da pessoa candidata\b/gi, "essa sua resposta")
    .replace(/\bpara o candidato\b/gi, "para você")
    .replace(/\bpara a candidata\b/gi, "para você")
    .replace(/\bpara a pessoa candidata\b/gi, "para você")
    .replace(/\bao candidato\b/gi, "a você")
    .replace(/\bà candidata\b/gi, "a você")
    .replace(/\bà pessoa candidata\b/gi, "a você")
    .replace(/\bo candidato\b/gi, "você")
    .replace(/\ba candidata\b/gi, "você")
    .replace(/\ba pessoa candidata\b/gi, "você")
    .replace(/^você\b/i, "Você")
    .replace(/^Resposta\b/i, "A sua resposta")
    .replace(/^A resposta\b/i, "A sua resposta")
    .replace(/^a sua resposta\b/i, "A sua resposta")
    .replace(/^essa sua resposta\b/i, "Essa sua resposta")
    .replace(/\s+/g, " ")
    .trim();
}

// Normaliza o resumo final para segunda pessoa e cai para fallback quando vier vazio ou fraco.
function normalizeFinalReportSummary(
  summary: string,
  fallbackSummary: string,
  overallScore: number
): string {
  const sanitizedSummary = convertFeedbackToSecondPerson(
    normalizeText(summary)
      .replace(/\s+/g, " ")
      .trim()
  );
  const outcomeSummary = buildInterviewOutcomeSummary(overallScore);

  if (sanitizedSummary.length >= 24 && /[.!?]$/.test(sanitizedSummary)) {
    const contentWithoutOutcome = harmonizeFinalReportOutcomeLanguage(
      sanitizedSummary.replace(/^resultado final\s*:\s*.*?[.!?]\s*/i, "").trim(),
      overallScore
    )
      .replace(/^resultado final\s*:\s*.*?[.!?]\s*/i, "")
      .trim();
    return [outcomeSummary, contentWithoutOutcome].filter(Boolean).join(" ");
  }

  return fallbackSummary;
}

// Evita contradicoes no resumo final quando a nota calculada diverge do texto gerado pelo modelo.
function harmonizeFinalReportOutcomeLanguage(summary: string, overallScore: number): string {
  const approved = isInterviewApproved(overallScore);

  if (approved) {
    return summary.replace(/\bn[aã]o foi aprovad[oa]\b/gi, "foi aprovado");
  }

  return summary.replace(/\bfoi aprovad[oa]\b/gi, "não foi aprovado");
}

// Normaliza listas do relatorio para evitar frases em terceira pessoa ou itens vazios.
function normalizeFinalReportItems(items: string[], fallbackItems: string[]): string[] {
  const normalizedItems = items
    .map((item) =>
      convertFeedbackToSecondPerson(
        normalizeText(item)
          .replace(/^[-*]\s+/, "")
          .replace(/\s+/g, " ")
          .trim()
      )
    )
    .filter((item) => item.length >= 2)
    .slice(0, Math.max(fallbackItems.length, 1));

  return normalizedItems.length > 0 ? normalizedItems : fallbackItems;
}

// Divide o feedback em frases candidatas usadas pelos filtros de qualidade.
function splitSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }

  return normalized
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

// Monta feedback deterministico em estilo coaching com sinais de nota e pistas da resposta.
function buildFallbackFeedbackText(
  scores: SoftSkillScores,
  answerText: string,
  focusSkill?: SoftSkill
): string {
  const orderedSkills = Object.keys(scores).sort(
    (skillA, skillB) => scores[skillB as keyof SoftSkillScores] - scores[skillA as keyof SoftSkillScores]
  ) as Array<keyof SoftSkillScores>;

  const strongestSkill = orderedSkills[0];
  const weakestSkill = orderedSkills[orderedSkills.length - 1];
  const secondWeakestSkill = orderedSkills[orderedSkills.length - 2];
  const normalizedAnswer = normalizeForMatching(answerText);

  const hasTeamSignal = containsAny(normalizedAnswer, ["time", "equipe", "colabor", "alinh"]);
  const hasExampleSignal = containsAny(normalizedAnswer, ["exemplo", "situacao", "cenario", "resultado"]);
  const focusLabel = focusSkill ? SKILL_LABELS[focusSkill] : "equilíbrio geral";

  return [
    "A sua resposta foi consistente para o contexto da entrevista, com espaço para aprofundar evidências.",
    `Seu principal destaque foi ${SKILL_LABELS[strongestSkill]}, ${hasExampleSignal ? "com sinais práticos" : "ainda com poucos exemplos concretos"}.`,
    hasTeamSignal
      ? "Você também trouxe colaboração com o time de forma positiva."
      : "Faltou detalhar melhor sua colaboração com o time.",
    `Para evoluir mais rápido, aprofunde ${SKILL_LABELS[weakestSkill]} e ${SKILL_LABELS[secondWeakestSkill]} com contexto, decisão e impacto; nesta rodada, o foco era ${focusLabel}.`
  ].join(" ");
}

// Cria um payload local de avaliacao quando o provedor estiver indisponivel.
function buildFallbackEvaluation(
  answerText: string,
  questionText = "",
  roundIndex?: number,
  focusSkill?: SoftSkill
): CandidateEvaluation {
  const fallbackEvaluation = evaluateAnswer(answerText, questionText, {
    roundIndex,
    focusSkill
  });

  return {
    ...fallbackEvaluation,
    feedback: normalizeEvaluationFeedback(
      fallbackEvaluation.feedback,
      fallbackEvaluation.softSkills,
      answerText,
      focusSkill
    )
  };
}

// Detecta sinais de conduta insegura que forcam fluxo deterministico de baixo risco.
function hasCriticalBehaviorSignal(answerText: string): boolean {
  const normalized = normalizeForMatching(answerText);

  return containsAny(normalized, [
    "murro",
    "soco",
    "agredir",
    "agress",
    "bater",
    "violencia",
    "ameaca",
    "ameacar",
    "xingar",
    "humilhar",
    "ofender",
    "fraudar",
    "fraude",
    "mentir",
    "propina",
    "suborno"
  ]);
}

// Normaliza texto para comparacao sem sensibilidade a acentos e caixa de letras.
function normalizeForMatching(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Verifica se o texto normalizado contem algum termo da lista configurada.
function containsAny(text: string, terms: string[]): boolean {
  return terms.some((term) => text.includes(term));
}

// Marca feedback truncado ou fraco que deve acionar texto de fallback.
function isFeedbackLikelyIncomplete(feedback: string): boolean {
  const normalized = feedback.trim().toLowerCase();
  if (!normalized) {
    return true;
  }

  if (normalized.length < 55) {
    return true;
  }

  if (!/[.!?]$/.test(normalized) || /[,:;]$/.test(normalized)) {
    return true;
  }

  if (normalized.includes("proxima pergunta") || normalized.includes("próxima pergunta")) {
    return true;
  }

  const withoutTerminalPunctuation = normalized.replace(/[.!?]+$/, "");
  return /(?:^|\s)(que|como|quando|onde|para|de|em|com|por|se|um|uma|o|a|os|as)$/.test(
    withoutTerminalPunctuation
  );
}

// Sanitiza a saida do modelo para manter apenas uma pergunta limpa de entrevista.
function sanitizeGeneratedQuestion(text: string): string {
  const normalized = normalizeText(text)
    .replace(/^pr[oó]xima pergunta\s*[:\-]\s*/i, "")
    .replace(/^pergunta\s*[:\-]\s*/i, "")
    .replace(/^[-*]\s+/, "")
    .replace(/^["'`]/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return "";
  }

  const firstQuestionMarkIndex = normalized.indexOf("?");
  if (firstQuestionMarkIndex >= 0) {
    return normalized.slice(0, firstQuestionMarkIndex + 1).trim();
  }

  return normalized;
}

// Detecta perguntas curtas demais ou sintaticamente incompletas.
function isQuestionLikelyIncomplete(question: string): boolean {
  const normalized = question.trim().toLowerCase();
  if (!normalized) {
    return true;
  }

  if (normalized.length < 22) {
    return true;
  }

  if (!normalized.endsWith("?")) {
    return true;
  }

  if (/[,:;]$/.test(normalized)) {
    return true;
  }

  const withoutTerminalPunctuation = normalized.replace(/[.!?]+$/, "");
  return /(?:^|\s)(que|como|quando|onde|para|de|em|com|por|se|um|uma|o|a|os|as)$/.test(
    withoutTerminalPunctuation
  );
}
