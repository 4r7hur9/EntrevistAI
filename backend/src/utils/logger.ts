/**
 * Arquivo: logger.ts
 * Funcao geral: emitir logs estruturados em JSON para observabilidade.
 * Descricao: padroniza logs de info, warn e error com metadados de requisicao e contexto.
 */
type LogLevel = "info" | "warn" | "error";

interface LogMeta {
  requestId?: string;
  route?: string;
  method?: string;
  statusCode?: number;
  errorCode?: string;
  details?: unknown;
}

// Registra logs informativos em formato estruturado para facilitar observabilidade.
export function logInfo(message: string, meta: LogMeta = {}): void {
  writeLog("info", message, meta);
}

// Registra avisos estruturados para problemas recuperaveis durante a execucao.
export function logWarn(message: string, meta: LogMeta = {}): void {
  writeLog("warn", message, meta);
}

// Registra erros estruturados para falhas que exigem atencao operacional.
export function logError(message: string, meta: LogMeta = {}): void {
  writeLog("error", message, meta);
}

// Formata e envia o payload de log em JSON com estrutura consistente.
function writeLog(level: LogLevel, message: string, meta: LogMeta): void {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...meta
  };

  const serialized = JSON.stringify(payload);
  if (level === "error") {
    console.error(serialized);
    return;
  }

  console.log(serialized);
}
