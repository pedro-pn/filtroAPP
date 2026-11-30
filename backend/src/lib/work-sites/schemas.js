import { z } from 'zod';

import { SITE_RADIUS_MAX_M, SITE_RADIUS_MIN_M } from './thresholds.js';

/*
 * Validação das rotas de locais das obras (feature 043). As mensagens aparecem no formulário
 * (campo em vermelho com `.field-error`), por isso em pt-BR e por campo.
 */

const MIN_KM = SITE_RADIUS_MIN_M / 1000;
const MAX_KM = SITE_RADIUS_MAX_M / 1000;

const coordinates = z.string({ error: 'Informe a coordenada ou cole o link do mapa.' })
  .trim().min(1, 'Informe a coordenada ou cole o link do mapa.').max(2000, 'Texto longo demais.');
const radiusKm = z.number({ error: 'Informe o raio em km.' })
  .min(MIN_KM, `O raio mínimo é ${MIN_KM.toLocaleString('pt-BR')} km.`)
  .max(MAX_KM, `O raio máximo é ${MAX_KM} km.`);
const label = z.string({ error: 'Informe um nome para o local.' })
  .trim().min(1, 'Informe um nome para o local.').max(120, 'Use no máximo 120 caracteres.');

export const createWorkSiteSchema = z.object({
  scope: z.enum(['PROJECT', 'SEDE']),
  projectId: z.string().trim().min(1).optional(),
  coordinates,
  radiusKm,
  label,
  referenceAddress: z.string().trim().max(300, 'Use no máximo 300 caracteres.').optional()
}).strict().superRefine((value, context) => {
  if (value.scope === 'PROJECT' && !value.projectId) {
    context.addIssue({ code: 'custom', path: ['projectId'], message: 'Escolha o projeto.' });
  }
  if (value.scope === 'SEDE' && value.projectId) {
    context.addIssue({ code: 'custom', path: ['projectId'], message: 'O local da Sede não tem projeto.' });
  }
});

export const updateWorkSiteSchema = z.object({
  action: z.enum(['CONFIRM', 'UPDATE', 'DISMISS', 'RESTORE']),
  coordinates: coordinates.optional(),
  radiusKm: radiusKm.optional(),
  label: label.optional(),
  note: z.string().trim().max(500, 'Use no máximo 500 caracteres.').optional()
}).strict().superRefine((value, context) => {
  if (value.action === 'UPDATE' && value.coordinates === undefined && value.radiusKm === undefined && value.label === undefined) {
    context.addIssue({ code: 'custom', path: ['coordinates'], message: 'Informe o que ajustar.' });
  }
});

export const resolveReconciliationSchema = z.object({
  decision: z.enum(['USE_OBSERVED', 'KEEP_EXISTING', 'KEEP_BOTH', 'MANUAL']),
  manual: z.object({ coordinates, radiusKm, label }).strict().optional()
}).strict().superRefine((value, context) => {
  if (value.decision === 'MANUAL' && !value.manual) {
    context.addIssue({ code: 'custom', path: ['manual'], message: 'Informe o local para ajustar manualmente.' });
  }
});

export const listWorkSitesQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'SUGGESTED', 'CONFIRMED', 'DISMISSED', 'ALL']).default('ACTIVE'),
  pendentes: z.enum(['true', 'false']).optional(),
  busca: z.string().trim().max(120).optional()
});

// Erros do Zod → `{ campo: mensagem }` (primeira mensagem de cada campo). Campos aninhados
// (ex.: `manual.coordinates`) usam o nome do campo do formulário.
export function fieldErrors(error) {
  const fields = {};
  for (const issue of error.issues || []) {
    const key = String(issue.path?.at(-1) ?? 'form');
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}
