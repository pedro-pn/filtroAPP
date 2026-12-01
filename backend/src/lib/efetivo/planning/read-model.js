import { collaboratorVisibilityWhere, jobRoleVisibilityWhere } from '../../collaborators/workforce-policy.js';
import { roleClassification } from '../../collaborators/workforce-policy.js';
import { workforceVisibilityClasses } from '../../collaborators/workforce-visibility-context.js';
import { calculateDailyCapacity, calculateUtilization90Days } from './capacity.js';
import { buildContinuousStayAlerts } from './continuous-stay.js';
import { addCalendarDays, parseDateKey } from './date-only.js';
import { businessDatesInclusive, holidayDateSet } from './business-days.js';
import { getActiveOfficialPlan, resolvePlanningDatabase } from './plan-context.js';
import { buildVacationAlert } from './vacation-alerts.js';
import { normalizeCollaboratorSkillLevels } from '../../../../../shared/modules/collaborator-skills.js';
import { loadCorporateCalendar } from '../../calendar/corporate-calendar.js';
import { missionStartsOnOrBefore, missionEndsOnOrAfter } from './mission-period.js';
import { missionCycles } from './allocation-period.js';
import { efetivoProjectWhere } from '../project-visibility.js';
import { isOffshoreJobRole, jobRoleFamilyKey, jobRoleFamilyName } from '../../collaborators/job-role-service.js';

const missionReadInclude = {
  project: { select: { id: true, code: true, name: true, clientName: true, location: true, mobilizationDate: true, demobilizationDate: true, workflow: { select: { stage: true, actualMobilizationDate: true } } } },
  plan: { select: { kind: true } },
  cycles: { orderBy: { mobilizationDate: 'asc' } },
  demands: { include: { jobRole: { select: { id: true, name: true, calendarColor: true } } } },
  allocations: {
    where: { deletedAt: null },
    include: {
      collaborator: { select: { id: true, name: true, jobRoleId: true, skillLevels: true, jobRole: { select: { id: true, name: true } } } },
      cycles: { orderBy: { mobilizationDate: 'asc' } }
    }
  }
};

function utcDate(value) {
  return new Date(`${parseDateKey(value)}T00:00:00.000Z`);
}

function roleIdsForFamily(jobRoles, roleName) {
  const familyKey = jobRoleFamilyKey(roleName);
  return jobRoles.filter(role => jobRoleFamilyKey(role.name) === familyKey).map(role => role.id);
}

export async function listPlanningProjects(filters = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return database.project.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      ...efetivoProjectWhere(),
      ...(filters.search ? {
        OR: [
          { code: { contains: filters.search, mode: 'insensitive' } },
          { name: { contains: filters.search, mode: 'insensitive' } },
          { clientName: { contains: filters.search, mode: 'insensitive' } }
        ]
      } : {})
    },
    select: { id: true, code: true, name: true, clientName: true, location: true, mobilizationDate: true, demobilizationDate: true },
    orderBy: [{ code: 'asc' }, { name: 'asc' }],
    take: 100
  });
}

export async function listPlanningJobRoles(dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const roles = await database.jobRole.findMany({
    where: { isActive: true },
    select: { id: true, name: true, isOperational: true, workforceClassification: true, calendarColor: true, continuousWorkLimitDays: true, order: true, _count: { select: { collaborators: { where: { workforceClassificationOverride: { in: workforceVisibilityClasses('EFETIVO') } } } } } },
    orderBy: [{ order: 'asc' }, { name: 'asc' }]
  });
  const roleIdsByFamily = new Map();
  for (const role of roles) {
    const key = jobRoleFamilyKey(role.name);
    roleIdsByFamily.set(key, [...(roleIdsByFamily.get(key) || []), role.id]);
  }
  return roles.map(role => ({
    isDefaultVisibleInWorkforce: workforceVisibilityClasses('EFETIVO').includes(roleClassification(role)),
    isAvailableInWorkforce: workforceVisibilityClasses('EFETIVO').includes(roleClassification(role)) || Boolean(role._count?.collaborators),
    hasOperationalCollaborators: Boolean(role._count?.collaborators),
    ...role,
    familyKey: jobRoleFamilyKey(role.name),
    familyName: jobRoleFamilyName(role.name),
    familyRoleIds: roleIdsByFamily.get(jobRoleFamilyKey(role.name)) || [role.id]
  }));
}

export async function listPlanningCoordinators(dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const users = await database.user.findMany({
    where: {
      isActive: true,
      AND: [{ OR: [{ collaborator: null }, { collaborator: collaboratorVisibilityWhere('EFETIVO') }] }],
      OR: [
        { role: 'COORDINATOR' },
        { moduleRoles: { some: { role: 'RDO_COORDINATOR' } } }
      ]
    },
    select: {
      id: true,
      name: true,
      collaborator: { select: { id: true, name: true, isActive: true, jobRoleId: true, jobRole: { select: { id: true, name: true } } } }
    },
    orderBy: { name: 'asc' }
  });
  return users.map(user => ({
    ...user,
    collaborator: user.collaborator
      ? { ...user.collaborator, role: user.collaborator.jobRole?.name || '' }
      : null
  }));
}

export async function loadPlanningProjection({ date, returnDate = null, planId = null, includeOpenCycles = false }, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const startDate = parseDateKey(date);
  const endDate = returnDate && parseDateKey(returnDate) >= startDate ? parseDateKey(returnDate) : addCalendarDays(startDate, 89);
  const plan = planId
    ? await database.efetivoPlan.findUnique({ where: { id: planId } })
    : await getActiveOfficialPlan(database, { create: true });
  const [collaborators, jobRoles, missions, absences, calendar, targetSetting, plannedHires] = await Promise.all([
    database.collaborator.findMany({
      where: {
        OR: [{ isActive: true }, { terminationDate: { gte: utcDate(startDate) } }],
        AND: [collaboratorVisibilityWhere('EFETIVO'), { OR: [{ rhStatus: 'PRE_ADMISSION' }, { admissionDate: null }, { admissionDate: { lte: utcDate(endDate) } }] }]
      },
      select: { id: true, name: true, jobRoleId: true, jobRole: { select: { id: true, name: true } }, admissionDate: true, terminationDate: true, isActive: true, rhStatus: true, admissionDateProvisional: true, skillLevels: true }
    }),
    database.jobRole.findMany({ where: { isActive: true, ...jobRoleVisibilityWhere('EFETIVO') }, orderBy: [{ order: 'asc' }, { name: 'asc' }] }),
    database.efetivoMissionPlan.findMany({
      where: {
        planId: plan.id,
        deletedAt: null,
        project: efetivoProjectWhere(),
        ...missionStartsOnOrBefore(utcDate(endDate)),
        ...missionEndsOnOrAfter(utcDate(startDate), { includeOpenCycles })
      },
      include: missionReadInclude
    }),
    database.collaboratorAbsence.findMany({
      where: { deletedAt: null, startDate: { lte: utcDate(endDate) }, endDate: { gte: utcDate(startDate) } }
    }),
    loadCorporateCalendar(database, startDate, endDate),
    database.efetivoSetting.findUnique({ where: { key: 'plannedUtilizationTarget' } }),
    database.efetivoPlannedHire.findMany({ where: { planId: plan.id }, include: { jobRole: { select: { id: true, name: true } } } })
  ]);
  const holidays = calendar.holidays.map(item => ({
    id: item.id || item.date,
    holidayDate: item.date,
    name: item.name,
    source: item.source
  }));
  return { plan, collaborators, jobRoles: jobRoles.map(role => ({ ...role, isOperational: true })), missions, absences, holidays, calendarRevision: calendar.revision, targetSetting, plannedHires, returnDate: endDate };
}

export async function getPlanningOverview(filters, dependencies = {}) {
  const date = parseDateKey(filters.date);
  const projection = await loadPlanningProjection({ date, returnDate: filters.returnDate, planId: filters.planId }, dependencies);
  const daily = calculateDailyCapacity({ date, ...projection });
  const utilization = calculateUtilization90Days({ date, endDate: projection.returnDate, ...projection });
  const utilizationByRole = new Map(utilization.byRole.map(item => [item.jobRoleId, item]));
  const utilizationEnd = utilization.endDate;
  const holidaySet = holidayDateSet(projection.holidays);
  const plannedPersonDaysByRole = new Map();
  const plannedPeopleByRole = new Map();
  const representativeByRoleId = new Map();
  for (const role of projection.jobRoles) {
    const familyRoles = roleIdsForFamily(projection.jobRoles, role.name);
    representativeByRoleId.set(role.id, familyRoles[0] || role.id);
  }
  for (const hire of projection.plannedHires) {
    const representativeId = representativeByRoleId.get(hire.jobRoleId) || hire.jobRoleId;
    const availableFrom = parseDateKey(hire.availableFrom);
    if (availableFrom <= date) plannedPeopleByRole.set(representativeId, (plannedPeopleByRole.get(representativeId) || 0) + hire.quantity);
    const capacityStart = availableFrom > date ? availableFrom : date;
    if (capacityStart <= utilizationEnd) {
      plannedPersonDaysByRole.set(representativeId, (plannedPersonDaysByRole.get(representativeId) || 0)
        + businessDatesInclusive(capacityStart, utilizationEnd, holidaySet).length * hire.quantity);
    }
  }
  const byRole = daily.byRole.map(item => {
    const roleUtilization = utilizationByRole.get(item.jobRoleId);
    const plannedHires = plannedPeopleByRole.get(item.jobRoleId) || 0;
    const plannedHirePersonDays = plannedPersonDaysByRole.get(item.jobRoleId) || 0;
    const projectedDenominator = (roleUtilization?.availablePersonDays || 0) + plannedHirePersonDays;
    return {
      ...item,
      plannedUtilization90d: roleUtilization?.rate ?? null,
      plannedHires,
      projectedFree: item.free + plannedHires,
      projectedDeficit: Math.max(0, item.demand - item.allocated - plannedHires),
      projectedUtilization90d: projectedDenominator
        ? (roleUtilization?.committedPersonDays || 0) / projectedDenominator * 100 : null
    };
  })
    .filter(item => !filters.jobRoleId || item.jobRoleIds.includes(filters.jobRoleId));
  const statusById = new Map(daily.statuses.map(item => [item.collaborator.id, item]));
  const upcomingMobilizations = projection.missions
    .filter(mission => mission.scheduleStatus === 'CONFIRMED')
    .flatMap(mission => missionCycles(mission)
      .filter(cycle => cycle.startDate >= date)
      .map(cycle => ({
        ...mission,
        mobilizationDate: cycle.startDate,
        returnDate: cycle.isOpen ? null : cycle.endDate,
        upcomingCycleId: cycle.id
      })))
    .sort((left, right) => parseDateKey(left.mobilizationDate).localeCompare(parseDateKey(right.mobilizationDate)))
    .slice(0, 8);
  return {
    date,
    returnDate: utilization.endDate,
    plan: { id: projection.plan.id, revision: projection.plan.revision, calendarRevision: projection.calendarRevision },
    totals: filters.jobRoleId
      ? byRole.reduce((sum, item) => ({
        ...sum,
        active: sum.active + item.active,
        allocated: sum.allocated + item.allocated,
        unavailable: sum.unavailable + item.unavailable,
        free: sum.free + item.free,
        demand: sum.demand + item.demand,
        deficit: sum.deficit + item.deficit,
        plannedHires: sum.plannedHires + item.plannedHires,
        projectedFree: sum.projectedFree + item.projectedFree,
        projectedDeficit: sum.projectedDeficit + item.projectedDeficit
      }), {
        jobRoleId: 'filtered', jobRoleName: 'Total', active: 0, allocated: 0, unavailable: 0, free: 0,
        demand: 0, deficit: 0, plannedHires: 0, projectedFree: 0, projectedDeficit: 0
      })
      : {
        ...daily.totals,
        plannedHires: byRole.reduce((sum, item) => sum + item.plannedHires, 0),
        projectedFree: byRole.reduce((sum, item) => sum + item.projectedFree, 0),
        projectedDeficit: byRole.reduce((sum, item) => sum + item.projectedDeficit, 0)
      },
    byRole,
    people: projection.collaborators.map(collaborator => ({
      id: collaborator.id,
      name: collaborator.name,
      jobRoleId: collaborator.jobRoleId,
      status: statusById.get(collaborator.id)?.status || 'OUTSIDE_EMPLOYMENT'
    })),
    upcomingMobilizations,
    plannedUtilization90d: utilization.rate,
    projectedUtilization90d: (() => {
      const extra = [...plannedPersonDaysByRole.values()].reduce((sum, value) => sum + value, 0);
      return utilization.availablePersonDays + extra
        ? utilization.committedPersonDays / (utilization.availablePersonDays + extra) * 100 : null;
    })(),
    utilization,
    target: projection.targetSetting?.numberValue ?? 80,
    continuousStayAlerts: withAlertMissions(buildContinuousStayAlerts({ ...projection, date }), projection.missions),
    plannedHires: projection.plannedHires
  };
}

// O alerta de permanência precisa identificar as missões que geraram a sequência contínua (FR-034).
function withAlertMissions(alerts, missions = []) {
  return alerts.map(alert => ({
    ...alert,
    missions: (alert.missionIds || [])
      .map(missionId => missions.find(mission => mission.id === missionId))
      .filter(Boolean)
      .map(mission => ({ id: mission.id, code: mission.project?.code || '', name: mission.project?.name || '' }))
  }));
}

export async function listPlanningCollaborators(filters, dependencies = {}) {
  const date = parseDateKey(filters.date);
  const projection = await loadPlanningProjection({ date }, dependencies);
  const daily = calculateDailyCapacity({ date, ...projection });
  const utilization = calculateUtilization90Days({ date, ...projection });
  const statusById = new Map(daily.statuses.map(item => [item.collaborator.id, item.status]));
  const absencesByPerson = new Map();
  for (const absence of projection.absences) {
    const values = absencesByPerson.get(absence.collaboratorId) || [];
    values.push(absence);
    absencesByPerson.set(absence.collaboratorId, values);
  }
  const committedByPerson = new Map();
  const availableByPerson = new Map();
  for (const key of projection.collaborators.map(item => item.id)) {
    committedByPerson.set(key, 0);
    availableByPerson.set(key, 0);
  }
  // Use the exact team rate per person through the same public projection to avoid a second query.
  for (const collaborator of projection.collaborators) {
    const personUtilization = calculateUtilization90Days({ ...projection, date, endDate: projection.returnDate, collaborators: [collaborator] });
    committedByPerson.set(collaborator.id, personUtilization.committedPersonDays);
    availableByPerson.set(collaborator.id, personUtilization.availablePersonDays);
  }
  const collaborators = [...projection.collaborators];
  if (filters.includeInactive) {
    const database = await resolvePlanningDatabase(dependencies.database);
    const inactive = await database.collaborator.findMany({
      where: { isActive: false, ...collaboratorVisibilityWhere('EFETIVO') },
      select: { id: true, name: true, jobRoleId: true, jobRole: { select: { id: true, name: true } }, admissionDate: true, terminationDate: true, isActive: true, rhStatus: true, admissionDateProvisional: true, skillLevels: true }
    });
    const includedIds = new Set(collaborators.map(person => person.id));
    collaborators.push(...inactive.filter(person => !includedIds.has(person.id)));
  }
  return collaborators.filter(item => {
    if (filters.jobRoleId && !roleIdsForFamily(projection.jobRoles, item.jobRole?.name).includes(filters.jobRoleId)) return false;
    if (filters.offshoreOnly && !isOffshoreJobRole(item.jobRole?.name)) return false;
    return !filters.search || item.name.toLocaleLowerCase('pt-BR').includes(filters.search.toLocaleLowerCase('pt-BR'));
  }).map(collaborator => ({
    id: collaborator.id,
    name: collaborator.name,
    role: collaborator.jobRole?.name || '',
    jobRoleId: collaborator.jobRoleId,
    admissionDate: collaborator.admissionDate ? parseDateKey(collaborator.admissionDate) : null,
    terminationDate: collaborator.terminationDate ? parseDateKey(collaborator.terminationDate) : null,
    isActive: collaborator.isActive,
    rhStatus: collaborator.rhStatus,
    admissionDateProvisional: collaborator.admissionDateProvisional,
    skillLevels: normalizeCollaboratorSkillLevels(collaborator.skillLevels),
    status: statusById.get(collaborator.id) || 'OUTSIDE_EMPLOYMENT',
    plannedUtilization90d: availableByPerson.get(collaborator.id)
      ? committedByPerson.get(collaborator.id) / availableByPerson.get(collaborator.id) * 100 : null,
    vacationAlert: buildVacationAlert(collaborator, absencesByPerson.get(collaborator.id) || [], date)
  })).sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'));
}

// Projetos ativos que ainda não têm programação operacional no plano: viram cards
// pendentes na aba Missões para o gestor completar datas, responsável e equipe.
export async function listPendingMissionProjects(filters = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const plan = filters.planId
    ? await database.efetivoPlan.findUnique({ where: { id: filters.planId } })
    : await getActiveOfficialPlan(database, { create: false });
  return database.project.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      ...efetivoProjectWhere(),
      ...(plan ? { efetivoMissionPlans: { none: { planId: plan.id, deletedAt: null } } } : {})
    },
    select: {
      id: true,
      code: true,
      name: true,
      clientName: true,
      location: true,
      mobilizationDate: true,
      demobilizationDate: true,
      startDate: true,
      registrationPending: true
    },
    orderBy: [{ mobilizationDate: 'asc' }, { code: 'asc' }]
  });
}
