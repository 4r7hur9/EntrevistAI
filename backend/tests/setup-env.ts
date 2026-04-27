/**
 * Arquivo: setup-env.ts
 * Funcao geral: preparar variaveis de ambiente para execucao de testes.
 * Descricao: estabelece configuracao minima e consistente para suites unitarias e de integracao.
 */
// Define provider mockado por padrao para testes nao dependerem de API externa.
process.env.PROFESSION_VALIDATION_PROVIDER_MODE =
  process.env.PROFESSION_VALIDATION_PROVIDER_MODE || "mock";
