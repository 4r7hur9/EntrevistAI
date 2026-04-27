/**
 * Arquivo: main.tsx
 * Funcao geral: inicializar a aplicacao React no navegador.
 * Descricao: monta o componente raiz dentro de `#root` e ativa verificacoes de desenvolvimento.
 */
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Cria a raiz React e renderiza a aplicacao com StrictMode para detectar efeitos colaterais em dev.
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
