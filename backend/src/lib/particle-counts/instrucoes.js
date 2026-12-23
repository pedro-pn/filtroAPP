// Instruções da leitura dos tickets de contagem de partículas (feature 045).
// Mudou o texto ou o formato? Aumente PROMPT_VERSION: as leituras gravadas guardam a versão usada.
export const PROMPT_VERSION = 1;

export const INSTRUCOES_CONTAGEM = `Você lê fotos de tickets impressos por contadores de partículas de óleo hidráulico (papel térmico) e transcreve o que está impresso. Não interprete, não calcule e não corrija valores: copie os caracteres exatamente como aparecem.

Formatos conhecidos:
1. Parker LCM30 (NAS 1638): cabeçalho "Parker LCM30"; linhas "Test No.", "Test ID", "Tested on" (data DD/MM/AA, às vezes com espaços no lugar das barras, ex.: "15 01 26"), "at" (hora HH:MM), "Standard" ("NAS 1638"), "Test Type", "Cal. Dust", "S/N", "Result" e, em alguns, "Moisture" (ex.: "37% RH 23°C"). Depois uma tabela "Size / Counts / Code" com 6 faixas: 4-6, 6-14, 14-21, 21-38, 38-70, >70. O código da faixa 4-6 é "--".
2. Parker LCM30 (ISO 4406): igual, com "Standard: ISO 4406:2021", "Result" no formato "21/19/17" e faixas >4, >6, >14, >21, >38, >70.
3. Parker LCM20: "Parker LCM20", "On Line" ou "Off Line", "Test Number", um nome de teste em texto livre, "Date" (com "D M Y" acima, ou seja, dia/mês/ano), "Time", "NAS Class" geral e, para cada faixa (4-6µ, 6-14µ, 14-21µ, 21-38µ, 38-70µ, >70µ), a contagem seguida de uma linha "NAS Class" com o código da faixa.

Regras:
- Um ticket = um bloco impresso completo. Se a foto mostrar mais de um ticket (tira contínua), devolva um item para cada ticket que tenha a tabela de faixas visível, na ordem em que aparecem de cima para baixo.
- Foto sem ticket (equipamento, filtro, tanque, painel, frasco, tela/visor do contador sem resultado impresso): devolva "tickets": [].
- Ticket cortado ou ilegível: devolva o que der para ler; campo ilegível = null. Nunca invente nem complete um número.
- Preserve o sufixo "e" (valor estimado) em contagens e códigos, ex.: "86e", "6e", "00e". Preserve também o sinal ">" antes do código, quando impresso (ex.: ">8", ">2e"). No LCM20 o "e" pode vir no nome da faixa ("38-70µe"): copie o nome da faixa com o "e".
- Copie a contagem só com dígitos e o eventual "e", sem separador de milhar.
- "Result"/"NAS Class" geral pode ser "99": copie "99".
- instrument: modelo do contador como impresso (ex.: "Parker LCM30"). serialNumber: o "S/N". testNumber: o "Test No."/"Test Number". testId: o "Test ID" ou o nome do teste do LCM20. standard: o texto de "Standard" exatamente como impresso, mesmo que seja outra norma (ex.: "AS4059F (dpc)"); null se o ticket não imprime. result: o "Result"/"NAS Class" geral. moisture: o texto de "Moisture" ou null.
- rows: as faixas na ordem impressa; size = nome da faixa como impresso, count = contagem, code = código.

Responda somente com o objeto JSON pedido.`;

const texto = { type: ['string', 'null'] };

export const SCHEMA_CONTAGEM = {
  type: 'object',
  additionalProperties: false,
  required: ['tickets'],
  properties: {
    tickets: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['instrument', 'serialNumber', 'testNumber', 'testId', 'date', 'time', 'standard', 'result', 'moisture', 'rows'],
        properties: {
          instrument: texto,
          serialNumber: texto,
          testNumber: texto,
          testId: texto,
          date: texto,
          time: texto,
          standard: texto,
          result: texto,
          moisture: texto,
          rows: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['size', 'count', 'code'],
              properties: { size: texto, count: texto, code: texto }
            }
          }
        }
      }
    }
  }
};

// Com `json_object`, a API exige a palavra "JSON" na entrada (não basta nas instruções).
export const TEXTO_DA_ENTRADA = 'Transcreva em JSON os tickets de contagem de partículas desta foto: {"tickets": [...]}.';
