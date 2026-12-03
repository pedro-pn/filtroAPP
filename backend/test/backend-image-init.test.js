import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const dockerfile = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');

// O LibreOffice deixa processos órfãos (gpgconf/gpg/gpgsm) a cada conversão. Sem um
// init como PID 1 para recolhê-los, os zumbis esgotam o pids_limit do container e
// as conversões DOCX -> PDF passam a falhar.
test('backend image runs tini as PID 1 to reap orphaned LibreOffice helpers', () => {
  assert.match(dockerfile, /apt-get install[^\n]*\btini\b/);
  const entrypoints = [...dockerfile.matchAll(/^ENTRYPOINT\s+(.+)$/gm)].map(match => JSON.parse(match[1]));
  assert.deepEqual(entrypoints, [['/usr/bin/tini', '--', 'docker-entrypoint.sh']]);
});
