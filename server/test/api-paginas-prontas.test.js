import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { pool } from '../src/database/connection.js';
import {
  configurarRepublicacao, linkDoDeployHook, agendarRepublicacao, republicarAoMudarCatalogo
} from '../src/services/republicarSite.js';

/* Páginas prontas, lado da API: pedir uma nova publicação à Vercel quando o catálogo muda (Deploy Hook,
   com espera para juntar várias edições) e o preço atual na conferência de disponibilidade do carrinho. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const HOOK = 'https://api.vercel.com/v1/integrations/deploy/prj_teste/abc123';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const anterior = process.env.VERCEL_DEPLOY_HOOK_URL;

after(async () => {
  if (anterior === undefined) delete process.env.VERCEL_DEPLOY_HOOK_URL; else process.env.VERCEL_DEPLOY_HOOK_URL = anterior;
  await pool.end();
});

function simularEnvio() {
  const chamadas = [];
  configurarRepublicacao({ esperaMs: 40, envio: async (url) => { chamadas.push(url); return { status: 201 }; } });
  return chamadas;
}

test('Deploy Hook: só link https://api.vercel.com/...; sem link, nada é agendado', async () => {
  assert.equal(linkDoDeployHook({ VERCEL_DEPLOY_HOOK_URL: HOOK }), HOOK);
  for (const ruim of ['', 'http://api.vercel.com/x', 'https://evil.com/api.vercel.com/x', 'https://api.vercel.com.evil.com/x', 'https://api.vercel.com/a b']) {
    assert.equal(linkDoDeployHook({ VERCEL_DEPLOY_HOOK_URL: ruim }), null, ruim);
  }
  const chamadas = simularEnvio();
  delete process.env.VERCEL_DEPLOY_HOOK_URL;
  assert.equal(agendarRepublicacao('teste'), false);
  await esperar(80);
  assert.equal(chamadas.length, 0);
});

test('várias edições seguidas viram uma publicação só (espera depois da última)', async () => {
  const chamadas = simularEnvio();
  process.env.VERCEL_DEPLOY_HOOK_URL = HOOK;
  agendarRepublicacao('PUT /api/products/1');
  await esperar(15);
  agendarRepublicacao('PUT /api/products/2');
  await esperar(15);
  agendarRepublicacao('POST /api/kits');
  assert.equal(chamadas.length, 0, 'ainda esperando');
  await esperar(100);
  assert.deepEqual(chamadas, [HOOK]);
});

function requisicao(metodo, url, usuario) {
  return { method: metodo, originalUrl: url, user: usuario };
}

test('middleware: escrita do admin bem-sucedida no catálogo agenda; leitura, erro, pedido ou cliente não', async () => {
  const chamadas = simularEnvio();
  process.env.VERCEL_DEPLOY_HOOK_URL = HOOK;
  const admin = { id: 1, role: 'admin' };
  const casos = [
    [requisicao('PUT', '/api/products/9', admin), 200, true],
    [requisicao('POST', '/api/kits/3/items', admin), 201, true],
    [requisicao('DELETE', '/api/banners/2', admin), 200, true],
    [requisicao('GET', '/api/products?limit=10', admin), 200, false],
    [requisicao('PUT', '/api/products/9', admin), 409, false],
    [requisicao('PATCH', '/api/orders/5/status', admin), 200, false],
    [requisicao('POST', '/api/products', { id: 2, role: 'customer' }), 201, false]
  ];
  for (const [req, status, agenda] of casos) {
    chamadas.length = 0;
    const res = new EventEmitter();
    res.statusCode = status;
    let seguiu = false;
    republicarAoMudarCatalogo(req, res, () => { seguiu = true; });
    assert.ok(seguiu, 'nunca segura a requisição');
    res.emit('finish');
    await esperar(80);
    assert.equal(chamadas.length, agenda ? 1 : 0, req.method + ' ' + req.originalUrl + ' ' + status);
  }
});

test('conferência de disponibilidade traz o preço atual (produto: preço de venda; kit: preço do kit)', async () => {
  const p = (await pool.query('SELECT id, price, compare_price FROM products WHERE is_active = 1 ORDER BY id LIMIT 1')).rows[0];
  const k = (await pool.query('SELECT id, price FROM kits ORDER BY id LIMIT 1')).rows[0];
  const sp = await (await fetch(API_BASE + '/api/products/status?ids=' + p.id)).json();
  assert.equal(sp[String(p.id)].preco, Number(p.compare_price || p.price));
  assert.equal(typeof sp[String(p.id)].stock, 'boolean');
  const sk = await (await fetch(API_BASE + '/api/kits/status?ids=' + k.id)).json();
  assert.equal(sk[String(k.id)].preco, Number(k.price));
});

test('conferência de disponibilidade: no máximo 100 ids e só números', async () => {
  const ids = Array.from({ length: 150 }, (_, i) => i + 1).join(',') + ',abc,-3,1.5';
  const r = await fetch(API_BASE + '/api/products/status?ids=' + ids);
  assert.equal(r.status, 200);
  assert.ok(Object.keys(await r.json()).every((id) => Number(id) <= 100));
});
