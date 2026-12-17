-- Pendência de serviço encerrada pelo administrador: tira o serviço "em andamento" da lista
-- sem alterar o RDO já assinado em que ele foi lançado.
-- Tabela nova (expand): o código anterior não a lê.
CREATE TABLE "ReportServiceClosure" (
    "reportServiceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "closedByUserId" TEXT,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReportServiceClosure_pkey" PRIMARY KEY ("reportServiceId")
);
CREATE INDEX "ReportServiceClosure_closedByUserId_idx" ON "ReportServiceClosure"("closedByUserId");
ALTER TABLE "ReportServiceClosure"
    ADD CONSTRAINT "ReportServiceClosure_reportServiceId_fkey"
    FOREIGN KEY ("reportServiceId") REFERENCES "ReportService"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportServiceClosure"
    ADD CONSTRAINT "ReportServiceClosure_closedByUserId_fkey"
    FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Toda tabela do Prisma invalida as leituras derivadas em cache (ver derived-read-cache).
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."ReportServiceClosure"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
