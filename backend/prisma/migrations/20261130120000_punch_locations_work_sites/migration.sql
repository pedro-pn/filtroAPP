-- CreateEnum
CREATE TYPE "PontoPunchSource" AS ENUM ('APP', 'APP_OFFLINE', 'WHATSAPP', 'ADJUSTMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "WorkSiteScope" AS ENUM ('PROJECT', 'SEDE');

-- CreateEnum
CREATE TYPE "WorkSiteOrigin" AS ENUM ('BUDGET', 'REGISTRATION', 'OBSERVED', 'MANUAL');

-- CreateEnum
CREATE TYPE "WorkSiteStatus" AS ENUM ('SUGGESTED', 'CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "WorkSitePrecision" AS ENUM ('PRECISE', 'REGION');

-- CreateEnum
CREATE TYPE "WorkSiteEventType" AS ENUM ('CREATED', 'CONFIRMED', 'UPDATED', 'DISMISSED', 'SUPERSEDED', 'RESTORED');

-- CreateEnum
CREATE TYPE "WorkSiteReconciliationKind" AS ENUM ('NO_SITE', 'REFINE_REGION', 'FAR_FROM_SITE');

-- CreateEnum
CREATE TYPE "WorkSiteReconciliationStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "WorkSiteReconciliationDecision" AS ENUM ('USE_OBSERVED', 'KEEP_EXISTING', 'KEEP_BOTH', 'MANUAL');

-- AlterTable
ALTER TABLE "PontoSyncState" ADD COLUMN     "lastPunchPurgeDate" DATE,
ADD COLUMN     "punchLocationsBackfilledAt" TIMESTAMP(3),
ADD COLUMN     "workSiteObservationsAt" TIMESTAMP(3),
ADD COLUMN     "workSitesPreparationWarnings" JSONB,
ADD COLUMN     "workSitesPreparedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PontoPunchLocation" (
    "id" TEXT NOT NULL,
    "externalEmployeeId" TEXT NOT NULL,
    "collaboratorId" TEXT,
    "workDate" DATE NOT NULL,
    "sequence" INTEGER NOT NULL,
    "punchTime" TEXT NOT NULL,
    "punchType" TEXT,
    "source" "PontoPunchSource" NOT NULL,
    "sourceLabel" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "originalLatitude" DOUBLE PRECISION,
    "originalLongitude" DOUBLE PRECISION,
    "accuracyM" DOUBLE PRECISION,
    "noFix" BOOLEAN NOT NULL DEFAULT false,
    "detectedAddress" TEXT,
    "declaredAddress" TEXT,
    "city" TEXT,
    "purgedAt" TIMESTAMP(3),
    "retainedSummary" JSONB,
    "syncedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PontoPunchLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkSiteLocation" (
    "id" TEXT NOT NULL,
    "scope" "WorkSiteScope" NOT NULL,
    "projectId" TEXT,
    "origin" "WorkSiteOrigin" NOT NULL,
    "status" "WorkSiteStatus" NOT NULL DEFAULT 'SUGGESTED',
    "precision" "WorkSitePrecision" NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "radiusM" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "referenceAddress" TEXT,
    "geocodeConfidence" TEXT,
    "sourceKey" TEXT,
    "sourceDetail" JSONB,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkSiteLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkSiteLocationEvent" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "type" "WorkSiteEventType" NOT NULL,
    "actorUserId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkSiteLocationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkSiteObservation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "spreadM" INTEGER NOT NULL,
    "punchCount" INTEGER NOT NULL,
    "dayCount" INTEGER NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "nearestSiteId" TEXT,
    "nearestDistanceM" INTEGER,
    "computedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkSiteObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkSiteReconciliation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" "WorkSiteReconciliationKind" NOT NULL,
    "status" "WorkSiteReconciliationStatus" NOT NULL DEFAULT 'OPEN',
    "siteId" TEXT,
    "observedLatitude" DOUBLE PRECISION NOT NULL,
    "observedLongitude" DOUBLE PRECISION NOT NULL,
    "observedSpreadM" INTEGER NOT NULL,
    "punchCount" INTEGER NOT NULL,
    "dayCount" INTEGER NOT NULL,
    "distanceM" INTEGER,
    "decision" "WorkSiteReconciliationDecision",
    "createdSiteId" TEXT,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkSiteReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PontoPunchLocation_collaboratorId_workDate_idx" ON "PontoPunchLocation"("collaboratorId", "workDate");

-- CreateIndex
CREATE INDEX "PontoPunchLocation_workDate_idx" ON "PontoPunchLocation"("workDate");

-- CreateIndex
CREATE UNIQUE INDEX "PontoPunchLocation_externalEmployeeId_workDate_sequence_key" ON "PontoPunchLocation"("externalEmployeeId", "workDate", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "WorkSiteLocation_sourceKey_key" ON "WorkSiteLocation"("sourceKey");

-- CreateIndex
CREATE INDEX "WorkSiteLocation_projectId_status_idx" ON "WorkSiteLocation"("projectId", "status");

-- CreateIndex
CREATE INDEX "WorkSiteLocation_scope_status_idx" ON "WorkSiteLocation"("scope", "status");

-- CreateIndex
CREATE INDEX "WorkSiteLocationEvent_siteId_createdAt_idx" ON "WorkSiteLocationEvent"("siteId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkSiteObservation_projectId_idx" ON "WorkSiteObservation"("projectId");

-- CreateIndex
CREATE INDEX "WorkSiteReconciliation_status_idx" ON "WorkSiteReconciliation"("status");

-- CreateIndex
CREATE INDEX "WorkSiteReconciliation_projectId_status_idx" ON "WorkSiteReconciliation"("projectId", "status");

-- AddForeignKey
ALTER TABLE "PontoPunchLocation" ADD CONSTRAINT "PontoPunchLocation_collaboratorId_fkey" FOREIGN KEY ("collaboratorId") REFERENCES "Collaborator"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSiteLocation" ADD CONSTRAINT "WorkSiteLocation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSiteLocationEvent" ADD CONSTRAINT "WorkSiteLocationEvent_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "WorkSiteLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSiteObservation" ADD CONSTRAINT "WorkSiteObservation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSiteReconciliation" ADD CONSTRAINT "WorkSiteReconciliation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSiteReconciliation" ADD CONSTRAINT "WorkSiteReconciliation_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "WorkSiteLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Feature 043: as tabelas novas entram no contrato compartilhado de revisão das leituras
-- derivadas (a semana e o mês da conferência carregam a localização).
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."PontoPunchLocation"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();

CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."WorkSiteLocation"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();

CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."WorkSiteLocationEvent"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();

CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."WorkSiteObservation"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();

CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."WorkSiteReconciliation"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
