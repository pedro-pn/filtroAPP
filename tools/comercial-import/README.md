# Importação do banco comercial Access → app

Scripts do lado do colaborador para enviar periodicamente o `propostas_bd.accdb` ao app, que
importa as propostas para o banco de dados (módulo Acompanhamento de Projetos).

- `enviar-propostas.ps1` — Windows / PowerShell (onde fica o Access). Agende no Agendador de Tarefas.
- `enviar-propostas.sh` — Linux/macOS/Git Bash (curl). Agende no cron.

## Configurar

Em ambos, ajuste:
- **URL do app** (ex.: `https://relatorios.suaempresa.com.br`)
- **Token** = valor de `COMMERCIAL_IMPORT_TOKEN` definido no servidor
- **Caminho** do `propostas_bd.accdb`

O endpoint é `POST /api/acompanhamento/comercial/import` (envio binário, `application/octet-stream`
ou `application/x-msaccess`, até 10 MB, header `X-File-Name`, auth `Authorization: Bearer <token>`).
Cada proposta é atualizada por `cod_bd` (idempotente). Reenvio idêntico é detectado por hash: não
relê o arquivo, mas registra o recebimento e reaplica aos orçamentos selecionados os campos das
propostas já gravadas.

Respostas: `201` com o resumo da importação, `200` com `skippedDuplicate: true` no reenvio idêntico,
`400` corpo vazio, `401` token ausente ou inválido, `503` quando `COMMERCIAL_IMPORT_TOKEN` não está
configurado e `422` quando o arquivo não pode ser lido.

A importação só grava as propostas em `CommercialProposal`; não cria projetos nem missões. O vínculo
ao projeto acontece quando já existe um projeto com a mesma proposta (webhook do PrismaCRM, cadastro
manual ou escolha da **Revisão que vale** no cadastro do projeto). O histórico das importações fica em
`GET /api/acompanhamento/comercial/imports` (usuários com acesso ao Acompanhamento).

Os dois scripts ainda estão marcados como rascunho para revisão: confira URL, token e caminho antes
de agendar.
