# Runbook de operação e incidentes

Passo a passo para a pessoa de plantão, sem depender de quem montou o sistema.
Todos os comandos rodam **no servidor** (`filtrovali`, como root), na raiz do
checkout de produção:

```bash
cd ~/apps/filtroAPP
alias dcp='docker compose --env-file backend/.env.production -f docker-compose.prod.yml'
```

Regra geral: primeiro **estabilizar** (devolver o serviço), depois **investigar**
e por fim **registrar** (seção "Registro do incidente"). Nunca apague logs,
backups ou a trilha de auditoria para "limpar" um incidente.

Referências: `deploy/PRODUCTION.md` (subida e configuração),
`deploy/BACKUP.md` (backup e restore), `docs/OPERACOES.md` (vazamento de token
da API de integrações), `deploy/INFRA-PROXY.md` (Caddy/TLS).

---

## 0. Triagem (2 minutos)

```bash
dcp ps                                           # estado e saúde de postgres, backend, worker, nginx
dcp exec -T backend node -e "fetch('http://localhost:4000/health').then(r=>r.text()).then(console.log)"
dcp exec -T nginx wget -q -O - http://127.0.0.1/app-version.json   # commit do frontend no ar
cat /root/backups/filtrovali/deploy/current-sha 2>/dev/null        # último deploy concluído
tail -n 5 /root/backups/filtrovali/deploy/deploy-history.log 2>/dev/null
df -h / /var/lib/docker
dcp logs --since 30m --tail 200 backend worker nginx
```

Para o que aconteceu **antes do último deploy** ou em vários serviços ao mesmo tempo, busque no
Grafana Cloud (**Explore**, `{env="production"}`; buscas prontas em
[deploy/LOGS.md](../deploy/LOGS.md#buscas-úteis-logql)). O `dcp logs` só tem o contêiner atual.

O painel de Operações é o módulo **Sincronizações** do hub (`/operacoes`, só contas
ADMIN; dados de `GET /api/operations/status`). Ele lista os pontos de atenção e mostra
último deploy, backup, cópia externa, teste de restauração, abuso e uso da OpenAI,
Omie, banco comercial, jobs recorrentes e alertas (detalhes em `deploy/PRODUCTION.md`,
"Observabilidade operacional"). O cartão **Cópia externa (B2)** mostra o último envio ao Backblaze; ele é separado do backup local, que roda várias vezes ao dia.

| Sintoma | Vá para |
|---|---|
| Site não abre / 502 / 504 | 1 |
| Erros de banco, "too many connections", disco cheio | 2 |
| Problema começou logo depois de um deploy | 3 |
| Dados perdidos ou corrompidos, servidor perdido | 4 |
| Senha, token ou chave exposta | 5 |
| Omie, Conecta, ZapSign, OpenAI ou e-mail falhando | 6 |

---

## 1. Aplicação fora do ar

Antes de mexer: se o problema vai demorar (restore, migration manual, banco cheio),
ligue a página de manutenção para os usuários verem um aviso em vez de erro:
`deploy/maintenance.sh on "motivo"` (desligue com `deploy/maintenance.sh off`).
Se a tela de manutenção aparece sem ninguém ter ligado, confira
`deploy/maintenance.sh status`: um deploy interrompido com `kill -9` pode ter deixado
o flag ligado.

1. `dcp ps`: algum serviço `exited`, `restarting` ou `unhealthy`?
2. Veja o motivo: `dcp logs --tail 200 <serviço>`.
   - `OOMKilled` / memória: `docker inspect -f '{{.State.OOMKilled}}' filtrovali-backend`.
   - Erro de env (`DATABASE_URL`, segredo ausente): o backend falha no boot de
     propósito. Corrija `backend/.env.production` e **recrie**: `dcp up -d backend worker`
     (`restart` não relê o env-file).
3. Suba de novo o que caiu: `dcp up -d backend worker nginx`.
4. Se o site continua fora, mas `dcp ps` está saudável, o problema está no proxy
   compartilhado (Caddy): `docker compose -f ../infra-proxy/docker-compose.yml ps`
   e `deploy/INFRA-PROXY.md`.
5. Certificado vencido: quem emite e renova é o Caddy do `infra-proxy`
   (`docker logs --since 1h infra-proxy-caddy`); veja `deploy/PRODUCTION.md`, seção
   "Certificado".
6. Worker `unhealthy`: `dcp exec -T worker node scripts/check-worker-health.js` mostra o
   motivo (`stale-snapshot`, `task-stalled`, `no-job-progress`). O Docker não o reinicia
   sozinho; depois de olhar os logs, `dcp up -d --no-deps --force-recreate worker`.
7. Se começou depois de um deploy, vá direto para a seção 3.

Modo manutenção (página estática enquanto corrige): `deploy/PRODUCTION.md`,
seção "Modo manutenção".

---

## 2. Banco fora do ar ou disco cheio

```bash
dcp exec -T postgres pg_isready -U postgres -d filtrovali
dcp logs --tail 200 postgres
df -h / /var/lib/docker
docker system df
du -sh /root/backups/filtrovali/* 2>/dev/null | sort -h | tail
```

- **Disco cheio** (o Postgres para de aceitar escrita):
  1. backups locais antigos: a rotina local mantém até 2 (`LOCAL_BACKUP_KEEP=2`); diário/mensal deixam 1 após upload bem-sucedido, e falhas podem deixar pastas incompletas; remova
     pastas `/root/backups/filtrovali/20*` mais antigas **só depois** de conferir
     que a cópia equivalente está no B2 (`b2 ls b2://filtrovali-backups/daily/`);
  2. dumps de pré-deploy: `/root/backups/filtrovali/pre-deploy` (mantém 3);
  3. imagens Docker antigas: `docker image ls 'filtrovali-*'` e
     `docker image rm` das tags de commit que não são `previous` nem a atual;
     `docker builder prune` libera o cache de build;
  4. logs de container grandes: `du -sh /var/lib/docker/containers/*/*-json.log | sort -h | tail`.
     Os serviços do compose têm rotação (5 × 20 MB); um log grande é de contêiner criado antes dela
     ou de outro projeto.
- **Muitas conexões**: o pool é limitado (8 no backend, 2 no worker). Veja quem
  está conectado:

  ```bash
  dcp exec -T postgres psql -U postgres -d filtrovali -c \
    "SELECT usename, application_name, state, count(*) FROM pg_stat_activity GROUP BY 1,2,3 ORDER BY 4 DESC;"
  ```

- **Gravação em disco travada na VPS** (alerta `job.database-unavailable` com espaço livre; o
  `/health` pode seguir verde, porque só lê): o Postgres fica preso ao gravar. Confirme com:

  ```bash
  dmesg -T | grep "blocked for more than"                 # postgres, dockerd, journald presos
  sar -u; sar -q                                          # %iowait alto e coluna "blocked"
  journalctl -t qemu-ga --since today | grep fsfreeze     # snapshot/backup do provedor
  ```

  Se o kernel mostra processos presos e o disco quase sem tráfego, a causa está no
  armazenamento do provedor: abra chamado com o horário em UTC. Os jobs voltam sozinhos quando
  a gravação é liberada; reiniciar contêiner não adianta, o `dockerd` também fica preso.
- **Banco não sobe** (arquivo corrompido, volume perdido): não apague o volume
  `filtrovali_pgdata`; restaure em paralelo (seção 4) e só troque depois de conferir.
- Depois que o banco voltar: `dcp up -d backend worker` e confira a seção 0.

---

## 3. Deploy ruim: voltar de versão

Como você fica sabendo: aviso no Telegram na hora (o `deploy-prod.sh` avisa
`FAILURE` e `ROLLED_BACK`), card "Último deploy" no painel de Operações e e-mail do
job de status operacional na próxima verificação. O estado fica em
`/root/backups/filtrovali/status/deploy-latest.json` até o próximo deploy com
sucesso.

O deploy padrão é `deploy/deploy-prod.sh` (veja `deploy/PRODUCTION.md`,
"Deploy versionado e volta de versão"). Ele já volta sozinho quando a conferência
pós-deploy falha. Para voltar manualmente:

```bash
deploy/deploy-prod.sh --rollback                 # imagens que estavam no ar antes do último deploy
docker image ls filtrovali-backend               # commits disponíveis localmente
deploy/deploy-prod.sh --rollback-to <sha>        # uma versão específica
deploy/deploy-prod.sh --rollback-to before-rollback   # desfaz a volta
```

Cada volta confere no `/health` e no frontend o commit de destino e imprime o
comando exato para desfazer (`--rollback-to <sha>`), que é a forma preferida.
Voltar para o commit que já está no ar é recusado. Ensaio e defeito corrigido:
[`incidentes/2026-11-19-ensaio-volta-before-rollback.md`](incidentes/2026-11-19-ensaio-volta-before-rollback.md).

A volta troca **código** (backend, worker, frontend) sem build e sem migrations.
As migrations só andam para frente; o código anterior continua funcionando
quando a migration nova só acrescentou tabelas ou colunas (o padrão do projeto).

**Se a migration nova apagou ou reescreveu dados**, a volta de dados é o dump
feito pelo próprio deploy, segundos antes de subir a versão nova:

```bash
ls -1 /root/backups/filtrovali/pre-deploy/        # escolha o dump do deploy com problema
deploy/maintenance.sh on "restauração do banco"
# 1. Código anterior no ar (pule se a volta automática já aconteceu):
deploy/deploy-prod.sh --rollback
# 2. O restore-prod.sh termina com "up" do backend, e o Compose roda antes o serviço
#    migrate. A imagem dele ainda é a da versão nova e reaplicaria a migration ruim
#    sobre o dump. Use a imagem anterior (o migrate sai do mesmo backend/Dockerfile)
#    e apague o container antigo:
docker tag filtrovali-backend:previous filtrovali-migrate:latest
dcp rm -f migrate
# 3. Para tudo que grava, restaura só o banco e religa o worker (o script não o religa):
dcp stop backend worker
BACKUP_SOURCE=/root/backups/filtrovali/pre-deploy/<timestamp> \
  RESTORE_REPORTS=false RESTORE_CERTS=false RESTORE_PROXY=false REQUIRE_CHECKSUMS=true \
  deploy/restore-prod.sh
dcp up -d --no-deps worker
deploy/maintenance.sh off
```

O próximo `deploy-prod.sh` rebuilda o `migrate` normalmente.

O que foi gravado entre o deploy e o restore se perde: avise os usuários e
registre no incidente. Antes de publicar a correção, deixe o checkout no commit
bom (`git checkout <sha-anterior>` ou um revert no Git) para o próximo deploy não
repetir a migration ruim.

Sem `deploy/deploy-prod.sh` (primeiro uso, script indisponível), o caminho manual
continua em `deploy/PRODUCTION.md`, "Subida em produção".

---

**Deploy com migration contract** (apaga/renomeia/muda tipo; o script pediu
`--allow-contract`): a volta de código pode não funcionar com o schema novo. Se a
versão anterior falhar depois da volta, restaure o dump pré-deploy em
`/root/backups/filtrovali/pre-deploy` (seção 4a) e volte o código com
`deploy/deploy-prod.sh --rollback`.

## 4. Restaurar backup

Configuração conferida em 25/11/2026: o cron de `root` usa **UTC**, sem
`CRON_TZ`. As cópias completas locais rodam às **00h, 03h, 08h, 13h, 18h e
23h UTC** (não em intervalos uniformes de 5 h), em
`/root/backups/filtrovali/<timestamp>`. A rotina local mantém até 2 pastas;
após o upload diário/mensal, fica somente a pasta daquela execução no host.
Falhas podem deixar pastas incompletas; não escolha apenas pela data mais nova.

O envio diário para `b2://filtrovali-backups/daily/<timestamp>` roda às **02h UTC**
(23h do dia anterior em Brasília); o mensal para `monthly/<timestamp>`, no dia
**1 às 01h UTC** (22h do último dia do mês anterior em Brasília). As regras do
B2 ocultam os uploads diários após 7 dias e mensais após 60 dias e os excluem um
dia depois de ocultar.

As rotinas de backup usam `/usr/local/sbin/filtroapp-backup-run` para carregar
`/root/.config/filtroapp-backup/env`. O ensaio mensal já está agendado no dia
**2 às 04h30 UTC** (01h30 de Brasília), usando
`B2_ENV_FILE=/root/.config/filtroapp-backup/b2.env`. O resultado aparece no painel
de Operações e em `/root/backups/filtrovali/status/restore-latest.json`.
Consulte [BACKUP.md](../deploy/BACKUP.md) para o cron exato, o conteúdo das cópias
e a evidência operacional mais recente da verificação.

### 4a. Mesmo servidor, banco/arquivos danificados

```bash
ls -1 /root/backups/filtrovali/                 # escolha o backup local
dcp stop worker                                 # o script para backend e nginx, mas não o worker
BACKUP_SOURCE=/root/backups/filtrovali/<timestamp> deploy/restore-prod.sh
dcp up -d --no-deps worker
```

O script confere os checksums, restaura relatórios, certificados e banco (nesta
ordem) e só então sobe backend e nginx (o `migrate` roda antes, aplicando as
migrations do código no ar que faltarem no backup). Detalhes e restore parcial:
`deploy/BACKUP.md`.

### 4b. Backup só no B2 (local perdido ou servidor novo)

```bash
set -a
source /root/.config/filtroapp-backup/b2.env   # credenciais de leitura
set +a
/root/.local/bin/b2 account authorize
b2 ls b2://filtrovali-backups/daily/
mkdir -p /root/restore && b2 sync b2://filtrovali-backups/daily/<timestamp> /root/restore/<timestamp>
BACKUP_SOURCE=/root/restore/<timestamp> RESTORE_PROXY=true deploy/restore-prod.sh
dcp up -d --no-deps worker                      # o script não sobe o worker
```

No mesmo servidor, com o worker rodando, pare-o antes do restore (`dcp stop worker`).

Servidor novo: antes, instale Docker, clone o repositório, recupere
`backend/.env.production` e crie volumes e redes externos como em
`deploy/PRODUCTION.md` e `deploy/INFRA-PROXY.md`. O `.env` vem do próprio backup
(`segredos.tar.gz.enc`). Antes de abri-lo, instale a senha do cofre (entrada
`filtroAPP — senha dos segredos do backup`) em
`/root/.config/filtroapp-backup/segredos.senha`, root, modo `600`; a chave do B2 também
vem do cofre. Passo a passo em `deploy/BACKUP.md`, seções "Mudança de servidor" e
"Abrir os segredos". Tempo de referência do restore
do banco: veja `sanity.restoreSeconds` no último `restore-latest.json`.

---

## 5. Trocar credencial (vazamento ou rotina)

1. Gere o valor novo direto no provedor/cofre. Não cole valores em chat,
   chamado, commit ou log.
2. Atualize `backend/.env.production` (guarde uma cópia:
   `cp -p backend/.env.production backend/.env.production.bak-$(date +%Y%m%d%H%M)`).
3. Recrie os serviços que leem o env-file: `dcp up -d backend worker`.
4. Confirme que a integração voltou e que o valor antigo foi **revogado** no provedor.

| Credencial | Variável | Onde revogar/gerar |
|---|---|---|
| Senha do Postgres (dono) | `POSTGRES_PASSWORD` + senha em `DATABASE_URL`/`MIGRATION_DATABASE_URL` | `dcp exec -T postgres psql -U postgres -c "\password postgres"` |
| Papel da aplicação (se ativo) | senha em `DATABASE_URL` | `deploy/db/apply-app-role.sh --password-file <arquivo novo>` |
| E-mail (Microsoft 365) | `MICROSOFT_CLIENT_SECRET` | Entra ID → App registrations (veja `docs/OUTLOOK_OAUTH2.md`) |
| OpenAI | `OPENAI_API_KEY` | platform.openai.com → API keys |
| Google Maps | `GOOGLE_MAPS_API_KEY` | Google Cloud → APIs e serviços → Credenciais |
| Omie | `OMIE_APP_KEY`, `OMIE_APP_SECRET` | painel do desenvolvedor Omie |
| Conecta RH | `CONECTA_RH_READ_TOKEN` | equipe do Conecta |
| ComercialAPP | `COMERCIALAPP_SERVICE_TOKEN` | trocar nos dois sistemas juntos |
| Pontomais | `PONTOMAIS_API_TOKEN` | painel Pontomais |
| Tokens da API de integrações (`fva_…`) | — | `docs/OPERACOES.md` |
| Segredos de link (`SIGNATURE_TOKEN_SECRET`, `SURVEY_TOKEN_SECRET`) | ver `deploy/PRODUCTION.md` | use `*_PREVIOUS` para não invalidar links já enviados |
| B2 (backup) | `/root/.config/filtroapp-backup/b2.env` | Backblaze → App Keys; rode `b2 account authorize` de novo |

Se o vazamento envolver dados pessoais, siga também
`LGPD_PROCEDIMENTO_TITULARES_INCIDENTES.md` (prazo de comunicação à ANPD).

---

## 6. Serviço externo parado

O filtroAPP continua no ar sem esses serviços; o objetivo é conter o efeito e
saber quando voltou.

| Serviço | Sintoma | O que fazer |
|---|---|---|
| **Omie** | painel de Operações: "Sincronização Omie falhou" | Nada se perde: o próximo ciclo retoma. Se a falha persistir horas ou travar o worker, desligue com `OMIE_SYNC_ENABLED=false` e `dcp up -d worker`; religue depois. |
| **Conecta RH** | alocações/colaboradores sem atualizar | Cada leitura já tem até 3 tentativas com espera crescente (falha de rede, prazo, 429/502/503/504; 4xx não repete), e o alerta por e-mail só sai depois de `CONECTA_RH_ALERT_AFTER_FAILURES` ciclos seguidos com falha (padrão 3 = 15 min). Confira o status do Conecta com a equipe deles; os eventos têm deduplicação, então reprocessar depois é seguro. |
| **ZapSign (legado)** | PDF assinado de RDO antigo (assinado pela ZapSign) não baixa; job `legacy-zapsign-reconciliation` falhando | Só afeta RDOs antigos: PDFs já baixados saem do cache local e as Assinaturas Avulsas não usam a ZapSign. A reconciliação repete a cada 15 min; sem credenciais (`ZAPSIGN_*`), o download responde 503 e o job só registra o aviso. |
| **OpenAI** | "adequar anotações" / revisão do Data Book / passagens do Simulador de transporte falham | Funcionalidade auxiliar: os usuários seguem sem ela. Conferir a chave e o limite de gasto no painel da OpenAI. |
| **Google Maps** | Simulador de transporte não sugere nem localiza endereços; log `google_maps_recusou` | Funcionalidade auxiliar: a comparação continua com valores digitados. Conferir a chave, as APIs habilitadas (Geocoding, Routes, Places New) e o faturamento no Google Cloud. `GOOGLE_MAPS_MODE=off` desliga. |
| **E-mail (SMTP/Microsoft)** | e-mails de assinatura/liberação não chegam | A fila `ReportEmailJob` guarda e tenta de novo sozinha (espera crescente). Consulta em `deploy/PRODUCTION.md`, "Entrega dos e-mails". Não reenvie à mão: o worker retoma. |

Para ver o erro de cada integração: `dcp logs --since 2h worker | grep -i <omie|conecta|zapsign|openai|smtp>`.

### E-mail fora do ar → administradores sem login (2FA)

O código da verificação em duas etapas vai por e-mail. Sem SMTP, o login de contas
ADMIN para em "Não foi possível enviar o código". Escolha a menor saída:

```bash
# Uma conta só: libera UM login sem código nos próximos 60 min (fica registrado).
dcp exec backend node scripts/disable-2fa.js --username <usuario> --minutes 60

# Todos (SMTP fora por horas): desliga o 2FA até o e-mail voltar.
echo 'TWO_FACTOR_ENFORCEMENT=off' >> backend/.env.production
dcp up -d backend worker
# Quando o e-mail voltar: remova a linha (ou use =on) e repita o "up -d".
```

Admin que perdeu acesso ao próprio e-mail: outro admin corrige o e-mail em
**Gestão de contas**; se não houver outro admin, use o `disable-2fa.js` acima e
corrija o e-mail logo depois de entrar. Os eventos ficam em `AuthSecurityEvent`
(`TWO_FACTOR_BREAK_GLASS`, `TWO_FACTOR_BYPASS_USED`).

---

## 7. Alerta de abuso ou de custo

E-mail "Abuso: …" ou "OpenAI: …% do teto"; painel de Operações › "Abuso e custo".

| Sinal | O que fazer |
|---|---|
| **Falhas de login de um mesmo IP** | Os limitadores já devolvem 429. Se persistir, bloqueie o IP no host: `ufw insert 1 deny from <ip>` (ou no Caddy). Remova a regra quando o ataque parar. |
| **Falhas de login numa mesma conta** | Avise o dono da conta; se não foi ele, troque a senha pelo painel de contas (derruba as sessões) ou desative a conta temporariamente. |
| **Falhas de login em todas as contas** | Ataque distribuído (password spraying): confira `dcp logs --since 1h backend | grep "/api/auth/login"`, bloqueie as faixas de IP mais frequentes e considere ligar a página de manutenção se o volume derrubar o sistema. |
| **Bloqueios por limite (429)** num limitador de rota cara | Pode ser uso legítimo intenso (ex.: geração em lote) ou automação. Confira quem com `dcp logs --since 1h backend`. Se for legítimo e recorrente, aumente o limite em `backend/src/lib/rate-limit.js` (`EXPENSIVE_ROUTE_LIMITS`) num PR. |
| **OpenAI acima de 80% / teto atingido** | Veja no painel de Operações o uso do dia e do mês. Se o uso for esperado, aumente `OPENAI_DAILY_TOKEN_BUDGET`/`OPENAI_MONTHLY_TOKEN_BUDGET` e recrie o backend; se não, procure a conta com mais chamadas (`UsageCounter`, `kind = 'openai.calls.day'`) e confira o limite no painel da OpenAI. |

```bash
# Contas/IPs com mais falhas de login nos últimos 60 min
dcp exec -T postgres psql -U postgres -d filtrovali -c "SELECT subject, sum(count) FROM \"UsageCounter\" WHERE kind = 'abuse.login-failure' AND \"periodStart\" > now() - interval '60 min' GROUP BY 1 ORDER BY 2 DESC LIMIT 10"
```

---

## Registro do incidente

Todo incidente com impacto para usuário gera um registro em
`docs/incidentes/AAAA-MM-DD-titulo-curto.md`, no mesmo dia, com:

```markdown
# <título curto>
- Início / detecção / fim (horários):
- Quem detectou e como (alerta, usuário, painel):
- Impacto (quem foi afetado, o que ficou indisponível, dados perdidos?):
- Linha do tempo (o que foi feito, em ordem):
- Causa raiz:
- Correção aplicada (commit/PR):
- O que muda para não repetir (ação, responsável, prazo):
```

Sem dados pessoais nem segredos no registro.
