/**
 * Arquivo: session.types.ts
 * Funcao geral: definir tipos e contratos de dados da sessao de entrevista.
 * Descricao: centraliza interfaces, unions e estruturas usadas entre services, store e avaliacao.
 */
// Lista canonica das soft skills avaliadas no simulador.
export const SOFT_SKILLS = [
  "comunicacao",
  "clareza",
  "adaptabilidade",
  "resolucao_problemas",
  "trabalho_equipe",
  "pensamento_critico"
] as const;

// Uniao literal derivada das chaves de soft skill permitidas.
export type SoftSkill = (typeof SOFT_SKILLS)[number];

// Mapa de pontuacao por soft skill usado em avaliacoes e relatorios.
export type SoftSkillScores = Record<SoftSkill, number>;

// Estrutura da pergunta apresentada ao candidato em cada rodada.
export interface InterviewQuestion {
  id: string;
  content: string;
  createdAt: string;
}

// Estrutura da resposta enviada pelo candidato para uma pergunta especifica.
export interface InterviewAnswer {
  id: string;
  questionId: string;
  content: string;
  createdAt: string;
}

// Avaliacao de uma resposta com feedback textual e notas por soft skill.
export interface InterviewEvaluation {
  id: string;
  questionId: string;
  feedback: string;
  softSkills: SoftSkillScores;
  createdAt: string;
}

// Estados permitidos no ciclo de vida de uma sessao de entrevista.
export type InterviewSessionStatus = "active" | "awaiting_finalize" | "finalized";

// Modelo agregado da sessao com historico completo de perguntas, respostas e avaliacoes.
export interface InterviewSession {
  sessionId: string;
  profession: string;
  level: string;
  questions: InterviewQuestion[];
  answers: InterviewAnswer[];
  evaluations: InterviewEvaluation[];
  currentQuestionId: string | null;
  status: InterviewSessionStatus;
  createdAt: string;
  updatedAt: string;
}
