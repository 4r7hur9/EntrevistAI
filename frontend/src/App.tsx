/**
 * Arquivo: App.tsx
 * Funcao geral: definir o componente raiz de interface.
 * Descricao: controla o roteamento principal entre landing page e simulador de entrevistas.
 */
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ChatPage } from "./pages/ChatPage";
import { LandingPage } from "./pages/LandingPage";

// Encapsula as rotas publicas para manter uma entrada clara entre apresentacao e uso do chat.
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
