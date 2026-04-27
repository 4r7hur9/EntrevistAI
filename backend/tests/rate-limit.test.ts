/**
 * Arquivo: rate-limit.test.ts
 * Funcao geral: validar protecao de rate limit nos endpoints da API.
 * Descricao: assegura bloqueio apos exceder o limite configurado de requisicoes.
 */
import request from "supertest";

// Preserva configuracoes originais para restaurar ambiente ao fim da suite.
const originalEnableInTest = process.env.ENABLE_RATE_LIMIT_IN_TEST;
const originalLimit = process.env.RATE_LIMIT_MAX_REQUESTS;
const originalWindow = process.env.RATE_LIMIT_WINDOW_MS;
const probeRoute = "/api/rate-limit-probe";

// Forca rate limit ativo durante teste para validar protecao.
process.env.ENABLE_RATE_LIMIT_IN_TEST = "true";
process.env.RATE_LIMIT_MAX_REQUESTS = "10";
process.env.RATE_LIMIT_WINDOW_MS = "60000";

// Recarrega app apos alterar env para garantir que o rate limit inline de app.ts use esses valores.
jest.resetModules();
const app = require("../src/app").default;

// Restaura env original para nao contaminar outras suites.
afterAll(() => {
  if (originalEnableInTest === undefined) {
    delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
  } else {
    process.env.ENABLE_RATE_LIMIT_IN_TEST = originalEnableInTest;
  }

  if (originalLimit === undefined) {
    delete process.env.RATE_LIMIT_MAX_REQUESTS;
  } else {
    process.env.RATE_LIMIT_MAX_REQUESTS = originalLimit;
  }

  if (originalWindow === undefined) {
    delete process.env.RATE_LIMIT_WINDOW_MS;
  } else {
    process.env.RATE_LIMIT_WINDOW_MS = originalWindow;
  }

  jest.resetModules();
});

// Verifica comportamento de limite de requisicoes por janela.
describe("api rate limit", () => {
  // Primeiras requisicoes passam, excedente deve retornar RATE_LIMIT_EXCEEDED.
  it("returns RATE_LIMIT_EXCEEDED after configured threshold", async () => {
    for (let requestIndex = 1; requestIndex <= 10; requestIndex += 1) {
      await request(app).get(probeRoute).expect(404);
    }

    const response = await request(app).get(probeRoute);

    expect(response.status).toBe(429);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "RATE_LIMIT_EXCEEDED",
          category: "business"
        })
      })
    );
  });
});
