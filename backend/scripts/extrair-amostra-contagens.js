// Extrai, SÓ PARA LEITURA, uma amostra de fotos de contagem de partículas (flushing/filtragem) para a avaliação da
// leitura automática (feature 045). Não grava nada no servidor: lê o banco e os arquivos e escreve JSONL no stdout.
//
// Rode no servidor (o operador), dentro do container do backend, e copie a saída para uma pasta FORA do repositório:
//   docker exec filtrovali-backend node scripts/extrair-amostra-contagens.js --servicos 120 > amostra.jsonl
// Depois, na máquina local:
//   node scripts/avaliar-contagem-particulas.js --preparar amostra.jsonl --dir /pasta/da/avaliacao
//
// Cada linha: "@@JSON" + { chave, tipo, inicio, fim, contador: { codigo, serial }, digitado: {...}, fotos: [{ base64 }] }.
// As fotos são reduzidas como no upload (1.280 px); nada de nome de projeto, cliente ou pessoa sai na linha.
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Funciona como arquivo (scripts/…) e também lido pelo stdin (node --input-type=module -), com cwd no backend.
const base = import.meta.url.includes('[eval') ? pathToFileURL(`${process.cwd()}/`) : new URL('../', import.meta.url);
const { default: prisma } = await import(new URL('src/lib/prisma.js', base));
const { resolveStoredUploadPath } = await import(new URL('src/lib/stored-image.js', base));
const { resolveReportCounter } = await import(new URL('src/lib/report-equipment-resolve.js', base));

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const limiteServicos = Number(arg('servicos', 120));
const porProjeto = Number(arg('por-projeto', 3));
const fotosPorServico = Number(arg('fotos', 8));

function laudoFiles(extra) {
  const groups = Array.isArray(extra?.__uploads__) ? extra.__uploads__ : [];
  const files = groups.filter(group => /laudo/i.test(String(group?.label || ''))).flatMap(group => group.files || []);
  if (files.length) return files;
  return Array.isArray(extra?.['Foto do laudo do contador']) ? extra['Foto do laudo do contador'] : [];
}

const text = value => String(value ?? '').trim();
const ymd = value => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10));

const services = await prisma.reportService.findMany({
  where: { serviceType: { in: ['flushing', 'filtragem'] }, report: { deletedAt: null } },
  select: { id: true, serviceType: true, extraData: true, report: { select: { reportDate: true, projectId: true } } },
  orderBy: { createdAt: 'desc' }
});

// Um serviço de vários dias vira uma entrada só: junta as fotos de todos os dias (sem repetir) e os valores como o RCPU.
const byKey = new Map();
for (const service of services) {
  const extra = service.extraData || {};
  if (!/sim/i.test(text(extra['Houve contagem de partículas?']))) continue;
  const files = laudoFiles(extra);
  if (!files.length) continue;
  const key = text(extra.__ongoingKey || extra.__serviceLinkKey || extra.__sourceServiceId) || service.id;
  const item = byKey.get(key) || { key, tipo: service.serviceType, projectId: service.report.projectId, dias: [] };
  item.dias.push({ data: ymd(service.report.reportDate), extra, files });
  byKey.set(key, item);
}

const items = [...byKey.values()].map(item => {
  item.dias.sort((a, b) => a.data.localeCompare(b.data));
  const first = item.dias[0].extra;
  const last = item.dias.at(-1).extra;
  const pick = (dias, key) => dias.map(dia => text(dia.extra[key])).find(Boolean) || '';
  return {
    ...item,
    iso: Boolean(pick(item.dias, 'Contagem inicial ISO') || pick([...item.dias].reverse(), 'Contagem final ISO')),
    digitado: {
      nasInicial: text(first['Contagem inicial NAS']) || pick(item.dias, 'Contagem inicial NAS'),
      isoInicial: text(first['Contagem inicial ISO']) || pick(item.dias, 'Contagem inicial ISO'),
      nasFinal: text(last['Contagem final NAS']) || pick([...item.dias].reverse(), 'Contagem final NAS'),
      isoFinal: text(last['Contagem final ISO']) || pick([...item.dias].reverse(), 'Contagem final ISO')
    },
    contadorId: text(last['Contador utilizado']?.id || last['Contador utilizado'])
  };
});

// Estratificada: todos os ISO e, no resto, no máximo N serviços por projeto, dos mais recentes aos mais antigos.
const chosen = items.filter(item => item.iso);
const perProject = new Map();
for (const item of items) {
  if (chosen.length >= limiteServicos) break;
  if (item.iso) continue;
  const count = perProject.get(item.projectId) || 0;
  if (count >= porProjeto) continue;
  perProject.set(item.projectId, count + 1);
  chosen.push(item);
}

const sharp = (await import('sharp')).default;
let out = '';
for (const item of chosen) {
  const seen = new Set();
  const fotos = [];
  for (const dia of item.dias) {
    for (const file of dia.files) {
      const source = text(file?.url || file?.storagePath);
      if (!source || seen.has(source) || fotos.length >= fotosPorServico) continue;
      seen.add(source);
      const path = resolveStoredUploadPath(source);
      if (!path) continue;
      try {
        const bytes = await sharp(await fs.readFile(path), { failOn: 'none' }).rotate()
          .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
        fotos.push({ dia: dia.data, base64: bytes.toString('base64') });
      } catch { /* foto ilegível no disco: fica de fora */ }
    }
  }
  if (!fotos.length) continue;
  const contador = item.contadorId ? await resolveReportCounter(prisma, item.contadorId).catch(() => null) : null;
  out += `@@JSON${JSON.stringify({
    chave: item.key.slice(-10),
    tipo: item.tipo,
    inicio: item.dias[0].data,
    fim: item.dias.at(-1).data,
    contador: contador ? { codigo: contador.code, serial: contador.serialNumber || null } : null,
    digitado: item.digitado,
    fotos
  })}\n`;
}
process.stdout.write(out, () => process.exit(0));
