/**
 * Arquivo: chat.controller.ts
 * Funcao geral: adaptar requisicoes HTTP do chat para os services de negocio.
 * Descricao: recebe req/res, delega ao service correspondente e repassa erros para o tratador global em app.ts.
 */
import { NextFunction, Request, Response } from "express";
import {
  finalizeInterviewService,
  processMessageService,
  startInterviewService
} from "../services/chat.service";
import { streamProcessMessageResult } from "../services/chat-stream.service";

// Controlador enxuto: delega ao service e preserva a semântica HTTP de criação da sessão.
export async function startInterview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await startInterviewService(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

// Controlador de rodada: processa mensagem do candidato sem acoplar regra de negócio ao nível HTTP.
export async function processMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await processMessageService(req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

// Controlador de rodada em streaming: preserva a regra de negocio e troca apenas o transporte HTTP.
export async function processMessageStream(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await processMessageService(req.body);
    await streamProcessMessageResult(res, result, {
      shouldContinue: () => !req.aborted && !res.destroyed && !res.writableEnded
    });
  } catch (error) {
    if (res.headersSent) {
      if (!res.writableEnded) {
        res.end();
      }

      return;
    }

    next(error);
  }
}

// Controlador de fechamento: consolida relatório e retorna o status final da sessão.
export async function finalizeInterview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await finalizeInterviewService(req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
