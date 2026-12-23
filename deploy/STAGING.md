# Homologação

Ambiente de validação entre desenvolvimento e produção. Roda a mesma stack de prod
(Postgres + backend + worker + Nginx) com snapshot de produção **anonimizado** antes de ficar visível,
e-mails para clientes bloqueados e acesso restrito por IP.

## Arquivos do ambiente

| Arquivo | Função |
|---|---|
| `docker-compose.staging.yml` | Stack isolada de homologação |
| `backend/.env.staging` | Único arquivo de configuração — backend e senha do Postgres (gitignored) |
| `deploy/nginx/staging.conf` | Nginx com restrição de acesso por IP |
| `deploy/nginx/15-staging-allowlist.sh` | Gera a lista de IPs autorizados a partir do ambiente |
| `Caddyfile` no repositório externo `infra-proxy` | Rota HTTPS no proxy compartilhado da VPS; veja [INFRA-PROXY.md](INFRA-PROXY.md) |
| `deploy/sync-staging.sh` | Sincronização diária do banco com prod |

## URL

```
https://filtrostaging.filtrovali.com.br
```

Crie o registro DNS `A` de `filtrostaging.filtrovali.com.br` apontando para o IP
público da VPS. Se publicar `AAAA`, o IPv6 também precisa alcançar essa VPS.
Faça isso antes de recarregar o Caddy para permitir a emissão do certificado.

O `infra-proxy-caddy` compartilha a rede externa `proxy-net` com o Nginx de staging
e termina TLS nas portas públicas `80/443`. O Caddy emite e renova o certificado e
redireciona HTTP para HTTPS. O Nginx, o backend e o Postgres de staging não publicam
portas no host; banco e backend continuam somente na rede `filtrovali-staging-net`.

## Restrição de acesso

Preencha `STAGING_ALLOWED_IPS` em `backend/.env.staging` com os IPs públicos de saída
do escritório/VPN ou CIDRs autorizados, separados por vírgula ou espaço:

```env
# Exemplos de documentação: substitua pelos endereços reais.
STAGING_ALLOWED_IPS=203.0.113.10,198.51.100.0/24
```

Se usar espaços no valor, envolva-o em aspas, pois `sync-staging.sh` também carrega
esse arquivo como shell: `STAGING_ALLOWED_IPS="203.0.113.10 198.51.100.0/24"`.

O entrypoint do Nginx gera `/etc/nginx/staging-allowed-ips.conf`. Sem a variável,
somente loopback é permitido e todo acesso externo recebe `403`. Endereços inválidos
impedem a inicialização do Nginx. A lista também aceita IPv6.

O Nginx confia no `X-Forwarded-For` somente quando a conexão vem do container
`infra-proxy-caddy`, para aplicar a restrição ao visitante. O proxy deve receber as
conexões diretamente; colocar uma CDN/proxy adicional à frente exige configurar
explicitamente a cadeia de proxies confiáveis antes de usar essa lista.

Depois de alterar a lista, recrie somente o Nginx:

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml up -d --no-deps --force-recreate nginx
```

A porta `8080` deixa de atender. Remova sua antiga regra no firewall e mantenha
`80/443` acessíveis ao Caddy, inclusive para validação e renovação dos certificados.
O controle de acesso do staging é feito no Nginx por domínio, pois essas portas são
compartilhadas com produção e os outros apps da VPS.

## Configuração inicial (uma vez no servidor)

### 1. Preencher o arquivo de configuração

```bash
nano backend/.env.staging
```

Substitua todos os valores `CHANGE_ME`. A senha do banco —
`STAGING_POSTGRES_PASSWORD` — deve aparecer duas vezes no arquivo: uma como
variável explícita (usada pelo compose ao inicializar o Postgres) e outra dentro do
`DATABASE_URL` (usada pelo backend para conectar). Mantenha os dois valores iguais.
Depois de ativar o papel restrito (seção "Papel restrito do banco"), a senha do
`postgres` passa a ficar em `MIGRATION_DATABASE_URL` e `DATABASE_URL` usa
`filtrovali_app`.
Defina também um login exclusivo de homologação, que será recriado pelo sync após
invalidar as credenciais vindas do dump de produção:

```
STAGING_POSTGRES_PASSWORD=escolha-uma-senha-forte
DATABASE_URL="postgresql://postgres:escolha-uma-senha-forte@postgres:5432/filtrovali?schema=public"
APP_URL=https://filtrostaging.filtrovali.com.br
ALLOWED_ORIGIN=https://filtrostaging.filtrovali.com.br
TRUST_PROXY=uniquelocal
STAGING_ALLOWED_IPS=203.0.113.10
SURVEY_TOKEN_SECRET=segredo-longo-para-homologacao
SIGNATURE_TOKEN_SECRET=outro-segredo-longo-para-homologacao
STAGING_ADMIN_USERNAME=staging-admin
STAGING_ADMIN_PASSWORD=outra-senha-forte
```

Confirme que `SEND_CLIENT_EMAILS=false` está presente. Nunca altere para `true`
em homologação: mesmo anonimizado, o banco contém dados operacionais de clientes
(projetos, serviços, textos de RDO).

Para observabilidade operacional, crie o diretório de status no host:

```bash
mkdir -p /root/backups/filtrovali-staging/status
```

O `docker-compose.staging.yml` monta esse diretório em `/ops-status:ro` no backend e worker
por padrão. Para usar outro caminho no host, defina `STAGING_OPERATIONS_STATUS_DIR`
no env-file usado pelo Compose.

Configuração inicial recomendada:

```env
OPERATIONS_BACKUP_STATUS_FILE=/ops-status/backup-latest.json
OPERATIONS_RESTORE_STATUS_FILE=/ops-status/restore-latest.json
OPERATIONS_REQUIRE_BACKUP_STATUS=false
OPERATIONS_REQUIRE_RESTORE_STATUS=false
OPERATIONS_BACKUP_MAX_AGE_HOURS=26
OPERATIONS_RESTORE_MAX_AGE_DAYS=30
OPERATIONS_ALERT_JOB_ENABLED=true
OPERATIONS_ALERT_INTERVAL_MS=3600000
OPERATIONS_ALERT_WEBHOOK_URL=https://seu-monitoramento.example/webhook
ERROR_TRACKING_PROVIDER=webhook
ERROR_TRACKING_WEBHOOK_URL=https://seu-monitoramento.example/errors
VITE_ERROR_TRACKING_ENABLED=true
VITE_ERROR_TRACKING_ENDPOINT=
```

Depois que o restore periódico de staging estiver agendado e escrevendo
`restore-latest.json`, altere `OPERATIONS_REQUIRE_RESTORE_STATUS=true`.

Se o volume `filtrovali_staging_pgdata` for removido, o Postgres inicializa do zero
e exige `STAGING_POSTGRES_PASSWORD` preenchido. O script de sync aborta antes de subir
o container se essa variável estiver vazia.

### 2. Confirmar o proxy compartilhado

O `infra-proxy-caddy` já deve estar rodando e a rede `proxy-net` deve existir:

```bash
docker inspect infra-proxy-caddy --format '{{.State.Status}}'
docker network inspect proxy-net --format '{{.Name}}'
```

Se for uma VPS nova, prepare o proxy conforme [INFRA-PROXY.md](INFRA-PROXY.md) e o
`RUNBOOK.md` do repositório independente `infra-proxy` (checkout sugerido:
`../infra-proxy`, relativo à raiz do filtroAPP). O Nginx resolve o nome do Caddy ao
iniciar para determinar o proxy confiável.

### 3. Subir o ambiente pela primeira vez

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml up -d --build
```

### 4. Publicar a rota no Caddy existente

O Caddy é único na VPS. Descubra o arquivo que fornece sua configuração:

```bash
PROXY_CADDYFILE="$(docker inspect infra-proxy-caddy --format '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}')"
printf '%s\n' "$PROXY_CADDYFILE"
```

Atualize o `Caddyfile` no repositório independente `infra-proxy`, no checkout que
fornece o arquivo montado, preservando as rotas dos demais apps. Se a montagem
ainda aponta para o antigo checkout do filtroAPP, faça primeiro a migração de
[INFRA-PROXY.md](INFRA-PROXY.md). Atualizar o checkout de staging não publica
alterações no proxy. A rota a manter no repositório externo é:

```caddyfile
filtrostaging.filtrovali.com.br {
    reverse_proxy filtrovali-staging-nginx:80
}
```

Valide e recarregue o proxy existente. A leitura por stdin usa o arquivo atualizado
mesmo quando o Git substitui o inode de um arquivo montado individualmente:

```bash
docker exec -i infra-proxy-caddy caddy validate --config - --adapter caddyfile < "$PROXY_CADDYFILE"
# Execute somente se a validação acima passar.
docker exec -i infra-proxy-caddy caddy reload --config - --adapter caddyfile < "$PROXY_CADDYFILE"
docker logs --since 5m infra-proxy-caddy
```

Não suba outro stack de proxy a partir do checkout de staging. A recarga mantém
os demais domínios no proxy existente.

### 5. Popular o banco (somente na configuração inicial)

**Opção A — seed limpo** (sem dados reais):

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml exec backend npx prisma db seed
```

**Opção B — restaurar o último snapshot de produção** (recomendado):

```bash
./deploy/sync-staging.sh
```

## Migrar o staging existente de HTTP para HTTPS

1. Cadastre o DNS e aguarde sua resolução para a VPS.
2. Antes de atualizar o checkout de staging, copie os IPs/CIDRs de sua lista local
   em `deploy/nginx/staging.conf` para `STAGING_ALLOWED_IPS` no `.env.staging`.
   Preserve também qualquer outra configuração local antes do `git pull`.
3. Atualize o checkout com esta versão e ajuste `APP_URL`, `ALLOWED_ORIGIN` e
   `TRUST_PROXY` conforme o exemplo acima, mantendo os demais segredos do ambiente.
4. Execute a subida com `--build` da etapa 3 e a recarga do proxy da etapa 4.
   O banco existente é mantido; não é necessário executar seed ou sync para migrar HTTPS.
5. Atualize consumidores que chamam `http://IP:8080` para
   `https://filtrostaging.filtrovali.com.br`, incluindo o destino do exportador do
   ComercialAPP (`STAGING_FILTROAPP_API_URL`). O IP público de saída de cada consumidor
   também deve estar em `STAGING_ALLOWED_IPS`.
6. Remova a regra antiga da porta `8080` no firewall.

`COMERCIALAPP_API_URL` aponta para o outro app. Se ele continuar em HTTP, mantenha
`COMERCIALAPP_ALLOW_STAGING_HTTP=true` no filtroAPP até migrar esse produtor também.

### Verificação

De uma máquina cujo IP está autorizado:

```bash
# Certificado válido, cabeçalho X-Environment: staging e os mesmos cabeçalhos de
# segurança de produção (CSP, HSTS sem preload, X-Frame-Options, nosniff...).
curl -I https://filtrostaging.filtrovali.com.br/
# Redirecionamento para HTTPS.
curl -I http://filtrostaging.filtrovali.com.br/
curl --fail https://filtrostaging.filtrovali.com.br/health
# Nginx de staging sem portas publicadas.
docker port filtrovali-staging-nginx
```

Confirme login e um upload no navegador. De um IP fora da lista, a URL HTTPS deve
retornar `403`, inclusive ao enviar `X-Forwarded-For: 127.0.0.1` manualmente.

O Nginx resolve o IP do Caddy ao iniciar/recarregar. Se o container do proxy for
recriado e mudar de IP, recarregue o Nginx para renovar essa confiança:

```bash
docker exec filtrovali-staging-nginx nginx -s reload
```

### Teste isolado do proxy

```bash
python3 deploy/test-staging-https.py
```

O teste usa uma configuração de proxy exclusiva de teste, containers e rede
descartáveis, sem portas no host, sem banco e sem contatar autoridades de
certificação públicas. Valida o contrato do filtroAPP: TLS com uma CA local,
rotas, restrição de IP, headers encaminhados, cabeçalhos de segurança, redirecionamento HTTP e os domínios
de produção/legado. Também roda no job Docker do CI, sem precisar clonar o
repositório `infra-proxy`.

Para validar o Caddyfile compartilhado real, inclusive a rota do ComercialAPP
após reiniciar o proxy, use o teste no repositório externo:

```bash
FILTROAPP_DIR="$PWD" python3 ../infra-proxy/test-filtroapp-https.py
```

## Sincronização diária com produção

O script `deploy/sync-staging.sh` restaura o último snapshot de backup de prod num banco
**temporário**, anonimiza esse banco com `deploy/db/anonymize-staging.sql` e só então o
troca pelo banco de homologação. Depois aplica migrations, substitui o volume de relatórios
por artefatos sintéticos e executa um scrub complementar antes de subir backend/worker/Nginx.

### Anonimização (LGPD)

`deploy/db/anonymize-staging.sql` roda numa transação, no banco temporário:

- **apaga** sessões, tokens de reset/e-mail/preferência, rascunhos de RDO, a fila de e-mails
  de relatórios, os logs de requisições da API e os pedidos de edição de manutenção
  (`MaintenanceEditRequest`, cujo antes/depois cita a equipe pelo nome);
- **remove ou troca por fictício**: CPF, e-mails, telefones, contatos de clientes, assinaturas
  (imagens), IP e navegador, comentários e observações sobre pessoas (ausências, Efetivo,
  revisão de alocação), nomes de signatários, motorista e placa, pedidos de titulares;
- **matrícula e nomes do Ponto** viram hash com sal aleatório por execução: as ligações
  entre colaborador e Ponto continuam, mas o valor original não pode ser recuperado;
- **Conecta RH** (`ConectaRhAggregate.data`, que traz CPF e salários) e o `rawPayload` do Omie
  viram `{}`;
- **fornecedores do Omie** (`OmieSupplier`): o nome de pessoa física vira "Fornecedor <código>";
  empresas (CNPJ) ficam como estão;
- **pesquisa de satisfação**: e-mails e texto livre das respostas removidos; as notas ficam;
- **avisos de avanço de etapa da Evolução** (`ProjectWorkflowStageSubscription` e a fila de envio):
  e-mails avulsos, nomes e o token do link de desativação trocados por fictícios;
- **links públicos por token** (anexos, certificados, estoque, qualidade, catálogo) e
  verificadores de credenciais de API são trocados, para que nenhum link ou token de
  produção funcione a partir da homologação.

**Trava:** se o banco tiver coluna de texto/JSON com nome de dado pessoal (CPF, e-mail,
telefone, token, IP, assinatura…), preenchida e sem regra no SQL, a anonimização falha, o
sync aborta e a homologação continua com o banco anterior. Isso vale também para colunas
que só existem no schema de produção. No CI, `backend/test/staging-anonymization-coverage.test.js`
confere o `schema.prisma` contra o SQL, e o job "Database least-privilege role (PostgreSQL)"
roda o SQL contra dados fictícios (`deploy/db/test-anonymize-staging.sh`).
Ao criar uma coluna com dado pessoal, inclua-a em `_anon_plan` (ou em `_anon_allow`, com motivo).

O log do sync mostra, por tabela e coluna, quantas linhas foram alteradas.

**Fica como está (dado operacional):** projetos, serviços, textos e campos dos RDOs,
equipamentos, estoque, custos e notas operacionais de projeto. Nomes de pessoas citados
dentro do texto livre dos RDOs não são reescritos.

### Scrub complementar (depois das migrations)

- apaga sessões, tokens de reset/e-mail e tokens de preferência de notificação;
- invalida senhas de usuários restaurados de produção;
- remove tokens públicos de assinatura, pesquisa, certificado e validação;
- expira solicitações pendentes com link público;
- mascara de novo nomes, CNPJs, e-mails e contatos de clientes nos projetos (defesa em profundidade);
- troca referências de PDFs, DOCX, anexos e certificados para arquivos mockados em `_staging_mock`;
- recria o usuário `STAGING_ADMIN_USERNAME` com a senha/hash de staging.

Se `STAGING_ADMIN_PASSWORD` ou `STAGING_ADMIN_PASSWORD_HASH` não estiver configurado, ou se
`deploy/db/anonymize-staging.sql` não existir, o sync falha fechado antes de restaurar qualquer coisa. Ele detecta se o
ambiente está rodando ou parado e age de acordo:

- **Ambiente parado**: sobe o banco, restaura o snapshot no banco temporário, anonimiza, troca, builda backend/worker/Nginx, roda migrations, cria arquivos mockados, faz o scrub complementar, desliga tudo.
- **Ambiente rodando**: para backend, worker e Nginx, restaura o snapshot no banco temporário, anonimiza, troca, builda, roda migrations, cria arquivos mockados, faz o scrub complementar, recria os serviços.

API e worker ficam parados durante a substituição do banco. Se a falha acontecer antes
da troca (restore ou anonimização), o banco temporário é descartado e os serviços que
estavam rodando são religados com o banco anterior. Se acontecer depois (migration ou
scrub complementar), o fluxo para sem reiniciar os serviços: não inicie o worker
manualmente antes de resolver a falha e concluir o sync.

O diretório apontado por `latest` é resolvido uma vez no início da execução. Banco e
backup metadata sempre vêm desse mesmo diretório, mesmo que o backup de produção
atualize o symlink durante o sync. O dump `.gz` é validado antes de qualquer mutação e
restaurado primeiro em um banco temporário com `ON_ERROR_STOP`; o banco de staging só é
trocado após o restore completo retornar sucesso.

O build é feito por padrão para garantir que migrations, backend, worker e bundle React do Nginx
usem o código atual do branch. Para pular o build em um caso excepcional:

```bash
BUILD_SERVICES=false ./deploy/sync-staging.sh
```

O arquivo `relatorios.tar.gz` de produção não é restaurado em homologação. Mesmo que
`RESTORE_REPORTS=true` seja definido por engano, o script ignora a extração e recria
somente PDFs, DOCX e anexos sintéticos para validar os fluxos de download sem publicar
conteúdo real de produção.

### Agendamento no crontab (03h da manhã)

```bash
crontab -e
```

```cron
0 3 * * * /root/apps/filtroAPP-staging/deploy/sync-staging.sh >> /root/logs/sync-staging.log 2>&1
```

Crie o diretório de log se necessário:

```bash
mkdir -p /root/logs
```

O script de backup de prod deve rodar antes das 03h (recomendado às 02h). O sync usa
o symlink `latest` criado pelo backup — se o backup falhar, o sync usa o último backup
disponível e emite um aviso no log se tiver mais de 48 horas.

### Notificações por Telegram (opcional)

Mesmas variáveis do script de backup:

```cron
0 3 * * * TELEGRAM_TOKEN=xxx TELEGRAM_CHAT_ID=yyy /root/apps/filtroAPP-staging/deploy/sync-staging.sh >> /root/logs/sync-staging.log 2>&1
```

## Subida e parada manuais

### Paridade de recursos com produção

O Compose separa os jobs da API (`BACKGROUND_JOBS_IN_API=false`) e usa os mesmos
limites, pools, parâmetros de PostgreSQL e healthchecks do Compose de produção:

| Serviço | Limite de CPU | Limite de RAM | Pool |
| --- | ---: | ---: | ---: |
| API | 1,5 | 2 GiB | 8 |
| Worker | 0,75 | 1,5 GiB | 2 |
| PostgreSQL | 1,25 | 2 GiB | — |
| Nginx | 0,25 | 256 MiB | — |

São tetos por container, não reservas nem garantia de CPU disponível no host.
Staging e produção ainda disputam os recursos da mesma VPS com os demais apps.
`BACKEND_DATABASE_CONNECTION_LIMIT` e `WORKER_DATABASE_CONNECTION_LIMIT` alteram
os pools; a variável genérica antiga `DATABASE_CONNECTION_LIMIT` do env-file é
sobrescrita pelo Compose. Manter os defaults para a comparação. A API e o worker
usam `.env.staging`, relatórios de staging e `SEND_CLIENT_EMAILS=false` explícito.

Para migrar uma instalação que ainda roda jobs dentro da API, após atualizar o
checkout e conferir os segredos e flags existentes, **rode no servidor**:

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml config -q
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml build migrate backend worker nginx
# Interrompe staging durante a troca da API e do banco; preserva os volumes.
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml stop backend worker nginx
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml up -d --wait postgres
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml run --rm --no-deps migrate
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml up -d --wait --wait-timeout 180 backend worker nginx
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml ps
```

Execute a próxima linha apenas se a anterior passar. O PostgreSQL será recriado
com seus parâmetros e `pg_stat_statements` pré-carregado. Esse fluxo de publicação
não precisa de seed nem de sincronização/restauração do banco. O worker inicia
somente após banco e API saudáveis. Para rollback, retornar o Compose e as imagens
juntos, parando o worker antes de reativar uma API antiga com jobs internos.

Antes do aceite, repetir a navegação e a medição com os limites aplicados; observar
memória, OOM, reinícios, progresso dos jobs e fila do pool. A API de staging sem
limite chegou a 2,20 GiB em 12/11; a coleta local de configuração não comprova que
o conjunto real ficará dentro de 2 GiB. Não ampliar o orçamento para fazer o teste
passar. Confirmar `pg_stat_statements` consultável e `/health` saudável; a saúde do
Nginx é verificada separadamente em `/nginx-health`, preservando a allowlist.

### Operação rotineira

```bash
# Subir
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml up -d

# Parar (mantém volumes — dados preservados)
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml down

# Rebuild após mudança de código
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml up -d --build
```

## Migrations

As migrations rodam no serviço one-shot `migrate` (`npx prisma migrate deploy`),
que o Compose executa antes de iniciar o backend (mesmo comportamento de prod).
O script de sync também o executa explicitamente após restaurar o banco,
garantindo que migrations do branch atual sejam aplicadas sobre o dump de prod.

Para aplicar manualmente sem reiniciar o backend:

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml run --rm --no-deps migrate
```

Se a versão do Docker Compose do servidor recusar `up --wait` por causa do
`migrate` já encerrado, rode `up -d` e confira com `ps`; o `migrate` aparece como
`exited (0)`.

## Papel restrito do banco

Homologação segue o mesmo modelo de produção (veja `deploy/PRODUCTION.md`,
"Papel restrito do banco"): `DATABASE_URL` com `filtrovali_app` e
`MIGRATION_DATABASE_URL` com `postgres`. O sync cria o papel sem senha antes de
restaurar o dump de produção (o dump traz GRANTs para ele) e reaplica
`deploy/db/app-role.sql` depois das migrations. Para ativar, **rode no servidor**:

```bash
cd ~/apps/filtroAPP
install -d -m 700 /root/secrets
openssl rand -hex 32 > /root/secrets/filtrovali_staging_app_db_password
chmod 600 /root/secrets/filtrovali_staging_app_db_password
deploy/db/apply-app-role.sh --staging --password-file /root/secrets/filtrovali_staging_app_db_password
cp -p backend/.env.staging backend/.env.staging.bak-$(date +%Y%m%d%H%M)
# Edite backend/.env.staging: MIGRATION_DATABASE_URL = DATABASE_URL atual (postgres);
# DATABASE_URL com filtrovali_app e a senha do arquivo acima.
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml run --rm --no-deps \
  backend node scripts/check-database-role.js --require-restricted
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml up -d --build backend worker nginx
```

## Comandos úteis

Acompanhar logs em tempo real:

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml logs -f
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml logs -f backend
```

Acessar o banco diretamente:

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml exec postgres psql -U postgres -d filtrovali
```

Verificar status dos containers:

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml ps
```

Inspecionar log do último sync:

```bash
tail -50 /root/logs/sync-staging.log
```

## Destruir e recriar do zero

Remove containers, redes e volumes de homologação sem tocar em prod:

```bash
docker compose --env-file backend/.env.staging -f docker-compose.staging.yml down -v
```

Em seguida, repita a etapa de subida inicial.

## O que homologação não substitui

- **Testes automatizados** (`npm test`) — devem passar antes de qualquer merge.
- **`EXPLAIN ANALYZE`** para validar índices — requer o banco real de prod em horário
  de baixo tráfego, pois o planner depende das estatísticas reais de distribuição de dados.
- **Configuração TLS de produção** — staging tem certificado e domínio próprios no
  mesmo Caddy; validar staging não substitui conferir o domínio de produção.

## Notas de segurança

- `backend/.env.staging` está no `.gitignore` (coberto pelo padrão `backend/.env.*`) e nunca deve
  ser commitado.
- O banco de homologação contém uma cópia **anonimizada** dos dados de prod (sem CPF, contatos,
  assinaturas, salários ou tokens), mas ainda com dados operacionais de clientes. Trate o
  acesso ao servidor com o mesmo cuidado.
- `SEND_CLIENT_EMAILS=false` é a proteção entre testes e e-mails operacionais reais
  enviados pelo sistema. Não altere sem revisão explícita.
