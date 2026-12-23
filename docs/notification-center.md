# Central de notificações

O sininho fica à direita do header, nas duas versões do layout. A central tem
contador de não lidas, filtros Não lidas/Todas, paginação, atualização manual e
atualização automática a cada 30 segundos enquanto a aba está ativa. Abrir um
aviso salva a leitura para aquela conta e leva à área correspondente. Abrir o
painel não marca automaticamente todos os avisos como lidos.

O painel sempre abre em **Não lidas**, a primeira aba. Abrir um aviso o retira
dessa aba e atualiza o contador; ele continua no histórico de **Todas**. O X de
cada aviso o exclui das duas abas somente para a conta atual, com persistência
no servidor. Excluir um aviso não lido também atualiza o contador. Outras contas
continuam vendo o mesmo evento conforme suas permissões.

Novos avisos recebidos com o painel fechado aparecem em um pequeno pop-up no
canto superior direito, com entrada de cima para baixo e fechamento após seis
segundos. Passar o mouse ou manter foco no pop-up pausa o fechamento. Clicar
abre o destino e marca a leitura; dispensar o pop-up ou deixá-lo expirar mantém
o aviso não lido na central. São exibidos até três novos avisos em sequência;
o histórico existente na primeira consulta não dispara pop-ups. A opção
**Notificações pop-up** na central ativa ou desativa esses avisos, salva por
conta neste navegador. A preferência não altera o alerta crítico de backup.

O alerta crítico de backup é só para administradores ativos. Uma falha ou
atenção no backup ainda não lida abre uma janela **A proteção dos dados precisa
de atenção**, com **Entendi** e **Ver diagnóstico** (que leva a `/operacoes`).
As duas opções marcam o aviso como lido.

## Avisos implementados

| Acontecimento | Destinatários |
| --- | --- |
| Projeto cadastrado ou recebido por integração | Contas que podem consultar o projeto no RDO, Acompanhamento ou Efetivo |
| Cadastro recebido liberado após conferência | Mesmas regras de acesso ao projeto |
| Relatório enviado ou reenviado, pendente de revisão | Gestor/coordenador RDO com acesso ao projeto; manutenção e produção exigem a permissão do respectivo tipo |
| Relatório devolvido para correção | Autor com acesso ao projeto e revisores RDO; nos relatórios operacionais, o autor com a permissão do tipo |
| Edição de manutenção concluída aguardando aprovação | Supervisor da manutenção e administradores com a permissão de manutenção; some quando a edição é decidida ou cancelada |
| Edição de manutenção aprovada ou recusada | Quem enviou a edição |
| Proposta extra escopo ou nova revisão recebida do ComercialApp | Contas com acesso ao Acompanhamento e ao projeto já cadastrado, inclusive quando a proposta aguarda seleção |
| Adicional Access selecionado ou revisão substituída | Mesmas regras do Acompanhamento |
| Projeto iniciado em execução sem operador habilitado da equipe | Todas as contas ativas de administradores e gestores, de qualquer módulo |
| Falha de sincronização (Omie, PontoMais, banco comercial, ZapSign) ou falha/atenção no backup | Contas ativas de administrador; leva a `/operacoes` |
| Conferência de alocação confirmada com folga, férias ou afastamento sem ausência cadastrada | Gestores do Efetivo; o aviso some quando a ausência é cadastrada ou o alerta é cancelado |

Os avisos operacionais (sincronização e backup) são gerados a partir do
diagnóstico operacional sempre que um administrador consulta a central, mesmo
sem o job de alertas habilitado. Cada incidente gera um único aviso; consultar
de novo não o repete.

As permissões são verificadas no servidor na lista, no contador e nas operações
de leitura. Os projetos restritos, excluídos e os vínculos de clientes ou
colaboradores seguem as regras das respectivas áreas. Revogar acesso também
remove os avisos antigos das próximas consultas. A leitura é persistida por
usuário, independentemente das preferências de envio de e-mail.

Se nenhum colaborador da missão tiver conta ativa com acesso ao Relatório,
o início da execução dispensa e oculta a escolha do operador. O Gestor de Contrato
designado no fluxo é salvo como responsável padrão pela sua conta, inclusive sem
cadastro de colaborador, e recebe o vínculo de acesso ao projeto. A seleção de
um operador continua obrigatória quando houver candidatos habilitados na equipe.
O responsável padrão aparece no cadastro do projeto; o aviso continua indicando
a falta de operador de campo e deixa de aparecer quando um operador é definido.
Cada início real gera no máximo um aviso por projeto e data. A atribuição,
o aviso e o início da execução são gravados na mesma transação.
Missões legadas sem Gestor de Contrato definido também podem iniciar e geram o
aviso; nenhuma conta é presumida como responsável nesses casos.

Avisos de relatórios acompanham a pendência atual: deixam de aparecer quando
o relatório sai daquele estado. Um reenvio cria um novo aviso não lido e
substitui a rodada anterior, sem duplicar a pendência. Marcar todas como lidas
abrange somente os avisos acessíveis até o instante da consulta, preservando
novos eventos que cheguem durante a operação.

## E-mails de assinaturas de relatórios

As assinaturas em lote e as assinaturas individuais feitas em sequência são
reunidas por projeto. O envio ocorre após **10 minutos sem novas assinaturas**;
cada nova assinatura no grupo reinicia a espera. Mesmo uma assinatura isolada
aguarda esse prazo. Cada destinatário recebe um resumo apenas dos relatórios
que já receberia, respeitando suas preferências de e-mail de assinaturas.

As cópias dos RDOs também são agrupadas por projeto e e-mail do assinante:
um relatório segue como PDF; vários seguem em um único ZIP. O resumo informa
quais relatórios concluíram todas as assinaturas e quais ainda estão pendentes.

A fila persiste no banco. Depois da primeira tentativa, o grupo fica fechado
para preservar os comprovantes de entrega de cada destinatário nas novas
tentativas. Assinaturas posteriores abrem um novo grupo com sua própria espera.

A migração `20261105120000_report_signature_email_digest` deve ser aplicada
com `cd backend && npm run prisma:deploy`, com os workers de e-mail parados;
depois, iniciar a API e os workers com o código atualizado. Ela também agrupa
envios antigos que ainda não tiveram nenhuma tentativa, preservando o histórico
e os envios já tentados. Os testes `report-email-jobs.test.js`,
`report-email-delivery.test.js` e `report-email-postgres.integration.test.js`
cobrem a espera, os destinatários, os anexos e a concorrência entre workers
e novas assinaturas.

## Implantação e validação

Aplicar `20261021120000_notification_center`,
`20261022120000_operational_notifications`,
`20261022190000_execution_report_responsible` e
`20261024170000_notification_dismissal` antes de iniciar a API atualizada.
A segunda torna o projeto opcional no evento, para os avisos operacionais do
sistema. A terceira adiciona uma referência opcional de `Project` para `User`,
sem alterar projetos históricos. A quarta adiciona a data de exclusão individual
aos registros de leitura existentes:

```sh
cd backend
npm run prisma:deploy
npm run prisma:generate
```

A migração cria eventos e leituras com índices e chaves estrangeiras. Triggers
registram os acontecimentos na mesma transação dos dados de origem, cobrindo
interface, importação, webhook e worker, sem notificações de transações
desfeitas. Não há envio de e-mails nem backfill de registros históricos.

O teste `backend/test/notification-center-migration.test.js` valida os triggers
com PGlite. A integração com o Prisma exige um PostgreSQL descartável migrado,
com banco chamado `filtroapp_notifications_test`, e ambas as variáveis
`DATABASE_URL` e `TEST_NOTIFICATION_DATABASE_URL` apontando para ele:

```sh
node --test test/notification-center.integration.test.js
```

O workflow `.github/workflows/ci.yml` executa esses testes no job
`Notifications (PostgreSQL)`, com banco isolado e migrações aplicadas antes da
validação. O job é executado nas PRs para `main`.

A fixture `/test/browser/notification-center.html` usa o componente de produção
com respostas simuladas, sem alterar dados reais. Executar
`playwright-cli run-code --filename frontend/test/browser/notification-center.js`
para validar leitura individual/em lote, persistência, erros e novas tentativas,
paginação, troca de conta, foco do teclado e telas de 390 e 320 pixels.
O roteiro `frontend/test/browser/notification-popups.js` valida novas chegadas,
animação, expiração sem leitura, pausa, preferência persistida por conta,
clique e novas tentativas após falha. A fixture inclui um botão para simular
novos avisos, sem alterar dados reais.

## Outros avisos pertinentes para futuras etapas

| Aviso sugerido | Acesso necessário |
| --- | --- |
| Documento aguardando assinatura, recusado ou com todas as assinaturas concluídas | Documento e participação/permissão na área de assinaturas |
| Prazo próximo ou vencido de documento, checklist ou liberação do cliente | Projeto e área responsável no Efetivo |
| Mobilização, desmobilização, mudança de equipe ou de data da missão | Missão e respectiva área do Efetivo |
| Conflito de alocação, férias ou afastamento que afete uma equipe | Efetivo e acesso aos colaboradores envolvidos |
| Proposta revisada, selecionada, recusada ou com divergência de escopo | Acompanhamento e projeto; dados financeiros seguem suas permissões adicionais |
| Meta semanal atrasada ou desvio de prazo/custo | Acompanhamento e projeto; valores somente com a permissão correspondente |
| Romaneio expedido, recebido ou aguardando devolução | Romaneio e seus registros |
| Estoque abaixo do mínimo, requisição pendente ou material indisponível | Estoque e operação correspondente |
| Calibração vencendo, equipamento indisponível ou manutenção pendente | Equipamentos/manutenção e registro correspondente |
| Não conformidade aberta ou ação corretiva com prazo próximo | Qualidade e registro correspondente |
| Relatório aprovado ou liberado para o cliente | Autor ou cliente vinculado, após a liberação efetiva do relatório |
| Falha de integração ou sincronização também para os gestores responsáveis (hoje só administradores recebem) | Gestores responsáveis pela integração |
