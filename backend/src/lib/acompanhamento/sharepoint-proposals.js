import { createHash } from 'node:crypto';

import env from '../../config/env.js';
import prisma from '../prisma.js';

// Propostas na pasta do projeto no SharePoint, para quando o PDF não veio pelo Precifica nem
// pelo PrismaCRM. O PrismaCRM informa qual é a pasta (GET /sharepoint-folders, chave `reader`);
// o FiltroAPP lê com o próprio app Microsoft (Sites.Selected, leitura no site de arquivos).
// Os filtros são os mesmos do Prisma (server/closing-proposal.mjs: listOpportunityProposals).

const GRAPH = 'https://graph.microsoft.com/v1.0';
const TIMEOUT_MS = 15_000;
const MAX_DEPTH = 5;
const MAX_PAGES_PER_FOLDER = 40;
const MAX_FOLDERS = 3;
const MAX_DEALS = 5;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const LIST_TTL_MS = 5 * 60_000;

export class SharePointProposalError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

const normalized = value => String(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function revisionNumber(name) {
  const match = normalized(name).match(/\brev(?:isao|ision)?[ ._-]*(\d+)\b/);
  return match ? Number(match[1]) : null;
}

const SKIPPED_FOLDER = /faturamento|financeir|medico|medicao|pedido|contrato|extra escopo/;

export function isProposalFile(item) {
  if (!item?.file || !/\.(pdf|docx?|odt)$/i.test(item.name)) return false;
  const name = normalized(item.name);
  return /\b(proposta|proposal)\b|\bpc[ _.-]*\d/i.test(`${name} `) && !/tecnica|technical|pedido|contrato/.test(name);
}

export function sharePointConfigured(config = env) {
  return Boolean(config.sharepointTenantId && config.sharepointClientId && config.sharepointClientSecret
    && config.prismaCrmFiltroappUrl && config.prismaCrmFiltroappToken);
}

let cachedToken = null;

async function graphToken(config, fetcher) {
  if (cachedToken && cachedToken.key === config.sharepointClientId && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  const response = await fetcher(`https://login.microsoftonline.com/${encodeURIComponent(config.sharepointTenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.sharepointClientId,
      client_secret: config.sharepointClientSecret,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials'
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new SharePointProposalError('A Microsoft recusou a credencial do SharePoint.');
  cachedToken = { key: config.sharepointClientId, value: body.access_token,
    expiresAt: Date.now() + Math.max(60, Number(body.expires_in) - 120) * 1000 };
  return cachedToken.value;
}

/** Pastas confirmadas pelo PrismaCRM para o projeto e as oportunidades ligadas a ele. */
/**
 * Projetos antigos foram cadastrados no FiltroAPP antes da integração e o Prisma não conhece o
 * ID deles; o código do projeto é o número da missão (`work_code`). O Prisma só usa o número
 * quando o ID não tem missão confirmada.
 */
export const missionNumber = code => (typeof code === 'string' && /^\d{1,9}$/.test(code.trim()) ? code.trim() : null);

async function prismaFolders(projectId, workCode, dealIds, config, fetcher) {
  const queries = [{ filtroapp_project_id: projectId, ...(workCode ? { work_code: workCode } : {}),
    ...(dealIds[0] ? { deal_id: dealIds[0] } : {}) },
    ...dealIds.slice(1).map(dealId => ({ deal_id: dealId }))];
  const folders = new Map();
  for (const query of queries) {
    const url = `${config.prismaCrmFiltroappUrl.replace(/\/+$/, '')}/sharepoint-folders?${new URLSearchParams(query)}`;
    const response = await fetcher(url, {
      headers: { Authorization: `Bearer ${config.prismaCrmFiltroappToken}` },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) throw new SharePointProposalError('O PrismaCRM não informou a pasta do projeto.');
    const body = await response.json();
    for (const folder of Array.isArray(body?.folders) ? body.folders : []) {
      if (folder?.status !== 'ready' || !folder.driveId || !folder.folderId) continue;
      const key = `${folder.driveId}:${folder.folderId}`;
      if (!folders.has(key)) folders.set(key, { driveId: folder.driveId, folderId: folder.folderId,
        webUrl: typeof folder.webUrl === 'string' && /^https:\/\/[^/]+\.sharepoint\.com\//i.test(folder.webUrl) ? folder.webUrl : null,
        source: folder.source === 'mission' ? 'mission' : 'opportunity' });
    }
  }
  // A pasta da missão (projeto) vem antes da pasta da oportunidade.
  return [...folders.values()].sort((a, b) => (a.source === b.source ? 0 : a.source === 'mission' ? -1 : 1)).slice(0, MAX_FOLDERS);
}

async function listFolderProposals(folder, accessToken, fetcher) {
  const base = `/drives/${encodeURIComponent(folder.driveId)}/items/`;
  async function children(id) {
    const prefix = `${GRAPH}${base}${encodeURIComponent(id)}/children?`;
    let url = `${prefix}$top=100&$select=id,name,file,folder,size,webUrl,lastModifiedDateTime`;
    const rows = [];
    let pages = 0;
    while (url) {
      if (++pages > MAX_PAGES_PER_FOLDER) throw new SharePointProposalError('A pasta do projeto é grande demais para listar.');
      const response = await fetcher(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status === 403 || response.status === 401) throw new SharePointProposalError('O FiltroAPP não tem permissão de leitura nessa pasta do SharePoint.');
      if (!response.ok) throw new SharePointProposalError('O SharePoint não respondeu.');
      const page = await response.json();
      rows.push(...(Array.isArray(page.value) ? page.value : []));
      const next = page['@odata.nextLink'];
      if (next && !next.startsWith(prefix)) throw new SharePointProposalError('O SharePoint devolveu uma paginação inesperada.');
      url = next || null;
    }
    return rows;
  }
  const candidates = [];
  async function walk(id, path, revision, depth) {
    if (depth > MAX_DEPTH) return;
    for (const item of await children(id)) {
      if (item.folder) {
        const number = revisionNumber(item.name);
        if (number !== null) await walk(item.id, `${path}${item.name}/`, number, depth + 1);
        else if (!SKIPPED_FOLDER.test(normalized(item.name))) await walk(item.id, `${path}${item.name}/`, revision, depth + 1);
      } else if (isProposalFile(item)) {
        candidates.push({ driveId: folder.driveId, itemId: item.id, name: item.name, path: `${path}${item.name}`, revision,
          size: Number(item.size) || null, modifiedAt: item.lastModifiedDateTime ?? null,
          webUrl: typeof item.webUrl === 'string' && /^https:\/\/[^/]+\.sharepoint\.com\//i.test(item.webUrl) ? item.webUrl : null });
      }
    }
  }
  await walk(folder.folderId, '', 0, 0);
  return candidates;
}

/** Identificador opaco do arquivo, sem expor drive e item na URL. */
const fileKey = (driveId, itemId) => createHash('sha256').update(`${driveId}:${itemId}`).digest('base64url').slice(0, 32);

const listCache = new Map();

/**
 * Lista as propostas da pasta do projeto no SharePoint.
 * `status`: NOT_CONFIGURED (faltam variáveis), NO_FOLDER (Prisma não conhece a pasta),
 * OK, ou UNAVAILABLE com `message`.
 */
export async function listSharePointProposals(projectId, { database = prisma, fetcher = fetch, config = env, now = Date.now() } = {}) {
  if (!sharePointConfigured(config)) return { status: 'NOT_CONFIGURED', folders: [], files: [] };
  const cached = listCache.get(projectId);
  if (cached && cached.expiresAt > now) return cached.result;

  const project = await database.project.findUnique({ where: { id: projectId }, select: { code: true } });
  const opportunities = await database.crmOpportunity.findMany({
    where: { sourceSystem: 'prismaCRM', OR: [{ projectId }, { targetProjectId: projectId }] },
    select: { externalId: true }, orderBy: { lastSyncedAt: 'desc' }, take: MAX_DEALS
  });
  const dealIds = [...new Set(opportunities.map(row => row.externalId).filter(id => /^[A-Za-z0-9._:-]{1,180}$/.test(id)))];

  let result;
  try {
    const folders = await prismaFolders(projectId, missionNumber(project?.code), dealIds, config, fetcher);
    if (!folders.length) {
      result = { status: 'NO_FOLDER', folders: [], files: [] };
    } else {
      const accessToken = await graphToken(config, fetcher);
      const seen = new Set();
      const files = [];
      for (const folder of folders) {
        for (const file of await listFolderProposals(folder, accessToken, fetcher)) {
          const key = fileKey(file.driveId, file.itemId);
          if (seen.has(key)) continue;
          seen.add(key);
          files.push({ ...file, key, source: folder.source });
        }
      }
      const latestRevision = files.length ? Math.max(...files.map(file => file.revision)) : 0;
      files.sort((a, b) => b.revision - a.revision || /\.pdf$/i.test(b.name) - /\.pdf$/i.test(a.name)
        || String(b.modifiedAt).localeCompare(String(a.modifiedAt)));
      result = {
        status: 'OK',
        folders: folders.map(({ webUrl, source }) => ({ webUrl, source })),
        files: files.map(file => ({ key: file.key, name: file.name, path: file.path, revision: file.revision,
          latest: file.revision === latestRevision, pdf: /\.pdf$/i.test(file.name), size: file.size,
          modifiedAt: file.modifiedAt, webUrl: file.webUrl, source: file.source,
          _driveId: file.driveId, _itemId: file.itemId }))
      };
    }
  } catch (error) {
    if (!(error instanceof SharePointProposalError) && !['TimeoutError', 'AbortError', 'TypeError', 'SyntaxError'].includes(error?.name)) throw error;
    return { status: 'UNAVAILABLE', message: error instanceof SharePointProposalError ? error.message : 'O SharePoint não respondeu.', folders: [], files: [] };
  }
  listCache.set(projectId, { result, expiresAt: now + LIST_TTL_MS });
  return result;
}

/** Remove os identificadores internos antes de responder. */
export const publicSharePointList = result => ({ ...result,
  files: result.files.map(({ _driveId, _itemId, ...file }) => file) });

/** Baixa um arquivo listado para o projeto; arquivos fora da lista não são servidos. */
export async function downloadSharePointProposal(projectId, key, { database = prisma, fetcher = fetch, config = env } = {}) {
  const list = await listSharePointProposals(projectId, { database, fetcher, config });
  const file = list.files.find(item => item.key === key);
  if (!file) throw new SharePointProposalError('Arquivo não encontrado na pasta do projeto.', 404);
  if (file.size && file.size > MAX_FILE_BYTES) throw new SharePointProposalError('Arquivo maior que 25 MB; abra no SharePoint.', 413);
  const accessToken = await graphToken(config, fetcher);
  const response = await fetcher(`${GRAPH}/drives/${encodeURIComponent(file._driveId)}/items/${encodeURIComponent(file._itemId)}/content`, {
    headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(60_000)
  });
  if (!response.ok) throw new SharePointProposalError('O SharePoint não entregou o arquivo.');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_FILE_BYTES) throw new SharePointProposalError('Arquivo maior que 25 MB; abra no SharePoint.', 413);
  const mimeType = file.pdf ? 'application/pdf'
    : /\.docx$/i.test(file.name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : /\.odt$/i.test(file.name) ? 'application/vnd.oasis.opendocument.text' : 'application/msword';
  return { buffer, mimeType, fileName: file.name };
}

export function resetSharePointProposalCache() {
  listCache.clear();
  cachedToken = null;
}
