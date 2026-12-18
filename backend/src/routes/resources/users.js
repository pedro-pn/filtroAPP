import { Router } from 'express';
import { AccountType, UserRole } from '@prisma/client';
import { z } from 'zod';

import asyncHandler from '../../lib/async-handler.js';
import env from '../../config/env.js';
import { ACCOUNT_PASSWORD_SETUP_EXPIRES_LABEL, createPendingPasswordHash, issueAccountPasswordSetup, issueAdminPasswordResetLink } from '../../lib/accounts/password-setup.js';
import { createPasswordResetToken, publicUser } from '../../lib/auth.js';
import { missingClientAccessResetConfig, sendClientAccessResetEmail } from '../../lib/client-access-reset.js';
import { projectHasClientSignerEmail } from '../../lib/client-project-access.js';
import { normalizeCnpj } from '../../lib/cnpj.js';
import { buildInternalUserWelcomeEmailTemplate, buildPasswordResetEmailTemplate } from '../../lib/email-templates.js';
import { clientEmailsEnabled, getMissingMailerConfig, sendClientMail, sendMail } from '../../lib/mailer.js';
import { accountTypeForLegacyRole, defaultPublicModuleRolesForLegacyRole, moduleRoleRows, normalizePublicModuleRoles, prismaModuleRole, publicModuleRolesForAccountType, requiredLegacyRoleForPublicModuleRole, serializeModuleRoles } from '../../lib/module-roles.js';
import { hashPassword, PASSWORD_MIN_LENGTH, PASSWORD_MIN_LENGTH_MESSAGE } from '../../lib/password.js';
import prisma from '../../lib/prisma.js';
import { deleteUserWithSignatureDocuments } from '../../lib/assinaturas/file-quarantine.js';
import { userDeletionImpact } from '../../lib/assinaturas/service.js';
import { requireAuth, requireHubAdmin } from '../../middleware/auth.js';
import { normalizeReportEmissionPermissions } from '../../lib/operational-reports/permissions.js';
import { PROJECT_TAXES_AND_BILLING, canReceiveAcompanhamentoExtraPermissions, normalizeAcompanhamentoExtraPermissions } from '../../../../shared/modules/acompanhamento-permissions.js';
import { REVIEW_REPORTS, CREATE_SERVICE_ONLY_REPORTS, canReceiveRdoExtraPermissions, normalizeRdoExtraPermissions } from '../../../../shared/modules/rdo-permissions.js';
import { TRANSPORT_SIMULATION, canReceiveEfetivoExtraPermissions, normalizeEfetivoExtraPermissions } from '../../../../shared/modules/efetivo-permissions.js';

import { defineRoute } from '../../lib/api-contract/registry.js';
import { opsRoute, EMPTY, jsonResponseSchema, libValidatedBodySchema } from '../../lib/api-contract/domains/operacoes.js';
const router = Router();
const ACCOUNT_ROLE_LABELS = {
  [UserRole.MANAGER]: 'gestor',
  [UserRole.COLLABORATOR]: 'colaborador',
  [UserRole.COORDINATOR]: 'coordenador',
  [UserRole.CLIENT]: 'cliente'
};

const schema = z.object({
  username: z.string().min(1),
  name: z.string().min(1),
  email: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional(),
  password: z.string().min(PASSWORD_MIN_LENGTH, PASSWORD_MIN_LENGTH_MESSAGE).optional(),
  role: z.nativeEnum(UserRole),
  accountType: z.nativeEnum(AccountType).optional(),
  moduleRoles: z.array(z.string()).optional(),
  acompanhamentoExtraPermissions: z.array(z.enum([PROJECT_TAXES_AND_BILLING])).optional(),
  rdoExtraPermissions: z.array(z.enum([REVIEW_REPORTS, CREATE_SERVICE_ONLY_REPORTS])).optional(),
  efetivoExtraPermissions: z.array(z.enum([TRANSPORT_SIMULATION])).optional(),
  reportEmissionPermissions: z.array(z.enum(['SITE_RDO', 'MAINTENANCE', 'PRODUCTION'])).optional(),
  isActive: z.boolean().optional(),
  collaboratorId: z.string().nullable().optional()
});

export function sessionRevocationWhere(targetUserId, auth) {
  // O admin editando a própria conta mantém a sessão atual (como em /auth/change-password).
  if (auth?.user?.id === targetUserId && auth.sessionId) {
    return { userId: targetUserId, id: { not: auth.sessionId } };
  }
  return { userId: targetUserId };
}

function clientCnpjForAccount(username, accountType) {
  if (accountType !== AccountType.CLIENT) return null;
  const cnpj = normalizeCnpj(username);
  return cnpj.length === 14 ? cnpj : null;
}

function assertRoleAccountCompatibility(accountType, role, moduleRoles) {
  if (accountType === AccountType.ADMIN && role !== UserRole.MANAGER) {
    const error = new Error('Contas ADMIN devem usar role legado MANAGER.');
    error.status = 400;
    throw error;
  }
  if (accountType === AccountType.INTERNAL && (role === UserRole.MANAGER || role === UserRole.CLIENT)) {
    const error = new Error('Contas INTERNAL não podem usar role legado MANAGER ou CLIENT.');
    error.status = 400;
    throw error;
  }
  if (accountType === AccountType.CLIENT && role !== UserRole.CLIENT) {
    const error = new Error('Contas CLIENT devem usar role legado CLIENT.');
    error.status = 400;
    throw error;
  }

  const allowedRoles = new Set(publicModuleRolesForAccountType(accountType));
  const incompatibleRole = moduleRoles.find(moduleRole => !allowedRoles.has(moduleRole));
  if (incompatibleRole) {
    const error = new Error(`Role de módulo ${incompatibleRole} incompatível com conta ${accountType}.`);
    error.status = 400;
    throw error;
  }

  for (const moduleRole of moduleRoles) {
    const requiredLegacyRole = requiredLegacyRoleForPublicModuleRole(moduleRole);
    if (requiredLegacyRole && role !== requiredLegacyRole) {
      const error = new Error(`Role de módulo ${moduleRole} exige role legado ${requiredLegacyRole}.`);
      error.status = 400;
      throw error;
    }
  }
}

function defaultModuleRolesForAccount(accountType, role) {
  if (accountType === AccountType.CLIENT) return ['rdo:client'];
  if (accountType === AccountType.ADMIN) return ['rdo:manager'];
  return defaultPublicModuleRolesForLegacyRole(role);
}

function accountShapeChanged(data, existingUser) {
  if (!existingUser) return false;
  return (data.role !== undefined && data.role !== existingUser.role) || (data.accountType !== undefined && data.accountType !== existingUser.accountType);
}

function normalizeAccountEmail(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function emailIdentifier(value) {
  const normalized = normalizeAccountEmail(value);
  return normalized.includes('@') ? normalized : '';
}

async function assertAccountEmailAvailable(email, currentUserId = null) {
  const normalizedEmail = emailIdentifier(email);
  if (!normalizedEmail) return;

  const conflict = await prisma.user.findFirst({
    where: {
      ...(currentUserId ? { id: { not: currentUserId } } : {}),
      OR: [{ username: { equals: normalizedEmail, mode: 'insensitive' } }, { email: { equals: normalizedEmail, mode: 'insensitive' } }]
    },
    select: { id: true }
  });
  if (conflict) {
    const error = new Error('Já existe uma conta cadastrada para este e-mail.');
    error.status = 409;
    throw error;
  }
}

// Contas ADMIN recebem o código do 2FA por e-mail: sem e-mail, não conseguiriam entrar.
export function assertAdminHasEmail(accountType, email) {
  if (accountType === AccountType.ADMIN && !String(email || '').trim()) {
    const error = new Error('Contas de administrador precisam de e-mail: o código da verificação em duas etapas é enviado para ele.');
    error.status = 400;
    error.code = 'ADMIN_EMAIL_REQUIRED';
    throw error;
  }
}

export function resolveAccountPayload(data, existingUser = null) {
  if (data.accountType === AccountType.ADMIN && data.role !== undefined && data.role !== UserRole.MANAGER) {
    const error = new Error('Contas ADMIN devem usar role legado MANAGER.');
    error.status = 400;
    throw error;
  }
  if (data.accountType === AccountType.INTERNAL && (data.role === UserRole.MANAGER || data.role === UserRole.CLIENT)) {
    const error = new Error('Contas INTERNAL não podem usar role legado MANAGER ou CLIENT.');
    error.status = 400;
    throw error;
  }
  if (data.accountType === AccountType.CLIENT && data.role !== undefined && data.role !== UserRole.CLIENT) {
    const error = new Error('Contas CLIENT devem usar role legado CLIENT.');
    error.status = 400;
    throw error;
  }

  const targetAccountType = data.accountType || (data.role ? accountTypeForLegacyRole(data.role) : existingUser?.accountType) || accountTypeForLegacyRole(existingUser?.role);
  let role = data.role || existingUser?.role || UserRole.COLLABORATOR;
  let collaboratorId = data.collaboratorId !== undefined ? data.collaboratorId : existingUser?.collaboratorId || null;

  if (targetAccountType === AccountType.CLIENT) {
    role = UserRole.CLIENT;
    collaboratorId = null;
  } else if (targetAccountType === AccountType.ADMIN) {
    role = UserRole.MANAGER;
  } else if (role === UserRole.CLIENT) {
    role = UserRole.COLLABORATOR;
  }

  let requestedModuleRoles = null;
  if (data.moduleRoles !== undefined) {
    const invalidRole = data.moduleRoles.find(roleCode => !prismaModuleRole(roleCode));
    if (invalidRole) {
      const error = new Error(`Role de módulo inválida: ${invalidRole}`);
      error.status = 400;
      throw error;
    }
    requestedModuleRoles = normalizePublicModuleRoles(data.moduleRoles);
  }
  const moduleRoles = requestedModuleRoles || (existingUser && !accountShapeChanged(data, existingUser) && Object.prototype.hasOwnProperty.call(existingUser, 'moduleRoles') ? serializeModuleRoles(existingUser) : defaultModuleRolesForAccount(targetAccountType, role));

  if (!moduleRoles.length && targetAccountType !== AccountType.INTERNAL) {
    const error = new Error('A conta deve possuir ao menos uma role de módulo.');
    error.status = 400;
    throw error;
  }

  if (targetAccountType === AccountType.CLIENT && (moduleRoles.length !== 1 || moduleRoles[0] !== 'rdo:client')) {
    const error = new Error('Contas CLIENT só podem receber a role rdo:client.');
    error.status = 400;
    throw error;
  }

  if (existingUser?.accountType === AccountType.CLIENT && targetAccountType === AccountType.ADMIN) {
    const error = new Error('Não é permitido transformar uma conta CLIENT diretamente em ADMIN.');
    error.status = 400;
    throw error;
  }

  assertRoleAccountCompatibility(targetAccountType, role, moduleRoles);
  const reportEmissionPermissions = normalizeReportEmissionPermissions(data.reportEmissionPermissions !== undefined ? data.reportEmissionPermissions : existingUser?.reportEmissionPermissions || [], targetAccountType, moduleRoles);
  const acompanhamentoAccount = { accountType: targetAccountType, moduleRoles };
  if (data.acompanhamentoExtraPermissions?.length && !canReceiveAcompanhamentoExtraPermissions(acompanhamentoAccount)) {
    const error = new Error('Permissões adicionais de Acompanhamento só podem ser concedidas a contas internas com o papel Gestor do módulo.');
    error.status = 400;
    throw error;
  }
  const acompanhamentoExtraPermissions = normalizeAcompanhamentoExtraPermissions(
    data.acompanhamentoExtraPermissions ?? existingUser?.acompanhamentoExtraPermissions,
    acompanhamentoAccount
  );

  const rdoAccount = { accountType: targetAccountType, moduleRoles };
  if (data.rdoExtraPermissions?.length && !canReceiveRdoExtraPermissions(rdoAccount)) {
    const error = new Error('Permissões adicionais de RDO só podem ser concedidas a contas internas com o papel Coordenador do módulo.');
    error.status = 400;
    throw error;
  }
  const rdoExtraPermissions = normalizeRdoExtraPermissions(
    data.rdoExtraPermissions ?? existingUser?.rdoExtraPermissions,
    rdoAccount
  );

  const efetivoAccount = { accountType: targetAccountType, moduleRoles };
  if (data.efetivoExtraPermissions?.length && !canReceiveEfetivoExtraPermissions(efetivoAccount)) {
    const error = new Error('Permissões adicionais do Efetivo só podem ser concedidas a contas internas com algum papel do módulo.');
    error.status = 400;
    throw error;
  }
  // Tirar o papel do Efetivo apaga a permissão: ela não volta sozinha se o papel for devolvido depois.
  const efetivoExtraPermissions = normalizeEfetivoExtraPermissions(
    data.efetivoExtraPermissions ?? existingUser?.efetivoExtraPermissions,
    efetivoAccount
  );

  return {
    accountType: targetAccountType,
    role,
    collaboratorId,
    moduleRoles,
    reportEmissionPermissions,
    acompanhamentoExtraPermissions,
    rdoExtraPermissions,
    efetivoExtraPermissions
  };
}

function queueAccountSetupMail(user, message, meta) {
  if (!clientEmailsEnabled()) return false;

  const missingMailerConfig = getMissingMailerConfig();
  const missingConfig = [...missingMailerConfig.map(item => `SMTP ${item}`), ...(!env.appUrl ? ['APP_URL'] : [])];
  if (missingConfig.length) {
    console.warn('Convite para definição de senha não enviado por falta de configuração.', {
      missingConfig,
      missingMailerConfig,
      meta
    });
    return false;
  }

  setImmediate(() => {
    const mailer = user.role === UserRole.CLIENT ? sendClientMail : sendMail;
    mailer(message).catch(error => {
      console.error('Falha ao enviar convite para definição de senha.', {
        meta,
        error: error?.message || error
      });
    });
  });
  return true;
}

router.use(requireAuth, requireHubAdmin);

defineRoute(router, opsRoute('GET /', { tag: 'admin', summary: 'Contas: Listar contas', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  asyncHandler(async (req, res) => {
    const group = String(req.query.group || '')
      .trim()
      .toLowerCase();
    const where = {};
    if (group === 'internal') {
      where.role = {
        in: [UserRole.MANAGER, UserRole.COLLABORATOR, UserRole.COORDINATOR]
      };
    } else if (group === 'client') {
      where.role = UserRole.CLIENT;
    }

    const users = await prisma.user.findMany({
      where,
      include: {
        collaborator: { include: { jobRole: true } },
        moduleRoles: true
      },
      orderBy: [{ role: 'asc' }, { name: 'asc' }]
    });

    const clientUsers = users.filter(user => user.role === UserRole.CLIENT);

    const cnpjUsernames = clientUsers
      .flatMap(u => [u.username, u.clientCnpj])
      .filter(Boolean)
      .map(value => String(value).replace(/\D/g, ''))
      .filter(value => /^\d{14}$/.test(value));
    const accountEmails = Array.from(
      new Set(
        clientUsers
          .flatMap(u => [u.username, u.email])
          .filter(Boolean)
          .map(e => String(e).trim().toLowerCase())
          .filter(e => e.includes('@'))
      )
    );

    const linkedProjectSelect = {
      id: true,
      clientCnpj: true,
      clientEmailPrimary: true,
      clientEmailCc: true,
      clientSigners: true,
      code: true,
      name: true,
      contractCode: true,
      isActive: true
    };
    const directLinkedProjects = clientUsers.length
      ? await prisma.project.findMany({
          where: {
            managerOnly: false,
            deletedAt: null,
            OR: [
              ...(cnpjUsernames.length ? [{ clientCnpj: { in: cnpjUsernames } }] : []),
              ...(accountEmails.length
                ? [
                    ...accountEmails.map(email => ({
                      clientEmailPrimary: {
                        equals: email,
                        mode: 'insensitive'
                      }
                    })),
                    { clientEmailCc: { hasSome: accountEmails } }
                  ]
                : [])
            ]
          },
          orderBy: [{ name: 'asc' }],
          select: linkedProjectSelect
        })
      : [];
    const signerLinkedProjects =
      clientUsers.length && accountEmails.length
        ? (
            await prisma.project.findMany({
              where: {
                managerOnly: false,
                deletedAt: null
              },
              orderBy: [{ name: 'asc' }],
              select: linkedProjectSelect
            })
          ).filter(project => projectHasClientSignerEmail(project, accountEmails))
        : [];
    const linkedProjects = Array.from(new Map([...directLinkedProjects, ...signerLinkedProjects].map(project => [project.id, project])).values());

    res.json(
      users.map(user => {
        const isCnpj = /^\d{14}$/.test(user.username);
        const storedClientCnpj = String(user.clientCnpj || '').replace(/\D/g, '') || null;
        const userEmail = String(user.email || '').toLowerCase();
        const projects = linkedProjects.filter(p => {
          if ((isCnpj && p.clientCnpj === user.username) || (storedClientCnpj && p.clientCnpj === storedClientCnpj)) return true;
          if (!isCnpj && userEmail && String(p.clientEmailPrimary || '').toLowerCase() === userEmail) return true;
          if (!isCnpj && userEmail && Array.isArray(p.clientEmailCc) && p.clientEmailCc.some(cc => cc.toLowerCase() === userEmail)) return true;
          if (!isCnpj && userEmail && projectHasClientSignerEmail(p, [userEmail])) return true;
          return false;
        });
        return {
          ...publicUser(user),
          linkedProjects: projects,
          clientCnpj: storedClientCnpj || (isCnpj ? user.username : linkedProjects.find(p => String(p.clientEmailPrimary || '').toLowerCase() === userEmail || (Array.isArray(p.clientEmailCc) && p.clientEmailCc.some(cc => cc.toLowerCase() === userEmail)) || projectHasClientSignerEmail(p, [userEmail]))?.clientCnpj || null)
        };
      })
    );
  })
);

defineRoute(router, opsRoute('POST /', { tag: 'admin', summary: 'Contas: Criar conta', body: schema, responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }),
  asyncHandler(async (req, res) => {
    const data = schema.parse(req.body);

    const accountPayload = resolveAccountPayload(data);
    assertAdminHasEmail(accountPayload.accountType, data.email);
    await assertAccountEmailAvailable(data.email);
    await assertAccountEmailAvailable(data.username);
    const passwordHash = await createPendingPasswordHash();
    const { user, passwordSetup } = await prisma.$transaction(async tx => {
      const createdUser = await tx.user.create({
        data: {
          username: data.username,
          name: data.name,
          email: data.email || null,
          emailVerifiedAt: data.email ? new Date() : null,
          passwordHash,
          role: accountPayload.role,
          accountType: accountPayload.accountType,
          clientCnpj: clientCnpjForAccount(data.username, accountPayload.accountType),
          isActive: data.isActive ?? true,
          collaboratorId: accountPayload.collaboratorId || null,
          reportEmissionPermissions: accountPayload.reportEmissionPermissions,
          acompanhamentoExtraPermissions: accountPayload.acompanhamentoExtraPermissions,
          rdoExtraPermissions: accountPayload.rdoExtraPermissions,
          efetivoExtraPermissions: accountPayload.efetivoExtraPermissions,
          moduleRoles: {
            create: moduleRoleRows('', accountPayload.moduleRoles).map(({ module, role }) => ({ module, role }))
          }
        },
        include: {
          collaborator: { include: { jobRole: true } },
          moduleRoles: true
        }
      });
      const setup = await issueAccountPasswordSetup({
        userId: createdUser.id,
        prismaClient: tx,
        envConfig: env,
        createToken: createPasswordResetToken
      });
      return { user: createdUser, passwordSetup: setup };
    });

    let delivery = 'manual';
    if (user.email) {
      const template = buildInternalUserWelcomeEmailTemplate({
        userName: user.name,
        username: user.username,
        setupUrl: passwordSetup.url,
        expiresLabel: ACCOUNT_PASSWORD_SETUP_EXPIRES_LABEL,
        roleLabel: ACCOUNT_ROLE_LABELS[user.role] || 'usuário'
      });
      const scheduled = queueAccountSetupMail(
        user,
        {
          to: user.email,
          ...template
        },
        {
          type: 'account-password-setup',
          userId: user.id,
          role: user.role
        }
      );
      if (scheduled) delivery = 'email';
    }

    res.status(201).json({
      ...publicUser(user),
      passwordSetup: {
        url: delivery === 'manual' ? passwordSetup.url : null,
        expiresAt: passwordSetup.expiresAt,
        delivery
      }
    });
  })
);

defineRoute(router, opsRoute('PUT /:id', { tag: 'admin', summary: 'Contas: Atualizar conta', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  asyncHandler(async (req, res) => {
    const data = schema.partial().parse(req.body);
    const currentUser = await prisma.user.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { moduleRoles: true }
    });
    const accountPayload = resolveAccountPayload(data, currentUser);
    assertAdminHasEmail(accountPayload.accountType, data.email !== undefined ? data.email : currentUser.email);
    if (data.email !== undefined) {
      await assertAccountEmailAvailable(data.email, req.params.id);
    }
    if (data.username !== undefined) {
      await assertAccountEmailAvailable(data.username, req.params.id);
    }
    const payload = {
      ...(data.username !== undefined ? { username: data.username } : {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.email !== undefined
        ? {
            email: data.email || null,
            emailVerifiedAt: data.email ? new Date() : null
          }
        : {}),
      role: accountPayload.role,
      accountType: accountPayload.accountType,
      clientCnpj: clientCnpjForAccount(data.username !== undefined ? data.username : currentUser.username, accountPayload.accountType),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      collaboratorId: accountPayload.collaboratorId || null,
      reportEmissionPermissions: accountPayload.reportEmissionPermissions,
      acompanhamentoExtraPermissions: accountPayload.acompanhamentoExtraPermissions,
      rdoExtraPermissions: accountPayload.rdoExtraPermissions,
      efetivoExtraPermissions: accountPayload.efetivoExtraPermissions,
      ...(data.password ? { passwordHash: await hashPassword(data.password) } : {}),
      ...(data.moduleRoles !== undefined || accountShapeChanged(data, currentUser)
        ? {
            moduleRoles: {
              deleteMany: {},
              create: moduleRoleRows(req.params.id, accountPayload.moduleRoles).map(({ module, role }) => ({ module, role }))
            }
          }
        : {})
    };

    const updateArgs = {
      where: { id: req.params.id },
      data: payload,
      include: {
        collaborator: { include: { jobRole: true } },
        moduleRoles: true
      }
    };
    // Senha definida pelo admin ou conta desativada: derruba as sessões abertas da
    // conta, para que um token roubado não continue valendo após o "reset".
    const revokeSessions = Boolean(data.password) || data.isActive === false;
    const user = revokeSessions
      ? await prisma.$transaction(async tx => {
          const updated = await tx.user.update(updateArgs);
          await tx.userSession.deleteMany({ where: sessionRevocationWhere(req.params.id, req.auth) });
          // Navegadores lembrados para o 2FA também caem (spec 039).
          await tx.trustedDevice.deleteMany({ where: { userId: req.params.id } });
          return updated;
        })
      : await prisma.user.update(updateArgs);

    res.json(publicUser(user));
  })
);

defineRoute(router, opsRoute('GET /:id/impacto', { tag: 'admin', summary: 'Contas: Impacto de excluir a conta', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  asyncHandler(async (req, res) => {
    await prisma.user.findUniqueOrThrow({
      where: { id: req.params.id },
      select: { id: true }
    });
    const assinaturas = await userDeletionImpact(prisma, req.params.id);
    res.json({ assinaturas });
  })
);

defineRoute(router, opsRoute('DELETE /:id', { tag: 'admin', summary: 'Contas: Excluir conta', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 204: EMPTY }, errors: [401, 403] }),
  asyncHandler(async (req, res) => {
    await deleteUserWithSignatureDocuments(prisma, req.params.id, {
      actorUserId: req.user?.id || null
    });
    res.status(204).end();
  })
);

defineRoute(router, opsRoute('POST /:id/resend-client-access', { tag: 'admin', summary: 'Contas: Reenviar acesso do cliente', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.params.id }
    });

    if (user.role !== UserRole.CLIENT) {
      return res.status(400).json({ error: 'Esta ação é exclusiva para contas CLIENT.' });
    }

    if (!user.email) {
      return res.status(400).json({
        error: 'A conta CLIENT não possui e-mail principal cadastrado.'
      });
    }

    const missingConfig = missingClientAccessResetConfig(env, getMissingMailerConfig());
    if (clientEmailsEnabled() && missingConfig.length) {
      return res.status(400).json({
        error: `Configuração ausente: ${missingConfig.join(', ')}`
      });
    }

    await sendClientAccessResetEmail({
      user,
      prismaClient: prisma,
      envConfig: env,
      createToken: createPasswordResetToken,
      mailer: sendClientMail,
      templateBuilder: buildPasswordResetEmailTemplate
    });

    res.json({ ok: true });
  })
);

// Conta sem e-mail não consegue usar "Esqueci minha senha": o admin gera o link e o
// repassa ao usuário. A senha atual continua valendo até o link ser usado; ao usar,
// a rota /auth/reset-password derruba as sessões abertas da conta.
defineRoute(router, opsRoute('POST /:id/password-reset-link', { tag: 'admin', summary: 'Contas: Gerar link de redefinição de senha (conta sem e-mail)', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.params.id },
      select: { id: true, email: true, isActive: true }
    });

    if (user.email) {
      return res.status(400).json({
        error: 'A conta tem e-mail cadastrado: o usuário pode usar "Esqueci minha senha" na tela de login.'
      });
    }

    if (!user.isActive) {
      return res.status(400).json({
        error: 'Ative a conta antes de gerar o link de redefinição de senha.'
      });
    }

    const link = await prisma.$transaction(tx =>
      issueAdminPasswordResetLink({
        userId: user.id,
        prismaClient: tx,
        envConfig: env,
        createToken: createPasswordResetToken
      })
    );

    res.json({ url: link.url, expiresAt: link.expiresAt });
  })
);

export default router;
