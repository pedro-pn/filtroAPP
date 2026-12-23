# Adequar anotações para relatório (OpenAI)

Botão **"Adequar para relatório"** nos textos livres do RDO: **Atividades do dia**, **Observações** dos serviços,
**Motivo da hora extra** e **Motivo do standby**. Também aparece nos textos editoriais da revisão do Data Book. Envia a
anotação ao backend, que chama a OpenAI (Responses API) com as instruções do GPT personalizado e devolve o texto adequado.
O usuário revisa e edita o texto ao lado do original e só o aplica no campo se clicar em **Aplicar ao campo**. Nada é
salvo automaticamente: o RDO continua sendo salvo pelo fluxo normal.

- **Quem usa:** gestor e coordenador do RDO (`rdo:manager`, `rdo:coordinator`). Colaborador, cliente e os relatórios de
  manutenção/produção não têm o botão.
- **Onde aparece:**
  - criação do RDO (`NewReportPage`): Atividades do dia, Motivo da hora extra e Motivo do standby
    (`NewReportSpecialConditions`);
  - revisão/edição (`ReportDetailPage`): Atividades do dia e Motivo da hora extra;
  - Observações dos serviços (`ServiceFields`, inclusive o serviço de inibição);
  - upload manual de RDO com dados operacionais (`ManualReportOperationalFields`): Motivo do standby;
  - revisão do Data Book (`DatabookRevisaoForm`): Escopo, Resumo executivo, Destaques de SMS e Considerações finais.
- **Sem `OPENAI_API_KEY` no servidor**, o botão não aparece.

## Configuração

| Variável | Padrão | Uso |
|---|---|---|
| `OPENAI_API_KEY` | vazio | Chave da API da OpenAI (platform.openai.com, separada do ChatGPT). **Só no `.env` do servidor; nunca no frontend nem no Git.** |
| `OPENAI_MODEL` | `gpt-6-luna` | Modelo. Luna é o mais econômico (US$ 0,10 / 0,50 por 1M tokens). Trocar = mudar a variável e reiniciar. |
| `OPENAI_REASONING_EFFORT` | `low` | `none`, `minimal`, `low`, `medium`, `high`. `low` funciona em todos os modelos atuais. |
| `OPENAI_TIMEOUT_MS` | `30000` | Tempo máximo por chamada (o SDK tenta mais 1 vez em falha de rede). |
| `OPENAI_DAILY_TOKEN_BUDGET` | `1500000` | Teto diário de tokens (entrada + saída) somando todos os usuários. `0` desliga. |
| `OPENAI_MONTHLY_TOKEN_BUDGET` | `20000000` | Teto mensal de tokens somando todos os usuários. `0` desliga. |
| `OPENAI_USER_DAILY_CALLS` | `100` | Chamadas por usuário por dia. A adequação, a análise de standby e a leitura das contagens de partículas contam separadamente. `0` desliga. |
| `OPENAI_OCR_MODEL` | `gpt-6.2-sol` | Modelo da leitura dos tickets de contagem de partículas (precisa aceitar imagem). Escolhido pela avaliação de 22/12/2026 (`npm run openai:avaliar-contagens`); vazio também vale `gpt-6.2-sol` — não cai em `OPENAI_MODEL`. |
| `OPENAI_OCR_REASONING_EFFORT` | `low` | Esforço de raciocínio só da leitura dos tickets. |
| `OPENAI_BUDGET_ALERT_PERCENT` | `80` | Percentual do teto diário/mensal que dispara o e-mail de alerta operacional. |
| `OPENAI_USD_PER_MILLION_TOKENS` | vazio (`0`) | Opcional: preço médio por 1M de tokens, só para estimar o custo no alerta e no diagnóstico operacional. |

Os tetos ficam contados no banco (dia e mês no horário de Brasília) e sobrevivem a deploys. O uso do dia e do mês aparece
no diagnóstico operacional (`/operacoes`). O teto no painel da OpenAI continua necessário: este é o controle do lado do
sistema (`src/lib/abuse/openai-budget.js`).

Depois de configurar, valide a chave e o modelo (sem custo, não gera texto):

```bash
cd backend && npm run openai:check
```

No servidor, as variáveis vão no `backend/.env.production` e valem quando o serviço `backend` é recriado (deploy normal
ou `docker compose -f docker-compose.prod.yml up -d backend`).

## Instruções do GPT personalizado

Ficam em `backend/src/lib/anotacoes/instrucoes/`:

- `instrucoes-relatorio.md`: as instruções originais (fonte principal das regras).
- `exemplos-relatorio.md`: anotações e versões aprovadas, enviadas como referência de estilo.

As instruções incluem a regra explícita de linguagem impessoal e terceira pessoa, para relatos tanto no singular
quanto no plural. Por exemplo, "montei os provisórios" passa a "A equipe realizou a montagem dos provisórios." A
reescrita preserva os responsáveis citados, as negações e o andamento das atividades, sem acrescentar fatos.

Para atualizar, edite os arquivos e faça o deploy. O backend relê o arquivo quando ele muda, sem alteração de código. O
conteúdo nunca vai para o navegador. A chamada monta o parâmetro `instructions` nesta ordem: instruções originais,
exemplos e um bloco curto de **regras do sistema** (`REGRAS_DO_SISTEMA` em `instrucoes.js`). Esse bloco trata a
anotação como conteúdo, ignora ordens contidas nela, pede resposta sem comentários e proíbe inventar fatos ou alterar
números, tags e nomes. Ele não muda o estilo das instruções.

### Conflitos e ambiguidades encontrados nas instruções (decidir antes de ajustar)

Na integração inicial, os arquivos foram usados **sem alteração**. Pontos em que as instruções e os exemplos divergem:

1. **Negrito e título** (resolvido em 2026-10-13: negrito e título com data removidos dos exemplos). O exemplo 1 começa com `**Relatório de atividades – 06/10/2026**`, e os dois exemplos usam
   títulos em `**negrito**`. O exemplo das instruções não tem título nem negrito. O campo do RDO é texto simples, então
   no PDF/DOCX os `**` aparecem literalmente. Se o padrão for sem negrito, convém ajustar os exemplos.
2. **Data.** O exemplo das instruções remove a data da anotação; o exemplo 1 a mantém no título. Como o RDO já tem data,
   o recomendável é removê-la.
3. **Nomes de pessoas.** As instruções mandam omitir o número de colaboradores e **não** omitir nomes em ações ("O Sr.
   Fulano liberou…"). O exemplo 2 omite a lista "Colaboradores mobilizados: Wolney, Messias e Fabrício". Vale deixar
   explícito nas instruções que a lista da equipe é omitida, mas pessoas que agem ou decidem são mantidas.
4. **Títulos de grupo criados.** O exemplo 1 cria títulos que não estão na anotação ("Mobilização de equipamentos –
   Embarcação"). Isso é coerente com "agrupar", mas convém confirmar que títulos de agrupamento são permitidos.

## Proteções

- **Custo e abuso:** limite de 4.000 caracteres por anotação; 10 adequações por minuto e 100 por dia por usuário
  (`OPENAI_USER_DAILY_CALLS`); tetos globais diário e mensal de tokens; a mesma anotação do mesmo usuário reaproveita o
  resultado por 10 min (inclusive clique duplo), sem nova chamada à OpenAI nem consumo do limite diário; só por ação
  explícita, nunca enquanto digita; sem histórico de conversa.
- **Dados:** `store: false`, para que a OpenAI não guarde a resposta para consulta posterior (o padrão é guardar por 30
  dias). O usuário vai como `safety_identifier`, em hash. Os logs registram só métricas (`evento`, `modelo`, tokens,
  tempo), nunca o texto.
- **Aderência:** depois da resposta, o backend compara com o original e avisa na tela, antes de aplicar, se o texto
  adequado tiver números, horários, datas ou códigos que **não estão na anotação**, ou se sumiu uma pessoa citada com
  Sr./Sra. (`aderencia.js`).
- **Erros padronizados:** timeout (504), limite da OpenAI, chave inválida, falha de conexão ou adequação desabilitada
  (503), resposta incompleta ou vazia (502), limite diário do usuário ou teto diário/mensal de tokens atingido (429). A
  mensagem ao usuário não traz detalhes internos.

## Custos e erros

Cada adequação registra no log do backend uma linha JSON `{"evento":"anotacao_adequada","modelo":…,"status":…,
"tokensEntrada":…,"tokensSaida":…,"tokensRaciocinio":…,"ms":…}`, e cada falha registra
`{"evento":"anotacao_falhou","codigo":…,"status":…}`. Ao passar de `OPENAI_BUDGET_ALERT_PERCENT` ou atingir um teto, sai
um e-mail de alerta operacional (um por período e faixa). Para acompanhar no servidor:

```bash
docker compose -f docker-compose.prod.yml logs backend | grep anotacao_
```

Estimativa com `gpt-6-luna`: instruções e exemplos (~1,5 mil tokens) mais a anotação, e uma saída de ~300 tokens dão
**menos de US$ 0,001 por adequação**. O painel da OpenAI (Usage) mostra o consumo real da chave.

## Testes

| O quê | Como | Custo |
|---|---|---|
| Backend: endpoint, validação, permissões, limites, falhas da OpenAI, logs, injeção, aderência aos exemplos | `cd backend && npm test` (`test/anotacoes.test.js`, OpenAI simulada) | nenhum |
| Frontend: visibilidade por papel/config, limites | `cd frontend && npm test` (`test/adequar-anotacao.test.mjs`) | nenhum |
| Fluxo na tela (carregando, editar, aplicar, descartar, erro, aviso, celular) | `npm run dev` no frontend e abrir `/test/browser/adequar-anotacao.html` (`?modo=erro`, `?modo=aviso`) | nenhum (API simulada) |
| Saída real contra os exemplos aprovados | `cd backend && npm run openai:avaliar -- --confirmar` | ~3 chamadas (centavos) |

O teste real compara cada saída com a versão aprovada pela semelhança de vocabulário, que é uma referência e não uma
nota (redações diferentes podem estar corretas), e mostra os avisos de aderência e de formato.

### Resultado da avaliação real (2026-10-13, `gpt-6-luna`, esforço `low`)

| Exemplo | Semelhança com o aprovado | Avisos de aderência | Formato | Tokens (entrada/saída) | Tempo |
|---|---|---|---|---|---|
| Instruções (Thyssen, sistema 52300) | 91% | nenhum | ok | 1.334 / 120 | 3,8 s |
| Exemplo 1 (06/10, sistema 25600) | 86% | nenhum | ok | 1.297 / 137 | 3,0 s |
| Exemplo 2 (catalisadores 33–35) | 91% | nenhum | ok | 1.383 / 124 | 2,0 s |

Custo por adequação ≈ US$ 0,0002. Observações:

- **A semelhança está superestimada:** os três exemplos estão dentro das próprias instruções enviadas ao modelo, então
  ele "já viu a resposta". Para medir de verdade, é preciso avaliar com anotações novas, que não estejam nos arquivos.
- **O conflito do negrito se confirmou:** no exemplo das instruções, cuja versão aprovada não tem negrito, o modelo
  colocou `**...**` nos títulos, imitando os outros exemplos. No PDF do RDO isso aparece como `**` literal.
- No exemplo 1 o modelo manteve o título com a data ("Relatório de atividades – 06/10/2026"), copiando o exemplo.
- No exemplo das instruções saiu "pH 7" em vez de "pH 07"; os valores continuam iguais.

### Reavaliação após remover o negrito dos exemplos (2026-10-13)

O negrito (`**`) foi removido do `exemplos-relatorio.md`, e os três resultados saíram sem `**`. Semelhança: 88%, 84% e
81%; nenhum aviso de aderência; formato ok. Efeito restante: o modelo passou a pôr o título "Relatório de atividades –
<data>" também onde a versão aprovada não tem título, imitando o exemplo 1, o único com essa linha. Recomendação:
remover essa linha do exemplo 1 (a data já está no RDO, e o exemplo das instruções a omite).

## Sugestão de standby por IA (2026-12-01, refeita em 2026-12-16)

A sugestão de standby do RDO (aviso abaixo de Atividades do dia e diálogo "Paradas nas anotações") usa a mesma chave e o
mesmo modelo. O GPT só **extrai** as pausas das anotações; as contas continuam no frontend, em código determinístico
(`frontend/src/utils/standbySuggestion.ts`, `standbyTotals.ts` e `standbyTime.ts`).

- **Rotas:** `GET /api/rdo/standby-analise/config` (`{ disponivel }`) e `POST /api/rdo/standby-analise` com
  `{ fontes: [{ indice, nome, texto }], jornada: { diurna, noturna } }`, que devolve `{ pausas: [{ fonte, trecho,
  inicio, fim, inicioOrigem, fimOrigem, duracaoMinutos, diaInteiro, resumoDoTotal, tempoIncerto, continuacao,
  responsabilidade }] }`. Acesso: `rdo:manager`, `rdo:coordinator` e `rdo:collaborator` (cliente não).
- **Formato da resposta:** JSON simples (`json_object`), com o formato descrito nas instruções e validado pelo backend.
  Com `json_schema` estrito, cada chamada levava de 5,6 a 14 s (avaliação real de 2026-12-01), enquanto o "Adequar",
  no mesmo modelo e esforço, respondia em 1,3 a 2,4 s. O esquema estrito segue disponível só para comparação
  (`--comparar` na avaliação). **Atenção:** com `json_object`, a API de Respostas devolve 400 se a palavra "JSON" não
  estiver na **entrada** (nas instruções não basta); por isso a entrada começa com "Anotações do RDO em JSON…"
  (`entradaDoModelo`). Se a API ainda recusar o JSON simples com 400, o backend repete a chamada uma vez com o esquema
  estrito e registra `{"evento":"standby_formato_recusado","status":…,"codigoOpenai":…,"param":…}`.
- **Fim da pausa:** as anotações são lidas como linha do tempo, porque quase nunca trazem a retomada por extenso.
  `fimOrigem` diz de onde veio o fim: `escrito`; `deduzido` (o próximo horário que mostra avanço ou mudança de
  situação); ou `fim_do_turno` (nada indica retomada: `fim` vem vazio e o frontend usa a saída do turno em que a pausa
  começou). Se o texto relata outra atividade depois, sem horário, o fim do turno **não** é assumido: fica só o início,
  e a pessoa informa o fim. Orientação e hipótese ("em caso de novo alarme, interromper") não são pausa.
- **Continuação:** frases que só detalham, explicam a consequência ou descrevem a espera da mesma parada vêm com
  `continuacao: true`. Elas entram no texto da parada, mas não somam tempo. O backend só aceita continuação com trecho
  literal e depois de outra pausa.
- **Responsabilidade:** é da pausa, não do total. Só é `nossa_conta` o problema com equipamento, ferramenta ou material
  nosso, ou acidente com a nossa equipe; todo o resto é `cliente`. No diálogo dá para trocar, em "Corrigir". Só a parte
  do cliente entra como standby do RDO. A parte por nossa conta fica em
  `specialConditions.internalStandby`/`internalStandbyDetails`: controle interno, fora do DOCX/PDF e do Data Book e
  removida das respostas ao perfil cliente (`backend/src/lib/reports/client-view.js`).
- **Contas** (`standbyTotals`): horários sobrepostos contam uma vez (na sobreposição vale a nossa conta); o almoço é
  sempre das 12h às 13h e sai sozinho, no limite do intervalo informado; a janta gera **uma** pergunta ("A janta foi
  durante uma parada?"), obrigatória e só quando há parada com horário no turno da noite. Duração escrita ("parados por
  5h") não recebe desconto. Se o texto cita um total diferente da soma, ele aparece como nota. Passar da jornada só
  avisa. Uma parada que é só o almoço não gera sugestão.
- **Aviso no formulário** (`StandbyNotice`): aparece abaixo de Atividades do dia assim que a pausa é identificada, com
  o total e os horários. Pausa única sem horário pergunta início e fim ali mesmo. Se o aviso nasce fora da tela (ao
  abrir o relatório, ou em uma observação de serviço no RDO novo), um balão leva até ele e some depois de visto.
- **Ao enviar/salvar:** não há balão. Pausa com tempo ainda sem resposta abre o diálogo antes; pausa sem horário nem
  duração segue em silêncio (`standbySuggestionWithoutTime`), e o revisor ainda vê o aviso.
- **"Não foi pausa":** do revisor, grava o recibo com standby desmarcado e a mesma anotação não volta a perguntar. Do
  colaborador, só fecha a pergunta: o revisor ainda vê a sugestão.
- **Standby já cadastrado (2026-12-09):** com standby (do cliente ou por nossa conta) preenchido à mão, pausa sem tempo
  escrito não gera aviso nem diálogo: o cadastro vale. Desde 2026-12-16 isso inclui tempo só deduzido ou aproximado.
  Horário ou duração escritos acima do cadastrado continuam pedindo conferência. Pausa sem tempo acrescentada depois de
  uma revisão também não a reabre.
- **Quando chama:** 2 s depois que as anotações ou a jornada param de mudar, e na hora de enviar/salvar (no máximo 20 s
  de espera; depois disso, ou com erro, vale a identificação local por palavras-chave). Mesmo conteúdo = mesmo
  resultado: cache de 30 min no backend (qualquer usuário) e cache da sessão no navegador.
- **Sem `OPENAI_API_KEY`**, com teto de orçamento atingido ou com a OpenAI fora do ar, a sugestão continua funcionando
  pela identificação local (`standbyText.ts`), que também deduz o fim pela linha do tempo, com menos precisão.
- **Validação da resposta** (`normalizarPausas`): pausa de fonte inexistente ou sem apoio no texto é descartada; horário
  que não está escrito na anotação é marcado como deduzido, nunca como escrito. Se nada no texto situa a pausa no
  dia ("parados por uma hora e meia"), o horário é descartado e fica só a duração: um começo inventado na entrada do
  turno descontaria almoço ou janta indevidos. Com começo e duração escritos, o backend calcula o fim.
  "Cerca de 2 horas" vira estimativa (`tempoIncerto`), que a pessoa confere.
- **Limites:** 20 análises por minuto por usuário; limite diário próprio por usuário (`OPENAI_USER_DAILY_CALLS`, contado
  à parte das adequações); tetos globais de tokens compartilhados com a adequação; 4.000 caracteres por anotação e
  16.000 no total.
- **Revisão desatualizada:** o recibo da revisão (`standbySuggestionReview`, versão 2) guarda uma chave calculada pelos
  horários e durações identificados, não pelo texto. Corrigir a redação não reabre a revisão; mudar um horário, uma
  duração ou a jornada reabre, e se as anotações deixarem de citar pausas a sugestão passa a ser remover o standby
  aplicado antes. Standby alterado à mão depois da sugestão continua valendo como registro manual. Recibos da versão 1
  são conferidos pela chave antiga.
- **Mesmo texto, nova análise (2026-12-07):** a IA pode extrair as pausas do mesmo texto de outro jeito quando analisa
  de novo (o cache de 30 min é em memória e zera quando o backend reinicia). Caso real: RDO do turno 22:00–08:00
  com a anotação "stand by", standby de 09:00 aplicado pelo colaborador; na aprovação, a nova análise veio vazia e
  a revisão propôs remover o standby. Agora o recibo guarda também `textKey`, a impressão das anotações e da jornada
  enviadas à IA: enquanto elas não mudam, a revisão vale, seja qual for a nova resposta. Recibos sem `textKey`
  aceitam também a chave da identificação local. E remover o standby só é proposto quando as palavras-chave também
  não acham pausa.
- **Logs:** `{"evento":"standby_analisado","formato":…,"pausas":…,"tokensEntrada":…}` e
  `{"evento":"standby_analise_falhou","codigo":…,"status":…,"codigoOpenai":…,"param":…}`, sem o texto. No servidor:
  `docker compose -f docker-compose.prod.yml logs backend | grep standby_`.
- **Avaliação real:** `cd backend && npm run openai:avaliar-standby -- --confirmar` (20 anotações de teste, uma chamada
  cada, inclusive "queda de energia às 22h57, com restabelecimento às 02h05" e um caso com continuação). Com
  `--comparar`, roda cada caso também com o `json_schema` estrito e mostra acertos e tempo mediano/máximo de cada
  formato. Resultado de 2026-12-01 com `json_schema`: 10/10 casos, de 5,6 a 14 s por chamada.
  Resultado de 2026-12-16, com as instruções de fim deduzido e `json_object`: 15/17, tempo mediano de 1,9 s e máximo
  de 4,3 s. Os dois divergentes tinham só a duração no texto e vieram com horário inventado a partir da entrada do
  turno; a correção e os três casos novos ainda não foram avaliados com a IA real.

## Leitura das contagens de partículas (2026-12-22, feature 045)

Nos serviços de flushing e filtragem com contagem "Sim", cada foto anexada em "Foto do laudo" é enviada, uma vez, à
OpenAI, que **transcreve** os tickets do contador (Parker LCM30 NAS/ISO e LCM20). Tudo o que decide vem depois, sem IA
(`shared/modules/particle-count.js`): os códigos NAS 1638 por faixa e ISO 4406 acumulado são recalculados das contagens
(até 1 classe de diferença aceita, 2 nos códigos com ">" ou "e", porque o contador real imprime códigos vizinhos; no
LCM20 as faixas não são conferidas pela contagem) e o resultado tem de bater à risca com os códigos impressos; senão o
ticket fica "não confiável" e não entra; a contagem inicial é o primeiro ticket
pela data/hora impressa (nº do teste como desempate) e a final, o último. Com a inicial confirmada, o formulário
preenche NAS/ISO e o RCPU ganha a tabela "Resultado das contagens de partículas" (inicial × final por faixa).

- **Rotas:** `POST /api/rdo/contagens-particulas/ler` (`{ storagePath, refazer? }` → `{ leitura }`) e
  `POST /api/rdo/contagens-particulas/consultar` (`{ storagePaths: [até 30] }` → `{ leituras, habilitada }`, sem IA).
  Acesso: `rdo:manager`, `rdo:coordinator` e `rdo:collaborator` (cliente não), e só fotos que o usuário pode abrir.
- **Gravação:** a leitura fica na tabela `ParticleCountReading` (uma por foto; o mesmo arquivo em outro caminho reaproveita
  a leitura pelo SHA-256) e é apagada junto com a foto. O RCPU usa só leituras gravadas: aprovar o RDO não chama a IA.
- **Modo manual:** "Preencher manualmente" (`contagemParticulasModo: 'manual'`) vale sobre a leitura e tira a tabela do
  RCPU. Sem `OPENAI_API_KEY`, o formulário fica como antes (só os campos à mão).
- **Limites:** 30 leituras por minuto por usuário (rate limit `particle-count`); conta própria no teto diário por
  usuário e nos tetos diário/mensal de tokens.
- **Avaliação:** `npm run openai:avaliar-contagens -- --dir <pasta fora do repo> --confirmar` lê uma amostra e mede as
  metas (SC-001 a SC-004) contra um gabarito conferido à mão. A amostra sai de produção, só leitura, com
  `scripts/extrair-amostra-contagens.js`; fotos e gabarito **nunca** entram no repositório.
- **Valor 99:** o contador imprime 99 acima da classe 12; formulário, RDO, RCPU e Data Book mostram ">12".
- **Modelo:** `gpt-6.2-sol` com esforço `low` (avaliação de 22/12/2026 em 51 fotos reais: 100% dos tickets completos
  confirmados com as instruções revistas, nenhum valor errado achado, p90 de 4 s, ≈ US$ 0,0064 por foto). Terra e Luna
  confirmaram leituras com dígito errado.

## Arquivos

- Backend:
  - `src/lib/anotacoes/` (`adequar.js`, `instrucoes.js`, `aderencia.js`, `instrucoes/*.md`)
  - `src/routes/resources/anotacoes.js` (rota `POST /api/rdo/anotacoes/adequar` e `GET /api/rdo/anotacoes/config`)
  - `src/routes/index.js`, `src/config/env.js`, `.env.example`
  - Tetos e contagem de uso: `src/lib/abuse/openai-budget.js`, `src/lib/abuse/usage-counters.js`
  - `scripts/check-openai-model.js`, `scripts/avaliar-adequacao.js`, `test/anotacoes.test.js`, `test/env.test.js`
  - `package.json` (dependência `openai` e scripts `openai:check`/`openai:avaliar`/`openai:avaliar-standby`)
  - Standby: `src/lib/anotacoes/standby.js`, `src/routes/resources/standby-analise.js`, `scripts/avaliar-standby.js`,
    `test/standby-analise.test.js`
  - Contagens de partículas: `src/lib/particle-counts/` (`instrucoes.js`, `leitura-openai.js`, `leituras.js`,
    `rcpu-summary.js`), `src/routes/resources/particle-counts.js`, `src/lib/report-rcp.js` (tabela no RCPU),
    `scripts/extrair-amostra-contagens.js`, `scripts/avaliar-contagem-particulas.js`,
    `test/particle-count-{rules,readings}.test.js`, `test/rcpu-particle-count-table.test.js`; regras em
    `shared/modules/particle-count.js`
- Frontend:
  - `src/components/anotacoes/AdequarAnotacaoButton.tsx` (+ `.css`), `src/hooks/useAdequacaoAnotacao.ts`, `src/api/anotacoes.ts`
  - Integração em `src/pages/collaborator/NewReportPage.tsx`, `src/components/reports/NewReportSpecialConditions.tsx`,
    `src/pages/ReportDetailPage.tsx`, `src/components/reports/ServiceFields.tsx`,
    `src/components/reports/ManualReportOperationalFields.tsx` e `src/components/databook/DatabookRevisaoForm.tsx`
  - Standby: `src/api/standbyAnalysis.ts`, `src/hooks/useStandbySuggestion.tsx`, `src/utils/standbySuggestion.ts`,
    `src/utils/standbyText.ts`, `src/utils/standbyTime.ts`, `src/utils/standbyTotals.ts`, `src/utils/standbyReceipt.ts`,
    `src/components/reports/StandbyNotice.tsx`, `src/components/reports/StandbyDialog.tsx`,
    `test/rdo-standby-suggestion.test.mjs`
  - Contagens de partículas: `src/components/reports/ParticleCountAutomatic.tsx` (+ `particleCount.css`),
    `src/hooks/useParticleCountReadings.ts`, `src/api/particleCounts.ts`, novidade em
    `src/components/reports/RdoParticleCountNovelty.tsx` e `src/utils/rdoParticleCountNovelty.ts`
  - `test/adequar-anotacao.test.mjs`, `test/browser/adequar-anotacao.{html,tsx}`

Banco de dados: a adequação e a análise de standby não gravam anotações nem resultados (a leitura das contagens grava o
texto lido do ticket em `ParticleCountReading`). Só os tetos de uso são contados
na tabela `UsageCounter` (compartilhada com a detecção de abuso).
