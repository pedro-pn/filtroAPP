-- Visita técnica na conferência de alocação: lugar ainda sem missão, vinculado depois.
-- Só acrescenta (expand): o código anterior não lê a tabela nem a coluna.
ALTER TYPE "AllocationReviewKind" ADD VALUE IF NOT EXISTS 'VISITA_TECNICA';

CREATE TYPE "AllocationReviewVisitLinkSource" AS ENUM ('AUTO', 'MANUAL');

CREATE TABLE "AllocationReviewVisit" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "projectId" TEXT,
    "linkSource" "AllocationReviewVisitLinkSource",
    "linkedAt" TIMESTAMP(3),
    "linkedByUserId" TEXT,
    "dismissedProjectIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AllocationReviewVisit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AllocationReviewVisit_normalizedName_idx" ON "AllocationReviewVisit"("normalizedName");
CREATE INDEX "AllocationReviewVisit_projectId_idx" ON "AllocationReviewVisit"("projectId");
ALTER TABLE "AllocationReviewVisit" ADD CONSTRAINT "AllocationReviewVisit_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AllocationReviewDay" ADD COLUMN "visitId" TEXT;
CREATE INDEX "AllocationReviewDay_visitId_idx" ON "AllocationReviewDay"("visitId");
ALTER TABLE "AllocationReviewDay" ADD CONSTRAINT "AllocationReviewDay_visitId_fkey"
    FOREIGN KEY ("visitId") REFERENCES "AllocationReviewVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Toda tabela do Prisma invalida as leituras derivadas em cache (ver derived-read-cache).
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."AllocationReviewVisit"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
