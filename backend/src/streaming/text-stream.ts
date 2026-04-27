/**
 * Arquivo: text-stream.ts
 * Funcao geral: dividir respostas textuais em fragmentos menores para envio gradual.
 * Descricao: controla tamanho dos chunks, ritmo de emissao e cancelamento cooperativo do stream.
 */
interface TextStreamOptions {
  chunkSize?: number;
  chunkDelayMs?: number;
  shouldContinue?: () => boolean;
}

interface TextChunk {
  index: number;
  delta: string;
  accumulatedText: string;
}

const DEFAULT_STREAM_CHUNK_SIZE = getPositiveIntegerEnv("STREAMING_CHUNK_SIZE", 28, 8, 240);
const DEFAULT_STREAM_CHUNK_DELAY_MS = getDefaultChunkDelayMs();

// Emite o texto em partes menores para simular digitacao e melhorar a percepcao de resposta.
export async function streamTextGradually(
  text: string,
  onChunk: (chunk: TextChunk) => void | Promise<void>,
  options: TextStreamOptions = {}
): Promise<void> {
  const chunks = splitTextIntoChunks(text, options.chunkSize ?? DEFAULT_STREAM_CHUNK_SIZE);
  const chunkDelayMs = options.chunkDelayMs ?? DEFAULT_STREAM_CHUNK_DELAY_MS;
  let accumulatedText = "";

  for (let index = 0; index < chunks.length; index += 1) {
    if (options.shouldContinue && !options.shouldContinue()) {
      return;
    }

    const delta = chunks[index];
    accumulatedText += delta;
    await onChunk({
      index,
      delta,
      accumulatedText
    });

    if (index < chunks.length - 1 && chunkDelayMs > 0) {
      await wait(chunkDelayMs);
    }
  }
}

// Agrupa palavras e espacos proximos para evitar cortes artificiais no meio do texto.
function splitTextIntoChunks(text: string, chunkSize: number): string[] {
  const normalizedText = text ?? "";
  if (!normalizedText) {
    return [""];
  }

  const wordLikeTokens = normalizedText.match(/\S+\s*/g);
  if (!wordLikeTokens) {
    return splitOversizedToken(normalizedText, chunkSize);
  }

  const chunks: string[] = [];
  let currentChunk = "";

  for (const token of wordLikeTokens) {
    if (token.length > chunkSize) {
      if (currentChunk) {
        chunks.push(currentChunk);
        currentChunk = "";
      }

      chunks.push(...splitOversizedToken(token, chunkSize));
      continue;
    }

    if (currentChunk && currentChunk.length + token.length > chunkSize) {
      chunks.push(currentChunk);
      currentChunk = token;
      continue;
    }

    currentChunk += token;
  }

  if (currentChunk) {
    chunks.push(currentChunk);
  }

  return chunks.length > 0 ? chunks : [normalizedText];
}

// Corta tokens muito longos em blocos menores para respeitar o tamanho maximo do stream.
function splitOversizedToken(token: string, chunkSize: number): string[] {
  const safeChunkSize = Math.max(1, chunkSize);
  const chunks: string[] = [];

  for (let index = 0; index < token.length; index += safeChunkSize) {
    chunks.push(token.slice(index, index + safeChunkSize));
  }

  return chunks;
}

// Aguarda alguns milissegundos entre chunks para tornar a progressao perceptivel.
function wait(durationMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, durationMs);
  });
}

// Em testes o atraso padrao fica desligado para manter a suite rapida e deterministica.
function getDefaultChunkDelayMs(): number {
  if (process.env.NODE_ENV === "test") {
    return 0;
  }

  return getPositiveIntegerEnv("STREAMING_CHUNK_DELAY_MS", 35, 0, 1_000);
}

// Le numeros positivos do ambiente com fallback seguro e limites defensivos.
function getPositiveIntegerEnv(
  envName: string,
  fallbackValue: number,
  minValue: number,
  maxValue: number
): number {
  const rawValue = process.env[envName];
  const parsedValue = Number(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return fallbackValue;
  }

  const integerValue = Math.floor(parsedValue);
  return Math.min(maxValue, Math.max(minValue, integerValue));
}
