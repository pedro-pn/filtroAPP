import { z } from 'zod';

const addressSchema = z.object({
  address: z.string().trim().min(3, 'Informe o endereço.').max(300),
  placeId: z.string().trim().max(300).default('')
});

export const suggestionSchema = z.object({ term: z.string().trim().max(200) });
export const collaboratorsQuerySchema = z.object({ date: z.iso.date() });
export const tripSchema = z.object({ origin: addressSchema, destination: addressSchema });
// Sem a data: a pesquisa só acha o trajeto, e o preço da data é visto no site de compra.
// PURCHASE_SITES: só onde a empresa compra. OTHER_SITES: último recurso, quando a primeira etapa volta vazia.
export const ticketSearchSchema = tripSchema.extend({
  mode: z.enum(['BUS', 'PLANE']),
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
