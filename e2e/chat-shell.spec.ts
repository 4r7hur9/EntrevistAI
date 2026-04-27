/**
 * Arquivo: chat-shell.spec.ts
 * Funcao geral: validar o fluxo E2E completo do simulador de entrevista no navegador.
 * Descricao: cobre inicio da sessao, rodadas de resposta, finalizacao automatica e exibicao do relatorio final.
 */
import { expect, test } from "@playwright/test";

// Fluxo ponta a ponta: bootstrap da sessao, rodadas de entrevista e renderizacao final.
test("integration flow: frontend + backend with configured profession-validation provider", async ({ page }) => {
  // Aumenta timeout para acomodar subida de servicos e chamadas de IA/fallback durante o fluxo.
  test.setTimeout(120_000);

  // Abre a aplicacao na baseURL configurada pelo Playwright.
  await page.goto("/");

  // Seletores principais usados ao longo do teste para entrada e envio de mensagens.
  const input = page.getByPlaceholder("Digite sua mensagem...");
  const sendButton = page.getByRole("button", { name: "Enviar" });
  const particlesContainer = page.locator("#tsparticles-bg");
  const particlesCanvas = page.locator("#tsparticles-bg canvas");

  // Confirma estado inicial da UI antes de iniciar a entrevista.
  await expect(input).toBeVisible();
  await expect(page.getByText(/simular uma entrevista/i)).toBeVisible({ timeout: 30_000 });
  await expect(particlesContainer).toBeVisible({ timeout: 30_000 });
  await expect(particlesCanvas).toBeVisible({ timeout: 30_000 });
  await expect(particlesContainer).toHaveCSS("pointer-events", "none");

  // Aguarda resposta do endpoint de start para garantir que a sessao foi criada.
  const startResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/chat/start") && response.request().method() === "POST",
    { timeout: 30_000 }
  );
  await input.fill("Desenvolvedor Front-end");
  await sendButton.click();
  const startResponse = await startResponsePromise;
  expect(startResponse.status()).toBe(201);

  await expect(page.getByText(/Vamos simular uma entrevista para/i)).toBeVisible({
    timeout: 30_000
  });

  // Envia respostas em loop ate o backend indicar que a sessao deve ser finalizada.
  let finalizedByBackend = false;
  for (let index = 0; index < 8; index += 1) {
    const messageResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/chat/message") && response.request().method() === "POST",
      { timeout: 30_000 }
    );

    await input.fill(
      `Resposta rodada ${index + 1}: descrevi contexto, acao, resultado e aprendizado em colaboracao com o time.`
    );
    await sendButton.click();

    const messageResponse = await messageResponsePromise;
    expect(messageResponse.status()).toBe(200);
    const payload = (await messageResponse.json()) as {
      shouldFinalize?: boolean;
      reply?: string;
    };

    expect(typeof payload.reply).toBe("string");
    if (payload.shouldFinalize) {
      // Sai do loop quando o backend sinaliza encerramento da etapa de perguntas.
      finalizedByBackend = true;
      break;
    }
  }

  expect(finalizedByBackend).toBe(true);
  // Verifica exibicao do relatorio final e da mensagem separada de encerramento.
  await expect(page.getByText(/RELAT.*FINAL DA ENTREVISTA/i)).toBeVisible({
    timeout: 30_000
  });
  await expect(page.getByText(/Nota final de desempenho/i)).toBeVisible();
  await expect(
    page.getByText(/Simula.*encerrada.*iniciar novamente.*digite sua profiss/i)
  ).toBeVisible();
});
