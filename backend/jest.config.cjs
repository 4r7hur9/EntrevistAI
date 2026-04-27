/**
 * Arquivo: jest.config.cjs
 * Funcao geral: configurar o ambiente de testes unitarios/integracao do backend com Jest.
 * Descricao: define preset TypeScript, bootstrap de ambiente, escopo dos testes e regras de cobertura.
 */
/** @type {import('jest').Config} */
module.exports = {
  // Usa ts-jest para executar testes escritos em TypeScript sem build manual previo.
  preset: "ts-jest",
  // Executa testes no runtime Node.js (sem DOM/browser).
  testEnvironment: "node",
  // Limita descoberta de testes ao diretorio oficial de testes do backend.
  roots: ["<rootDir>/tests"],
  // Carrega variaveis e ajustes de ambiente antes da execucao das suites.
  setupFiles: ["<rootDir>/tests/setup-env.ts"],
  // Limpa mocks automaticamente entre testes para evitar vazamento de estado.
  clearMocks: true,
  // Define quais arquivos de codigo-fonte entram no calculo de cobertura.
  collectCoverageFrom: ["src/**/*.ts"],
  // Ignora caminhos que nao devem ser tratados como testes executaveis.
  testPathIgnorePatterns: ["/node_modules/", "/dist/"]
};
