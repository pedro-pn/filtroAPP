# Research: Leitura automática dos tickets de contagem de partículas (045)

Levantamento feito em 22/12/2026 sobre o código e sobre fotos de produção extraídas só para leitura. Nenhuma foto ou valor
real entra no repositório: os exemplos abaixo e nos testes são inventados.

## R1 — O que chega para leitura

- **Decision**: ler a foto como está gravada (JPEG de até 1.280 px no maior lado, qualidade 72), sem reprocessar.
- **Rationale**: `POST /rdo/uploads` já normaliza toda foto (`optimizeImageForReport`: gira pelo EXIF, reduz para
  1.280 px, converte HEIC). A foto original não fica guardada. Na amostra de produção, nesse tamanho, os tickets em foto de
  perto são legíveis a olho; fotos de longe ou com dois tickets são o caso difícil, e a avaliação (R9) mede isso.
- **Alternatives considered**: guardar a foto original em resolução cheia só para leitura (dobra o armazenamento e muda o
  envio, fora do escopo); ampliar a imagem antes de enviar (não cria detalhe).

## R2 — Formatos de ticket encontrados

Amostra de 45 serviços recentes (113 fotos) e 5 serviços ISO:

| Contador | Campos | Faixas | Observações |
|---|---|---|---|
| Parker LCM30, NAS 1638 | `Test No.`, `Test ID`, `Tested on` (DD/MM/AA, às vezes com espaços: "15 01 26"), `at` (HH:MM), `Standard`, `Test Type` (Single/Multiple), `Cal. Dust`, `S/N`, `Result`, `Moisture` (opcional, "%RH °C") | `4-6` (código `--`), `6-14`, `14-21`, `21-38`, `38-70`, `>70`, contagem por 100 mL | Sufixo `e` = estimado (baixa contagem), na contagem e no código; código `00` e `99` |
| Parker LCM30, ISO 4406:2021 | Os mesmos; `Result` = "21/19/17" | `>4`, `>6`, `>14`, `>21`, `>38`, `>70` (acumuladas) | Código por faixa; resultado = códigos de >4/>6/>14 |
| Parker LCM20 | `Test Number`, nome do teste em texto livre, `Date` com cabeçalho `D M Y`, `Time`, `NAS Class` geral | `4-6µ` … `>70µ`, cada uma seguida de `NAS Class` | Sufixo `e` aparece no rótulo da faixa ("38-70µe") |

Também apareceram no campo do laudo: foto do visor do contador (tela "Start Test"), fotos de filtro, tanque, tubulação e
painel, o mesmo ticket fotografado duas vezes e foto de tira com dois tickets.

**Valores digitados hoje**: 539 serviços só NAS, 22 só ISO, 5 com os dois. "99" foi digitado 254 vezes. Num serviço ISO,
os tickets mostram NAS 99 → 5 e o RDO registra "NAS inicial 11, ISO inicial 5": o valor digitado não serve de gabarito
sozinho.

## R3 — Conferência sem IA

- **Decision**: recalcular o código de cada faixa a partir da contagem e o resultado a partir dos códigos. A leitura só é
  confirmada se tudo bate.
- **NAS 1638** (contagem diferencial por 100 mL; a classe da faixa é a menor cujo limite ≥ contagem; acima da 12 → 99;
  resultado = maior código das cinco faixas de 6 µm em diante; `4-6` não entra):

  | Classe | 6-14 | 14-21 | 21-38 | 38-70 | >70 |
  |---|---|---|---|---|---|
  | 00 | 125 | 22 | 4 | 1 | 0 |
  | 0 | 250 | 44 | 8 | 2 | 0 |
  | 1 | 500 | 89 | 16 | 3 | 1 |
  | 2 | 1.000 | 178 | 32 | 6 | 1 |
  | 3 | 2.000 | 356 | 63 | 11 | 2 |
  | 4 | 4.000 | 712 | 126 | 22 | 4 |
  | 5 | 8.000 | 1.425 | 253 | 45 | 8 |
  | 6 | 16.000 | 2.850 | 506 | 90 | 16 |
  | 7 | 32.000 | 5.700 | 1.012 | 180 | 32 |
  | 8 | 64.000 | 11.400 | 2.025 | 360 | 64 |
  | 9 | 128.000 | 22.800 | 4.050 | 720 | 128 |
  | 10 | 256.000 | 45.600 | 8.100 | 1.440 | 256 |
  | 11 | 512.000 | 91.200 | 16.200 | 2.880 | 512 |
  | 12 | 1.024.000 | 182.400 | 32.400 | 5.760 | 1.024 |

- **ISO 4406** (contagem acumulada; por mL = contagem por 100 mL ÷ 100; código R se o valor está em
  `(limite(R-1), limite(R)]`, com limites 0,01 · 2^R arredondados pela norma: …, 80, 160, 320, 640, 1.300, 2.500, 5.000,
  10.000, 20.000, 40.000, 80.000 …; zero → 0). Resultado = códigos de `>4`/`>6`/`>14`.
- **Conferido** contra tickets reais: os códigos impressos batem com o recálculo nos exemplos NAS (ex.: 4.665 em 6-14 →
  5; 405 em 14-21 → 4) e ISO (19.750/mL em >4 → 21; 9,36/mL em >70 → 10).
- **Tolerância (revista pela avaliação de 22/12/2026)**: em tickets reais o contador nem sempre imprime o código que a
  tabela dá para a contagem impressa. No LCM30 o código impresso fica, às vezes, 1 classe ao lado (no limite ou não), e
  2 nos códigos marcados com ">" (poucas partículas, ex.: ">8") ou "e". No LCM20 as classes por faixa não saem das
  contagens. Por isso a conferência contagem × código aceita até 1 classe de diferença (2 com ">" ou "e"), não confere
  as faixas do LCM20 pela contagem e continua pegando o erro grosseiro de leitura (dígito a mais ou a menos muda ~3
  classes). O que preenche o formulário, o resultado, é conferido à risca contra os códigos impressos nas faixas. No
  ISO, contagem acumulada que cresce com o tamanho também recusa a leitura. O ">" do código é guardado e sai no RCPU.
- **Outra norma**: ticket com outra norma impressa (ex.: AS 4059F, mesmas faixas do NAS) não vira NAS pelas faixas: é
  recusado com o nome da norma, e o formulário pede o valor à mão.
- **Rationale**: um dígito lido errado numa contagem quase sempre muda o código recalculado, e um código lido errado não
  bate com a contagem. Isso pega a maioria dos erros de leitura sem depender da IA. Data, hora e nº do teste não têm
  conferência própria: entram na avaliação (R9) e no aviso de data fora do período.
- **Alternatives considered**: confiar no campo de confiança devolvido pela IA (não é calibrado); pedir duas leituras e
  comparar (dobra o custo e erra junto).

## R4 — Onde guardar as leituras

- **Decision**: tabela nova `ParticleCountReading`, uma linha por foto (pelo caminho canônico do upload), com os tickets
  lidos em JSON. O serviço do RDO guarda só o modo (`contagemParticulasModo`) e os valores NAS/ISO nos campos de hoje.
- **Rationale**: (a) é a fonte do que a IA leu, sem depender do que o navegador manda de volta, então a tabela do RCPU não
  pode ser alterada pelo formulário; (b) cumpre FR-005: foto já lida não é lida de novo, nem em outro dia, outro RDO ou
  outro usuário; (c) o hash do conteúdo reaproveita a leitura quando a mesma foto é enviada de novo; (d) dá base para
  medir acerto e custo (FR-023).
- **Alternatives considered**: guardar os tickets no `extraData` do serviço (o cliente poderia alterar a tabela, e a foto
  carregada para o dia seguinte seria relida); assinar os tickets com HMAC no `extraData` (rotação do segredo apagaria a
  tabela de RCPUs regenerados depois); cache só em memória (perde tudo a cada deploy e não serve ao RCPU).
- **Falhas** (rede, tempo, limite) não são gravadas, para poder tentar de novo. "Não é ticket" é gravado.
- **Exclusão**: a exclusão global de foto (`DELETE /rdo/uploads/file`) apaga também a leitura dela.

## R5 — Inicial e final

- **Decision**: função única em `shared/modules/particle-count.js`, usada pelo formulário e pelo servidor:
  1. junta as leituras confirmadas das fotos do serviço (no RCPU: de todos os dias do serviço; no formulário: das fotos do
     formulário, que já incluem as carregadas dos dias anteriores);
  2. tira repetidas (mesmo nº de série, nº do teste e data/hora);
  3. ordena por data/hora; empate pelo nº do teste; se falta data/hora em alguma e todas são do mesmo nº de série, ordena
     pelo nº do teste; senão, pelo resultado (maior = inicial, menor = final);
  4. inicial = primeira; final = última, se houver mais de uma;
  5. avisos: final maior que a inicial; ordem pela contagem; só uma contagem; data fora de [início do serviço − 1 dia,
     data do RDO + 1 dia]; nº de série diferente do contador selecionado (quando o cadastro tem o serial); normas
     diferentes entre inicial e final (nesse caso nada é preenchido sozinho).
- **Data**: DD/MM/AA ou DD MM AA, ano 20AA; LCM20 com cabeçalho `D M Y` usa a mesma ordem. Hora HH:MM. Sem fuso: a
  comparação é entre tickets do mesmo contador.
- **Alternatives considered**: ordenar pelo horário de envio da foto (o colaborador envia tudo no fim do dia); pedir à IA
  para escolher inicial e final (não verificável).

## R6 — Chamada à OpenAI

- **Decision**: Responses API com a foto como `input_image` (data URL base64, `detail: "high"`), instruções fixas com os
  formatos de R2 e saída `json_schema` estrita `{ tickets: [...] }`, com todos os campos como texto bruto (ou `null`).
  A normalização (números, datas, sufixo `e`, rótulos de faixa) é feita no código. `store: false`, `safety_identifier`
  em hash, como nas outras funções de IA.
- **Modelo**: `OPENAI_OCR_MODEL`, padrão `gpt-6.2-sol` (escolhido pela avaliação, R9); vazio também vale `gpt-6.2-sol`,
  sem cair no `OPENAI_MODEL` (Luna), que confirmou leituras com dígito errado. Esforço `OPENAI_OCR_REASONING_EFFORT`
  (padrão `low`).
- **Tempo**: `OPENAI_TIMEOUT_MS` (30 s) por foto. O formulário lê cada foto numa requisição própria, até 3 ao mesmo tempo.
- **Rationale**: o `json_schema` estrito ficou lento no standby (5–14 s), mas aqui o tempo é dominado pela imagem e o
  formato rígido evita resposta mal formada. A avaliação mede o tempo com os dois formatos.
- **Alternatives considered**: OCR local (Tesseract) + regras (não está na stack, erra muito em papel térmico amassado e
  fotografado em ângulo); Google Vision (outro provedor, contrato e chave novos).

## R7 — Tabela no RCPU

- **Decision**: a tabela nasce no próprio `Modelo - RCPU.docx`, logo depois do quadro "CONTAGEM DE PARTÍCULAS", com os
  mesmos estilos, placeholders de cabeçalho e uma linha-modelo de faixa repetida pelo gerador (como a linha de
  tubulações). Sem leitura automática, o gerador remove a tabela inteira (como faz com a tabela de fotos vazia).
- **Snapshot**: na aprovação, `syncApprovedRcpReports` calcula a escolha de inicial/final a partir das leituras de todos
  os dias do serviço e grava em `specialConditions.particleCountSummary`. O DOCX/PDF só desenha o snapshot. Em modo
  automático, os campos NAS/ISO do RCPU saem do mesmo snapshot, então quadro e tabela nunca divergem.
- **Modo do serviço no RCPU**: o modo do último dia do serviço.
- **Alternatives considered**: montar a tabela inteira por código (estilo fora do Word, difícil de ajustar pelo usuário);
  calcular a tabela na hora de gerar o PDF (mudaria um RCPU já emitido se uma leitura fosse refeita).

## R8 — ">12"

- **Decision**: o valor guardado é o lido ou digitado ("99"); a exibição troca "99" por ">12" no formulário, no cartão,
  no RDO (DOCX e PDF), no RCPU e no Data Book, com uma função de `shared/modules/particle-count.js`. Na tabela do RCPU,
  o código 99 de uma faixa também sai como ">12". A API de RDO (`rdo-resource-definition`) continua com o valor bruto.
- **Rationale**: muda a apresentação sem reescrever dados nem quebrar integrações.

## R9 — Avaliação

- **Decision**:
  1. extrair, só para leitura, uma amostra estratificada de produção (todos os serviços ISO, todos os LCM20 encontrados e
     NAS LCM30 de projetos diferentes; ~300 fotos) para uma pasta fora do repositório, com o script
     `backend/scripts/extrair-amostra-contagens.js` rodado pelo operador ou pelo acesso SSH de leitura;
  2. montar o gabarito: rodar a leitura uma vez, conferir à mão cada foto (todas as não confirmadas e uma em cada três
     confirmadas, contra a imagem) e corrigir;
  3. `npm run openai:avaliar-contagens -- --dir <pasta> --confirmar` mede, por foto e por ticket: classificação ticket/não
     ticket, campos certos, confirmados, confirmados com erro, inicial/final certos por serviço, tempo (p50/p90) e
     tokens. Compara modelo, esforço e formato quando pedido.
- **Metas** (spec SC-001 a SC-004): ≥95% dos tickets lidos e confirmados; ≤1% dos confirmados com erro; inicial/final
  certos em ≥95% dos serviços; p90 ≤ 15 s.
- **Chave**: `OPENAI_API_KEY` no `backend/.env` local (decisão do usuário), fora do orçamento diário do app.

## R10 — Limites e custo

- **Decision**: cada leitura real passa por `reserveOpenAiCall` (teto diário/mensal e limite por usuário) e por um
  limite por minuto (`expensiveRouteLimit('particle-count')`, 30/min por usuário). Leitura reaproveitada (mesmo caminho ou
  mesmo hash) não conta. A mensagem de limite é a da contagem de partículas, não a da adequação.
- **Medido (R9)**: ~2,3 mil tokens por foto (2,1 mil de entrada + 0,2 mil de saída), ≈ US$ 0,0064 por foto no
  `gpt-6.2-sol`. 20 fotos por dia ≈ 46 mil tokens (3% do teto diário de 1,5 milhão) e ≈ US$ 0,13 por dia.

## R11 — Privacidade

- **Decision**: nova linha no `LGPD_ROPA.md`: fotos do campo do laudo de contagem de partículas enviadas à OpenAI
  (operador, transferência internacional), finalidade de ler o ticket; podem mostrar de forma incidental mãos ou pessoas
  ao fundo; `store: false`; no NewRDO fica só o texto lido do ticket; logs só com métricas. Classificação RESERVADO no
  catálogo de dados da API (`data-catalog.js`) e na documentação do catálogo.

## R12 — Peso do formulário

- **Decision**: o cartão, o hook de leitura e as regras compartilhadas entram num chunk carregado sob demanda, só quando
  "Houve contagem de partículas?" está em "Sim". O formulário do RDO não cresce no carregamento inicial
  (`npm run performance:check`).

## R13 — Divulgação

- **Decision**: aviso de novidade + tutorial no padrão de `RdoDdsNovelty.tsx` / `driverTour.ts`, de 10 dias a partir da
  data de implementação, para quem abre um serviço de flushing ou filtragem com contagem de partículas.

## Resultado da avaliação (22/12/2026)

Amostra reduzida a pedido do usuário, para baixar o custo: 51 fotos de 21 serviços (subamostra estratificada das 202
fotos / 90 serviços extraídos de produção: todos os tipos de contador, ISO e NAS, serviços de vários dias). Fotos e
gabarito ficaram fora do repositório. Esforço `low`, `json_schema` estrito. Custo total da avaliação ≈ US$ 0,52.

| Modelo | Tickets confirmados | Completos NAS/ISO confirmados | Confirmados com erro achado | p50 / p90 | Custo por foto |
|---|---|---|---|---|---|
| gpt-6.2-sol | 40 de 45 (88,9%) | 40 de 41 (97,6%); 41 de 41 com as instruções revistas | 0 | 3,7 s / 4,0 s | US$ 0,0064 |
| gpt-6.1-terra | 39 de 45 (86,7%) | 39 de 41 | 2 (dígito em contagem que não muda o código) | 3,5 s / 4,5 s | US$ 0,0030 |
| gpt-6-luna | 36 de 44 (81,8%) | 36 de 41 | 9 (dígitos de contagem, data, hora, nº do teste, "e") | 2,6 s / 4,5 s | US$ 0,0004 |

- **Os 45 tickets lidos**: 41 completos em NAS 1638 ou ISO 4406; 3 cortados no alto da tira (sobra do teste anterior,
  sem cabeçalho) e 1 em AS 4059F, corretamente recusados. As 9 fotos sem ticket (tanque, tubulação, filtro) foram
  reconhecidas pelos três modelos.
- **Gabarito**: 10 tickets do Sol conferidos campo a campo contra a imagem (todas as recusas e uma amostra das
  confirmadas) e todos os campos em que os três modelos divergem. Nenhum valor errado do Sol.
- **O que mudou com a avaliação**: (1) a tolerância contagem × código (R3), porque o contador real imprime códigos
  vizinhos da tabela e o LCM20 não segue a tabela por faixa; (2) as instruções passaram a pedir o ">" do código, que os
  modelos descartavam (recusava 2 tickets ISO; relidos, os 2 foram confirmados com o ">"); (3) outra norma impressa
  deixou de ser tratada como NAS; (4) o modelo padrão da leitura passou a ser o Sol.
- **Inicial e final (SC-003)**: 21 de 21 serviços com a escolha certa pela regra (20 de 21 antes da correção do ">").
  Onde o app preencheu inicial e final, bateu com o digitado no RDO, menos um serviço em que o digitado estava errado
  (não era o resultado impresso no ticket). Serviços com uma foto só de ticket ficaram com a inicial e o aviso de falta da
  final; fotos de outro serviço geraram os avisos de data fora do período e de nº de série diferente.
- **Metas**: SC-001 (≥95% confirmados e certos) 97,6% → 100% dos completos; SC-002 (≤1% com erro) 0 achado; SC-003 100%;
  SC-004 (p90 ≤ 15 s) 4,0 s. A amostra (45 tickets) é menor que os 100 da SC-001: decisão do usuário pelo custo.
- **Risco que fica**: dígito errado numa contagem que não muda o código passa na conferência e apareceria na tabela do
  RCPU (o NAS/ISO do formulário não é afetado). Na amostra só Terra e Luna cometeram esse erro.
