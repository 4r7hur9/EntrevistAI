# Entrev-IA

Simulador full-stack de entrevistas com IA, feedback por soft skills, resposta em streaming e relatorio final com criterio explicito de aprovacao.

## Descricao

O Entrev-IA permite treinar entrevistas em um fluxo de chat. O usuario informa a profissao, responde a uma sequencia de perguntas, recebe feedback por rodada e, ao final, visualiza um relatorio consolidado com nota final, pontos fortes, pontos de melhoria e status de aprovacao.

## Problema

Praticar entrevistas com frequencia nem sempre e simples. Quem esta se preparando para processos seletivos costuma ter pouca oportunidade de simular perguntas reais, testar clareza de resposta e receber devolutivas objetivas sobre postura, comunicacao e argumentacao.

## Solucao

O sistema resolve esse problema com um simulador de entrevista em formato de chat:

1. valida se a profissao esta dentro do escopo corporativo;
2. abre uma sessao de entrevista;
3. gera perguntas contextualizadas;
4. avalia cada resposta por soft skills;
5. entrega a proxima pergunta em streaming;
6. fecha a entrevista com um relatorio final em segunda pessoa;
7. informa explicitamente se a pessoa foi aprovada ou nao, considerando nota minima de `6.00/10`.

## Tecnologias Utilizadas

- Node.js
- Express
- TypeScript
- React
- Vite
- TailwindCSS
- Zod
- Redis (opcional)
- Gemini API
- Fetch API
- Jest
- Vitest
- Playwright
- npm workspaces

## Demonstracao

### Landing page

![Landing page do Entrev-IA](docs/screenshots/landing-page.png)

### Chat da entrevista

![Tela de chat com a primeira pergunta](docs/screenshots/chat-session.png)

### Relatorio final

![Tela com o relatorio final da entrevista](docs/screenshots/final-report.png)

## Como Executar o Projeto

### Requisitos

- Node.js 20+
- npm 10+

### 1. Instale as dependencias

```bash
npm install
```

### 2. Configure os arquivos de ambiente

Use os arquivos de exemplo:

- `backend/.env.example`
- `frontend/.env.example`

Exemplo de `backend/.env`:

```env
PORT=3000
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.0-flash
GEMINI_TIMEOUT_MS=15000
GEMINI_TEMPERATURE_QUESTION=0.72
GEMINI_TEMPERATURE_EVALUATION=0.80
GEMINI_TEMPERATURE_FINAL_REPORT=0.68
PROFESSION_VALIDATION_PROVIDER_MODE=gemini
PROFESSION_VALIDATION_MODEL=gemini-2.0-flash
PROFESSION_VALIDATION_TIMEOUT_MS=12000
PROFESSION_VALIDATION_TEMPERATURE=0
STRICT_AI_MODE=false
REDIS_URL=redis://127.0.0.1:6379
REDIS_SESSION_PREFIX=entrev-ia:session:
REDIS_RECONNECT_BASE_MS=2000
REDIS_RECONNECT_MAX_MS=30000
SESSION_TTL_MS=7200000
SESSION_MAX_ENTRIES=2000
SESSION_PROCESSING_LOCK_MS=30000
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=60
```

Exemplo de `frontend/.env`:

```env
VITE_API_BASE_URL=/api
```

### 3. Rode backend e frontend juntos

```bash
npm run dev
```

### 4. Ou rode cada parte separadamente

Backend:

```bash
npm run dev --workspace backend
```

Frontend:

```bash
npm run dev --workspace frontend
```

### 5. Acesse a aplicacao

- Landing page: `http://127.0.0.1:5173`
- Chat da entrevista: `http://127.0.0.1:5173/chat`
- Health check do backend: `http://127.0.0.1:3000/health`

## Visao Geral do Produto

O fluxo principal funciona assim:

1. a landing page apresenta o projeto e leva ao chat;
2. a primeira mensagem no chat e tratada como profissao;
3. o backend decide se a profissao pode ser simulada;
4. a entrevista segue com 8 perguntas;
5. cada resposta gera feedback textual e pontuacao por soft skill;
6. a pergunta seguinte chega por streaming via SSE;
7. ao final, o frontend busca o relatorio consolidado e exibe a mensagem de encerramento.

Mensagem final mostrada no chat:

`Simulacao encerrada. Para iniciar novamente, digite sua profissao.`

## Estrutura do Repositorio

```text
.
|- backend/
|  |- src/
|  |  |- app.ts
|  |  |- server.ts
|  |  |- controllers/
|  |  |- routes/
|  |  |- services/
|  |  |- schemas/
|  |  |- data/
|  |  |- streaming/
|  |  `- utils/
|  `- tests/
|- frontend/
|  |- src/
|  |  |- components/
|  |  |- hooks/
|  |  |- pages/
|  |  `- services/
|  |- public/
|  `- index.html
|- docs/
|  `- screenshots/
|- e2e/
|- playwright.config.ts
|- README.md
`- DIAGNOSTICO_TECNICO.md
```

## Comportamentos Importantes de Configuracao

- Se `GEMINI_API_KEY` estiver definido, o backend tenta usar Gemini para perguntas, avaliacao e relatorio final.
- Sem `GEMINI_API_KEY`, perguntas, avaliacao e relatorio caem para fallback local.
- A validacao de profissao combina regras deterministicas, heuristicas locais, cache e provedor externo.
- Profissoes tipicas de concurso e carreiras fora do escopo corporativo sao bloqueadas localmente com motivo curto.
- `PROFESSION_VALIDATION_PROVIDER_MODE=mock` ativa classificacao deterministica para cenarios de teste.
- `STRICT_AI_MODE=true` impede fallback silencioso em erros de autorizacao do provedor.
- Se `REDIS_URL` estiver configurado, sessoes sao persistidas em Redis com TTL.
- Sem `REDIS_URL`, o sistema usa armazenamento em memoria.

## Build

```bash
npm run build
```

## Testes

```bash
# backend + frontend
npm run test

# backend
npm run test:backend

# frontend
npm run test:frontend

# e2e
npm run test:e2e
```

## Fluxo de Negocio da Entrevista

### 1. Inicio da sessao (`POST /api/chat/start`)

- valida payload com Zod;
- aplica politica de profissao;
- bloqueia carreiras fora do escopo com `422 UNSUPPORTED_PROFESSION`;
- se a profissao for suportada, gera a primeira pergunta e cria a sessao.

### 2. Rodada da entrevista (`POST /api/chat/message`)

- valida `sessionId` e `message`;
- aplica lock por sessao;
- avalia a resposta por soft skills;
- se ainda houver perguntas, gera a proxima.

### 3. Streaming da proxima resposta (`POST /api/chat/message/stream`)

- usa SSE para entregar o texto do entrevistador em partes;
- publica chunks incrementais;
- envia um evento final com o payload completo da rodada.

### 4. Finalizacao (`POST /api/chat/finalize`)

- valida pre-condicoes da sessao;
- consolida o relatorio final;
- marca a sessao como `finalized`.

## Modelo de Avaliacao

- entrevista com `8` perguntas por sessao;
- `6` soft skills avaliadas:
  - comunicacao
  - clareza
  - adaptabilidade
  - resolucao_problemas
  - trabalho_equipe
  - pensamento_critico
- cada soft skill no relatorio final e normalizada para a faixa `0 a 1.66`;
- a nota final e a soma das soft skills, limitada a `10`;
- a aprovacao final exige nota `>= 6.00`.

## Validacao Inteligente de Profissao

A validacao de profissao existe para impedir que o chat seja iniciado com entradas aleatorias ou cargos fora do escopo da simulacao corporativa.

Comportamento atual:

- bloqueios deterministas para carreiras de concurso, cargos eletivos e operacoes altamente reguladas;
- heuristica local para profissoes corporativas comuns;
- cache local para reduzir chamadas repetidas;
- Gemini como apoio para casos ambiguos;
- fallback local quando o provedor falha, sempre que for seguro degradar.

Exemplos de bloqueio:

- `Desembargador`
- `Defensor Publico`
- `Oficial de Justica`
- `Politico`
- `Piloto`

Quando a profissao nao e suportada:

- a API retorna `422 UNSUPPORTED_PROFESSION`;
- `error.message` traz o motivo curto.

## Estados de Sessao

- `active`
- `awaiting_finalize`
- `finalized`

## Persistencia e Concorrencia

### Persistencia

- Redis, quando configurado;
- memoria, como fallback local.

### Controle de concorrencia

- lock por sessao durante `processMessage`;
- evita duas respostas concorrentes para o mesmo `sessionId`;
- conflitos retornam `409 SESSION_STATE_CONFLICT`.

## Contrato de API

Base local:

`http://127.0.0.1:3000/api`

### `GET /health`

Saida:

```json
{
  "status": "ok",
  "service": "entrev-ia-backend"
}
```

### `POST /chat/start`

Entrada:

```json
{
  "profession": "Desenvolvedor Front-end Junior",
  "level": "junior"
}
```

Saida:

```json
{
  "sessionId": "uuid",
  "message": "Pergunta inicial...",
  "maxQuestions": 8
}
```

Erros relevantes:

- `422 UNSUPPORTED_PROFESSION`
- `502 INTEGRATION_ERROR`

### `POST /chat/message`

Entrada:

```json
{
  "sessionId": "uuid",
  "message": "Resposta do candidato..."
}
```

Saida:

```json
{
  "reply": "Feedback da rodada...",
  "evaluation": {
    "feedback": "A sua resposta foi consistente...",
    "softSkills": {
      "comunicacao": 4,
      "clareza": 4,
      "adaptabilidade": 3,
      "resolucao_problemas": 4,
      "trabalho_equipe": 3,
      "pensamento_critico": 4
    }
  },
  "shouldFinalize": false,
  "remainingQuestions": 7
}
```

### `POST /chat/message/stream`

Retorna SSE com eventos como:

- `ready`
- `chunk`
- `complete`
- `error`

No evento `complete`, o payload final segue o mesmo contrato de `POST /chat/message`.

### `POST /chat/finalize`

Entrada:

```json
{
  "sessionId": "uuid"
}
```

Saida:

```json
{
  "sessionStatus": "finalized",
  "report": {
    "summary": "Resultado final: voce foi aprovado...",
    "overallScore": 8.32,
    "approved": true,
    "approvalStatus": "approved",
    "approvalThreshold": 6,
    "softSkills": {
      "comunicacao": 1.41,
      "clareza": 1.32,
      "adaptabilidade": 1.29,
      "resolucao_problemas": 1.35,
      "trabalho_equipe": 1.47,
      "pensamento_critico": 1.48
    },
    "strengths": ["trabalho em equipe", "pensamento critico"],
    "improvements": ["clareza", "adaptabilidade"],
    "profession": "Desenvolvedor Front-end Junior",
    "level": "junior",
    "answeredQuestions": 8,
    "evaluatedAnswers": 8
  }
}
```

## Contrato de Erro

Formato padrao:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "category": "validation",
    "message": "Validation error",
    "details": null,
    "requestId": "uuid",
    "timestamp": "2026-03-29T12:00:00.000Z"
  }
}
```

Categorias:

- `validation`
- `business`
- `integration`
- `internal`
- `not_found`

## Frontend: Rotas e Fluxo

Rotas:

- `/` -> landing page
- `/chat` -> simulador de entrevista

Regras do frontend:

- usa `fetch`, nao `axios`;
- consome streaming com `fetch` + `ReadableStream`;
- sem `sessionId`, a primeira mensagem e tratada como profissao;
- com `sessionId`, as mensagens passam a ser respostas da entrevista;
- quando o backend sinaliza finalizacao, o frontend chama `/chat/finalize` automaticamente;
- o input volta com foco apos cada resposta;
- apos finalizacao, o frontend renderiza o relatorio e a mensagem separada de encerramento.

## E2E (Playwright)

O E2E sobe backend e frontend automaticamente via `webServer` em `playwright.config.ts`.

Ambiente padrao de teste:

- backend: `http://127.0.0.1:3100`
- frontend: `http://127.0.0.1:4173`

## Troubleshooting Rapido

### A tela mostra "Nao foi possivel comunicar com o servidor"

- verifique se o backend esta rodando em `http://127.0.0.1:3000`;
- teste `GET /health`;
- se necessario, reinicie backend e frontend.

### Erro `422 UNSUPPORTED_PROFESSION`

- use uma profissao corporativa entrevistavel;
- carreiras de concurso e cargos fora do mercado corporativo sao bloqueados com motivo curto.

### Erro `502 INTEGRATION_ERROR`

- verifique `GEMINI_API_KEY`;
- revise `PROFESSION_VALIDATION_PROVIDER_MODE`;
- valide conectividade externa se estiver usando Gemini.

### Sessao nao encontrada

- a sessao pode ter expirado por TTL;
- reinicie o fluxo informando a profissao novamente.

### Conflito de sessao (`SESSION_STATE_CONFLICT`)

- duas mensagens chegaram quase ao mesmo tempo para a mesma sessao;
- reenvie a mensagem.

## Logs e Observabilidade

- logs estruturados em JSON;
- campos comuns: `timestamp`, `level`, `message`, `requestId`, `route`, `statusCode`;
- facilitam correlacao de falhas por requisicao.

## Diagnostico Tecnico

Documento tecnico complementar:

- `DIAGNOSTICO_TECNICO.md`
