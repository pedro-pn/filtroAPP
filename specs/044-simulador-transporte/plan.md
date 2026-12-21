# Plan: Simulador de transporte (044)

## Fonte dos trajetos e dos preços

**Correção de 21/12/2026: a pesquisa não informa mais preço.** O GPT só lê páginas indexadas de divulgação ("a partir
de..."), de outra data, mesmo quando marcava o preço como "da data". Testado abrindo o endereço exato com a data nos três
sites: a lista de preços é montada na hora por JavaScript e não chega ao modelo. Agora a pesquisa acha só os trajetos, a
tela abre o site de compra na data, e a pessoa digita o preço.

Preço automático na data exigiria uma fonte paga ou contratada: SerpApi (Google Voos) para o avião, cujo preço não é o da
Livelo, e a API de parceiros da ClickBus para o ônibus. Ler os sites pelo servidor foi descartado: os termos da
ClickBus vedam extração automatizada sem consentimento, e o `robots.txt` da Livelo Viagens fecha as páginas de passagem.

**Tempo de viagem** (`travel-times.js`, 21/12/2026): estimado, sem IA.

| Modal | Fonte | Medido em 21/12/2026 |
|---|---|---|
| Ônibus | Google Routes, `travelMode: TRANSIT` só com ônibus. Mesma cota gratuita da rota de carro | 8 rotas contra a Quero Passagem: dentro da faixa do site ou a até 5% dela |
| Ônibus sem linha no Google | Tempo de carro × 1,4 | Nas mesmas rotas, a razão foi de 1,2 a 1,85, com 1,4 no meio |
| Avião | Voos regulares registrados na ANAC (SIROS, dados abertos), em `flight-times.json` | 909 rotas; na metade delas, até 5 min entre o voo mais rápido e o mais lento |
| Avião sem voo direto | Conexão mais curta da mesma tabela, com 2 h de espera | Nas rotas com oferta, a espera foi de 1h15 a 2h30 |

O Google não informa voos na API. A tabela da ANAC fica no repositório porque o arquivo de origem tem 27 MB e a duração
dos voos quase não muda; `node scripts/update-flight-times.mjs`, em `backend/`, refaz.

**Endereços dos links** (`purchaseLinks`, em `frontend/src/utils/transportSimulation.ts`), conferidos nos sites:

| Site | Endereço | Observação |
|---|---|---|
| Decolar da Livelo | `livelo.viagens.decolar.com/shop/flights/results/oneway/{IATA}/{IATA}/{AAAA-MM-DD}/{adultos}/0/0` | Até 8 adultos; com 9, "número de passageiros inválido" |
| ClickBus | `clickbus.com.br/onibus/{cidade-uf}/{cidade-uf}?departureDate={AAAA-MM-DD}` | São Paulo só com `sao-paulo-sp-todos`; cidade desconhecida abre a página inicial de ônibus |
| Quero Passagem | `queropassagem.com.br/onibus/{cidade-uf}-para-{cidade-uf}?ida={DD-MM-AAAA}` | Cidade desconhecida dá 404 |

| | A favor | Contra | Decisão |
|---|---|---|---|
| **GPT com pesquisa na web** (Responses API, ferramenta `web_search`) | Cobre ônibus e avião; chave da OpenAI já existe no servidor | Pago por pesquisa, além dos tokens; não enxerga o preço da data | **Adotada só para os trajetos** |
| API gratuita da Amadeus (aviões) | Dado estruturado | Cadastro gratuito encerrado em 17/07/2026 | Descartada |
| SerpApi (Google Voos) | Plano gratuito de 250 buscas por mês; preço estruturado | Só avião; exige conta e chave novas; preço não é o da Livelo | Alternativa futura para o avião |
| API de ônibus (ClickBus, Quero Passagem etc.) | Preço na data | A da ClickBus é só para parceiros, com credencial do comercial deles | Alternativa futura para o ônibus |

**Sites pesquisados** (18/12/2026): primeiro só onde a empresa compra, por causa da pontuação. Ônibus:
`clickbus.com.br` e `queropassagem.com.br`. Avião: `decolar.com`, que inclui a Decolar da Livelo
(`livelo.viagens.decolar.com`, onde a compra é feita). A lista vai no filtro da própria pesquisa
(`filters.allowed_domains`, subdomínios incluídos) e a página de cada trajeto é conferida de novo no servidor. No avião, a
instrução manda listar as cidades com aeroporto até ~300 km e pesquisar a página da Decolar de cada par: sem isso o
modelo insistia na página de Macaé e voltava vazio.

**Último recurso**: `POST /passagens` com `scope: OTHER_SITES` pesquisa sem filtro de sites e marca `otherSite` na opção
com algum trecho fora dos sites de compra. A tela só pede essa segunda etapa quando a primeira (`PURCHASE_SITES`, o
padrão) volta sem nenhuma opção. São duas requisições porque as duas pesquisas juntas passariam do limite de 75 s do
nginx; cada etapa tem o próprio cache e conta no limite diário do usuário.

## Desenho

- **Cálculo**: `shared/modules/transport-simulation.js`, função pura. A tela recalcula a cada ajuste sem ir ao servidor.
- **Backend** (`backend/src/lib/efetivo/transport-simulation/`):
  - `google-maps.js`: sugestões (Places API New), endereço → cidade/UF (Geocoding), km/tempo de carro e linhas de ônibus (Routes). Mesma
    forma do adaptador do Precifica: modos `off`, `fake` e `real`, cota diária no banco (`UsageCounter`) e cache.
  - `tickets.js`: pesquisa de trajetos, descarte do que não tem fonte, limite por usuário e cache de 30 min.
  - `travel-times.js`: tempo de viagem estimado de cada trajeto.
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
  sem trechos, a busca voltava vazia. Restrita aos sites de compra, de 10 a 40 s.
- Último recurso em outros sites: de 20 a 35 s (São Paulo → Macaé de avião; São Simão → Itajaí de ônibus).
- `GOOGLE_MAPS_MAX_DIA` (300) e `GOOGLE_MAPS_MAX_DIA_SUGESTOES` (300).

## Configuração

`backend/.env.production`: `GOOGLE_MAPS_MODE=real` e `GOOGLE_MAPS_API_KEY`. A chave precisa das APIs Geocoding, Routes e
Places (New). Sem elas, a tela funciona com valores digitados. A busca de passagens usa `OPENAI_API_KEY` e depende do mapa
para saber as cidades.

## Validação

- Adaptador do Google conferido contra a API real em 2026-12-17, com endereços públicos.
- Pesquisa de trajetos testada com a chave real e os links abertos nos três sites em 21/12/2026: data, trecho e número de
  passageiros corretos.
