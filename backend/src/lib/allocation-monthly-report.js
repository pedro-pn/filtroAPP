import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

import { reportWorkLocation } from '../../../shared/modules/rdo-project-context.js';
import { rdoMainShiftLabels } from '../../../shared/modules/rdo-night-only.js';
import prisma from './prisma.js';
import { formatCnpj } from './cnpj.js';
import { buildMonthlyAllocationReportEmailTemplate } from './email-templates.js';
import { runTrackedJob } from './jobs/runner.js';
import { loadConfirmedReviewDays } from './efetivo/allocation-review/confirmed-days.js';
import { getReviewMonth } from './efetivo/allocation-review/read-model.js';
import { getAllocationTrailsForRange } from './acompanhamento/allocation-audit.js';
import { nthBusinessDayOfMonth, weekStartsTouchingMonth } from './calendar/business-day-deadline.js';
import { loadCorporateCalendar, resolveCorporateCalendar } from './calendar/corporate-calendar.js';
import { getMissingMailerConfig, sendMail } from './mailer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logoColorPath = path.resolve(__dirname, '../../assets/Logo/LOGO_COLORIDO.png');
const JOB_INTERVAL_MS = 60 * 60 * 1000;
const ALLOCATION_STATUSES = ['APPROVED', 'SIGNED'];
const REPORT_TIME_ZONE = 'America/Sao_Paulo';
const reportCalendarFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: REPORT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
});

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function stringValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeName(value) {
  return stringValue(value).replace(/\s+/g, ' ').toLowerCase();
}

function normalizeEmail(value) {
  return stringValue(value).toLowerCase();
}

function uniqueRecipientsByEmail(recipients) {
  const byEmail = new Map();
  for (const recipient of recipients || []) {
    const email = normalizeEmail(recipient?.email);
    if (!email || byEmail.has(email)) continue;
    byEmail.set(email, { ...recipient, email });
  }
  return Array.from(byEmail.values());
}

function errorMessage(error) {
  return String(error?.message || error).slice(0, 1000);
}

async function claimRecipientDelivery({ yearMonth, email, client }) {
  try {
    await client.allocationReportRecipientDelivery.create({
      data: { yearMonth, email, status: 'CLAIMED' }
    });
    return true;
  } catch (error) {
    if (error?.code === 'P2002') {
      const retry = await client.allocationReportRecipientDelivery.updateMany({
        where: { yearMonth, email, status: 'ERROR' },
        data: { status: 'CLAIMED', error: null, sentAt: null, claimedAt: new Date() }
      });
      return retry.count === 1;
    }
    throw error;
  }
}

async function markRecipientDelivery({ yearMonth, email, client, status, error = null }) {
  await client.allocationReportRecipientDelivery.updateMany({
    where: { yearMonth, email },
    data: {
      status,
      error,
      sentAt: status === 'SENT' ? new Date() : null
    }
  });
}

function monthStart(yearMonth) {
  const match = String(yearMonth || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const start = new Date(Date.UTC(year, month - 1, 1));
  if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month - 1) return null;
  return start;
}

function nextMonth(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
}

function toDateKey(value) {
  const date = new Date(value);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function formatDatePt(value) {
  const date = new Date(value);
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
}

function monthLabel(yearMonth) {
  const start = monthStart(yearMonth);
  if (!start) return yearMonth;
  return start.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function reportCalendar(now) {
  const parts = Object.fromEntries(reportCalendarFormatter.formatToParts(now).map(part => [part.type, part.value]));
  return { yearMonth: `${parts.year}-${parts.month}`, day: Number(parts.day) };
}

export function previousYearMonth(now = new Date()) {
  const current = monthStart(reportCalendar(now).yearMonth);
  const previous = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 1, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`;
}

function assertClosedMonth(yearMonth, now) {
  if (!validateYearMonth(yearMonth)) {
    const error = new Error('Mês inválido. Use o formato YYYY-MM.');
    error.statusCode = 400;
    throw error;
  }
  if (yearMonth >= reportCalendar(now).yearMonth) {
    const error = new Error('O relatório mensal só pode ser enviado após o fechamento do mês em America/Sao_Paulo.');
    error.statusCode = 409;
    throw error;
  }
}

function collaboratorSnapshot(value) {
  if (typeof value === 'string') return { id: '', name: value.trim(), role: '' };
  const record = asRecord(value);
  return {
    id: stringValue(record.id),
    name: stringValue(record.name),
    role: stringValue(record.role)
  };
}

function allocationKey({ date, collaboratorId, collaboratorName, projectId, shift }) {
  return [
    date,
    collaboratorId ? `id:${collaboratorId}` : `name:${normalizeName(collaboratorName)}`,
    projectId,
    shift
  ].join('|');
}

function reportAllocationEntries(report) {
  const entries = [];
  const date = toDateKey(report.reportDate);
  const project = report.project || {};
  const projectName = [project.code, project.name].filter(Boolean).join(' - ');
  const workLocation = reportWorkLocation(project, asRecord(report.specialConditions).workLocation) || stringValue(project.location);
  const clientName = stringValue(project.clientName);
  const projectCnpj = formatCnpj(project.clientCnpj);
  const collaboratorById = new Map();
  // Somente turno noturno: a equipe principal do RDO trabalhou à noite.
  const mainShift = rdoMainShiftLabels(report.specialConditions).shift;

  for (const link of report.collaborators || []) {
    const collaborator = link.collaborator || {};
    const entry = {
      date,
      collaboratorId: stringValue(link.collaboratorId || collaborator.id),
      collaboratorName: stringValue(collaborator.name),
      collaboratorRole: stringValue(link.roleNameSnapshot || collaborator.jobRole?.name),
      shift: mainShift,
      projectId: report.projectId,
      projectCode: project.code || '',
      projectName,
      workLocation,
      clientName,
      clientCnpj: projectCnpj,
      reportId: report.id,
      sequenceNumber: report.sequenceNumber,
      kind: 'PROJECT',
      source: 'RDO',
      reviewed: false
    };
    if (entry.collaboratorId) collaboratorById.set(entry.collaboratorId, entry);
    if (entry.collaboratorName) entries.push(entry);
  }

  const nightDetails = asRecord(asRecord(report.specialConditions).noturnoDetails);
  const nightIds = Array.isArray(nightDetails.collaboratorIds)
    ? nightDetails.collaboratorIds.filter(id => typeof id === 'string' && id.trim())
    : [];
  const nightSnapshots = Array.isArray(nightDetails.colaboradores)
    ? nightDetails.colaboradores.map(collaboratorSnapshot)
    : [];
  const usedSnapshotIndexes = new Set();

  nightIds.forEach((id, index) => {
    const snapshot = nightSnapshots[index] || {};
    const linked = collaboratorById.get(id) || {};
    usedSnapshotIndexes.add(index);
    const name = snapshot.name || linked.collaboratorName || id;
    if (!name) return;
    entries.push({
      date,
      collaboratorId: id,
      collaboratorName: name,
      collaboratorRole: snapshot.role || linked.collaboratorRole || '',
      shift: 'Noturno',
      projectId: report.projectId,
      projectCode: project.code || '',
      projectName,
      workLocation,
      clientName,
      clientCnpj: projectCnpj,
      reportId: report.id,
      sequenceNumber: report.sequenceNumber
    });
  });

  nightSnapshots.forEach((snapshot, index) => {
    if (usedSnapshotIndexes.has(index) || !snapshot.name) return;
    entries.push({
      date,
      collaboratorId: snapshot.id || '',
      collaboratorName: snapshot.name,
      collaboratorRole: snapshot.role || '',
      shift: 'Noturno',
      projectId: report.projectId,
      projectCode: project.code || '',
      projectName,
      workLocation,
      clientName,
      clientCnpj: projectCnpj,
      reportId: report.id,
      sequenceNumber: report.sequenceNumber
    });
  });

  return entries;
}

export function validateYearMonth(yearMonth) {
  return Boolean(monthStart(yearMonth));
}

// Conferência semanal de alocação (feature 037): rótulos das situações sem projeto.
export const REVIEW_KIND_LABELS = Object.freeze({
  SEDE: 'Sede',
  FOLGA: 'Folga',
  FERIAS: 'Férias',
  AFASTAMENTO: 'Afastamento',
  TREINAMENTO: 'Treinamento',
  FALTA: 'Falta',
  VISITA_TECNICA: 'Visita técnica'
});

/*
 * Situações do Efetivo substituem as entradas de RDO do mesmo colaborador e data; decisões
 * confirmadas têm prioridade. Projeto e viagem levam o CNPJ do cliente; situações sem projeto
 * saem sem CNPJ. Preserva o turno do RDO do mesmo projeto (inclusive noturno); senão, diurno.
 */
export async function applyReviewedDays({ entries, fromDate, toDate, client, additionalDays = [] }) {
  const confirmedDays = await loadConfirmedReviewDays({ from: fromDate, to: toDate }, client);
  const confirmedKeys = new Set(confirmedDays.map(day => `${day.date}|${day.collaboratorId}`));
  const reviewDays = [
    ...additionalDays.filter(day => !confirmedKeys.has(`${day.date}|${day.collaboratorId}`))
      .map(day => ({ ...day, source: 'EFETIVO', reviewed: false })),
    ...confirmedDays.map(day => ({ ...day, source: 'REVIEW', reviewed: true }))
  ];
  if (!reviewDays.length) return { entries, reviewedDayCount: 0 };
  const reviewedKeys = new Set(reviewDays.map(day => `${day.date}|${day.collaboratorId}`));
  const kept = [];
  const replaced = new Map();
  for (const entry of entries) {
    const key = `${entry.date}|${entry.collaboratorId}`;
    if (entry.collaboratorId && reviewedKeys.has(key)) {
      const list = replaced.get(key) || [];
      list.push(entry);
      replaced.set(key, list);
    } else {
      kept.push(entry);
    }
  }
  const projectIds = [...new Set(reviewDays.flatMap(day => day.projectIds))];
  const collaboratorIds = [...new Set(reviewDays.map(day => day.collaboratorId))];
  const [projects, collaborators] = await Promise.all([
    projectIds.length && client.project?.findMany
      ? client.project.findMany({
        where: { id: { in: projectIds } },
        select: { id: true, code: true, name: true, location: true, additionalWorkLocations: true, clientName: true, clientCnpj: true, managerOnly: true, deletedAt: true }
      })
      : [],
    collaboratorIds.length && client.collaborator?.findMany
      ? client.collaborator.findMany({
        where: { id: { in: collaboratorIds } },
        select: { id: true, name: true, jobRole: { select: { name: true } } }
      })
      : []
  ]);
  const projectById = new Map(projects.map(project => [project.id, project]));
  const collaboratorById = new Map(collaborators.map(collaborator => [collaborator.id, collaborator]));
  for (const day of reviewDays) {
    const key = `${day.date}|${day.collaboratorId}`;
    const previous = replaced.get(key) || [];
    const collaborator = collaboratorById.get(day.collaboratorId);
    const base = {
      date: day.date,
      collaboratorId: day.collaboratorId,
      collaboratorName: stringValue(collaborator?.name) || previous[0]?.collaboratorName || '',
      collaboratorRole: stringValue(collaborator?.jobRole?.name) || previous[0]?.collaboratorRole || '',
      kind: day.kind,
      source: day.source,
      reviewed: day.reviewed
    };
    if (!base.collaboratorName) continue;
    // Visita técnica vinculada à missão sai como projeto; sem missão, sai só com o nome digitado.
    if (day.kind === 'PROJECT' || day.kind === 'TRAVEL' || (day.kind === 'VISITA_TECNICA' && day.projectIds.length)) {
      for (const projectId of day.projectIds) {
        const project = projectById.get(projectId);
        if (!project || project.deletedAt || project.managerOnly) continue;
        const sameProject = previous.filter(entry => entry.projectId === projectId);
        const shifts = sameProject.length ? sameProject : [{ shift: 'Diurno', reportId: null, sequenceNumber: null }];
        for (const shiftEntry of shifts) {
          kept.push({
            ...base,
            shift: shiftEntry.shift,
            projectId,
            projectCode: project.code || '',
            projectName: `${{ TRAVEL: 'Viagem · ', VISITA_TECNICA: 'Visita técnica · ' }[day.kind] || ''}${[project.code, project.name].filter(Boolean).join(' - ')}`,
            workLocation: reportWorkLocation(project, null) || stringValue(project.location),
            clientName: stringValue(project.clientName),
            clientCnpj: formatCnpj(project.clientCnpj),
            reportId: shiftEntry.reportId || null,
            sequenceNumber: shiftEntry.sequenceNumber ?? null
          });
        }
      }
    } else {
      kept.push({
        ...base,
        shift: '—',
        projectId: null,
        projectCode: '',
        projectName: [REVIEW_KIND_LABELS[day.kind] || day.kind, day.visitName].filter(Boolean).join(' · '),
        workLocation: '',
        clientName: '',
        clientCnpj: '',
        reportId: null,
        sequenceNumber: null
      });
    }
  }
  return { entries: kept, reviewedDayCount: confirmedKeys.size };
}

export async function buildMonthlyAllocationSummary({ yearMonth, client = prisma, now = new Date(), loadReviewMonth = getReviewMonth }) {
  const fromDate = monthStart(yearMonth);
  if (!fromDate) {
    const error = new Error('Mês inválido. Use o formato YYYY-MM.');
    error.statusCode = 400;
    throw error;
  }
  const toDate = nextMonth(fromDate);

  const reports = await client.report.findMany({
    where: {
      deletedAt: null,
      reportType: 'RDO',
      status: { in: ALLOCATION_STATUSES },
      reportDate: { gte: fromDate, lt: toDate },
      project: { managerOnly: false, deletedAt: null }
    },
    select: {
      id: true,
      projectId: true,
      reportDate: true,
      sequenceNumber: true,
      specialConditions: true,
      project: { select: { id: true, code: true, name: true, location: true, additionalWorkLocations: true, clientName: true, clientCnpj: true } },
      collaborators: {
        select: {
          collaboratorId: true,
          roleNameSnapshot: true,
          collaborator: { select: { id: true, name: true, jobRole: { select: { name: true } } } }
        }
      }
    },
    orderBy: [{ reportDate: 'asc' }, { sequenceNumber: 'asc' }]
  });

  const entriesByKey = new Map();
  for (const report of reports) {
    for (const entry of reportAllocationEntries(report)) {
      const key = allocationKey(entry);
      if (!entriesByKey.has(key)) entriesByKey.set(key, entry);
    }
  }

  // As situações sem RDO também aparecem antes da confirmação, como na conferência do Efetivo.
  // Projetos continuam vindo dos RDOs aprovados/assinados ou de dias efetivamente conferidos.
  const reviewMonth = await loadReviewMonth({ yearMonth, now }, {
    database: client,
    getTrails: range => getAllocationTrailsForRange(range, { database: client })
  });
  const additionalDays = reviewMonth.rows.flatMap(row => row.days
    .filter(day => day.eligible && !day.isFuture && day.value
      && (day.value.kind === 'TRAVEL' || Object.hasOwn(REVIEW_KIND_LABELS, day.value.kind)))
    .map(day => ({ collaboratorId: row.collaborator.id, date: day.date, ...day.value })));

  const { entries: mergedEntries, reviewedDayCount } = await applyReviewedDays({
    entries: Array.from(entriesByKey.values()), fromDate, toDate, client, additionalDays
  });
  const entries = mergedEntries.sort((a, b) => (
    a.collaboratorName.localeCompare(b.collaboratorName, 'pt-BR') ||
    a.date.localeCompare(b.date) ||
    a.projectName.localeCompare(b.projectName, 'pt-BR') ||
    a.shift.localeCompare(b.shift, 'pt-BR')
  ));

  const collaboratorMap = new Map();
  for (const entry of entries) {
    const key = entry.collaboratorId || normalizeName(entry.collaboratorName);
    if (!collaboratorMap.has(key)) {
      collaboratorMap.set(key, {
        collaboratorId: entry.collaboratorId,
        collaboratorName: entry.collaboratorName,
        collaboratorRole: entry.collaboratorRole,
        days: []
      });
    }
    collaboratorMap.get(key).days.push({
      date: entry.date,
      shift: entry.shift,
      projectId: entry.projectId,
      projectCode: entry.projectCode,
      projectName: entry.projectName,
      workLocation: entry.workLocation,
      clientName: entry.clientName,
      clientCnpj: entry.clientCnpj,
      reportId: entry.reportId,
      sequenceNumber: entry.sequenceNumber,
      kind: entry.kind,
      source: entry.source,
      reviewed: entry.reviewed
    });
  }

  const collaborators = Array.from(collaboratorMap.values()).sort((a, b) => (
    a.collaboratorName.localeCompare(b.collaboratorName, 'pt-BR')
  ));

  const uniqueDays = new Set(entries.map(entry => entry.date));
  const uniqueProjects = new Set(entries.map(entry => entry.projectId).filter(Boolean));

  return {
    yearMonth,
    label: monthLabel(yearMonth),
    generatedAt: new Date(),
    summary: {
      reportCount: reports.length,
      collaboratorCount: collaborators.length,
      allocationCount: entries.length,
      dayCount: uniqueDays.size,
      projectCount: uniqueProjects.size,
      reviewedDayCount
    },
    entries,
    collaborators
  };
}

function truncateText(text, maxLength) {
  const value = String(text || '');
  return value.length > maxLength ? `${value.slice(0, Math.max(0, maxLength - 3))}...` : value;
}

function truncateTextToWidth(text, font, size, maxWidth) {
  const value = String(text || '');
  let length = value.length;
  while (length > 3 && font.widthOfTextAtSize(truncateText(value, length), size) > maxWidth) length -= 1;
  return truncateText(value, length);
}

function drawText(page, text, x, y, options) {
  page.drawText(String(text ?? ''), { x, y, ...options });
}

function drawAllocationTableHeader(page, fonts, y) {
  page.drawRectangle({ x: 36, y: y - 8, width: 770, height: 20, color: rgb(0.93, 0.96, 0.94) });
  const opts = { size: 8, font: fonts.bold, color: rgb(0.2, 0.31, 0.23) };
  drawText(page, 'Data', 42, y, opts);
  drawText(page, 'Turno', 92, y, opts);
  drawText(page, 'Projeto / Local da obra', 150, y, opts);
  drawText(page, 'Cliente', 460, y, opts);
  drawText(page, 'CNPJ', 650, y, opts);
}

async function embedLogo(pdf) {
  try {
    const bytes = await fs.readFile(logoColorPath);
    return await pdf.embedPng(bytes);
  } catch {
    return null;
  }
}

export async function buildMonthlyAllocationPdf(data) {
  const pdf = await PDFDocument.create();
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold)
  };
  const logo = await embedLogo(pdf);
  const pageSize = [841.89, 595.28];
  const margin = 36;
  const bottom = 34;
  let pageNumber = 0;
  let page;
  let y;

  function addPage() {
    page = pdf.addPage(pageSize);
    pageNumber += 1;
    y = 548;
    if (logo) {
      const maxLogoWidth = 82;
      const logoHeight = (logo.height / logo.width) * maxLogoWidth;
      page.drawImage(logo, { x: margin, y: 536, width: maxLogoWidth, height: logoHeight });
    }
    drawText(page, 'Relatório mensal de alocação de colaboradores', 132, 552, {
      size: 15,
      font: fonts.bold,
      color: rgb(0.14, 0.24, 0.17)
    });
    drawText(page, `Mês: ${data.label}`, 132, 532, {
      size: 10,
      font: fonts.regular,
      color: rgb(0.31, 0.36, 0.33)
    });
    drawText(page, `Gerado em ${new Date(data.generatedAt).toLocaleString('pt-BR')}`, 660, 532, {
      size: 8,
      font: fonts.regular,
      color: rgb(0.42, 0.45, 0.43)
    });
    page.drawLine({ start: { x: margin, y: 522 }, end: { x: 806, y: 522 }, thickness: 0.8, color: rgb(0.84, 0.88, 0.85) });
    y = 500;
  }

  function ensureSpace(requiredHeight) {
    if (y < bottom + requiredHeight) addPage();
  }

  function drawCollaboratorHeader(collaborator) {
    ensureSpace(80);
    page.drawRectangle({ x: margin, y: y - 18, width: 770, height: 26, color: rgb(0.97, 0.98, 0.97), borderColor: rgb(0.84, 0.88, 0.85), borderWidth: 0.6 });
    drawText(page, truncateText(collaborator.collaboratorName, 72), 44, y - 2, {
      size: 10,
      font: fonts.bold,
      color: rgb(0.14, 0.24, 0.17)
    });
    drawText(page, collaborator.collaboratorRole || '-', 520, y - 2, {
      size: 8,
      font: fonts.regular,
      color: rgb(0.42, 0.45, 0.43)
    });
    drawText(page, `${collaborator.days.length} alocação(ões)`, 704, y - 2, {
      size: 8,
      font: fonts.regular,
      color: rgb(0.42, 0.45, 0.43)
    });
    y -= 32;
    drawAllocationTableHeader(page, fonts, y);
    y -= 22;
  }

  addPage();

  const summaryItems = [
    ['RDOs', data.summary.reportCount],
    ['Colaboradores', data.summary.collaboratorCount],
    ['Alocações', data.summary.allocationCount],
    ['Dias com alocação', data.summary.dayCount],
    ['Projetos', data.summary.projectCount]
  ];
  summaryItems.forEach(([label, value], index) => {
    const x = margin + index * 150;
    page.drawRectangle({ x, y: 470, width: 136, height: 40, color: rgb(0.97, 0.98, 0.97), borderColor: rgb(0.84, 0.88, 0.85), borderWidth: 0.8 });
    drawText(page, String(value), x + 10, 492, { size: 14, font: fonts.bold, color: rgb(0.19, 0.31, 0.23) });
    drawText(page, label, x + 10, 478, { size: 8, font: fonts.regular, color: rgb(0.42, 0.45, 0.43) });
  });
  y = 440;

  if (data.collaborators.length === 0) {
    drawText(page, 'Nenhuma alocação encontrada para o mês.', margin, y, {
      size: 10,
      font: fonts.regular,
      color: rgb(0.42, 0.45, 0.43)
    });
  }

  for (const collaborator of data.collaborators) {
    drawCollaboratorHeader(collaborator);
    for (const day of collaborator.days) {
      if (y < bottom + 26) {
        addPage();
        drawCollaboratorHeader(collaborator);
      }
      page.drawLine({ start: { x: margin, y: y - 15 }, end: { x: 806, y: y - 15 }, thickness: 0.3, color: rgb(0.88, 0.9, 0.89) });
      drawText(page, formatDatePt(day.date), 42, y, { size: 8, font: fonts.regular, color: rgb(0.1, 0.1, 0.1) });
      drawText(page, day.shift, 92, y, { size: 8, font: fonts.regular, color: rgb(0.1, 0.1, 0.1) });
      drawText(page, truncateText(day.projectName, 52), 150, y, { size: 8, font: fonts.regular, color: rgb(0.1, 0.1, 0.1) });
      const offProject = day.projectId === null;
      const locationLine = offProject
        ? `Fora de projeto${day.reviewed ? ' · conferido' : ''}`
        : `Local da obra: ${day.workLocation || '-'}${day.reviewed ? ' · conferido' : ''}`;
      drawText(page, truncateTextToWidth(locationLine, fonts.regular, 7, 300), 150, y - 10, { size: 7, font: fonts.regular, color: rgb(0.42, 0.45, 0.43) });
      drawText(page, truncateText(day.clientName || '-', 30), 460, y, { size: 8, font: fonts.regular, color: rgb(0.1, 0.1, 0.1) });
      drawText(page, day.clientCnpj || '-', 650, y, { size: 8, font: fonts.regular, color: rgb(0.1, 0.1, 0.1) });
      y -= 26;
    }
    y -= 10;
  }

  const pageCount = pdf.getPageCount();
  for (let i = 0; i < pageCount; i += 1) {
    const current = pdf.getPage(i);
    drawText(current, `Página ${i + 1} de ${pageCount}`, 738, 18, {
      size: 8,
      font: fonts.regular,
      color: rgb(0.42, 0.45, 0.43)
    });
  }

  return Buffer.from(await pdf.save());
}

async function activeRecipients(client) {
  return uniqueRecipientsByEmail(await client.allocationReportRecipient.findMany({
    where: { isActive: true },
    select: { email: true, name: true },
    orderBy: { email: 'asc' }
  }));
}

async function recipientDeliveryState(yearMonth, recipients, client) {
  const rows = recipients.length ? await client.allocationReportRecipientDelivery.findMany({
    where: { yearMonth, email: { in: recipients.map(recipient => recipient.email) } },
    select: { email: true, status: true }
  }) : [];
  const delivered = rows.filter(row => row.status === 'SENT').length;
  const pending = recipients.length - delivered;
  return {
    recipientCount: recipients.length,
    delivered,
    pending,
    status: delivered === 0 ? 'ERROR' : (pending > 0 ? 'SENT_WITH_ERRORS' : 'SENT')
  };
}

export async function previewMonthlyAllocationDelivery({ yearMonth, now = new Date(), client = prisma } = {}) {
  assertClosedMonth(yearMonth, now);
  return recipientDeliveryState(yearMonth, await activeRecipients(client), client);
}

export async function sendMonthlyAllocationReport({ yearMonth, now = new Date(), mailer = sendMail, client = prisma, loadReviewMonth = getReviewMonth } = {}) {
  assertClosedMonth(yearMonth, now);
  const recipients = await activeRecipients(client);
  if (recipients.length === 0) return { skipped: true, reason: 'no_recipients', sent: 0 };

  const data = await buildMonthlyAllocationSummary({ yearMonth, client, now, loadReviewMonth });
  const pdf = await buildMonthlyAllocationPdf(data);
  const template = buildMonthlyAllocationReportEmailTemplate({
    monthLabel: data.label,
    summary: data.summary
  });

  let sent = 0;
  let skippedExisting = 0;
  let failed = 0;

  for (const recipient of recipients) {
    const claimed = await claimRecipientDelivery({ yearMonth, email: recipient.email, client });
    if (!claimed) {
      const existing = await client.allocationReportRecipientDelivery.findUnique({
        where: { yearMonth_email: { yearMonth, email: recipient.email } },
        select: { status: true }
      });
      if (existing?.status === 'SENT') skippedExisting += 1;
      continue;
    }

    try {
      const delivery = await mailer({
        to: recipient.email,
        ...template,
        attachments: [{
          filename: `alocacao-colaboradores-${yearMonth}.pdf`,
          content: pdf,
          contentType: 'application/pdf'
        }]
      });
      if (delivery?.skipped) throw new Error(`Envio não realizado: ${delivery.reason || 'mailer_skipped'}.`);
      if (Array.isArray(delivery?.accepted) && !delivery.accepted.some(email => normalizeEmail(email) === recipient.email)) {
        throw new Error('O servidor SMTP não aceitou o destinatário.');
      }
    } catch (error) {
      failed += 1;
      await markRecipientDelivery({
        yearMonth,
        email: recipient.email,
        client,
        status: 'ERROR',
        error: errorMessage(error)
      }).catch(() => {});
      console.error(`Falha ao enviar relatório mensal de alocação para ${recipient.email}.`, error);
      continue;
    }

    // Se o SMTP aceitou mas a gravação falhou, mantenha CLAIMED para evitar um reenvio duplicado.
    await markRecipientDelivery({ yearMonth, email: recipient.email, client, status: 'SENT' });
    sent += 1;
  }

  return {
    skipped: false,
    sent,
    skippedExisting,
    failed,
    ...await recipientDeliveryState(yearMonth, recipients, client),
    allocationCount: data.summary.allocationCount
  };
}

async function claimDelivery(yearMonth, client, now) {
  const existing = await client.allocationReportDelivery.findUnique({ where: { yearMonth } });
  if (!existing) {
    try {
      await client.allocationReportDelivery.create({
        data: { yearMonth, status: 'CLAIMED', recipientCount: 0 }
      });
      return true;
    } catch (error) {
      if (error?.code === 'P2002') return false;
      throw error;
    }
  }
  if (existing.status === 'CLAIMED') return false;
  if (existing.status === 'SENT') {
    const state = await previewMonthlyAllocationDelivery({ yearMonth, now, client });
    if (state.pending === 0) return false;
  }
  const claimed = await client.allocationReportDelivery.updateMany({
    where: { yearMonth, status: existing.status },
    data: { status: 'CLAIMED', error: null }
  });
  return claimed.count === 1;
}

// Envio automático espera a conferência semanal (feature 037): roda do dia 1º até o 3º dia útil
// do mês (feriados corporativos e nacionais excluídos). Antes do limite, só envia se todas as
// semanas com dias no mês anterior estiverem fechadas; no limite, envia com o que houver.
export const AUTOMATIC_SEND_BUSINESS_DAY = 3;

async function defaultLoadCalendar(client, startDate, endDate) {
  if (!client?.workforceHoliday?.findMany || !client?.workforceCalendarState?.findUnique) {
    return resolveCorporateCalendar({ startDate, endDate, manualHolidays: [], revision: 1 });
  }
  return loadCorporateCalendar(client, startDate, endDate);
}

export async function monthlySendWindow({ now = new Date(), client = prisma, loadCalendar = defaultLoadCalendar } = {}) {
  const { yearMonth, day } = reportCalendar(now);
  const today = `${yearMonth}-${String(day).padStart(2, '0')}`;
  const calendar = await loadCalendar(client, `${yearMonth}-01`, `${yearMonth}-28`);
  const deadline = nthBusinessDayOfMonth(yearMonth, AUTOMATIC_SEND_BUSINESS_DAY, calendar?.holidayDates || new Set());
  return { today, deadline, inWindow: today <= deadline, reachedDeadline: today >= deadline };
}

export async function openReviewWeeksForMonth(yearMonth, client = prisma) {
  if (!client?.allocationReviewWeek?.findMany) return [];
  const weekStarts = weekStartsTouchingMonth(yearMonth);
  const closed = await client.allocationReviewWeek.findMany({
    where: { weekStart: { in: weekStarts.map(key => new Date(`${key}T00:00:00.000Z`)) }, status: 'CLOSED' },
    select: { weekStart: true }
  });
  const closedSet = new Set(closed.map(item => toDateKey(item.weekStart)));
  return weekStarts.filter(key => !closedSet.has(key));
}

export async function processMonthlyAllocationReport({ yearMonth: requestedMonth, now = new Date(), client = prisma, mailer = sendMail, missingMailerConfig = getMissingMailerConfig(), loadCalendar = defaultLoadCalendar, loadReviewMonth = getReviewMonth } = {}) {
  const sendWindow = requestedMonth ? null : await monthlySendWindow({ now, client, loadCalendar });
  if (sendWindow && !sendWindow.inWindow) return { skipped: true, reason: 'outside_send_window' };
  const yearMonth = requestedMonth ?? previousYearMonth(now);
  assertClosedMonth(yearMonth, now);
  if (missingMailerConfig.length) return { skipped: true, reason: 'missing_mailer_config', missingMailerConfig };
  if (sendWindow && !sendWindow.reachedDeadline) {
    const openWeeks = await openReviewWeeksForMonth(yearMonth, client);
    if (openWeeks.length) {
      return { skipped: true, reason: 'awaiting_review', yearMonth, deadline: sendWindow.deadline, openWeeks };
    }
  }

  const claimed = await claimDelivery(yearMonth, client, now);
  if (!claimed) return { skipped: true, reason: 'already_processed', yearMonth };

  try {
    const result = await sendMonthlyAllocationReport({ yearMonth, now, client, mailer, loadReviewMonth });
    if (result.skipped && result.reason === 'no_recipients') {
      await client.allocationReportDelivery.delete({ where: { yearMonth } }).catch(() => {});
      return { yearMonth, ...result };
    }
    await client.allocationReportDelivery.update({
      where: { yearMonth },
      data: {
        status: result.status,
        recipientCount: result.recipientCount,
        error: result.pending ? `${result.pending} destinatário(s) com falha ou envio pendente.` : null,
        sentAt: result.delivered > 0 ? new Date() : null
      }
    });
    return { yearMonth, ...result };
  } catch (error) {
    const state = await previewMonthlyAllocationDelivery({ yearMonth, now, client }).catch(() => null);
    await client.allocationReportDelivery.update({
      where: { yearMonth },
      data: {
        status: state?.status || 'ERROR',
        ...(state ? { recipientCount: state.recipientCount } : {}),
        sentAt: state?.delivered > 0 ? new Date() : null,
        error: errorMessage(error)
      }
    }).catch(() => {});
    throw error;
  }
}

export function startMonthlyAllocationReportJob() {
  const run = () => {
    runTrackedJob('monthly-allocation-report', processMonthlyAllocationReport, {
      lockTtlMs: JOB_INTERVAL_MS * 2,
      metadata: { intervalMs: JOB_INTERVAL_MS, timeZone: REPORT_TIME_ZONE }
    }).catch(error => {
      console.error('Falha no job de relatório mensal de alocação.', error);
    });
  };
  run();
  const timer = setInterval(run, JOB_INTERVAL_MS);
  timer.unref?.();
  return timer;
}
