/**
 * Arquivo: interview-report-policy.ts
 * Funcao geral: centralizar regras de aprovacao e mensagens-base do relatorio final.
 * Descricao: evita duplicacao de threshold e garante que backend e normalizacao usem a mesma politica.
 */

export const FINAL_APPROVAL_SCORE_THRESHOLD = 6;

export type InterviewApprovalStatus = "approved" | "not_approved";

// Define se a nota final ficou na faixa minima exigida para aprovacao.
export function isInterviewApproved(overallScore: number): boolean {
  return overallScore >= FINAL_APPROVAL_SCORE_THRESHOLD;
}

// Converte a regra booleana em um status textual estavel para trafego na API.
export function getInterviewApprovalStatus(overallScore: number): InterviewApprovalStatus {
  return isInterviewApproved(overallScore) ? "approved" : "not_approved";
}

// Gera a frase objetiva que deve aparecer no relatorio final para evitar ambiguidade.
export function buildInterviewOutcomeSummary(overallScore: number): string {
  if (isInterviewApproved(overallScore)) {
    return `Resultado final: você foi aprovado nesta entrevista porque atingiu pelo menos ${FINAL_APPROVAL_SCORE_THRESHOLD.toFixed(2)}/10.`;
  }

  return `Resultado final: você não foi aprovado nesta entrevista porque a nota mínima é ${FINAL_APPROVAL_SCORE_THRESHOLD.toFixed(2)}/10.`;
}
