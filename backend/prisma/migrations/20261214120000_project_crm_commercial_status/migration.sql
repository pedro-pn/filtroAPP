-- Situação comercial do projeto no CRM (Prisma): aviso de venda perdida, descartada,
-- reaberta, adiada, missão cancelada ou oportunidade excluída depois da criação do projeto.
-- Tabela nova (expand): o código anterior não a lê.
CREATE TABLE "ProjectCrmCommercialStatus" (
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "changedAt" TIMESTAMP(3),
    "dealId" TEXT NOT NULL,
    "missionId" TEXT,
    "missionNumber" TEXT,
    "externalUrl" TEXT,
    "sourceVersion" TEXT NOT NULL,
    "sourceUpdatedAt" TIMESTAMP(3) NOT NULL,
    "acknowledgedStatus" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedByUserId" TEXT,
    "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectCrmCommercialStatus_pkey" PRIMARY KEY ("projectId"),
    CONSTRAINT "ProjectCrmCommercialStatus_status_check"
        CHECK ("status" IN ('WON', 'LOST', 'DISCARDED', 'REOPENED', 'POSTPONED', 'CANCELLED', 'DELETED')),
    CONSTRAINT "ProjectCrmCommercialStatus_sourceVersion_check" CHECK ("sourceVersion" ~ '^[0-9]{1,18}$')
);
CREATE INDEX "ProjectCrmCommercialStatus_status_idx" ON "ProjectCrmCommercialStatus"("status");
ALTER TABLE "ProjectCrmCommercialStatus"
    ADD CONSTRAINT "ProjectCrmCommercialStatus_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Toda tabela do Prisma invalida as leituras derivadas em cache (ver derived-read-cache).
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."ProjectCrmCommercialStatus"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
