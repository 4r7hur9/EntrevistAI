/**
 * Arquivo: app.ts
 * Funcao geral: configurar a aplicacao Express (middlewares inline, rotas e tratamento padrao de erros).
 * Descricao: centraliza a cadeia app.use da API em um unico ponto de bootstrap testavel.
 */
import "dotenv/config";
import crypto from "crypto";
import express, { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import apiRoutes from "./routes";
import { AppError, InternalServerError, ValidationError, isZodValidationError } from "./utils/errors";
import { logError, logWarn } from "./utils/logger";

// Extende o tipo Request para carregar um identificador de correlacao entre logs e resposta.
interface RequestWithContext extends Request {
  requestId?: string;
}

// Modela erros produzidos pelo body-parser/express quando o payload e invalido.
interface RequestBodyParsingError extends Error {
  status?: number;
  type?: string;
  expose?: boolean;
  charset?: string;
  encoding?: string;
  limit?: number;
  length?: number;
}

// Instancia principal da aplicacao HTTP.
const app = express();
// Le o tamanho da janela de rate limit com limites seguros.
const API_RATE_LIMIT_WINDOW_MS = getPositiveIntegerEnv("RATE_LIMIT_WINDOW_MS", 60_000, 1_000, 600_000);
// Le a quantidade maxima de requisicoes por janela com limites seguros.
const API_RATE_LIMIT_MAX_REQUESTS = getPositiveIntegerEnv("RATE_LIMIT_MAX_REQUESTS", 60, 10, 10_000);

// Middleware inicial: gera requestId unico para rastrear cada requisicao ponta a ponta.
app.use((req: RequestWithContext, _res: Response, next: NextFunction) => {
  req.requestId = crypto.randomUUID();
  next();
});

// Middleware de seguranca HTTP (headers defensivos).
app.use(
  helmet({
    // Permite assets cross-origin necessarios para o frontend em ambiente de desenvolvimento.
    crossOriginResourcePolicy: {
      policy: "cross-origin"
    }
  })
);

// Parseia JSON do corpo com limite maximo de 1 MB.
app.use(express.json({ limit: "1mb" }));

// Em teste o rate limit fica desligado por padrao, salvo quando habilitado explicitamente.
const shouldEnableRateLimit =
  process.env.NODE_ENV !== "test" || process.env.ENABLE_RATE_LIMIT_IN_TEST === "true";

if (shouldEnableRateLimit) {
  // Rate limit aplicado apenas ao namespace publico da API.
  app.use(
    "/api",
    rateLimit({
      // Janela de tempo usada para contagem de requisicoes por cliente.
      windowMs: API_RATE_LIMIT_WINDOW_MS,
      // Limite de requisicoes aceitas dentro da janela.
      limit: API_RATE_LIMIT_MAX_REQUESTS,
      // Envia headers padrao RFC para o cliente saber seu consumo.
      standardHeaders: true,
      // Nao envia headers legados para manter resposta limpa.
      legacyHeaders: false,
      // Handler customizado para padronizar resposta de erro com contrato da aplicacao.
      handler: (req: Request, res: Response) => {
        // Reaproveita requestId atribuido no middleware de contexto.
        const requestWithContext = req as RequestWithContext;
        const requestId = requestWithContext.requestId ?? "unknown-request";

        // Cria erro de dominio especifico para limite excedido.
        const rateLimitError = new AppError(
          "Too many requests. Please try again in a few moments.",
          429,
          "RATE_LIMIT_EXCEEDED",
          undefined,
          "business"
        );

        // Registra evento para observabilidade e auditoria operacional.
        logWarn("API rate limit exceeded", {
          requestId,
          method: req.method,
          route: req.originalUrl,
          statusCode: rateLimitError.statusCode,
          errorCode: rateLimitError.code
        });

        // Responde com contrato de erro uniforme da API.
        res.status(rateLimitError.statusCode).json(rateLimitError.toResponse(requestId));
      }
    })
  );
}

// Endpoint simples de health-check para probes e monitoramento.
app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({
    status: "ok",
    service: "entrev-ia-backend"
  });
});

// Monta rotas de negocio da API sob o prefixo /api.
app.use("/api", apiRoutes);

// Fallback de rota inexistente para qualquer endpoint nao mapeado.
app.use((req: RequestWithContext, _res: Response, next: NextFunction) => {
  next(new AppError("Route not found", 404, "NOT_FOUND", undefined, "not_found"));
});

// Middleware global de tratamento de erros (deve vir por ultimo na cadeia).
app.use((error: unknown, req: RequestWithContext, res: Response, _next: NextFunction) => {
  // Extrai contexto basico para logs e resposta.
  const requestId = req.requestId ?? "unknown-request";
  const route = req.originalUrl;
  const method = req.method;

  // Caso 1: JSON malformado no corpo.
  if (isMalformedJsonError(error)) {
    const validationError = new ValidationError("Malformed JSON body", {
      message: "Request body must be a valid JSON object"
    });

    logWarn("Malformed JSON request body", {
      requestId,
      method,
      route,
      statusCode: validationError.statusCode,
      errorCode: validationError.code
    });

    return res.status(validationError.statusCode).json(validationError.toResponse(requestId));
  }

  // Caso 2: Erros de parsing/encoding/size do body.
  if (isBodyParsingClientError(error)) {
    const parsingError = mapBodyParsingError(error);

    logWarn("Invalid request body payload", {
      requestId,
      method,
      route,
      statusCode: parsingError.statusCode,
      errorCode: parsingError.code,
      details: parsingError.details
    });

    return res.status(parsingError.statusCode).json(parsingError.toResponse(requestId));
  }

  // Caso 3: Erro de validacao Zod no payload.
  if (isZodValidationError(error)) {
    const validationError = new ValidationError("Validation error", error.issues);

    logWarn("Validation error", {
      requestId,
      method,
      route,
      statusCode: validationError.statusCode,
      errorCode: validationError.code,
      details: validationError.details
    });

    return res.status(validationError.statusCode).json(validationError.toResponse(requestId));
  }

  // Caso 4: Erro de aplicacao ja conhecido e mapeado.
  if (error instanceof AppError) {
    // Erros 5xx sao logados como erro; 4xx como aviso.
    const logFunction = error.statusCode >= 500 ? logError : logWarn;
    logFunction("Handled application error", {
      requestId,
      method,
      route,
      statusCode: error.statusCode,
      errorCode: error.code,
      details: error.details
    });

    return res.status(error.statusCode).json(error.toResponse(requestId));
  }

  // Caso 5: erro inesperado nao mapeado.
  const internalError = new InternalServerError();
  logError("Unhandled internal error", {
    requestId,
    method,
    route,
    statusCode: internalError.statusCode,
    errorCode: internalError.code,
    details: serializeUnknownError(error)
  });

  return res.status(internalError.statusCode).json(internalError.toResponse(requestId));
});

// Exporta app sem bind de porta para facilitar testes de integracao.
export default app;

// Distingue JSON truncado/sintaticamente invalido para devolver erro de validacao especifico.
function isMalformedJsonError(error: unknown): error is SyntaxError & { status: number; body: string } {
  return (
    error instanceof SyntaxError &&
    "status" in error &&
    (error as { status?: number }).status === 400 &&
    "body" in error
  );
}

// Concentra a deteccao de erros 4xx oriundos do body-parser para padronizar resposta da API.
function isBodyParsingClientError(error: unknown): error is RequestBodyParsingError {
  if (!(error instanceof Error)) {
    return false;
  }

  if (!("status" in error) || typeof (error as RequestBodyParsingError).status !== "number") {
    return false;
  }

  const status = (error as RequestBodyParsingError).status ?? 500;
  return status >= 400 && status < 500;
}

// Converte diferentes tipos de falha de parsing em codigos/mensagens coerentes com o contrato publico.
function mapBodyParsingError(error: RequestBodyParsingError): AppError {
  const statusCode = error.status ?? 400;
  const details = {
    type: error.type ?? null,
    charset: error.charset ?? null,
    encoding: error.encoding ?? null,
    limit: error.limit ?? null,
    length: error.length ?? null
  };

  if (error.type === "entity.too.large") {
    return new AppError(
      "Request body exceeds the maximum allowed size.",
      413,
      "VALIDATION_ERROR",
      details,
      "validation"
    );
  }

  if (error.type === "charset.unsupported" || error.type === "encoding.unsupported") {
    return new AppError(
      "Unsupported request body charset or encoding.",
      415,
      "VALIDATION_ERROR",
      details,
      "validation"
    );
  }

  return new AppError(
    "Invalid request body payload.",
    statusCode,
    "VALIDATION_ERROR",
    details,
    "validation"
  );
}

// Evita vazar objetos arbitrarios no log de erro, mantendo formato previsivel para observabilidade.
function serializeUnknownError(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message
    };
  }

  return {
    message: "Unknown error type"
  };
}

// Le e saneia variaveis numericas de ambiente com guard-rails (min/max) para operacao segura.
function getPositiveIntegerEnv(
  envName: string,
  defaultValue: number,
  minValue: number,
  maxValue: number
): number {
  const rawValue = process.env[envName];
  const parsedValue = Number(rawValue);

  if (!Number.isFinite(parsedValue)) {
    return defaultValue;
  }

  return Math.min(maxValue, Math.max(minValue, Math.floor(parsedValue)));
}
