# Contrato: localização no Precifica (`../comercialAPP`)

Este contrato é implantado **antes** do filtroAPP. Todas as mudanças são aditivas: os clientes
atuais continuam funcionando sem alteração.

## 1. Rota de integração para o filtroAPP

### POST `/api/integrations/filtroapp/localizacoes`

- **Router**: `createFiltroExportRouter` (`backend/src/comercial/filtro-export.js`).
- **Autenticação**: `requireFiltroExportToken`, com `Authorization: Bearer <FILTROAPP_API_TOKEN>`.
  No filtroAPP o mesmo segredo está em `COMERCIALAPP_SERVICE_TOKEN`.
- **Cabeçalho de resposta**: `Cache-Control: no-store`, já aplicado pelo router.
- **Validação**: Zod, `.strict()`.

```text
body {
  itens: [{ id: string (1..120), endereco: string (1..300) }]   // 0..25 itens
  incluirSede?: boolean                                          // padrão true
}

200 {
  sede: Localizacao | null,                 // null se a Sede não estiver configurada
  itens: [{ id, ...Localizacao }]           // mesma ordem do pedido
}

Localizacao = {
  latitude: number | null,
  longitude: number | null,
  placeId: string,
  enderecoEncontrado: string,
  confianca: 'exata' | 'parcial' | 'regiao' | 'nenhuma',
  locationType: string | null,
  motivo: string                            // vazio quando localizou; senão o aviso pt-BR
}

400 dados inválidos · 401 token inválido · 503 integração não configurada
```

**Regras**:

- Cada endereço passa por `localizarEndereco`, que consome a cota diária
  (`GOOGLE_MAPS_MAX_DIA`) e usa o cache por endereço normalizado.
- Cota esgotada, Maps desligado ou endereço não encontrado devolvem o item com
  `latitude/longitude = null`, `confianca = 'nenhuma'` e `motivo` preenchido. Nunca é erro HTTP.
- A Sede usa o `sedePlaceId` quando existir.

**Consumidor no filtroAPP**: `locateAddresses(items)` em
`backend/src/lib/projects/commercialapp-client.js`, com:

- `commercialAppConnection()`;
- `readLimitedCommercialResponse(response, 256 KiB)`;
- timeout de 15 s;
- erros mapeados para `COMERCIALAPP_*`, como nas outras chamadas.

## 2. Rotas do próprio Precifica (tela do orçamentista)

### GET `/api/comercial/distancia?endereco=…` (existente, aditiva)

Resposta atual: `{ km, enderecoEncontrado, confianca, aviso }`. Ganha o campo:

```text
local: { latitude, longitude, placeId, enderecoEncontrado, confianca, locationType } | null
```

### GET `/api/comercial/enderecos/localizar?endereco=…&placeId=…` (nova)

- Exige `requireEstimator`.
- Valida com Zod: endereço com 4..300 caracteres; `placeId` opcional, até 255.
- É chamada pela tela quando o orçamentista escolhe um endereço na lista de sugestões.

```text
200 Localizacao   (mesma forma da seção 1)
```

## 3. Destino do levantamento (payload do orçamento)

`LogisticsDestination` (em `shared/comercial/src/cost-model.browser.ts`) ganha o campo
opcional `geo`, descrito em [data-model.md](../data-model.md#logisticsdestinationgeo-opcional-payload-json-do-levantamento).

- `normalizeLogisticsDestination` preserva `geo` só quando é válido e
  `geo.resolvidoPara === address`.
- Payloads sem `geo` são normalizados exatamente como hoje, então os goldens ficam inalterados.
- Propostas finalizadas guardam o snapshot como está (sem retroatividade).
- O filtroAPP recebe o `geo` em `costBreakdown.logisticsDestinations[]`, pelas rotas atuais
  de proposta, sem mudança de versão de contrato.
- Consumidores que não conhecem o campo o ignoram.

## 4. Tela do levantamento

- **Ao calcular a distância** (`DistanciaDoDestino`): a resposta com `local` grava `geo` no
  destino.
- **Ao escolher um endereço na lista** (`EnderecoInput.onChange(endereco, placeId)` com
  `placeId`): a tela chama `enderecos/localizar` e grava `geo`.
- **Exibição**: abaixo do campo, "Localizado em: <enderecoEncontrado>", com a confiança e o
  link "ver no mapa" (`https://www.google.com/maps/search/?api=1&query=<lat>,<lng>`, nova aba,
  `rel="noopener noreferrer"`).
- **Confiança `parcial` ou `regiao`**: mantém o aviso já existente, que pede para conferir o
  endereço.
- **Texto do endereço alterado**: o `geo` deixa de valer. A normalização descarta, e a tela
  deixa de mostrar o local encontrado até um novo cálculo ou escolha.
