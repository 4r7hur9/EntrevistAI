/**
 * Arquivo: chat.schema.ts
 * Funcao geral: validar payloads de entrada dos endpoints de chat com Zod.
 * Descricao: define regras de validacao e tipos inferidos para start, message e finalize.
 */
import { z } from "zod";

// Schema do payload de início da entrevista com validação de profissão e nível.
export const startInterviewSchema = z.object({
  profession: z
    .string()
    .trim()
    .min(3, "profession must have at least 3 characters")
    .max(120, "profession must have at most 120 characters"),
  level: z
    .string()
    .trim()
    .min(2, "level must have at least 2 characters")
    .max(40, "level must have at most 40 characters")
    .default("junior")
});

// Schema do payload enviado a cada rodada de pergunta/resposta.
export const messageSchema = z.object({
  sessionId: z.string().trim().min(1, "sessionId is required"),
  message: z
    .string()
    .trim()
    .min(5, "message must have at least 5 characters")
    .max(4000, "message must have at most 4000 characters")
});

// Schema mínimo para encerrar sessão ativa de entrevista.
export const finalizeInterviewSchema = z.object({
  sessionId: z.string().trim().min(1, "sessionId is required")
});

// Tipo inferido do payload de início após validação no Zod.
export type StartInterviewInput = z.infer<typeof startInterviewSchema>;
// Tipo inferido do payload de mensagem por rodada.
export type MessageInput = z.infer<typeof messageSchema>;
// Tipo inferido do payload de finalização.
export type FinalizeInterviewInput = z.infer<typeof finalizeInterviewSchema>;
