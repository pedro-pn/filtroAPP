import { randomBytes, randomUUID } from 'node:crypto';

import env from '../../../config/env.js';
import { formatCnpj } from '../../cnpj.js';
import { buildProjectWorkflowStageAdvanceEmailTemplate } from '../../email-templates.js';
import { runTrackedJob } from '../../jobs/runner.js';
import { getMissingMailerConfig, outboundEmailsEnabled, sendMail } from '../../mailer.js';
import prisma from '../../prisma.js';
import { conflictError, notFound, planningError } from '../planning/errors.js';
import { PROJECT_WORKFLOW_STAGE_LABELS } from '../../../../../shared/schemas/project-workflow.js';
import {
  PROJECT_WORKFLOW_NOTIFIABLE_STAGES,
  isProjectWorkflowStageAdvance
} from '../../../../../shared/schemas/project-workflow-stage-notifications.js';

// Avisos por e-mail do avanço de etapa no Kanban da Evolução (Efetivo).
//
// - O cadastro (ProjectWorkflowStageSubscription) diz quem recebe e em quais etapas: conta do sistema ou
//   e-mail avulso. O gestor do Efetivo mantém o cadastro num diálogo da própria aba Evolução.
// - A mudança de etapa grava a fila (ProjectWorkflowStageNotification) na mesma transação: se a mudança é
//   desfeita, nenhum aviso sai; se o envio falha, a etapa continua avançada e o worker tenta de novo.
// - Cada e-mail leva um link para o destinatário desativar os próprios avisos (página com confirmação).

const DELIVERY_INTERVAL_MS = 60_000;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 180;
const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 5;
const RETRY_DELAYS_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000, 3 * 60 * 60_000];
const JOB_NAME = 'project-workflow-stage-notifications';

export const STAGE_NOTIFICATION_STATUS = { PENDING: 'PENDING', SENT: 'SENT', SKIPPED: 'SKIPPED', FAILED: 'FAILED' };
export const STAGE_SUBSCRIPTION_DISABLED_BY = { RECIPIENT: 'RECIPIENT', MANAGER: 'MANAGER' };

async function resolveDatabase(database) {
  return database || prisma;
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

// Mesmo critério das demais notificações: e-mail da conta ou, na falta dele, o login quando é um e-mail.
function userEmail(user) {
  const email = normalizeEmail(user?.email);
  if (email) return email;
  const username = normalizeEmail(user?.username);
  return username.includes('@') ? username : '';
}

function subscriptionEmail(subscription) {
  if (subscription?.userId || subscription?.user) {
    return subscription.user?.isActive === false ? '' : userEmail(subscription.user);
  }
  return normalizeEmail(subscription?.email);
}

function orderedStages(stages = []) {
  return PROJECT_WORKFLOW_NOTIFIABLE_STAGES.filter(stage => stages.includes(stage));
}

function baseUrl(appUrl = env.appUrl) {
  return String(appUrl || '').replace(/\/+$/, '');
}

export function projectWorkflowStageNotificationsPageUrl(token, appUrl = env.appUrl) {
  const path = `/notificacoes/evolucao/${encodeURIComponent(token)}`;
  const base = baseUrl(appUrl);
  return base ? `${base}${path}` : path;
}

// Endereço do "cancelar inscrição" de um clique (RFC 8058), chamado pelo próprio cliente de e-mail.
function oneClickUnsubscribeUrl(token, appUrl) {
  const base = baseUrl(appUrl);
  return base ? `${base}/api/efetivo/notificacoes-evolucao/${encodeURIComponent(token)}/desativar` : '';
}

function projectEvolutionUrl(projectId, appUrl) {
  const base = baseUrl(appUrl);
  return base ? `${base}/efetivo?section=evolucao&projeto=${encodeURIComponent(projectId)}` : '';
}

const subscriptionSelect = {
  id: true,
  userId: true,
  email: true,
  name: true,
  stages: true,
  disabledAt: true,
  disabledSource: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, name: true, email: true, username: true, isActive: true } }
};

function publicSubscription(row) {
  const isUser = Boolean(row.userId);
  return {
    id: row.id,
    kind: isUser ? 'USER' : 'EMAIL',
    userId: row.userId || null,
    name: (isUser ? row.user?.name : row.name) || null,
    email: isUser ? userEmail(row.user) || null : row.email,
    userInactive: isUser ? row.user?.isActive === false : false,
    stages: orderedStages(row.stages),
    active: !row.disabledAt,
    disabledAt: row.disabledAt || null,
    disabledSource: row.disabledSource || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

// Contas que podem ser cadastradas: internas/administradoras ativas, com e-mail. Cliente externo não recebe
// aviso interno do andamento dos projetos.
function eligibleUserWhere(extra = {}) {
  return {
    isActive: true,
    accountType: { in: ['ADMIN', 'INTERNAL'] },
    OR: [{ email: { not: null } }, { username: { contains: '@' } }],
    ...extra
  };
}

export async function listProjectWorkflowStageSubscriptions(dependencies = {}) {
  const database = await resolveDatabase(dependencies.database);
  const [subscriptions, users] = await Promise.all([
    database.projectWorkflowStageSubscription.findMany({ select: subscriptionSelect, orderBy: { createdAt: 'asc' } }),
    database.user.findMany({
      where: eligibleUserWhere(),
      select: { id: true, name: true, email: true, username: true },
      orderBy: { name: 'asc' }
    })
  ]);
  return {
    subscriptions: subscriptions.map(publicSubscription),
    users: users
      .map(user => ({ id: user.id, name: user.name, email: userEmail(user) }))
      .filter(user => user.email)
  };
}

export async function createProjectWorkflowStageSubscription(payload, context = {}, dependencies = {}) {
  const database = await resolveDatabase(dependencies.database);
  const actorUserId = context.actorUserId || null;
  const data = {
    stages: orderedStages(payload.stages),
    unsubscribeToken: randomBytes(32).toString('hex'),
    createdByUserId: actorUserId,
    updatedByUserId: actorUserId
  };
  if (payload.userId) {
    const user = await database.user.findFirst({
      where: eligibleUserWhere({ id: payload.userId }),
      select: { id: true, email: true, username: true }
    });
    if (!user || !userEmail(user)) {
      throw planningError('Escolha uma conta interna ativa que tenha e-mail cadastrado.', { code: 'STAGE_SUBSCRIPTION_USER_INVALID' });
    }
    data.userId = user.id;
  } else {
    const email = normalizeEmail(payload.email);
    // E-mail de uma conta do sistema entra pela conta: assim o nome acompanha a conta e não há cadastro em dobro.
    const owner = await database.user.findFirst({
      where: eligibleUserWhere({
        OR: [
          { email: { equals: email, mode: 'insensitive' } },
          { email: null, username: { equals: email, mode: 'insensitive' } }
        ]
      }),
      select: { name: true }
    });
    if (owner) {
      throw planningError(`Este e-mail é da conta de ${owner.name}. Cadastre pela conta do sistema.`, { code: 'STAGE_SUBSCRIPTION_EMAIL_HAS_ACCOUNT' });
    }
    data.email = email;
    data.name = payload.name || null;
  }
  try {
    const row = await database.projectWorkflowStageSubscription.create({ data, select: subscriptionSelect });
    return publicSubscription(row);
  } catch (error) {
    if (error?.code === 'P2002') {
      throw conflictError(payload.userId ? 'Esta conta já está cadastrada.' : 'Este e-mail já está cadastrado.', [], 'STAGE_SUBSCRIPTION_DUPLICATE');
    }
    throw error;
  }
}

export async function updateProjectWorkflowStageSubscription(id, payload, context = {}, dependencies = {}) {
  const database = await resolveDatabase(dependencies.database);
  const now = dependencies.now || new Date();
  const current = await database.projectWorkflowStageSubscription.findUnique({ where: { id }, select: { id: true, userId: true, disabledAt: true } });
  if (!current) throw notFound('Cadastro de notificação não encontrado.');
  const data = { updatedByUserId: context.actorUserId || null };
  if (payload.stages !== undefined) data.stages = orderedStages(payload.stages);
  // O nome de uma conta do sistema vem da própria conta.
  if (payload.name !== undefined && !current.userId) data.name = payload.name;
  if (payload.active === true) {
    data.disabledAt = null;
    data.disabledSource = null;
  } else if (payload.active === false && !current.disabledAt) {
    data.disabledAt = now;
    data.disabledSource = STAGE_SUBSCRIPTION_DISABLED_BY.MANAGER;
  }
  const row = await database.projectWorkflowStageSubscription.update({ where: { id }, data, select: subscriptionSelect });
  return publicSubscription(row);
}

export async function deleteProjectWorkflowStageSubscription(id, dependencies = {}) {
  const database = await resolveDatabase(dependencies.database);
  const result = await database.projectWorkflowStageSubscription.deleteMany({ where: { id } });
  if (!result.count) throw notFound('Cadastro de notificação não encontrado.');
  return { deleted: true };
}

/**
 * Enfileira, dentro da transação da mudança de etapa, um e-mail para cada cadastro ativo interessado na etapa
 * de destino. Só avanço no Kanban gera aviso (e a remobilização, que abre um novo ciclo); retrocesso de
 * correção e reabertura não. Vários cadastros que levam ao mesmo e-mail recebem um aviso só.
 */
export async function enqueueProjectWorkflowStageNotifications(tx, {
  projectId,
  fromStage = null,
  toStage,
  remobilization = false,
  cycleNumber = null,
  actorUserId = null,
  now = new Date()
} = {}) {
  // Clientes simulados dos testes antigos não têm as tabelas novas: sem cadastro, sem aviso.
  if (!tx?.projectWorkflowStageSubscription?.findMany || !tx?.projectWorkflowStageNotification?.createMany) return { queued: 0 };
  if (!projectId || !PROJECT_WORKFLOW_NOTIFIABLE_STAGES.includes(toStage)) return { queued: 0 };
  if (!remobilization && !isProjectWorkflowStageAdvance(fromStage, toStage)) return { queued: 0 };
  const subscriptions = await tx.projectWorkflowStageSubscription.findMany({
    where: { disabledAt: null, stages: { has: toStage } },
    select: { id: true, userId: true, email: true, user: { select: { email: true, username: true, isActive: true } } },
    orderBy: { createdAt: 'asc' }
  });
  const eventKey = randomUUID();
  const seen = new Set();
  const rows = [];
  for (const subscription of subscriptions) {
    const recipientEmail = subscriptionEmail(subscription);
    if (!recipientEmail || seen.has(recipientEmail)) continue;
    seen.add(recipientEmail);
    rows.push({
      eventKey,
      projectId,
      subscriptionId: subscription.id,
      fromStage: fromStage || null,
      toStage,
      remobilization: Boolean(remobilization),
      cycleNumber: cycleNumber || null,
      actorUserId: actorUserId || null,
      recipientEmail,
      nextAttemptAt: now
    });
  }
  if (rows.length) await tx.projectWorkflowStageNotification.createMany({ data: rows, skipDuplicates: true });
  return { queued: rows.length };
}

function pendingWhere(now) {
  return { status: STAGE_NOTIFICATION_STATUS.PENDING, nextAttemptAt: { lte: now } };
}

export async function hasPendingProjectWorkflowStageNotifications(client = prisma, now = new Date()) {
  const row = await client.projectWorkflowStageNotification.findFirst({ where: pendingWhere(now), select: { id: true } });
  return Boolean(row);
}

function errorText(error) {
  return String(error?.message || error || 'Falha ao enviar o e-mail.').slice(0, 2000);
}

export async function processProjectWorkflowStageNotifications({
  client = prisma,
  mailer = sendMail,
  now = new Date(),
  limit = BATCH_SIZE,
  missingMailerConfig = getMissingMailerConfig(),
  appUrl = env.appUrl,
  logger = console
} = {}) {
  const pending = await client.projectWorkflowStageNotification.findMany({
    where: pendingWhere(now),
    orderBy: { createdAt: 'asc' },
    take: limit,
    include: {
      project: { select: { id: true, code: true, name: true, clientName: true, clientCnpj: true } },
      subscription: { select: { ...subscriptionSelect, unsubscribeToken: true } }
    }
  });
  const result = { checked: pending.length, sent: 0, skipped: 0, retried: 0, failed: 0 };
  if (!pending.length) return result;

  // Sem SMTP (dev) ou com envio externo desligado (staging), os avisos são descartados com o motivo, em vez
  // de acumular na fila e sair todos de uma vez quando o envio for ligado.
  const unavailable = mailer === sendMail && !outboundEmailsEnabled()
    ? 'outbound_emails_disabled'
    : mailer === sendMail && missingMailerConfig.length ? 'mailer_not_configured' : null;

  const actorIds = [...new Set(pending.map(row => row.actorUserId).filter(Boolean))];
  const actors = actorIds.length
    ? await client.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
    : [];
  const actorName = new Map(actors.map(actor => [actor.id, actor.name]));

  const finish = (row, data) => client.projectWorkflowStageNotification.update({ where: { id: row.id }, data });

  for (const row of pending) {
    if (unavailable) {
      await finish(row, { status: STAGE_NOTIFICATION_STATUS.SKIPPED, error: unavailable });
      result.skipped += 1;
      continue;
    }
    const subscription = row.subscription;
    // O destinatário pode ter desativado, ou o gestor removido a etapa, depois do avanço: vale o cadastro atual.
    const recipientEmail = subscription && !subscription.disabledAt && subscription.stages.includes(row.toStage)
      ? subscriptionEmail(subscription)
      : '';
    if (!recipientEmail) {
      await finish(row, { status: STAGE_NOTIFICATION_STATUS.SKIPPED, error: subscription ? 'subscription_inactive' : 'subscription_removed' });
      result.skipped += 1;
      continue;
    }
    const unsubscribeUrl = projectWorkflowStageNotificationsPageUrl(subscription.unsubscribeToken, appUrl);
    const oneClickUrl = oneClickUnsubscribeUrl(subscription.unsubscribeToken, appUrl);
    const template = buildProjectWorkflowStageAdvanceEmailTemplate({
      recipientName: (subscription.userId ? subscription.user?.name : subscription.name) || '',
      projectCode: row.project?.code || '',
      projectName: row.project?.name || '',
      clientName: row.project?.clientName || '',
      clientCnpj: formatCnpj(row.project?.clientCnpj),
      fromStageLabel: row.fromStage ? PROJECT_WORKFLOW_STAGE_LABELS[row.fromStage] || row.fromStage : '',
      toStageLabel: PROJECT_WORKFLOW_STAGE_LABELS[row.toStage] || row.toStage,
      remobilization: row.remobilization,
      cycleNumber: row.cycleNumber,
      actorName: row.actorUserId ? actorName.get(row.actorUserId) || '' : '',
      occurredAt: row.createdAt,
      subscribedStageLabels: orderedStages(subscription.stages).map(stage => PROJECT_WORKFLOW_STAGE_LABELS[stage]),
      appUrl: projectEvolutionUrl(row.projectId, appUrl),
      unsubscribeUrl
    });
    try {
      await mailer({
        to: recipientEmail,
        ...template,
        ...(oneClickUrl ? {
          headers: {
            'List-Unsubscribe': `<${oneClickUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
          }
        } : {})
      });
      await finish(row, { status: STAGE_NOTIFICATION_STATUS.SENT, sentAt: now, attempts: { increment: 1 }, error: null });
      result.sent += 1;
    } catch (error) {
      const attempts = (row.attempts || 0) + 1;
      const message = errorText(error);
      const exhausted = attempts >= MAX_ATTEMPTS;
      await finish(row, {
        status: exhausted ? STAGE_NOTIFICATION_STATUS.FAILED : STAGE_NOTIFICATION_STATUS.PENDING,
        attempts,
        error: message,
        nextAttemptAt: new Date(now.getTime() + RETRY_DELAYS_MS[Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1)])
      });
      if (exhausted) result.failed += 1;
      else result.retried += 1;
      logger.error('Falha ao enviar aviso de avanço de etapa do projeto.', {
        notificationId: row.id,
        projectId: row.projectId,
        attempts,
        error: message
      });
    }
  }
  return result;
}

// Fila já processada não precisa guardar o e-mail do destinatário para sempre.
export async function purgeProjectWorkflowStageNotifications({ client = prisma, now = new Date(), retentionDays = RETENTION_DAYS } = {}) {
  const before = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const result = await client.projectWorkflowStageNotification.deleteMany({
    where: { status: { not: STAGE_NOTIFICATION_STATUS.PENDING }, createdAt: { lt: before } }
  });
  return { deleted: result.count };
}

export async function getProjectWorkflowStageSubscriptionByToken(token, dependencies = {}) {
  const database = await resolveDatabase(dependencies.database);
  const row = token
    ? await database.projectWorkflowStageSubscription.findUnique({ where: { unsubscribeToken: token }, select: subscriptionSelect })
    : null;
  if (!row) return { valid: false };
  const subscription = publicSubscription(row);
  return {
    valid: true,
    name: subscription.name,
    email: subscription.email,
    stages: subscription.stages.map(stage => ({ key: stage, label: PROJECT_WORKFLOW_STAGE_LABELS[stage] })),
    active: subscription.active,
    disabledAt: subscription.disabledAt,
    disabledSource: subscription.disabledSource
  };
}

export async function setProjectWorkflowStageSubscriptionActiveByToken(token, active, dependencies = {}) {
  const database = await resolveDatabase(dependencies.database);
  const now = dependencies.now || new Date();
  if (!token) return { valid: false };
  // Só muda quem está no estado oposto: repetir a ação (clique duplo, cliente de e-mail que reenvia) não é erro.
  await (active
    ? database.projectWorkflowStageSubscription.updateMany({
      where: { unsubscribeToken: token, disabledAt: { not: null } },
      data: { disabledAt: null, disabledSource: null }
    })
    : database.projectWorkflowStageSubscription.updateMany({
      where: { unsubscribeToken: token, disabledAt: null },
      data: { disabledAt: now, disabledSource: STAGE_SUBSCRIPTION_DISABLED_BY.RECIPIENT }
    }));
  return getProjectWorkflowStageSubscriptionByToken(token, { database });
}

export function startProjectWorkflowStageNotificationJob({
  client = prisma,
  intervalMs = DELIVERY_INTERVAL_MS,
  purgeIntervalMs = PURGE_INTERVAL_MS
} = {}) {
  const deliver = () => runTrackedJob(
    JOB_NAME,
    () => processProjectWorkflowStageNotifications({ client }),
    {
      prismaClient: client,
      lockTtlMs: Math.max(intervalMs * 5, 5 * 60_000),
      metadata: { intervalMs },
      hasWork: () => hasPendingProjectWorkflowStageNotifications(client)
    }
  ).catch(error => console.error('Falha no job de avisos de avanço de etapa.', error?.message || error));
  const purge = () => purgeProjectWorkflowStageNotifications({ client })
    .catch(error => console.error('Falha ao limpar avisos antigos de avanço de etapa.', error?.message || error));
  const timers = [setInterval(deliver, intervalMs), setInterval(purge, purgeIntervalMs)];
  for (const timer of timers) timer.unref?.();
  setTimeout(deliver, 6_000).unref?.();
  setTimeout(purge, 60_000).unref?.();
  return timers;
}
