/**
 * Arquivo: useInterviewChat.ts
 * Funcao geral: orquestrar o estado de conversa e o ciclo da entrevista no frontend.
 * Descricao: conecta a UI aos endpoints de inicio, rodada e finalizacao, incluindo tratamento de erros.
 */
import { useState } from "react";
import {
  ApiError,
  FinalReport,
  finalizeInterview,
  sendInterviewMessageStream,
  startInterview
} from "../services/chatApi";

export type UiMessageRole = "assistant" | "user" | "system";

export interface UiMessage {
  id: string;
  role: UiMessageRole;
  text: string;
  timestamp: string;
}

export interface UseInterviewChatResult {
  messages: UiMessage[];
  isTyping: boolean;
  sendMessage: (messageText: string) => Promise<void>;
}

const INITIAL_MESSAGE: UiMessage = {
  id: "welcome-message",
  role: "assistant",
  text: "Qual é a profissão para a qual você quer simular uma entrevista?",
  timestamp: new Date().toISOString()
};
const FINALIZED_SIMULATION_MESSAGE =
  "Simulação encerrada. Para iniciar novamente, digite sua profissão.";

/**
 * Hook de orquestracao do chat de entrevista.
 *
 * Fluxo:
 * - Primeira mensagem inicia sessao (`/chat/start`).
 * - Mensagens seguintes processam rodadas (`/chat/message`).
 * - Quando `shouldFinalize=true`, finaliza sessao (`/chat/finalize`).
 *
 * @returns Estado e acoes de conversa para a tela.
 * @returns messages - Historico completo de mensagens renderizaveis.
 * @returns isTyping - Indica requisicao em andamento para bloquear envio concorrente.
 * @returns sendMessage - Funcao assincrona de envio; recebe texto obrigatorio do usuario.
 */
export function useInterviewChat(): UseInterviewChatResult {
  const [messages, setMessages] = useState<UiMessage[]>([INITIAL_MESSAGE]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isRequestInFlight, setIsRequestInFlight] = useState(false);

  // Serializa envios para evitar concorrencia local e direciona para inicio ou continuidade da sessao.
  async function sendMessage(messageText: string): Promise<void> {
    if (isRequestInFlight) {
      return;
    }

    const userMessage = createUiMessage("user", messageText);
    setMessages((previous) => [...previous, userMessage]);
    setIsRequestInFlight(true);

    try {
      if (!sessionId) {
        await startInterviewFromProfession(messageText);
        return;
      }

      await continueInterview(sessionId, messageText);
    } catch (error) {
      setMessages((previous) => [
        ...previous,
        createUiMessage("system", formatApiError(error, "Falha no fluxo da entrevista."))
      ]);
    } finally {
      setIsRequestInFlight(false);
    }
  }

  return {
    messages,
    isTyping: isRequestInFlight,
    sendMessage
  };

  // Inicia sessao no backend usando a primeira mensagem como profissao alvo.
  async function startInterviewFromProfession(professionText: string): Promise<void> {
    const response = await startInterview({
      profession: professionText
    });

    setSessionId(response.sessionId);
    setMessages((previous) => [...previous, createUiMessage("assistant", response.message)]);
  }

  // Envia resposta da rodada atual e decide se deve disparar finalizacao.
  async function continueInterview(activeSessionId: string, answerText: string): Promise<void> {
    const assistantStreamMessage = createUiMessage("assistant", "");
    let messageResponse;
    try {
      messageResponse = await sendInterviewMessageStream(
        {
          sessionId: activeSessionId,
          message: answerText
        },
        {
          onChunk: ({ accumulatedText }) => {
            setMessages((previous) =>
              upsertUiMessage(previous, {
                ...assistantStreamMessage,
                text: accumulatedText
              })
            );
          }
        }
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === "SESSION_AWAITING_FINALIZE") {
        await finalizeActiveInterview(activeSessionId);
        return;
      }

      throw error;
    }

    setMessages((previous) =>
      upsertUiMessage(previous, {
        ...assistantStreamMessage,
        text: messageResponse.reply
      })
    );

    if (!messageResponse.shouldFinalize) {
      return;
    }

    await finalizeActiveInterview(activeSessionId);
  }

  // Busca relatorio final e inclui a mensagem separada de encerramento da simulacao.
  async function finalizeActiveInterview(activeSessionId: string): Promise<void> {
    try {
      const finalizeResponse = await finalizeInterview(activeSessionId);
      setMessages((previous) => [
        ...previous,
        createUiMessage("assistant", formatFinalReport(finalizeResponse.report)),
        createUiMessage("assistant", FINALIZED_SIMULATION_MESSAGE)
      ]);
      setSessionId(null);
    } catch (error) {
      setMessages((previous) => [
        ...previous,
        createUiMessage(
          "system",
          formatApiError(error, "Não foi possível concluir o relatório final desta entrevista.")
        )
      ]);
    }
  }
}

/**
 * Cria uma mensagem de UI com metadados de identificacao e timestamp.
 *
 * @param role - Papel da mensagem no chat (`assistant`, `user` ou `system`). Obrigatorio.
 * @param text - Conteudo textual da mensagem. Obrigatorio.
 * @returns Objeto `UiMessage` pronto para renderizacao.
 */
function createUiMessage(role: UiMessageRole, text: string): UiMessage {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    role,
    text,
    timestamp: new Date().toISOString()
  };
}

// Atualiza a mensagem existente de stream ou a inclui no fim quando o primeiro chunk chegar.
function upsertUiMessage(previousMessages: UiMessage[], message: UiMessage): UiMessage[] {
  const existingIndex = previousMessages.findIndex((currentMessage) => currentMessage.id === message.id);
  if (existingIndex === -1) {
    return [...previousMessages, message];
  }

  return previousMessages.map((currentMessage) =>
    currentMessage.id === message.id
      ? {
          ...currentMessage,
          text: message.text
        }
      : currentMessage
  );
}

/**
 * Converte erros desconhecidos em texto amigavel para exibicao no chat.
 *
 * @param error - Erro capturado no fluxo de envio/finalizacao. Obrigatorio.
 * @param fallbackMessage - Mensagem padrao usada quando o erro nao e mapeavel. Obrigatorio.
 * @returns Texto final de erro em linguagem de usuario.
 */
function formatApiError(error: unknown, fallbackMessage: string): string {
  if (error instanceof ApiError) {
    return translateApiError(error);
  }

  if (error instanceof Error) {
    return `${fallbackMessage} ${error.message}`;
  }

  return fallbackMessage;
}

/**
 * Traduz codigos de erro da API para mensagens de UX.
 *
 * @param error - Instancia de `ApiError` recebida do servico HTTP. Obrigatorio.
 * @returns Mensagem curta, contextual e pronta para interface.
 */
function translateApiError(error: ApiError): string {
  switch (error.code) {
    case "VALIDATION_ERROR":
      return translateValidationError(error);
    case "SESSION_NOT_FOUND":
      return "Sessão não encontrada. Informe novamente a profissão para iniciar.";
    case "SESSION_AWAITING_FINALIZE":
      return "A entrevista atingiu o limite e está sendo finalizada.";
    case "SESSION_FINALIZED":
      return "Sessão finalizada. Informe uma nova profissão para reiniciar.";
    case "SESSION_NOT_READY":
      return "Não foi possível finalizar sem respostas válidas.";
    case "SESSION_STATE_CONFLICT":
      return "A sessão foi atualizada em paralelo. Envie sua resposta novamente.";
    case "RATE_LIMIT_EXCEEDED":
      return "Muitas requisições em pouco tempo. Aguarde alguns segundos e tente novamente.";
    case "UNSUPPORTED_PROFESSION":
      return error.message;
    case "INTEGRATION_ERROR":
      return "Falha na integração com IA. Tente novamente em instantes.";
    case "NETWORK_ERROR":
      return "Nao foi possivel comunicar com o servidor. Verifique se o backend esta em execucao e tente novamente.";
    default:
      return `Erro inesperado (${error.code}): ${error.message}`;
  }
}

/**
 * Formata o relatorio final em bloco textual para exibicao no chat.
 *
 * @param report - Relatorio consolidado retornado pelo backend. Obrigatorio.
 * @returns Texto multi-linha contendo nota, resumo, soft skills e destaques.
 */
function formatFinalReport(report: FinalReport): string {
  const skills = report.softSkills;
  const approvalLine = report.approved ? "Resultado final: Aprovado" : "Resultado final: Não aprovado";

  return [
    "RELATÓRIO FINAL DA ENTREVISTA",
    `Fechando a sua simulação para ${report.profession}, esta é a minha leitura final.`,
    `${approvalLine}`,
    `Critério de aprovação: nota mínima de ${formatScore(report.approvalThreshold)}/10.`,
    `A sua nota final de desempenho foi ${formatScore(report.overallScore)}/10.`,
    `Você respondeu ${report.answeredQuestions} perguntas nesta entrevista.`,
    "",
    "Minha leitura sobre o seu desempenho:",
    report.summary,
    "",
    "Recorte por soft skill (0 a 1,66 cada):",
    `- Comunicação: ${formatScore(skills.comunicacao)}`,
    `- Clareza: ${formatScore(skills.clareza)}`,
    `- Adaptabilidade: ${formatScore(skills.adaptabilidade)}`,
    `- Resolução de problemas: ${formatScore(skills.resolucao_problemas)}`,
    `- Trabalho em equipe: ${formatScore(skills.trabalho_equipe)}`,
    `- Pensamento crítico: ${formatScore(skills.pensamento_critico)}`,
    "",
    `Os seus principais pontos fortes foram: ${report.strengths.join(", ")}`,
    `Os pontos que mais vale desenvolver agora são: ${report.improvements.join(", ")}`
  ].join("\n");
}

/**
 * Traduz erros de validacao (schema/body parsing) em mensagens especificas.
 *
 * @param error - Erro da API com codigo `VALIDATION_ERROR`. Obrigatorio.
 * @returns Mensagem amigavel para o problema detectado.
 */
function translateValidationError(error: ApiError): string {
  if (error.message === "Malformed JSON body") {
    return "Formato inválido da requisição. Tente novamente.";
  }

  const bodyParsingErrorType = getBodyParsingErrorType(error.details);
  if (bodyParsingErrorType === "charset.unsupported" || bodyParsingErrorType === "encoding.unsupported") {
    return "Texto inválido no corpo da requisição. Revise os caracteres enviados e tente novamente.";
  }

  if (bodyParsingErrorType === "entity.too.large") {
    return "Texto muito longo. Reduza o conteúdo e tente novamente.";
  }

  const issue = getValidationIssue(error.details);
  switch (issue.field) {
    case "profession":
      if (issue.code === "too_big") {
        return "Profissão inválida. Informe uma profissão com no máximo 120 caracteres.";
      }
      return "Profissão inválida. Informe uma profissão com pelo menos 3 caracteres.";
    case "message":
      if (issue.code === "too_big") {
        return "Resposta inválida. Digite um texto com no máximo 4000 caracteres.";
      }
      return "Resposta inválida. Digite um texto com pelo menos 5 caracteres.";
    case "level":
      if (issue.code === "too_big") {
        return "Nível inválido. Informe um valor com no máximo 40 caracteres.";
      }
      return "Nível inválido. Informe um valor com pelo menos 2 caracteres.";
    case "sessionId":
      return "Sessão inválida. Informe a profissão novamente para reiniciar.";
    default:
      return "Dados inválidos. Revise o texto enviado e tente novamente.";
  }
}

/**
 * Extrai o primeiro item de validacao no formato esperado do Zod.
 *
 * @param details - Campo `details` retornado pela API. Obrigatorio.
 * @returns Objeto com `field` e `code`; ambos podem ser `null` quando indisponiveis.
 */
function getValidationIssue(details: unknown): { field: string | null; code: string | null } {
  if (!Array.isArray(details) || details.length === 0) {
    return {
      field: null,
      code: null
    };
  }

  const firstIssue = details[0] as { path?: unknown; code?: unknown };
  const path = Array.isArray(firstIssue.path) ? firstIssue.path : [];
  const field = typeof path[0] === "string" ? path[0] : null;
  const code = typeof firstIssue.code === "string" ? firstIssue.code : null;

  return {
    field,
    code
  };
}

/**
 * Obtem o tipo de erro de body parsing quando o backend envia objeto com campo `type`.
 *
 * @param details - Campo `details` retornado pela API. Obrigatorio.
 * @returns Tipo de parsing (ex.: `charset.unsupported`) ou `null`.
 */
function getBodyParsingErrorType(details: unknown): string | null {
  if (!details || Array.isArray(details) || typeof details !== "object") {
    return null;
  }

  const type = (details as { type?: unknown }).type;
  return typeof type === "string" ? type : null;
}

/**
 * Formata numero decimal no padrao local usado no chat (`0,00`).
 *
 * @param value - Valor numerico de entrada. Obrigatorio.
 * @returns String formatada com duas casas decimais.
 */
function formatScore(value: number): string {
  return value.toFixed(2).replace(".", ",");
}
