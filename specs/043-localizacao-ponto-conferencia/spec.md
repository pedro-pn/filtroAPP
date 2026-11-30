# Feature Specification: Localização das batidas na Conferência de alocação

**Feature Branch**: `feat/043-localizacao-ponto-conferencia`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Localização (GPS) das batidas do Ponto Mais na Conferência de alocação (Efetivo › Conferência de alocação, feature 037), com o local das obras vindo do Precifica (../comercialAPP) e conciliado com o GPS." (descrição completa, decisões D1–D5 e restrições registradas na conversa de 27–30/11/2026 e resumidas abaixo).

## Contexto

Na Conferência de alocação (feature 037), o responsável confere onde cada colaborador esteve
em cada dia. Ele compara três fontes: o ponto (horas e etiqueta da batida), os RDOs e o
planejamento do Efetivo. O ponto mal etiquetado é a principal causa de erro. Hoje não existe
nenhuma evidência independente da etiqueta.

Desde 25/11/2026 o Ponto Mais registra a localização de cada batida. Desde 26/11/2026 todas
as batidas trazem esse dado, com estas limitações:

- vem "sem GPS" (`0.0,0.0`) em cerca de 18% das batidas pelo app;
- no WhatsApp vem sem precisão informada;
- o ajuste de ponto não tem localização;
- o colaborador pode digitar um endereço livre, que não é verificado.

Teste com dados reais de 26 e 27/11/2026 (200 batidas com GPS válido):

- As batidas com etiqueta de missão se agrupam por cidade: 5839 em Telêmaco Borba-PR;
  5833 em Araxá-MG, mais uma frente em Tapira, a 31 km; 5841 em Barra-BA; 5812 em Niterói-RJ.
- Dentro de uma mesma obra, as batidas se espalham por 1 a 2,5 km.
- Em Itajaí-SC ficam a Sede e várias obras locais (5847, 5484, 5752). Ali o GPS sozinho não
  distingue Sede de obra.
- 16 batidas sem etiqueta caíram longe de qualquer missão etiquetada. É nesse tipo de caso que
  a localização traz informação nova.

O orçamento da obra é feito no Precifica (aplicativo comercial). Ele já guarda o endereço de
cada destino da obra e consulta o Google para calcular a distância desde a Sede. Mas descarta a
coordenada encontrada. Esse endereço já chega ao filtroAPP junto com a proposta aprovada. O
risco conhecido: o orçamentista pode escolher o local errado, ou o Google pode achar a sede do
cliente em vez da planta. Por isso a coordenada do orçamento precisa ser conciliada com o GPS
das batidas.

Decisões já tomadas pelo mantenedor (30/11/2026):

| # | Decisão |
|---|---------|
| D1 | A coordenada bruta de cada batida é guardada por 90 dias. Depois disso fica só o derivado (cidade, local/obra correspondente, distância), respeitando as exceções de retenção. |
| D2 | Na primeira entrega a localização é **só informativa**. Ela não muda a sugestão automática, as pendências, o aviso de fontes alteradas, a exportação pela API nem o relatório mensal. |
| D3 | Os locais das obras são confirmados pelo responsável pela conferência. |
| D4 | A comunicação aos colaboradores sobre o uso desses dados fica com o DP, fora do sistema. |
| D5 | A coordenada é guardada com a precisão completa recebida durante os 90 dias. |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ver onde o colaborador bateu o ponto ao conferir um dia (Priority: P1)

O responsável pela conferência abre o painel de um dia de um colaborador. Ao lado de Ponto
Mais, RDO e Efetivo aparece uma quarta fonte, **Localização**. Ela lista cada batida do dia, em
ordem, com:

- tipo da batida e hora;
- cidade ou endereço aproximado;
- origem (app, app offline, WhatsApp);
- avisos (sem GPS, precisão baixa, localização enviada pelo WhatsApp, endereço digitado pelo
  colaborador);
- link para ver o ponto no mapa.

Quando já existe local cadastrado para a obra em questão, cada batida mostra também a distância
até ele.

**Why this priority**: sozinha, já resolve o caso mais comum de dúvida: a etiqueta diz uma
obra, o RDO diz outra, e a cidade da batida mostra onde a pessoa estava. Funciona mesmo antes de
qualquer local de obra ser cadastrado, porque a cidade vem do próprio Ponto Mais.

**Independent Test**: sincronizar um período com batidas reais, abrir na conferência um dia com
batidas pelo app, pelo WhatsApp e por ajuste, e verificar o seguinte:

- a lista mostra todas as batidas, com hora, cidade, origem e avisos corretos;
- usuários sem o papel da conferência não veem a localização;
- sugestão, pendências e contadores da semana ficam idênticos aos de antes.

**Acceptance Scenarios**:

1. **Given** um dia com quatro batidas pelo app em Barra-BA, **When** o responsável abre o
   painel do dia, **Then** a fonte Localização lista as quatro batidas em ordem, com hora,
   "Barra-BA", origem "app" e link de mapa em cada uma.
2. **Given** uma batida pelo app sem GPS em que o colaborador digitou um endereço, **When** o
   painel é aberto, **Then** a batida aparece como "sem GPS". O endereço digitado é mostrado
   como "endereço informado pelo colaborador" e não conta como evidência.
3. **Given** uma batida inserida por ajuste de ponto, **When** o painel é aberto, **Then** ela
   aparece como "ajuste de ponto — sem localização".
4. **Given** um dia anterior a 25/11/2026, **When** o painel é aberto, **Then** a fonte mostra
   "Localização não disponível para este dia", e não "sem GPS".
5. **Given** um usuário do Efetivo sem o papel da conferência nem perfil de administrador,
   **When** ele acessa qualquer tela ou dado do Efetivo, **Then** nenhuma informação de
   localização das batidas é exibida ou entregue a ele.
6. **Given** uma semana conferida antes da implantação, **When** a localização passa a existir
   para seus dias, **Then** a semana não mostra "fontes mudaram após a conferência", e nenhuma
   sugestão, pendência ou contador muda.

---

### User Story 2 - Saber se a localização confirma ou contradiz a alocação do dia (Priority: P2)

Para cada dia, a fonte Localização recebe um estado:

- **Confirma**: alguma batida confiável caiu no local da obra ou da Sede sugerida ou escolhida.
- **Diverge**: as batidas confiáveis caíram em outro local conhecido, ou muito longe do local
  sugerido.
- **Ambíguo**: as batidas caíram numa região com mais de um local, como Itajaí.
- **Inconclusivo**: a obra não tem local, ou as batidas ficam perto mas fora do raio.
- **Sem GPS**: nenhuma batida confiável.

Na grade semanal e na visão do mês, o dia com estado "Diverge" ganha um indicador, e há um
filtro "GPS diverge". No painel do dia, as opções de alocação cujo local contém as batidas
recebem o selo "GPS aqui".

**Why this priority**: transforma a lista de batidas em sinal comparável às outras fontes e
permite achar rapidamente os dias que merecem atenção. Depende dos locais das obras
(User Story 3) para funcionar plenamente.

**Independent Test**: com locais cadastrados para três obras distantes entre si, para a Sede e
para uma obra em Itajaí, abrir uma semana com dias que caem em cada estado. Verificar o estado
de cada dia, o indicador na grade, o filtro e o selo "GPS aqui". Comparar com a semana antes da
mudança: nenhuma sugestão, pendência ou contador pode ter mudado.

**Acceptance Scenarios**:

1. **Given** um dia sugerido como obra 5841, com batidas pelo app dentro do local da 5841,
   **When** a semana é aberta, **Then** a fonte Localização aparece como "Confirma".
2. **Given** um dia sugerido como Sede (ponto sem etiqueta), com batidas pelo app dentro do
   local da obra 5839, **When** a semana é aberta, **Then** a fonte aparece como "Diverge".
   A célula ganha o indicador. No painel, a opção "5839" recebe o selo "GPS aqui".
3. **Given** um dia com batidas dentro da região compartilhada de Itajaí (Sede e obras
   locais), **When** a semana é aberta, **Then** a fonte aparece como "Ambíguo" e lista os
   locais candidatos, sem selo "GPS aqui" exclusivo.
4. **Given** um dia cujas únicas batidas com coordenada vieram pelo WhatsApp, **When** a
   semana é aberta, **Then** a fonte não aparece como "Confirma" nem "Diverge". As batidas
   ficam listadas com o aviso de confiança baixa.
5. **Given** o filtro "GPS diverge" ativo, **When** a semana é exibida, **Then** só aparecem
   os colaboradores com pelo menos um dia "Diverge". O filtro combina com a busca e com os
   filtros existentes.
6. **Given** um dia "Diverge", **When** o responsável confirma a semana sem alterar o dia,
   **Then** a confirmação é aceita normalmente, porque a localização não bloqueia nada (D2).

---

### User Story 3 - Ter o local de cada obra a partir do orçamento, confirmado pelo responsável (Priority: P2)

O responsável pela conferência tem uma lista **Locais das obras**. Cada projeto mostra um ou
mais locais de referência, com origem, endereço, raio, confiança e situação (sugerido ou
confirmado). As origens possíveis são:

- **Orçamento**: destino do Precifica;
- **Cadastro**: local digitado no projeto;
- **Observado pelo GPS**;
- **Manual**.

Projetos com orçamento no Precifica recebem automaticamente um local sugerido por destino do
orçamento. Projetos antigos, sem orçamento no Precifica, recebem um local sugerido a partir do
local do cadastro, normalmente com precisão de cidade. A Sede recebe o local a partir do
endereço da Sede configurado no Precifica. O responsável confirma, ajusta (colando uma
coordenada ou um link de mapa), acrescenta ou remove locais.

**Why this priority**: sem locais não há distância nem estado. Usar o orçamento evita esperar
semanas de histórico de GPS para cada obra nova.

**Independent Test**: implantar com projetos que tenham orçamento no Precifica (com e sem
coordenada gravada), projetos legados só com o local do cadastro, e a Sede. Verificar o
seguinte:

- cada um recebe local sugerido com a origem e a confiança corretas;
- o responsável consegue confirmar, ajustar, acrescentar e remover locais;
- cada alteração registra quem fez e quando;
- usuários sem o papel não acessam a lista.

**Acceptance Scenarios**:

1. **Given** um projeto cuja proposta selecionada tem dois destinos com coordenada,
   **When** os locais são preparados, **Then** o projeto passa a ter dois locais sugeridos,
   de origem "Orçamento", com o endereço encontrado e a confiança de cada um.
2. **Given** um projeto cuja proposta tem um destino só com o texto do endereço, **When** os
   locais são preparados, **Then** o filtroAPP pede a localização desse endereço ao
   Precifica e grava o local sugerido com a confiança devolvida.
3. **Given** um projeto legado sem proposta no Precifica, com local de cadastro
   "Telêmaco Borba - PR", **When** os locais são preparados, **Then** o projeto recebe um
   local sugerido de nível cidade, que só casa batidas pela região.
4. **Given** um local sugerido, **When** o responsável confirma, **Then** o local passa a
   "confirmado", com o nome de quem confirmou e a data.
5. **Given** um responsável ajustando um local com uma coordenada inválida ou vazia, **When**
   ele tenta salvar, **Then** o campo fica marcado em vermelho com a mensagem de erro, e nada é
   gravado.
6. **Given** o Precifica indisponível, **When** os locais são preparados, **Then** os projetos
   afetados ficam sem local sugerido, com um aviso. Nada do restante da conferência é
   bloqueado. A preparação é tentada de novo depois.

---

### User Story 4 - Conciliar o local do orçamento com o local observado pelo GPS (Priority: P3)

O sistema forma, para cada obra, o **local observado**: onde se concentram as batidas com GPS
confiável dos dias em que a etiqueta da batida aponta aquela obra e o RDO ou a conferência
confirmam a mesma obra. Ele avisa o responsável quando:

- o local observado fica longe do local do orçamento (orçamentista escolheu o local errado, ou
  o Google achou a sede do cliente);
- surge uma frente nova da mesma obra (ex.: Araxá + Tapira);
- a obra não tem local nenhum e o GPS já mostra onde ela fica.

O responsável escolhe entre usar o observado, manter o do orçamento, manter os dois (obra com
mais de uma frente) ou ajustar manualmente.

**Why this priority**: protege contra o erro de escolha do local no orçamento, que de outra
forma faria a localização "divergir" em todos os dias daquela obra. Pode vir depois das
histórias 1–3, porque até lá o responsável já vê distância e cidade e percebe o erro.

**Independent Test**: preparar uma obra cujo local do orçamento está a 40 km das batidas
etiquetadas e confirmadas da obra. Verificar o seguinte:

- após o mínimo de amostras, aparece o aviso de conciliação com os dois pontos, a distância
  entre eles e o tamanho da amostra;
- cada uma das quatro escolhas produz o resultado esperado;
- o aviso não reaparece para a mesma situação já resolvida.

**Acceptance Scenarios**:

1. **Given** uma obra com local do orçamento confirmado, cujo local observado tem amostra
   suficiente e fica a mais de 3 km do local do orçamento, **When** o local observado é
   atualizado, **Then** a obra aparece com "Conciliação pendente" na lista de locais e no
   contador da conferência.
2. **Given** uma conciliação pendente, **When** o responsável escolhe "usar o observado",
   **Then** o local do orçamento deixa de valer para a obra, e o observado passa a
   "confirmado", com registro de quem decidiu.
3. **Given** uma conciliação pendente, **When** o responsável escolhe "manter os dois",
   **Then** a obra passa a ter os dois locais confirmados.
4. **Given** uma conciliação resolvida com "manter o do orçamento", **When** o local
   observado volta a ser recalculado sem se mover significativamente, **Then** nenhum aviso
   novo é gerado.
5. **Given** uma obra sem nenhum local, com local observado de amostra suficiente, **When**
   o local observado é atualizado, **Then** o observado é proposto como local sugerido para
   confirmação.
6. **Given** um projeto legado com local de região ("Telêmaco Borba - PR", raio de 30 km) e
   local observado a 6 km do centro da cidade, **When** o local observado é atualizado,
   **Then** a obra aparece com "Refinar local" (e não com divergência), com "usar o observado"
   como opção recomendada.

---

### User Story 5 - Orçamentista registra e confere o local da obra no Precifica (Priority: P3)

No levantamento de custos do Precifica, o orçamentista escolhe o endereço da obra na lista de
sugestões ou calcula a distância. Nesse momento, o Precifica passa a gravar no destino a
coordenada, o identificador do local, o endereço encontrado e a confiança do Google. Ele
mostra ao orçamentista onde o endereço foi localizado, com um link para ver no mapa, para que
um local errado seja percebido na hora.

**Why this priority**: melhora a qualidade do local na origem e reduz conciliações futuras.
O filtroAPP funciona sem isso (User Story 3 usa a localização sob demanda), então pode ser
entregue em paralelo.

**Independent Test**: no Precifica, criar um levantamento e testar três casos: um destino
escolhido da lista, um destino digitado e calculado, e um destino com distância digitada à mão.
Verificar o seguinte:

- os dois primeiros gravam coordenada, identificador, endereço encontrado e confiança, e
  mostram o link de mapa;
- o terceiro não grava coordenada;
- editar o texto do endereço descarta a coordenada anterior;
- propostas finalizadas antes da mudança permanecem idênticas.

**Acceptance Scenarios**:

1. **Given** um orçamentista escolhendo "Rodovia X, km 10 - Araxá - MG" na lista de
   sugestões, **When** ele calcula a distância, **Then** o destino grava a coordenada, o
   identificador do local, o endereço encontrado e a confiança "exata", e a tela mostra o
   endereço encontrado com link de mapa.
2. **Given** um endereço que o Google só reconhece como cidade, **When** a distância é
   calculada, **Then** o destino grava a coordenada com confiança "região", e a tela mantém o
   aviso de que só a cidade foi encontrada.
3. **Given** um destino com coordenada gravada, **When** o orçamentista altera o texto do
   endereço, **Then** a coordenada anterior é descartada até um novo cálculo ou escolha.
4. **Given** uma proposta finalizada antes desta mudança, **When** ela é aberta ou enviada ao
   filtroAPP, **Then** seu conteúdo permanece idêntico ao anterior.
5. **Given** uma proposta finalizada depois da mudança, **When** ela chega ao filtroAPP,
   **Then** cada destino com coordenada traz a coordenada, a confiança e o endereço
   encontrado. Receptores que ainda não conhecem esses campos continuam funcionando.

### Edge Cases

- **Obra com mais de uma frente** (Araxá e Tapira, a 31 km): a obra tem vários locais, e
  batidas em qualquer um deles contam como a mesma obra.
- **Locais sobrepostos de obras diferentes ou da Sede**: a área coberta por mais de um deles é
  região compartilhada. Batida dentro dessa área gera "Ambíguo", com os candidatos listados.
  Batida na parte do local que não se sobrepõe a nenhum outro continua exclusiva daquele local.
- **Colaborador em duas obras no mesmo dia**: a fonte avalia as batidas contra todos os
  projetos da alocação do dia. Confirma se alguma batida cai em qualquer um deles e lista onde
  caiu cada batida.
- **Dia em viagem**: a fonte mostra a cidade da primeira e da última batida (origem e destino
  aparentes). Só fica "Confirma" se alguma batida cair no local de destino. Caso contrário,
  fica "Inconclusivo", nunca "Diverge".
- **Batida em alto-mar ou offshore**: aparece como "fora de locais conhecidos". Projetos
  offshore não exigem local, e sem local o estado é "Inconclusivo".
- **Folga, férias ou ausência com batida**: a localização é listada normalmente. O alerta
  continua vindo da fonte Ponto Mais, como hoje.
- **Batida sem GPS (`0.0,0.0`) ou com precisão acima de 1 km**: é listada com o aviso
  correspondente e não conta como evidência.
- **Batida pelo app offline**: conta como evidência, com o aviso "registrada offline".
- **Batida ajustada ou removida no Ponto Mais depois de sincronizada**: a próxima
  sincronização do período substitui as batidas daquele colaborador e dia, sem duplicar nem
  manter batida que deixou de existir.
- **Colaborador do Ponto Mais ainda sem vínculo com o cadastro**: as batidas ficam guardadas
  pelo identificador externo e aparecem quando o vínculo é feito.
- **Falha da sincronização**: as batidas já guardadas permanecem. O horário e o custo do ponto
  seguem o comportamento atual.
- **Local alterado depois de a semana ser fechada**: a evidência de localização é recalculada
  na leitura. Decisões gravadas, fechamento, exportações e relatórios não mudam.
- **Coordenada vencida (mais de 90 dias)**: a batida passa a mostrar só cidade, local
  correspondente e distância, sem link de mapa, exceto quando o colaborador estiver em exceção
  de retenção.
- **Projeto sem orçamento e com local do cadastro vazio**: fica sem local sugerido, com estado
  "Inconclusivo" e convite para cadastrar.
- **Endereço do orçamento que o Google não encontra**: o local fica sem sugestão, com o motivo
  visível na lista de locais.

## Requirements *(mandatory)*

### Functional Requirements

#### Coleta das batidas

- **FR-001**: A sincronização com o Ponto Mais MUST passar a obter, para cada batida do
  período sincronizado:
  - tipo da batida (1ª entrada, 1ª saída…), data e hora;
  - coordenada final e coordenada original;
  - precisão;
  - origem (app, app offline, WhatsApp, ajuste de ponto);
  - endereço aproximado detectado;
  - endereço digitado pelo colaborador.
- **FR-002**: O sistema MUST guardar essas batidas associadas ao colaborador do Ponto Mais e,
  quando houver vínculo, ao colaborador do cadastro.
- **FR-003**: O sistema MUST tratar a coordenada `0.0,0.0` como "sem GPS" e a batida por ajuste
  de ponto como "sem localização". A batida com precisão acima de 1 km MUST ser marcada como
  imprecisa.
- **FR-004**: Guardar ou alterar batidas MUST NOT alterar as horas, o custo, as etiquetas, as
  pendências nem a deduplicação dos imports do ponto. Uma sincronização sem mudança de horas
  continua sendo reconhecida como repetida, mesmo que a localização tenha mudado.
- **FR-005**: Sincronizar de novo um período MUST substituir as batidas guardadas daquele
  período de forma idempotente: sem duplicar e sem manter batida que deixou de existir no Ponto
  Mais.
- **FR-006**: Depois da implantação, o sistema MUST preencher automaticamente, uma única vez e
  sem intervenção do operador, as batidas desde 25/11/2026, mesmo que fiquem fora da janela
  habitual da sincronização diária. Um script de contingência, idempotente e com dry-run, MUST
  permitir repetir esse preenchimento manualmente.

#### Privacidade, acesso e retenção

- **FR-007**: A coordenada (final e original), o endereço detectado (que tem rua e número) e o
  endereço digitado de cada batida MUST ser eliminados 90 dias após a data da batida. Depois
  disso o sistema mantém apenas a cidade, o local ou obra correspondente, a distância e a origem.
  Colaboradores sob exceção de retenção MUST ser preservados. Esse resumo derivado segue o ciclo
  do colaborador: MUST ser apagado quando o colaborador for anonimizado pela retenção de cadastro
  (5 anos).
- **FR-008**: A localização das batidas e a lista de locais das obras MUST ser acessíveis
  apenas a usuários com o papel da conferência de alocação e a administradores, tanto na tela
  quanto nos dados entregues pelo servidor.
- **FR-009**: A localização das batidas MUST NOT aparecer em exportações CSV/XLSX, na API de
  integrações, no relatório mensal de alocação nem no cálculo automático de custo e alocação.

#### Precifica

- **FR-010**: Ao escolher o endereço de um destino na lista de sugestões ou ao calcular a
  distância, o Precifica MUST gravar no destino a coordenada, o identificador do local, o
  endereço encontrado e a confiança (exata, parcial ou região).
- **FR-011**: O Precifica MUST mostrar ao orçamentista o endereço encontrado, a confiança e um
  link para ver o ponto no mapa. Ao alterar o texto do endereço, a coordenada anterior MUST ser
  descartada.
- **FR-012**: Propostas finalizadas antes da mudança MUST permanecer inalteradas. Propostas
  finalizadas depois MUST entregar ao filtroAPP os novos dados dos destinos, sem quebrar
  receptores que não os conheçam.
- **FR-013**: O Precifica MUST oferecer ao filtroAPP um serviço autenticado de localização de
  endereços:
  - para cada texto recebido, devolve a coordenada, o endereço encontrado e a confiança;
  - também informa a localização do endereço da Sede configurado;
  - consome a mesma cota diária do cálculo de distância e usa um cache por endereço
    equivalente ao dele.
  Falha ou cota esgotada MUST resultar em resposta sem coordenada, com motivo, nunca em erro
  que bloqueie o filtroAPP.

#### Locais das obras

- **FR-014**: Cada projeto MUST poder ter um ou mais locais de referência. Cada local tem:
  - origem (Orçamento, Cadastro, Observado pelo GPS, Manual);
  - centro e raio;
  - confiança (precisa ou de região);
  - endereço de referência;
  - situação (sugerido ou confirmado);
  - autor e data da última decisão.
  A Sede MUST ter local próprio, com a mesma estrutura.
- **FR-015**: O sistema MUST preparar locais sugeridos automaticamente, sem duplicar locais
  já existentes da mesma origem:
  - **projeto com proposta selecionada no Precifica**: um local por destino com coordenada;
    destino só com texto é localizado pelo serviço da FR-013;
  - **projeto sem proposta**: o local do cadastro e os locais adicionais de trabalho são
    localizados pelo mesmo serviço;
  - **Sede**: o endereço configurado no Precifica.

  Para proteger a cota do Google, que é compartilhada com os orçamentistas:
  - cada preparação MUST pedir no máximo 25 endereços ao Precifica;
  - um endereço que não foi localizado MUST ser consultado de novo só depois de 7 dias.
- **FR-016**: Raio padrão por confiança:
  - local preciso: 2 km;
  - local de região (só cidade encontrada): 30 km, e só gera correspondência por região.
  O responsável MUST poder ajustar o raio de cada local.
- **FR-017**: O responsável MUST poder, na lista de locais:
  - confirmar um local sugerido;
  - ajustar centro e raio, informando a coordenada ou colando um link de mapa;
  - acrescentar e remover locais.
  Toda alteração MUST registrar autor e data.
- **FR-018**: A área coberta ao mesmo tempo por locais de projetos diferentes (ou de um projeto
  e da Sede) MUST ser tratada como região compartilhada. A avaliação é feita ponto a ponto: uma
  batida dentro dessa área não pertence com exclusividade a nenhum deles. Distâncias e
  contenção são medidas a partir do centro de cada local.
- **FR-019**: Locais ainda não confirmados MUST ser usados no cálculo de distância e estado,
  mas o painel MUST indicar "local ainda não confirmado".

#### Conciliação com o GPS

- **FR-020**: O sistema MUST calcular, para cada obra, o local observado:
  - **amostra**: batidas com GPS confiável dos dias em que a etiqueta da batida resolve para a
    obra e o RDO ou a conferência confirmam a mesma obra;
  - **mínimo**: 5 batidas em pelo menos 2 dias diferentes;
  - concentrações a mais de 10 km uma da outra MUST formar locais observados distintos.
- **FR-021**: O sistema MUST abrir uma conciliação pendente em três casos:
  - **Divergência**: o local observado fica a mais de 3 km de todos os locais precisos e fora
    do raio de todos os locais de região da obra (confirmados ou sugeridos);
  - **Refinamento**: o local observado fica dentro do raio de um local de região (só cidade) e
    a obra não tem local preciso a até 3 km. É apresentado como "refinar local", e não como
    divergência, com "usar o observado" como opção recomendada;
  - **Sem local**: a obra não tem local e já tem local observado.
  A conciliação mostra os pontos, a distância entre eles, a amostra e as opções: usar o
  observado, manter o existente, manter os dois ou ajustar manualmente.
- **FR-022**: Uma conciliação resolvida MUST NOT reabrir enquanto o local observado não se
  deslocar mais de 3 km em relação à situação da decisão.
- **FR-023**: O número de conciliações pendentes MUST aparecer para o responsável na
  conferência e na lista de locais.

#### Fonte "Localização" na conferência

- **FR-024**: O painel do dia MUST exibir a fonte Localização, listando as batidas em ordem
  cronológica. Cada batida mostra:
  - tipo e hora;
  - cidade ou endereço aproximado;
  - origem;
  - distância até o local mais próximo da alocação sugerida ou escolhida, ou até o local
    conhecido mais próximo quando não houver;
  - avisos;
  - link para ver no mapa, enquanto a coordenada existir.
  A dica atual "Horário de entrada e saída não fica guardado no app" MUST ser revista, porque
  os horários das batidas passam a ser exibidos.
- **FR-025**: São evidência confiável apenas as batidas com coordenada, origem app ou app
  offline e precisão de até 1 km. A batida do app offline sem precisão informada também conta.
  Batidas pelo WhatsApp, sem GPS, imprecisas ou com endereço digitado MUST ser listadas, mas
  MUST NOT sozinhas produzir "Confirma" nem "Diverge".
- **FR-026**: O estado da fonte MUST ser calculado nesta ordem; vale o primeiro que se
  aplica. "Donos" de uma batida são os projetos (e/ou a Sede) cujos locais a contêm, e as
  distâncias são medidas a partir do centro de cada local.
  1. **Não disponível**: dia anterior a 25/11/2026.
  2. **Sem GPS**: nenhuma batida confiável no dia.
  3. **Confirma**: alguma batida confiável tem como donos apenas projetos (ou a Sede) da
     alocação sugerida ou escolhida.
  4. **Ambíguo**: alguma batida confiável tem entre os donos a alocação e também outro projeto
     ou a Sede (região compartilhada).
  5. **Inconclusivo (viagem)**: em dia de viagem, qualquer situação que não seja "Confirma"
     no local de destino.
  6. **Diverge**: alguma batida confiável tem como donos só outros projetos ou a Sede; ou a
     alocação tem local e todas as batidas confiáveis estão a mais de 30 km do centro de todos
     os locais dela.
  7. **Inconclusivo**: demais casos, como alocação sem local ou batidas fora do raio a menos
     de 30 km.
- **FR-027**: No painel do dia, cada opção de alocação cujo local contém batidas confiáveis do
  dia, de forma exclusiva (fora de região compartilhada), MUST receber o selo "GPS aqui".
- **FR-028**: A grade semanal e a visão do mês MUST exibir, em cada célula, o indicador da
  fonte Localização junto aos indicadores existentes, destacando "Diverge". MUST oferecer o
  filtro "GPS diverge", combinável com a busca e os filtros existentes, persistido como os
  demais filtros da conferência.
- **FR-029**: Conforme D2, a fonte Localização MUST NOT alterar nenhum dos itens abaixo, e um
  teste MUST comprovar que nenhum deles muda com e sem dados de localização:
  - a sugestão automática;
  - os motivos e o estado de pendência;
  - os contadores do resumo;
  - a possibilidade de confirmar a linha ou fechar a semana;
  - o aviso de fontes alteradas após a conferência;
  - a exportação pela API;
  - o relatório mensal.
- **FR-030**: Usuários com o papel da conferência MUST ver, nos 10 dias seguintes à
  implantação, o aviso de novidade e o tutorial guiado da fonte Localização, do indicador, do
  filtro e da lista de locais.

### Visual/UI Contract *(mandatory if feature touches frontend)*

| Surface | Existing reference inspected | Components/classes to use | Form/dropdown pattern | Reorder drag/drop pattern | Navigation persistence | Novelty/tutorial contract | Responsive/overflow contract |
|---------|------------------------------|---------------------------|-----------------------|---------------------------|------------------------|---------------------------|------------------------------|
| Conferência › painel do dia: fonte "Localização" | `frontend/src/pages/efetivo/components/AllocationReviewDayPanel.tsx` (`SourceLine` das fontes Ponto Mais/RDO/Efetivo, dica `allocation-review-panel__hint`) | `SourceLine` existente, `Badge` e `Alert` do kit `components/ui/ds`, tokens de `variables.css`; selo "GPS aqui" como `Badge` nas opções de escolha | N/A (somente leitura; nenhuma entrada nova no formulário do dia) | N/A | Painel continua aberto pelo estado atual da conferência; sem nova navegação | Novidade de 10 dias + tutorial guiado apontando a fonte Localização (padrão `utils/allocationReviewNovelty.ts`) | Lista de batidas empilhada; endereço longo quebra linha ou recebe ellipsis com texto completo acessível; link de mapa como ação de linha sem estourar a largura do modal |
| Conferência › grade semanal e visão do mês | `AllocationReviewBoard.tsx` (`SourceDots`, `SHOW_OPTIONS`, `filterRows` em `allocationReviewPresentation.ts`), `AllocationReviewMonthView.tsx`, `AllocationReviewBoard.css` | 4º ponto em `allocation-review-cell__dots` com estados próprios; filtro "GPS diverge" no mesmo controle dos filtros atuais | Filtro segue o controle segmentado atual | N/A | Filtro persistido como `show`/busca da conferência (estado vindo da página, refletido em URL) | Incluído no tutorial da linha acima | Indicador não aumenta a largura da célula; filtro com rótulo longo quebra dentro do controle em telas estreitas |
| Efetivo › Conferência › visão "Locais" (`?visao=locais`): "Locais das obras" e conciliação | `AllocationReviewShared.tsx` (`AllocationReviewViewToggle`), `AllocationReviewBoard.tsx` (cabeçalho e notas da conferência), modais do kit. Decisão de implementação (30/11/2026): fica na Conferência, e não em Administração, porque quem só confere alocação não tem acesso à Administração (D3) | `Card`, `Badge`, `EmptyState`, `Skeleton`, `Modal`, `Button`, `ConfirmDialog` do kit; lista de linhas no padrão `efetivo-admin-role-list` | Formulário de ajuste com react-hook-form + Zod; campos inválidos com `.field-group.field-invalid`, `aria-invalid` e `.field-error` | N/A | Visão persistida em `?visao=locais`; filtro "Conciliação pendente" em `?locais=pendentes` | Incluído na campanha de 10 dias da conferência (passo final do tutorial) | Linhas viram cards empilhados em mobile; coordenadas e endereços quebram linha; ações em linha própria em telas estreitas |
| Precifica › levantamento › Mobilização e desmobilização: destinos | `../comercialAPP/frontend/src/pages/comercial/custos/sections/LogisticaSection.tsx`, `DistanciaDoDestino.tsx`, `components/EnderecoField.tsx` | Componentes e classes do próprio Precifica (`com-*`), seguindo o padrão visual daquele aplicativo | Campo de endereço existente (`EnderecoInput`); nenhum campo obrigatório novo | N/A | N/A (mesma seção) | N/A: mudança discreta em campo existente; o aviso de endereço encontrado já faz parte do fluxo | Endereço encontrado e link de mapa quebram linha dentro da célula larga, sem aumentar a tabela além do contêiner rolável existente |

### Key Entities *(include if feature involves data)*

- **Batida com localização**: uma batida do Ponto Mais. Guarda o colaborador (externo e, quando
  houver, do cadastro), a data, a hora, o tipo, a origem, as coordenadas final e original, a
  precisão, o endereço detectado, o endereço digitado e o momento da sincronização. Após 90 dias,
  mantém só o derivado: cidade, local correspondente, distância, origem, tipo e hora.
- **Local de referência**: um ponto com raio que representa onde fica uma obra (ou a Sede).
  Guarda o projeto (ou a marcação de Sede), a origem, o centro, o raio, a confiança, o endereço
  de referência, a situação (sugerido ou confirmado), o vínculo com o destino do orçamento quando
  vier do Precifica, e o autor e a data da última decisão. Um projeto pode ter vários.
- **Local observado**: a concentração de batidas confiáveis de uma obra, recalculada a partir das
  batidas e das confirmações. Guarda o centro, a dispersão, o tamanho da amostra (batidas e dias)
  e o período coberto.
- **Conciliação de local**: o registro de que um local observado diverge dos locais da obra,
  refina um local de região ou é o único local conhecido da obra. Guarda o tipo (divergência,
  refinamento ou sem local), os pontos envolvidos, a distância, a amostra, a situação (pendente
  ou resolvida), a decisão tomada, o autor e a data.
- **Destino do orçamento (Precifica)**: o destino já existente no levantamento de custos, que
  passa a carregar a coordenada, o identificador do local, o endereço encontrado e a confiança.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Depois de confirmados os locais, pelo menos 90% dos dias com batida confiável em
  obras fora da região da Sede recebem estado "Confirma" ou "Diverge", e não "Inconclusivo" nem
  "Ambíguo".
- **SC-002**: Em pelo menos 70% dos dias com divergência entre etiqueta e RDO em obras fora da
  região da Sede, a fonte Localização aponta exatamente uma das opções com o selo "GPS aqui".
- **SC-003**: A comparação dos mesmos dados com e sem localização mostra 0 diferenças em:
  sugestões, pendências, contadores, horas e custo do ponto, exportação pela API e relatório
  mensal.
- **SC-004**: Locais sugeridos são criados para todos os projetos ativos:
  - com proposta no Precifica: até o fim do primeiro dia após a implantação;
  - legados com local de cadastro preenchido: pelo menos com precisão de cidade.
- **SC-005**: Nenhuma coordenada, endereço detectado ou endereço digitado com mais de 90 dias
  permanece disponível, exceto sob exceção de retenção, verificado no máximo 24 horas após o
  vencimento.
- **SC-006**: Nenhuma exportação, relatório ou resposta da API de integrações contém dados de
  localização das batidas, verificado por teste automatizado.
- **SC-007**: No Precifica, 100% dos destinos cujo endereço foi escolhido na lista ou cuja
  distância foi calculada depois da implantação têm coordenada gravada e link de mapa visível.
- **SC-008**: Uma divergência de mais de 3 km entre o local do orçamento e o local observado gera
  conciliação pendente até a sincronização seguinte àquela em que a amostra mínima é atingida.

## Assumptions

- O Ponto Mais mantém o histórico das batidas. As colunas de localização são devolvidas para
  qualquer período desde 25/11/2026, como observado nas consultas de 27/11/2026.
- A sincronização diária continua cobrindo os últimos 30 dias. O preenchimento inicial automático
  da FR-006 cobre o período anterior a essa janela, em lotes de até 31 dias.
- O Google Maps do Precifica está em modo real na produção (confirmado pelo mantenedor em
  30/11/2026). A cota diária já configurada basta para as poucas dezenas de projetos ativos.
- Os limiares iniciais vêm do teste com dados reais e podem ser ajustados depois de cerca de duas
  semanas de uso, sem mudar o comportamento descrito:
  - raio de 2 km para local preciso e 30 km para região;
  - 3 km para conciliação;
  - 10 km para separar frentes;
  - 1 km de precisão máxima;
  - amostra mínima de 5 batidas em 2 dias;
  - janela de 60 dias de batidas para o local observado;
  - limite de 25 endereços por preparação e nova tentativa após 7 dias.
  Um relatório de calibração, somente leitura, fornece os números para esse ajuste e para medir
  SC-001 e SC-002.
- A forma como o bot do WhatsApp do Ponto Mais coleta a localização não é conhecida. Por isso
  ela é tratada como de confiança baixa.
- O link "ver no mapa" abre o mapa externo em nova aba. A coordenada só é enviada ao provedor
  do mapa quando o usuário clica.
- O texto da etiqueta do ponto e o resolvedor de etiquetas para projeto continuam sendo os
  atuais. O local observado reaproveita essa resolução.
- O Precifica é implantado antes do filtroAPP. Enquanto o serviço de localização da FR-013 não
  existir, a User Story 1 funciona e os locais ficam sem sugestão automática.
- Comunicação aos colaboradores sobre o uso da localização: responsabilidade do DP (D4). Os
  pedidos de acesso do titular (LGPD) sobre batidas seguem o mesmo caminho do restante do ponto:
  o DP atende manualmente. A exportação "Meus dados" do app não inclui dados de ponto hoje e
  continua sem incluir.
- **Fora de escopo nesta entrega**:
  - a localização gerar pendência ou mudar a sugestão automática (fase futura, após D2 ser
    revisto);
  - uso da localização no cálculo de custo;
  - exibição de mapa embutido com todas as batidas;
  - cadastro de cercas virtuais no próprio Ponto Mais;
  - geocodificação feita diretamente pelo filtroAPP, sem passar pelo Precifica.
