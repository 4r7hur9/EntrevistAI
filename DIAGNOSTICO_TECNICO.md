# Diagnostico Tecnico

Data: 2026-04-02  
Escopo analisado: backend + frontend + testes automatizados atuais.

## Conclusao rapida

- Qualidade geral: boa, com arquitetura clara, legibilidade adequada e foco em confiabilidade.
- Status atual do sistema: estavel para o escopo implementado, sem riscos criticos abertos no fluxo principal.

## Legibilidade

- Nomes de funcoes, tipos e modulos estao claros e consistentes com as responsabilidades.
- Docstrings TSDoc foram adicionadas nos principais services/hooks, melhorando manutencao e onboarding.
- Ponto de melhoria: ainda existe mistura de idioma (ingles/portugues) em algumas mensagens internas e nomes historicos.

## Arquitetura

- Separacao por camadas continua adequada:
  - Backend: `routes/controllers/services/schemas/data/utils`
  - Frontend: `components/pages/hooks/services`
- Integracao com IA esta encapsulada em services, sem acoplamento com controllers.
- Persistencia de sessao possui estrategia hibrida (Redis + memoria com TTL/capacidade) e lock de processamento.

## Confiabilidade e Estado

- Rate limit ativo em `/api` com resposta estruturada.
- Tratamento de erros consistente (`code`, `category`, `requestId`, `timestamp`).
- Validacao de profissao no inicio agora e bloqueante e orientada por IA (com modo mock configuravel para testes), reduzindo aceite de termos aleatorios.
- Encerramento de simulacao no frontend ficou explicito com mensagem separada para reinicio por nova profissao.

## Performance

- Fluxo adequado para baixa/media concorrencia no escopo atual.
- Sessao em memoria possui TTL e limite maximo configuraveis; em Redis tambem ha expiracao e controle de lock.
- Ponto de melhoria: manter monitoramento de latencia/custos de chamadas IA e taxa de bloqueio por rate limit em ambiente real.

## Seguranca

- `helmet` ativo e respostas de erro sem vazamento de stack trace ao cliente.
- Rate limit reduz risco de abuso de endpoints de IA.
- Ponto de melhoria: evoluir politica de observabilidade para alertas de anomalia (ex.: pico de `INTEGRATION_ERROR`, queda de disponibilidade do provedor).

## Testabilidade

- Backend: suites unitarias e de integracao passando.
- Frontend: testes unitarios de `chatApi` e `useInterviewChat` cobrindo fluxo principal e cenarios de erro.
- E2E: cobre fluxo completo frontend + backend, incluindo finalizacao e mensagem de reinicio.

## Riscos atuais (nao criticos)

1. Divergencia potencial entre provider real e modo `mock` de validacao de profissao em testes.
2. Dependencia de disponibilidade do provedor IA para validacao de profissao quando o modo for `gemini`.

## Recomendacoes praticas

1. Manter um job opcional de CI (ou rotina manual) com provider real para validar contrato de profissao em ambiente controlado.
2. Instrumentar metricas de negocio e integracao:
   - taxa de `UNSUPPORTED_PROFESSION`
   - taxa de `INTEGRATION_ERROR`
   - latencia de `/chat/start`
3. Revisar periodicamente o conjunto de palavras-chave do modo `mock` para manter aderencia ao dominio.
