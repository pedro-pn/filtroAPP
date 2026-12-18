import { createHash, randomBytes } from 'node:crypto';

import env from '../config/env.js';
import prisma from './prisma.js';
import { accountTypeForLegacyRole, serializeModuleRoles } from './module-roles.js';
import { notificationPreferences } from './notification-preferences.js';
import { CLIENT_PRIVACY_NOTICE_VERSION, clientPrivacyConsentRequired } from './privacy-consent.js';
import { serializeReportEmissionPermissions } from './operational-reports/permissions.js';
import { twoFactorRequirement, TwoFactorRequirement } from './accounts/two-factor.js';
import { normalizeAcompanhamentoExtraPermissions } from '../../../shared/modules/acompanhamento-permissions.js';
import { normalizeRdoExtraPermissions } from '../../../shared/modules/rdo-permissions.js';
import { normalizeEfetivoExtraPermissions } from '../../../shared/modules/efetivo-permissions.js';

const HOUR_MS = 60 * 60 * 1000;
const PASSWORD_RESET_HOURS = 1;
const EMAIL_CHANGE_HOURS = 1;

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId, options = {}) {
  const rememberMe = !!options.rememberMe;
  const token = randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const durationMs = rememberMe ? env.sessionRememberDays * 24 * HOUR_MS : env.sessionAbsoluteHours * HOUR_MS;
  const expiresAt = new Date(Date.now() + durationMs);

  await prisma.userSession.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
      lastUsedAt: new Date()
    }
  });

  return { token, expiresAt };
}

export async function createPasswordResetToken(userId, prismaClient = prisma, options = {}) {
  const tokenPrefix = String(options.tokenPrefix || '');
  const token = `${tokenPrefix}${randomBytes(32).toString('hex')}`;
  const tokenHash = hashToken(token);
  const requestedHours = Number(options.expiresInHours);
  const expiresInHours = Number.isFinite(requestedHours) && requestedHours > 0 ? requestedHours : PASSWORD_RESET_HOURS;
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

  await prismaClient.passwordResetToken.create({
    data: {
      tokenHash,
      userId,
      expiresAt
    }
  });

  return { token, expiresAt };
}

export async function createEmailChangeToken(userId, email) {
  const token = randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + EMAIL_CHANGE_HOURS * 60 * 60 * 1000);

  await prisma.emailChangeToken.create({
    data: {
      tokenHash,
      userId,
      email,
      expiresAt
    }
  });

  return { token, expiresAt };
}

export function publicUser(user) {
  if (!user) return null;

  return {
    id: user.id,
    username: user.username,
    name: user.name,
    email: user.email || null,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString?.() || user.emailVerifiedAt || null,
    role: user.role,
    accountType: user.accountType || accountTypeForLegacyRole(user.role),
    moduleRoles: serializeModuleRoles(user),
    acompanhamentoExtraPermissions: normalizeAcompanhamentoExtraPermissions(user.acompanhamentoExtraPermissions, {
      accountType: user.accountType || accountTypeForLegacyRole(user.role),
      moduleRoles: serializeModuleRoles(user)
    }),
    rdoExtraPermissions: normalizeRdoExtraPermissions(user.rdoExtraPermissions, {
      accountType: user.accountType || accountTypeForLegacyRole(user.role),
      moduleRoles: serializeModuleRoles(user)
    }),
    efetivoExtraPermissions: normalizeEfetivoExtraPermissions(user.efetivoExtraPermissions, {
      accountType: user.accountType || accountTypeForLegacyRole(user.role),
      moduleRoles: serializeModuleRoles(user)
    }),
    reportEmissionPermissions: serializeReportEmissionPermissions(user),
    isActive: user.isActive,
    clientCnpj: user.clientCnpj || null,
    privacyPolicyAcceptedAt: user.privacyPolicyAcceptedAt?.toISOString?.() || user.privacyPolicyAcceptedAt || null,
    privacyPolicyVersion: user.privacyPolicyVersion || null,
    notificationPreferences: notificationPreferences(user),
    privacyPolicyRequired: clientPrivacyConsentRequired(user),
    requiredPrivacyPolicyVersion: CLIENT_PRIVACY_NOTICE_VERSION,
    twoFactor: (() => {
      const requirement = twoFactorRequirement({ ...user, accountType: user.accountType || accountTypeForLegacyRole(user.role) });
      return {
        required: requirement === TwoFactorRequirement.REQUIRED,
        enabled: requirement === TwoFactorRequirement.REQUIRED || requirement === TwoFactorRequirement.ENABLED
      };
    })(),
    collaboratorId: user.collaboratorId || null,
    collaborator: user.collaborator
      ? {
          id: user.collaborator.id,
          code: user.collaborator.code,
          name: user.collaborator.name,
          jobRoleId: user.collaborator.jobRoleId,
          jobRole: user.collaborator.jobRole || null,
          role: user.collaborator.jobRole?.name || ''
        }
      : null
  };
}
