import {
  cleanupMaintenanceStoragePaths,
  createMaintenanceDocument,
  resolveMaintenancePhotoAssets,
  resolveSignatureAsset,
} from "./maintenance-attachments.js";
import {
  generateMaintenancePdf,
  maintenanceDocumentFileName,
} from "./maintenance-docx.js";
import { logOperationalReportEvent } from "./events.js";
import prisma from "../prisma.js";

// Manutenções não passam por aprovação: ao salvar, o registro é concluído
// (status APPROVED) e o PDF é gerado. Esta nota na trilha distingue a conclusão
// automática das aprovações feitas por uma pessoa no fluxo antigo.
export const AUTOMATIC_CONCLUSION_NOTE =
  "Concluído automaticamente, sem etapa de aprovação.";

function fail(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export function dateKey(value) {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function brDate(value) {
  const [year, month, day] = dateKey(value).split("-");
  return year && month && day ? `${day}/${month}/${year}` : "";
}

// Já foi concluída e está sem PDF (falhou depois de uma edição aprovada): falta só
// gerar o documento, e editar direto contornaria a aprovação.
export function isAwaitingDocument(record) {
  const audits = record?.reviewAudits || record?.operationalReviewAudits || [];
  return (
    record?.status === "PENDING" &&
    audits.some((item) => item.nextStatus === "APPROVED")
  );
}

// Só a conclusão automática pode ser corrigida pelo autor (com aprovação); o que uma pessoa
// aprovou (ou veio do controle legado) continua imutável.
export function isAutomaticallyConcluded(record) {
  if (record?.status !== "APPROVED") return false;
  const audits = record.reviewAudits || record.operationalReviewAudits || [];
  return audits.at(-1)?.notes === AUTOMATIC_CONCLUSION_NOTE;
}

export async function maintenanceSupervisorState(database = prisma) {
  const config = await database.maintenanceConfiguration.findUnique({
    where: { id: "global" },
    include: {
      supervisor: {
        include: { user: true },
      },
    },
  });
  const collaborator = config?.supervisor || null;
  const user = collaborator?.user || null;
  const valid = Boolean(
    collaborator?.isActive &&
    collaborator?.signatureImage &&
    user?.isActive &&
    user?.accountType === "INTERNAL",
  );
  return {
    id: collaborator?.id || null,
    name: collaborator?.name || null,
    userId: user?.id || null,
    signatureImage: valid ? collaborator.signatureImage : null,
    valid,
    reason: valid
      ? null
      : "Configure um supervisor ativo, com conta interna ativa e assinatura cadastrada.",
  };
}

async function maintenanceDocumentModel(record, supervisor) {
  return {
    responsible: record.responsibleNameSnapshot,
    date: brDate(record.maintenanceDate),
    equipmentName: record.equipment.name,
    equipmentCode: record.equipment.code,
    services: (record.selectedServices || []).map((item) => item.label),
    thirdPartyServices: (record.thirdPartyServices || []).map((item) => ({
      location: item.location,
      description: item.description,
      date: brDate(item.serviceDate),
    })),
    observations: record.observations || "",
    photos: await resolveMaintenancePhotoAssets(prisma, record.id),
    supervisorName: supervisor.name || "",
    supervisorSignature: await resolveSignatureAsset(supervisor.signatureImage),
  };
}

async function prepareMaintenanceDocuments(records, supervisor) {
  const prepared = [];
  for (const record of records) {
    if (record.attachments?.some((item) => item.kind === "DOCUMENT")) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      const model = await maintenanceDocumentModel(record, supervisor);
      // eslint-disable-next-line no-await-in-loop
      const bytes = await generateMaintenancePdf(model);
      prepared.push({
        record,
        bytes,
        fileName: maintenanceDocumentFileName(record),
      });
      logOperationalReportEvent("maintenance_document_generated", {
        maintenanceId: record.id,
        outcome: "success",
      });
    } catch (error) {
      logOperationalReportEvent(
        "maintenance_document_generated",
        {
          maintenanceId: record.id,
          outcome: "failure",
          errorName: error?.name || "Error",
          errorCode: error?.code || error?.statusCode,
        },
        { level: "error" },
      );
      throw error;
    }
  }
  return prepared;
}

export async function concludeMaintenanceRecords(
  {
    records,
    reportId = null,
    supervisor,
    actor,
  },
  dependencies = {},
) {
  const database = dependencies.database || prisma;
  const prepareDocuments =
    dependencies.prepareDocuments || prepareMaintenanceDocuments;
  const createDocument =
    dependencies.createDocument || createMaintenanceDocument;
  const cleanupPaths =
    dependencies.cleanupPaths || cleanupMaintenanceStoragePaths;
  logOperationalReportEvent("maintenance_conclusion", {
    actorUserId: actor.id,
    reportId,
    maintenanceId: reportId ? undefined : records[0]?.id,
    attachmentCount: records.length,
    outcome: "started",
  });
  let prepared = [];
  const writtenPaths = [];
  try {
    prepared = await prepareDocuments(records, supervisor);
    await database.$transaction(async (tx) => {
      if (reportId) {
        const changed = await tx.report.updateMany({
          where: { id: reportId, status: { in: ["PENDING", "RETURNED"] } },
          data: {
            status: "APPROVED",
            reviewedByUserId: null,
            reviewNotes: null,
            approvedAt: new Date(),
            returnedAt: null,
          },
        });
        if (changed.count !== 1)
          throw fail(409, "O relatório já foi concluído por outra operação.");
      }
      for (const record of records) {
        // eslint-disable-next-line no-await-in-loop
        const changed = await tx.maintenanceRecord.updateMany({
          where: { id: record.id, status: { in: ["PENDING", "RETURNED"] } },
          data: {
            status: "APPROVED",
            reviewedByUserId: null,
            reviewNotes: null,
            supervisorNameSnapshot: supervisor.name,
            supervisorSignatureSnapshot: supervisor.signatureImage,
            approvedAt: new Date(),
            returnedAt: null,
          },
        });
        if (changed.count !== 1)
          throw fail(409, "A manutenção já foi concluída por outra operação.");
      }
      for (const item of prepared) {
        // eslint-disable-next-line no-await-in-loop
        const attachment = await createDocument(tx, {
          maintenanceId: item.record.id,
          equipmentCode: item.record.equipment.code,
          fileName: item.fileName,
          bytes: item.bytes,
        });
        writtenPaths.push(attachment.storagePath);
      }
      await tx.operationalReviewAudit.create({
        data: reportId
          ? {
              reportId,
              actorUserId: actor.id,
              actorNameSnapshot: actor.name,
              previousStatus: records[0]?.status || "PENDING",
              nextStatus: "APPROVED",
              notes: AUTOMATIC_CONCLUSION_NOTE,
            }
          : {
              maintenanceId: records[0].id,
              actorUserId: actor.id,
              actorNameSnapshot: actor.name,
              previousStatus: records[0].status,
              nextStatus: "APPROVED",
              notes: AUTOMATIC_CONCLUSION_NOTE,
            },
      });
    });
    logOperationalReportEvent("maintenance_conclusion", {
      actorUserId: actor.id,
      reportId,
      maintenanceId: reportId ? undefined : records[0]?.id,
      attachmentCount: prepared.length,
      outcome: "success",
      status: "APPROVED",
    });
  } catch (error) {
    await cleanupPaths(writtenPaths);
    logOperationalReportEvent(
      "maintenance_conclusion",
      {
        actorUserId: actor.id,
        reportId,
        maintenanceId: reportId ? undefined : records[0]?.id,
        attachmentCount: prepared.length,
        outcome: "failure",
        errorName: error?.name || "Error",
        errorCode: error?.code || error?.statusCode,
      },
      { level: "error" },
    );
    throw error;
  }
}

// O registro já está salvo quando a conclusão roda. Se o PDF falhar, ele fica
// PENDING (fora do histórico) e um novo salvamento tenta concluir de novo.
export async function tryConcludeMaintenance(
  { records, reportId = null, actor },
  dependencies = {},
) {
  try {
    const state = await (
      dependencies.supervisorState || maintenanceSupervisorState
    )();
    // Sem supervisor válido, o documento sai sem nome nem assinatura.
    const supervisor = state.valid
      ? state
      : { name: null, signatureImage: null };
    await concludeMaintenanceRecords(
      { records, reportId, supervisor, actor },
      dependencies,
    );
    return true;
  } catch (error) {
    console.error("[operational-reports] conclusão da manutenção falhou", {
      reportId,
      maintenanceId: reportId ? undefined : records[0]?.id,
      errorName: error?.name,
      errorCode: error?.code || error?.statusCode,
    });
    return false;
  }
}
