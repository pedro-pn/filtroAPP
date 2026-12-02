# Modulo Qualidade — migration

Aplicacao da migration versionada do modulo de Registros de Qualidade
(`20260722120000_qualidade`). As migrations seguintes do modulo (`*_quality_*`, de
julho a outubro de 2026) seguem o mesmo caminho.

## Rode no servidor

Na producao em Docker, o servico `migrate` aplica as migrations pendentes a cada
`deploy/deploy-prod.sh` (veja [PRODUCTION.md](PRODUCTION.md)). Para aplicar sem
publicar codigo novo:

```bash
docker compose --env-file backend/.env.production -f docker-compose.prod.yml run --rm --no-deps migrate
```

Fora do Docker, com o Node e as dependencias do backend instalados:

```bash
cd /caminho/do/app/backend
npm run prisma:deploy
```

## O que a migration cria

- Enums `QualityRecordType`, `QualityImpact`, `QualityDisposition`, `QualityStatus`.
- Valores `QUALIDADE`, `QUALIDADE_MANAGER` e `QUALIDADE_VIEWER` nos enums de modulo/papel.
- Tabelas `QualityNature`, `QualityRecord` e `QualityRecordSeq`.
- Indice unico case-insensitive `QualityNature_name_lower_key` em `lower("name")`.

## Validacao

Os testes do modulo nao usam banco e nao vao na imagem Docker. Rode no repositorio
(local ou CI):

```bash
cd backend
node --test test/qualidade.test.js test/qualidade-schema-contract.test.js
```
