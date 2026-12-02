import { randomBytes } from 'node:crypto';

import { createPasswordResetToken } from '../auth.js';
import { hashPassword } from '../password.js';

export const ACCOUNT_PASSWORD_SETUP_HOURS = 24 * 7;
export const ACCOUNT_PASSWORD_SETUP_EXPIRES_LABEL = '7 dias';
// Link gerado pelo admin para conta sem e-mail: a conta pode já estar em uso, então
// vale menos que o convite de primeiro acesso (7 dias) e mais que o "Esqueci minha
// senha" (1 h), porque é repassado à mão (WhatsApp, pessoalmente).
export const ADMIN_PASSWORD_RESET_LINK_HOURS = 24;

function appRouteUrl(appUrl, path) {
  const base = String(appUrl || '').replace(/\/+$/, '');
  return base ? `${base}${path}` : path;
}

export function passwordSetupUrlForToken(appUrl, token) {
  return appRouteUrl(appUrl, `/reset-password?token=${encodeURIComponent(token)}&setup=1`);
}

export function passwordResetUrlForToken(appUrl, token) {
  return appRouteUrl(appUrl, `/reset-password?token=${encodeURIComponent(token)}`);
}

// Um link novo invalida os anteriores ainda não usados da conta.
async function discardUnusedPasswordTokens(prismaClient, userId) {
  await prismaClient.passwordResetToken.deleteMany({
    where: {
      userId,
      usedAt: null
    }
  });
}

export async function createPendingPasswordHash() {
  const unreachablePassword = randomBytes(48).toString('base64url');
  return hashPassword(unreachablePassword);
}

export async function issueAccountPasswordSetup({
  userId,
  prismaClient,
  envConfig,
  createToken = createPasswordResetToken
}) {
  await discardUnusedPasswordTokens(prismaClient, userId);

  const { token, expiresAt } = await createToken(userId, prismaClient, {
    expiresInHours: ACCOUNT_PASSWORD_SETUP_HOURS,
    tokenPrefix: 'setup_'
  });
  return {
    url: passwordSetupUrlForToken(envConfig.appUrl, token),
    expiresAt
  };
}

export async function issueAdminPasswordResetLink({
  userId,
  prismaClient,
  envConfig,
  createToken = createPasswordResetToken
}) {
  await discardUnusedPasswordTokens(prismaClient, userId);

  const { token, expiresAt } = await createToken(userId, prismaClient, {
    expiresInHours: ADMIN_PASSWORD_RESET_LINK_HOURS
  });
  return {
    url: passwordResetUrlForToken(envConfig.appUrl, token),
    expiresAt
  };
}
