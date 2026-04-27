/**
 * Arquivo: errors.ts
 * Funcao geral: padronizar erros de dominio e contrato de resposta de erro da API.
 * Descricao: define classes de erro com status, codigo, categoria e serializacao consistente para o cliente.
 */
import { ZodError } from "zod";

export type AppErrorCode =
  | "VALIDATION_ERROR"
  | "BUSINESS_RULE_ERROR"
  | "RATE_LIMIT_EXCEEDED"
  | "SESSION_NOT_FOUND"
  | "SESSION_AWAITING_FINALIZE"
  | "SESSION_FINALIZED"
  | "SESSION_NOT_READY"
  | "SESSION_STATE_CONFLICT"
  | "UNSUPPORTED_PROFESSION"
  | "INTEGRATION_ERROR"
  | "INTERNAL_ERROR"
  | "NOT_FOUND";

export type AppErrorCategory = "validation" | "business" | "integration" | "internal" | "not_found";

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: AppErrorCode;
  readonly details?: unknown;
  readonly category: AppErrorCategory;

  // Inicializa a classe preservando o contrato de erro/dominio deste tipo.
  constructor(
    message: string,
    statusCode: number,
    code: AppErrorCode,
    details?: unknown,
    category: AppErrorCategory = "business"
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.category = category;
  }

  // Serializa AppError no contrato publico de erro da API com metadados.
  toResponse(requestId: string) {
    return {
      error: {
        code: this.code,
        category: this.category,
        message: this.message,
        details: this.details ?? null,
        requestId,
        timestamp: new Date().toISOString()
      }
    };
  }
}

export class ValidationError extends AppError {
  // Inicializa a classe preservando o contrato de erro/dominio deste tipo.
  constructor(message: string, details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", details, "validation");
  }
}

export class BusinessRuleError extends AppError {
  // Inicializa a classe preservando o contrato de erro/dominio deste tipo.
  constructor(
    message: string,
    code: AppErrorCode = "BUSINESS_RULE_ERROR",
    statusCode = 422,
    details?: unknown
  ) {
    super(message, statusCode, code, details, "business");
  }
}

export class IntegrationError extends AppError {
  // Inicializa a classe preservando o contrato de erro/dominio deste tipo.
  constructor(message: string, details?: unknown) {
    super(message, 502, "INTEGRATION_ERROR", details, "integration");
  }
}

export class InternalServerError extends AppError {
  // Inicializa a classe preservando o contrato de erro/dominio deste tipo.
  constructor(message = "Unexpected internal error") {
    super(message, 500, "INTERNAL_ERROR", undefined, "internal");
  }
}

// Guarda de tipo que identifica erros de validacao do Zod em excecoes desconhecidas.
export function isZodValidationError(error: unknown): error is ZodError {
  return error instanceof ZodError;
}
