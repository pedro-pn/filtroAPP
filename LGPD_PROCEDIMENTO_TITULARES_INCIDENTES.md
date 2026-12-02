# Procedimento LGPD - titulares e incidentes

Versão: 1.1
Data: 2026-12-02
Canal: privacidade@filtrovali.com.br

## 1. Solicitações de titulares

### 1.1 Recebimento

Solicitações podem chegar pelo canal de privacidade publicado na política, por contato comercial ou pelo app:

- formulário público `/privacidade/direitos`, sem login. Gera protocolo no formato `LGPD-AAAAMMDD-<tipo>-<código>`;
- conta autenticada: **Minha conta › Privacidade › Solicitar eliminação** abre um pedido de eliminação ligado à conta.

Toda solicitação deve ser registrada como demanda interna com:

- nome e contato do solicitante;
- vínculo declarado com cliente, projeto, relatório, EPI ou pesquisa;
- tipo de solicitação: confirmação de tratamento, acesso, correção, anonimização, bloqueio, eliminação,
  portabilidade, informações sobre compartilhamento, revogação de consentimento, oposição ou outro pedido (os mesmos
  tipos do formulário);
- data/hora de recebimento;
- responsável interno pelo atendimento.

Quando a solicitação for feita pelo app, o registro em `DataSubjectRequest` será usado como evidência inicial. Esses
pedidos ficam no módulo **Privacidade › Solicitações LGPD** (`/privacidade/solicitacoes`), visível só para contas ADMIN
com o papel `privacy:admin`. Cada pedido novo gera e-mail para essas contas (as que têm e-mail) e para
`PRIVACY_NOTIFICATION_EMAIL` (ou `LGPD_NOTIFICATION_EMAIL`). Sem SMTP configurado ou sem nenhum destinatário, o app
recusa o pedido com erro 503, para que nenhum fique sem aviso; nesse caso o titular precisa usar o e-mail do canal.
O formulário aceita 5 pedidos por IP a cada 15 minutos, e o mesmo pedido (tipo, e-mail e texto) repetido em 24 horas,
ainda em aberto, não gera novo protocolo.

### 1.2 Verificação de identidade

Antes de enviar dados pessoais ou executar alteração, validar se o solicitante é o titular ou representante autorizado. Usar, conforme o caso:

- e-mail já cadastrado no sistema;
- vínculo com CNPJ/cliente/projeto;
- confirmação por canal corporativo conhecido;
- procuração ou autorização formal, quando solicitado por terceiro.

Não enviar cópia de dados pessoais a e-mails não verificados.

No módulo, registre a verificação em **Registrar verificação**, descrevendo como ela foi feita (mínimo de 10
caracteres). Para qualquer tipo de pedido, enquanto não houver verificação registrada o sistema só envia respostas
**Acuse sem dados pessoais** e **Solicitar verificação**; a **Resposta final/com dados** e a conclusão do pedido ficam
bloqueadas.

### 1.3 Triagem

Classificar a solicitação em até 5 dias úteis:

- atendimento direto pelo suporte/gestão;
- necessidade de consulta jurídica;
- necessidade de consulta ao cliente controlador/operador envolvido;
- pedido incompatível com obrigação legal, defesa de direitos ou retenção contratual.

### 1.4 Prazo e resposta

Responder ao titular em até 15 dias corridos, salvo orientação jurídica diversa. A resposta deve informar:

- dados/localizações avaliadas;
- ação tomada ou motivo da negativa;
- prazo de conclusão, se houver execução técnica pendente;
- canal para complemento ou recurso.

Pedidos do app são respondidos pelo próprio módulo: a resposta vai por e-mail para o endereço informado na abertura.
Com **Marcar como resolvida ao enviar a resposta**, o pedido passa a Resolvida; sem isso, fica Em análise. Se a
resposta foi dada fora do sistema, use **Marcar como resolvida** e registre a evidência do atendimento. Falha no envio
fica registrada no pedido e pode ser repetida; um envio em estado desconhecido há mais de 15 minutos precisa ser
conferido à mão antes de reenviar. A tela não tem status de recusa: a negativa vai na resposta, com o motivo, e o
pedido é marcado como resolvido.

### 1.5 Execução técnica

Executar somente ações aprovadas na triagem. Para exclusão/anonimização, preservar evidências legais em PDFs, logs mínimos e documentos assinados quando houver obrigação legal, execução de contrato ou defesa de direitos.

Registrar evidência da ação executada: data, responsável, comando/rotina usada, escopo e resultado.

Pedido de acesso de quem tem conta: o titular pode baixar os próprios dados em **Minha conta › Privacidade ›
Exportar meus dados** (`GET /api/privacy/me/data-export`, arquivo JSON). A exportação reúne a conta, rascunhos de
RDO, revisões feitas como cliente, assinaturas de RDO (pela conta, pelo e-mail verificado e, na conta principal de
cliente, pelo e-mail principal dos projetos do CNPJ), relatórios criados, pesquisas enviadas e respondidas, o cadastro
de colaborador vinculado com fichas e pedidos de assinatura de EPI, e as próprias solicitações LGPD. Ela não cobre
assinaturas de documentos avulsos, dados do Efetivo e do ponto (ausências, jornadas, localização das batidas), eventos
do 2FA nem logs: num pedido de acesso completo, complete esses itens à mão. Titulares sem conta: levantamento manual.

Pedido de eliminação: nenhuma ação apaga dados sozinha. Desativar a conta em **Gestão de contas** encerra as sessões;
excluir a conta apaga os documentos avulsos não concluídos dela e mantém os concluídos sem proprietário (a tela mostra
esse impacto antes de confirmar).

Retenção automática (independe de pedido). O job de retenção só roda com `DATA_RETENTION_JOB_ENABLED=true` (no
worker, ao subir e depois a cada 24 h) e apaga sessões e links de senha vencidos, desafios e navegadores lembrados
vencidos do 2FA e chamadas da API de integração com mais de 365 dias, e anonimiza o IP/User-Agent das trilhas após
2 anos e o das respostas de pesquisa após 1 ano. Com as flags próprias, o mesmo job também:

- anonimiza colaboradores desligados há mais de 5 anos (`COLLABORATOR_RETENTION_ENABLED`);
- apaga e-mail, notas e texto livre de respostas de pesquisa com mais de 2 anos (`SURVEY_RESPONSE_RETENTION_ENABLED`);
- remove fotos e PDFs anexados aos RDOs 10 anos após o encerramento do projeto (`PROJECT_FILE_RETENTION_ENABLED`).
  Encerramento = projeto arquivado, contando a data mais recente entre a finalização no módulo Relatórios, o término e
  o último RDO.

Fora desse job: a coordenada das batidas de ponto sai após 90 dias (job do Ponto Mais) e os PDFs de documentos
avulsos excluídos saem após 90 dias (job do módulo Assinaturas).

Se houver processo, fiscalização ou pedido de preservação envolvendo um colaborador ou projeto, marcar a exceção antes
do prazo em **Sincronizações** (`/operacoes`) › Privacidade (LGPD) › **Exceções da retenção LGPD**: só administrador,
com tipo, código e motivo (registro em `DataRetentionHold`). A rotina não toca colaboradores nem projetos marcados.
Para conferir o que seria alterado, rode `npm run retention:dry-run` no backend (não altera nada). Cada execução
aplicada fica registrada em `DataRetentionRun`. Dado apagado ou anonimizado continua nas cópias de backup até elas
vencerem (7 dias nas diárias e 60 nas mensais do B2).

## 2. Incidentes de segurança com dados pessoais

### 2.1 Detecção e contenção

Ao suspeitar de acesso indevido, vazamento, perda, alteração indevida ou indisponibilidade relevante:

- registrar data/hora da descoberta;
- preservar logs e evidências: os logs centralizados ficam só 14 dias no Grafana Cloud, então exporte logo o trecho
  relevante (`deploy/LOGS.md`);
- conter o vetor conhecido sem destruir evidências;
- suspender credenciais/tokens comprometidos:
  - conta de usuário: desativar em **Gestão de contas** ou definir nova senha (derruba as sessões e os navegadores
    lembrados do 2FA);
  - token da API de integração: revogar em **Tokens e integrações** (`/admin/tokens`);
  - link de assinatura avulsa: **Revogar convite** no acompanhamento do documento (ou cancelar o documento, que
    revoga todos os pendentes);
  - segredos do servidor: `docs/RUNBOOK_INCIDENTES.md`, seção 5;
- comunicar o responsável pelo canal de privacidade.

### 2.2 Avaliação

Em até 48 horas, avaliar:

- quais titulares e clientes podem ter sido afetados;
- quais categorias de dados foram envolvidas;
- volume aproximado de registros;
- origem provável;
- medidas já aplicadas;
- risco de dano relevante aos titulares.

### 2.3 Comunicação

Se houver risco ou dano relevante, comunicar a ANPD e os titulares em até 3 dias úteis contados do conhecimento de que
o incidente afetou dados pessoais (Resolução CD/ANPD nº 15/2024; confirmar com o jurídico). Preparar a comunicação com
apoio jurídico, contendo:

- natureza dos dados afetados;
- titulares envolvidos;
- medidas técnicas e administrativas usadas para proteção;
- riscos relacionados;
- medidas adotadas e planejadas para mitigação;
- canal de contato.

### 2.4 Encerramento

Após contenção e comunicação, registrar relatório interno com causa raiz, linha do tempo, evidências, decisões, responsáveis e ações preventivas.

Todo incidente, comunicado ou não à ANPD, deve ficar registrado por pelo menos 5 anos (Resolução CD/ANPD nº 15/2024;
confirmar com o jurídico). O resumo técnico vai também em `docs/incidentes/AAAA-MM-DD-titulo-curto.md`, sem dados
pessoais nem segredos (modelo em `docs/RUNBOOK_INCIDENTES.md`).

## 3. Evidências

Manter evidências em repositório documental controlado da empresa. Não armazenar documentos sensíveis de incidentes no código-fonte.
