import { z } from 'zod';

const MAX_DAYS_AHEAD = 330;

function todayInBrasilia(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
}

function addDays(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const travelDateSchema = z.iso.date('Informe a data da viagem.')
  .refine(value => value >= todayInBrasilia(), 'A data da viagem já passou.')
  .refine(value => value <= addDays(todayInBrasilia(), MAX_DAYS_AHEAD), 'As empresas ainda não vendem passagens para essa data.');

const addressSchema = z.object({
  address: z.string().trim().min(3, 'Informe o endereço.').max(300),
  placeId: z.string().trim().max(300).default('')
});

export const suggestionSchema = z.object({ term: z.string().trim().max(200) });
export const collaboratorsQuerySchema = z.object({ date: z.iso.date() });
export const tripSchema = z.object({ origin: addressSchema, destination: addressSchema });
// PURCHASE_SITES: só onde a empresa compra. OTHER_SITES: último recurso, quando a primeira etapa volta vazia.
export const ticketSearchSchema = tripSchema.extend({
  mode: z.enum(['BUS', 'PLANE']),
  date: travelDateSchema,
  scope: z.enum(['PURCHASE_SITES', 'OTHER_SITES']).default('PURCHASE_SITES')
});

const MAX_MINUTES = 7 * 24 * 60;
const money = z.number().min(0).max(20_000);
const minutes = z.number().int().min(0).max(MAX_MINUTES);

const pathSchema = z.object({
  key: z.string().regex(/^(BUS|PLANE):\d{1,2}$/),
  mode: z.enum(['BUS', 'PLANE']),
  fare: money,
  travelMinutes: minutes.min(1),
  transferMinutes: minutes.nullable(),
  waitMinutes: minutes.nullable(),
  transferCost: money.nullable()
}).refine(path => path.key.startsWith(`${path.mode}:`), 'Opção com modal trocado.');

export const costSchema = z.object({
  date: z.iso.date(),
  collaboratorIds: z.array(z.string().min(1).max(64)).min(1).max(200).refine(ids => new Set(ids).size === ids.length, 'Colaborador repetido.'),
  paths: z.array(pathSchema).min(1).max(12).refine(paths => new Set(paths.map(path => path.key)).size === paths.length, 'Opção repetida.')
});
