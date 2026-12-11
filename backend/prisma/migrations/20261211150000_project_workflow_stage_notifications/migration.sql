-- Notificação por e-mail do avanço de etapa no Kanban da Evolução (Efetivo).
-- Tabelas novas (expand): o código anterior não as lê.

-- Cadastro de quem recebe: conta do sistema (userId) ou e-mail avulso (email), com as etapas de interesse.
CREATE TABLE "ProjectWorkflowStageSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT,
    "name" TEXT,
    "stages" "ProjectWorkflowStage"[],
    "unsubscribeToken" TEXT NOT NULL,
    "disabledAt" TIMESTAMP(3),
    "disabledSource" TEXT,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectWorkflowStageSubscription_pkey" PRIMARY KEY ("id"),
    -- Exatamente um dos dois: conta do sistema ou e-mail avulso.
    CONSTRAINT "ProjectWorkflowStageSubscription_target_check" CHECK (("userId" IS NULL) <> ("email" IS NULL))
);
CREATE UNIQUE INDEX "ProjectWorkflowStageSubscription_userId_key" ON "ProjectWorkflowStageSubscription"("userId");
CREATE UNIQUE INDEX "ProjectWorkflowStageSubscription_email_key" ON "ProjectWorkflowStageSubscription"("email");
CREATE UNIQUE INDEX "ProjectWorkflowStageSubscription_unsubscribeToken_key" ON "ProjectWorkflowStageSubscription"("unsubscribeToken");
ALTER TABLE "ProjectWorkflowStageSubscription"
    ADD CONSTRAINT "ProjectWorkflowStageSubscription_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Fila (outbox) dos e-mails: gravada na transação da mudança de etapa e enviada pelo worker.
CREATE TABLE "ProjectWorkflowStageNotification" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "fromStage" "ProjectWorkflowStage",
    "toStage" "ProjectWorkflowStage" NOT NULL,
    "remobilization" BOOLEAN NOT NULL DEFAULT false,
    "cycleNumber" INTEGER,
    "actorUserId" TEXT,
    "recipientEmail" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectWorkflowStageNotification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProjectWorkflowStageNotification_eventKey_recipientEmail_key" ON "ProjectWorkflowStageNotification"("eventKey", "recipientEmail");
CREATE INDEX "ProjectWorkflowStageNotification_status_nextAttemptAt_idx" ON "ProjectWorkflowStageNotification"("status", "nextAttemptAt");
CREATE INDEX "ProjectWorkflowStageNotification_projectId_createdAt_idx" ON "ProjectWorkflowStageNotification"("projectId", "createdAt");
CREATE INDEX "ProjectWorkflowStageNotification_subscriptionId_idx" ON "ProjectWorkflowStageNotification"("subscriptionId");
CREATE INDEX "ProjectWorkflowStageNotification_createdAt_idx" ON "ProjectWorkflowStageNotification"("createdAt");
ALTER TABLE "ProjectWorkflowStageNotification"
    ADD CONSTRAINT "ProjectWorkflowStageNotification_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectWorkflowStageNotification"
    ADD CONSTRAINT "ProjectWorkflowStageNotification_subscriptionId_fkey"
    FOREIGN KEY ("subscriptionId") REFERENCES "ProjectWorkflowStageSubscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Toda tabela do Prisma invalida as leituras derivadas em cache (ver derived-read-cache).
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."ProjectWorkflowStageSubscription"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."ProjectWorkflowStageNotification"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
