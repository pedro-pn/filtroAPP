# Evidência de UI: Localização das batidas na Conferência de alocação

**Feature**: [spec.md](../spec.md) · **Constitution**: Princípios II e VI

## US1: fonte "Localização" no painel do dia (T032), em 30/11/2026

- [x] **Cenário e2e**: `frontend/e2e/allocation-review.behavior.spec.ts`, testes
  `043: painel do dia mostra a Localização sem rolagem horizontal (mobile|desktop)`, executados
  com `npx playwright test -c playwright.allocation-review.config.ts -g "043"`. Resultado: 2 passed.
- [x] **360 px**: nenhuma rolagem horizontal na página (`expectNoHorizontalOverflow`). O cartão
  da fonte também não transborda (`scrollWidth − clientWidth ≤ 1`). O link "ver no mapa" fica em
  linha própria abaixo de 420 px.
- [x] **Desktop (1366 px)**: as batidas ficam alinhadas em hora | tipo · local | link de mapa,
  com origem e avisos na linha de baixo.
- [x] **Textos longos**: cidade ou endereço longo recebe reticências, e o texto completo fica no
  `title`. O endereço digitado pelo colaborador quebra linha. Os avisos usam o `Badge` do kit
  (`components/ui/ds`), com tom de alerta para Sem GPS, Precisão baixa e WhatsApp.
- [x] **Link de mapa**: só aparece quando há coordenada, com `target="_blank"`,
  `rel="noopener noreferrer"` e `aria-label` com o horário da batida.
- [x] **Componentes e tokens**: estrutura `allocation-review-source` (a mesma das outras fontes)
  e `Badge` do kit. Cores, espaços e fontes vêm de tokens (`--ink`, `--muted`, `--link`,
  `--space-*`, `--text-*`). Nenhum hex ou px que duplique token.
- [x] **Capturas** (dados fictícios):
  - `output/playwright/allocation-review/043-location-mobile.png`;
  - `output/playwright/allocation-review/043-location-desktop.png`.

## US3: Locais das obras (T050), em 30/11/2026

- [x] **Onde fica**: visão "Locais" da Conferência (`?visao=locais`), que sobrevive ao F5 (verificado no
  e2e com `page.reload()`). Fica na Conferência e não na Administração, porque quem só confere
  alocação não acessa a Administração (D3).
- [x] **Cenário e2e**: `043: locais das obras sem rolagem horizontal e formulário com campos em
  vermelho (mobile|desktop)`. Resultado: 2 passed.
- [x] **360 px**: sem rolagem horizontal. Os botões Confirmar, Ajustar e Remover empilham numa linha
  própria. Endereço e coordenadas quebram linha. O seletor Semana | Mês | Locais cabe na largura.
- [x] **Formulário**: salvar vazio destaca coordenada e nome em vermelho (`.field-group.field-invalid`
  + mensagem do `Field` do kit). Coordenada em texto livre mostra "Use "latitude, longitude" ou cole
  o link do Google Maps." Nada é enviado ao servidor enquanto houver erro.
- [x] **Capturas** (dados fictícios):
  - `output/playwright/allocation-review/043-work-sites-mobile.png`;
  - `043-work-sites-desktop.png`;
  - `043-work-site-form-mobile.png`;
  - `043-work-site-form-desktop.png`.

## US2: estados, indicador, filtro e selo (T059), em 30/11/2026

- [x] **Cenário e2e**: `043: filtro "GPS diverge", 4º ponto e selo "GPS aqui" (mobile|desktop)`.
  Resultado: 2 passed.
- [x] **Filtro**: "GPS diverge" é a 4ª opção do controle "Mostrar", persiste em `?mostrar=gps` e
  sobrevive ao F5. Em 360 px, as 4 opções quebram em 2 linhas dentro do controle, sem rolagem de
  página. A visão do mês tem o mesmo filtro (botão "GPS diverge", mesmo parâmetro).
- [x] **Indicador**: 4º ponto quadrado, depois de Ponto, RDO e Efetivo, com a mesma largura dos
  demais (7 px). A célula não alarga. A legenda da grade explica o quadradinho. No mês, o
  indicador "⌖" aparece nos dias em que o GPS diverge.
- [x] **Painel**: estado visível ao lado de "Localização" (`Badge` com o tom do estado), motivo,
  trajeto em dia de viagem e aviso de local não confirmado. O selo "GPS aqui" (`Badge` info)
  aparece na opção 5484 sem quebrar o layout das opções.
- [x] **Capturas**:
  - `output/playwright/allocation-review/043-gps-filter-mobile.png`;
  - `043-gps-filter-desktop.png`;
  - `043-gps-aqui-mobile.png`;
  - `043-gps-aqui-desktop.png`.

## US4: conciliação (T070), em 30/11/2026

- [x] **Cenário e2e**: `043: conciliação de local com filtro de pendentes e decisões (mobile|desktop)`.
  Resultado: 2 passed.
- [x] **Aviso na Conferência**: "Há N conciliação(ões) de local pendente(s)", com o botão "Ver
  conciliações", leva a `?visao=locais&locais=pendentes`. O F5 mantém o filtro "Só pendentes". O
  badge da seção soma semanas abertas e conciliações.
- [x] **Modal em 360 px**: rodapé fixo e corpo rolável (`Modal` do kit). A comparação observado ×
  atual fica em cards que empilham (`minmax(min(100%, 220px), 1fr)`). As decisões usam as opções
  da conferência. Em "Ajustar manualmente", os campos vazios ficam em vermelho e nada é enviado.
  "Usar o observado" pede confirmação (`ConfirmDialog`).
- [x] **Correção feita durante a verificação**: as opções apareciam sem estilo, porque o CSS da
  conferência só era carregado com a grade semanal. Agora a visão Locais e o modal importam
  `AllocationReviewBoard.css`.
- [x] **Captura**: `output/playwright/allocation-review/043-reconciliation-mobile.png` (e
  `-desktop`).

## US5: destino localizado no Precifica (T079), em 30/11/2026

- [x] **Teste visual**: o Precifica não tem Playwright. Usei um harness fora do repositório,
  com o `DistanciaDoDestino`, o `EnderecoInput` e o `TabelaResponsiva` reais e o CSS do app,
  dentro de `.com-root .com-table-wrap`.
- [x] **Desktop (1366 px)**: "Localizado em: … · endereço aproximado: confira · ver no mapa"
  quebra dentro da célula (`max-width: 22rem`). O link abre em nova aba
  (`rel="noopener noreferrer"`).
- [x] **360 px**: a página não transborda. A tabela rola dentro do `.com-table-wrap`, como já
  rolava. As larguras das células são as mesmas com e sem `geo` (178/81/258/49 px), então a linha
  nova não alarga a coluna.
- [x] **Regra de tela**: escolher da lista grava `geo` (`/enderecos/localizar` com `placeId`).
  "Calcular" grava `geo` pela resposta de `/distancia`. Digitar à mão limpa o `geo`. A
  atualização é funcional (`setDraft(atual => …)`), então a localização que chega depois não
  sobrescreve um endereço já editado. E o `geo` preso a outro texto é descartado pela tela e
  pela normalização.

## Polimento (T080–T088), em 30/11/2026

- [x] **Novidade + tutorial do GPS (T080–T081)**:
  - aparece uma vez por usuário, de 30/11 a 10/12/2026, só na visão Semana;
  - aponta a fonte Localização, o 4º ponto, "GPS diverge" e Locais;
  - progresso em pt-BR ("1 de 5"); "Entendi" encerra sem bloquear;
  - sem `localStorage` disponível, não aparece (não repete a cada visita);
  - **correção**: tabela e cards ficam os dois no DOM, então o passo aponta para o primeiro
    elemento visível (antes, em 360 px, destacava a célula escondida da tabela);
  - capturas: `043-novelty-*`, `043-novelty-dot-*`.
- [x] **Barra de seleção em lote**: com "Locais" no seletor de visão, o cabeçalho quebra em
  duas linhas a 1366 px (precisa de ~5 px a mais). A barra fixa cobria a 1ª linha da grade
  sem espaço para rolar; o cenário da 037 "seleção múltipla" falhava por isso. Agora a barra
  mede a própria altura e a conferência reserva esse espaço no fim da página enquanto ela está
  aberta. Na `main` o cenário passava; nesta branch passa de novo.
- [x] **e2e (T082)**: `npx playwright test -c playwright.allocation-review.config.ts`, 23
  passed (10 cenários da 043 + 13 da 037).
- [x] **Contrato (T083)**: 731 rotas, 0 sem contrato. As rotas novas ficam sob
  `router.use(authenticate, requireAllocationReviewer)` (o contrato registra só a sessão).
- [x] **Suítes (T086)**:
  - backend: 3649 testes, 3587 passam, 61 pulados, 1 falha;
  - a falha é `PostgreSQL and Prisma recover durable delivery receipts…`, que exige Postgres
    real e roda só no CI;
  - frontend: 1044 passam; `npm run build` e `npm run lint` ok;
  - Precifica: rules 290, frontend 449, backend check 542 passam (0 falhas), `check:privacy`,
    `check:ported` e `npm run build` ok.
- [ ] **Quickstart manual (T087)**: pendente. Precisa da stack local com banco e do Precifica
  rodando (fora do que o agente roda), e o 1b usa dados reais em dry-run. A cobertura
  automatizada de cada cenário:
  - 1a: `pontomais-sync` (043: grava no import novo e no repetido; contentHash inalterado;
    janela antes da coleta) e `pontomais-daily-maintenance` (janelas de 31 dias sem import;
    uma vez por dia; dry-run só conta);
  - 2: `allocation-review-location` e `-routes` (não disponível antes de 25/11; 403 sem papel,
    nada lido); e2e do painel;
  - 3: `allocation-review-location` (D2/FR-029: sugestão, pendências, resumo e fingerprint
    iguais);
  - 4: `work-sites-preparation` (geo do orçamento sem chamar o Precifica; texto localizado;
    idempotente; Precifica fora gera aviso e não apaga); e2e do formulário com campo em
    vermelho;
  - 5: `allocation-review-location-state` (11 casos de precedência); e2e de "GPS diverge"
    com F5 e "GPS aqui";
  - 6: `work-sites-reconciliation` e `-observations` (4 decisões, sem reabrir, refinar a
    6 km); e2e da conciliação;
  - 7: Precifica `logistics-destination-geo`, `enderecos-localizar`, `destino-localizacao` e
    goldens sem regerar; harness visual;
  - 8: `pontomais-punch-locations-retention` (expurgo com resumo, exceção respeitada,
    idempotente).
- [x] **Privacidade (T088, revisão)**:
  - **achado e corrigido**: a coordenada de uma batida real, copiada da investigação da API como
    "exemplo de formato", estava em `research.md`, no contrato da API, em 2 testes e no
    placeholder do formulário de local. Foi trocada pela fictícia `-26.12345, -48.54321`;
  - varredura das linhas novas dos dois repositórios: nenhum e-mail; CPF só sintético; nenhum
    token real; endereços e nomes fictícios. O nome de cliente do projeto `p5620` repete o
    fixture que já está na `main`;
  - `.playwright-mcp/`, `audit-reports/` e `output/` não estão no `.gitignore` e ficam fora de
    qualquer commit;
  - commits e PRs: só quando o usuário pedir.

## Pendências

- T087: o quickstart manual (acima), com o operador ou em staging.
