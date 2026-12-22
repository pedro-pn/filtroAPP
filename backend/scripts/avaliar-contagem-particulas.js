// Avalia a leitura automática dos tickets de contagem de partículas (feature 045) com a API REAL da OpenAI.
// As fotos ficam numa pasta FORA do repositório (amostra de produção extraída só para leitura): nada daqui é versionado.
//
// 1) Preparar a pasta a partir da saída de scripts/extrair-amostra-contagens.js:
//      node scripts/avaliar-contagem-particulas.js --preparar amostra.jsonl --dir /pasta
// 2) Ler todas as fotos (gera custo; uma chamada por foto) e medir contra o gabarito, se existir:
//      npm run openai:avaliar-contagens -- --dir /pasta --confirmar [--modelo m] [--esforco low] [--formato json_object]
//        [--limite 50] [--concorrencia 4] [--rotulo nome]
// 3) Na primeira rodada, gerar o rascunho do gabarito para conferência humana contra as fotos:
//      node scripts/avaliar-contagem-particulas.js --dir /pasta --gerar-gabarito leituras-<rotulo>.json
//    Conferir/corrigir e salvar como gabarito.json. Rodadas seguintes medem contra ele.
// 4) Só medir uma rodada já feita contra o gabarito (sem custo):
//      node scripts/avaliar-contagem-particulas.js --dir /pasta --medir leituras-<rotulo>.json
import fs from 'node:fs/promises';
import path from 'node:path';

import { definirOrcamentoContagem, lerTicketsDaFoto, modeloDaLeitura } from '../src/lib/particle-counts/leitura-openai.js';
import { checkTicket, normalizeTicket, selectInitialFinal } from '../../shared/modules/particle-count.js';

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const dir = arg('dir');
if (!dir) {
  console.error('Informe --dir <pasta da avaliação> (fora do repositório).');
  process.exit(1);
}
if (path.resolve(dir).startsWith(path.resolve(new URL('../../', import.meta.url).pathname))) {
  console.error('A pasta da avaliação não pode ficar dentro do repositório: as fotos são de produção.');
  process.exit(1);
}

const readJson = async file => JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'));
const writeJson = (file, data) => fs.writeFile(path.join(dir, file), `${JSON.stringify(data, null, 1)}\n`);

async function preparar(jsonl) {
  await fs.mkdir(path.join(dir, 'fotos'), { recursive: true });
  const servicos = [];
  for (const line of (await fs.readFile(jsonl, 'utf8')).split('\n')) {
    const body = line.startsWith('@@JSON') ? line.slice(6) : line;
    if (!body.trim()) continue;
    const item = JSON.parse(body);
    const fotos = [];
    for (const [index, foto] of item.fotos.entries()) {
      const arquivo = `${item.chave}_${index}.jpg`;
      await fs.writeFile(path.join(dir, 'fotos', arquivo), Buffer.from(foto.base64, 'base64'));
      fotos.push({ arquivo, dia: foto.dia });
    }
    servicos.push({ ...item, fotos });
  }
  await writeJson('servicos.json', servicos);
  console.log(`${servicos.length} serviços, ${servicos.reduce((sum, item) => sum + item.fotos.length, 0)} fotos em ${dir}`);
}

async function emLotes(itens, concorrencia, fn) {
  const resultados = new Array(itens.length);
  let proximo = 0;
  await Promise.all(Array.from({ length: concorrencia }, async () => {
    while (proximo < itens.length) {
      const atual = proximo++;
      resultados[atual] = await fn(itens[atual], atual);
    }
  }));
  return resultados;
}

async function ler() {
  if (!process.argv.includes('--confirmar')) {
    console.error('Este passo chama a API real (gera custo). Rode com --confirmar.');
    process.exit(1);
  }
  definirOrcamentoContagem({ reservar: async () => {}, registrar: async () => {} });
  const servicos = await readJson('servicos.json');
  const limite = Number(arg('limite', 0)) || Infinity;
  const fotos = servicos.flatMap(servico => servico.fotos.map(foto => ({ ...foto, chave: servico.chave }))).slice(0, limite);
  const modelo = arg('modelo') || modeloDaLeitura();
  const esforco = arg('esforco') || undefined;
  const formato = arg('formato', 'json_schema');
  const rotulo = arg('rotulo') || `${modelo}-${esforco || 'padrao'}-${formato}`.replace(/[^\w.-]/g, '_');
  console.log(`Lendo ${fotos.length} fotos com ${modelo} (esforço ${esforco || 'padrão'}, ${formato})…`);
  let feitas = 0;
  const leituras = await emLotes(fotos, Number(arg('concorrencia', 4)), async foto => {
    const bytes = await fs.readFile(path.join(dir, 'fotos', foto.arquivo));
    const inicio = Date.now();
    try {
      const resultado = await lerTicketsDaFoto(bytes, { openai: undefined, modelo, esforco, formato });
      return { arquivo: foto.arquivo, ms: Date.now() - inicio, ...resultado };
    } catch (error) {
      return { arquivo: foto.arquivo, ms: Date.now() - inicio, erro: error.codigo || error.message };
    } finally {
      if (++feitas % 10 === 0) console.log(`  ${feitas}/${fotos.length}`);
    }
  });
  const arquivo = `leituras-${rotulo}.json`;
  await writeJson(arquivo, { modelo, esforco, formato, data: new Date().toISOString(), leituras });
  console.log(`Leituras gravadas em ${path.join(dir, arquivo)}`);
  await medir(arquivo);
}

// Gabarito: { fotos: { [arquivo]: { tickets: [ticket bruto conferido] } } } — tickets no formato que a IA devolve.
async function gerarGabarito(arquivo) {
  const { leituras } = await readJson(arquivo);
  const fotos = {};
  for (const leitura of leituras) {
    fotos[leitura.arquivo] = {
      conferido: false,
      tickets: (leitura.tickets || []).map(ticket => ({
        confirmadoNaLeitura: ticket.checks?.confirmed === true,
        instrument: ticket.instrument, serialNumber: ticket.serialNumber, testNumber: ticket.testNumber, testId: ticket.testId,
        date: ticket.raw?.date ?? null, time: ticket.raw?.time ?? null, standard: ticket.raw?.standard ?? null,
        result: ticket.raw?.result ?? ticket.result, moisture: ticket.moisture,
        rows: ticket.rows.map(row => ({
          size: row.size,
          count: row.count == null ? null : `${row.count}${row.countEstimated ? 'e' : ''}`,
          code: row.code == null ? null : `${row.code}${row.codeEstimated && row.code !== '--' ? 'e' : ''}`
        }))
      })),
      ...(leitura.erro ? { erroNaLeitura: leitura.erro } : {})
    };
  }
  await writeJson('gabarito-rascunho.json', { fotos });
  console.log(`Rascunho em ${path.join(dir, 'gabarito-rascunho.json')}. Confira contra as fotos e salve como gabarito.json.`);
}

const camposDoTicket = ticket => ({
  testNumber: ticket.testNumber, date: ticket.date, time: ticket.time, standard: ticket.standard, result: ticket.result,
  rows: ticket.rows.map(row => [row.size, row.count, row.countEstimated, row.code, row.codeEstimated].join(':')).join('|')
});

function iguais(a, b) {
  return JSON.stringify(camposDoTicket(a)) === JSON.stringify(camposDoTicket(b));
}

const essencial = ticket => JSON.stringify({ result: ticket.result, standard: ticket.standard, rows: camposDoTicket(ticket).rows });

function percentil(valores, p) {
  if (!valores.length) return null;
  const ordenados = [...valores].sort((a, b) => a - b);
  return ordenados[Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1)];
}

const pct = (parte, todo) => (todo ? `${((100 * parte) / todo).toFixed(1)}%` : '—');

async function medir(arquivo) {
  const { leituras, modelo, esforco, formato } = await readJson(arquivo);
  const tempos = leituras.filter(item => !item.erro).map(item => item.ms);
  const tokens = leituras.filter(item => item.inputTokens != null).map(item => item.inputTokens + item.outputTokens);
  console.log(`\n== ${arquivo} (${modelo}, esforço ${esforco || 'padrão'}, ${formato})`);
  console.log(`Fotos: ${leituras.length}; falhas: ${leituras.filter(item => item.erro).length}; tempo p50 ${percentil(tempos, 50)} ms, p90 ${percentil(tempos, 90)} ms; tokens médios ${tokens.length ? Math.round(tokens.reduce((a, b) => a + b, 0) / tokens.length) : '—'}`);
  const lidos = leituras.flatMap(item => item.tickets || []);
  console.log(`Tickets lidos: ${lidos.length}; confirmados pela conferência: ${lidos.filter(ticket => checkTicket(ticket).confirmed).length} (${pct(lidos.filter(ticket => checkTicket(ticket).confirmed).length, lidos.length)})`);

  let gabarito;
  try { gabarito = await readJson('gabarito.json'); } catch { console.log('Sem gabarito.json: só métricas de leitura.'); return; }
  const porArquivo = new Map(leituras.map(item => [item.arquivo, item]));
  let fotosCertas = 0; let ticketsGabarito = 0; let ticketsCertos = 0; let confirmadosCertos = 0; let confirmadosErrados = 0;
  const erros = [];
  for (const [arquivoFoto, esperado] of Object.entries(gabarito.fotos)) {
    const leitura = porArquivo.get(arquivoFoto);
    if (!leitura) continue;
    const esperados = esperado.tickets.map((ticket, index) => normalizeTicket(ticket, index));
    const lidosFoto = leitura.tickets || [];
    if ((esperados.length > 0) === (lidosFoto.length > 0)) fotosCertas++;
    else erros.push(`${arquivoFoto}: ticket na foto? esperado ${esperados.length > 0}, lido ${lidosFoto.length > 0}`);
    for (const alvo of esperados) {
      ticketsGabarito++;
      const lido = lidosFoto.find(ticket => (alvo.testNumber && ticket.testNumber === alvo.testNumber) || ticket.index === alvo.index);
      if (!lido) { erros.push(`${arquivoFoto}: ticket ${alvo.testNumber || alvo.index} não lido`); continue; }
      const certo = iguais(lido, alvo);
      const confirmado = checkTicket(lido).confirmed;
      if (certo) ticketsCertos++;
      if (confirmado && certo) confirmadosCertos++;
      if (confirmado && essencial(lido) !== essencial(alvo)) {
        confirmadosErrados++;
        erros.push(`${arquivoFoto}: CONFIRMADO COM ERRO (ticket ${alvo.testNumber || alvo.index})`);
      } else if (!certo) {
        const diff = Object.entries(camposDoTicket(alvo)).filter(([campo, valor]) => camposDoTicket(lido)[campo] !== valor).map(([campo]) => campo);
        erros.push(`${arquivoFoto}: ticket ${alvo.testNumber || alvo.index} difere em ${diff.join(', ')}${confirmado ? '' : ' (não confirmado)'}`);
      }
    }
  }

  // Inicial e final por serviço: a escolha sobre as leituras contra a escolha sobre o gabarito.
  const servicos = await readJson('servicos.json');
  let servicosComGabarito = 0; let escolhasCertas = 0;
  for (const servico of servicos) {
    const arquivos = servico.fotos.map(foto => foto.arquivo).filter(nome => gabarito.fotos[nome]);
    if (!arquivos.length) continue;
    const opcoes = { serviceStartDate: servico.inicio, reportDate: servico.fim, counterSerial: servico.contador?.serial || null };
    const verdade = selectInitialFinal(arquivos.flatMap(nome => gabarito.fotos[nome].tickets.map((ticket, index) => ({ storagePath: nome, ticket: normalizeTicket(ticket, index) }))), opcoes);
    if (!verdade.initial) continue;
    servicosComGabarito++;
    const lido = selectInitialFinal(arquivos.flatMap(nome => (porArquivo.get(nome)?.tickets || []).map(ticket => ({ storagePath: nome, ticket }))), opcoes);
    const chave = escolha => (escolha ? `${escolha.ticket.testNumber}|${escolha.ticket.result}` : '');
    if (chave(lido.initial) === chave(verdade.initial) && chave(lido.final) === chave(verdade.final)) escolhasCertas++;
    else erros.push(`serviço ${servico.chave}: inicial/final lidos ${chave(lido.initial)} → ${chave(lido.final)}; esperado ${chave(verdade.initial)} → ${chave(verdade.final)}`);
  }

  console.log(`Fotos classificadas certo (ticket × não ticket): ${fotosCertas}/${Object.keys(gabarito.fotos).length}`);
  console.log(`SC-001 tickets lidos inteiros e confirmados: ${confirmadosCertos}/${ticketsGabarito} (${pct(confirmadosCertos, ticketsGabarito)}); inteiros (com ou sem conferência): ${ticketsCertos}`);
  console.log(`SC-002 confirmados com erro em contagem/código/resultado: ${confirmadosErrados} (${pct(confirmadosErrados, confirmadosCertos + confirmadosErrados)})`);
  console.log(`SC-003 inicial/final certos: ${escolhasCertas}/${servicosComGabarito} (${pct(escolhasCertas, servicosComGabarito)})`);
  console.log(`SC-004 p90: ${percentil(tempos, 90)} ms`);
  if (erros.length) console.log(`\nDivergências (${erros.length}):\n${erros.map(item => `- ${item}`).join('\n')}`);
}

if (arg('preparar')) await preparar(arg('preparar'));
else if (arg('gerar-gabarito')) await gerarGabarito(arg('gerar-gabarito'));
else if (arg('medir')) await medir(arg('medir'));
else await ler();
