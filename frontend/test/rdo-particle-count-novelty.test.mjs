import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';

async function loadNovelty(t) {
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  t.after(() => server.close());
  return server.ssrLoadModule('/src/utils/rdoParticleCountNovelty.ts');
}

test('novidade da leitura das contagens: 10 dias corridos no fuso corporativo, vista uma vez por usuário', async t => {
  const stored = new Map();
  globalThis.window = { localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) } };
  t.after(() => { delete globalThis.window; });
  const { RDO_PARTICLE_COUNT_NOVELTY_STARTS_AT: start, RDO_PARTICLE_COUNT_NOVELTY_EXPIRES_AT: end,
    shouldShowRdoParticleCountNovelty: show, markRdoParticleCountNoveltySeen: mark } = await loadNovelty(t);
  assert.equal(start.toISOString(), '2026-12-22T03:00:00.000Z');
  assert.equal(Math.round((end - start) / 86400000), 11, 'do início do 1º dia ao fim do 10º dia seguinte');
  assert.equal(show('u1', start.getTime() - 1), false);
  assert.equal(show('u1', start.getTime()), true);
  assert.equal(show('u1', end.getTime()), true);
  assert.equal(show('u1', end.getTime() + 1), false);
  assert.equal(show('', start.getTime()), false);
  mark('u1');
  assert.equal(show('u1', start.getTime()), false);
  assert.equal(show('u2', start.getTime()), true);
});
