# Plan: Simulador de transporte (044)

## Fonte das passagens

| | A favor | Contra | Decisão |
|---|---|---|---|
| **GPT com pesquisa na web** (Responses API, ferramenta `web_search`) | Cobre ônibus e avião; chave da OpenAI já existe no servidor | Pago por pesquisa, além dos tokens; até um minuto; o preço pode ser só de referência | **Adotada** |
| API gratuita da Amadeus (aviões) | Dado estruturado | Cadastro gratuito encerrado em 17/07/2026 | Descartada |
| SerpApi (Google Voos) | Plano gratuito de 250 buscas por mês; preço estruturado | Só avião; exige conta e chave novas | Alternativa futura para o avião |
| API de ônibus (ClickBus, Quero Passagem etc.) | — | Nenhuma API pública encontrada | — |

## Desenho

- **Cálculo**: `shared/modules/transport-simulation.js`, função pura. A tela recalcula a cada ajuste sem ir ao servidor.
- **Backend** (`backend/src/lib/efetivo/transport-simulation/`):
  - `google-maps.js`: sugestões (Places API New), endereço → cidade/UF (Geocoding) e km/tempo de carro (Routes). Mesma
    forma do adaptador do Precifica: modos `off`, `fake` e `real`, cota diária no banco (`UsageCounter`) e cache.
  - `tickets.js`: pesquisa de passagens, descarte do que não tem fonte, limite por usuário e cache de 30 min.
  - `service.js`: valor-hora da equipe (`buildCollaboratorHourlyRates`), traslado até os terminais e o cálculo por
    colaborador (`simulateTeam` do módulo compartilhado), sem o custo das horas para quem não vê o valor-hora.
- **Rotas**: `/api/efetivo/simulador-transporte` — `GET /config`, `GET /colaboradores`, `POST /enderecos`,
  `POST /trajeto`, `POST /passagens`, `POST /custos`. Contrato em `docs/api/openapi.internal.json`.
- **Frontend**: seção `?section=transporte` do Efetivo. Uma busca por modal, em paralelo: a falha de um não derruba o outro.
- **Permissão**: `User.efetivoExtraPermissions` (`EfetivoExtraPermission[]`), no mesmo formato das permissões adicionais do
  RDO e do Acompanhamento; regra em `shared/modules/efetivo-permissions.js`, usada pelo backend e pela tela.
- **Migração**: só o enum e a coluna da permissão. Nada da simulação é gravado.

## Limites

- Tempo máximo de 65 s por busca: o nginx corta em 75 s, e a tela precisa receber a mensagem certa.
- Até 6 pesquisas na web por busca, esforço de raciocínio médio, 3 opções por modal (cada uma com até 3 trechos) e 40
  buscas por usuário por dia. Medido em 18/12/2026 (São Simão/GO → Itajaí/SC): 30 a 45 s por busca; com esforço baixo e
  sem trechos, a busca voltava vazia.
- `GOOGLE_MAPS_MAX_DIA` (300) e `GOOGLE_MAPS_MAX_DIA_SUGESTOES` (300).

## Configuração

`backend/.env.production`: `GOOGLE_MAPS_MODE=real` e `GOOGLE_MAPS_API_KEY`. A chave precisa das APIs Geocoding, Routes e
Places (New). Sem elas, a tela funciona com valores digitados. A busca de passagens usa `OPENAI_API_KEY` e depende do mapa
para saber as cidades.

## Validação

- Adaptador do Google conferido contra a API real em 2026-12-17, com endereços públicos.
- Pesquisa de passagens testada só com respostas simuladas. Antes de divulgar, conferir em produção um trajeto conhecido
  contra os sites de venda.
