# Feature Specification: Simulador de transporte para mobilização

**Feature Branch**: `feat/simulador-transporte`

**Created**: 2026-12-17

**Status**: Implementada — falta validar a busca de passagens com a chave real da OpenAI

**Input**: "No Efetivo, criar um módulo de simulação de gastos com transporte para mobilização de colaboradores: escolher
os colaboradores (com cargo), informar origem e destino com o mapa do Google, buscar passagens de ônibus e avião e usar o
valor-hora de cada um para calcular o custo total da viagem."

## Problema

A passagem de ônibus quase sempre é mais barata, mas a viagem é longa e a empresa paga as horas. Somadas, a viagem de
ônibus pode sair mais cara que a de avião. Hoje essa conta não é feita, ou é feita à mão.

## User Scenarios & Testing *(mandatory)*

### US1 — Comparar ônibus e avião para uma equipe (P1)

1. **Dado** origem, destino, data e equipe, **quando** busco as passagens, **então** vejo até 3 opções por modal, o custo
   total de cada um e qual sai mais barato, com a diferença em reais.
2. **Dado** o resultado, **então** vejo o custo por colaborador: com valores-hora diferentes, o modal mais barato pode
   mudar de uma pessoa para outra.
3. **Dado** que a opção mais barata é a mais demorada, **então** a tela já escolhe a de menor custo total, e posso trocar.

### US2 — Ajustar ou preencher à mão (P1)

1. **Dado** uma opção encontrada, **quando** mudo passagem, tempo, traslado, espera ou custo de traslado, **então** o total
   é recalculado na hora.
2. **Dado** que a busca falhou, não achou nada ou está desligada, **então** preencho os valores e comparo do mesmo jeito.

### US3 — Saber quando não confiar (P1)

1. Toda opção mostra a fonte com link e se o preço é da data pedida ou só de referência.
2. Colaborador cujo cargo não tem parâmetros de custo deixa a comparação **incompleta**; nunca conta como hora grátis.
3. Endereço que o Google só localizou pela cidade gera aviso.

### Edge Cases

- Cidade sem aeroporto ou rodoviária: usa o terminal mais próximo; o traslado até ele entra no tempo.
- Sem rota rodoviária até o terminal: o tempo de traslado fica em branco, com aviso.
- Só um modal com valores: cada colaborador fica com a melhor opção dele, sem comparação com o outro modal.
- Cidade pequena sem linha direta: a pesquisa monta o trajeto em até 3 trechos (bilhetes em sequência), somando preços
  e tempos; um trecho sem fonte derruba a opção inteira.

## Requirements *(mandatory)*

- **FR-001**: Custo por pessoa = passagem + traslado (por pessoa) + horas porta a porta × valor-hora. Horas porta a
  porta = traslado até o embarque + espera + viagem + traslado até o destino. Todas as opções encontradas (ônibus e
  avião) entram na conta, e cada colaborador fica com a mais barata para ele. O resumo mostra o total da equipe e a
  economia em relação a mandar todos na passagem mais barata.
- **FR-002**: Valor-hora do cenário **viagem** do Custo, pelo cargo vigente na data da viagem, sem hora extra.
- **FR-003**: Espera padrão de 30 min (ônibus) e 2 h (avião), editável.
- **FR-004**: Opção de passagem sem preço, sem duração, sem terminais ou cuja página não foi consultada pela pesquisa é
  descartada.
- **FR-004a**: A pesquisa começa só nos sites onde a empresa compra, por causa da pontuação: ônibus na ClickBus e na
  Quero Passagem; avião na Decolar da Livelo (`livelo.viagens.decolar.com`; páginas de `decolar.com` também valem).
  Nessa etapa, página de outro site é descartada.
- **FR-004b**: Só quando essa etapa volta sem nenhuma opção, a tela pesquisa sozinha em outros sites, como último
  recurso. Opção com algum trecho fora dos sites de compra aparece com a etiqueta "Outro site" e o aviso "Não encontrada
  na Decolar" (ou "na ClickBus nem na Quero Passagem"), lembrando que a compra é feita lá. Ela entra na conta como as
  demais.
- **FR-005**: Permissão adicional própria (`TRANSPORT_SIMULATION`), marcada conta a conta em Gestão de contas, ao lado dos
  papéis do Efetivo. Só conta interna com algum papel do Efetivo pode recebê-la; tirar o papel apaga a permissão. Contas
  ADMIN têm acesso automático. A tela mostra o custo da viagem de cada colaborador, por isso não vem junto com nenhum
  papel.
- **FR-005a**: O valor-hora e o custo das horas só aparecem para ADMIN e o Gestor do Efetivo. Para os demais, o custo é
  calculado no servidor e a resposta vem sem esses valores; o custo total por pessoa continua visível (decisão de
  18/12/2026, ciente de que dele se deduz o valor-hora).
- **FR-006**: Só cidade, UF e data vão para a OpenAI. Os endereços digitados vão para o Google. Nomes, cargos e valores
  não saem do sistema.
- **FR-007**: Nada é gravado: nem endereço, nem equipe, nem resultado.
- **FR-008**: Chaves só no servidor. Limite diário de consultas ao Google e de buscas por usuário; os tokens contam no teto
  geral da OpenAI.

## Fora do escopo

Viagem de volta, carro próprio ou alugado, hotel e alimentação, hora extra em viagem, compra da passagem, histórico de
simulações e ligação com a missão ou o custo do projeto.

## Success Criteria *(mandatory)*

- **SC-001**: Com equipe e endereços em mãos, a comparação sai em menos de 2 minutos.
- **SC-002**: Nenhum preço aparece sem link para a página consultada.
