/**
 * Arquivo: chat.schema.test.ts
 * Funcao geral: garantir regras de validacao dos schemas de chat.
 * Descricao: verifica limites de campos, obrigatoriedade e defaults usados pelos endpoints.
 */
import {
  finalizeInterviewSchema,
  messageSchema,
  startInterviewSchema
} from "../src/schemas/chat.schema";

// Garante que os contratos de entrada mantenham limites e defaults esperados.
describe("chat schema validation", () => {
  // Deve aplicar "junior" como nivel padrao quando o campo nao for informado.
  it("applies default level for startInterviewSchema", () => {
    const parsed = startInterviewSchema.parse({
      profession: "  Desenvolvedor Front-end Junior  "
    });

    expect(parsed).toEqual({
      profession: "Desenvolvedor Front-end Junior",
      level: "junior"
    });
  });

  // Profissao curta demais deve ser invalidada.
  it("rejects profession shorter than 3 characters", () => {
    expect(() =>
      startInterviewSchema.parse({
        profession: "ab"
      })
    ).toThrow();
  });

  // Profissao acima do limite maximo deve ser invalidada.
  it("rejects profession longer than 120 characters", () => {
    expect(() =>
      startInterviewSchema.parse({
        profession: "a".repeat(121)
      })
    ).toThrow();
  });

  // Message schema deve remover espacos extras e manter payload normalizado.
  it("trims and validates message payload", () => {
    const parsed = messageSchema.parse({
      sessionId: "  session-1  ",
      message: "  resposta valida para entrevista  "
    });

    expect(parsed).toEqual({
      sessionId: "session-1",
      message: "resposta valida para entrevista"
    });
  });

  // Respostas muito curtas nao sao aceitas para avaliacao.
  it("rejects message shorter than 5 characters", () => {
    expect(() =>
      messageSchema.parse({
        sessionId: "session-1",
        message: "abc"
      })
    ).toThrow();
  });

  // Respostas acima do limite de tamanho devem ser bloqueadas.
  it("rejects message longer than 4000 characters", () => {
    expect(() =>
      messageSchema.parse({
        sessionId: "session-1",
        message: "a".repeat(4001)
      })
    ).toThrow();
  });

  // Finalizacao exige sessionId nao vazio.
  it("requires sessionId on finalizeInterviewSchema", () => {
    expect(() =>
      finalizeInterviewSchema.parse({
        sessionId: "   "
      })
    ).toThrow();
  });
});
