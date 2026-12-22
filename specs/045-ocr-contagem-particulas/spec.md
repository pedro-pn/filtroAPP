# Feature Specification: Leitura automática dos tickets de contagem de partículas

**Feature Branch**: `feat/ocr-contagem-particulas`

**Created**: 2026-12-22

**Status**: Draft

**Input**: "Nos relatórios de flushing e filtragem, o usuário faz upload da contagem, o app lê a foto (OCR com a IA já
conectada ao app) e preenche sozinho os valores de NAS/ISO; além disso cria uma tabela com os dados das contagens (Size e
Count) que vai para o relatório. A contagem inicial e a final são identificadas automaticamente pela data/hora (as
anteriores são iniciais, a última de todas é a final) e pela contagem, que via de regra fica menor no final. O
preenchimento manual continua disponível num toggle, só com os campos NAS/ISO, e o toggle some quando o OCR identifica os
valores."

## Problema

No serviço de flushing ou filtragem, o colaborador fotografa o ticket impresso pelo contador de partículas e digita à mão
a classe NAS ou ISO inicial e final. A digitação erra: em produção há serviço cujos tickets mostram NAS 99 → 5 e o RDO
registra "NAS inicial 11, ISO inicial 5". O RCPU entregue ao cliente traz só a classe, sem as contagens por faixa de
tamanho que o ticket já tem.

Em produção, 551 serviços têm foto do laudo e valores preenchidos (1.351 fotos). Quase todos os tickets são do Parker
LCM30 (NAS 1638; alguns ISO 4406:2021), e alguns do Parker LCM20, de layout diferente. No campo de fotos também aparecem
fotos que não são ticket (filtro, tanque, painel), fotos com dois tickets e o mesmo ticket fotografado duas vezes.

## Decisões já tomadas com o usuário (22/12/2026)

- A tabela do RCPU compara só a contagem **inicial × final**. As intermediárias não entram.
- Com leitura automática bem-sucedida o toggle manual some, mas o cartão do resultado tem o link **"Preencher
  manualmente"** para corrigir uma leitura errada.
- A classe NAS acima de 12, que o contador imprime como **99**, aparece como **">12"**.
- A avaliação do OCR roda com chave local da OpenAI, sobre fotos de produção extraídas só para leitura.

## User Scenarios & Testing *(mandatory)*

### US1 — Enviar as fotos e ter NAS/ISO preenchidos (P1)

O colaborador marca "Houve contagem de partículas? Sim", escolhe o contador e envia as fotos dos tickets. O app lê cada
foto, identifica a contagem inicial e a final e mostra um cartão com o resultado. O colaborador não digita nenhum valor.

**Why this priority**: é o ganho principal. Elimina a digitação e os erros dela.

**Independent Test**: num RDO de flushing, enviar as duas fotos do exemplo (testes 1350 e 1351) e conferir que o cartão
mostra "Inicial: NAS 8 — 15/01/2026 08:30" e "Final: NAS 5 — 15/01/2026 11:45", sem toggle manual na tela, e que o RDO
salvo tem NAS inicial 9 e final 5.

**Acceptance Scenarios**:

1. **Dado** um serviço com contagem de partículas, **quando** envio fotos de tickets, **então** cada foto mostra que está
   sendo lida e, ao terminar, o cartão mostra a contagem inicial e a final com norma, resultado, data/hora e nº do teste.
2. **Dado** tickets NAS 1638, **quando** a leitura termina, **então** só NAS inicial/final são preenchidos. **Dado**
   tickets ISO 4406, **então** só ISO inicial/final são preenchidos (ex.: "21/19/17").
3. **Dado** três ou mais tickets, **então** a inicial é o mais antigo pela data/hora impressa e a final é o mais recente.
   Os demais aparecem no cartão como intermediários.
4. **Dado** um ticket com resultado 99, **então** o cartão e os campos mostram "NAS >12".
5. **Dado** que a leitura identificou inicial e final, **então** o toggle de preenchimento manual não aparece.
6. **Dado** que removo uma foto, **então** as leituras dela saem e inicial/final são recalculadas.

---

### US2 — Tabela de contagens no RCPU (P1)

O RCPU do serviço passa a ter uma tabela que compara a contagem inicial com a final, faixa por faixa.

**Why this priority**: é o que o cliente recebe. Sem a tabela, a leitura só poupa digitação.

**Independent Test**: aprovar o RDO do teste da US1 com o serviço finalizado e abrir o RCPU: a tabela aparece entre o
quadro "Contagem de partículas" e as fotos, com as seis faixas, contagens e códigos dos dois tickets.

**Acceptance Scenarios**:

1. **Dado** um serviço com leitura automática, **quando** o RCPU é gerado, **então** aparece a tabela com cabeçalho
   (data/hora, nº do teste e identificação, norma e resultado de cada contagem) e uma linha por faixa de tamanho, com a
   contagem por 100 mL e o código da inicial e da final.
2. **Dado** um valor marcado como estimado pelo contador (sufixo "e", como "86e"), **então** a tabela mostra o sufixo e a
   legenda explica o que ele significa.
3. **Dado** um serviço de vários dias, **então** a inicial da tabela é o primeiro ticket do serviço inteiro e a final é o
   último, mesmo que estejam em RDOs de dias diferentes.
4. **Dado** um serviço em modo manual, ou anterior a esta função, **então** o RCPU sai como hoje, sem a tabela.
5. **Dado** resultado 99, **então** o quadro "Contagem de partículas" e a tabela mostram ">12".

---

### US3 — Corrigir ou preencher à mão (P1)

Quando a leitura falha, não é confiável ou está errada, o colaborador preenche NAS/ISO inicial e final como faz hoje.

**Why this priority**: sem esse caminho, um erro de leitura iria para o relatório do cliente.

**Independent Test**: enviar a foto de um filtro (não é ticket). O toggle manual aparece e os campos NAS/ISO funcionam como
hoje. Em seguida, num serviço com leitura bem-sucedida, usar "Preencher manualmente" e conferir que os valores digitados
valem e que o RCPU sai sem a tabela.

**Acceptance Scenarios**:

1. **Dado** que nenhuma foto é um ticket legível, a leitura falhou ou a leitura automática está desligada no servidor,
   **então** o toggle "Preencher manualmente" aparece e pede só NAS/ISO inicial e final.
2. **Dado** uma leitura que não passou na conferência (ver FR-006), **então** ela não preenche nada sozinha. O toggle
   aparece com os campos já sugeridos, marcados para conferência.
3. **Dado** uma leitura bem-sucedida, **quando** uso "Preencher manualmente" no cartão, **então** os campos aparecem com os
   valores lidos, os que eu digitar valem e a tabela sai do RCPU. O cartão oferece "Usar leitura automática" para voltar.
4. **Dado** que estou em modo manual, **quando** envio mais fotos, **então** elas são lidas, mas meus valores não são
   trocados sem eu pedir.
5. **Dado** que uma leitura falhou por rede, tempo ou limite de uso, **então** a foto mostra "Tentar ler de novo".

---

### US4 — Avisos que pedem conferência (P2)

O cartão avisa quando algo no resultado merece um olhar, sem impedir o salvamento.

**Why this priority**: as regras de inicial/final acertam o caso comum; os avisos cobrem o resto.

**Acceptance Scenarios**:

1. **Dado** que a contagem final ficou maior que a inicial, **então** o cartão avisa "A contagem final está maior que a
   inicial — confira".
2. **Dado** tickets sem data/hora legível, **então** a ordem sai pelo nº do teste (mesmo contador) ou, sem ele, pela
   contagem (maior = inicial, menor = final), e o cartão diz como a ordem foi definida.
3. **Dado** só um ticket no serviço, **então** ele é a contagem inicial e o cartão avisa "Falta a contagem final".
4. **Dado** ticket com data fora do período do serviço, ou de um número de série diferente do contador selecionado,
   **então** o cartão avisa.
5. **Dado** tickets de inicial e final em normas diferentes (NAS × ISO), **então** nada é preenchido sozinho e o toggle
   manual aparece com o aviso.
6. **Dado** fotos que não são ticket, **então** o cartão informa quantas foram ignoradas. Elas continuam nas fotos do
   relatório, como hoje.

---

### US5 — Revisão pelo coordenador (P3)

Quem edita ou aprova o RDO (permissão de revisar relatórios) vê o mesmo cartão e pode corrigir pelo mesmo caminho.

**Acceptance Scenarios**:

1. **Dado** um RDO enviado com leitura automática, **quando** o coordenador abre para revisão, **então** vê o cartão com
   inicial, final e avisos, sem nova chamada de leitura para fotos já lidas.
2. **Dado** um RDO antigo, com valores digitados e sem leituras, **então** ele abre em modo manual, como hoje, sem leitura
   automática. Um botão "Ler contagens das fotos" permite ler sob demanda.

### Edge Cases

- **Foto com dois tickets** (tira contínua): gera duas leituras.
- **Mesmo ticket em duas fotos**, ou foto repetida num dia seguinte: mesmo contador, nº do teste e data/hora contam como uma
  leitura.
- **Foto girada, com reflexo, borrada ou de longe**: a leitura tenta; sem conferência positiva, fica não confiável (US3.2).
- **Foto do visor do contador** (tela "Start Test"), sem resultado impresso: não é ticket.
- **Ticket do LCM20** ("Test Number", "D M Y", "NAS Class" por faixa) e do **LCM30** ("Test No.", "Tested on/at",
  "Size/Counts/Code"): os dois formatos são lidos.
- **Data DD/MM/AA**, também impressa com espaços ("15 01 26"): o ano de dois dígitos é 20AA. A data do RDO serve só de
  conferência (US4.4).
- **Umidade do sensor do contador** ("Moisture: 37% RH 23°C"): é registrada e mostrada na tabela, mas não preenche a
  "Análise de umidade" (ppm), que é outro equipamento.
- **Faixa com código 99** (acima da classe 12): exibida como ">12".
- **Contador de outro fabricante**: a leitura tenta. Só preenche sozinha se a conferência das classes fechar; senão, cai
  no manual.
- **Serviço continuado em outro dia**: as leituras dos dias anteriores do mesmo serviço entram na escolha de inicial e
  final.
- **Limite diário de uso de IA atingido**: mensagem clara e preenchimento manual.

## Requirements *(mandatory)*

### Functional Requirements

**Leitura**

- **FR-001**: Ao enviar fotos no campo do laudo da contagem de partículas (flushing e filtragem), o app MUST ler cada foto
  automaticamente, sem ação extra do usuário, e mostrar o estado por foto (lendo, lida, não é ticket, não confiável,
  falhou).
- **FR-002**: De cada ticket, a leitura MUST extrair: modelo do contador, número de série impresso, nº do teste,
  identificação do teste (Test ID), data e hora, norma (NAS 1638 ou ISO 4406), resultado, umidade quando impressa e as
  linhas de faixa de tamanho com contagem por 100 mL, marca de estimado ("e") e código.
- **FR-003**: Uma foto MAY conter mais de um ticket. Foto sem ticket MUST ser marcada como "não é ticket" e não preenche
  nada.
- **FR-004**: Leituras repetidas (mesmo nº de série, nº do teste e data/hora) MUST contar como uma só, também entre dias do
  mesmo serviço.
- **FR-005**: Foto já lida MUST NOT ser lida de novo ao reabrir, salvar, revisar ou gerar relatório. A leitura é refeita
  só a pedido ("Tentar ler de novo" / "Ler contagens das fotos").

**Conferência**

- **FR-006**: Toda leitura MUST passar por conferência sem IA: o código de cada faixa é recalculado a partir da contagem
  (tabela NAS 1638 por faixa diferencial; tabela ISO 4406 por contagem acumulada por mL) e o resultado a partir dos
  códigos impressos (NAS = maior código das faixas de 6 µm em diante; ISO = códigos de >4/>6/>14). A leitura só é
  **confirmada** se o resultado bate à risca com os códigos impressos e cada código fica a até 1 classe do recalculado
  (2 nos códigos com ">" ou "e"; no LCM20 as faixas não são conferidas pela contagem, porque o contador não segue a
  tabela). Código 99 vale para contagem acima do limite da classe 12. Ticket de outra norma (ex.: AS 4059) é recusado.
- **FR-007**: Só leituras confirmadas preenchem valores sozinhas e entram na tabela do RCPU.

**Inicial e final**

- **FR-008**: Entre as leituras confirmadas do serviço (o dia atual e os dias anteriores do mesmo serviço), a inicial MUST
  ser a de data/hora mais antiga e a final, a mais recente. Empate: nº do teste. Sem data/hora em alguma: nº do teste,
  quando todas são do mesmo contador. Sem os dois: a de maior resultado é a inicial e a de menor, a final.
- **FR-009**: Com uma única leitura confirmada no serviço, ela é a inicial e a final fica vazia, com aviso.
- **FR-010**: A norma das leituras de inicial e final define os campos preenchidos: NAS 1638 → NAS inicial/final; ISO
  4406 → ISO inicial/final. Normas diferentes entre as duas → nada sozinho, com aviso (US4.5).
- **FR-011**: O cartão MUST mostrar os avisos da US4 sem bloquear o salvamento do RDO.

**Modo manual**

- **FR-012**: O preenchimento manual MUST pedir só NAS/ISO inicial e final, como hoje. O toggle MUST aparecer quando não há
  contagem inicial confirmada, ou quando a leitura está desligada ou falhou. Ele MUST NOT aparecer quando a leitura
  automática identificou os valores (com um único ticket, a inicial basta: a falta da final é só um aviso, porque no
  primeiro dia de um serviço longo só existe a contagem inicial).
- **FR-013**: O cartão de resultado MUST ter o link "Preencher manualmente". Ao usar, os valores digitados valem para o
  RDO e o RCPU, e o RCPU sai sem a tabela. "Usar leitura automática" volta ao resultado lido.
- **FR-014**: A escolha do modo MUST ficar salva no serviço. Fotos novas não trocam valores do modo manual.
- **FR-015**: Serviços salvos antes desta função MUST abrir em modo manual, com os valores que já têm, sem leitura
  automática.

**Relatórios**

- **FR-016**: O RCPU MUST ter, entre o quadro "Contagem de partículas" e as fotos da contagem, a tabela "Inicial × Final"
  quando o serviço está em modo automático: cabeçalho com data/hora, nº do teste e identificação, norma e resultado de
  cada contagem (e umidade do sensor, quando houver); uma linha por faixa com contagem por 100 mL e código de cada
  contagem; legenda das unidades e do sufixo "e".
- **FR-017**: Num serviço de vários dias, a tabela e os valores de inicial e final do RCPU MUST usar o primeiro e o último
  ticket confirmados do serviço inteiro (FR-008).
- **FR-018**: Sem leitura automática (modo manual ou serviço antigo), o RCPU MUST sair como hoje, sem a tabela e sem
  espaço vazio no lugar dela.
- **FR-019**: A classe NAS 99 MUST aparecer como ">12" no formulário, no cartão, no RDO, no RCPU e no Data Book. O valor
  entregue pela API de RDO continua o valor lido ou digitado.

**Custo, privacidade e falhas**

- **FR-020**: A leitura MUST respeitar os limites de uso de IA que o app já tem (diário, mensal e por usuário). Atingido o
  limite, o usuário vê a mensagem e preenche à mão.
- **FR-021**: As fotos MUST ir ao provedor de IA sem dado de identificação do usuário além do identificador anônimo já
  usado, sem armazenamento no provedor, e só fotos do campo do laudo de contagem.
- **FR-022**: Falha da leitura (rede, tempo, provedor) MUST NOT impedir o envio da foto nem o salvamento do RDO.
- **FR-023**: Cada leitura MUST registrar só métricas de uso (tempo, tokens, resultado da conferência), nunca o conteúdo da
  foto, para acompanhar acerto e custo.

**Divulgação**

- **FR-024**: Aviso de novidade e tutorial guiado de 10 dias para quem abrir um serviço de flushing ou filtragem com
  contagem de partículas, apontando o envio das fotos e o cartão de resultado.

### Visual/UI Contract *(mandatory if feature touches frontend)*

| Surface | Existing reference inspected | Components/classes to use | Form/dropdown pattern | Reorder drag/drop pattern | Navigation persistence | Novelty/tutorial contract | Responsive/overflow contract |
|---------|------------------------------|---------------------------|-----------------------|---------------------------|------------------------|---------------------------|------------------------------|
| Bloco "Houve contagem de partículas?" no serviço do RDO | `ParticulasBlock` em `components/reports/ServiceFields.tsx` (`rdo-analysis-grid--particles`, `rdo-reading-group`) | Mesmo bloco; o upload (`UploadField`) sobe para logo depois do contador; campos NAS/ISO atuais reaproveitados no modo manual | `field-group` / `fg-r2` atuais; contador segue o `select` atual | N/A (a ordem das fotos já usa o padrão do `UploadField`) | N/A (bloco de formulário, sem navegação) | Aviso de novidade + tutorial de 10 dias (FR-024), no padrão `driver.js` das campanhas existentes | Em telas estreitas, inicial e final empilham; nada estoura a largura do serviço |
| Estado de leitura por foto | `UploadField` / `UploadPreviewListItem` | Selo de estado na miniatura (lendo, lida, não é ticket, não confiável, falhou) com `Badge`/`Spinner` do DS; ação "Tentar ler de novo" com `Button` do DS | N/A | N/A | N/A | Coberto pelo tutorial acima | Selo dentro da miniatura, sem aumentar a largura |
| Cartão do resultado da leitura | `StandbyNotice.tsx` (aviso de IA no RDO com `Alert` + `Button` do DS) | `Alert`/`Card`, `Button` variante `ghost` para "Preencher manualmente" / "Usar leitura automática", `Badge` para norma e avisos | N/A | N/A | N/A | Alvo do tutorial | Linhas inicial/final quebram em duas linhas no celular; valores grandes ("1.975.018") quebram sem scroll horizontal |
| Toggle "Preencher manualmente" | Switch do DS (padrão de alternância sim/não do app) | `Switch` de `components/ui/ds` | Campos NAS/ISO com `field-group`; sem obrigatoriedade nova | N/A | N/A | N/A | Igual ao bloco atual |
| Tabela no RCPU (documento) | `Modelo - RCPU.docx`, quadro "CONTAGEM DE PARTÍCULAS" | Mesma fonte, bordas e cabeçalho verde dos quadros vizinhos | N/A | N/A | N/A | N/A | Cabe na largura útil da página A4 |

### Key Entities *(include if feature involves data)*

- **Leitura de ticket**: o que foi lido de um ticket numa foto. Foto de origem, modelo e número de série do contador, nº e
  identificação do teste, data/hora, norma, resultado, umidade, linhas (faixa, contagem por 100 mL, estimado, código),
  estado (confirmada, não confiável, não é ticket, falhou) e as divergências da conferência.
- **Contagem do serviço**: pertence ao serviço de flushing/filtragem de um RDO. Modo (automático ou manual), leituras do
  dia, referência às leituras escolhidas como inicial e final e avisos. Os valores NAS/ISO inicial/final continuam nos
  campos atuais do serviço.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Num conjunto de referência de pelo menos 100 tickets reais conferidos à mão, pelo menos 95% são lidos
  inteiros e confirmados (contagens, códigos, resultado, data/hora e nº do teste corretos).
- **SC-002**: Nesse conjunto, no máximo 1% das leituras confirmadas tem algum valor de contagem, código ou resultado
  errado.
- **SC-003**: Em pelo menos 95% dos serviços reais da amostra, inicial e final saem iguais às da conferência manual.
- **SC-004**: Em 9 de cada 10 fotos, o resultado aparece em até 15 segundos depois do envio.
- **SC-005**: 30 dias após a entrega, pelo menos 80% dos serviços de flushing/filtragem com contagem são salvos sem
  digitação de NAS/ISO.
- **SC-006**: 100% dos RCPUs de serviços em modo automático trazem a tabela; os de modo manual saem iguais aos de hoje.

## Assumptions

- O provedor de IA é o que o app já usa (OpenAI), com os mesmos limites de uso. Não há treino de modelo: o acerto vem das
  instruções de leitura, da conferência das classes e da avaliação sobre fotos reais.
- O RDO (Modelo definitivo) continua só com o resumo NAS/ISO, agora com ">12". A tabela vai só no RCPU.
- O Data Book continua usando NAS/ISO inicial/final, agora com ">12". Ele não ganha a tabela nesta entrega.
- Não há leitura retroativa automática de serviços antigos (FR-015). O botão sob demanda da US5 cobre casos pontuais.
- O app não converte NAS em ISO nem ISO em NAS: preenche a norma impressa no ticket.
- As fotos que não são ticket continuam nas fotos do relatório, como hoje.
- A umidade do sensor do contador (%UR) não preenche a análise de umidade em ppm.
- A avaliação usa fotos de produção extraídas só para leitura. Fotos e valores reais não vão para testes, fixtures ou
  documentos do repositório: os exemplos ali são inventados.
