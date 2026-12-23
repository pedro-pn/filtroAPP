import { randomUUID } from "node:crypto";

import prisma from "../prisma.js";
import {
  cleanupMaintenanceStoragePaths,
  serializeMaintenanceAttachment,
  storeMaintenancePhotoFile,
} from "./maintenance-attachments.js";
import { dateKey } from "./maintenance-conclusion.js";

export const MAINTENANCE_EDIT_PENDING_KIND = "MAINTENANCE_EDIT_PENDING";
export const MAINTENANCE_EDIT_DECIDED_KIND = "MAINTENANCE_EDIT_DECIDED";
export const MAINTENANCE_EDIT_NOTIFICATION_KINDS = Object.freeze([
  MAINTENANCE_EDIT_PENDING_KIND,
  MAINTENANCE_EDIT_DECIDED_KIND,
]);

function fail(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

const brDate = (value) => dateKey(value).split("-").reverse().join("/");
const lines = (items) => items.filter(Boolean).join("\n");

function maintenanceFields(record) {
  return {
    Equipamento: `${record.equipment.code} — ${record.equipment.name}`,
    "Serviços realizados": lines(
      (record.selectedServices || []).map((item) => item.label),
    ),
    Observações: record.observations || "",
    "Serviços de terceiros": lines(
      (record.thirdPartyServices || []).map(
        (item) =>
          `${brDate(item.serviceDate)} · ${item.location} · ${item.description}`,
      ),
    ),
  };
}

function shiftNames(report, ids) {
  const wanted = new Set(ids || []);
  return lines(
    (report.collaborators || [])
      .map((item) => item.collaborator)
      .filter((item) => wanted.has(item.id))
      .map((item) => item.name)
      .sort((left, right) => left.localeCompare(right, "pt-BR")),
  );
}

function reportFields(report) {
  const conditions = report.specialConditions || {};
  const night = conditions.noturnoDetails;
  return {
    Data: brDate(report.reportDate),
    Chegada: report.arrivalTime,
    Saída: report.departureTime,
    Intervalo: report.lunchBreak,
    Equipe: shiftNames(report, conditions.daytimeCollaboratorIds),
    "Turno noturno": night?.enabled
      ? lines([
          `${night.inicio} às ${night.termino} · intervalo ${night.intervalo}`,
          shiftNames(report, night.collaboratorIds),
        ])
      : "",
    "Justificativa da hora extra": report.overtimeReason || "",
    "Atividades do dia": report.dailyDescription || "",
  };
}

function diffFields(before, after, prefix = "") {
  return Object.keys({ ...before, ...after })
    .filter((key) => (before[key] || "") !== (after[key] || ""))
    .map((key) => ({
      field: `${prefix}${key}`,
      before: before[key] || "",
      after: after[key] || "",
    }));
}

function photoChanges(card, prefix) {
  const changes = [];
  if (card?.photos?.length)
    changes.push({
      field: `${prefix}Fotos adicionadas`,
      before: "",
      after: String(card.photos.length),
    });
  if (card?.removePhotoIds?.length)
    changes.push({
      field: `${prefix}Fotos removidas`,
      before: String(card.removePhotoIds.length),
      after: "",
    });
  return changes;
}

// Antes e depois campo a campo, já em texto legível: é o que o aprovador vê e o
// que fica na trilha, mesmo que nomes e cadastros mudem depois.
export function describeStandaloneEdit(before, after, data) {
  return [
    ...diffFields(
      {
        "Data da manutenção": brDate(before.maintenanceDate),
        ...maintenanceFields(before),
      },
      {
        "Data da manutenção": brDate(after.maintenanceDate),
        ...maintenanceFields(after),
      },
    ),
    ...photoChanges(data, ""),
  ];
}

export function describeReportEdit(before, after, data, recordIds) {
  const changes = diffFields(reportFields(before), reportFields(after));
  const cards = new Map(
    recordIds.map((id, index) => [id, data.maintenanceRecords[index]]),
  );
  const previous = new Map(
    before.maintenanceRecords.map((item) => [item.id, item]),
  );
  for (const record of after.maintenanceRecords) {
    const old = previous.get(record.id);
    const prefix = `Manutenção ${record.equipment.code} · `;
    changes.push(
      ...diffFields(
        old ? maintenanceFields(old) : {},
        maintenanceFields(record),
        old ? prefix : `Nova manutenção ${record.equipment.code} · `,
      ),
      ...photoChanges(cards.get(record.id), prefix),
    );
    previous.delete(record.id);
  }
  for (const record of previous.values())
    changes.push(
      ...diffFields(
        maintenanceFields(record),
        {},
        `Manutenção excluída ${record.equipment.code} · `,
      ),
    );
  return changes;
}

// Aplica a edição de verdade e desfaz: valida exatamente o que a aprovação vai
// gravar e devolve o "depois" para a comparação.
export async function previewEdit(apply, database = prisma) {
  const rollback = new Error("preview");
  let result;
  try {
    await database.$transaction(async (tx) => {
      result = await apply(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return result;
}

const cardsOf = (data) => data.maintenanceRecords || [data];

// Fotos novas vão para o disco já no pedido; só viram anexo na aprovação.
async function storePhotos(data, equipmentCodes) {
  const stored = [];
  try {
    const cards = [];
    for (const [index, card] of cardsOf(data).entries()) {
      const photos = [];
      for (const upload of card.photos || []) {
        // eslint-disable-next-line no-await-in-loop
        const photo = await storeMaintenancePhotoFile(
          equipmentCodes[index],
          upload,
        );
        photos.push(photo);
        stored.push(photo.storagePath);
      }
      cards.push({ ...card, photos });
    }
    return {
      payload: data.maintenanceRecords
        ? { ...data, maintenanceRecords: cards }
        : cards[0],
      stored,
    };
  } catch (error) {
    await cleanupMaintenanceStoragePaths(stored);
    throw error;
  }
}

export async function createEditRequest(
  { target, data, changes, equipmentCodes, label, actor },
  database = prisma,
) {
  if (!changes.length) throw fail(400, "Nenhuma alteração para enviar.");
  const { payload, stored } = await storePhotos(data, equipmentCodes);
  try {
    return await database.$transaction(async (tx) => {
      const request = await tx.maintenanceEditRequest.create({
        data: {
          ...target,
          payload,
          changes,
          requestedByUserId: actor.id,
          requestedByNameSnapshot: actor.name,
        },
      });
      await tx.notificationEvent.create({
        data: {
          kind: MAINTENANCE_EDIT_PENDING_KIND,
          dedupeKey: `maintenance-edit-pending:${request.id}`,
          data: { ...target, label, requestedByName: actor.name },
        },
      });
      return request;
    });
  } catch (error) {
    await cleanupMaintenanceStoragePaths(stored);
    if (error?.code === "P2002")
      throw fail(
        409,
        "Já existe uma edição aguardando aprovação. Cancele-a para enviar outra.",
      );
    throw error;
  }
}

function pendingPhotos(request) {
  return cardsOf(request.payload || {}).flatMap((card) => card.photos || []);
}

async function decide(tx, request, { status, actor, notes, label }) {
  const changed = await tx.maintenanceEditRequest.updateMany({
    where: { id: request.id, status: "PENDING" },
    data: {
      status,
      payload: {},
      decidedByUserId: actor.id,
      decidedByNameSnapshot: actor.name,
      decisionNotes: notes || null,
      decidedAt: new Date(),
    },
  });
  if (changed.count !== 1)
    throw fail(409, "Esta edição já foi decidida por outra pessoa.");
  await tx.notificationEvent.deleteMany({
    where: { dedupeKey: `maintenance-edit-pending:${request.id}` },
  });
  if (status !== "CANCELED" && request.requestedByUserId !== actor.id)
    await tx.notificationEvent.create({
      data: {
        kind: MAINTENANCE_EDIT_DECIDED_KIND,
        dedupeKey: `maintenance-edit-decided:${request.id}`,
        data: {
          reportId: request.reportId,
          maintenanceId: request.maintenanceId,
          requestedByUserId: request.requestedByUserId,
          label,
          status,
          decidedByName: actor.name,
          notes: notes || null,
        },
      },
    });
}

// Recusa (aprovador) ou cancelamento (autor): a versão publicada não muda.
export async function discardEditRequest(request, decision, database = prisma) {
  await database.$transaction((tx) => decide(tx, request, decision));
  await cleanupMaintenanceStoragePaths(
    pendingPhotos(request).map((item) => item.storagePath),
  );
}

// `apply(tx, data)` grava a edição e devolve { updated, recordIds, removedPaths }.
export async function approveEditRequest(
  request,
  { apply, ...decision },
  database = prisma,
) {
  const cards = cardsOf(request.payload);
  const data = request.payload.maintenanceRecords
    ? {
        ...request.payload,
        maintenanceRecords: cards.map((card) => ({ ...card, photos: [] })),
      }
    : { ...request.payload, photos: [] };
  const removedPaths = [];
  const updated = await database.$transaction(async (tx) => {
    // Primeiro a decisão: duas aprovações simultâneas não aplicam duas vezes.
    await decide(tx, request, { ...decision, status: "APPROVED" });
    const result = await apply(tx, data);
    removedPaths.push(...result.removedPaths);
    for (const [index, card] of cards.entries()) {
      const maintenanceId = result.recordIds[index];
      if (card.removePhotoIds?.length) {
        const where = {
          maintenanceId,
          kind: "PHOTO",
          id: { in: card.removePhotoIds },
        };
        // eslint-disable-next-line no-await-in-loop
        const removed = await tx.maintenanceAttachment.findMany({ where });
        removedPaths.push(...removed.map((item) => item.storagePath));
        // eslint-disable-next-line no-await-in-loop
        await tx.maintenanceAttachment.deleteMany({ where });
      }
      if (card.photos?.length)
        // eslint-disable-next-line no-await-in-loop
        await tx.maintenanceAttachment.createMany({
          data: card.photos.map((photo) => ({
            maintenanceId,
            kind: "PHOTO",
            mimeType: "image/jpeg",
            fileName: photo.fileName,
            storagePath: photo.storagePath,
            publicToken: photo.publicToken || randomUUID(),
          })),
        });
    }
    return result.updated;
  });
  await cleanupMaintenanceStoragePaths(removedPaths);
  return updated;
}

export function findPendingPhoto(request, token) {
  return pendingPhotos(request).find((item) => item.publicToken === token);
}

export function publicEditRequest(request) {
  return {
    id: request.id,
    status: request.status,
    changes: request.changes,
    requestedByUserId: request.requestedByUserId,
    requestedByName: request.requestedByNameSnapshot,
    decidedByName: request.decidedByNameSnapshot,
    decisionNotes: request.decisionNotes,
    createdAt: request.createdAt,
    decidedAt: request.decidedAt,
    photos: pendingPhotos(request).map((photo) => ({
      ...serializeMaintenanceAttachment({
        id: photo.publicToken,
        kind: "PHOTO",
        fileName: photo.fileName,
        mimeType: "image/jpeg",
        createdAt: request.createdAt,
      }),
      url: `/api/rdo/operational-reports/maintenance/edit-requests/${request.id}/photos/${photo.publicToken}`,
    })),
  };
}
