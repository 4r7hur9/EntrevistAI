/**
 * Arquivo: profession-policy.ts
 * Funcao geral: avaliar se a profissao pode ser simulada no contexto corporativo.
 * Descricao: combina regras deterministicas, heuristicas locais, cache e classificacao externa
 * para aceitar ou bloquear o inicio da entrevista com resiliencia operacional.
 */
import { z } from "zod";
import { IntegrationError } from "./errors";
import { logWarn } from "./logger";

interface ProfessionRestrictionRule {
  category: "operacao_regulada" | "cargo_eletivo" | "carreira_concurso";
  keywords: string[];
  explanation: string;
}

export interface ProfessionPolicyDecision {
  supported: boolean;
  category?: ProfessionRestrictionRule["category"];
  matchedKeyword?: string;
  message?: string;
}

interface ProfessionValidationResult {
  supported: boolean;
  reason: string;
  source: "local" | "provider" | "provider_fallback" | "cache";
}

interface LocalProfessionAssessment {
  kind: "supported" | "unsupported" | "uncertain";
  reason: string;
  fallbackSupported: boolean;
}

interface ProfessionValidationCacheEntry {
  result: ProfessionValidationResult;
  expiresAt: number;
}

const DEFAULT_UNSUPPORTED_PROFESSION_REASON =
  "Essa entrada nao representa uma profissao corporativa normalmente selecionada por entrevista de emprego.";
const LOCAL_FALLBACK_SUPPORTED_REASON =
  "Profissao plausivel aceita por heuristica local devido indisponibilidade temporaria do classificador.";

const PROFESSION_VALIDATION_RESPONSE_SCHEMA = z.object({
  supported: z.boolean(),
  reason: z.string().trim().min(1).max(280)
});

const PROFESSION_VALIDATION_RESPONSE_JSON_SCHEMA = {
  type: "OBJECT",
  required: ["supported", "reason"],
  properties: {
    supported: { type: "BOOLEAN" },
    reason: { type: "STRING" }
  }
} as const;

const PROFESSION_VALIDATION_CACHE = new Map<string, ProfessionValidationCacheEntry>();

const RESTRICTION_RULES: ProfessionRestrictionRule[] = [
  {
    category: "operacao_regulada",
    keywords: [
      "piloto",
      "copiloto",
      "comandante de aeronave",
      "aeronauta",
      "controlador de voo",
      "controlador de trafego aereo"
    ],
    explanation:
      "essa carreira depende de licencas tecnicas, certificacoes e checagens operacionais especificas"
  },
  {
    category: "cargo_eletivo",
    keywords: [
      "politico",
      "vereador",
      "prefeito",
      "governador",
      "senador",
      "deputado",
      "presidente",
      "ministro de estado"
    ],
    explanation:
      "a entrada nessa area acontece por eleicao, articulacao politica e estrategia publica, nao por entrevista tradicional de vaga"
  },
  {
    category: "carreira_concurso",
    keywords: [
      "desembargador",
      "magistrado",
      "juiz",
      "juiza",
      "promotor",
      "promotora",
      "procurador da republica",
      "procurador do estado",
      "procurador municipal",
      "procurador federal",
      "defensor publico",
      "defensora publica",
      "delegado",
      "delegada",
      "escrivao de policia",
      "investigador de policia",
      "agente da policia federal",
      "perito criminal",
      "papiloscopista",
      "oficial de justica",
      "analista judiciario",
      "tecnico judiciario",
      "policial militar",
      "policial civil",
      "bombeiro militar",
      "militar",
      "procurador",
      "auditor fiscal"
    ],
    explanation: "essas carreiras normalmente seguem concurso publico e etapas formais de aprovacao"
  }
];

const CORPORATE_PROFESSION_KEYWORDS = [
  "desenvolvedor",
  "frontend",
  "front-end",
  "backend",
  "back-end",
  "developer",
  "engenheiro",
  "engenheiro de software",
  "engineer",
  "software engineer",
  "analista",
  "analyst",
  "cientista de dados",
  "data scientist",
  "qa",
  "tester",
  "product manager",
  "gerente de produto",
  "designer",
  "ux",
  "ui",
  "devops",
  "arquiteto",
  "consultor",
  "coordenador",
  "gerente",
  "especialista",
  "assistente",
  "estagiario",
  "marketing",
  "vendas",
  "sales",
  "recursos humanos",
  "rh",
  "financeiro",
  "contabil",
  "contador",
  "corretor",
  "recrutador",
  "headhunter",
  "vendedor",
  "executivo",
  "representante",
  "tecnico",
  "supervisor",
  "lider",
  "product owner",
  "scrum master",
  "sre",
  "administrador",
  "advogado",
  "suporte",
  "atendimento",
  "comprador",
  "copywriter",
  "redator",
  "compliance",
  "officer",
  "customer success",
  "pesquisador",
  "researcher",
  "operations",
  "operacoes",
  "comercial",
  "eventos",
  "planejamento",
  "bi",
  "business intelligence"
] as const;

const NON_PROFESSION_TERMS = [
  "banana",
  "nada",
  "nenhuma",
  "nenhum",
  "teste",
  "abc",
  "xyz",
  "oi",
  "ola",
  "sim",
  "nao",
  "não"
] as const;

const CONNECTOR_TOKENS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "para",
  "com",
  "jr",
  "sr",
  "junior",
  "pleno",
  "senior"
]);

const PROFESSION_LIKE_TOKEN_PATTERN =
  /(?:ador|adora|edor|edora|ista|nte|tor|tora|eiro|eira|ario|aria|logo|loga|ico|ica|ente|or|ora)$/i;

/**
 * Valida se a profissao informada e elegivel para simulacao de entrevista corporativa.
 *
 * Regras:
 * - Primeiro aplica bloqueios deterministas.
 * - Depois usa heuristicas locais para aprovar ou rejeitar casos de alta confianca.
 * - Casos ambiguos usam cache e, quando necessario, classificador externo.
 * - Falhas recuperaveis do classificador degradam para heuristica local em vez de derrubar o fluxo.
 *
 * @param profession - Texto informado pelo usuario para profissao/cargo.
 * @returns Decisao de suporte com mensagem de motivo quando nao suportado.
 * @throws {IntegrationError} Apenas para configuracoes invalidas do provedor.
 */
export async function evaluateProfessionForInterview(profession: string): Promise<ProfessionPolicyDecision> {
  const normalizedProfession = normalizeProfession(profession);
  if (!normalizedProfession) {
    return { supported: true };
  }

  const deterministicRestriction = evaluateDeterministicRestriction(normalizedProfession);
  if (deterministicRestriction) {
    return deterministicRestriction;
  }

  const cachedValidation = getCachedProfessionValidation(normalizedProfession);
  if (cachedValidation) {
    return toProfessionPolicyDecision(cachedValidation);
  }

  const localAssessment = assessProfessionLocally(normalizedProfession);
  if (localAssessment.kind !== "uncertain") {
    const localValidationResult = createProfessionValidationResult(
      localAssessment.kind === "supported",
      localAssessment.reason,
      "local"
    );
    cacheProfessionValidation(normalizedProfession, localValidationResult);
    return toProfessionPolicyDecision(localValidationResult);
  }

  const validation = await validateUncertainProfession(profession, normalizedProfession, localAssessment);
  cacheProfessionValidation(normalizedProfession, validation);
  return toProfessionPolicyDecision(validation);
}

// Limpa o cache local para testes e para cenarios de reinicializacao controlada.
export function clearProfessionValidationCache(): void {
  PROFESSION_VALIDATION_CACHE.clear();
}

// Aplica bloqueios deterministas para carreiras fora do escopo de entrevista corporativa.
function evaluateDeterministicRestriction(normalizedProfession: string): ProfessionPolicyDecision | null {
  for (const rule of RESTRICTION_RULES) {
    for (const keyword of rule.keywords) {
      if (!normalizedProfession.includes(keyword)) {
        continue;
      }

      return {
        supported: false,
        category: rule.category,
        matchedKeyword: keyword,
        message: buildUnsupportedProfessionMessage(rule.explanation)
      };
    }
  }

  return null;
}

// Resolve rapidamente casos de alta confianca sem depender do provedor externo.
function assessProfessionLocally(normalizedProfession: string): LocalProfessionAssessment {
  const words = normalizedProfession.split(/\s+/).filter(Boolean);
  const isSingleNoiseTerm =
    words.length === 1 && NON_PROFESSION_TERMS.some((term) => term === normalizedProfession);
  if (isSingleNoiseTerm) {
    return {
      kind: "unsupported",
      reason: DEFAULT_UNSUPPORTED_PROFESSION_REASON,
      fallbackSupported: false
    };
  }

  if (words.length > 8) {
    return {
      kind: "unsupported",
      reason: "Informe um cargo ou profissao objetiva, sem frase longa.",
      fallbackSupported: false
    };
  }

  if (!containsOnlyProfessionLikeCharacters(normalizedProfession)) {
    return {
      kind: "unsupported",
      reason: DEFAULT_UNSUPPORTED_PROFESSION_REASON,
      fallbackSupported: false
    };
  }

  const hasCorporateKeyword = CORPORATE_PROFESSION_KEYWORDS.some((keyword) =>
    containsKeyword(normalizedProfession, keyword)
  );
  if (hasCorporateKeyword) {
    return {
      kind: "supported",
      reason: "Profissao corporativa normalmente selecionada por entrevista de emprego.",
      fallbackSupported: true
    };
  }

  if (looksLikePlausibleProfession(words)) {
    return {
      kind: "uncertain",
      reason: LOCAL_FALLBACK_SUPPORTED_REASON,
      fallbackSupported: true
    };
  }

  return {
    kind: "unsupported",
    reason: DEFAULT_UNSUPPORTED_PROFESSION_REASON,
    fallbackSupported: false
  };
}

// Resolve casos ambiguos via mock local ou classificador externo com degradacao controlada.
async function validateUncertainProfession(
  profession: string,
  normalizedProfession: string,
  localAssessment: LocalProfessionAssessment
): Promise<ProfessionValidationResult> {
  const providerMode = getProfessionValidationProviderMode();
  if (providerMode === "mock") {
    return createProfessionValidationResult(
      localAssessment.fallbackSupported,
      localAssessment.fallbackSupported ? LOCAL_FALLBACK_SUPPORTED_REASON : DEFAULT_UNSUPPORTED_PROFESSION_REASON,
      "local"
    );
  }

  try {
    return await validateProfessionWithGeminiProvider(profession);
  } catch (error) {
    const fallbackValidation = createProfessionValidationResult(
      localAssessment.fallbackSupported,
      localAssessment.fallbackSupported ? LOCAL_FALLBACK_SUPPORTED_REASON : DEFAULT_UNSUPPORTED_PROFESSION_REASON,
      "provider_fallback"
    );

    logWarn("Profession validation provider unavailable; using local fallback", {
      details: {
        cause: extractProfessionValidationErrorCause(error),
        responsePreview: extractProfessionValidationErrorPreview(error),
        normalizedProfession,
        fallbackSupported: fallbackValidation.supported
      }
    });

    return fallbackValidation;
  }
}

// Consulta o Gemini para classificar se a profissao e entrevistavel e processa JSON estrito.
async function validateProfessionWithGeminiProvider(
  profession: string
): Promise<ProfessionValidationResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new IntegrationError("Profession validation provider unavailable", {
      cause: "GEMINI_API_KEY is missing"
    });
  }

  const baseUrl = getGeminiApiBaseUrl();
  const model = getProfessionValidationModel();
  const timeoutMs = getProfessionValidationTimeoutMs();

  const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: "Voce e um classificador de cargos para RH. Responda apenas JSON valido, sem markdown."
            }
          ]
        },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: [
                  "Classifique se o texto representa uma profissao ou cargo do mercado corporativo normalmente selecionado por entrevista de emprego.",
                  'Responda JSON estrito no formato: {"supported": boolean, "reason": string}.',
                  "Se nao for profissao corporativa entrevistavel, supported deve ser false e reason deve explicar objetivamente em uma frase curta.",
                  `Texto informado: ${profession}`
                ].join("\n")
              }
            ]
          }
        ],
        generationConfig: {
          maxOutputTokens: 220,
          temperature: getProfessionValidationTemperature(),
          responseMimeType: "application/json",
          responseSchema: PROFESSION_VALIDATION_RESPONSE_JSON_SCHEMA
        }
      }),
      signal: controller.signal
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new IntegrationError("Profession validation provider unavailable", {
        status: response.status,
        cause: extractGeminiErrorMessage(responseText)
      });
    }

    const generatedText = extractGeminiText(parseJsonSafely(responseText));
    if (!generatedText) {
      throw new IntegrationError("Profession validation provider unavailable", {
        cause: "empty provider response"
      });
    }

    const parsedOutput = PROFESSION_VALIDATION_RESPONSE_SCHEMA.parse(
      parseJsonFromGeneratedText(generatedText)
    );

    return createProfessionValidationResult(parsedOutput.supported, parsedOutput.reason, "provider");
  } catch (error) {
    if (error instanceof IntegrationError) {
      throw error;
    }

    if (isAbortError(error)) {
      throw new IntegrationError("Profession validation provider unavailable", {
        cause: "request timed out"
      });
    }

    throw new IntegrationError("Profession validation provider unavailable", {
      cause: toErrorMessage(error)
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

// Faz parse de JSON a partir do texto do provedor, incluindo fallback para blocos markdown.
function parseJsonFromGeneratedText(text: string): unknown {
  const sanitizedText = text.replace(/```json|```/g, "").trim();

  try {
    return JSON.parse(sanitizedText);
  } catch {
    const jsonMatch = sanitizedText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new IntegrationError("Profession validation provider unavailable", {
        cause: "invalid JSON payload",
        responsePreview: createTextPreview(sanitizedText)
      });
    }

    try {
      return JSON.parse(jsonMatch[0]);
    } catch {
      throw new IntegrationError("Profession validation provider unavailable", {
        cause: "invalid JSON payload",
        responsePreview: createTextPreview(sanitizedText)
      });
    }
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
  const parsedResponse = parseJsonSafely(responseText) as
    | {
        error?: {
          message?: string;
        };
      }
    | null;

  if (parsedResponse?.error?.message) {
    return parsedResponse.error.message;
  }

  return responseText.trim() || "unknown provider error";
}

// Le e valida o modo configurado do provedor de validacao de profissao.
function getProfessionValidationProviderMode(): "gemini" | "mock" {
  const configuredMode =
    process.env.PROFESSION_VALIDATION_PROVIDER_MODE?.trim().toLowerCase() || "gemini";

  if (configuredMode === "gemini" || configuredMode === "mock") {
    return configuredMode;
  }

  throw new IntegrationError("Profession validation provider unavailable", {
    cause: `invalid provider mode: ${configuredMode}`
  });
}

// Resolve o identificador do modelo usado nas chamadas de validacao de profissao.
function getProfessionValidationModel(): string {
  return (
    process.env.PROFESSION_VALIDATION_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    "gemini-2.0-flash"
  );
}

// Resolve a URL base do Gemini ja sanitizada e sem barra final.
function getGeminiApiBaseUrl(): string {
  return (
    process.env.GEMINI_API_BASE_URL?.trim() || "https://generativelanguage.googleapis.com"
  ).replace(/\/+$/, "");
}

// Le e limita o timeout aplicado as chamadas do provedor de validacao de profissao.
function getProfessionValidationTimeoutMs(): number {
  const configuredTimeout = Number(process.env.PROFESSION_VALIDATION_TIMEOUT_MS ?? "12000");
  if (!Number.isFinite(configuredTimeout)) {
    return 12_000;
  }

  return Math.min(60_000, Math.max(3_000, Math.floor(configuredTimeout)));
}

// Le e limita a temperatura do classificador de profissao para ajuste fino via .env.
function getProfessionValidationTemperature(): number {
  const configuredTemperature = Number(process.env.PROFESSION_VALIDATION_TEMPERATURE ?? "0");
  if (!Number.isFinite(configuredTemperature)) {
    return 0;
  }

  return Math.min(2, Math.max(0, configuredTemperature));
}

// Le e limita o TTL do cache local para reduzir chamadas repetidas ao classificador.
function getProfessionValidationCacheTtlMs(): number {
  if (process.env.NODE_ENV === "test") {
    return 0;
  }

  const configuredTtl = Number(process.env.PROFESSION_VALIDATION_CACHE_TTL_MS ?? "900000");
  if (!Number.isFinite(configuredTtl)) {
    return 900_000;
  }

  return Math.min(86_400_000, Math.max(0, Math.floor(configuredTtl)));
}

// Busca decisao previamente calculada e ainda valida dentro do TTL configurado.
function getCachedProfessionValidation(
  normalizedProfession: string
): ProfessionValidationResult | null {
  const cacheEntry = PROFESSION_VALIDATION_CACHE.get(normalizedProfession);
  if (!cacheEntry) {
    return null;
  }

  if (cacheEntry.expiresAt <= Date.now()) {
    PROFESSION_VALIDATION_CACHE.delete(normalizedProfession);
    return null;
  }

  return {
    ...cacheEntry.result,
    source: "cache"
  };
}

// Persiste validacao local ou externa para reduzir custo e latencia em repeticoes.
function cacheProfessionValidation(
  normalizedProfession: string,
  validation: ProfessionValidationResult
): void {
  const ttlMs = getProfessionValidationCacheTtlMs();
  if (ttlMs <= 0) {
    return;
  }

  PROFESSION_VALIDATION_CACHE.set(normalizedProfession, {
    result: validation,
    expiresAt: Date.now() + ttlMs
  });
}

// Materializa o resultado padronizado da validacao com normalizacao do motivo.
function createProfessionValidationResult(
  supported: boolean,
  reason: string,
  source: ProfessionValidationResult["source"]
): ProfessionValidationResult {
  return {
    supported,
    reason: normalizeReason(reason),
    source
  };
}

// Converte o resultado interno da validacao para o contrato exposto a camada de servico.
function toProfessionPolicyDecision(
  validation: ProfessionValidationResult
): ProfessionPolicyDecision {
  if (validation.supported) {
    return { supported: true };
  }

  return {
    supported: false,
    message: normalizeReason(validation.reason)
  };
}

// Detecta entradas compostas apenas por caracteres plausiveis de cargo/profissao.
function containsOnlyProfessionLikeCharacters(normalizedProfession: string): boolean {
  return /^[a-z\s\-/.]+$/i.test(normalizedProfession);
}

// Marca entradas ambiguas, mas plausiveis, para fallback local em caso de indisponibilidade.
function looksLikePlausibleProfession(words: string[]): boolean {
  if (words.length === 0 || words.length > 5) {
    return false;
  }

  const meaningfulWords = words.filter((word) => !CONNECTOR_TOKENS.has(word));
  if (meaningfulWords.length === 0) {
    return false;
  }

  if (meaningfulWords.some((word) => word.length < 3)) {
    return false;
  }

  if (meaningfulWords.length === 1 && meaningfulWords[0].length < 6) {
    return false;
  }

  return meaningfulWords.some((word) => PROFESSION_LIKE_TOKEN_PATTERN.test(word));
}

// Extrai a causa textual mais util de erros de validacao da profissao para logs.
function extractProfessionValidationErrorCause(error: unknown): string {
  if (error instanceof IntegrationError && error.details && typeof error.details === "object") {
    const cause = (error.details as { cause?: unknown }).cause;
    if (typeof cause === "string") {
      return cause;
    }
  }

  return toErrorMessage(error);
}

// Extrai trecho sanitizado da resposta do provedor quando houver parse invalido.
function extractProfessionValidationErrorPreview(error: unknown): string | null {
  if (error instanceof IntegrationError && error.details && typeof error.details === "object") {
    const preview = (error.details as { responsePreview?: unknown }).responsePreview;
    return typeof preview === "string" ? preview : null;
  }

  return null;
}

// Cria preview curto da resposta do provedor para depuracao sem vazar payloads extensos.
function createTextPreview(text: string): string {
  const compactText = text.replace(/\s+/g, " ").trim();
  if (!compactText) {
    return "";
  }

  const maxLength = 180;
  return compactText.length <= maxLength ? compactText : `${compactText.slice(0, maxLength)}...`;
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

// Normaliza erros desconhecidos em uma mensagem de texto segura.
function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "unknown error";
}

// Monta a mensagem exibida ao usuario quando a profissao nao e suportada.
function buildUnsupportedProfessionMessage(explanation: string): string {
  return normalizeReason(
    `Essa profissao nao e elegivel para esta simulacao corporativa porque ${explanation}.`
  );
}

// Normaliza o texto do motivo de validacao e garante pontuacao final.
function normalizeReason(reason: string): string {
  const compactReason = reason.replace(/\s+/g, " ").trim();
  if (!compactReason) {
    return DEFAULT_UNSUPPORTED_PROFESSION_REASON;
  }

  return /[.!?]$/.test(compactReason) ? compactReason : `${compactReason}.`;
}

// Normaliza a entrada de profissao para comparacao deterministica por palavras-chave.
function normalizeProfession(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Faz correspondencia por limites de palavra para evitar falsos positivos em profissao.
function containsKeyword(text: string, keyword: string): boolean {
  const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const keywordPattern = new RegExp(`(^|\\b)${escapedKeyword}(\\b|$)`, "i");
  return keywordPattern.test(text);
}
