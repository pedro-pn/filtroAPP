// Avalia a identificação de pausas (standby) com a API REAL da OpenAI em anotações de teste.
// Gera custo (pequeno: uma chamada por caso; o dobro com --comparar). Só roda com --confirmar.
// Uso: npm run openai:avaliar-standby -- --confirmar [--comparar]
//   --comparar: roda cada caso também com o json_schema estrito, para comparar acertos e tempo de resposta.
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
  // Frases que só detalham a mesma parada devem vir como continuação (sem tempo próprio), sem travar o total.
  { texto: '*Às 14h10 houve queda de energia na planta, com restabelecimento às 15h40;\n'
    + '*Foi identificado vazamento de vapor na contenção do tanque;\n'
    + '*As atividades foram paralisadas preventivamente para preservar a segurança dos colaboradores;\n'
    + '*A equipe permaneceu aguardando a normalização da condição para retomar os serviços.',
  esperado: [['14:10', '15:40']], responsabilidade: 'cliente' },
  { texto: 'Almoço das 12h às 13h. DDS às 07h com o tema trabalho em altura.', esperado: [] },
  { texto: 'Não houve paradas no turno; filtragem do sistema 52300 executada normalmente.', esperado: [] },
  { texto: 'Aguardando tempo de cura da resina por 2 horas antes do teste.', esperado: [] },
  { texto: 'Ontem a equipe ficou parada por 2 horas aguardando material.', esperado: [] }
];

function confere(todas, esperado) {
  // Continuações não contam tempo; o esperado lista só as pausas que somam.
  const pausas = todas.filter(p => !p.continuacao);
  if (todas.some(p => p.tempoIncerto)) return false;
  if (pausas.length !== esperado.length) return false;
  return esperado.every((item, i) => {
    const p = pausas[i];
    if (Array.isArray(item)) return p.inicio === item[0] && p.fim === item[1] && !p.tempoIncerto;
    if (item.duracao) return p.duracaoMinutos === item.duracao && !p.tempoIncerto;
    return p.diaInteiro === true;
  });
}

const formatos = process.argv.includes('--comparar') ? ['json_object', 'json_schema'] : ['json_object'];
const resumo = Object.fromEntries(formatos.map(formato => [formato, { acertos: 0, erros: 0, tempos: [] }]));
console.log(`Modelo: ${env.openaiModel} · esforço: ${env.openaiReasoningEffort} · formatos: ${formatos.join(', ')}\n`);
for (const [i, caso] of casos.entries()) {
  console.log(`=== Caso ${i + 1} ===`);
  console.log(caso.texto);
  for (const formato of formatos) {
    const inicio = Date.now();
    let pausas;
    try {
      ({ pausas } = await analisarStandby({
        fontes: [{ indice: 0, nome: 'Atividades do dia', texto: caso.texto }],
        jornada: { diurna, noturna: caso.noturno ? noturna : null }
      }, { usuarioId: 'avaliacao', formato }));
    } catch (error) {
      // Um erro não interrompe a avaliação: mostra o motivo (inclusive o da API) e segue para o próximo caso.
      const causa = error.cause ? ` · API: ${error.cause.status ?? ''} ${error.cause.code ?? ''} ${error.cause.message ?? ''}` : '';
      resumo[formato].tempos.push(Date.now() - inicio);
      resumo[formato].erros += 1;
      console.log(`  [${formato}] ERRO ${error.codigo || ''}: ${error.message}${causa}`);
      continue;
    }
    const ms = Date.now() - inicio;
    const tempoOk = confere(pausas, caso.esperado);
    const causaOk = !caso.responsabilidade || pausas.filter(p => !p.continuacao).every(p => p.responsabilidade === caso.responsabilidade);
    resumo[formato].tempos.push(ms);
    if (tempoOk && causaOk) resumo[formato].acertos += 1;
    console.log(`  [${formato}] ${tempoOk && causaOk ? 'OK' : 'DIVERGENTE'} (${ms} ms)`);
    console.log(pausas.length
      ? pausas.map(p => `    • ${p.continuacao ? 'continuação' : p.inicio ? `${p.inicio}–${p.fim}` : p.duracaoMinutos ? `${p.duracaoMinutos} min` : p.diaInteiro ? 'dia inteiro' : 'sem tempo'}`
        + `${p.tempoIncerto ? ' (incerto)' : ''} · ${p.responsabilidade} · "${p.trecho}"`).join('\n')
      : '    • nenhuma pausa');
  }
  console.log('');
}
function mediana(valores) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 ? ordenados[meio] : Math.round((ordenados[meio - 1] + ordenados[meio]) / 2);
}
for (const formato of formatos) {
  const { acertos, erros, tempos } = resumo[formato];
  console.log(`${formato}: ${acertos}/${casos.length} casos conferem${erros ? ` · ${erros} com erro` : ''} · tempo mediano ${mediana(tempos)} ms · máximo ${Math.max(...tempos)} ms`);
}
process.exit(formatos.every(formato => resumo[formato].acertos === casos.length) ? 0 : 1);
