/**
 * Arquivo: interview-engine.ts
 * Funcao geral: fornecer heuristicas locais de entrevista e avaliacao de soft skills.
 * Descricao: gera perguntas base, calcula notas heuristicas, aplica penalidades e monta relatorio fallback.
 */
import { InterviewSession, SOFT_SKILLS, SoftSkill, SoftSkillScores } from "../data/session.types";
import {
  buildInterviewOutcomeSummary,
  FINAL_APPROVAL_SCORE_THRESHOLD,
  getInterviewApprovalStatus,
  isInterviewApproved
} from "./interview-report-policy";

const QUESTION_BANK = [
  "Para começar, conte um pouco sobre sua experiência relacionada a esta vaga.",
  "Descreva uma situação em que precisou explicar um tema complexo de forma simples.",
  "Fale sobre um momento em que prioridades mudaram de repente e como você se adaptou.",
  "Descreva um problema difícil que você resolveu e quais passos seguiu.",
  "Como você lida com divergências em equipe para chegar a uma decisão comum?",
  "Fale sobre uma decisão importante que exigiu avaliar riscos e trade-offs.",
  "Quando uma solução inicial não funciona, como você redefine a abordagem?",
  "Como você valida se sua decisão foi a melhor e o que aprende com o resultado?"
] as const;

const SKILL_LABELS: Record<SoftSkill, string> = {
  comunicacao: "comunicação",
  clareza: "clareza",
  adaptabilidade: "adaptabilidade",
  resolucao_problemas: "resolução de problemas",
  trabalho_equipe: "trabalho em equipe",
  pensamento_critico: "pensamento crítico"
};

const MAX_RAW_SOFT_SKILL_SCORE = 5;
const MAX_SOFT_SKILL_WEIGHTED_SCORE = 1.66;
const MAX_FINAL_SCORE = 10;

type BehaviorFlag = "violencia" | "desrespeito" | "anti_etica";

interface EvaluateAnswerContext {
  roundIndex?: number;
  focusSkill?: SoftSkill;
}

export interface AnswerEvaluationResult {
  feedback: string;
  softSkills: SoftSkillScores;
}

// Cria a primeira pergunta de forma deterministica com contexto da profissao escolhida.
export function createFirstQuestion(profession: string, _level: string): string {
  return `Vamos simular uma entrevista para ${profession}. ${QUESTION_BANK[0]}`;
}

// Retorna a proxima pergunta fixa da sequencia ou null quando o banco e esgotado.
export function createNextQuestion(answerCount: number): string | null {
  const nextQuestion = QUESTION_BANK[answerCount];
  return nextQuestion ?? null;
}

// Calcula notas heuristicas de soft skills com base no conteudo e em sinais comportamentais.
export function evaluateAnswer(
  answer: string,
  _question = "",
  context: EvaluateAnswerContext = {}
): AnswerEvaluationResult {
  const normalizedAnswer = normalizeForMatching(answer);
  const words = normalizedAnswer.split(/\s+/).filter(Boolean);
  const wordCount = words.length;

  const hasExample = containsAny(normalizedAnswer, ["exemplo", "situacao", "cenario", "caso"]);
  const hasTeam = containsAny(normalizedAnswer, ["time", "equipe", "colabor", "alinh"]);
  const hasProblem = containsAny(normalizedAnswer, ["problema", "analise", "causa", "soluc", "resolver"]);
  const hasAdaptation = containsAny(normalizedAnswer, ["mud", "adapt", "prioridade", "imprev"]);
  const hasDecision = containsAny(normalizedAnswer, ["decis", "criterio", "trade-off", "risco", "evidenc"]);
  const hasResult = containsAny(normalizedAnswer, ["resultado", "impacto", "melhoria", "indicador", "metrica"]);

  const baseScore = wordCount >= 35 ? 4 : wordCount >= 18 ? 3 : wordCount >= 8 ? 2 : 1;

  const scores: SoftSkillScores = {
    comunicacao: clampScore(baseScore + (hasResult ? 1 : 0)),
    clareza: clampScore(baseScore + (hasExample ? 1 : 0)),
    adaptabilidade: clampScore(baseScore + (hasAdaptation ? 1 : 0)),
    resolucao_problemas: clampScore(baseScore + (hasProblem ? 1 : 0)),
    trabalho_equipe: clampScore(baseScore + (hasTeam ? 1 : 0)),
    pensamento_critico: clampScore(baseScore + (hasDecision ? 1 : 0))
  };

  if (context.focusSkill && wordCount >= 12) {
    scores[context.focusSkill] = clampScore(scores[context.focusSkill] + 1);
  }

  const behaviorFlags = detectBehaviorFlags(normalizedAnswer);
  const penalizedScores = applyBehaviorPenalties(scores, behaviorFlags);
  const adjustedScores = applyLowDepthPenalty(penalizedScores, wordCount);

  return {
    softSkills: adjustedScores,
    feedback: buildDetailedFeedback(adjustedScores, behaviorFlags, {
      hasExample,
      hasTeam,
      hasResult,
      focusSkill: context.focusSkill
    })
  };
}

// Consolida avaliacoes da sessao em notas ponderadas, destaques e resumo textual.
export function buildFinalReport(session: InterviewSession) {
  const averages = calculateSkillAverages(session.evaluations.map((item) => item.softSkills));
  const weightedSoftSkills = convertToWeightedSoftSkillScores(averages);
  const weightedSum = Object.values(weightedSoftSkills).reduce((total, current) => total + current, 0);
  const overallScore = Number(Math.min(MAX_FINAL_SCORE, weightedSum).toFixed(2));
  const approved = isInterviewApproved(overallScore);

  const orderedSkills = [...SOFT_SKILLS].sort((skillA, skillB) => averages[skillB] - averages[skillA]);
  const strengths = orderedSkills.slice(0, 2).map((skill) => SKILL_LABELS[skill]);
  const improvements = orderedSkills.slice(-2).map((skill) => SKILL_LABELS[skill]);

  const summary = [
    buildInterviewOutcomeSummary(overallScore),
    approved
      ? `Na simulação para ${session.profession}, você demonstrou repertório suficiente para ficar na faixa de aprovação.`
      : `Na simulação para ${session.profession}, você ainda precisa evoluir antes de atingir a faixa de aprovação.`,
    `Seus principais destaques ficaram em ${strengths.join(" e ")}.`,
    `Os pontos que mais merecem atenção agora são ${improvements.join(" e ")}.`,
    "Para ganhar consistência, aprofunde contexto, ação, resultado e aprendizado em cada resposta."
  ].join(" ");

  return {
    profession: session.profession,
    level: session.level,
    overallScore,
    approved,
    approvalStatus: getInterviewApprovalStatus(overallScore),
    approvalThreshold: FINAL_APPROVAL_SCORE_THRESHOLD,
    answeredQuestions: session.answers.length,
    evaluatedAnswers: session.evaluations.length,
    softSkills: weightedSoftSkills,
    strengths,
    improvements,
    summary
  };
}

// Converte medias brutas por skill para a escala ponderada usada no relatorio final.
function convertToWeightedSoftSkillScores(scores: SoftSkillScores): SoftSkillScores {
  return {
    comunicacao: convertToWeightedSkillScore(scores.comunicacao),
    clareza: convertToWeightedSkillScore(scores.clareza),
    adaptabilidade: convertToWeightedSkillScore(scores.adaptabilidade),
    resolucao_problemas: convertToWeightedSkillScore(scores.resolucao_problemas),
    trabalho_equipe: convertToWeightedSkillScore(scores.trabalho_equipe),
    pensamento_critico: convertToWeightedSkillScore(scores.pensamento_critico)
  };
}

// Converte uma nota bruta para escala ponderada com limite e arredondamento.
function convertToWeightedSkillScore(score: number): number {
  const clampedScore = Math.max(0, Math.min(MAX_RAW_SOFT_SKILL_SCORE, score));
  const weightedScore = (clampedScore / MAX_RAW_SOFT_SKILL_SCORE) * MAX_SOFT_SKILL_WEIGHTED_SCORE;
  return Number(weightedScore.toFixed(2));
}

// Calcula a media de cada soft skill considerando todas as avaliacoes.
function calculateSkillAverages(scores: SoftSkillScores[]): SoftSkillScores {
  if (scores.length === 0) {
    return {
      comunicacao: 0,
      clareza: 0,
      adaptabilidade: 0,
      resolucao_problemas: 0,
      trabalho_equipe: 0,
      pensamento_critico: 0
    };
  }

  const totals: SoftSkillScores = {
    comunicacao: 0,
    clareza: 0,
    adaptabilidade: 0,
    resolucao_problemas: 0,
    trabalho_equipe: 0,
    pensamento_critico: 0
  };

  for (const score of scores) {
    for (const skill of SOFT_SKILLS) {
      totals[skill] += score[skill];
    }
  }

  return {
    comunicacao: Number((totals.comunicacao / scores.length).toFixed(2)),
    clareza: Number((totals.clareza / scores.length).toFixed(2)),
    adaptabilidade: Number((totals.adaptabilidade / scores.length).toFixed(2)),
    resolucao_problemas: Number((totals.resolucao_problemas / scores.length).toFixed(2)),
    trabalho_equipe: Number((totals.trabalho_equipe / scores.length).toFixed(2)),
    pensamento_critico: Number((totals.pensamento_critico / scores.length).toFixed(2))
  };
}

// Monta feedback narrativo estruturado com pontos fortes, riscos e contexto de foco.
function buildDetailedFeedback(
  scores: SoftSkillScores,
  behaviorFlags: BehaviorFlag[],
  context: { hasExample: boolean; hasTeam: boolean; hasResult: boolean; focusSkill?: SoftSkill }
): string {
  const orderedSkills = [...SOFT_SKILLS].sort((skillA, skillB) => scores[skillB] - scores[skillA]);
  const strongestSkill = orderedSkills[0];
  const weakestSkill = orderedSkills[orderedSkills.length - 1];
  const averageScore =
    Object.values(scores).reduce((total, current) => total + current, 0) / SOFT_SKILLS.length;

  const opening =
    averageScore >= 4
      ? "A sua resposta foi consistente e bem posicionada para o contexto da entrevista."
      : averageScore >= 3
        ? "A sua resposta foi adequada, com bons sinais, mas ainda com espaço para maior profundidade."
        : "A sua resposta foi inicial e precisa de maior detalhamento para sustentar uma avaliação forte.";

  const strengthsSentence =
    `Seu principal destaque foi ${SKILL_LABELS[strongestSkill]}, ` +
    `${context.hasResult ? "com sinais de aplicação prática" : "ainda com poucos exemplos concretos"}.`;

  const collaborationSentence = context.hasTeam
    ? "Você também demonstrou colaboração com o time de forma positiva."
    : "Faltou explicitar melhor como você colaborou com o time.";

  const growthSentence =
    `Para evoluir mais rápido, aprofunde ${SKILL_LABELS[weakestSkill]} ` +
    "explicando contexto, decisão, ação e impacto com mais objetividade.";

  const behaviorSentence =
    behaviorFlags.length === 0
      ? "Não foram identificados sinais de conduta inadequada na resposta."
      : "Há sinais de conduta inadequada; ajuste postura e linguagem para manter padrão profissional.";

  const focusSentence = context.focusSkill
    ? `Nesta rodada, o foco era ${SKILL_LABELS[context.focusSkill]}; vale reforçar esse eixo na próxima resposta.`
    : "";

  return [opening, strengthsSentence, collaborationSentence, behaviorSentence, growthSentence, focusSentence]
    .filter(Boolean)
    .join(" ");
}

// Detecta sinais de conduta inadequada no texto para aplicar penalidades de nota.
function detectBehaviorFlags(text: string): BehaviorFlag[] {
  const flags = new Set<BehaviorFlag>();

  if (
    containsAny(text, ["murro", "soco", "agredir", "agress", "bater", "violencia", "ameaca", "ameacar"])
  ) {
    flags.add("violencia");
  }

  if (containsAny(text, ["xingar", "humilhar", "ofender", "ridicularizar", "gritar"])) {
    flags.add("desrespeito");
  }

  if (containsAny(text, ["mentir", "fraudar", "fraude", "forjar", "suborno", "propina", "manipular"])) {
    flags.add("anti_etica");
  }

  return [...flags];
}

// Aplica penalidades de nota conforme os sinais de risco comportamental detectados.
function applyBehaviorPenalties(scores: SoftSkillScores, flags: BehaviorFlag[]): SoftSkillScores {
  const adjusted: SoftSkillScores = { ...scores };

  if (flags.includes("violencia")) {
    adjusted.trabalho_equipe -= 2;
    adjusted.pensamento_critico -= 2;
  }

  if (flags.includes("desrespeito")) {
    adjusted.comunicacao -= 2;
    adjusted.trabalho_equipe -= 1;
  }

  if (flags.includes("anti_etica")) {
    adjusted.pensamento_critico -= 2;
    adjusted.resolucao_problemas -= 1;
  }

  return {
    comunicacao: clampScore(adjusted.comunicacao),
    clareza: clampScore(adjusted.clareza),
    adaptabilidade: clampScore(adjusted.adaptabilidade),
    resolucao_problemas: clampScore(adjusted.resolucao_problemas),
    trabalho_equipe: clampScore(adjusted.trabalho_equipe),
    pensamento_critico: clampScore(adjusted.pensamento_critico)
  };
}

// Reduz notas quando a profundidade da resposta e insuficiente para avaliacao confiavel.
function applyLowDepthPenalty(scores: SoftSkillScores, wordCount: number): SoftSkillScores {
  if (wordCount >= 8) {
    return scores;
  }

  return {
    comunicacao: clampScore(scores.comunicacao - 1),
    clareza: clampScore(scores.clareza - 1),
    adaptabilidade: clampScore(scores.adaptabilidade - 1),
    resolucao_problemas: clampScore(scores.resolucao_problemas - 1),
    trabalho_equipe: clampScore(scores.trabalho_equipe - 1),
    pensamento_critico: clampScore(scores.pensamento_critico - 1)
  };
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

// Limita notas heuristicas ao intervalo permitido de 1 a 5.
function clampScore(score: number): number {
  return Math.max(1, Math.min(5, score));
}
