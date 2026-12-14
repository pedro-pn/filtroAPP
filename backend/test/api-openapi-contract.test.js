import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import YAML from 'yaml';
import Ajv from 'ajv';

import { API_OPERATIONS, publicApiOperations } from '../src/lib/api-credentials/catalog.js';
import { OPERATIONAL_DOWNLOADS } from '../src/lib/api-credentials/extended-operational-resources.js';
import { OPERATIONAL_RESOURCES } from '../src/lib/api-credentials/operational-resources.js';
import { createOperationalRouter } from '../src/routes/integrations/v1/operational.js';

const contractUrl = new URL('../../specs/015-api-token-playground/contracts/openapi.yaml', import.meta.url);

function operationEntries(contract) {
  const methods = new Set(['get', 'post', 'patch', 'put', 'delete']);
  return Object.entries(contract.paths).flatMap(([path, pathItem]) => Object.entries(pathItem)
    .filter(([method]) => methods.has(method))
    .map(([method, operation]) => ({ path, method, operation })));
}

function collectRefs(value, output = []) {
  if (Array.isArray(value)) value.forEach(item => collectRefs(item, output));
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === '$ref') output.push(item);
      else collectRefs(item, output);
    }
  }
  return output;
}

function resolveLocalRef(contract, ref) {
  assert.match(ref, /^#\//, `Referência externa não permitida: ${ref}`);
  return ref.slice(2).split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce((current, part) => current?.[part], contract);
}

test('OpenAPI parses without duplicate keys and all references resolve', async () => {
  const source = await readFile(contractUrl, 'utf8');
  const document = YAML.parseDocument(source, { uniqueKeys: true });
  assert.deepEqual(document.errors.map(error => error.message), []);
  const contract = document.toJS();
  const refs = collectRefs(contract);
  assert.ok(refs.length > 30);
  for (const ref of refs) assert.ok(resolveLocalRef(contract, ref), `Referência ausente: ${ref}`);
});

test('toda escrita documenta Prefer, confirmação simulada e erros com Preference-Applied', async () => {
  const contract = YAML.parse(await readFile(contractUrl, 'utf8'));
  for (const operation of API_OPERATIONS.filter(item => item.method === 'POST')) {
    const item = contract.paths[`/integracoes/v1${operation.path.replace(':id', '{id}')}`].post;
    assert.ok(item.parameters.some(parameter => (parameter.name || resolveLocalRef(contract, parameter.$ref).name) === 'Prefer'));
    const simulated = item.responses['200'];
    assert.ok(simulated.headers['Preference-Applied']);
    assert.match(JSON.stringify(simulated.content), /SimulatedWriteResult/);
    for (const [code, response] of Object.entries(item.responses).filter(([code]) => Number(code) >= 400)) {
      const resolved = response.$ref ? resolveLocalRef(contract, response.$ref) : response;
      assert.ok(resolved.headers['Preference-Applied'], `${operation.operationId}: ${code}`);
    }
  }
});

test('all administrative, quality and operational operations have unique IDs and concrete route handlers', async () => {
  const [source, adminRoutes, qualityRoutes] = await Promise.all([
    readFile(contractUrl, 'utf8'),
    readFile(new URL('../src/routes/resources/api-credentials.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/routes/integrations/v1/qualidade.js', import.meta.url), 'utf8')
  ]);
  const operations = operationEntries(YAML.parse(source));
  assert.equal(operations.length, 10 + API_OPERATIONS.length);
  assert.equal(new Set(operations.map(item => item.operation.operationId)).size, operations.length);

  const handlers = {
    listApiScopes: [adminRoutes, 'get', '/api-scopes'],
    listApiCredentials: [adminRoutes, 'get', '/api-credentials'],
    createApiCredential: [adminRoutes, 'post', '/api-credentials'],
    getApiCredential: [adminRoutes, 'get', '/api-credentials/:id'],
    reduceApiCredential: [adminRoutes, 'patch', '/api-credentials/:id'],
    rotateApiCredential: [adminRoutes, 'post', '/api-credentials/:id/rotate'],
    revokeApiCredential: [adminRoutes, 'post', '/api-credentials/:id/revoke'],
    listApiCredentialEvents: [adminRoutes, 'get', '/api-credentials/:id/events'],
    getApiCredentialUsage: [adminRoutes, 'get', '/api-credentials/:id/usage'],
    testApiCredentialOperation: [adminRoutes, 'post', '/api-credentials/:id/test'],
    qualityRecordsList: [qualityRoutes, 'get', '/registros'],
    qualityRecordCreate: [qualityRoutes, 'post', '/registros'],
    qualityRecordGet: [qualityRoutes, 'get', '/registros/:id'],
    qualityNaturesList: [qualityRoutes, 'get', '/naturezas'],
    qualityEvidenceDownload: [qualityRoutes, 'get', '/evidencias/:id/download']
  };
  for (const { operation } of operations) {
    const resource = [...OPERATIONAL_RESOURCES, ...OPERATIONAL_DOWNLOADS].find(item => item.openApiOperationId === operation.operationId);
    if (resource) {
      const route = createOperationalRouter().stack.find(layer => layer.route?.path === resource.path && layer.route?.methods.get)?.route;
      assert.equal(route?.methods.get, true, `Rota operacional ausente: ${resource.path}`);
      continue;
    }
    if (operation.operationId === 'listIntegrationConfirmedAllocations') {
      assert.equal(createOperationalRouter().stack.find(layer => layer.route?.path === '/efetivo/conferencia/alocacoes')?.route?.methods.get, true);
      continue;
    }
    if (['listIntegrationCrmPlanningLinks', 'getIntegrationCrmPlanningState'].includes(operation.operationId)) {
      const path = operation.operationId === 'listIntegrationCrmPlanningLinks' ? '/acompanhamento/oportunidades/vinculos' : '/acompanhamento/oportunidades/por-origem/prismaCRM/:externalId';
      assert.equal(createOperationalRouter().stack.find(layer => layer.route?.path === path)?.route?.methods.get, true);
      continue;
    }
    if (['getIntegrationEfetivoProjectStatus', 'getIntegrationJobRoleSalary', 'getIntegrationJobRoleHourlyReference', 'getIntegrationProjectMeasurement'].includes(operation.operationId)) {
      const path = operation.operationId === 'getIntegrationProjectMeasurement' ? '/efetivo/projetos/:id/medicao'
        : operation.operationId === 'getIntegrationJobRoleSalary' ? '/cargos/:id/salario'
        : operation.operationId === 'getIntegrationJobRoleHourlyReference' ? '/cargos/:id/referencia-hh' : '/efetivo/projetos/:id/status';
      const route = createOperationalRouter().stack.find(layer => layer.route?.path === path)?.route;
      assert.equal(route?.methods.get, true);
      continue;
    }
    if (['createIntegrationEfetivoProject', 'postIntegrationEfetivoCommercialFact', 'postIntegrationEfetivoCommercialStatus', 'postIntegrationEfetivoDocument', 'postIntegrationCrmOpportunity', 'createIntegrationUnloading'].includes(operation.operationId)) {
      const path = operationEntries(YAML.parse(source)).find(item => item.operation.operationId === operation.operationId).path.replace('/integracoes/v1', '');
      const route = createOperationalRouter().stack.find(layer => layer.route?.path === path.replace('{id}', ':id'))?.route;
      assert.equal(route?.methods.post, true, `Rota de escrita ausente: ${path}`);
      continue;
    }
    if (['receiveConectaRhEvent', 'getConectaRhReceipt'].includes(operation.operationId)) {
      const routes = await readFile(new URL('../src/routes/integrations/v1/conecta-rh.js', import.meta.url), 'utf8');
      assert.ok(routes.includes(operation.operationId === 'receiveConectaRhEvent' ? "integrationRoute('POST /eventos'" : "integrationRoute('GET /recebimentos/:id'"));
      continue;
    }
    const handler = handlers[operation.operationId];
    assert.ok(handler, `Handler não mapeado: ${operation.operationId}`);
    const [routeSource, method, path] = handler;
    // Rota declarada direto no router ou pelo registro de contratos (spec 042).
    const declared = routeSource.includes(`router.${method}('${path}'`) || routeSource.includes(`Route('${method.toUpperCase()} ${path}'`);
    assert.ok(declared, `Rota real ausente para ${operation.operationId}`);
  }
});

test('operational response allowlists, query parameters and scope guards match each OpenAPI contract', async () => {
  const contract = YAML.parse(await readFile(contractUrl, 'utf8'));
  for (const resource of OPERATIONAL_RESOURCES) {
    const operation = contract.paths[`/integracoes/v1${resource.path}`].get;
    assert.deepEqual(operation['x-required-scopes'], resource.requiredScopes);
    assert.deepEqual(operation.parameters.map(parameter => parameter.name || resolveLocalRef(contract, parameter.$ref).name).sort(), [...resource.queryParams].sort());
    const responseItem = operation.responses['200'].content['application/json'].schema.properties.items.items;
    const schema = responseItem.oneOf?.[0] || responseItem;
    if (resource.conditionalFields) {
      const expanded = responseItem.oneOf[1];
      assert.deepEqual(Object.keys(expanded.properties).sort(), [...Object.keys(resource.fields), ...Object.keys(resource.conditionalFields)].sort());
      assert.deepEqual(operation['x-scope-alternatives'], resource.scopeAlternatives);
    }
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(Object.keys(schema.properties).sort(), Object.keys(resource.fields).sort());
    assert.deepEqual([...schema.required].sort(), Object.keys(resource.fields).sort());
    for (const [field, fieldSchema] of Object.entries(resource.fieldSchemas || {})) {
      assert.deepEqual(schema.properties[field], fieldSchema, `${resource.model}.${field} nested contract`);
    }
    assert.deepEqual(operation['x-optional-scopes'] || [], resource.optionalScopes || []);
    for (const extra of Object.values(resource.scopedFields || {})) {
      const variants = responseItem.oneOf;
      assert.ok(variants.some(item => Object.keys(extra.fields).every(field => field in item.properties)));
      for (const item of variants.filter(item => Object.keys(extra.fields).every(field => field in item.properties))) {
        assert.deepEqual(Object.keys(item.properties).sort(), [...Object.keys(resource.fields),
          ...Object.keys(extra.fields), ...(item.properties.submittedAt ? Object.keys(resource.conditionalFields || {}) : [])].sort());
        assert.deepEqual([...item.required].sort(), Object.keys(item.properties).sort());
        for (const [field, definition] of Object.entries(extra.fieldSchemas || {})) assert.deepEqual(item.properties[field], definition);
      }
    }
  }
});

test('G1 documenta exemplos válidos de todas as formas de meta sem campos individuais', async () => {
  const contract = YAML.parse(await readFile(contractUrl, 'utf8'));
  const response = contract.paths['/integracoes/v1/acompanhamento/projetos/semanas'].get.responses['200'].content['application/json'];
  const validate = new Ajv({ strict: false, formats: { date: true, 'date-time': true } }).compile(response.schema.properties.items.items);
  assert.deepEqual(Object.keys(response.examples).sort(), ['pontosPercentuais','servicosE','servicosOU','cenario','diaProdutivoPendente','colaboradoresPorDia'].sort());
  for (const example of Object.values(response.examples)) {
    for (const row of example.value.items) {
      assert.ok(validate(row), JSON.stringify(validate.errors));
      assert.ok(validate({ ...row, meta: null }), JSON.stringify(validate.errors));
      for (const day of row.meta.colaboradoresPorDia) assert.deepEqual(Object.keys(day).sort(), ['data','planejado','presentes']);
      assert.doesNotMatch(JSON.stringify(row.meta), /collaboratorId|author|createdBy|currency/);
    }
  }
});

test('composição por serviço documenta exemplos válidos, nulos, equipamentos e excedentes sem campos livres', async () => {
  const contract = YAML.parse(await readFile(contractUrl, 'utf8'));
  const response = contract.paths['/integracoes/v1/acompanhamento/projetos/servicos'].get.responses['200'].content['application/json'];
  const validate = new Ajv({ strict: false, formats: { 'date-time': true } }).compile(response.schema.properties.items.items);
  assert.deepEqual(Object.keys(response.examples).sort(), ['porServico','porEquipamento','unidadesIncompativeis','semComposicao'].sort());
  for (const example of Object.values(response.examples)) {
    for (const row of example.value.items) {
      assert.ok(validate(row), JSON.stringify(validate.errors));
      assert.equal(validate({ ...row, nota: 'texto livre' }), false);
      if (row.servicos.length) {
        assert.equal(validate({ ...row, servicos: [{ ...row.servicos[0], sistemasIndividuais: [] }] }), false);
      }
    }
  }
});

test('external operation catalog and runtime Zod schemas match the contract operations', async () => {
  const [source, qualityRoutes, adminRoutes] = await Promise.all([
    readFile(contractUrl, 'utf8'),
    readFile(new URL('../src/routes/integrations/v1/qualidade.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/routes/resources/api-credentials.js', import.meta.url), 'utf8')
  ]);
  const contract = YAML.parse(source);
  const externalIds = operationEntries(contract).filter(item => item.path.startsWith('/integracoes/')).map(item => item.operation.operationId).sort();
  assert.deepEqual(externalIds, API_OPERATIONS.map(item => item.openApiOperationId).sort());
  for (const schema of ['qualityRecordsQuery', 'qualityRecordDetailQuery', 'qualityNaturesQuery', 'idParams']) {
    assert.match(qualityRoutes, new RegExp(`schemas\\.${schema}\\.parse`));
  }
  assert.match(adminRoutes, /scopeCatalogQuerySchema\.parse/);
  assert.match(adminRoutes, /listSchema\.parse/);
});

test('generic playground metadata and request operation enum cover all implemented operations', async () => {
  const contract = YAML.parse(await readFile(contractUrl, 'utf8'));
  const publicOperations = publicApiOperations();
  const operationSchema = contract.paths['/admin/api-scopes'].get.responses['200'].content['application/json'].schema.properties.operations.items;
  const parameterSchema = contract.components.schemas.PlaygroundParameter;
  for (const operation of publicOperations) {
    assert.deepEqual(Object.keys(operation).sort(), [...operationSchema.required].sort());
    for (const param of operation.parameters) {
      assert.ok(Object.keys(param).every(key => parameterSchema.properties[key]));
      assert.ok(parameterSchema.required.every(key => key in param));
    }
  }
  const request = contract.paths['/admin/api-credentials/{credentialId}/test'].post.requestBody.content['application/json'].schema;
  assert.deepEqual([...request.properties.operationId.enum].sort(), publicOperations.map(operation => operation.operationId).sort());
});
