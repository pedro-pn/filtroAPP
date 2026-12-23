import { createHash } from 'node:crypto';

import OpenAI from 'openai';
import { z } from 'zod';

import env from '../../config/env.js';
import { recordOpenAiTokens, reserveOpenAiCall } from '../abuse/openai-budget.js';
import { checkTicket, normalizeTicket } from '../../../../shared/modules/particle-count.js';
import { INSTRUCOES_CONTAGEM, PROMPT_VERSION, SCHEMA_CONTAGEM, TEXTO_DA_ENTRADA } from './instrucoes.js';

// Leitura dos tickets de contagem de partículas com a OpenAI (feature 045). A foto vai como imagem, a resposta volta
// como texto bruto em JSON e a normalização/conferência é feita aqui, sem IA (shared/modules/particle-count.js).

const MAX_TOKENS_SAIDA = 6000;
const MAX_TICKETS = 4;
export const FORMATOS_CONTAGEM = ['json_schema', 'json_object'];

let clientePadrao = null;
let orcamento = { reservar: reserveOpenAiCall, registrar: recordOpenAiTokens };

/** Troca o controle de orçamento (testes e avaliação usam um falso, sem banco). */
export function definirOrcamentoContagem(impl) {
  orcamento = impl;
}

export function leituraContagemConfigurada() {
  return Boolean(env.openaiApiKey);
}

export function modeloDaLeitura() {
  return env.openaiOcrModel || 'gpt-6.2-sol';
}

function cliente() {
  if (!clientePadrao) {
    clientePadrao = new OpenAI({ apiKey: env.openaiApiKey, timeout: env.openaiTimeoutMs, maxRetries: 1 });
  }
  return clientePadrao;
}

function erro(status, message, codigo) {
  return Object.assign(new Error(message), { status, codigo });
}

function hash(texto) {
  return createHash('sha256').update(texto).digest('hex');
}

const MENSAGENS_ORCAMENTO = {
  ORCAMENTO_MENSAL: 'O limite mensal de uso da IA foi atingido. Preencha NAS/ISO à mão e avise o administrador.',
  ORCAMENTO_DIARIO: 'O limite diário de uso da IA foi atingido. Preencha NAS/ISO à mão hoje.',
  LIMITE_DIARIO: 'Você atingiu o limite diário de leituras de contagem. Preencha NAS/ISO à mão.'
};

/** Converte falhas do SDK e dos limites em respostas padronizadas, sem detalhe interno. */
export function traduzirErroContagem(error) {
  if (error?.status && error?.codigo) {
    const mensagem = MENSAGENS_ORCAMENTO[error.codigo];
    return mensagem ? erro(error.status, mensagem, error.codigo) : error;
  }
  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    return erro(504, 'A leitura da foto demorou demais. Tente ler de novo.', 'TIMEOUT');
  }
  if (error instanceof OpenAI.RateLimitError) {
    return erro(503, 'A IA está sobrecarregada agora. Tente ler de novo em alguns minutos.', 'LIMITE_OPENAI');
  }
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return erro(503, 'A leitura automática não está configurada corretamente. Preencha à mão e avise o administrador.', 'CONFIGURACAO');
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return erro(503, 'Não foi possível conectar à IA. Tente ler de novo.', 'CONEXAO');
  }
  return erro(502, 'Não foi possível ler esta foto agora. Tente de novo ou preencha à mão.', 'FALHA_OPENAI');
}

// A IA devolve texto; com json_object, número pode vir como número.
const textoOuNulo = z.preprocess(
  value => (typeof value === 'number' ? String(value) : value),
  z.string().max(200).nullable().optional()
).transform(value => value ?? null);

const respostaSchema = z.object({
  tickets: z.array(z.object({
    instrument: textoOuNulo,
    serialNumber: textoOuNulo,
    testNumber: textoOuNulo,
    testId: textoOuNulo,
    date: textoOuNulo,
    time: textoOuNulo,
    standard: textoOuNulo,
    result: textoOuNulo,
    moisture: textoOuNulo,
    rows: z.array(z.object({ size: textoOuNulo, count: textoOuNulo, code: textoOuNulo })).max(12)
  })).max(10)
});

function formatoDaResposta(formato) {
  return formato === 'json_object'
    ? { type: 'json_object' }
    : { type: 'json_schema', name: 'tickets_contagem_particulas', strict: true, schema: SCHEMA_CONTAGEM };
}

function tokensDaResposta(response) {
  const u = response?.usage || {};
  return (Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0);
}

function registrarUso(response, inicio, extra) {
  // Só métricas: nunca a foto nem o texto lido.
  const u = response?.usage || {};
  console.info(JSON.stringify({
    evento: 'contagem_lida',
    modelo: response?.model,
    status: response?.status,
    tokensEntrada: u.input_tokens ?? null,
    tokensSaida: u.output_tokens ?? null,
    tokensRaciocinio: u.output_tokens_details?.reasoning_tokens ?? null,
    ms: Date.now() - inicio,
    ...extra
  }));
}

/** Normaliza a resposta da IA: tickets sem faixas legíveis não contam. */
export function ticketsDaResposta(dados) {
  const parsed = respostaSchema.safeParse(dados);
  if (!parsed.success) throw erro(502, 'Não foi possível ler esta foto agora. Tente de novo ou preencha à mão.', 'FALHA_OPENAI');
  return parsed.data.tickets
    .map((raw, index) => normalizeTicket(raw, index))
    .filter(ticket => ticket.rows.some(row => row.count != null))
    .slice(0, MAX_TICKETS)
    .map((ticket, index) => ({ ...ticket, index, checks: checkTicket(ticket) }));
}

/**
 * Lê os tickets de uma foto (JPEG/PNG já gravado pelo upload do RDO).
 * @returns {Promise<{ outcome: 'TICKETS'|'NOT_TICKET', tickets: object[], model: string, promptVersion: number,
 *   durationMs: number, inputTokens: number|null, outputTokens: number|null }>}
 */
export async function lerTicketsDaFoto(bytes, { mimeType = 'image/jpeg', usuarioId, openai, modelo, esforco, formato = 'json_schema' } = {}) {
  if (!leituraContagemConfigurada() && !openai) {
    throw erro(503, 'A leitura automática das contagens não está habilitada neste servidor.', 'DESABILITADA');
  }
  if (!FORMATOS_CONTAGEM.includes(formato)) throw erro(400, 'Formato de resposta inválido.', 'INVALIDA');
  const modeloUsado = modelo || modeloDaLeitura();
  try {
    // Limite diário próprio por usuário (não consome as adequações) e tetos globais de tokens.
    await orcamento.reservar({ userId: usuarioId ? `contagem:${usuarioId}` : undefined });
    const inicio = Date.now();
    const response = await (openai || cliente()).responses.create({
      model: modeloUsado,
      instructions: INSTRUCOES_CONTAGEM,
      input: [{
        role: 'user',
        content: [
          { type: 'input_text', text: TEXTO_DA_ENTRADA },
          { type: 'input_image', image_url: `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`, detail: 'high' }
        ]
      }],
      reasoning: { effort: esforco || env.openaiOcrReasoningEffort },
      text: { format: formatoDaResposta(formato) },
      max_output_tokens: MAX_TOKENS_SAIDA,
      store: false,
      ...(usuarioId ? { safety_identifier: hash(`filtrovali:${usuarioId}`).slice(0, 32) } : {})
    });
    await orcamento.registrar({ tokens: tokensDaResposta(response) });
    const durationMs = Date.now() - inicio;
    if (response.status === 'incomplete') {
      registrarUso(response, inicio, { tickets: null });
      throw erro(502, 'A leitura da foto veio incompleta. Tente ler de novo.', 'INCOMPLETA');
    }
    let dados;
    try {
      dados = JSON.parse(String(response.output_text || ''));
    } catch {
      registrarUso(response, inicio, { tickets: null });
      throw erro(502, 'Não foi possível ler esta foto agora. Tente de novo ou preencha à mão.', 'FALHA_OPENAI');
    }
    const tickets = ticketsDaResposta(dados);
    registrarUso(response, inicio, { tickets: tickets.length, confirmados: tickets.filter(ticket => ticket.checks.confirmed).length });
    return {
      outcome: tickets.length ? 'TICKETS' : 'NOT_TICKET',
      tickets,
      model: response.model || modeloUsado,
      promptVersion: PROMPT_VERSION,
      durationMs,
      inputTokens: response.usage?.input_tokens ?? null,
      outputTokens: response.usage?.output_tokens ?? null
    };
  } catch (error) {
    const traduzido = traduzirErroContagem(error);
    if (traduzido !== error || !error?.codigo) {
      console.warn(JSON.stringify({ evento: 'contagem_falhou', codigo: traduzido.codigo, status: error?.status ?? null }));
    }
    throw traduzido;
  }
}
