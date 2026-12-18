export const TRANSPORT_SIMULATION = 'TRANSPORT_SIMULATION';
const EFETIVO_EXTRA_PERMISSIONS = [TRANSPORT_SIMULATION];

// Permissões adicionais do Efetivo: só contas internas com algum papel do módulo, inclusive a conferência de alocação.
export function canReceiveEfetivoExtraPermissions(user) {
  return user?.accountType === 'INTERNAL'
    && user.moduleRoles?.some(role => String(role).startsWith('efetivo:')) === true;
}

// Simulador de transporte (feature 044). A tela mostra o custo da viagem de cada colaborador, que sai do salário do
// cargo: por isso é uma permissão à parte, marcada conta a conta. Administradores têm acesso automático.
export function canSimulateTransport(user) {
  if (user?.accountType === 'ADMIN') return true;
  return canReceiveEfetivoExtraPermissions(user)
    && user.efetivoExtraPermissions?.includes(TRANSPORT_SIMULATION) === true;
}

export function normalizeEfetivoExtraPermissions(value, user) {
  const permissions = value ?? [];
  if (!Array.isArray(permissions) || permissions.some(permission => !EFETIVO_EXTRA_PERMISSIONS.includes(permission))) {
    throw new Error('Permissão adicional do Efetivo inválida.');
  }
  return canReceiveEfetivoExtraPermissions(user) ? [...new Set(permissions)] : [];
}

// O valor-hora em si (e o custo das horas, de onde ele sai por divisão) só para administradores e o Gestor do Efetivo.
// Os demais veem o custo total da viagem de cada colaborador e a melhor opção, calculados no servidor.
export function canSeeTransportRates(user) {
  if (user?.accountType === 'ADMIN') return true;
  return canSimulateTransport(user) && user.moduleRoles.includes('efetivo:manager');
}
