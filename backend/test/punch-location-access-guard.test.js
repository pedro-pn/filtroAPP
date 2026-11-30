import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/*
 * Proteção da FR-009 (feature 043): a localização das batidas nunca pode ir para exportações
 * CSV/XLSX, API de integrações, relatório mensal ou cálculo de custo. Só os módulos abaixo
 * podem consultar a tabela; qualquer outro que passe a mencioná-la faz este teste falhar e
 * obriga uma revisão explícita.
 */

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const ALLOWED = [
  'lib/pontomais/punch-locations.js',
  'lib/pontomais/sync.js',
  'lib/pontomais/job.js',
  'lib/efetivo/allocation-review/read-model.js',
  'lib/privacy/collaborator-retention.js'
];
const ALLOWED_PREFIXES = ['lib/work-sites/'];

function walk(directory) {
  return readdirSync(directory).flatMap(name => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return walk(path);
    return path.endsWith('.js') ? [path] : [];
  });
}

test('só os módulos permitidos consultam pontoPunchLocation', () => {
  const offenders = walk(SRC)
    .map(path => relative(SRC, path).split(sep).join('/'))
    .filter(path => readFileSync(join(SRC, path), 'utf8').includes('pontoPunchLocation'))
    .filter(path => !ALLOWED.includes(path) && !ALLOWED_PREFIXES.some(prefix => path.startsWith(prefix)));
  assert.deepEqual(offenders, [], `módulos fora da lista permitida: ${offenders.join(', ')}`);
});

test('exportação da API e relatório mensal não pedem a localização ao read-model', () => {
  for (const path of ['lib/api-credentials/allocation-review.js', 'lib/allocation-monthly-report.js']) {
    const source = readFileSync(join(SRC, path), 'utf8');
    assert.equal(source.includes('includeLocation'), false, path);
  }
});
