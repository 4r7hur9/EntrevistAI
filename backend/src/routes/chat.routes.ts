/**
 * Arquivo: chat.routes.ts
 * Funcao geral: declarar endpoints HTTP do dominio de chat da entrevista.
 * Descricao: mapeia rotas /start, /message e /finalize para seus controladores.
 */
import { Router } from "express";
import {
  finalizeInterview,
  processMessage,
  processMessageStream,
  startInterview
} from "../controllers/chat.controller";

// Router dedicado ao fluxo de chat da entrevista (início, rodada e finalização).
const router = Router();

// Endpoint de abertura da sessão de entrevista.
router.post("/start", startInterview);
router.post("/message/stream", processMessageStream);
// Endpoint de processamento de cada resposta do candidato.
router.post("/message", processMessage);
// Endpoint de encerramento com geração do relatório final.
router.post("/finalize", finalizeInterview);

export default router;
