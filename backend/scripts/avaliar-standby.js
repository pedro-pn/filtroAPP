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

// `esperado`: pausas que devem sair, na ordem ([inicio, fim], [inicio, 'fim_do_turno'], { duracao },
// { diaInteiro } ou { semTempo }); [] = nenhuma. `responsabilidade`: uma para todas ou uma lista, na ordem.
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
  { texto: 'Ontem a equipe ficou parada por 2 horas aguardando material.', esperado: [] },
  // Estrutura de um RDO real (horários e valores fictícios): retomadas não escritas, hipótese no meio do texto e a
  // segunda parada seguindo até o fim do turno.
  { noturno: true, texto: 'Limpeza manual em espaço confinado – Interior do tanque:\n\n'
    + '*Início das atividades às 20h40, com retirada de resíduos do interior do tanque;\n'
    + '*Às 21h15, a atividade foi paralisada devido à detecção de gás H₂S no interior do tanque. A equipe foi retirada da frente de trabalho para avaliação das condições de segurança;\n'
    + '*Às 23h05, o bombeiro compareceu ao local, realizou novas medições e efetuou a troca do aparelho de detecção. Foi orientado que, em caso de novo alarme, a atividade deverá ser imediatamente interrompida;\n'
    + '*Às 01h30, foi registrada a retirada aproximada de 0,5 m³ de resíduos, permanecendo a atividade em andamento;\n'
    + '*Às 03h20, a atividade foi paralisada devido à intensificação dos ventos, com descargas atmosféricas na região;\n'
    + '*Às 05h10, a atividade permaneceu suspensa devido à chuva intensa, sem segurança para a retomada.\n\n'
    + 'A continuidade dos serviços está condicionada à normalização das condições climáticas e à liberação de segurança.\n\n'
    + 'Ao final do turno, a atividade permaneceu suspensa, priorizando a segurança dos colaboradores.',
  esperado: [['21:15', '23:05'], ['03:20', 'fim_do_turno']], responsabilidade: 'cliente' },
  // Outra atividade durante a parada: ela não vai até o fim do turno.
  { texto: 'Às 13h a limpeza foi paralisada pela chuva. Às 14h30 a equipe iniciou a organização do almoxarifado, até o fim do turno.',
    esperado: [['13:00', '14:30']], responsabilidade: 'cliente' },
  { texto: 'Às 15h paramos por falta de frente de serviço.', esperado: [['15:00', 'fim_do_turno']], responsabilidade: 'cliente' },
  { texto: 'Às 08h30 a nossa bomba de flushing travou e o serviço parou. Às 09h40 a bomba foi substituída. Das 14h às 15h30 aguardamos a PT.',
    esperado: [['08:30', '09:40'], ['14:00', '15:30']], responsabilidade: ['nossa_conta', 'cliente'] },
  { texto: 'Parados das 10h às 11h após acidente com um colaborador da nossa equipe.', esperado: [['10:00', '11:00']], responsabilidade: 'nossa_conta' },
  { texto: 'Equipe parada por cerca de 2 horas aguardando guindaste.', esperado: [{ duracao: 120 }], responsabilidade: 'cliente' },
  // Só a duração, ou nem isso: nenhum horário pode ser inventado, nem o da entrada do turno.
  { texto: 'Chegada às 07h e DDS às 07h15. A equipe ficou parada por 40 minutos aguardando o guindaste.', esperado: [{ duracao: 40 }], responsabilidade: 'cliente' },
  { texto: 'A equipe ficou parada aguardando liberação da área.', esperado: [{ semTempo: true }], responsabilidade: 'cliente' },
  { texto: 'Às 14h paramos por 2 horas aguardando a PT.', esperado: [['14:00', '16:00']], responsabilidade: 'cliente' }
];

function confere(todas, esperado) {
  // Continuações não contam tempo; o esperado lista só as pausas que somam.
  const pausas = todas.filter(p => !p.continuacao);
  if (pausas.length !== esperado.length) return false;
  return esperado.every((item, i) => {
    const p = pausas[i];
    if (Array.isArray(item)) return p.inicio === item[0] && (item[1] === 'fim_do_turno' ? p.fimOrigem === item[1] : p.fim === item[1]);
    if (item.duracao) return p.duracaoMinutos === item.duracao;
    if (item.semTempo) return !p.inicio && !p.fim && !p.duracaoMinutos && !p.diaInteiro;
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
    const causaOk = !caso.responsabilidade || pausas.filter(p => !p.continuacao)
      .every((p, i) => p.responsabilidade === (Array.isArray(caso.responsabilidade) ? caso.responsabilidade[i] : caso.responsabilidade));
    resumo[formato].tempos.push(ms);
    if (tempoOk && causaOk) resumo[formato].acertos += 1;
    console.log(`  [${formato}] ${tempoOk && causaOk ? 'OK' : 'DIVERGENTE'} (${ms} ms)`);
    console.log(pausas.length
      ? pausas.map(p => `    • ${p.continuacao ? 'continuação' : p.inicio ? `${p.inicio}–${p.fim ?? (p.fimOrigem || '?')}` : p.duracaoMinutos ? `${p.duracaoMinutos} min` : p.diaInteiro ? 'dia inteiro' : 'sem tempo'}`
        + `${p.tempoIncerto ? ' (aproximado)' : p.fimOrigem === 'deduzido' ? ' (fim deduzido)' : ''} · ${p.responsabilidade} · "${p.trecho}"`).join('\n')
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
