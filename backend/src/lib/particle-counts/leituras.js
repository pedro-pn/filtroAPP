import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';

import prisma from '../prisma.js';
import { normalizeReportUploadReference } from '../report-upload-attachments.js';
import { normalizeRelativeUploadPath } from '../transient-upload-access.js';
import { checkTicket } from '../../../../shared/modules/particle-count.js';
import { lerTicketsDaFoto } from './leitura-openai.js';

// Leituras das fotos de ticket de contagem de partículas (feature 045): uma linha por foto, reaproveitada pelo caminho
// ou pelo conteúdo (foto igual enviada de novo). Só a chamada que deu certo é gravada.

function erro(status, message, codigo) {
  return Object.assign(new Error(message), { status, codigo });
}

/** Caminho canônico da foto, como o RDO grava (aceita também a URL de download). */
export function caminhoDaFoto(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.startsWith('data:')) return '';
  return normalizeReportUploadReference(raw) || normalizeRelativeUploadPath(raw);
}

// O upload do RDO grava foto como JPEG; PNG e WebP antigos também são aceitos pela API de imagens.
export function tipoDaImagem(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Formato devolvido pela API: a conferência é sempre recalculada (as regras podem ter mudado desde a leitura). */
export function leituraParaResposta(row, { reaproveitada = false } = {}) {
  const tickets = Array.isArray(row.tickets) ? row.tickets : [];
  return {
    storagePath: row.storagePath,
    estado: row.outcome === 'TICKETS' ? 'TICKETS' : 'NAO_E_TICKET',
    tickets: tickets.map(ticket => ({ ...ticket, checks: checkTicket(ticket) })),
    reaproveitada
  };
}

const MAX_BYTES = 15 * 1024 * 1024;

// A mesma foto pedida duas vezes ao mesmo tempo (duas abas, reenvio) espera a primeira leitura: uma chamada só.
const emAndamento = new Map();

/**
 * Lê uma foto já autorizada. `refazer` descarta a leitura gravada (e não reaproveita pelo conteúdo).
 * @param {{ storagePath: string, arquivo: string, refazer?: boolean, usuarioId?: string }} params
 */
export function lerFotoDeContagem(params, deps = {}) {
  const atual = emAndamento.get(params.storagePath);
  if (atual) return atual.then(leitura => ({ ...leitura, reaproveitada: true }));
  const promessa = lerFoto(params, deps).finally(() => emAndamento.delete(params.storagePath));
  emAndamento.set(params.storagePath, promessa);
  return promessa;
}

async function lerFoto({ storagePath, arquivo, refazer = false, usuarioId }, {
  prismaClient = prisma,
  ler = lerTicketsDaFoto,
  readFile = fs.readFile
} = {}) {
  if (!refazer) {
    const existente = await prismaClient.particleCountReading.findUnique({ where: { storagePath } });
    if (existente) return leituraParaResposta(existente, { reaproveitada: true });
  }

  const bytes = await readFile(arquivo);
  if (bytes.length > MAX_BYTES) throw erro(400, 'A foto é grande demais para ser lida.', 'INVALIDA');
  const mimeType = tipoDaImagem(bytes);
  if (!mimeType) throw erro(400, 'Só fotos podem ser lidas automaticamente.', 'INVALIDA');
  const fileSha256 = createHash('sha256').update(bytes).digest('hex');

  if (!refazer) {
    // Mesma foto enviada de novo (outro caminho): copia a leitura, sem nova chamada.
    const igual = await prismaClient.particleCountReading.findFirst({
      where: { fileSha256, storagePath: { not: storagePath } },
      orderBy: { createdAt: 'desc' }
    });
    if (igual) {
      const copia = await prismaClient.particleCountReading.upsert({
        where: { storagePath },
        create: {
          storagePath,
          fileSha256,
          outcome: igual.outcome,
          tickets: igual.tickets,
          model: `copia:${igual.id}`,
          promptVersion: igual.promptVersion,
          createdByUserId: usuarioId || null
        },
        update: {}
      });
      return leituraParaResposta(copia, { reaproveitada: true });
    }
  }

  const lida = await ler(bytes, { mimeType, usuarioId });
  const dados = {
    fileSha256,
    outcome: lida.outcome,
    tickets: lida.tickets,
    model: String(lida.model || '').slice(0, 120),
    promptVersion: lida.promptVersion,
    durationMs: lida.durationMs ?? null,
    inputTokens: lida.inputTokens ?? null,
    outputTokens: lida.outputTokens ?? null,
    createdByUserId: usuarioId || null
  };
  const gravada = await prismaClient.particleCountReading.upsert({
    where: { storagePath },
    create: { storagePath, ...dados },
    update: dados
  });
  return leituraParaResposta(gravada, { reaproveitada: false });
}

/** Leituras já gravadas dos caminhos informados (sem chamar a IA). */
export async function consultarLeituras(storagePaths, { prismaClient = prisma } = {}) {
  if (!storagePaths.length) return [];
  const rows = await prismaClient.particleCountReading.findMany({ where: { storagePath: { in: storagePaths } } });
  const porCaminho = new Map(rows.map(row => [row.storagePath, row]));
  return storagePaths.filter(item => porCaminho.has(item)).map(item => leituraParaResposta(porCaminho.get(item), { reaproveitada: true }));
}

/** Foto excluída: a leitura vai junto. */
export async function apagarLeiturasDaFoto(candidatos, { prismaClient = prisma } = {}) {
  if (!candidatos.length) return 0;
  const { count } = await prismaClient.particleCountReading.deleteMany({ where: { storagePath: { in: candidatos } } });
  return count;
}
