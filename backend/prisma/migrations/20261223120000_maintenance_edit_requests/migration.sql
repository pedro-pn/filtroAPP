-- Edição de manutenção já concluída: fica como pedido até o supervisor ou um administrador
-- decidir. A versão publicada (e o PDF) não muda antes disso. Os pedidos decididos são a
-- trilha de auditoria: quem editou, o antes e o depois, quem decidiu e quando.
-- Tabela nova (expand): o código anterior não a lê.
CREATE TYPE "MaintenanceEditStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELED');

CREATE TABLE "MaintenanceEditRequest" (
    "id" TEXT NOT NULL,
    "reportId" TEXT,
    "maintenanceId" TEXT,
    "status" "MaintenanceEditStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL DEFAULT '{}',
    "changes" JSONB NOT NULL,
    "requestedByUserId" TEXT,
    "requestedByNameSnapshot" TEXT NOT NULL,
    "decidedByUserId" TEXT,
    "decidedByNameSnapshot" TEXT,
    "decisionNotes" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MaintenanceEditRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MaintenanceEditRequest_target_check" CHECK (num_nonnulls("reportId", "maintenanceId") = 1)
);
CREATE INDEX "MaintenanceEditRequest_reportId_createdAt_idx" ON "MaintenanceEditRequest"("reportId", "createdAt");
CREATE INDEX "MaintenanceEditRequest_maintenanceId_createdAt_idx" ON "MaintenanceEditRequest"("maintenanceId", "createdAt");
CREATE INDEX "MaintenanceEditRequest_requestedByUserId_idx" ON "MaintenanceEditRequest"("requestedByUserId");
CREATE INDEX "MaintenanceEditRequest_decidedByUserId_idx" ON "MaintenanceEditRequest"("decidedByUserId");
-- No máximo uma edição aguardando decisão por registro.
CREATE UNIQUE INDEX "MaintenanceEditRequest_pending_report_key" ON "MaintenanceEditRequest"("reportId") WHERE "status" = 'PENDING';
CREATE UNIQUE INDEX "MaintenanceEditRequest_pending_maintenance_key" ON "MaintenanceEditRequest"("maintenanceId") WHERE "status" = 'PENDING';

ALTER TABLE "MaintenanceEditRequest" ADD CONSTRAINT "MaintenanceEditRequest_reportId_fkey"
    FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MaintenanceEditRequest" ADD CONSTRAINT "MaintenanceEditRequest_maintenanceId_fkey"
    FOREIGN KEY ("maintenanceId") REFERENCES "MaintenanceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MaintenanceEditRequest" ADD CONSTRAINT "MaintenanceEditRequest_requestedByUserId_fkey"
    FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MaintenanceEditRequest" ADD CONSTRAINT "MaintenanceEditRequest_decidedByUserId_fkey"
    FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Toda tabela do Prisma invalida as leituras derivadas em cache (ver derived-read-cache).
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."MaintenanceEditRequest"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
