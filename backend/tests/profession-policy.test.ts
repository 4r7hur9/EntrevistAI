/**
 * Arquivo: profession-policy.test.ts
 * Funcao geral: validar heuristicas, fallback e cache da politica de profissao.
 * Descricao: cobre degradacao local quando o classificador externo falha ou nao esta disponivel.
 */
import {
  clearProfessionValidationCache,
  evaluateProfessionForInterview
} from "../src/utils/profession-policy";

describe("profession policy resilience", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalProviderMode = process.env.PROFESSION_VALIDATION_PROVIDER_MODE;
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    clearProfessionValidationCache();
    jest.clearAllMocks();
    process.env.NODE_ENV = "development";
  });

  afterAll(() => {
    clearProfessionValidationCache();
    process.env.NODE_ENV = originalNodeEnv;

    if (originalProviderMode === undefined) {
      delete process.env.PROFESSION_VALIDATION_PROVIDER_MODE;
    } else {
      process.env.PROFESSION_VALIDATION_PROVIDER_MODE = originalProviderMode;
    }

    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }

    global.fetch = originalFetch;
  });

  it("supports common corporate professions locally without external provider", async () => {
    process.env.PROFESSION_VALIDATION_PROVIDER_MODE = "gemini";
    delete process.env.GEMINI_API_KEY;
    global.fetch = jest.fn() as unknown as typeof fetch;

    const result = await evaluateProfessionForInterview("Engenheiro de Software");

    expect(result).toEqual({
      supported: true
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("blocks concurso careers locally with a brief deterministic reason", async () => {
    process.env.PROFESSION_VALIDATION_PROVIDER_MODE = "gemini";
    delete process.env.GEMINI_API_KEY;
    global.fetch = jest.fn() as unknown as typeof fetch;

    const desembargador = await evaluateProfessionForInterview("Desembargador");
    const defensorPublico = await evaluateProfessionForInterview("Defensor Público");
    const oficialDeJustica = await evaluateProfessionForInterview("Oficial de Justiça");

    expect(desembargador).toEqual(
      expect.objectContaining({
        supported: false,
        category: "carreira_concurso",
        matchedKeyword: "desembargador",
        message: expect.stringContaining("concurso publico")
      })
    );
    expect(defensorPublico).toEqual(
      expect.objectContaining({
        supported: false,
        category: "carreira_concurso",
        matchedKeyword: "defensor publico",
        message: expect.stringContaining("concurso publico")
      })
    );
    expect(oficialDeJustica).toEqual(
      expect.objectContaining({
        supported: false,
        category: "carreira_concurso",
        matchedKeyword: "oficial de justica",
        message: expect.stringContaining("concurso publico")
      })
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("falls back to local heuristic and caches ambiguous professions when provider returns invalid JSON", async () => {
    process.env.PROFESSION_VALIDATION_PROVIDER_MODE = "gemini";
    process.env.GEMINI_API_KEY = "test-key";
    global.fetch = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: "Isto nao e JSON valido"
                  }
                ]
              }
            }
          ]
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json"
          }
        }
      )
    ) as unknown as typeof fetch;

    const firstResult = await evaluateProfessionForInterview("Gestor de Inovacao");
    const secondResult = await evaluateProfessionForInterview("Gestor de Inovacao");

    expect(firstResult).toEqual({
      supported: true
    });
    expect(secondResult).toEqual({
      supported: true
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
