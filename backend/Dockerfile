FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends tini libreoffice-writer fonts-dejavu-core ca-certificates python3 python3-venv hunspell hunspell-pt-br \
  && rm -rf /var/lib/apt/lists/*

# O tini roda como PID 1 e recolhe processos órfãos. A cada conversão, o LibreOffice
# dispara gpgconf/gpg/gpgsm em fork duplo. Eles ficam órfãos e vão para o PID 1. O Node
# não os recolhe, então os zumbis se acumulam até estourar o pids_limit do container.
# A partir daí as conversões DOCX -> PDF falham sem gerar o arquivo.
ENTRYPOINT ["/usr/bin/tini", "--", "docker-entrypoint.sh"]

# Gerador do Data Book (Python: ReportLab + pypdf + Pillow) em venv próprio; as fontes vão em backend/databook/assets.
COPY backend/databook/requirements.txt /tmp/databook-requirements.txt
RUN python3 -m venv /opt/databook-venv \
  && /opt/databook-venv/bin/pip install --no-cache-dir -r /tmp/databook-requirements.txt \
  && rm /tmp/databook-requirements.txt
ENV DATABOOK_PYTHON=/opt/databook-venv/bin/python

WORKDIR /workspace/backend

COPY backend/package*.json ./
COPY deploy/npm-ci.sh /usr/local/bin/filtrovali-npm-ci
RUN --mount=type=cache,id=filtrovali-backend-npm,target=/root/.npm,sharing=locked \
  sh /usr/local/bin/filtrovali-npm-ci

COPY backend/prisma.config.ts ./prisma.config.ts
COPY backend/prisma ./prisma
RUN npx prisma generate

COPY backend/src ./src
COPY backend/scripts ./scripts
COPY backend/data ./data
COPY backend/assets ./assets
COPY backend/databook/databook ./databook/databook
COPY backend/databook/assets ./databook/assets
COPY shared /workspace/shared
RUN mkdir -p /data/assets && cp -R ./assets/. /data/assets/
COPY Modelos /workspace/Modelos
COPY equipamentos /workspace/equipamentos

# Commit do build (deploy/deploy-prod.sh passa o SHA); exposto em /health para
# conferir qual código está no ar. Fica no fim para não invalidar o cache.
ARG APP_GIT_SHA=unknown
ENV APP_GIT_SHA=$APP_GIT_SHA
LABEL org.opencontainers.image.revision=$APP_GIT_SHA

ENV NODE_ENV=production
EXPOSE 4000

CMD ["sh", "-c", "npx prisma migrate deploy && node src/server.js"]
