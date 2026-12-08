import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { criarRotaDeSaude, criarVerificadorDoBanco, TEMPO_LIMITE_BANCO_MS } from '../src/controllers/healthController.js';

/* GET /api/health com um banco simulado: responde, cai, trava e é chamado em rajada.
   Nada aqui toca o banco de verdade (o teste contra a API local fica em api-health.test.js). */

const servidores = [];
after(() => Promise.all(servidores.map((s) => new Promise((r) => s.close(r)))));

function poolFalso(comportamento) {
  const pool = {
    chamadas: [],
    query(config) {
      pool.chamadas.push(config);
      return comportamento(pool.chamadas.length);
    }
  };
  return pool;
}

async function subir(rota) {
  const app = express();
  app.get('/api/health', rota);
  const servidor = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  servidores.push(servidor);
  return 'http://localhost:' + servidor.address().port + '/api/health';
}

test('banco respondendo: 200 {status ok, banco ok}, sem cache e sem nada além disso', async () => {
  const pool = poolFalso(() => Promise.resolve({ rows: [{ '?column?': 1 }] }));
  const url = await subir(criarRotaDeSaude({ pool }));
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok', banco: 'ok' });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(pool.chamadas.length, 1);
  assert.equal(pool.chamadas[0].text, 'SELECT 1');
  assert.equal(pool.chamadas[0].query_timeout, TEMPO_LIMITE_BANCO_MS, 'a consulta leva o tempo limite curto');
});

test('banco com erro: 503 sem expor a mensagem do erro', async (t) => {
  t.mock.method(console, 'error', () => {});
  const pool = poolFalso(() => Promise.reject(new Error('password authentication failed for user "postgres" at db.interno:5432')));
  const url = await subir(criarRotaDeSaude({ pool }));
  const res = await fetch(url);
  assert.equal(res.status, 503);
  const texto = await res.text();
  assert.deepEqual(JSON.parse(texto), { status: 'erro', banco: 'indisponivel' });
  assert.doesNotMatch(texto, /password|postgres|interno|5432/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('banco travado: responde 503 no tempo limite, sem esperar o banco', async (t) => {
  t.mock.method(console, 'error', () => {});
  const pool = poolFalso(() => new Promise(() => {})); // nunca responde
  const url = await subir(criarRotaDeSaude({ pool, tempoLimiteMs: 200 }));
  const inicio = Date.now();
  const res = await fetch(url);
  const tempo = Date.now() - inicio;
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { status: 'erro', banco: 'indisponivel' });
  assert.ok(tempo >= 150 && tempo < 1500, 'respondeu em ' + tempo + ' ms');
});

test('HEAD (padrão de alguns monitores) responde 200 sem corpo', async () => {
  const url = await subir(criarRotaDeSaude({ pool: poolFalso(() => Promise.resolve({})) }));
  const res = await fetch(url, { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '');
});

test('rajada de chamadas simultâneas faz UMA consulta só; o resultado vale pelo tempo de validade', async () => {
  let liberar;
  const pool = poolFalso(() => new Promise((resolve) => { liberar = resolve; }));
  const verificar = criarVerificadorDoBanco({ pool, validadeMs: 100 });
  const pendentes = Array.from({ length: 50 }, () => verificar());
  await new Promise((r) => setImmediate(r));
  assert.equal(pool.chamadas.length, 1, 'chamadas ao mesmo tempo dividem a consulta');
  liberar({});
  assert.deepEqual(new Set(await Promise.all(pendentes)), new Set([true]));

  assert.equal(await verificar(), true);
  assert.equal(pool.chamadas.length, 1, 'dentro da validade não consulta de novo');

  await new Promise((r) => setTimeout(r, 120));
  const depois = verificar();
  liberar({});
  assert.equal(await depois, true);
  assert.equal(pool.chamadas.length, 2, 'passada a validade, consulta de novo');
});

test('banco que volta: depois de cair, o próximo resultado é ok de novo (e o log só avisa na mudança)', async (t) => {
  const erros = t.mock.method(console, 'error', () => {});
  const logs = t.mock.method(console, 'log', () => {});
  let cair = true;
  const pool = poolFalso(() => (cair ? Promise.reject(new Error('ECONNREFUSED')) : Promise.resolve({})));
  const verificar = criarVerificadorDoBanco({ pool, validadeMs: 0 });
  assert.equal(await verificar(), false);
  assert.equal(await verificar(), false);
  assert.equal(erros.mock.callCount(), 1, 'um aviso só enquanto continua fora');
  cair = false;
  assert.equal(await verificar(), true);
  assert.equal(logs.mock.callCount(), 1, 'avisa que voltou');
});
