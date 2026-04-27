/**
 * Arquivo: ai.service.test.ts
 * Funcao geral: validar comportamento da camada de IA em fallback e erros de integracao.
 * Descricao: cobre geracao de pergunta, avaliacao e relatorio em cenarios sem chave e em modo estrito.
 */
import { InterviewSession } from "../src/data/session.types";
import {
  evaluateCandidateAnswer,
  generateFinalReport,
  generateInterviewQuestion
} from "../src/services/ai.service";

// Valida resiliencia da camada de IA quando chave/provedor nao estao disponiveis.
describe("ai service fallback behavior", () => {
  const originalApiKey = process.env.GEMINI_API_KEY;

  // Garante que cada teste rode sem chave para forcar caminho de fallback local.
  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
  });

  // Restaura estado global de ambiente para nao contaminar outras suites.
  afterAll(() => {
    if (originalApiKey) {
      process.env.GEMINI_API_KEY = originalApiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  });

  // Deve gerar pergunta local previsivel quando nao ha credencial de IA.
  it("generates a fallback question when API key is missing", async () => {
    const question = await generateInterviewQuestion({
      profession: "Desenvolvedor Front-end Junior",
      level: "junior",
      askedQuestions: [],
      givenAnswers: [],
      priorEvaluations: []
    });

    expect(question).toContain("Vamos simular uma entrevista");
  });

  // Deve retornar avaliacao heuristica valida sem chamar provedor externo.
  it("evaluates answers with fallback heuristic when API key is missing", async () => {
    const evaluation = await evaluateCandidateAnswer({
      profession: "Desenvolvedor Back-end Junior",
      level: "junior",
      question: "Conte sobre um desafio tecnico que voce resolveu.",
      answer:
        "Analisei gargalos, alinhei com o time e implementei cache para melhorar o tempo de resposta."
    });

    expect(evaluation.feedback).toEqual(expect.any(String));
    expect(evaluation.feedback).toMatch(/A sua resposta|Você/);
    expect(evaluation.feedback).not.toMatch(/a resposta do candidato|o candidato|a candidata/i);
    expect(evaluation.softSkills.comunicacao).toBeGreaterThanOrEqual(1);
    expect(evaluation.softSkills.comunicacao).toBeLessThanOrEqual(5);
  });

  it("normalizes provider feedback to second person before returning it", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalFetch = global.fetch;

    try {
      process.env.NODE_ENV = "development";
      process.env.GEMINI_API_KEY = "test-key";
      global.fetch = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        feedback:
                          "A resposta do candidato foi extremamente breve e nao demonstrou iniciativa. Seria esperado que, mesmo sem experiencia direta, o candidato tentasse relacionar outras vivencias.",
                        softSkills: {
                          comunicacao: 2,
                          clareza: 2,
                          adaptabilidade: 2,
                          resolucao_problemas: 2,
                          trabalho_equipe: 2,
                          pensamento_critico: 2
                        }
                      })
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

      const evaluation = await evaluateCandidateAnswer({
        profession: "Desenvolvedor Back-end Junior",
        level: "junior",
        question: "Conte sobre sua experiencia anterior.",
        answer: "Atuei em projetos academicos e fiz trabalhos freelance."
      });

      expect(evaluation.feedback).toContain("A sua resposta foi extremamente breve");
      expect(evaluation.feedback).toContain("você tentasse relacionar outras vivencias");
      expect(evaluation.feedback).not.toMatch(/a resposta do candidato|o candidato|a candidata/i);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      global.fetch = originalFetch;
      delete process.env.GEMINI_API_KEY;
    }
  });

  // Deve consolidar relatorio com limites de score corretos no fallback.
  it("builds a fallback final report when API key is missing", async () => {
    const session: InterviewSession = {
      sessionId: "session-1",
      profession: "QA Junior",
      level: "junior",
      status: "active",
      currentQuestionId: "q-1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      questions: [
        {
          id: "q-1",
          content: "Fale sobre sua experiencia com testes.",
          createdAt: new Date().toISOString()
        }
      ],
      answers: [
        {
          id: "a-1",
          questionId: "q-1",
          content: "Participei de automacao de testes e melhoria de cobertura.",
          createdAt: new Date().toISOString()
        }
      ],
      evaluations: [
        {
          id: "e-1",
          questionId: "q-1",
          feedback: "Boa resposta.",
          softSkills: {
            comunicacao: 4,
            clareza: 4,
            adaptabilidade: 3,
            resolucao_problemas: 4,
            trabalho_equipe: 3,
            pensamento_critico: 4
          },
          createdAt: new Date().toISOString()
        }
      ]
    };

    const report = await generateFinalReport({ session });

    expect(report.summary).toEqual(expect.any(String));
    expect(report.summary).toMatch(/Resultado final|você|Seus principais destaques|seus pontos/i);
    expect(report.overallScore).toBeGreaterThanOrEqual(0);
    expect(report.overallScore).toBeLessThanOrEqual(10);
    expect(report.approved).toBe(true);
    expect(report.approvalStatus).toBe("approved");
    expect(report.approvalThreshold).toBe(6);
    expect(report.softSkills.comunicacao).toBeGreaterThanOrEqual(0);
    expect(report.softSkills.comunicacao).toBeLessThanOrEqual(1.66);
    expect(report.strengths.length).toBeGreaterThan(0);
  });

  it("marks the final report as not approved when score is below 6", async () => {
    const session: InterviewSession = {
      sessionId: "session-low-score",
      profession: "QA Junior",
      level: "junior",
      status: "active",
      currentQuestionId: "q-1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      questions: [
        {
          id: "q-1",
          content: "Fale sobre sua experiencia com testes.",
          createdAt: new Date().toISOString()
        }
      ],
      answers: [
        {
          id: "a-1",
          questionId: "q-1",
          content: "Tenho pouca experiencia e ainda estou aprendendo.",
          createdAt: new Date().toISOString()
        }
      ],
      evaluations: [
        {
          id: "e-1",
          questionId: "q-1",
          feedback: "Resposta superficial.",
          softSkills: {
            comunicacao: 1,
            clareza: 1,
            adaptabilidade: 1,
            resolucao_problemas: 1,
            trabalho_equipe: 1,
            pensamento_critico: 1
          },
          createdAt: new Date().toISOString()
        }
      ]
    };

    const report = await generateFinalReport({ session });

    expect(report.overallScore).toBeLessThan(6);
    expect(report.approved).toBe(false);
    expect(report.approvalStatus).toBe("not_approved");
    expect(report.approvalThreshold).toBe(6);
    expect(report.summary).toMatch(/não foi aprovado/i);
  });

  it("normalizes final report language to second person before returning it", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalFetch = global.fetch;

    const session: InterviewSession = {
      sessionId: "session-2",
      profession: "QA Pleno",
      level: "pleno",
      status: "active",
      currentQuestionId: "q-1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      questions: [
        {
          id: "q-1",
          content: "Como voce lida com incidentes em producao?",
          createdAt: new Date().toISOString()
        }
      ],
      answers: [
        {
          id: "a-1",
          questionId: "q-1",
          content: "Eu priorizo impacto, alinho com o time e acompanho a correcao ate estabilizar.",
          createdAt: new Date().toISOString()
        }
      ],
      evaluations: [
        {
          id: "e-1",
          questionId: "q-1",
          feedback: "Boa resposta.",
          softSkills: {
            comunicacao: 4,
            clareza: 4,
            adaptabilidade: 4,
            resolucao_problemas: 4,
            trabalho_equipe: 4,
            pensamento_critico: 4
          },
          createdAt: new Date().toISOString()
        }
      ]
    };

    try {
      process.env.NODE_ENV = "development";
      process.env.GEMINI_API_KEY = "test-key";
      global.fetch = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summary:
                          "O candidato demonstrou boa capacidade de priorizacao e a resposta do candidato mostrou clareza na condução do incidente.",
                        overallScore: 8.1,
                        softSkills: {
                          comunicacao: 4,
                          clareza: 4,
                          adaptabilidade: 4,
                          resolucao_problemas: 4,
                          trabalho_equipe: 4,
                          pensamento_critico: 4
                        },
                        strengths: [
                          "O candidato demonstrou boa comunicacao com o time.",
                          "A resposta do candidato mostrou clareza."
                        ],
                        improvements: [
                          "O candidato pode aprofundar exemplos de impacto.",
                          "A candidata pode detalhar melhor os aprendizados."
                        ]
                      })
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

      const report = await generateFinalReport({ session });

      expect(report.approved).toBe(true);
      expect(report.approvalStatus).toBe("approved");
      expect(report.approvalThreshold).toBe(6);
      expect(report.summary).toMatch(/Resultado final: você foi aprovado/i);
      expect(report.summary).toContain("você demonstrou boa capacidade de priorizacao");
      expect(report.summary).toContain("a sua resposta mostrou clareza");
      expect(report.summary).not.toMatch(/o candidato|a candidata|a resposta do candidato/i);
      expect(report.strengths).toEqual([
        "você demonstrou boa comunicacao com o time.",
        "A sua resposta mostrou clareza."
      ]);
      expect(report.improvements).toEqual([
        "você pode aprofundar exemplos de impacto.",
        "você pode detalhar melhor os aprendizados."
      ]);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      global.fetch = originalFetch;
      delete process.env.GEMINI_API_KEY;
    }
  });

  // Em modo estrito, erro 401/403 do provedor nao pode cair para fallback silencioso.
  it("fails fast in strict AI mode when provider returns unauthorized", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalStrictMode = process.env.STRICT_AI_MODE;
    const originalFetch = global.fetch;

    try {
      process.env.NODE_ENV = "development";
      process.env.STRICT_AI_MODE = "true";
      process.env.GEMINI_API_KEY = "invalid-key";
      global.fetch = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              message: "invalid api key"
            }
          }),
          {
            status: 401,
            headers: {
              "Content-Type": "application/json"
            }
          }
        )
      ) as unknown as typeof fetch;

      await expect(
        evaluateCandidateAnswer({
          profession: "Desenvolvedor Back-end",
          level: "junior",
          question: "Conte um desafio recente.",
          answer: "Organizei a analise, executei o plano e medi o impacto."
        })
      ).rejects.toMatchObject({
        code: "INTEGRATION_ERROR",
        statusCode: 502
      });
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      if (originalStrictMode === undefined) {
        delete process.env.STRICT_AI_MODE;
      } else {
        process.env.STRICT_AI_MODE = originalStrictMode;
      }
      global.fetch = originalFetch;
    }
  });

  // Em modo estrito, ausencia de chave tambem deve ser erro de integracao imediato.
  it("fails fast in strict AI mode when API key is missing", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalStrictMode = process.env.STRICT_AI_MODE;
    const originalApiKey = process.env.GEMINI_API_KEY;

    try {
      process.env.NODE_ENV = "development";
      process.env.STRICT_AI_MODE = "true";
      delete process.env.GEMINI_API_KEY;

      await expect(
        evaluateCandidateAnswer({
          profession: "Desenvolvedor Back-end",
          level: "junior",
          question: "Conte um desafio recente.",
          answer: "Estruturei o plano, alinhei prioridades e acompanhei impacto."
        })
      ).rejects.toMatchObject({
        code: "INTEGRATION_ERROR",
        statusCode: 502
      });
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      if (originalStrictMode === undefined) {
        delete process.env.STRICT_AI_MODE;
      } else {
        process.env.STRICT_AI_MODE = originalStrictMode;
      }

      if (originalApiKey === undefined) {
        delete process.env.GEMINI_API_KEY;
      } else {
        process.env.GEMINI_API_KEY = originalApiKey;
      }
    }
  });
});
