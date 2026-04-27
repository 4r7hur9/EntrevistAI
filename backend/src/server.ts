/**
 * Arquivo: server.ts
 * Funcao geral: inicializar o servidor HTTP em uma porta configuravel.
 * Descricao: separa o bind de porta do app para facilitar testes e reutilizacao da instancia Express.
 */
import app from "./app";

const port = Number(process.env.PORT ?? 3000);

// Inicialização explícita do servidor HTTP, separada do app para facilitar testes sem bind de porta.
app.listen(port, () => {
  console.log(`Backend running on port ${port}`);
});
