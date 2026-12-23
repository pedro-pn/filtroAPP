-- Leitura automática (IA) das fotos de ticket de contagem de partículas do RDO (feature 045).
-- Tabela nova (expand): o código anterior não a lê.
CREATE TYPE "ParticleCountReadingOutcome" AS ENUM ('TICKETS', 'NOT_TICKET');

CREATE TABLE "ParticleCountReading" (
    "id" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "outcome" "ParticleCountReadingOutcome" NOT NULL,
    "tickets" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" INTEGER NOT NULL,
    "durationMs" INTEGER,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ParticleCountReading_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ParticleCountReading_storagePath_key" ON "ParticleCountReading"("storagePath");
CREATE INDEX "ParticleCountReading_fileSha256_idx" ON "ParticleCountReading"("fileSha256");
CREATE INDEX "ParticleCountReading_createdByUserId_idx" ON "ParticleCountReading"("createdByUserId");
ALTER TABLE "ParticleCountReading"
    ADD CONSTRAINT "ParticleCountReading_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Toda tabela do Prisma invalida as leituras derivadas em cache (ver derived-read-cache).
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."ParticleCountReading"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
