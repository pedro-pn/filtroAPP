# Feature Specification: Simulador de transporte para mobilização

**Feature Branch**: `feat/simulador-transporte`

**Created**: 2026-12-17

**Status**: Implementada; preço digitado a partir do site de compra e tempo de viagem estimado desde 21/12/2026

**Input**: "No Efetivo, criar um módulo de simulação de gastos com transporte para mobilização de colaboradores: escolher
os colaboradores (com cargo), informar origem e destino com o mapa do Google, buscar passagens de ônibus e avião e usar o
valor-hora de cada um para calcular o custo total da viagem."

## Problema

A passagem de ônibus quase sempre é mais barata, mas a viagem é longa e a empresa paga as horas. Somadas, a viagem de
ônibus pode sair mais cara que a de avião. Hoje essa conta não é feita, ou é feita à mão.

## User Scenarios & Testing *(mandatory)*

### US1 — Comparar ônibus e avião para uma equipe (P1)

1. **Dado** origem, destino, data e equipe, **quando** busco as passagens, **então** vejo até 3 trajetos por modal, cada um
   com o link que abre a busca no site de compra já na data da viagem.
2. **Dado** que digitei o preço que vi no site (o tempo já vem estimado), **então** vejo o custo total e qual opção sai mais barata, com a
   diferença em reais.
3. **Dado** o resultado, **então** vejo o custo por colaborador: com valores-hora diferentes, o modal mais barato pode
   mudar de uma pessoa para outra.
4. **Dado** que a passagem mais barata é a mais demorada, **então** a tela já escolhe a de menor custo total.

### US2 — Ajustar ou preencher à mão (P1)

1. **Dado** um trajeto encontrado, **quando** informo ou mudo passagem, tempo, traslado, espera ou custo de traslado, **então** o total
   é recalculado na hora.
2. **Dado** que a busca falhou, não achou nada ou está desligada, **então** preencho os valores e comparo do mesmo jeito.

### US3 — Saber quando não confiar (P1)

1. Nenhum preço vem da pesquisa. Trajeto sem preço ou sem tempo fica fora da conta, com a etiqueta do que falta ("Falta
   preço"), e a tela diz quantas opções entraram na comparação. O campo do tempo diz de onde veio a estimativa.
2. Colaborador cujo cargo não tem parâmetros de custo deixa a comparação **incompleta**; nunca conta como hora grátis.
3. Endereço que o Google só localizou pela cidade gera aviso.

### Edge Cases

- Cidade sem aeroporto ou rodoviária: usa o terminal mais próximo; o traslado até ele entra no tempo.
- Sem rota rodoviária até o terminal: o tempo de traslado fica em branco, com aviso.
- Só um modal com valores: cada colaborador fica com a melhor opção dele, sem comparação com o outro modal.
- Cidade pequena sem linha direta: a pesquisa monta o trajeto em até 3 trechos (bilhetes em sequência), cada um com o
  próprio link; quem simula digita a soma dos preços. Um trecho sem fonte derruba a opção inteira.
- Equipe com mais de 8 pessoas: a Livelo busca até 8 passageiros por vez, e a tela avisa.
- Aeroporto sem voo na data: a Livelo mostra voos de outro aeroporto próximo; a tela lembra de ajustar o traslado.

## Requirements *(mandatory)*

- **FR-001**: Custo por pessoa = passagem + traslado (por pessoa) + horas porta a porta × valor-hora. Horas porta a
  porta = traslado até o embarque + espera + viagem + traslado até o destino. Todas as opções com preço e tempo (ônibus
  e avião) entram na conta, e cada colaborador fica com a mais barata para ele. O resumo mostra o total da equipe e a
  economia em relação a mandar todos na passagem mais barata.
- **FR-002**: Valor-hora do cenário **viagem** do Custo, pelo cargo vigente na data da viagem, sem hora extra.
- **FR-003**: Espera padrão de 30 min (ônibus) e 2 h (avião), editável.
- **FR-004**: A pesquisa informa só o trajeto (terminais e trechos). Trajeto sem terminais ou cuja página não foi
  consultada pela pesquisa é descartado.
- **FR-004c** (21/12/2026): O preço é o que a pessoa digita depois de ver no site, na data. A pesquisa nunca mostra nem
  calcula com preço: ela só enxerga o "a partir de" das páginas de divulgação, de outra data, que chegou a um quarto do
  preço real. Trocar a data ou os endereços apaga os valores digitados.
- **FR-004e** (21/12/2026): O tempo de viagem vem preenchido com uma estimativa, que entra na conta e pode ser trocada.
  Nunca vem da IA:
  - Ônibus: horários das linhas no Google Maps, do embarque ao desembarque, com a espera nas baldeações. Entre as viagens
    com menos ônibus, vale a de duração do meio. Sem linha cadastrada, tempo de carro mais 40%.
  - Avião: duração do voo direto registrado na ANAC ou, sem ele, a conexão mais curta com 2 h de espera.
  - Trajeto em trechos soma a espera de cada troca de bilhete: 1 h no ônibus, 2 h no avião. Sem estimativa em algum trecho, o campo fica em branco.
- **FR-004d** (21/12/2026): O link de cada trecho abre a busca no site onde a empresa compra, com origem, destino e data.
  No avião, `livelo.viagens.decolar.com`, também com o número de pessoas da equipe selecionada; no ônibus, ClickBus e Quero
  Passagem (que vendem por poltrona, sem número de pessoas na busca).
- **FR-004a**: A pesquisa começa só nos sites onde a empresa compra, por causa da pontuação: ônibus na ClickBus e na
  Quero Passagem; avião na Decolar da Livelo (`livelo.viagens.decolar.com`; páginas de `decolar.com` também valem).
  Nessa etapa, página de outro site é descartada.
- **FR-004b**: Só quando essa etapa volta sem nenhuma opção, a tela pesquisa sozinha em outros sites, como último
  recurso. Trajeto com algum trecho fora dos sites de compra aparece com a etiqueta "Outro site" e o aviso "Não
  encontrada na Decolar" (ou "na ClickBus nem na Quero Passagem"). O link de preço continua sendo o do site de compra.
- **FR-005**: Permissão adicional própria (`TRANSPORT_SIMULATION`), marcada conta a conta em Gestão de contas, ao lado dos
  papéis do Efetivo. Só conta interna com algum papel do Efetivo pode recebê-la; tirar o papel apaga a permissão. Contas
  ADMIN têm acesso automático. A tela mostra o custo da viagem de cada colaborador, por isso não vem junto com nenhum
  papel.
- **FR-005a**: O valor-hora e o custo das horas só aparecem para ADMIN e o Gestor do Efetivo. Para os demais, o custo é
  calculado no servidor e a resposta vem sem esses valores; o custo total por pessoa continua visível (decisão de
  18/12/2026, ciente de que dele se deduz o valor-hora).
- **FR-006**: Só cidade e UF vão para a OpenAI. Os endereços digitados vão para o Google. Nomes, cargos e valores
  não saem do sistema.
- **FR-007**: Nada é gravado: nem endereço, nem equipe, nem resultado.
- **FR-008**: Chaves só no servidor. Limite diário de consultas ao Google e de buscas por usuário; os tokens contam no teto
  geral da OpenAI.

## Fora do escopo

Viagem de volta, carro próprio ou alugado, hotel e alimentação, hora extra em viagem, compra da passagem, histórico de
simulações e ligação com a missão ou o custo do projeto.

## Success Criteria *(mandatory)*

- **SC-001**: Com equipe e endereços em mãos, a comparação sai em menos de 2 minutos.
- **SC-002**: Nenhum preço que não tenha sido digitado aparece na tela ou entra na conta.
