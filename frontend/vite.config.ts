/**
 * Arquivo: vite.config.ts
 * Funcao geral: configurar build e servidor de desenvolvimento do frontend.
 * Descricao: registra plugin React e encaminha chamadas `/api` para o backend durante desenvolvimento.
 */
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET ?? "http://127.0.0.1:3000";

// Centraliza configuracao do Vite para manter ambiente local e pipeline de build consistentes.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: devProxyTarget,
        changeOrigin: true
      }
    }
  }
});
