import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import env from '../config/env.js';
import asyncHandler from '../lib/async-handler.js';
import { requireEfetivoViewer } from '../lib/efetivo/access.js';
import { getProjectDocumentationFit, listConectaDocumentTypes, listProjectsWithCollaboratorDocuments } from '../lib/conecta-rh/document-fit.js';
import { defineRoute } from '../lib/api-contract/registry.js';
import { efetivoRoute, jsonResponseSchema } from '../lib/api-contract/domains/efetivo.js';

const id = z.string().trim().min(1).max(80);
const fitQuery = z.object({
  projectId: id,
  date: z.iso.date(),
  endDate: z.iso.date().optional(),
  includeInactive: z.enum(['true', 'false']).optional().transform(value => value === 'true')
}).strict().refine(value => !value.endDate || value.endDate >= value.date, { path: ['endDate'], message: 'O fim do período deve ser igual ou posterior à mobilização.' });

// Documentação dos colaboradores exigida pelos projetos (catálogo do Conecta RH). Somente leitura.
export function createEfetivoDocumentationRouter({ database = prisma, config = env } = {}) {
  const router = Router();
  router.use(requireEfetivoViewer);
  defineRoute(router, efetivoRoute('GET /types', { summary: 'Tipos de documento de colaborador publicados pelo Conecta RH', tag: 'efetivo', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await listConectaDocumentTypes(database, { companyId: config.conectaRhCompanyId }));
  }));
  defineRoute(router, efetivoRoute('GET /projects', { summary: 'Projetos em andamento com documentação de colaboradores exigida', tag: 'efetivo', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), asyncHandler(async (_req, res) => {
    res.json(await listProjectsWithCollaboratorDocuments(database));
  }));
  defineRoute(router, efetivoRoute('GET /fit', { summary: 'Colaboradores com a documentação exigida pelo projeto em dia no período', tag: 'efetivo', query: fitQuery, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }), asyncHandler(async (req, res) => {
    const { projectId, date, endDate, includeInactive } = fitQuery.parse(req.query);
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getProjectDocumentationFit(database, { projectId, date, endDate: endDate || date, includeInactive }, { companyId: config.conectaRhCompanyId }));
  }));
  return router;
}
