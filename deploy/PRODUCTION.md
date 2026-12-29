# Produção

A stack de produção é definida por:

- `docker-compose.prod.yml` (serviços `postgres`, `migrate`, `backend`, `worker` e `nginx`)
- `backend/Dockerfile` (imagem de `migrate`, `backend` e `worker`)
- `deploy/nginx/Dockerfile` e `deploy/nginx/default.conf`
- `backend/.env.production`, que fica só no servidor, fora do Git (modelo em `backend/.env.example`)

## O que já está pronto

- PostgreSQL isolado na rede interna Docker
- Serviço one-shot `migrate`, que aplica as migrations e termina antes de backend e worker subirem
- Backend sem porta exposta diretamente ao host
- Worker de jobs recorrentes separado do processo HTTP
- Nginx HTTP interno, conectado ao proxy externo pela rede `proxy-net`
- Volumes nomeados externos: `filtrovali_pgdata` (banco), `filtrovali_relatorios`
  (relatórios e anexos) e `filtrovali_certs`/`filtrovali_certbot_www` (legado do Certbot,
  veja "Certificado")
- Frontend React compilado no build da imagem do nginx
- SPA React servida pelo nginx, com proxy para `/api`, `/health`, `/uploads`,
  `/relatorios` e `/certificados-calibracao`; `/assets` sai primeiro da imagem do nginx
  e, se o arquivo não estiver lá, do backend

Os assets padrão (`backend/assets`) vão dentro das imagens: o nginx os copia para
`/usr/share/nginx/html/assets` e o backend os lê de `ASSETS_DIR`. Por isso o
`docker-compose.prod.yml` não monta um volume separado em `/data/assets`.

O nginx aceita corpo de até **270 MB** por requisição (`client_max_body_size`), porque
PDFs de assinatura avulsa de até 200 MB chegam em base64 no JSON, e espera o backend
por até 75 s (`proxy_read_timeout`). Cada rota do backend tem o próprio limite, menor:
por exemplo, 200 MB para o PDF de assinatura avulsa (`ASSINATURAS_MAX_PDF_MB`), 50 MB
para o PDF de RDO enviado à mão, 20 MB para documentos do projeto
(`PROJECT_DOCUMENT_MAX_MB`) e 1 MB para o JSON comum.

## Proxy compartilhado e TLS

O Caddy do repositório independente `infra-proxy` atende as portas públicas
`80/443`, emite e renova certificados e encaminha o tráfego para o Nginx interno.
O checkout sugerido é `../infra-proxy`, ao lado da raiz do filtroAPP. Prepare o
proxy e a rede `proxy-net` antes de subir a aplicação, conforme
[INFRA-PROXY.md](INFRA-PROXY.md) e o `RUNBOOK.md` externo. Para uma VPS existente,
migre a montagem do Caddyfile antes de atualizar o checkout do filtroAPP.

Alterações de rotas e domínios são publicadas pelo repositório do proxy. Não há
Certbot ativo nessa topologia. O backup ainda pode salvar o volume compartilhado
`infra_proxy_data`; o restore opcional usa o Compose externo, conforme
[BACKUP.md](BACKUP.md).

## Frontend React

O cutover para React em produção é feito pelo nginx:

- `deploy/nginx/Dockerfile` compila `frontend/` com `npm run build`
- o resultado de `frontend/dist` é copiado para `/usr/share/nginx/html`
- `deploy/nginx/default.conf` usa `try_files` para rotas da SPA
- `/api`, `/health`, `/uploads`, `/relatorios` e `/certificados-calibracao` vão para o
  backend; `/assets` tenta o arquivo da imagem e cai no backend se ele não existir
- o build grava `app-version.json` com o commit (`APP_GIT_SHA`); o app aberto o consulta
  para avisar que há versão nova

## Modo manutenção

A página de manutenção liga e desliga **em tempo de execução**, sem rebuild do
nginx: o nginx confere a cada requisição se existe o arquivo
`/root/backups/filtrovali/maintenance/on` (pasta do host montada só leitura em
`/maintenance`; mude com `MAINTENANCE_DIR`). Com ele:

- rotas do app respondem **503** com a página estática `deploy/nginx/maintenance/index.html`
  (recarrega sozinha a cada 30 s; sem script, compatível com a CSP);
- `/api/*` responde **503** em JSON `{"error": "...", "code": "MAINTENANCE"}`; o app
  aberto mostra essa mensagem nos avisos de erro (não derruba a sessão);
- continuam respondendo: `/nginx-health`, `/assets/*` e qualquer requisição de
  `127.0.0.1` dentro do container (healthcheck do Docker e conferências do
  `deploy-prod.sh`). O teste usa o endereço da conexão (`$realip_remote_addr`), então
  um cliente não escapa da manutenção mandando `X-Forwarded-For`;
- as respostas mantêm os cabeçalhos de segurança, `Cache-Control: no-store` e
  `Retry-After: 120`.

**Rode no servidor:**

```bash
cd ~/apps/filtroAPP
deploy/maintenance.sh on "migração de dados"   # liga
deploy/maintenance.sh status
deploy/maintenance.sh off                      # desliga
```

O `deploy-prod.sh` liga a manutenção sozinho quando há migration pendente (pastas de
`backend/prisma/migrations` que não estão em `_prisma_migrations`) ou quando não
consegue conferir; desliga depois da conferência pós-deploy e também em qualquer
falha ou volta. `--maintenance` força ligar, `--no-maintenance` não liga. Se a
manutenção já estava ligada à mão, o deploy não a desliga.

Durante os poucos segundos em que o próprio container do nginx é recriado, o Caddy
pode responder 502. Opcional (no repositório `infra-proxy`, não aqui): uma página
de erro no Caddy para esse intervalo, por exemplo:

```caddy
app.filtrovali.com.br {
	reverse_proxy filtrovali-nginx:80
	handle_errors 502 503 504 {
		respond "Sistema em atualização. Tente novamente em instantes." 503
	}
}
```

O método antigo (rebuild do nginx com `VITE_MAINTENANCE_MODE=true`) continua
funcionando, mas troca a imagem no ar; prefira o flag acima.

O CI confere esse comportamento num nginx descartável (`deploy/test-nginx-maintenance.py`)
e o `/nginx-health` em `deploy/test-nginx-health.py`.

## Conversão DOCX -> PDF em produção

O backend agora suporta dois caminhos:

- Windows: Microsoft Word via COM/PowerShell
- Linux: LibreOffice headless (`soffice`)

No container de produção, o `Dockerfile` já instala `LibreOffice Writer`
e o exemplo de ambiente (`backend/.env.example`) define:

```env
LIBREOFFICE_BINARY="soffice"
```

O binário está no `PATH` da imagem; `/usr/bin/soffice` também funciona. A conversão
tem prazo de `DOCX_TO_PDF_TIMEOUT_MS` (padrão 60000). O caminho do Word só vale para
desenvolvimento local em Windows.

A imagem roda o `tini` como PID 1 (`ENTRYPOINT` do `backend/Dockerfile`). A cada
conversão, o LibreOffice dispara `gpgconf`, `gpg` e `gpgsm`, e eles ficam órfãos. O
`tini` recolhe esses processos. Com o Node como PID 1, ninguém os recolhia: os zumbis
esgotavam o `pids_limit` (200 no backend) depois de umas 37 conversões, e o LibreOffice
passava a sair sem gerar o PDF. O erro era "Conversão DOCX -> PDF não gerou o arquivo
esperado." O `tini` repassa o SIGTERM do `docker stop` ao Node. A API então para de
aceitar conexões e espera as requisições em andamento por até 8 s antes de encerrar.

Quando a conversão não gera o PDF, a mensagem do erro (log e alerta) traz nas linhas
seguintes o uso de PIDs do container e a saída do LibreOffice. Para conferir zumbis
direto no servidor:

```bash
docker stats --no-stream filtrovali-backend          # coluna PIDS
docker top filtrovali-backend -eo pid,ppid,stat,comm  # STAT Z = zumbi
```

## Validação dos PDFs

Produção roda essa stack Docker numa VPS Linux. Quando um modelo DOCX ou a geração
de PDF mudar, confira em homologação ([STAGING.md](STAGING.md)) se os PDFs gerados
pelo LibreOffice mantêm a formatação esperada antes de publicar.

## Subida em produção

O Compose define o limite de PDFs de assinatura em 200 MB, inclusive quando o
env-file ainda contém o limite antigo de 20 MB. Mudanças de ambiente exigem recriar
os serviços com `docker compose up -d`; `docker compose restart` conserva as
variáveis antigas. Para conferir somente esse limite no backend em execução:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T backend \
  node --input-type=module -e "import env from './src/config/env.js'; console.log(env.assinaturasMaxPdfMb)"
```

1. Preencher `backend/.env.production` com segredos e URLs reais
   - Num servidor novo que substitui o atual, ele vem pronto do backup
     (`segredos.tar.gz.enc`). Instale antes a senha dos segredos em
     `/root/.config/filtroapp-backup/segredos.senha` (root, modo `600`) e siga
     [BACKUP.md › Mudança de servidor](BACKUP.md#mudança-de-servidor-ou-vps-reinstalada).
   - Definir `TRUST_PROXY=uniquelocal` para a stack Docker com Nginx, ou CIDRs explícitos da rede/proxy confiável.
   - Definir `SURVEY_TOKEN_SECRET` com um segredo longo e estável para tokens de pesquisa.
   - Definir `SIGNATURE_TOKEN_SECRET` com um segredo longo e estável para os links de assinatura de RDO.
   - Em upgrades de versões antigas, definir `SIGNATURE_TOKEN_SECRET_PREVIOUS` com a chave anterior. Se não havia `SURVEY_TOKEN_SECRET`, a chave anterior era o `DATABASE_URL`.
   - Em homologação/teste com banco de produção, definir `SEND_CLIENT_EMAILS=false` para bloquear todos os envios operacionais do sistema.
   - Para observabilidade operacional, configurar `OPERATIONS_BACKUP_STATUS_FILE`,
     `OPERATIONS_RESTORE_STATUS_FILE`, `OPERATIONS_REQUIRE_BACKUP_STATUS=true`,
     `OPERATIONS_ALERT_JOB_ENABLED=true` e `OPERATIONS_ALERT_EMAILS` (e-mail da
     equipe que recebe os alertas; veja "Alertas por e-mail" abaixo). Os webhooks
     `OPERATIONS_ALERT_WEBHOOK_URL` e `ERROR_TRACKING_WEBHOOK_URL` são opcionais e
     podem funcionar junto com o e-mail. Use `OPERATIONS_REQUIRE_RESTORE_STATUS=false` no
     deploy inicial e altere para `true` depois que o restore periódico estiver
     agendado e publicando `restore-latest.json`.
   - Para rastreamento de erro do frontend em Docker, configurar
     `VITE_ERROR_TRACKING_ENABLED` e, se necessário, `VITE_ERROR_TRACKING_ENDPOINT`
     antes do build da imagem `nginx`.
2. Garantir que o Compose receba `POSTGRES_PASSWORD`. Use `--env-file backend/.env.production` nos comandos abaixo ou mantenha um `.env` na raiz do projeto no servidor com essa variável.
3. Garantir que o diretório de status operacional, os volumes externos e a rede
   do proxy existam no host (num servidor novo, o Compose recusa subir sem eles):

```bash
mkdir -p /root/backups/filtrovali/status
for v in filtrovali_pgdata filtrovali_relatorios filtrovali_certs filtrovali_certbot_www; do
  docker volume inspect "$v" >/dev/null 2>&1 || docker volume create "$v"
done
docker network inspect proxy-net >/dev/null 2>&1 || docker network create proxy-net
```

O `docker-compose.prod.yml` monta esse diretório em `/ops-status:ro` no backend e no
worker por padrão. Para usar outro caminho no host, defina `OPERATIONS_STATUS_DIR` no
env-file usado pelo Compose. A pasta do flag de manutenção
(`/root/backups/filtrovali/maintenance`, ou `MAINTENANCE_DIR`) é montada no nginx da
mesma forma.

4. Buildar as imagens sem iniciar o backend. O serviço `migrate` aplica as
   migrations antes de o backend subir, então nada além do Postgres deve subir antes
   do preflight dos índices:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml build migrate backend nginx worker
```

5. Subir somente o Postgres:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d postgres
```

6. Antes de iniciar o backend, criar os índices de produção de forma
   concorrente para evitar bloqueio de escrita em tabelas ativas:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T postgres \
  psql -U postgres -d filtrovali -v ON_ERROR_STOP=1 \
  < deploy/create-performance-indexes-concurrently.sql
```

`CREATE INDEX CONCURRENTLY` não pode rodar dentro de transação. Não execute esse
arquivo via Prisma. Depois que os índices existirem, as migrations com
`CREATE INDEX IF NOT EXISTS` passam a ser no-op para esses índices e não seguram
writes de produção durante o deploy.

O compose inicia os jobs recorrentes no serviço `worker` e define
`BACKGROUND_JOBS_IN_API=false` no backend, evitando que pós-processamentos,
sincronizações e lembretes disputem o event loop HTTP. Os pools são limitados a
8 conexões no backend e 2 no worker por padrão; ajuste
`BACKEND_DATABASE_CONNECTION_LIMIT` e `WORKER_DATABASE_CONNECTION_LIMIT` apenas
depois de observar `dbPool.waiting` nos logs de operações lentas.

### Entrega dos e-mails de assinatura e liberação de relatórios

A migration `20261030180000_report_email_outbox` grava as intenções de envio
em `ReportEmailJob`, na mesma transação das assinaturas e liberações (inclusive
assinaturas físicas). Publique a API e o worker da mesma versão após aplicar a
migration. O worker consulta a fila a cada 10 segundos; falhas de PDF, SMTP ou
configuração permanecem pendentes, com espera crescente até uma hora, sem
limite de tentativas. Tarefas interrompidas são retomadas após a expiração da
trava de 15 minutos. Não é necessário pedir outra assinatura para tentar de novo.

Os envios SMTP e as gerações de PDF são serializados em cada processo.
Cada relatório de serviço/revisão possui uma entrega própria; cada RDO assinado
é enviado individualmente ao signatário. O worker registra os destinatários
concluídos para não repeti-los quando outro destinatário falhar. Antes de enviar,
ele reconfirma as permissões, a revisão e eventual revogação da liberação.
`SEND_CLIENT_EMAILS=false` preserva as tarefas pendentes sem enviar mensagens.

Para consultar a fila sem enviar nada:

```sql
SELECT id, kind, status, attempts, "nextAttemptAt", "lockedUntil", "lastError"
FROM "ReportEmailJob"
WHERE status <> 'COMPLETED'
ORDER BY "createdAt";
```

A migration não reenvia eventos anteriores à sua instalação. Falhas históricas
precisam de recuperação explícita, após conferir os logs e o rastreamento SMTP.
O registro de entrega confirma a aceitação pelo servidor SMTP. Uma interrupção
entre essa aceitação e a gravação do comprovante pode causar duplicação na
retomada; não existe transação compartilhada entre SMTP e PostgreSQL.

O PostgreSQL inicia com `pg_stat_statements`, `track_io_timing` e log de
statements acima de 1 s habilitados. A migration cria a extensão; depois do
deploy, confirme com `SELECT * FROM pg_extension WHERE extname = 'pg_stat_statements'`
e use a view apenas para diagnóstico, resetando seus
contadores somente em uma janela de medição planejada.

7. Subir backend, worker e Nginx. O Compose roda antes o serviço `migrate`
   (`npx prisma migrate deploy` com `MIGRATION_DATABASE_URL`, o dono das tabelas)
   e só inicia backend e worker se ele terminar com sucesso:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d backend nginx worker
```

Se o `migrate` falhar, veja o motivo com
`docker compose --env-file backend/.env.production -f docker-compose.prod.yml logs migrate`.
Backend e worker continuam na versão anterior até a migration passar.

Para deploys futuros que não adicionem índices grandes, o fluxo normal é
`deploy/deploy-prod.sh` (seção seguinte). O equivalente manual, sem marcação por
commit nem volta automática, é:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d --build
```

## Deploy versionado e volta de versão

`deploy/deploy-prod.sh` é o caminho padrão de publicação. Ele publica o commit em
`HEAD`, marca as imagens com o SHA (`filtrovali-{backend,worker,nginx}:<sha>`),
confere a versão no ar e, se algo falhar, volta sozinho para as imagens que
estavam rodando. **Rode no servidor:**

```bash
cd ~/apps/filtroAPP
git pull --ff-only
deploy/deploy-prod.sh
```

O que o script faz, em ordem:

1. recusa checkout com arquivo rastreado alterado (o que vai ao ar precisa estar no Git);
2. lê o commit em execução (`APP_GIT_SHA` gravado na imagem) e marca as imagens
   em execução como `:previous`;
3. builda `migrate`, backend, worker e nginx com `APP_GIT_SHA=<sha de HEAD>`; se o
   build falhar, nada muda;
4. faz um dump só do banco em `/root/backups/filtrovali/pre-deploy` (mantém 3);
5. liga a página de manutenção se houver migration pendente (veja "Modo
   manutenção") e roda `docker compose up -d --wait` (migrations antes do backend);
6. confere `/health` do backend, `app-version.json` do frontend (deve ser o SHA)
   e o healthcheck do worker;
7. se 5 ou 6 falharem, sobe as imagens `:previous` sem build e sem migrations e
   confere de novo. O resultado vai para
   `/root/backups/filtrovali/status/deploy-latest.json` e
   `/root/backups/filtrovali/deploy/deploy-history.log`.

Depois de um deploy ou de uma volta, `:latest` aponta para o que está no ar; por
isso `docker compose ... up -d backend` sem `APP_GIT_SHA` continua subindo a versão
certa. O script mantém as 5 imagens de commit mais recentes (`KEEP_IMAGES`). Um
deploy bem-sucedido grava o commit em `/root/backups/filtrovali/deploy/current-sha`.
Só um deploy roda por vez: um segundo `deploy-prod.sh` encontra a trava
(`deploy.lock`, na mesma pasta) e sai com "outro deploy está em andamento".

Volta manual:

```bash
deploy/deploy-prod.sh --rollback                       # versão anterior ao último deploy
deploy/deploy-prod.sh --rollback-to <sha>              # imagem local de um commit
deploy/deploy-prod.sh --rollback-to before-rollback    # desfaz a volta
```

**Migrations só andam para frente.** A volta troca o código, não o schema. Quando
a migration nova só acrescenta tabelas/colunas (padrão do projeto), o código
anterior funciona com o banco novo. Se ela apagou ou reescreveu dados, a volta de
dados é o restore do dump do passo 4: `docs/RUNBOOK_INCIDENTES.md`, seção 3.

A regra expand/contract (`docs/PADRAO_MODULO.md`, "Migrations") garante isso: o CI
recusa migration que quebra o código anterior sem o cabeçalho
`-- migration-safety: contract — <motivo>`, e o script, ao encontrar uma migration
contract pendente, para **antes do build** com `FAILURE` e a mensagem
"sem --allow-contract". Para seguir, confirme que o deploy anterior já não usa o que
a migration remove e rode:

```bash
deploy/deploy-prod.sh --allow-contract
```

Depois desse deploy, `--rollback` sobe código que pode não funcionar com o schema
novo; se a volta for necessária, a saída é o dump pré-deploy. Se o banco não
responder na conferência das pendentes, qualquer migration contract do checkout
exige `--allow-contract`.

Opções: `--allow-contract` (aceita migration contract pendente), `--maintenance` /
`--no-maintenance` (força ligar / não ligar a página de manutenção), `--skip-backup` (sem o dump do passo 4), `--force` (republica o mesmo
commit), `--allow-dirty` (só em emergência; o commit gravado na imagem não
descreve as alterações locais). Variáveis: `HEALTH_TIMEOUT_SECONDS` (240),
`KEEP_IMAGES` (5), `PRE_DEPLOY_BACKUP_KEEP` (3).

**Aviso do resultado.** Ninguém precisa abrir o JSON para saber que um deploy deu
errado:

- o painel de Operações mostra o card "Último deploy" (commit, versão anterior,
  horário e motivo) e trata `ROLLED_BACK` e `FAILURE` como problema até um deploy
  seguinte terminar com `SUCCESS`; com `OPERATIONS_ALERT_JOB_ENABLED=true`, o job
  de status operacional manda e-mail para `OPERATIONS_ALERT_EMAILS` na próxima
  verificação (`OPERATIONS_ALERT_INTERVAL_MS`, padrão 1 h). O backend lê
  `OPERATIONS_DEPLOY_STATUS_FILE` (padrão `/ops-status/deploy-latest.json`, a mesma
  pasta montada do backup); arquivo ausente não é problema, a não ser com
  `OPERATIONS_REQUIRE_DEPLOY_STATUS=true`;
- o próprio script avisa no Telegram, na hora, quando o deploy falha ou volta
  sozinho. Ele lê só `TELEGRAM_TOKEN` e `TELEGRAM_CHAT_ID` de
  `DEPLOY_NOTIFY_ENV_FILE` (padrão `/root/.config/filtroapp-backup/env`, o mesmo do
  backup); `DEPLOY_NOTIFY_SUCCESS=true` também avisa os deploys que deram certo.
  Falha no envio nunca muda o resultado do deploy.

A volta automática, sozinha, não gera e-mail imediato: o e-mail sai pelo job de
status (até 1 h depois) e o aviso imediato é o Telegram.

O caminho manual da seção "Subida em produção" continua válido como plano B; sem
`APP_GIT_SHA`, as imagens saem marcadas como `:latest` e o `/health` mostra
`unknown`.

### Ensaio de restauração

`deploy/restore-drill.sh` prova que o backup fora do servidor volta: baixa o
último backup diário do B2, confere os checksums, restaura num PostgreSQL
descartável (container próprio, sem rede, apagado no fim), confere migrations,
usuários, projetos, relatórios e a data do último relatório, e grava o resultado
em `restore-latest.json`, o mesmo arquivo que o painel de Operações lê. Nunca
toca o banco de produção. O ensaio já está agendado no crontab de `root`, no
dia 2 às **04h30 UTC (01h30 de Brasília)**. Para uma execução manual com os
mesmos caminhos do cron:

```bash
cd ~/apps/filtroAPP
B2_BIN=/root/.local/bin/b2 B2_ENV_FILE=/root/.config/filtroapp-backup/b2.env bash deploy/restore-drill.sh
cat /root/backups/filtrovali/status/restore-latest.json
```

Ao terminar, inclusive em caso de falha, a limpeza usa `docker rm -fv` para
remover o container descartável e seus volumes anônimos de PostgreSQL, além da
pasta temporária do ensaio. Isso evita acumular volumes órfãos após cada
execução.

Precisa de espaço livre em disco para o dump descompactado mais o banco
restaurado. Não duplique o agendamento existente. A verificação de 25/11/2026
confirmou estes parâmetros ativos no backend e no worker:

```env
OPERATIONS_BACKUP_STATUS_FILE=/ops-status/backup-latest.json
OPERATIONS_RESTORE_STATUS_FILE=/ops-status/restore-latest.json
OPERATIONS_REQUIRE_BACKUP_STATUS=true
OPERATIONS_REQUIRE_RESTORE_STATUS=true
OPERATIONS_RESTORE_MAX_AGE_DAYS=35
```

(recrie backend e worker depois de editar o env-file).

## Papel restrito do banco

API e worker conectam com o papel `filtrovali_app` (`DATABASE_URL`), que só lê e
grava linhas: não é superusuário, não cria nem altera tabelas, não trunca e não
mexe em `_prisma_migrations`. As migrations rodam no serviço `migrate` com o dono
das tabelas (`MIGRATION_DATABASE_URL`, hoje `postgres`). O Compose zera
`MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD` e `STAGING_POSTGRES_PASSWORD` em
backend e worker (o env-file é o mesmo do container do Postgres), então a
credencial do dono só existe no container `migrate`, que termina logo após
aplicar as migrations. `check-database-role.js --require-restricted` reprova se
alguma dessas variáveis estiver preenchida no ambiente da aplicação.

Os GRANTs ficam em `deploy/db/app-role.sql` (idempotente). Ele também define
`ALTER DEFAULT PRIVILEGES`, então tabelas, sequences e funções criadas por
migrations futuras já nascem acessíveis ao papel. O job de CI
`Database least-privilege role` aplica as migrations como dono e roda suítes de
integração (triggers, outbox, advisory locks) como o papel restrito.

Sem `MIGRATION_DATABASE_URL`, o `migrate` usa `DATABASE_URL`. Por isso este
código pode ir ao ar antes da troca de credencial: tudo segue como hoje.

### Ativação (rode no servidor, uma vez)

```bash
cd ~/apps/filtroAPP
# 1. Senha do papel: só [A-Za-z0-9._~-], porque vai na URL de conexão.
install -d -m 700 /root/secrets
openssl rand -hex 32 > /root/secrets/filtrovali_app_db_password
chmod 600 /root/secrets/filtrovali_app_db_password

# 2. Cria o papel e aplica os GRANTs. A saída deve mostrar superuser=f,
#    can_create_in_public=f e tables_missing_grants=0.
deploy/db/apply-app-role.sh --password-file /root/secrets/filtrovali_app_db_password

# 3. Backup do env-file antes de editar.
cp -p backend/.env.production backend/.env.production.bak-$(date +%Y%m%d%H%M)
```

4. Edite `backend/.env.production`:
   - copie a linha atual de `DATABASE_URL` para uma linha nova
     `MIGRATION_DATABASE_URL=...` (mesmo valor, com `postgres`);
   - em `DATABASE_URL`, troque o usuário `postgres` por `filtrovali_app` e a senha
     pelo conteúdo de `/root/secrets/filtrovali_app_db_password`;
   - acrescente `OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE=true`, para o painel de
     operações (e o alerta) acusar se a API voltar a usar o dono.

```bash
# 5. Confere o papel com o env-file novo, sem subir nada.
docker compose --env-file backend/.env.production -f docker-compose.prod.yml run --rm --no-deps \
  backend node scripts/check-database-role.js --require-restricted

# 6. Recria os serviços (env-file novo exige recriar; restart não basta).
#    --force republica o commit atual pelo deploy versionado, com volta automática.
deploy/deploy-prod.sh --force
docker compose --env-file backend/.env.production -f docker-compose.prod.yml logs --tail=80 backend worker \
  | grep -i "privilégios de dono" || echo "ok: sem aviso de papel privilegiado"
```

Depois de restaurar um backup, rode de novo `deploy/db/apply-app-role.sh` (sem
`--password-file` ele só reaplica os GRANTs). `deploy/restore-prod.sh` já faz
isso e, num servidor novo, cria o papel sem senha; nesse caso defina a senha com
`--password-file` antes de subir a API.

Scripts de manutenção rodados com `docker compose ... exec backend node scripts/...`
passam a usar o papel restrito, o que basta para backfills e importações (só
DML). O que precisar de DDL vai numa migration.

### Voltar atrás (rode no servidor)

```bash
cd ~/apps/filtroAPP
# Volta o env-file anterior (DATABASE_URL com postgres) e recria os serviços.
cp -p backend/.env.production.bak-AAAAMMDDHHMM backend/.env.production
docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d backend worker
```

O papel `filtrovali_app` pode ficar no banco: sem uso, não dá acesso a nada. Para
removê-lo:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T postgres \
  psql -U postgres -d filtrovali -v ON_ERROR_STOP=1 \
  -c 'DROP OWNED BY filtrovali_app' -c 'DROP ROLE filtrovali_app'
```

## Falhas de rede no build (`npm ci`)

O build do frontend usa Node 24, exigido por `@zxing/library@0.23.0`.
Os Dockerfiles usam BuildKit com cache persistente do npm e executam
`deploy/npm-ci.sh`. O script aumenta as tentativas de download, evita as
requisições de auditoria durante o build e repete a instalação até três
vezes somente em falhas de rede, com pausas de 10 e 20 segundos.
Erros de lockfile, dependências, autenticação ou integridade interrompem
a instalação imediatamente. Falhas persistentes de rede também encerram
o build com erro.

Se ocorrer `ECONNRESET`, atualize o código no servidor e refaça o build.
Para reduzir downloads simultâneos, execute os serviços em sequência:

```bash
COMPOSE_PARALLEL_LIMIT=1 docker compose --env-file backend/.env.production -f docker-compose.prod.yml build backend nginx worker
```

Após o build concluir, siga o fluxo de subida em produção acima. Se a
falha persistir, verifique o acesso ao registry dentro de um container:

```bash
docker run --rm node:24-alpine npm ping --registry=https://registry.npmjs.org
```

Esse teste verifica a conexão inicial com o registry; não comprova que
os downloads completos estejam estáveis. Investigue a rede de saída,
o DNS ou o proxy do servidor se os downloads continuarem interrompidos.

## Gate de anexos e miniaturas

Sempre que o deploy alterar uploads, anexos, `/relatorios`, miniaturas,
autorização de arquivos ou organização de fotos, trate `ReportAttachment`
como fonte crítica de autorização. Antes de publicar em produção, rode em
homologação com uma cópia do banco e do volume `relatorios`:

```bash
docker compose -f docker-compose.prod.yml exec backend npm run backfill:report-attachments -- --dry-run
docker compose -f docker-compose.prod.yml exec backend npm run audit:report-files
docker compose -f docker-compose.prod.yml exec backend npm run repair:report-file-paths -- --limit=500
```

O deploy só deve seguir se:

- anexos referenciados no JSON tiverem índice `ReportAttachment` compatível;
- `audit:report-files` não mostrar arquivos ausentes que afetem relatórios ativos;
- divergências reparáveis tiverem sido aplicadas ou justificadas;
- casos ambíguos tiverem sido revisados manualmente quando afetarem miniaturas;
- não houver dependência de grants transitórios para anexos já persistidos.

Se houver divergência, corrija primeiro em dry-run e só depois aplique:

```bash
docker compose -f docker-compose.prod.yml exec backend npm run repair:report-file-paths -- --apply --limit=500
```

Após aplicar, rode novamente `audit:report-files`. Mudanças que endurecem
autorização de arquivos não devem remover fallback legado sem esse gate.
Para bloquear o deploy automaticamente quando ainda houver arquivo ausente,
use:

```bash
docker compose -f docker-compose.prod.yml exec backend npm run audit:report-files -- --fail-on-missing
```

## Saúde do backend e chamadas externas

`GET /health` (healthcheck do Docker do `backend` e rota pública via nginx)
executa `SELECT 1` no banco com prazo de `HEALTH_DB_TIMEOUT_MS` (padrão 2000 ms)
e responde:

- `200 {"ok":true,"database":"ok","version":"<sha>"}` com o banco respondendo;
- `503 {"ok":false,"database":"unavailable"|"timeout","version":"<sha>"}` quando
  o banco não responde. Depois de 10 falhas seguidas (intervalo de 15 s) o
  container fica `unhealthy` em `docker compose ps`.

`version` vem de `APP_GIT_SHA` gravado na imagem (ou `unknown`). O resultado é
reaproveitado por 2 s, para que chamadas repetidas à rota pública não virem
carga no banco.

Chamadas a serviços externos têm prazo máximo: Omie (`OMIE_TIMEOUT_MS`, padrão
30000, com até 2 novas tentativas em falha de rede, tempo esgotado ou
502/503/504), ZapSign (`ZAPSIGN_TIMEOUT_MS`, padrão 30000, novas tentativas só
em GET/downloads) e imagens remotas do PDF de relatório
(`REMOTE_IMAGE_TIMEOUT_MS`, padrão 15000; sem resposta, o PDF sai sem a
imagem). Conecta RH, ComercialAPP, PontoMais, OpenAI e o token OAuth2 do SMTP
já tinham prazo próprio.

## Worker e jobs recorrentes

O serviço `worker` (`node src/worker.js`) roda todos os jobs; a API não roda nenhum
(`BACKGROUND_JOBS_IN_API=false` no Compose). Os jobs agendados gravam cada execução
em `JobRun` e usam uma trava em `JobLock` para não rodar duas vezes ao mesmo tempo;
as três filas (pós-aprovação, e-mails de relatório e Data Book) reservam item a item.

| Job (nome em `JobRun`) ou fila | Frequência | Liga quando |
|---|---|---|
| fila de pós-aprovação de RDO (`ReportApprovalPostProcessingJob`) | 10 s | sempre |
| fila `ReportEmailJob` (e-mails de assinatura e liberação) | 10 s | sempre; com `SEND_CLIENT_EMAILS=false` as tarefas ficam pendentes |
| fila do Data Book | 10 s | sempre |
| `assinaturas:finalization` e `assinaturas:file-purge` | 1 min | sempre |
| convites e avisos de conclusão das assinaturas avulsas | 5 min | sempre |
| `commercialapp-proposal-sync` (PDFs e escopo do ComercialAPP) | 1 min | `COMERCIALAPP_API_URL` e `COMERCIALAPP_SERVICE_TOKEN` |
| `conecta-rh` | 5 min | `CONECTA_RH_COMPANY_ID` |
| `pontomais-sync` (inclui a manutenção diária das batidas) | 15 min | `PONTOMAIS_API_TOKEN` |
| `legacy-zapsign-reconciliation` | 15 min | sempre; sem credenciais ZapSign, só registra o aviso |
| `project-workflow-email-alerts` (Efetivo) | 30 min, numa janela do dia | sempre |
| `project-workflow-stage-notifications` (Efetivo: e-mail de avanço de etapa, cadastrado na aba Evolução) | 1 min (só registra quando há fila); limpeza da fila processada com mais de 180 dias a cada 24 h | sempre; sem SMTP ou com `SEND_CLIENT_EMAILS=false` os avisos são descartados com o motivo, sem acumular |
| `survey-reminders`, `signature-reminders`, `monthly-allocation-report` | 1 h | sempre |
| `calibration-reminders` | 1 h; envia só entre 9h e 10h de Brasília | sempre |
| `omie-sync` | `OMIE_SYNC_INTERVAL_MINUTES` (padrão 360) | `OMIE_SYNC_ENABLED=true` e credenciais Omie |
| `operational-alert-check` | `OPERATIONS_ALERT_INTERVAL_MS` (padrão 1 h) | `OPERATIONS_ALERT_JOB_ENABLED=true` |
| retenção de dados (`DataRetentionRun`) | na subida do worker e a cada 24 h | `DATA_RETENTION_JOB_ENABLED=true` |

Na subida, o worker também sincroniza o catálogo do romaneio e passa a recarregar as
regras de visibilidade do Efetivo a cada 5 s. As falhas de job saem por e-mail e
webhook (veja "Alertas por e-mail").

**Healthcheck do worker.** O worker grava a cada 15 s um arquivo de progresso
(`WORKER_HEALTH_FILE`, padrão `/tmp/filtro-worker-health.json`), e
`scripts/check-worker-health.js` o confere. O container fica `unhealthy` quando o
arquivo tem mais de 45 s, quando uma tarefa passa do próprio prazo ou quando, depois dos
primeiros 2 min, nenhuma rodada termina em 2 min. O Docker não reinicia container
`unhealthy`; o `deploy-prod.sh` exige `healthy` na conferência. Para ver o motivo
(rode no servidor):

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T worker \
  node scripts/check-worker-health.js
```

## Propostas na pasta do projeto no SharePoint

A janela "Propostas e PDFs" do Acompanhamento lista as propostas da pasta do
projeto no SharePoint. A pasta vem do PrismaCRM (`GET /sharepoint-folders`); os
arquivos são lidos com um app Microsoft próprio, só leitura (`Sites.Selected`
com permissão `read` no site de arquivos). Esse app é separado do app de e-mail
(`MICROSOFT_*`): trocar o segredo de um não derruba o outro.

| Variável | Valor |
|---|---|
| `SHAREPOINT_TENANT_ID` | ID do locatário (Entra) |
| `SHAREPOINT_CLIENT_ID` | ID do aplicativo de leitura do SharePoint |
| `SHAREPOINT_CLIENT_SECRET` | segredo desse aplicativo |
| `PRISMACRM_FILTROAPP_URL` | `https://prismacrm.filtrovali.com.br/api/filtroapp/v1/production` |
| `PRISMACRM_FILTROAPP_TOKEN` | chave `reader` da API FiltroAPP do PrismaCRM |

Com qualquer uma vazia, a seção não aparece. Sem a permissão no site, a janela
avisa que o FiltroAPP não tem leitura na pasta.

O FiltroAPP pede a pasta pelo ID do projeto e pelo código do projeto (o número da
missão). Projetos cadastrados antes da integração não têm o ID conhecido pelo
Prisma e são encontrados pelo número; um vínculo confirmado pelo Prisma prevalece.

## Observabilidade operacional

O backend expõe `GET /api/operations/status` só para contas ADMIN. A tela é o módulo
**Sincronizações** do hub (`/operacoes`), chamado nesta documentação de painel de
Operações. Ela se atualiza a cada minuto e mostra:

- status geral e a lista de pontos de atenção (`problems`);
- "Deploy, backups e restauração": último deploy, backup local, cópia externa (B2) e
  último teste de restauração, lidos dos arquivos de status montados em `/ops-status`;
- "Abuso e custo": sinais de abuso da janela atual e uso da OpenAI no dia e no mês;
- "Sincronizações e recebimentos": Omie por escopo, último recebimento do banco
  comercial e uso do caminho antigo do webhook do PrismaCRM;
- "Rotinas e monitoramento": os jobs recorrentes com a última execução, as travas
  ativas, a configuração dos alertas (e-mail, webhook, intervalo, repetição) e do
  rastreamento de erros;
- "Privacidade (LGPD)": as exceções da retenção (veja "Retenção LGPD").

A resposta também traz a fila de pós-processamento de aprovação, a última retenção
de dados e o papel do banco em uso. Vira ponto de atenção: job com falha, travado ou
sem execução recente, fila de aprovação com falha, retenção com falha, backup/cópia
externa/restore com falha, velho ou ausente (quando obrigatório), deploy com
`FAILURE`/`ROLLED_BACK`, Omie com erro, recebimento comercial com erro ou parcial, API
com papel de dono (com `OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE=true`), abuso e uso da
OpenAI acima do alerta.

As outras rotas de `/api/operations`:

- `POST /api/operations/client-errors`: pública, recebe erros do navegador (até 60 por
  minuto) e os repassa só ao webhook de rastreamento; responde 202;
- `GET` e `PUT /api/operations/retention-holds`: só ADMIN, listam e gravam as exceções
  da retenção LGPD.

Configuração recomendada em produção:

```env
OPERATIONS_BACKUP_STATUS_FILE=/ops-status/backup-latest.json
OPERATIONS_RESTORE_STATUS_FILE=/ops-status/restore-latest.json
OPERATIONS_REQUIRE_BACKUP_STATUS=true
# false no deploy inicial; true depois do primeiro ensaio de restauração (produção já usa true).
OPERATIONS_REQUIRE_RESTORE_STATUS=false
OPERATIONS_BACKUP_MAX_AGE_HOURS=26
OPERATIONS_RESTORE_MAX_AGE_DAYS=35
# Cópia externa (B2), separada do backup local (deploy/BACKUP.md).
# OPERATIONS_OFFSITE_BACKUP_STATUS_FILE já vem com /ops-status/offsite-latest.json.
OPERATIONS_OFFSITE_BACKUP_MAX_AGE_HOURS=26
OPERATIONS_REQUIRE_OFFSITE_BACKUP_STATUS=true
# Deploy: OPERATIONS_DEPLOY_STATUS_FILE já vem com /ops-status/deploy-latest.json.
# Depois de ativar o papel restrito (seção "Papel restrito do banco"):
OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE=true
OPERATIONS_ALERT_JOB_ENABLED=true
OPERATIONS_ALERT_INTERVAL_MS=3600000
OPERATIONS_ALERT_EMAILS=ti@empresa.example,responsavel@empresa.example
OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES=30
OPERATIONS_ALERT_REPEAT_HOURS=6
# Opcionais (podem ficar vazios quando só o e-mail for usado):
OPERATIONS_ALERT_WEBHOOK_URL=
ERROR_TRACKING_PROVIDER=webhook
ERROR_TRACKING_WEBHOOK_URL=
VITE_ERROR_TRACKING_ENABLED=true
VITE_ERROR_TRACKING_ENDPOINT=
```

### Logs centralizados

Os logs de todos os contêineres vão para o Grafana Cloud (14 dias, com máscara de dado pessoal) e
cada contêiner guarda no máximo 100 MB no servidor. Ativação, buscas, o painel "filtroAPP —
saúde" (`deploy/logs/painel-saude.json`) e problemas comuns em [LOGS.md](LOGS.md).

### Alertas por e-mail

Com `OPERATIONS_ALERT_EMAILS` preenchido, o backend e o worker enviam e-mail
pelo mesmo SMTP/OAuth2 dos demais e-mails do sistema para:

- erros HTTP 5xx, `unhandledRejection` e exceções não tratadas da API e do worker;
- falhas de jobs recorrentes (com o banco fora do ar ou sem conexão livre, as falhas de
  todos os jobs viram um único alerta, com a origem `job.database-unavailable`);
- o job `operational-alert-check`, quando `OPERATIONS_ALERT_JOB_ENABLED=true`: ele
  consulta o mesmo status do painel e avisa qualquer ponto de atenção (backup local
  ou externo com falha ou velho, restore, deploy com falha ou volta, jobs parados ou
  com falha, Omie, banco comercial, papel do banco, abuso e teto da OpenAI).

Os e-mails saem em HTML com versão em texto e, com `APP_URL` definido, trazem o link do
painel (`<APP_URL>/operacoes`). Com `OPERATIONS_ALERT_WEBHOOK_URL`, o status também vai
em JSON para o webhook; com `ERROR_TRACKING_WEBHOOK_URL`, cada erro vai para o webhook
de rastreamento, sem controle de repetição. Os dois webhooks têm prazo de 5 s.

Controle de repetição:

- erros: no máximo um e-mail por tipo de erro e rota/job a cada
  `OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES` (padrão 30). O próximo e-mail informa
  quantas ocorrências iguais foram suprimidas. O controle é em memória, por
  processo: um reinício zera a janela, e API e worker contam separadamente;
- status operacional: um e-mail quando o problema aparece ou muda, outro a cada
  `OPERATIONS_ALERT_REPEAT_HOURS` (padrão 6) enquanto persistir, e um aviso de
  normalização quando some. Esse estado fica no resultado do próprio job no banco.

Os e-mails levam só a primeira linha da mensagem de erro, as linhas `at ...` da
pilha, rota, método, status, request id (o mesmo devolvido no cabeçalho `X-Request-Id` da resposta
5xx e gravado no log como `[http-5xx] requestId=...`), id numérico do usuário,
ambiente e versão (`APP_GIT_SHA`). E-mails e CPFs são mascarados. Erros enviados
pelo navegador para a rota pública `/api/operations/client-errors` nunca geram
e-mail, só vão para o webhook, se houver.

`SEND_CLIENT_EMAILS=false` bloqueia todo e-mail de saída, inclusive os alertas.

Para provar que o alerta chega (pilar 12.1), rode no servidor depois do deploy:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec backend npm run ops:test-alert
```

O comando informa o resultado por canal e sai com código 1 se nenhum entregou.

Depois que o restore periódico estiver agendado e validado, altere
`OPERATIONS_REQUIRE_RESTORE_STATUS=true` (o ensaio é `deploy/restore-drill.sh`,
seção "Ensaio de restauração"; com agenda mensal use
`OPERATIONS_RESTORE_MAX_AGE_DAYS=35`).

O frontend também pode enviar erros não tratados para o backend:

```env
VITE_ERROR_TRACKING_ENABLED=true
```

Se o endpoint padrão `/api/operations/client-errors` não for usado, defina
`VITE_ERROR_TRACKING_ENDPOINT`.

Os scripts `deploy/backup-prod.sh`, `deploy/restore-prod.sh` e
`deploy/restore-drill.sh` escrevem os arquivos de status, e o `deploy/deploy-prod.sh`
escreve `deploy-latest.json`. O compose de produção já monta
`${OPERATIONS_STATUS_DIR:-/root/backups/filtrovali/status}` no backend e no worker em
`/ops-status:ro`; a tarefa manual é criar esse diretório no host e preencher as
variáveis no env-file de produção.

## Abuso e custo (pilar 10)

**Limites nas rotas caras** (por usuário e por IP, janela de 10 minutos, mesma
resposta 429 dos outros limitadores; em `backend/src/lib/rate-limit.js`):

| Categoria | Rotas | Por usuário | Por IP |
|---|---|---|---|
| `document` | PDF/DOCX de RDO, romaneio, checklist, EPI, assinatura, prévia/revisão do Data Book, anexo PDF | 120 | 400 |
| `generation` | gerar Data Book, regenerar RDO, download em lote, PDF de alocação, datasheet técnico e manual de operação | 20 | 60 |
| `export` | exportação de estatísticas, registros da Qualidade, exportação dos dados do titular | 30 | 100 |
| `upload` | fotos/anexos do RDO, PDF manual, anexos PDF, documentos de equipamento | 400 | 1200 |

Esses limites e os do login ficam em memória (zeram num deploy). O limite
diário por usuário da adequação por IA e os tetos da OpenAI ficam no banco.

**Teto da OpenAI no sistema**: `OPENAI_DAILY_TOKEN_BUDGET` (padrão 1.500.000) e
`OPENAI_MONTHLY_TOKEN_BUDGET` (padrão 20.000.000) somam os tokens de entrada e
saída de todos os usuários, com dia e mês no horário de Brasília. Ao chegar a
`OPENAI_BUDGET_ALERT_PERCENT` (80%) sai um e-mail; no teto, a adequação devolve
429 com mensagem amigável até o próximo período. `OPENAI_USER_DAILY_CALLS`
(100) limita as adequações por usuário por dia. **Configure também o limite de
gasto no painel da OpenAI** (Settings → Limits): o repositório não tem como
conferir isso.

**Detecção de abuso**: a API conta falhas de login (total, por IP e por conta
existente; o texto digitado como usuário não é guardado) e respostas 429 por
limitador, grava em lote a cada `ABUSE_MONITOR_FLUSH_MS` na tabela
`UsageCounter` e compara a soma da janela (`ABUSE_WINDOW_MINUTES`) com os
limites `ABUSE_*`. Acima deles: um e-mail por sinal (mesmo controle de repetição
dos erros, `OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES`) e a seção "Abuso e custo"
do painel de Operações fica em "Uso fora do normal". As linhas com IP ficam 30
dias; as da OpenAI, 400 dias. O que fazer com o alerta: `docs/RUNBOOK_INCIDENTES.md`,
"Alerta de abuso ou de custo".

Rode no servidor depois do deploy (a migration `UsageCounter` é aplicada pelo
serviço `migrate`):

```bash
# Opcional: ajustar tetos e limites no backend/.env.production (os padrões já valem).
#   OPENAI_DAILY_TOKEN_BUDGET=1500000
#   OPENAI_MONTHLY_TOKEN_BUDGET=20000000
#   OPENAI_USD_PER_MILLION_TOKENS=<preço médio do modelo>
docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d backend worker
```

## Verificação em duas etapas (2FA)

Contas ADMIN passam a confirmar o login com um código enviado por e-mail (spec
039); contas internas podem ativar em **Minha conta**. Antes do primeiro deploy
com o 2FA, **rode no servidor** e confira que nenhum admin ativo está sem e-mail
(sem e-mail ele não consegue terminar o login):

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T postgres \
  psql -U postgres -d filtrovali -c "SELECT username, name FROM \"User\" WHERE \"accountType\" = 'ADMIN' AND \"isActive\" AND coalesce(trim(email), '') = ''"
```

Cadastre o e-mail de quem aparecer (em **Gestão de contas** ou pedindo à pessoa)
e só então publique (`deploy/deploy-prod.sh`; a migration é só de acréscimos).
Depois do deploy, entre com uma conta admin: o login pede o código, que chega no
e-mail; marque "Lembrar este navegador" para não pedir de novo por 30 dias.

- O envio depende do SMTP de produção (`SEND_CLIENT_EMAILS` não pode estar `false`).
- Emergência (SMTP fora do ar): `scripts/disable-2fa.js --username <conta>` libera
  um login sem código; `TWO_FACTOR_ENFORCEMENT=off` desliga para todos. Passo a
  passo em `docs/RUNBOOK_INCIDENTES.md`, "E-mail fora do ar".
- Na homologação o compose força `TWO_FACTOR_ENFORCEMENT=off` (ela não envia
  e-mails); para testar lá, use `STAGING_TWO_FACTOR_ENFORCEMENT=on` com um SMTP de teste.
- Os desafios e navegadores lembrados vencidos são apagados pela rotina de
  retenção (`DATA_RETENTION_JOB_ENABLED`); IP/navegador da trilha
  `AuthSecurityEvent` são anonimizados após 2 anos.

## Sessão do navegador em cookie (spec 041)

A sessão passa a viajar num cookie `fv_session` (`HttpOnly`, `Secure`,
`SameSite=Strict`) e as escritas exigem o cabeçalho `X-Filtrovali-Request` mais uma
origem permitida (`ALLOWED_ORIGIN`, que produção já define). O nginx repassa
`Cookie`/`Set-Cookie` sem configuração extra. A migration só acrescenta
`UserSession.lastUsedAt`.

**Rode no servidor** — nada além do deploy normal:

```bash
cd ~/apps/filtroAPP && git pull --ff-only && deploy/deploy-prod.sh
```

Ninguém é deslogado: quem estava logado com o token antigo (no `localStorage`)
ganha o cookie no primeiro acesso. A transição termina em
`SESSION_BEARER_BROWSER_UNTIL` (padrão **2026-12-20** em produção); a partir daí o
token de sessão por `Authorization: Bearer` responde 401 `SESSION_BEARER_RETIRED`
e só o cookie vale. Para adiar, acrescente ao `backend/.env.production`, por exemplo,
`SESSION_BEARER_BROWSER_UNTIL=2027-01-15` (ou `never`) e recrie backend e worker.
A API de integração (`/api/integracoes/v1`, tokens `fva_…`) não é afetada.

Conferência no navegador de produção, depois do deploy (DevTools → Application):
cookie `fv_session` com HttpOnly, Secure e SameSite=Strict; `localStorage` sem
`filtrovali-react-token`; uma escrita feita de outra origem recebe 403 `CSRF_*`.

Prazos (opcional, padrões já valem): `SESSION_ABSOLUTE_HOURS=168`,
`SESSION_REMEMBER_DAYS=30`, `SESSION_IDLE_HOURS=12` (sessões paradas além do limite
caem com `SESSION_IDLE` e são apagadas pela rotina de retenção).

## GPS das batidas na Conferência de alocação (spec 043)

A Conferência passa a mostrar onde cada batida do Ponto Mais foi feita, como 4ª fonte
informativa. Também ganha a visão Locais das obras, com conciliação. A coordenada de cada batida
fica 90 dias; depois disso fica só o resumo derivado (cidade, local casado, distância). A
migration `20261130120000_punch_locations_work_sites` só acrescenta tabelas, enums e colunas
anuláveis, sem `DROP`, então a volta de versão continua compatível.

**Ordem**: primeiro o Precifica, depois o filtroAPP.

1. **Precifica.** Publique a versão com a rota `POST /api/integrations/filtroapp/localizacoes`,
   o `geo` do destino e a tela "Localizado em…", pelo deploy normal dele. Não há migração. A
   rota usa o mesmo `FILTROAPP_API_TOKEN` já configurado. Com `GOOGLE_MAPS_MODE=off`, ela responde
   sem coordenada, e o filtroAPP segue só com os locais cadastrados à mão.
2. **filtroAPP.** O deploy normal aplica a migration e rebuilda backend, worker e frontend.
   `COMERCIALAPP_API_URL` e `COMERCIALAPP_SERVICE_TOKEN` são os mesmos de hoje.

**Rode no servidor:**

```bash
cd ~/apps/filtroAPP && git pull --ff-only && deploy/deploy-prod.sh
```

**Preenchimento inicial.** É automático: na primeira manutenção diária do job do Ponto Mais
(worker), o app busca as batidas desde 25/11/2026 e em seguida prepara as sugestões de locais.
Para conferir (rode no servidor):

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T postgres \
  psql -U postgres -d filtrovali -c 'SELECT "punchLocationsBackfilledAt", "workSitesPreparedAt", "workSiteObservationsAt", "lastPunchPurgeDate" FROM "PontoSyncState";'
```

`punchLocationsBackfilledAt` preenchido quer dizer que o preenchimento terminou. Os avisos da
preparação (endereço não localizado, cota) ficam em `workSitesPreparationWarnings` e também
aparecem na visão Locais. Com mais de 25 endereços pendentes, a preparação continua nos dias
seguintes; o botão "Atualizar sugestões" antecipa.

**Contingência**, só se o preenchimento falhar dias seguidos. É idempotente e respeita o corte de
90 dias. Primeiro rode sem `--apply` (só conta) e depois com ele (rode no servidor):

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T backend \
  node scripts/pontomais-punch-locations-backfill.mjs --from 2026-11-25
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T backend \
  node scripts/pontomais-punch-locations-backfill.mjs --from 2026-11-25 --apply
```

**Calibração**, depois de cerca de 2 semanas de uso. O relatório é somente leitura e sai em JSON
agregado, sem nomes nem coordenadas: estados por semana, acerto do selo "GPS aqui", distâncias e
conciliações por tipo. Os números servem para revisar os limiares de
`backend/src/lib/work-sites/thresholds.js`. Rode no servidor:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T backend \
  node scripts/allocation-review-location-calibration.mjs --from 2026-12-01 --to 2026-12-14
```

A comunicação aos colaboradores sobre o uso da localização fica com o DP.

## Retenção LGPD

O worker roda um job diário de retenção quando `DATA_RETENTION_JOB_ENABLED=true`. A rotina base só apaga sessões e
tokens expirados e logs da API com mais de `API_TOKEN_LOG_RETENTION_DAYS`, e anonimiza IP/User-Agent antigos
(auditoria após 2 anos, pesquisa após 1 ano). Rascunhos de RDO nunca são apagados pelo job. Alvos que anonimizam
conteúdo têm flag própria e só rodam com a rotina base ligada:

| Flag | O que faz |
|---|---|
| `COLLABORATOR_RETENTION_ENABLED` | Colaboradores inativos com `terminationDate` há mais de 5 anos: apaga e-mail, observação do Efetivo, imagem de assinatura, ausências, apelidos/vínculos do ponto e os dados pessoais dos eventos brutos do Conecta RH; nome/CPF/matrícula só ficam quando há EPI ou RDO vinculados. Pula colaboradores com exceção em `DataRetentionHold`. |
| `PROJECT_FILE_RETENTION_ENABLED` | Projetos arquivados cujo encerramento (a data mais recente entre a finalização no módulo Relatórios, a data de término e o último RDO) passou de 10 anos: remove do JSON dos RDOs as referências a fotos da pasta do próprio projeto, apaga os PDFs anexados (`ReportPdfAttachment`) e os arquivos correspondentes em `/data/relatorios`. Mantém RDOs, PDFs emitidos/assinados (`ReportVersion`), assinaturas, Data Book e certificados de calibração. Pula projetos com exceção. Arquivo que não puder ser apagado fica no log do worker e em `filesFailed`. |
| `SURVEY_RESPONSE_RETENTION_ENABLED` | Pesquisas respondidas (ou enviadas sem resposta) há mais de 2 anos: apaga e-mail, notas de acompanhamento e respostas de texto livre; mantém NPS/escala/escolhas. |

Cada execução fica em `DataRetentionRun` (contagens no `summary.lgpd`). Sempre simule antes de ligar uma flag
(rode no servidor; a saída só traz contagens e ids):

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T backend npm run retention:dry-run
```

Exceções (projeto com contrato que exige guarda maior, colaborador com processo): marque no painel de Operações, seção
"Privacidade (LGPD)", pelo código do projeto ou do colaborador, com o motivo (mínimo de 3 caracteres). A tela usa
`GET`/`PUT /api/operations/retention-holds` (só ADMIN); o `PUT` recebe
`{"kind": "project" | "collaborator", "code": "...", "hold": true | false, "reason": "..."}`, devolve 404 para código
inexistente e, com `hold: false`, remove a exceção. Alternativa por SQL (rode no servidor, como dono do banco):

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T postgres \
  psql -U postgres -d filtrovali -c "INSERT INTO \"DataRetentionHold\" (id, kind, \"targetId\", reason, \"updatedAt\") SELECT 'hold_' || id, 'COLLABORATOR', id, 'motivo', now() FROM \"Collaborator\" WHERE code = 'CODIGO' ON CONFLICT DO NOTHING;"
```

Depois de editar o `.env.production`, recrie backend e worker
(`docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d backend worker`).

## Guarda das fichas de EPI

Fichas de entrega de EPI assinadas (`EpiRecord` com assinatura) e as solicitações
de assinatura assinadas (`EpiSignatureRequest`, com PDF e hashes) são guardadas por
**20 anos** a partir da entrega/assinatura (NR-6, item 6.6.1 "h"; NR-1/PGR;
`LGPD_COMPLIANCE.md` — interpretação a revisar com o jurídico).

- A API recusa excluir ou alterar EPI assinado (409, `EPI_SIGNED_HISTORY_LOCKED`);
  o caminho é **arquivar**. EPI não assinado continua podendo ser removido.
- A migration `20261119150000_epi_signed_history_guard` repete a regra no banco:
  `DELETE`, `TRUNCATE` e `UPDATE` que apague ou troque a evidência (data, imagem,
  PDF e hashes da assinatura) falham com `EPI_SIGNED_HISTORY_LOCKED`. Vale também
  para o papel `postgres` e para scripts.
- A rotina de retenção LGPD não apaga fichas de EPI (o teste
  `backend/test/epi-signed-history-guard.test.js` verifica).

**Exceção** (ordem judicial, correção de um registro criado por engano e
documentada, ou registros com mais de 20 anos que não saem sozinhos): só com
registro do motivo e dentro de uma transação, como dono do banco. **Rode no
servidor**, depois do backup:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U postgres -d filtrovali <<'SQL'
BEGIN;
SET LOCAL filtrovali.epi_history_override = '<motivo e referência do pedido>';
-- comando revisado aqui, ex.: DELETE FROM "EpiRecord" WHERE id = '<id>';
COMMIT;
SQL
```

Registre o motivo e o que foi alterado em `docs/incidentes/`. A anonimização da
homologação (`deploy/db/anonymize-staging.sql`, `deploy/sync-staging.sh`) usa a
mesma exceção, só na cópia descartável.

## Certificado

O TLS e o domínio legado ficam no Caddy do `infra-proxy`, não neste nginx (que atende
qualquer nome em HTTP, `server_name _`). O Caddy emite e renova os certificados de
`app.filtrovali.com.br` e `relatorios.filtrovali.com.br`; o domínio legado redireciona
para o principal ([INFRA-PROXY.md](INFRA-PROXY.md)). Certificado vencido ou sem
renovar: veja os logs do Caddy (`docker logs --since 1h infra-proxy-caddy`) e o
`RUNBOOK.md` do `infra-proxy`.

Os volumes `filtrovali_certs` e `filtrovali_certbot_www` são da época do Certbot. O
Compose ainda os monta no nginx (por isso precisam existir), mas o `default.conf`
atual não os usa; o backup continua arquivando `filtrovali_certs`.

## Visita técnica na Conferência de alocação

- **Antes de publicar:** avisar o Conecta. `GET /efetivo/conferencia/alocacoes` passa a
  devolver `kind: "VISITA_TECNICA"` e o campo `technicalVisit` assim que alguém registrar a
  primeira visita, e um consumidor estrito rejeita valor desconhecido
  (`docs/INTEGRACAO_CONECTA_ALOCACOES.md`).
- Migration `20261229120000_allocation_review_technical_visit`: só acrescenta tabela, coluna e
  valor de enum. Reconstruir backend, worker e frontend.
- Voltar a versão do backend depois de haver visitas registradas quebra a leitura desses dias,
  porque o Prisma antigo não conhece o valor do enum. Antes, troque-os por outra situação.
- A rotina `allocation-review-visit-link` roda a cada 15 minutos no worker e vincula as visitas às
  missões novas. O resultado (`linked`/`pending`) fica no histórico de jobs.

## Backup

A rotina automática está no **crontab de `root` da VPS**, fora do Compose.
Configuração conferida em **25/11/2026**, com o servidor em `Etc/UTC`:

- cópia completa local às **00h, 03h, 08h, 13h, 18h e 23h UTC**;
- cópia completa diária para `b2://filtrovali-backups/daily` às **02h UTC**;
- cópia completa mensal para `b2://filtrovali-backups/monthly`, no dia **1 às 01h UTC**;
- ensaio de restauração em container descartável, no dia **2 às 04h30 UTC**.

As três rotinas de backup executam `/usr/local/sbin/filtroapp-backup-run`, que
carrega `/root/.config/filtroapp-backup/env` e chama `deploy/backup-prod.sh`.
Cada execução completa inclui dump PostgreSQL, relatórios, certificados, o
volume de dados do Caddy, os `.env` cifrados (`segredos.tar.gz.enc`) e checksums.
A senha que abre os segredos fica em `/root/.config/filtroapp-backup/segredos.senha`
e no cofre; numa mudança de servidor, ela é instalada antes de tudo (veja
[BACKUP.md › Senha dos segredos](BACKUP.md#senha-dos-segredos-onde-fica)). O Caddyfile e
os arquivos de `/root/.config/filtroapp-backup/` continuam fora do backup.
Toda execução grava `status/backup-latest.json`; diário e mensal gravam também
`status/offsite-latest.json`, que o painel usa para o cartão "Cópia externa (B2)".

A rotina local mantém até duas pastas com timestamp após sucesso; diário e
mensal deixam somente a pasta da própria execução no host após upload
bem-sucedido. O B2 oculta os uploads de `daily/` após 7 dias e os de `monthly`
após 60 dias, excluindo-os um dia depois de ocultar. Não há envio horário ao B2
nem snapshot EBS configurado por esses scripts.

Os volumes `filtrovali_pgdata` e `filtrovali_relatorios` são persistência local.
Horários em Brasília, linhas exatas do cron, retenção, status observado,
credenciais e procedimentos de recuperação estão em [BACKUP.md](BACKUP.md).
