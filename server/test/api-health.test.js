import { test } from 'node:test';
import assert from 'node:assert/strict';

/* GET /api/health contra a API local (API_TEST_URL), com o banco de verdade. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const URL_SAUDE = API_BASE + '/api/health';

test('API e banco no ar: 200 {status ok, banco ok}, sem cache e sem dados internos', async () => {
  const res = await fetch(URL_SAUDE);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok', banco: 'ok' });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal(res.headers.get('x-powered-by'), null, 'helmet continua escondendo o Express');
});

test('responde rápido (monitor de queda costuma esperar poucos segundos)', async () => {
  const inicio = Date.now();
  const res = await fetch(URL_SAUDE);
  await res.arrayBuffer();
  assert.equal(res.status, 200);
  assert.ok(Date.now() - inicio < 2000, 'demorou ' + (Date.now() - inicio) + ' ms');
});

test('HEAD também funciona (UptimeRobot usa HEAD por padrão)', async () => {
  const res = await fetch(URL_SAUDE, { method: 'HEAD' });
  assert.equal(res.status, 200);
});

test('fora dos limites de requisição: 150 chamadas seguidas, nenhuma bloqueada', async () => {
  const status = [];
  for (let lote = 0; lote < 5; lote++) {
    const respostas = await Promise.all(Array.from({ length: 30 }, () => fetch(URL_SAUDE)));
    for (const r of respostas) {
      status.push(r.status);
      assert.equal(r.headers.get('ratelimit-limit'), null, 'sem cabeçalho de limite: a rota não passa por limitador');
      await r.arrayBuffer();
    }
  }
  assert.equal(status.length, 150);
  assert.deepEqual([...new Set(status)], [200]);
});

test('só GET/HEAD: outros métodos não viram ação (404)', async () => {
  const res = await fetch(URL_SAUDE, { method: 'POST' });
  assert.equal(res.status, 404);
  await res.arrayBuffer();
});
