ALTER TABLE "ProjectWorkflow" ADD COLUMN "cycleNumber" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "cycleStartedAt" TIMESTAMP(3);
ALTER TABLE "EfetivoMissionCycle" ADD COLUMN "workflowCycleNumber" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "EfetivoMissionAllocation" ADD COLUMN "inheritedFromCycleNumber" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "EfetivoAllocationCycle" ADD COLUMN "workflowCycleNumber" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "ProjectWorkflowCycle" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedByUserId" TEXT,
    CONSTRAINT "ProjectWorkflowCycle_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProjectWorkflowCycle_number_check" CHECK ("number" > 0),
    CONSTRAINT "ProjectWorkflowCycle_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ProjectWorkflow"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProjectWorkflowCycle_projectId_number_key" ON "ProjectWorkflowCycle"("projectId", "number");

-- Keep archived cycles covered by the shared derived-read revision contract.
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."ProjectWorkflowCycle"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
