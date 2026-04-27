/**
 * Arquivo: index.ts
 * Funcao geral: compor o roteador raiz da API.
 * Descricao: agrega sub-rotas de dominio e define o prefixo publico usado pela aplicacao.
 */
import { Router } from "express";
import chatRoutes from "./chat.routes";

// Router raiz da API usado para compor módulos de rota por domínio.
const router = Router();

// Prefixo público para recursos do simulador de entrevista.
router.use("/chat", chatRoutes);

export default router;
