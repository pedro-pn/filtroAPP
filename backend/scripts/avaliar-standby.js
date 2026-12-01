// Avalia a identificação de pausas (standby) com a API REAL da OpenAI em anotações de teste.
// Gera custo (pequeno: uma chamada por caso). Só roda com --confirmar.
// Uso: npm run openai:avaliar-standby -- --confirmar
import env from '../src/config/env.js';
import { analisarStandby } from '../src/lib/anotacoes/standby.js';

if (!process.argv.includes('--confirmar')) {
  console.error('Este script chama a API real (gera custo). Rode com --confirmar.');
  process.exit(1);
}

const diurna = { entrada: '07:00', saida: '17:00', intervalo: '01:00' };
const noturna = { entrada: '19:00', saida: '07:00', intervalo: '01:00' };

// `esperado`: pausas que devem sair, na ordem ([inicio, fim] ou { duracao } ou { diaInteiro }); [] = nenhuma.
const casos = [
  { texto: 'Houve uma queda de energia elétrica às 22h57, com restabelecimento às 02h05;', noturno: true,
    esperado: [['22:57', '02:05']], responsabilidade: 'cliente' },
  { texto: 'Equipe parada das 08h às 10h30 aguardando liberação da PT.', esperado: [['08:00', '10:30']], responsabilidade: 'cliente' },
  { texto: 'Paramos às 14h por chuva forte e retomamos às 15h30.', esperado: [['14:00', '15:30']], responsabilidade: 'cliente' },
  { texto: 'Às 09h40 houve queda de energia na planta. A energia retornou às 10h15 e o serviço foi retomado.',
    esperado: [['09:40', '10:15']], responsabilidade: 'cliente' },
  { texto: 'A bomba de flushing apresentou falha e ficamos parados por uma hora e meia até o reparo.',
    esperado: [{ duracao: 90 }], responsabilidade: 'nossa_conta' },
  { texto: 'Equipe parada o dia todo aguardando liberação da área pelo cliente.', esperado: [{ diaInteiro: true }], responsabilidade: 'cliente' },
  { texto: 'Almoço das 12h às 13h. DDS às 07h com o tema trabalho em altura.', esperado: [] },
  { texto: 'Não houve paradas no turno; filtragem do sistema 52300 executada normalmente.', esperado: [] },
  { texto: 'Aguardando tempo de cura da resina por 2 horas antes do teste.', esperado: [] },
  { texto: 'Ontem a equipe ficou parada por 2 horas aguardando material.', esperado: [] }
];

function confere(pausas, esperado) {
  if (pausas.length !== esperado.length) return false;
  return esperado.every((item, i) => {
    const p = pausas[i];
    if (Array.isArray(item)) return p.inicio === item[0] && p.fim === item[1] && !p.tempoIncerto;
    if (item.duracao) return p.duracaoMinutos === item.duracao && !p.tempoIncerto;
    return p.diaInteiro === true;
  });
}

console.log(`Modelo: ${env.openaiModel} · esforço: ${env.openaiReasoningEffort}\n`);
let acertos = 0;
for (const [i, caso] of casos.entries()) {
  const inicio = Date.now();
  const { pausas } = await analisarStandby({
    fontes: [{ indice: 0, nome: 'Atividades do dia', texto: caso.texto }],
    jornada: { diurna, noturna: caso.noturno ? noturna : null }
  }, { usuarioId: 'avaliacao' });
  const tempoOk = confere(pausas, caso.esperado);
  const causaOk = !caso.responsabilidade || pausas.every(p => p.responsabilidade === caso.responsabilidade);
  if (tempoOk && causaOk) acertos += 1;
  console.log(`=== Caso ${i + 1} ${tempoOk && causaOk ? 'OK' : 'DIVERGENTE'} (${Date.now() - inicio} ms) ===`);
  console.log(caso.texto);
  console.log(pausas.length
    ? pausas.map(p => `  • ${p.inicio ? `${p.inicio}–${p.fim}` : p.duracaoMinutos ? `${p.duracaoMinutos} min` : p.diaInteiro ? 'dia inteiro' : 'sem tempo'}`
      + `${p.tempoIncerto ? ' (incerto)' : ''} · ${p.responsabilidade} · "${p.trecho}"`).join('\n')
    : '  • nenhuma pausa');
  console.log('');
}
console.log(`${acertos}/${casos.length} casos conferem com o esperado.`);
process.exit(acertos === casos.length ? 0 : 1);
