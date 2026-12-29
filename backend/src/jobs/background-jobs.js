import env from '../config/env.js';
import { startConectaRhJob } from '../lib/conecta-rh/job.js';
import { startReportEmailJob } from '../lib/reports/email-jobs.js';
import { startMonthlyAllocationReportJob } from '../lib/allocation-monthly-report.js';
import { startAssinaturasJobs } from '../lib/assinaturas/jobs.js';
import { startCalibrationReminderJob } from '../lib/calibration-reminders.js';
import { startDataRetentionJob } from '../lib/data-retention.js';
import { startDatabookJob } from '../lib/databook/jobs.js';
import { startProjectWorkflowEmailAlertJob } from '../lib/efetivo/project-workflow/email-alerts.js';
import { startProjectWorkflowStageNotificationJob } from '../lib/efetivo/project-workflow/stage-notifications.js';
import { startAllocationReviewVisitLinkJob } from '../lib/efetivo/allocation-review/visits-job.js';
import { startOmieSyncJob } from '../lib/omie/sync.js';
import { startOperationalAlertJob } from '../lib/operations/alerts.js';
import { startCommercialProposalSyncJob } from '../lib/projects/commercial-proposal-sync.js';
import { startPontoMaisSyncJob } from '../lib/pontomais/job.js';
import { startReportApprovalPostProcessingJob } from '../lib/reports/jobs.js';
import { syncRomaneioCatalog } from '../lib/romaneio-catalog.js';
import { startSignatureReminderJob } from '../lib/signature-reminders.js';
import { startSurveyReminderJob } from '../lib/survey-reminders.js';
import { startLegacyZapSignReconciliationJob } from '../lib/zapsign-legacy-reconciliation.js';

export function startBackgroundJobs({ keepAlive = false } = {}) {
  startConectaRhJob();
  startDataRetentionJob({
    enabled: env.dataRetentionJobEnabled,
    collaboratorRetention: env.collaboratorRetentionEnabled,
    surveyResponseRetention: env.surveyResponseRetentionEnabled,
    projectFileRetention: env.projectFileRetentionEnabled
  });
  startSurveyReminderJob();
  startSignatureReminderJob();
  startCalibrationReminderJob();
  startProjectWorkflowEmailAlertJob();
  startProjectWorkflowStageNotificationJob();
  startMonthlyAllocationReportJob();
  startAllocationReviewVisitLinkJob();
  startLegacyZapSignReconciliationJob();
  startOmieSyncJob();
  startPontoMaisSyncJob();
  startReportApprovalPostProcessingJob({ keepAlive });
  startReportEmailJob({ keepAlive });
  startDatabookJob({ keepAlive });
  startAssinaturasJobs();
  startOperationalAlertJob();
  startCommercialProposalSyncJob();
  syncRomaneioCatalog().catch(error => {
    console.error('Falha ao sincronizar catálogo de romaneio na inicialização.', error);
  });
}
