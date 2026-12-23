import { collaboratorVisibilityWhere } from '../../lib/collaborators/workforce-policy.js';
import { Router } from "express";
import { randomUUID } from "node:crypto";

import asyncHandler from "../../lib/async-handler.js";
import { loadCorporateCalendar } from "../../lib/calendar/corporate-calendar.js";
import {
  cleanupMaintenanceStoragePaths,
  createMaintenancePhoto,
  maintenanceAttachmentDisposition,
  readMaintenanceAttachment,
  removeAllMaintenanceAttachments,
  removeMaintenancePhotos,
  serializeMaintenanceAttachment,
} from "../../lib/operational-reports/maintenance-attachments.js";
import {
  dateKey,
  isAutomaticallyConcluded,
  isAwaitingDocument,
  maintenanceSupervisorState,
  tryConcludeMaintenance,
} from "../../lib/operational-reports/maintenance-conclusion.js";
import {
  approveEditRequest,
  createEditRequest,
  describeReportEdit,
  describeStandaloneEdit,
  discardEditRequest,
  findPendingPhoto,
  previewEdit,
  publicEditRequest,
} from "../../lib/operational-reports/maintenance-edits.js";
import { logOperationalReportEvent } from "../../lib/operational-reports/events.js";
import { hasModuleRole } from "../../lib/module-roles.js";
import {
  assertEditableStatus,
  assertOperationalTransition,
  buildOperationalSpecialConditions,
  buildMaintenanceScheduleItem,
  canReviewMaintenance,
  canReviewProduction,
  maintenanceEditDecisionSchema,
  maintenanceInputSchema,
  maintenanceHistoryQuerySchema,
  maintenanceScheduleQuerySchema,
  maintenanceListQuerySchema,
  maintenanceRecordInclude,
  operationalListQuerySchema,
  operationalReportInclude,
  operationalReportInputSchema,
  operationalStatusInputSchema,
  projectCodeForOperationalKind,
  reportTypeForOperationalKind,
  resolveEffectiveMaintenanceProfile,
  mergeSelectedServiceSnapshots,
  resolveSelectedServiceSnapshots,
  uniqueIds,
  validateOvertimeReason,
} from "../../lib/operational-reports/domain.js";
import { calculateReportOvertime } from "../../lib/overtime.js";
import prisma from "../../lib/prisma.js";
import {
  ReportEmissionPermissions,
  assertReportEmissionPermission,
  hasReportEmissionPermission,
} from "../../lib/operational-reports/permissions.js";
import { reportCollaboratorCreateManyData } from "../../lib/report-collaborators.js";
import { clearProjectDerivedCaches } from "../../lib/resource-list-cache.js";
import { requireAuth } from "../../middleware/auth.js";
import { defineRoute } from '../../lib/api-contract/registry.js';
import { rdoRoute, operationalReportSchema, jsonObjectSchema, jsonArraySchema, FILE } from '../../lib/api-contract/domains/rdo.js';

const router = Router();
router.use(requireAuth);

function fail(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function assertInternalAccount(user) {
  if (user?.accountType === "ADMIN" || user?.accountType === "INTERNAL") return;
  throw fail(403, "Acesso restrito a contas internas.");
}

router.use((req, _res, next) => {
  assertInternalAccount(req.auth?.user);
  next();
});

function dateValue(value) {
  return new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
}

function saoPauloDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function permissionForKind(kind) {
  return kind === "MAINTENANCE"
    ? ReportEmissionPermissions.MAINTENANCE
    : ReportEmissionPermissions.PRODUCTION;
}

function kindForReportType(reportType) {
  if (reportType === "RDO_MAINTENANCE") return "MAINTENANCE";
  if (reportType === "RDO_PRODUCTION") return "PRODUCTION";
  return null;
}

function assertCanEditOperationalRecord(user, kind, createdByUserId) {
  assertReportEmissionPermission(user, permissionForKind(kind));
  if (user?.accountType === "ADMIN" || user?.id === createdByUserId) return;
  throw fail(403, "Somente o responsável pode editar este relatório.");
}

async function reserveSequence(tx, projectId, reportType) {
  const row = await tx.projectReportSeq.upsert({
    where: { projectId_reportType: { projectId, reportType } },
    create: { projectId, reportType, nextNumber: 1 },
    update: { nextNumber: { increment: 1 } },
    select: { nextNumber: true },
  });
  return Math.max(1, row.nextNumber || 1);
}

async function loadEquipmentForMaintenance(database, equipmentId) {
  const equipment = await database.companyEquipment.findFirst({
    where: { id: equipmentId, isActive: true },
    include: {
      category: {
        include: {
          maintenanceProfile: {
            include: {
              items: { where: { isActive: true }, orderBy: { order: "asc" } },
            },
          },
        },
      },
      maintenanceProfile: {
        include: {
          items: { where: { isActive: true }, orderBy: { order: "asc" } },
        },
      },
    },
  });
  if (!equipment) throw fail(400, "Equipamento ativo não encontrado.");
  if (equipment.category?.showInMaintenance === false) {
    throw fail(
      400,
      "A categoria deste equipamento não está disponível no módulo de manutenção.",
    );
  }
  const maintenanceProfile = resolveEffectiveMaintenanceProfile(equipment);
  if (!maintenanceProfile?.isActive) {
    throw fail(
      400,
      "Associe um perfil de manutenção ativo à categoria ou crie uma exceção para o equipamento.",
    );
  }
  return { ...equipment, maintenanceProfile };
}

async function maintenanceCreateData(
  database,
  input,
  maintenanceDate,
  user,
  reportId = null,
  previousSnapshots = null,
) {
  const equipment = await loadEquipmentForMaintenance(
    database,
    input.equipmentId,
  );
  const selectedServices = previousSnapshots
    ? mergeSelectedServiceSnapshots(
        equipment,
        input.selectedServiceIds,
        previousSnapshots,
      )
    : resolveSelectedServiceSnapshots(equipment, input.selectedServiceIds);
  return {
    id: input.id || randomUUID(),
    reportId,
    equipmentId: equipment.id,
    profileId: equipment.maintenanceProfile.id,
    maintenanceDate: dateValue(maintenanceDate),
    status: "PENDING",
    createdByUserId: user.id,
    responsibleNameSnapshot: user.name,
    profileNameSnapshot: equipment.maintenanceProfile.name,
    selectedServices,
    observations: input.observations || null,
    thirdPartyServices: {
      create: (input.thirdPartyServices || []).map((service, index) => ({
        serviceDate: dateValue(service.serviceDate),
        location: service.location,
        description: service.description,
        order: index + 1,
      })),
    },
  };
}

function publicMaintenance(record) {
  if (!record) return record;
  const {
    supervisorSignatureSnapshot: _supervisorSignatureSnapshot,
    attachments = [],
    editRequests = [],
    ...rest
  } = record;
  return {
    ...rest,
    maintenanceDate: dateKey(record.maintenanceDate),
    automaticallyConcluded: isAutomaticallyConcluded(record),
    awaitingDocument: isAwaitingDocument(record),
    pendingEdit: editRequests.length > 0,
    selectedServices: Array.isArray(record.selectedServices)
      ? record.selectedServices
      : [],
    thirdPartyServices: (record.thirdPartyServices || []).map((item) => ({
      ...item,
      serviceDate: dateKey(item.serviceDate),
    })),
    attachments: attachments.map((item) =>
      serializeMaintenanceAttachment(item),
    ),
    document: serializeMaintenanceAttachment(
      attachments.find((item) => item.kind === "DOCUMENT"),
    ),
    photos: attachments
      .filter((item) => item.kind === "PHOTO")
      .map((item) => serializeMaintenanceAttachment(item)),
  };
}

function publicOperationalReport(report) {
  if (!report) return report;
  const { maintenanceEditRequests = [], ...rest } = report;
  return {
    ...rest,
    kind: kindForReportType(report.reportType),
    reportDate: dateKey(report.reportDate),
    automaticallyConcluded: isAutomaticallyConcluded(report),
    awaitingDocument: isAwaitingDocument(report),
    pendingEdit: maintenanceEditRequests.length > 0,
    maintenanceRecords: (report.maintenanceRecords || []).map(
      publicMaintenance,
    ),
    chemicalCleanings: (report.chemicalCleanings || []).map((item) => ({
      ...item,
      quantityKg: Number(item.quantityKg),
    })),
  };
}

function canAccessMaintenance(user, _supervisor, record) {
  return (
    hasReportEmissionPermission(
      user,
      ReportEmissionPermissions.MAINTENANCE,
    ) ||
    (record?.status === "APPROVED" &&
      hasModuleRole(user, ["equipamentos:manager", "equipamentos:viewer"]))
  );
}

function canAccessOperationalReport(user, _supervisor, report) {
  const kind = kindForReportType(report?.reportType);
  return Boolean(
    kind &&
    hasReportEmissionPermission(user, permissionForKind(kind))
  );
}

async function persistPhotos(recordId, equipmentCode, photos) {
  const uploads = photos || [];
  if (!uploads.length) return;
  try {
    for (const photo of uploads) {
      // eslint-disable-next-line no-await-in-loop
      await createMaintenancePhoto(prisma, {
        maintenanceId: recordId,
        equipmentCode,
        upload: photo,
      });
    }
    logOperationalReportEvent("photos_processed", {
      maintenanceId: recordId,
      photoCount: uploads.length,
      outcome: "success",
    });
  } catch (error) {
    logOperationalReportEvent(
      "photos_processed",
      {
        maintenanceId: recordId,
        photoCount: uploads.length,
        outcome: "failure",
        errorName: error?.name || "Error",
        errorCode: error?.code || error?.statusCode,
      },
      { level: "error" },
    );
    throw error;
  }
}

async function cleanupRecords(records) {
  for (const record of records || []) {
    // eslint-disable-next-line no-await-in-loop
    await removeAllMaintenanceAttachments(prisma, record.id).catch(() => {});
  }
}

async function freshReport(id) {
  return prisma.report.findUnique({
    where: { id },
    include: operationalReportInclude,
  });
}

async function freshMaintenance(id) {
  return prisma.maintenanceRecord.findUnique({
    where: { id },
    include: maintenanceRecordInclude,
  });
}

async function concludeReport(id, actor) {
  const report = await freshReport(id);
  return tryConcludeMaintenance({
    records: report.maintenanceRecords,
    reportId: report.id,
    actor,
  });
}

async function concludeStandaloneMaintenance(id, actor) {
  return tryConcludeMaintenance({
    records: [await freshMaintenance(id)],
    actor,
  });
}

// O PDF antigo deixa de valer assim que o registro é corrigido.
async function detachMaintenanceDocuments(tx, records) {
  const documents = records
    .flatMap((record) => record.attachments || [])
    .filter((item) => item.kind === "DOCUMENT");
  if (documents.length)
    await tx.maintenanceAttachment.deleteMany({
      where: { id: { in: documents.map((item) => item.id) } },
    });
  return documents.map((item) => item.storagePath);
}

const REOPENED_MAINTENANCE = {
  status: "PENDING",
  reviewNotes: null,
  reviewedByUserId: null,
  approvedAt: null,
  returnedAt: null,
};

const maintenanceLabel = (record) =>
  `Manutenção avulsa ${record.equipment.code} · ${dateKey(record.maintenanceDate).split("-").reverse().join("/")}`;

const reportLabel = (report) =>
  `RDO de manutenção nº ${report.sequenceNumber} · ${dateKey(report.reportDate).split("-").reverse().join("/")}`;

function assertMaintenanceEditable(record) {
  if (isAwaitingDocument(record))
    throw fail(409, "Gere o PDF desta manutenção antes de editar de novo.");
  if (!isAutomaticallyConcluded(record)) assertEditableStatus(record.status);
}

async function applyStandaloneEdit(tx, existing, data) {
  const removedPaths = await detachMaintenanceDocuments(tx, [existing]);
  const equipment = await loadEquipmentForMaintenance(tx, data.equipmentId);
  const selectedServices =
    existing.equipmentId === data.equipmentId
      ? mergeSelectedServiceSnapshots(
          equipment,
          data.selectedServiceIds,
          existing.selectedServices,
        )
      : resolveSelectedServiceSnapshots(equipment, data.selectedServiceIds);
  await tx.maintenanceThirdPartyService.deleteMany({
    where: { maintenanceId: existing.id },
  });
  const updated = await tx.maintenanceRecord.update({
    where: { id: existing.id },
    data: {
      equipmentId: equipment.id,
      profileId: equipment.maintenanceProfile.id,
      maintenanceDate: dateValue(data.maintenanceDate),
      profileNameSnapshot: equipment.maintenanceProfile.name,
      selectedServices,
      observations: data.observations || null,
      ...REOPENED_MAINTENANCE,
      thirdPartyServices: {
        create: data.thirdPartyServices.map((item, index) => ({
          serviceDate: dateValue(item.serviceDate),
          location: item.location,
          description: item.description,
          order: index + 1,
        })),
      },
    },
    include: maintenanceRecordInclude,
  });
  return { updated, recordIds: [updated.id], removedPaths };
}

async function applyReportEdit(tx, existing, data, author) {
  const allCollaboratorIds = uniqueIds([
    ...data.collaboratorIds,
    ...(data.nightShift.enabled ? data.nightShift.collaboratorIds : []),
  ]);
  const removedAttachmentPaths = [];
  const recordIds = [];
  const project = await tx.project.findUnique({
    where: { id: existing.projectId },
  });
  const calendar = await loadCorporateCalendar(
    tx,
    data.reportDate,
    data.reportDate,
  );
  const specialConditions = {
    ...buildOperationalSpecialConditions(data),
    daytimeCollaboratorIds: uniqueIds(data.collaboratorIds),
  };
  const overtime = calculateReportOvertime(
    project,
    { ...data, specialConditions },
    calendar,
  );
  validateOvertimeReason(overtime, data.overtimeReason);
  const collaborators = await reportCollaboratorCreateManyData(
    tx,
    allCollaboratorIds,
  );
  await tx.reportCollaborator.deleteMany({
    where: { reportId: existing.id },
  });
  await tx.chemicalCleaning.deleteMany({
    where: { reportId: existing.id },
  });
  const requestedIds = new Set(
    data.maintenanceRecords.map((item) => item.id).filter(Boolean),
  );
  removedAttachmentPaths.push(
    ...(await detachMaintenanceDocuments(
      tx,
      existing.maintenanceRecords.filter((item) =>
        requestedIds.has(item.id),
      ),
    )),
  );
  for (const oldRecord of existing.maintenanceRecords) {
    if (requestedIds.has(oldRecord.id)) continue;
    removedAttachmentPaths.push(
      ...oldRecord.attachments.map((item) => item.storagePath),
    );
    // eslint-disable-next-line no-await-in-loop
    await tx.maintenanceRecord.delete({ where: { id: oldRecord.id } });
  }
  for (const input of data.maintenanceRecords) {
    // eslint-disable-next-line no-await-in-loop
    const row = await maintenanceCreateData(
      tx,
      input,
      data.reportDate,
      author,
      existing.id,
      input.id &&
        existing.maintenanceRecords.find((item) => item.id === input.id)
          ?.equipmentId === input.equipmentId
        ? existing.maintenanceRecords.find((item) => item.id === input.id)
            ?.selectedServices
        : null,
    );
    const { thirdPartyServices, ...fields } = row;
    if (input.id) {
      if (!existing.maintenanceRecords.some((item) => item.id === input.id))
        throw fail(400, "Manutenção não pertence a este RDO.");
      delete fields.id;
      delete fields.createdByUserId;
      delete fields.responsibleNameSnapshot;
      // eslint-disable-next-line no-await-in-loop
      await tx.maintenanceThirdPartyService.deleteMany({
        where: { maintenanceId: input.id },
      });
      // eslint-disable-next-line no-await-in-loop
      await tx.maintenanceRecord.update({
        where: { id: input.id },
        data: {
          ...fields,
          reportId: existing.id,
          ...REOPENED_MAINTENANCE,
          thirdPartyServices,
        },
      });
    } else {
      // eslint-disable-next-line no-await-in-loop
      await tx.maintenanceRecord.create({
        data: { ...row, reportId: existing.id },
      });
    }
    recordIds.push(row.id);
  }
  const updated = await tx.report.update({
    where: { id: existing.id },
    data: {
      reportDate: dateValue(data.reportDate),
      arrivalTime: data.arrivalTime,
      departureTime: data.departureTime,
      lunchBreak: data.lunchBreak,
      daytimeCount: uniqueIds(data.collaboratorIds).length,
      daytimeWorkedMinutes: overtime.daytimeWorkedMinutes,
      nighttimeWorkedMinutes: overtime.nighttimeWorkedMinutes,
      daytimeOvertimeMinutes: overtime.daytimeOvertimeMinutes,
      nighttimeOvertimeMinutes: overtime.nighttimeOvertimeMinutes,
      totalOvertimeMinutes: overtime.totalOvertimeMinutes,
      overtimeReason: data.overtimeReason || null,
      dailyDescription: data.dailyDescription,
      ...(data.kind === "MAINTENANCE"
        ? REOPENED_MAINTENANCE
        : { status: "PENDING", reviewNotes: null }),
      specialConditions: {
        ...specialConditions,
        overtimeSummary: overtime,
      },
      collaborators: { create: collaborators },
      chemicalCleanings: {
        create: data.chemicalCleanings.map((item, index) => ({
          description: item.description,
          material: item.material,
          otherMaterial:
            item.material === "OTHER" ? item.otherMaterial : null,
          quantityKg: item.quantityKg,
          order: index + 1,
        })),
      },
    },
    include: operationalReportInclude,
  });
  return { updated, recordIds, removedPaths: removedAttachmentPaths };
}

defineRoute(router, rdoRoute('GET /context', { summary: 'Contexto dos relatórios operacionais (permissões e catálogos)', tag: 'rdo-operacional', responses: { 200: jsonObjectSchema } }), asyncHandler(async (req, res) => {
    const canEmitMaintenance = hasReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    );
    const canEmitProduction = hasReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.PRODUCTION,
    );
    if (!canEmitMaintenance && !canEmitProduction)
      throw fail(
        403,
        "Sem permissão para acessar manutenção ou produção.",
      );
    const [supervisor, projects, collaborators, equipment] = await Promise.all([
      maintenanceSupervisorState(),
      prisma.project.findMany({
        where: { code: { in: ["5002", "5004"] }, deletedAt: null },
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
          workdayHours: true,
          weekendWorkdayHours: true,
          includesSaturday: true,
          includesSunday: true,
        },
      }),
      prisma.collaborator.findMany({
        where: { isActive: true, ...collaboratorVisibilityWhere('RDO') },
        select: {
          id: true,
          code: true,
          name: true,
          jobRole: { select: { name: true } },
        },
        orderBy: { name: "asc" },
      }),
      canEmitMaintenance
        ? prisma.companyEquipment.findMany({
            where: {
              isActive: true,
              category: {
                is: { isActive: true, showInMaintenance: true },
              },
            },
            select: {
              id: true,
              code: true,
              name: true,
              attributes: true,
              maintenanceProfileOverride: true,
              category: {
                select: {
                  id: true,
                  name: true,
                  fieldSchema: true,
                  maintenanceProfile: {
                    select: {
                      id: true,
                      key: true,
                      name: true,
                      isActive: true,
                      items: {
                        where: { isActive: true },
                        orderBy: { order: "asc" },
                        select: { id: true, label: true, order: true },
                      },
                    },
                  },
                },
              },
              maintenanceProfile: {
                select: {
                  id: true,
                  key: true,
                  name: true,
                  isActive: true,
                  items: {
                    where: { isActive: true },
                    orderBy: { order: "asc" },
                    select: { id: true, label: true, order: true },
                  },
                },
              },
            },
            orderBy: { code: "asc" },
          })
        : Promise.resolve([]),
    ]);
    const byCode = new Map(projects.map((project) => [project.code, project]));
    const availableEquipment = equipment
      .map((item) => {
        const maintenanceProfile = resolveEffectiveMaintenanceProfile(item);
        if (!maintenanceProfile?.isActive) return null;
        const { maintenanceProfile: _categoryProfile, ...category } =
          item.category || {};
        return { ...item, category, maintenanceProfile };
      })
      .filter(Boolean);
    res.json({
      permissions: req.auth.user.reportEmissionPermissions || [],
      canReviewMaintenance: canReviewMaintenance(req.auth.user, supervisor),
      canReviewProduction: canReviewProduction(req.auth.user),
      maintenanceSupervisor: {
        id: supervisor.id,
        name: supervisor.name,
        valid: supervisor.valid,
        reason: supervisor.reason,
      },
      projects: {
        maintenance: byCode.get("5002") || null,
        production: byCode.get("5004") || null,
      },
      collaborators,
      equipment: availableEquipment,
    });
  }),
);

defineRoute(router, rdoRoute('GET /', { summary: 'Listar relatórios operacionais', tag: 'rdo-operacional', responses: { 200: jsonObjectSchema }, errors: [400, 401, 403], query: operationalListQuerySchema }), asyncHandler(async (req, res) => {
    const query = operationalListQuerySchema.parse(req.query);
    const allowedTypes = [];
    if (hasReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    ))
      allowedTypes.push("RDO_MAINTENANCE");
    if (hasReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.PRODUCTION,
    ))
      allowedTypes.push("RDO_PRODUCTION");
    const requestedType = query.kind
      ? reportTypeForOperationalKind(query.kind)
      : null;
    if (!allowedTypes.length || (requestedType && !allowedTypes.includes(requestedType))) {
      throw fail(403, "Sua conta não possui permissão para consultar esta área.");
    }
    const where = {
      reportType: requestedType
        ? requestedType
        : { in: allowedTypes },
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.pendingEdit === "true"
        ? { maintenanceEditRequests: { some: { status: "PENDING" } } }
        : {}),
      ...(query.mine === "true" ? { createdByUserId: req.auth.user.id } : {}),
      ...(query.from || query.to
        ? {
            reportDate: {
              ...(query.from ? { gte: dateValue(query.from) } : {}),
              ...(query.to ? { lte: dateValue(query.to) } : {}),
            },
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.report.findMany({
        where,
        include: operationalReportInclude,
        orderBy: [{ reportDate: "desc" }, { sequenceNumber: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.report.count({ where }),
    ]);
    res.json({
      items: items.map(publicOperationalReport),
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  }),
);

defineRoute(router, rdoRoute('POST /', { summary: 'Criar relatório operacional', tag: 'rdo-operacional', responses: { 201: operationalReportSchema }, errors: [400, 401, 403, 404, 409], body: operationalReportInputSchema }), asyncHandler(async (req, res) => {
    const data = operationalReportInputSchema.parse(req.body);
    assertReportEmissionPermission(req.auth.user, permissionForKind(data.kind));
    const reportType = reportTypeForOperationalKind(data.kind);
    const projectCode = projectCodeForOperationalKind(data.kind);
    const allCollaboratorIds = uniqueIds([
      ...data.collaboratorIds,
      ...(data.nightShift.enabled ? data.nightShift.collaboratorIds : []),
    ]);
    const created = await prisma.$transaction(async (tx) => {
      const project = await tx.project.findFirst({
        where: { code: projectCode, isActive: true, deletedAt: null },
      });
      if (!project)
        throw fail(409, `O código interno ${projectCode} não está ativo.`);
      const duplicate = await tx.report.findFirst({
        where: {
          projectId: project.id,
          reportType,
          reportDate: dateValue(data.reportDate),
          deletedAt: null,
        },
        select: { id: true },
      });
      if (duplicate)
        throw fail(409, `Já existe um relatório ${projectCode} nesta data.`);
      const calendar = await loadCorporateCalendar(
        tx,
        data.reportDate,
        data.reportDate,
      );
      const specialConditions = {
        ...buildOperationalSpecialConditions(data),
        daytimeCollaboratorIds: uniqueIds(data.collaboratorIds),
      };
      const overtime = calculateReportOvertime(
        project,
        {
          reportDate: data.reportDate,
          arrivalTime: data.arrivalTime,
          departureTime: data.departureTime,
          lunchBreak: data.lunchBreak,
          specialConditions,
        },
        calendar,
      );
      validateOvertimeReason(overtime, data.overtimeReason);
      const collaborators = await reportCollaboratorCreateManyData(
        tx,
        allCollaboratorIds,
      );
      const maintenanceRows = [];
      for (const input of data.maintenanceRecords) {
        // eslint-disable-next-line no-await-in-loop
        maintenanceRows.push(
          await maintenanceCreateData(
            tx,
            input,
            data.reportDate,
            req.auth.user,
          ),
        );
      }
      return tx.report.create({
        data: {
          projectId: project.id,
          createdByUserId: req.auth.user.id,
          reportType,
          sequenceNumber: await reserveSequence(tx, project.id, reportType),
          status: "PENDING",
          reportDate: dateValue(data.reportDate),
          arrivalTime: data.arrivalTime,
          departureTime: data.departureTime,
          lunchBreak: data.lunchBreak,
          daytimeCount: uniqueIds(data.collaboratorIds).length,
          daytimeWorkedMinutes: overtime.daytimeWorkedMinutes,
          nighttimeWorkedMinutes: overtime.nighttimeWorkedMinutes,
          daytimeOvertimeMinutes: overtime.daytimeOvertimeMinutes,
          nighttimeOvertimeMinutes: overtime.nighttimeOvertimeMinutes,
          totalOvertimeMinutes: overtime.totalOvertimeMinutes,
          overtimeReason: data.overtimeReason || null,
          dailyDescription: data.dailyDescription,
          specialConditions: {
            ...specialConditions,
            overtimeSummary: overtime,
          },
          collaborators: { create: collaborators },
          maintenanceRecords: {
            create: maintenanceRows.map((row) => ({
              ...row,
              reportId: undefined,
            })),
          },
          chemicalCleanings: {
            create: data.chemicalCleanings.map((item, index) => ({
              description: item.description,
              material: item.material,
              otherMaterial:
                item.material === "OTHER" ? item.otherMaterial : null,
              quantityKg: item.quantityKg,
              order: index + 1,
            })),
          },
        },
        include: operationalReportInclude,
      });
    });

    try {
      for (let index = 0; index < data.maintenanceRecords.length; index += 1) {
        const record = created.maintenanceRecords[index];
        // eslint-disable-next-line no-await-in-loop
        await persistPhotos(
          record.id,
          record.equipment.code,
          data.maintenanceRecords[index].photos,
        );
      }
    } catch (error) {
      await cleanupRecords(created.maintenanceRecords);
      await prisma.report.delete({ where: { id: created.id } }).catch(() => {});
      throw error;
    }
    if (data.kind === "MAINTENANCE")
      await concludeReport(created.id, req.auth.user);
    clearProjectDerivedCaches();
    res
      .status(201)
      .json(publicOperationalReport(await freshReport(created.id)));
  }),
);

defineRoute(router, rdoRoute('GET /maintenance', { summary: 'Listar manutenções', tag: 'rdo-operacional', responses: { 200: jsonObjectSchema }, errors: [400, 401, 403], query: maintenanceListQuerySchema }), asyncHandler(async (req, res) => {
    assertReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    );
    const query = maintenanceListQuerySchema.parse(req.query);
    const where = {
      reportId: null,
      ...(query.mine === "true" ? { createdByUserId: req.auth.user.id } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.pendingEdit === "true"
        ? { editRequests: { some: { status: "PENDING" } } }
        : {}),
      ...(query.equipmentId ? { equipmentId: query.equipmentId } : {}),
      ...(query.from || query.to
        ? {
            maintenanceDate: {
              ...(query.from ? { gte: dateValue(query.from) } : {}),
              ...(query.to ? { lte: dateValue(query.to) } : {}),
            },
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.maintenanceRecord.findMany({
        where,
        include: maintenanceRecordInclude,
        orderBy: [{ maintenanceDate: "desc" }, { createdAt: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.maintenanceRecord.count({ where }),
    ]);
    res.json({
      items: items.map(publicMaintenance),
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  }),
);

defineRoute(router, rdoRoute('POST /maintenance', { summary: 'Registrar manutenção avulsa', tag: 'rdo-operacional', responses: { 201: operationalReportSchema }, errors: [400, 401, 403, 404, 409], body: maintenanceInputSchema }), asyncHandler(async (req, res) => {
    assertReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    );
    const data = maintenanceInputSchema.parse(req.body);
    const row = await prisma.$transaction(async (tx) => {
      const createData = await maintenanceCreateData(
        tx,
        data,
        data.maintenanceDate,
        req.auth.user,
      );
      return tx.maintenanceRecord.create({
        data: createData,
        include: maintenanceRecordInclude,
      });
    });
    try {
      await persistPhotos(row.id, row.equipment.code, data.photos);
    } catch (error) {
      await removeAllMaintenanceAttachments(prisma, row.id).catch(() => {});
      await prisma.maintenanceRecord
        .delete({ where: { id: row.id } })
        .catch(() => {});
      throw error;
    }
    await concludeStandaloneMaintenance(row.id, req.auth.user);
    res.status(201).json(publicMaintenance(await freshMaintenance(row.id)));
  }),
);

defineRoute(router, rdoRoute('GET /maintenance/history/categories', { summary: 'Categorias do histórico de manutenção', tag: 'rdo-operacional', responses: { 200: jsonArraySchema } }), asyncHandler(async (req, res) => {
    assertReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    );
    const categories = await prisma.equipmentCategory.findMany({
      where: {
        equipment: {
          some: { maintenanceRecords: { some: { status: "APPROVED" } } },
        },
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    res.json(categories);
  }),
);

defineRoute(router, rdoRoute('GET /maintenance/history', { summary: 'Histórico de manutenção', tag: 'rdo-operacional', responses: { 200: jsonObjectSchema }, errors: [400, 401, 403], query: maintenanceHistoryQuerySchema }), asyncHandler(async (req, res) => {
    assertReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    );
    const query = maintenanceHistoryQuerySchema.parse(req.query);
    const search = query.q.trim();
    const where = {
      status: "APPROVED",
      ...(query.categoryId
        ? { equipment: { is: { categoryId: query.categoryId } } }
        : {}),
      ...(search
        ? {
            OR: [
              {
                equipment: {
                  code: { contains: search, mode: "insensitive" },
                },
              },
              {
                equipment: {
                  name: { contains: search, mode: "insensitive" },
                },
              },
              {
                equipment: {
                  category: {
                    is: {
                      name: { contains: search, mode: "insensitive" },
                    },
                  },
                },
              },
              {
                profileNameSnapshot: {
                  contains: search,
                  mode: "insensitive",
                },
              },
            ],
          }
        : {}),
    };
    const direction = query.sortDirection;
    const primaryOrder = {
      maintenanceDate: { maintenanceDate: direction },
      tag: { equipment: { code: direction } },
      equipment: { equipment: { name: direction } },
      category: { equipment: { category: { name: direction } } },
      responsible: { responsibleNameSnapshot: direction },
    }[query.sortBy];
    const [items, total] = await prisma.$transaction([
      prisma.maintenanceRecord.findMany({
        where,
        include: maintenanceRecordInclude,
        orderBy: [
          primaryOrder,
          ...(query.sortBy === "maintenanceDate"
            ? []
            : [{ maintenanceDate: "desc" }]),
          { createdAt: "desc" },
        ],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.maintenanceRecord.count({ where }),
    ]);
    res.json({
      items: items.map(publicMaintenance),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  }),
);

defineRoute(router, rdoRoute('GET /maintenance/schedule', { summary: 'Agenda de manutenção', tag: 'rdo-operacional', responses: { 200: jsonObjectSchema }, errors: [400, 401, 403], query: maintenanceScheduleQuerySchema }), asyncHandler(async (req, res) => {
    assertReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    );
    const query = maintenanceScheduleQuerySchema.parse(req.query);
    const search = query.q.trim();
    const equipmentWhere = {
      isActive: true,
      category: {
        is: { isActive: true, showInMaintenance: true },
      },
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: "insensitive" } },
              { name: { contains: search, mode: "insensitive" } },
              {
                category: {
                  is: { name: { contains: search, mode: "insensitive" } },
                },
              },
            ],
          }
        : {}),
    };
    const [equipment, categories] = await Promise.all([
      prisma.companyEquipment.findMany({
        where: equipmentWhere,
        select: {
          id: true,
          code: true,
          name: true,
          category: {
            select: {
              id: true,
              name: true,
              maintenanceIntervalDays: true,
            },
          },
          maintenanceRecords: {
            where: { status: "APPROVED" },
            orderBy: [{ maintenanceDate: "desc" }, { createdAt: "desc" }],
            take: 1,
            select: { id: true, maintenanceDate: true },
          },
        },
      }),
      prisma.equipmentCategory.findMany({
        where: { isActive: true, showInMaintenance: true },
        select: { id: true, name: true, maintenanceIntervalDays: true },
        orderBy: [{ order: "asc" }, { name: "asc" }],
      }),
    ]);
    const today = saoPauloDateKey();
    const schedule = equipment.map((item) =>
      buildMaintenanceScheduleItem(item, today),
    );
    const summary = schedule.reduce(
      (totals, item) => {
        totals.total += 1;
        totals[item.status] += 1;
        return totals;
      },
      {
        total: 0,
        OVERDUE: 0,
        DUE_TODAY: 0,
        UPCOMING: 0,
        NO_HISTORY: 0,
        UNCONFIGURED: 0,
      },
    );
    const filtered = query.status
      ? schedule.filter((item) => item.status === query.status)
      : schedule;
    filtered.sort((left, right) => {
      const categoryOrder = left.category.name.localeCompare(
        right.category.name,
        "pt-BR",
      );
      if (categoryOrder) return categoryOrder;
      const leftDate = left.nextMaintenanceDate || "9999-12-31";
      const rightDate = right.nextMaintenanceDate || "9999-12-31";
      return leftDate.localeCompare(rightDate)
        || left.equipment.code.localeCompare(right.equipment.code, "pt-BR", {
          numeric: true,
        });
    });
    const start = (query.page - 1) * query.pageSize;
    const items = filtered.slice(start, start + query.pageSize);
    res.json({
      items,
      categories,
      summary,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total: filtered.length,
        totalPages: Math.ceil(filtered.length / query.pageSize),
      },
      referenceDate: today,
    });
  }),
);

defineRoute(router, rdoRoute('GET /maintenance/attachments/:attachmentId', { summary: 'Baixar anexo de manutenção', tag: 'rdo-operacional', responses: { 200: FILE }, errors: [401, 403, 404] }), asyncHandler(async (req, res) => {
    const [attachment, supervisor] = await Promise.all([
      prisma.maintenanceAttachment.findUnique({
        where: { id: req.params.attachmentId },
        include: { maintenance: true },
      }),
      maintenanceSupervisorState(),
    ]);
    if (
      !attachment ||
      !canAccessMaintenance(req.auth.user, supervisor, attachment.maintenance)
    ) {
      return res.status(404).json({ error: "Anexo não encontrado." });
    }
    const stored = await readMaintenanceAttachment(attachment);
    if (!stored)
      return res.status(404).json({ error: "Arquivo não encontrado." });
    res.setHeader("Content-Type", attachment.mimeType);
    res.setHeader(
      "Content-Disposition",
      maintenanceAttachmentDisposition(attachment.fileName),
    );
    res.send(stored.bytes);
  }),
);

defineRoute(router, rdoRoute('GET /maintenance/:id/document', { summary: 'Documento (PDF) da manutenção', tag: 'rdo-operacional', responses: { 200: FILE }, errors: [401, 403, 404] }), asyncHandler(async (req, res) => {
    const [record, supervisor] = await Promise.all([
      freshMaintenance(req.params.id),
      maintenanceSupervisorState(),
    ]);
    if (
      !record ||
      record.status !== "APPROVED" ||
      !canAccessMaintenance(req.auth.user, supervisor, record)
    ) {
      return res.status(404).json({ error: "Documento não encontrado." });
    }
    const attachment = record.attachments.find(
      (item) => item.kind === "DOCUMENT",
    );
    if (!attachment)
      return res.status(404).json({ error: "Documento não encontrado." });
    const stored = await readMaintenanceAttachment(attachment);
    if (!stored)
      return res.status(404).json({ error: "Arquivo não encontrado." });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      maintenanceAttachmentDisposition(attachment.fileName),
    );
    res.send(stored.bytes);
  }),
);

defineRoute(router, rdoRoute('GET /maintenance/:id', { summary: 'Detalhe da manutenção', tag: 'rdo-operacional', responses: { 200: operationalReportSchema }, errors: [401, 403, 404] }), asyncHandler(async (req, res) => {
    const [record, supervisor] = await Promise.all([
      freshMaintenance(req.params.id),
      maintenanceSupervisorState(),
    ]);
    if (!record || !canAccessMaintenance(req.auth.user, supervisor, record)) {
      return res.status(404).json({ error: "Manutenção não encontrada." });
    }
    res.json(publicMaintenance(record));
  }),
);

defineRoute(router, rdoRoute('PUT /maintenance/:id', { summary: 'Editar manutenção avulsa', tag: 'rdo-operacional', responses: { 200: operationalReportSchema, 202: operationalReportSchema }, errors: [400, 401, 403, 404, 409], body: maintenanceInputSchema }), asyncHandler(async (req, res) => {
    const data = maintenanceInputSchema.parse(req.body);
    const existing = await freshMaintenance(req.params.id);
    if (!existing || existing.reportId)
      return res
        .status(404)
        .json({ error: "Manutenção avulsa não encontrada." });
    assertCanEditOperationalRecord(
      req.auth.user,
      "MAINTENANCE",
      existing.createdByUserId,
    );
    assertMaintenanceEditable(existing);
    const retainedPhotoCount = existing.attachments.filter(
      (item) => item.kind === "PHOTO" && !data.removePhotoIds.includes(item.id),
    ).length;
    if (retainedPhotoCount + data.photos.length > 10)
      throw fail(400, "Cada manutenção aceita no máximo 10 fotos.");
    if (isAutomaticallyConcluded(existing)) {
      const { updated } = await previewEdit((tx) =>
        applyStandaloneEdit(tx, existing, data),
      );
      await createEditRequest({
        target: { maintenanceId: existing.id },
        data,
        changes: describeStandaloneEdit(existing, updated, data),
        equipmentCodes: [updated.equipment.code],
        label: maintenanceLabel(existing),
        actor: req.auth.user,
      });
      return res
        .status(202)
        .json(publicMaintenance(await freshMaintenance(existing.id)));
    }
    const { updated, removedPaths } = await prisma.$transaction((tx) =>
      applyStandaloneEdit(tx, existing, data),
    );
    await cleanupMaintenanceStoragePaths(removedPaths);
    await removeMaintenancePhotos(prisma, existing.id, data.removePhotoIds);
    await persistPhotos(updated.id, updated.equipment.code, data.photos);
    await concludeStandaloneMaintenance(updated.id, req.auth.user);
    res.json(publicMaintenance(await freshMaintenance(updated.id)));
  }),
);

async function findEditRequest(req) {
  assertReportEmissionPermission(
    req.auth.user,
    ReportEmissionPermissions.MAINTENANCE,
  );
  const request = await prisma.maintenanceEditRequest.findUnique({
    where: { id: req.params.id },
  });
  if (!request) throw fail(404, "Edição não encontrada.");
  return request;
}

async function listEditRequests(req, res, target) {
  assertReportEmissionPermission(
    req.auth.user,
    ReportEmissionPermissions.MAINTENANCE,
  );
  const items = await prisma.maintenanceEditRequest.findMany({
    where: target,
    orderBy: { createdAt: "desc" },
  });
  res.json(items.map(publicEditRequest));
}

defineRoute(router, rdoRoute('GET /maintenance/:id/edit-requests', { summary: 'Trilha de edições da manutenção avulsa', tag: 'rdo-operacional', responses: { 200: jsonArraySchema }, errors: [401, 403] }), asyncHandler((req, res) =>
    listEditRequests(req, res, { maintenanceId: req.params.id }),
  ),
);

defineRoute(router, rdoRoute('GET /:id/edit-requests', { summary: 'Trilha de edições do RDO de manutenção', tag: 'rdo-operacional', responses: { 200: jsonArraySchema }, errors: [401, 403] }), asyncHandler((req, res) =>
    listEditRequests(req, res, { reportId: req.params.id }),
  ),
);

defineRoute(router, rdoRoute('GET /maintenance/edit-requests/:id/photos/:token', { summary: 'Foto nova de uma edição pendente', tag: 'rdo-operacional', responses: { 200: FILE }, errors: [401, 403, 404] }), asyncHandler(async (req, res) => {
    const photo = findPendingPhoto(await findEditRequest(req), req.params.token);
    const stored = photo ? await readMaintenanceAttachment(photo) : null;
    if (!stored) throw fail(404, "Foto não encontrada.");
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader(
      "Content-Disposition",
      maintenanceAttachmentDisposition(photo.fileName),
    );
    res.send(stored.bytes);
  }),
);

defineRoute(router, rdoRoute('PATCH /maintenance/edit-requests/:id', { summary: 'Aprovar, recusar ou cancelar edição de manutenção', tag: 'rdo-operacional', responses: { 200: operationalReportSchema }, errors: [400, 401, 403, 404, 409], body: maintenanceEditDecisionSchema }), asyncHandler(async (req, res) => {
    const { status, notes } = maintenanceEditDecisionSchema.parse(req.body);
    const request = await findEditRequest(req);
    const actor = req.auth.user;
    if (status === "CANCELED") {
      if (request.requestedByUserId !== actor.id)
        throw fail(403, "Somente quem enviou a edição pode cancelá-la.");
    } else if (
      !canReviewMaintenance(actor, await maintenanceSupervisorState())
    ) {
      throw fail(
        403,
        "Apenas o supervisor da manutenção ou um administrador pode decidir esta edição.",
      );
    }
    if (request.status !== "PENDING")
      throw fail(409, "Esta edição já foi decidida por outra pessoa.");
    const existing = request.reportId
      ? await freshReport(request.reportId)
      : await freshMaintenance(request.maintenanceId);
    const label = request.reportId
      ? reportLabel(existing)
      : maintenanceLabel(existing);
    if (status === "APPROVED") {
      const author = {
        id: request.requestedByUserId,
        name: request.requestedByNameSnapshot,
      };
      await approveEditRequest(request, {
        actor,
        notes,
        label,
        apply: (tx, data) =>
          request.reportId
            ? applyReportEdit(tx, existing, data, author)
            : applyStandaloneEdit(tx, existing, data),
      });
      if (request.reportId) await concludeReport(existing.id, actor);
      else await concludeStandaloneMaintenance(existing.id, actor);
      clearProjectDerivedCaches();
    } else {
      await discardEditRequest(request, { status, actor, notes, label });
    }
    logOperationalReportEvent("maintenance_edit_decision", {
      actorUserId: actor.id,
      reportId: request.reportId,
      maintenanceId: request.maintenanceId,
      outcome: "success",
      status,
    });
    res.json(
      request.reportId
        ? publicOperationalReport(await freshReport(existing.id))
        : publicMaintenance(await freshMaintenance(existing.id)),
    );
  }),
);

// Manutenção não tem aprovação nem devolução. A mudança de status serve só para
// concluir registros que ficaram pendentes (fluxo antigo ou falha no PDF).
function assertCanConclude(user, supervisor, record, nextStatus) {
  if (nextStatus !== "APPROVED")
    throw fail(409, "Manutenções não passam mais por aprovação nem devolução.");
  if (
    record.createdByUserId !== user.id &&
    !canReviewMaintenance(user, supervisor)
  )
    throw fail(
      403,
      "Somente o responsável, o supervisor da manutenção ou um administrador pode concluir.",
    );
}

defineRoute(router, rdoRoute('PATCH /maintenance/:id/status', { summary: 'Concluir manutenção avulsa pendente', tag: 'rdo-operacional', responses: { 200: operationalReportSchema }, errors: [400, 401, 403, 404, 409], body: operationalStatusInputSchema }), asyncHandler(async (req, res) => {
    const data = operationalStatusInputSchema.parse(req.body);
    const [record, supervisor] = await Promise.all([
      freshMaintenance(req.params.id),
      maintenanceSupervisorState(),
    ]);
    if (!record || record.reportId)
      return res
        .status(404)
        .json({ error: "Manutenção avulsa não encontrada." });
    assertReportEmissionPermission(
      req.auth.user,
      ReportEmissionPermissions.MAINTENANCE,
    );
    if (record.status === "APPROVED" && data.status === "APPROVED")
      return res.json(publicMaintenance(record));
    assertCanConclude(req.auth.user, supervisor, record, data.status);
    if (!(await concludeStandaloneMaintenance(record.id, req.auth.user)))
      throw fail(500, "Não foi possível gerar o PDF da manutenção. Tente de novo.");
    logOperationalReportEvent("review_transition", {
      actorUserId: req.auth.user.id,
      maintenanceId: record.id,
      kind: "MAINTENANCE",
      outcome: "success",
      status: data.status,
    });
    res.json(publicMaintenance(await freshMaintenance(record.id)));
  }),
);

defineRoute(router, rdoRoute('GET /:id', { summary: 'Detalhe do relatório operacional', tag: 'rdo-operacional', responses: { 200: operationalReportSchema }, errors: [401, 403, 404] }), asyncHandler(async (req, res) => {
    const [report, supervisor] = await Promise.all([
      freshReport(req.params.id),
      maintenanceSupervisorState(),
    ]);
    if (
      !report ||
      !kindForReportType(report.reportType) ||
      !canAccessOperationalReport(req.auth.user, supervisor, report)
    ) {
      return res
        .status(404)
        .json({ error: "Relatório interno não encontrado." });
    }
    res.json(publicOperationalReport(report));
  }),
);

defineRoute(router, rdoRoute('PUT /:id', { summary: 'Editar relatório operacional', tag: 'rdo-operacional', responses: { 200: operationalReportSchema, 202: operationalReportSchema }, errors: [400, 401, 403, 404, 409], body: operationalReportInputSchema }), asyncHandler(async (req, res) => {
    const data = operationalReportInputSchema.parse(req.body);
    const existing = await freshReport(req.params.id);
    const kind = kindForReportType(existing?.reportType);
    if (!existing || !kind)
      return res
        .status(404)
        .json({ error: "Relatório interno não encontrado." });
    if (kind !== data.kind)
      throw fail(400, "O tipo do relatório não pode ser alterado.");
    assertCanEditOperationalRecord(
      req.auth.user,
      kind,
      existing.createdByUserId,
    );
    assertMaintenanceEditable(existing);
    for (const input of data.maintenanceRecords) {
      if (!input.id) continue;
      const oldRecord = existing.maintenanceRecords.find(
        (item) => item.id === input.id,
      );
      if (!oldRecord) throw fail(400, "Manutenção não pertence a este RDO.");
      const retainedPhotoCount = oldRecord.attachments.filter(
        (item) =>
          item.kind === "PHOTO" && !input.removePhotoIds.includes(item.id),
      ).length;
      if (retainedPhotoCount + input.photos.length > 10)
        throw fail(400, "Cada manutenção aceita no máximo 10 fotos.");
    }
    if (kind === "MAINTENANCE" && isAutomaticallyConcluded(existing)) {
      const { updated, recordIds } = await previewEdit((tx) =>
        applyReportEdit(tx, existing, data, req.auth.user),
      );
      const codes = new Map(
        updated.maintenanceRecords.map((item) => [item.id, item.equipment.code]),
      );
      await createEditRequest({
        target: { reportId: existing.id },
        data,
        changes: describeReportEdit(existing, updated, data, recordIds),
        equipmentCodes: recordIds.map((id) => codes.get(id)),
        label: reportLabel(existing),
        actor: req.auth.user,
      });
      return res
        .status(202)
        .json(publicOperationalReport(await freshReport(existing.id)));
    }
    const { updated, recordIds, removedPaths } = await prisma.$transaction(
      (tx) => applyReportEdit(tx, existing, data, req.auth.user),
    );
    await cleanupMaintenanceStoragePaths(removedPaths);
    for (let index = 0; index < data.maintenanceRecords.length; index += 1) {
      const input = data.maintenanceRecords[index];
      const record = updated.maintenanceRecords.find(
        (item) => item.id === recordIds[index],
      );
      // eslint-disable-next-line no-await-in-loop
      await removeMaintenancePhotos(prisma, record.id, input.removePhotoIds);
      // eslint-disable-next-line no-await-in-loop
      await persistPhotos(record.id, record.equipment.code, input.photos);
    }
    if (kind === "MAINTENANCE")
      await concludeReport(updated.id, req.auth.user);
    clearProjectDerivedCaches();
    res.json(publicOperationalReport(await freshReport(updated.id)));
  }),
);

defineRoute(router, rdoRoute('PATCH /:id/status', { summary: 'Mudar o status do relatório operacional', tag: 'rdo-operacional', responses: { 200: operationalReportSchema }, errors: [400, 401, 403, 404, 409], body: operationalStatusInputSchema }), asyncHandler(async (req, res) => {
    const data = operationalStatusInputSchema.parse(req.body);
    const [report, supervisor] = await Promise.all([
      freshReport(req.params.id),
      maintenanceSupervisorState(),
    ]);
    const kind = kindForReportType(report?.reportType);
    if (!report || !kind)
      return res
        .status(404)
        .json({ error: "Relatório interno não encontrado." });
    assertReportEmissionPermission(req.auth.user, permissionForKind(kind));
    if (report.status === "APPROVED" && data.status === "APPROVED")
      return res.json(publicOperationalReport(report));
    if (kind === "MAINTENANCE") {
      assertCanConclude(req.auth.user, supervisor, report, data.status);
      if (!(await concludeReport(report.id, req.auth.user)))
        throw fail(500, "Não foi possível gerar os PDFs da manutenção. Tente de novo.");
    } else if (data.status === "PENDING") {
      if (
        report.createdByUserId !== req.auth.user.id &&
        req.auth.user.accountType !== "ADMIN"
      )
        throw fail(403, "Somente o responsável pode reenviar este relatório.");
      assertOperationalTransition(report.status, "PENDING");
      await prisma.$transaction(async (tx) => {
        const changed = await tx.report.updateMany({
          where: {
            id: report.id,
            status: { in: ["PENDING", "RETURNED"] },
          },
          data: { status: "PENDING", reviewNotes: null, returnedAt: null },
        });
        if (changed.count !== 1)
          throw fail(409, "O relatório já foi revisado por outra pessoa.");
        await tx.operationalReviewAudit.create({
          data: {
            reportId: report.id,
            actorUserId: req.auth.user.id,
            actorNameSnapshot: req.auth.user.name,
            previousStatus: report.status,
            nextStatus: "PENDING",
          },
        });
      });
    } else {
      if (!canReviewProduction(req.auth.user))
        throw fail(
          403,
          "Apenas o gestor de RDO pode revisar relatórios de produção.",
        );
      assertOperationalTransition(report.status, data.status);
      await prisma.$transaction(async (tx) => {
        const changed = await tx.report.updateMany({
          where: { id: report.id, status: { in: ["PENDING", "RETURNED"] } },
          data: {
            status: data.status,
            reviewedByUserId: req.auth.user.id,
            reviewNotes: data.reviewNotes || null,
            approvedAt: data.status === "APPROVED" ? new Date() : null,
            returnedAt: data.status === "RETURNED" ? new Date() : null,
          },
        });
        if (changed.count !== 1)
          throw fail(409, "O relatório já foi revisado por outra pessoa.");
        await tx.operationalReviewAudit.create({
          data: {
            reportId: report.id,
            actorUserId: req.auth.user.id,
            actorNameSnapshot: req.auth.user.name,
            previousStatus: report.status,
            nextStatus: data.status,
            notes: data.reviewNotes || null,
          },
        });
      });
    }
    clearProjectDerivedCaches();
    logOperationalReportEvent("review_transition", {
      actorUserId: req.auth.user.id,
      reportId: report.id,
      kind,
      outcome: "success",
      status: data.status,
    });
    res.json(publicOperationalReport(await freshReport(report.id)));
  }),
);

router.use((error, req, _res, next) => {
  if (error?.statusCode === 403) {
    logOperationalReportEvent(
      "permission_denied",
      {
        actorUserId: req.auth?.user?.id,
        reportId: req.params?.id,
        route: `${req.method} ${req.route?.path || req.path}`,
        outcome: "denied",
        errorCode: error.statusCode,
        errorName: error.name || "Error",
      },
      { level: "warn" },
    );
  }
  next(error);
});

export {
  assertCanEditOperationalRecord,
  loadEquipmentForMaintenance,
  publicMaintenance,
  publicOperationalReport,
};
export default router;
