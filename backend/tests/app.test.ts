/**
 * Arquivo: app.test.ts
 * Funcao geral: validar o contrato HTTP da aplicacao Express.
 * Descricao: testa health-check, validacoes de entrada, rotas principais e resposta padrao de erros.
 */
import request from "supertest";
import app from "../src/app";
import { interviewSessionStore } from "../src/data/session.store";

// Coleta respostas textuais completas para validar rotas SSE com supertest.
function collectTextResponse(
  res: NodeJS.ReadableStream & { setEncoding: (encoding: BufferEncoding) => void },
  callback: (error: Error | null, body: string) => void
): void {
  let responseText = "";
  res.setEncoding("utf8");
  res.on("data", (chunk) => {
    responseText += chunk;
  });
  res.on("end", () => {
    callback(null, responseText);
  });
}

// Faz parse dos blocos SSE retornando evento e payload JSON de cada frame.
function parseSseEvents(rawStream: string): Array<{ event: string; data: unknown }> {
  return rawStream
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split(/\r?\n/);
      const eventLine = lines.find((line) => line.startsWith("event:")) ?? "event: message";
      const dataLine = lines.find((line) => line.startsWith("data:")) ?? "data: null";

      return {
        event: eventLine.slice("event:".length).trim(),
        data: JSON.parse(dataLine.slice("data:".length).trim())
      };
    });
}

// Exercita o contrato HTTP ponta a ponta da API sem mock de rotas.
describe("backend phase 2 base flow", () => {
  // Isola os testes limpando estado persistido entre cenarios.
  beforeEach(async () => {
    await interviewSessionStore.clear();
  });

  // Health-check deve responder 200 com metadados basicos do servico.
  it("returns health status", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(
      expect.objectContaining({
        status: "ok",
        service: "entrev-ia-backend"
      })
    );
  });

  // Rotas nao mapeadas devem seguir contrato padrao NOT_FOUND.
  it("returns structured not found error", async () => {
    const response = await request(app).post("/api/unknown-route").send({});

    expect(response.status).toBe(404);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "NOT_FOUND",
          category: "not_found",
          requestId: expect.any(String),
          timestamp: expect.any(String)
        })
      })
    );
  });

  // Inicio sem campos obrigatorios deve cair em VALIDATION_ERROR.
  it("validates required fields for interview start", async () => {
    const response = await request(app).post("/api/chat/start").send({});

    expect(response.status).toBe(400);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "VALIDATION_ERROR",
          category: "validation",
          requestId: expect.any(String),
          timestamp: expect.any(String)
        })
      })
    );
  });

  // Profissoes bloqueadas por politica devem retornar UNSUPPORTED_PROFESSION.
  it("blocks interview start for unsupported professions with guidance", async () => {
    const response = await request(app).post("/api/chat/start").send({
      profession: "Politico"
    });

    expect(response.status).toBe(422);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "UNSUPPORTED_PROFESSION",
          category: "business",
          message: expect.stringContaining("nao e elegivel"),
          requestId: expect.any(String),
          timestamp: expect.any(String)
        })
      })
    );
  });

  // Carreiras de concurso mapeadas localmente devem retornar motivo curto e previsivel.
  it("blocks concurso careers with deterministic local reason", async () => {
    const response = await request(app).post("/api/chat/start").send({
      profession: "Defensor Público"
    });

    expect(response.status).toBe(422);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "UNSUPPORTED_PROFESSION",
          category: "business",
          message: expect.stringContaining("concurso publico"),
          requestId: expect.any(String),
          timestamp: expect.any(String)
        })
      })
    );
  });

  // Termos aleatorios sem semantica de cargo devem ser recusados com 422.
  it("rejects random terms that are not corporate professions", async () => {
    const response = await request(app).post("/api/chat/start").send({
      profession: "banana"
    });

    expect(response.status).toBe(422);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "UNSUPPORTED_PROFESSION",
          category: "business",
          message: expect.stringContaining("nao representa uma profissao corporativa"),
          requestId: expect.any(String),
          timestamp: expect.any(String)
        })
      })
    );
  });

  // Profissoes corporativas comuns devem seguir via heuristica local mesmo sem provedor disponivel.
  it("starts interview with local validation when profession provider config is unavailable", async () => {
    const originalProviderMode = process.env.PROFESSION_VALIDATION_PROVIDER_MODE;
    const originalApiKey = process.env.GEMINI_API_KEY;

    try {
      process.env.PROFESSION_VALIDATION_PROVIDER_MODE = "gemini";
      delete process.env.GEMINI_API_KEY;

      const response = await request(app).post("/api/chat/start").send({
        profession: "Engenheiro de Software"
      });

      expect(response.status).toBe(201);
      expect(response.body).toEqual(
        expect.objectContaining({
          sessionId: expect.any(String),
          message: expect.any(String),
          maxQuestions: expect.any(Number)
        })
      );
    } finally {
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
    }
  });

  // Corpo JSON quebrado deve ser mapeado para erro de validacao estruturado.
  it("returns structured validation error for malformed JSON body", async () => {
    const response = await request(app)
      .post("/api/chat/start")
      .set("Content-Type", "application/json")
      .send('{"profession": "Engenheiro"');

    expect(response.status).toBe(400);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "VALIDATION_ERROR",
          category: "validation",
          requestId: expect.any(String),
          timestamp: expect.any(String)
        })
      })
    );
  });

  // Charset invalido no corpo deve retornar 415 com contrato de validacao.
  it("returns structured validation error for unsupported request charset", async () => {
    const response = await request(app)
      .post("/api/chat/start")
      .set("Content-Type", "application/json; charset=BOGUS")
      .send('{"profession":"Engenheiro de Software"}');

    expect(response.status).toBe(415);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "VALIDATION_ERROR",
          category: "validation",
          requestId: expect.any(String),
          timestamp: expect.any(String)
        })
      })
    );
  });

  // Fluxo feliz de start deve criar sessao com primeira pergunta.
  it("creates an interview session with valid payload", async () => {
    const response = await request(app).post("/api/chat/start").send({
      profession: "Desenvolvedor Front-end Junior"
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(
      expect.objectContaining({
        sessionId: expect.any(String),
        message: expect.stringContaining("Vamos simular uma entrevista"),
        maxQuestions: expect.any(Number)
      })
    );
  });

  // Mensagem valida deve retornar feedback, avaliacao e proxima pergunta.
  it("processes message and returns evaluation + next question", async () => {
    const startResponse = await request(app).post("/api/chat/start").send({
      profession: "Desenvolvedor Back-end Junior"
    });

    const sessionId = startResponse.body.sessionId as string;

    const messageResponse = await request(app).post("/api/chat/message").send({
      sessionId,
      message:
        "No ultimo projeto analisei um problema de performance, alinhei com o time e apliquei uma solucao com cache."
    });

    expect(messageResponse.status).toBe(200);
    expect(messageResponse.body).toEqual(
      expect.objectContaining({
        reply: expect.stringMatching(/pr.xima pergunta/i),
        shouldFinalize: false,
        remainingQuestions: expect.any(Number),
        evaluation: expect.objectContaining({
          feedback: expect.any(String),
          softSkills: expect.objectContaining({
            comunicacao: expect.any(Number),
            clareza: expect.any(Number),
            adaptabilidade: expect.any(Number),
            resolucao_problemas: expect.any(Number),
            trabalho_equipe: expect.any(Number),
            pensamento_critico: expect.any(Number)
          })
        })
      })
    );
  });

  // Endpoint SSE deve transmitir o reply em chunks e fechar com o payload final da rodada.
  it("streams message replies over SSE", async () => {
    const startResponse = await request(app).post("/api/chat/start").send({
      profession: "Desenvolvedor Back-end Junior"
    });

    const sessionId = startResponse.body.sessionId as string;

    const streamResponse = await request(app)
      .post("/api/chat/message/stream")
      .send({
        sessionId,
        message:
          "No ultimo projeto investiguei uma falha intermitente, alinhei o diagnostico com o time e estabilizei a entrega."
      })
      .buffer(true)
      .parse(collectTextResponse as unknown as (res: any, callback: (err: Error | null, body: unknown) => void) => void);

    expect(streamResponse.status).toBe(200);
    expect(streamResponse.headers["content-type"]).toContain("text/event-stream");

    const events = parseSseEvents(streamResponse.body as string);
    const chunkEvents = events.filter((event) => event.event === "chunk");
    const completeEvent = events.find((event) => event.event === "complete");

    expect(chunkEvents.length).toBeGreaterThan(0);
    expect(completeEvent).toBeDefined();

    const streamedReply = chunkEvents
      .map((event) => (event.data as { delta: string }).delta)
      .join("");
    const completedPayload = completeEvent?.data as {
      reply: string;
      shouldFinalize: boolean;
      remainingQuestions: number;
    };

    expect(streamedReply).toBe(completedPayload.reply);
    expect(completedPayload.reply).toMatch(/pr.xima pergunta/i);
    expect(completedPayload.shouldFinalize).toBe(false);
    expect(completedPayload.remainingQuestions).toBeGreaterThanOrEqual(0);
  });

  // Finalizacao de sessao ativa deve retornar relatorio consolidado.
  it("finalizes an active interview and returns consolidated report", async () => {
    const startResponse = await request(app).post("/api/chat/start").send({
      profession: "QA Junior"
    });

    const sessionId = startResponse.body.sessionId as string;

    await request(app).post("/api/chat/message").send({
      sessionId,
      message: "Eu documentei o problema, alinhei com o time e validei a correcao em ambiente de teste."
    });

    const finalizeResponse = await request(app).post("/api/chat/finalize").send({ sessionId });

    expect(finalizeResponse.status).toBe(200);
    expect(finalizeResponse.body).toEqual(
      expect.objectContaining({
        sessionStatus: "finalized",
        report: expect.objectContaining({
          overallScore: expect.any(Number),
          approved: expect.any(Boolean),
          approvalStatus: expect.stringMatching(/approved|not_approved/),
          approvalThreshold: expect.any(Number),
          softSkills: expect.any(Object),
          strengths: expect.any(Array),
          improvements: expect.any(Array)
        })
      })
    );
  });

  // Mensagem com sessionId inexistente deve retornar SESSION_NOT_FOUND.
  it("returns 404 when sending message to an unknown session", async () => {
    const response = await request(app).post("/api/chat/message").send({
      sessionId: "session-does-not-exist",
      message: "Mensagem valida para teste."
    });

    expect(response.status).toBe(404);
    expect(response.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "SESSION_NOT_FOUND"
        })
      })
    );
  });

  // Sessoes finalizadas nao aceitam novas mensagens.
  it("blocks messaging after interview is finalized", async () => {
    const startResponse = await request(app).post("/api/chat/start").send({
      profession: "Product Manager Junior"
    });

    const sessionId = startResponse.body.sessionId as string;

    await request(app).post("/api/chat/message").send({
      sessionId,
      message: "Eu gosto de organizar backlog e priorizar com base em impacto."
    });

    await request(app).post("/api/chat/finalize").send({ sessionId });

    const messageAfterFinalizeResponse = await request(app).post("/api/chat/message").send({
      sessionId,
      message: "Tentando enviar apos finalizar."
    });

    expect(messageAfterFinalizeResponse.status).toBe(409);
    expect(messageAfterFinalizeResponse.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "SESSION_FINALIZED"
        })
      })
    );
  });

  // Finalizacao sem nenhuma resposta deve ser recusada por regra de negocio.
  it("does not allow finalize without answers", async () => {
    const startResponse = await request(app).post("/api/chat/start").send({
      profession: "Analista de Dados Junior"
    });

    const sessionId = startResponse.body.sessionId as string;

    const finalizeResponse = await request(app).post("/api/chat/finalize").send({ sessionId });

    expect(finalizeResponse.status).toBe(422);
    expect(finalizeResponse.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "SESSION_NOT_READY"
        })
      })
    );
  });

  // Apos atingir limite de perguntas, novas mensagens devem exigir finalizacao.
  it("blocks messaging when session is awaiting finalization", async () => {
    const startResponse = await request(app).post("/api/chat/start").send({
      profession: "Engenheiro de Software Junior"
    });

    const sessionId = startResponse.body.sessionId as string;

    for (let step = 0; step < startResponse.body.maxQuestions; step += 1) {
      const messageResponse = await request(app).post("/api/chat/message").send({
        sessionId,
        message: `Resposta de teste nÃºmero ${step + 1} com contexto suficiente para validaÃ§Ã£o.`
      });

      if (step === startResponse.body.maxQuestions - 1) {
        expect(messageResponse.status).toBe(200);
        expect(messageResponse.body).toEqual(
          expect.objectContaining({
            shouldFinalize: true,
            remainingQuestions: 0
          })
        );
      }
    }

    const afterLimitResponse = await request(app).post("/api/chat/message").send({
      sessionId,
      message: "Mensagem extra apos limite da entrevista."
    });

    expect(afterLimitResponse.status).toBe(409);
    expect(afterLimitResponse.body).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "SESSION_AWAITING_FINALIZE"
        })
      })
    );
  });
});




