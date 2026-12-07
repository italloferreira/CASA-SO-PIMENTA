import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { rankearKitsSemelhantes } from '../src/utils/similarity.js';

/* Integração: GET /api/kits/:id/similar contra a API local e o banco real */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';

async function get(path) {
  const res = await fetch(API_BASE + path);
  return { status: res.status, body: await res.json() };
}

let kits = []; // todos os kits (ativos e inativos), com stock e is_active

before(async () => {
  const { status, body } = await get('/api/kits');
  assert.equal(status, 200, 'API indisponível em ' + API_BASE + ' — o servidor está rodando?');
  kits = body;
  assert.ok(kits.filter(elegivel).length >= 2, 'o banco precisa de pelo menos 2 kits ativos e em estoque');
});

function elegivel(k) {
  return Number(k.is_active) === 1 && !!k.stock;
}

// quantos kits podem ser sugeridos para a base
function candidatosDe(base) {
  return kits.filter((k) => elegivel(k) && k.id !== base.id).length;
}

const baseDisponivel = () => kits.find(elegivel);

test('devolve { kits: [...] } com kits ativos e em estoque, sem o próprio kit e sem repetidos', async () => {
  for (const base of kits.filter(elegivel)) {
    const { status, body } = await get('/api/kits/' + base.id + '/similar');
    assert.equal(status, 200);
    assert.ok(Array.isArray(body.kits));
    assert.equal(body.kits.length, Math.min(8, candidatosDe(base)), 'todos os kits são da mesma "categoria": entram até o limite');
    assert.ok(!body.kits.some((k) => k.id === base.id), 'o próprio kit não pode ser sugerido');
    assert.equal(new Set(body.kits.map((k) => k.id)).size, body.kits.length, 'sem repetidos');
    for (const k of body.kits) {
      const noBanco = kits.find((x) => x.id === k.id);
      assert.ok(noBanco && elegivel(noBanco), k.name + ' não está ativo e em estoque');
      assert.equal(k.stock, true);
    }
  }
});

test('ordem: a mesma do ranking de similarity.js (nome sem a palavra "kit" + preço)', async () => {
  for (const base of kits.slice(0, 10)) {
    const { body } = await get('/api/kits/' + base.id + '/similar?limit=12');
    assert.deepEqual(body.kits.map((k) => k.id), rankearKitsSemelhantes(base, kits, 12).map((k) => k.id), 'kit ' + base.name);
  }
});

test('kit esgotado também recebe sugestões e nunca é sugerido para os outros', async () => {
  const esgotado = kits.find((k) => Number(k.is_active) === 1 && !k.stock);
  if (!esgotado) return; // banco sem kit esgotado no momento

  const { status, body } = await get('/api/kits/' + esgotado.id + '/similar');
  assert.equal(status, 200);
  assert.equal(body.kits.length, Math.min(8, candidatosDe(esgotado)), 'esgotado precisa de alternativas');

  for (const outro of kits.filter((k) => k.id !== esgotado.id)) {
    const r = await get('/api/kits/' + outro.id + '/similar?limit=12');
    assert.ok(!r.body.kits.some((k) => k.id === esgotado.id), 'esgotado sugerido em ' + outro.name);
  }
});

test('limit: respeita o pedido, máximo 12, e cai no padrão 8 quando inválido', async () => {
  const base = baseDisponivel();
  const n = candidatosDe(base);
  const url = '/api/kits/' + base.id + '/similar';
  assert.equal((await get(url + '?limit=1')).body.kits.length, 1);
  assert.equal((await get(url + '?limit=999')).body.kits.length, Math.min(12, n));
  assert.equal((await get(url + '?limit=abc')).body.kits.length, Math.min(8, n));
  assert.equal((await get(url + '?limit=-5')).body.kits.length, 1);
  assert.equal((await get(url)).body.kits.length, Math.min(8, n));
});

test('mesma página sempre mostra a mesma lista (ordem determinística)', async () => {
  const base = baseDisponivel();
  const a = await get('/api/kits/' + base.id + '/similar');
  const b = await get('/api/kits/' + base.id + '/similar');
  assert.deepEqual(a.body.kits.map((k) => k.id), b.body.kits.map((k) => k.id));
});

test('cada sugestão traz só os campos do card', async () => {
  const { body } = await get('/api/kits/' + baseDisponivel().id + '/similar');
  assert.deepEqual(Object.keys(body), ['kits']);
  for (const k of body.kits) {
    assert.deepEqual(Object.keys(k).sort(), ['id', 'image_url', 'name', 'price', 'slug', 'stock']);
  }
});

test('id inválido responde 400; kit inexistente (id ou slug) responde 404', async () => {
  for (const id of ['1.5', '9999999999', '%20', 'a%2Fb', 'a b']) {
    const r = await get('/api/kits/' + id + '/similar');
    assert.equal(r.status, 400, 'id "' + id + '" deveria ser 400 (veio ' + r.status + ')');
    assert.ok(r.body.message);
  }
  for (const id of ['999999999', 'kit-que-nao-existe', '-1', '1e3']) {
    const r = await get('/api/kits/' + id + '/similar');
    assert.equal(r.status, 404, '"' + id + '" deveria ser 404 (veio ' + r.status + ')');
    assert.match(r.body.message, /não encontrado/);
  }
});

test('kits semelhantes pelo slug: mesma resposta que pelo id', async () => {
  const base = baseDisponivel();
  const porId = await get('/api/kits/' + base.id + '/similar');
  const porSlug = await get('/api/kits/' + encodeURIComponent(base.slug) + '/similar');
  assert.equal(porSlug.status, 200);
  assert.deepEqual(porSlug.body, porId.body);
  assert.ok(porSlug.body.kits.every((k) => k.slug && k.id !== base.id));
});

test('GET /api/kits/:slug devolve o mesmo kit que pelo id (endereço /kit/<slug>)', async () => {
  const base = kits[0];
  const porId = await get('/api/kits/' + base.id);
  const porSlug = await get('/api/kits/' + encodeURIComponent(base.slug));
  assert.equal(porSlug.status, 200);
  assert.deepEqual(porSlug.body, porId.body);
  assert.ok(Array.isArray(porSlug.body.items));
  assert.equal((await get('/api/kits/kit-que-nao-existe')).status, 404);
  assert.equal((await get('/api/kits/9999999999')).status, 400);
  assert.equal((await get('/api/kits/a.b')).status, 400);
});

test('regressão: as rotas de kit existentes continuam iguais', async () => {
  const base = kits[0];
  const detalhe = await get('/api/kits/' + base.id);
  assert.equal(detalhe.status, 200);
  assert.equal(detalhe.body.id, base.id);
  assert.ok(Array.isArray(detalhe.body.items));
  assert.equal((await get('/api/kits/999999999')).status, 404);

  const ativos = await get('/api/kits?active=true');
  assert.equal(ativos.status, 200);
  assert.ok(ativos.body.every((k) => Number(k.is_active) === 1));

  const status = await get('/api/kits/status?ids=' + kits.map((k) => k.id).join(','));
  assert.equal(status.status, 200);
  assert.equal(Object.keys(status.body).length, kits.length);
});
