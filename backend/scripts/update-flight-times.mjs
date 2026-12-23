// Refaz a tabela de duração dos voos domésticos do simulador de transporte (feature 044) com os dados abertos da ANAC.
// Os tempos mudam pouco: rode quando surgir rota nova. Uso: node scripts/update-flight-times.mjs (não toca no banco).
import { writeFile } from 'node:fs/promises';

const BASE = 'https://siros.anac.gov.br/siros/registros';
const OUTPUT = new URL('../src/lib/efetivo/transport-simulation/flight-times.json', import.meta.url);

async function download(path) {
  const response = await fetch(`${BASE}/${path}`, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`A ANAC respondeu ${response.status} para ${path}.`);
  return (await response.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
}

function table(lines) {
  const columns = lines[0].split(';');
  return lines.slice(1).map(line => {
    const values = line.split(';');
    return Object.fromEntries(columns.map((name, index) => [name, values[index] ?? '']));
  });
}

function clock(value) {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

const airports = new Map(table(await download('aerodromo/aerodromos.csv'))
  .filter(row => row['PAÍS AERÓDROMO'] === 'BRASIL' && /^[A-Z]{3}$/.test(row['SIGLA IATA AERÓDROMO']))
  .map(row => [row['SIGLA ICAO AERÓDROMO'], row['SIGLA IATA AERÓDROMO']]));
// A primeira linha é um aviso: "Horários em UTC". Partida e chegada no mesmo fuso, a diferença já é a duração.
const flights = table((await download('registros/registros.csv')).slice(1))
  .filter(row => row['Natureza Operação'] === 'DOMÉSTICA' && row['Tipo Serviço'] === 'REGULAR DE PASSAGEIROS');

const durations = new Map();
for (const row of flights) {
  const from = airports.get(row['Cód. Origem']);
  const to = airports.get(row['Cód Destino']);
  const minutes = (clock(row['Horário Chegada']) - clock(row['Horário Partida']) + 1440) % 1440;
  if (!from || !to || from === to || !(minutes >= 15)) continue;
  durations.set(`${from}-${to}`, [...(durations.get(`${from}-${to}`) || []), minutes]);
}
// Resposta cortada ou com outro formato não pode apagar a tabela boa.
if (durations.size < 500) throw new Error(`Só ${durations.size} rotas lidas; a tabela não foi alterada. Confira o formato dos arquivos da ANAC.`);

const byOrigin = {};
for (const key of [...durations.keys()].sort()) {
  const [from, to] = key.split('-');
  (byOrigin[from] ||= {})[to] = median(durations.get(key));
}
const rows = Object.entries(byOrigin).map(([from, routes]) => `    ${JSON.stringify(from)}: ${JSON.stringify(routes)}`);
await writeFile(OUTPUT, `{
  "source": "ANAC, SIROS: voos regulares de passageiros registrados (${BASE}/registros/registros.csv)",
  "updatedAt": "${new Date().toISOString().slice(0, 10)}",
  "minutes": {\n${rows.join(',\n')}\n  }
}\n`);
console.log(`${durations.size} rotas entre ${Object.keys(byOrigin).length} aeroportos.`);
