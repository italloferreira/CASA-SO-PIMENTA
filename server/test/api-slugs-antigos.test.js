import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { pool } from '../src/database/connection.js';
import { gerarSlug, normalizarSlugInformado } from '../src/utils/slugs.js';

/* Histórico de endereços: o admin troca o endereço (slug) de um kit ou produto e o endereço antigo
   continua levando ao item. Contra a API local; os itens criados aqui (nome "Slug Hist ...", inativos)
   e o histórico deles são apagados no fim. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const SUFIXO = String(Date.now()).slice(-7);
let token = '';
const kitsCriados = [];
const produtosCriados = [];

before(async () => {
  const admin = await pool.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  assert.ok(admin.rows[0], 'precisa de um admin no banco');
  token = jwt.sign({ id: admin.rows[0].id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '10m' });
});

after(async () => {
  if (kitsCriados.length) {
    await pool.query("DELETE FROM slugs_antigos WHERE tipo = 'kit' AND item_id = ANY($1::int[])", [kitsCriados]);
    await pool.query('DELETE FROM kits WHERE id = ANY($1::int[])', [kitsCriados]);
  }
  if (produtosCriados.length) {
    await pool.query("DELETE FROM slugs_antigos WHERE tipo = 'produto' AND item_id = ANY($1::int[])", [produtosCriados]);
    await pool.query('DELETE FROM products WHERE id = ANY($1::int[])', [produtosCriados]);
  }
  await pool.end();
});

// Cada requisição sai com um IP de teste diferente (faixa reservada para documentação): o limite de
// 30 requisições de admin por minuto e por IP protege a loja, mas aqui faria a suíte (vários arquivos
// ao mesmo tempo) receber 429. A API confia em 1 proxy, então o IP vem do X-Forwarded-For.
let ipsUsados = 0;
const proximoIpDeTeste = () => '192.0.2.' + (ipsUsados++ % 250 + 1);

function chamar(metodo, caminho, corpo) {
  return fetch(API_BASE + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Forwarded-For': proximoIpDeTeste() },
    body: corpo ? JSON.stringify(corpo) : undefined
  }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) }));
}

async function criarKit(corpo) {
  const r = await chamar('POST', '/api/kits', Object.assign({ price: 10, stock: true, active: false }, corpo));
  if (r.status === 201) kitsCriados.push(r.body.id);
  return r;
}

function editarKit(id, corpo) {
  return chamar('PUT', '/api/kits/' + id, Object.assign({ price: 10, stock: true, active: false }, corpo));
}

async function criarProduto(corpo) {
  const r = await chamar('POST', '/api/products', Object.assign({ price: 12, stock: true, is_active: false, weight: 100 }, corpo));
  if (r.status === 201) produtosCriados.push(r.body.id);
  return r;
}

function editarProduto(id, corpo) {
  return chamar('PUT', '/api/products/' + id, Object.assign({ price: 12, stock: true, is_active: false, weight: 100 }, corpo));
}

const slugAtualDoKit = async (id) => (await pool.query('SELECT slug FROM kits WHERE id = $1', [id])).rows[0].slug;

/* ---------------------------------------------------------------- regras puras */

test('gerarSlug: formato limpo, prefixo para só dígitos, vazio vira o prefixo', () => {
  assert.equal(gerarSlug('Kit de Natal', 'kit'), 'kit-de-natal');
  assert.equal(gerarSlug('Molho Ardido 200ml', 'produto'), 'molho-ardido-200ml');
  assert.equal(gerarSlug('2025', 'kit'), 'kit-2025');
  assert.equal(gerarSlug('###', 'produto'), 'produto');
});

test('normalizarSlugInformado: aceito fica como está; texto livre vira formato limpo; vazio é ""', () => {
  assert.equal(normalizarSlugInformado('kit-de-natal', 'kit'), 'kit-de-natal');
  assert.equal(normalizarSlugInformado('Slug_Antigo-2', 'kit'), 'Slug_Antigo-2', 'endereço antigo aceito não muda sozinho');
  assert.equal(normalizarSlugInformado('  Kit de Natal  ', 'kit'), 'kit-de-natal');
  assert.equal(normalizarSlugInformado('kit/natal', 'kit'), 'kit-natal');
  assert.equal(normalizarSlugInformado('Ção', 'kit'), 'cao');
  assert.equal(normalizarSlugInformado('2025', 'kit'), 'kit-2025', 'só dígitos seria lido como id');
  for (const vazio of [undefined, null, '', '   ']) assert.equal(normalizarSlugInformado(vazio, 'kit'), '');
});

/* ---------------------------------------------------------------- kits */

test('kit: trocar o endereço leva o antigo para o histórico; o antigo abre o kit com o slug atual', async () => {
  const antigo = 'slug-hist-teste-' + SUFIXO;
  const novo = 'slug-hist-natal-' + SUFIXO;
  const c = await criarKit({ name: 'Slug Hist Kit ' + SUFIXO, slug: antigo });
  assert.equal(c.status, 201);
  assert.equal(c.body.slug, antigo);

  const e = await editarKit(c.body.id, { name: 'Slug Hist Kit de Natal ' + SUFIXO, slug: novo });
  assert.equal(e.status, 200);
  assert.equal(e.body.slug, novo);
  assert.equal(await slugAtualDoKit(c.body.id), novo);

  const peloAntigo = await fetch(API_BASE + '/api/kits/' + antigo);
  assert.equal(peloAntigo.status, 200);
  const kit = await peloAntigo.json();
  assert.equal(kit.id, c.body.id);
  assert.equal(kit.slug, novo, 'a resposta traz o endereço atual (a página corrige a barra)');
  assert.ok(Array.isArray(kit.items));

  const peloNovo = await fetch(API_BASE + '/api/kits/' + novo);
  assert.equal(peloNovo.status, 200);
  assert.equal((await peloNovo.json()).id, c.body.id);

  // semelhantes também aceitam o endereço antigo
  const semelhantes = await fetch(API_BASE + '/api/kits/' + antigo + '/similar');
  assert.equal(semelhantes.status, 200);
});

test('kit: trocar só o nome (sem slug) mantém o endereço; slug vazio também', async () => {
  const slug = 'slug-hist-fixo-' + SUFIXO;
  const c = await criarKit({ name: 'Slug Hist Fixo ' + SUFIXO, slug });
  assert.equal((await editarKit(c.body.id, { name: 'Slug Hist Fixo Renomeado ' + SUFIXO })).status, 200);
  assert.equal(await slugAtualDoKit(c.body.id), slug);
  assert.equal((await editarKit(c.body.id, { name: 'Slug Hist Fixo Outra ' + SUFIXO, slug: '  ' })).status, 200);
  assert.equal(await slugAtualDoKit(c.body.id), slug);
  const hist = await pool.query("SELECT 1 FROM slugs_antigos WHERE tipo = 'kit' AND item_id = $1", [c.body.id]);
  assert.equal(hist.rowCount, 0, 'nada vai para o histórico sem troca de endereço');
});

test('kit: endereço digitado com espaços/maiúsculas é salvo no formato limpo', async () => {
  const c = await criarKit({ name: 'Slug Hist Livre ' + SUFIXO });
  const e = await editarKit(c.body.id, { name: 'Slug Hist Livre ' + SUFIXO, slug: '  Kit de Natal Hist ' + SUFIXO + ' ' });
  assert.equal(e.status, 200);
  assert.equal(await slugAtualDoKit(c.body.id), 'kit-de-natal-hist-' + SUFIXO);
});

test('kit: endereço de outro kit é recusado (409) com o nome do dono, sem mudar nada', async () => {
  const a = await criarKit({ name: 'Slug Hist Dono ' + SUFIXO, slug: 'slug-hist-dono-' + SUFIXO });
  const b = await criarKit({ name: 'Slug Hist Outro ' + SUFIXO, slug: 'slug-hist-outro-' + SUFIXO });
  const e = await editarKit(b.body.id, { name: 'Slug Hist Outro ' + SUFIXO, slug: 'slug-hist-dono-' + SUFIXO });
  assert.equal(e.status, 409);
  assert.match(e.body.message, /Slug Hist Dono/);
  assert.equal(await slugAtualDoKit(b.body.id), 'slug-hist-outro-' + SUFIXO);

  const c = await criarKit({ name: 'Slug Hist Terceiro ' + SUFIXO, slug: 'slug-hist-dono-' + SUFIXO });
  assert.equal(c.status, 409, 'criar com endereço em uso também é recusado');
  assert.equal(a.status, 201);
});

test('kit: ida e volta (A → B → A) e endereço antigo reaproveitado por outro kit', async () => {
  const a = 'slug-hist-ida-' + SUFIXO;
  const b = 'slug-hist-volta-' + SUFIXO;
  const k = await criarKit({ name: 'Slug Hist Ida ' + SUFIXO, slug: a });
  assert.equal((await editarKit(k.body.id, { name: 'x' + SUFIXO, slug: b })).status, 200);
  assert.equal((await editarKit(k.body.id, { name: 'x' + SUFIXO, slug: a })).status, 200);
  assert.equal(await slugAtualDoKit(k.body.id), a);
  const hist = await pool.query("SELECT slug FROM slugs_antigos WHERE tipo = 'kit' AND item_id = $1 ORDER BY slug", [k.body.id]);
  assert.deepEqual(hist.rows.map((r) => r.slug), [b], 'o endereço atual sai do histórico');
  assert.equal((await (await fetch(API_BASE + '/api/kits/' + b)).json()).id, k.body.id);

  // outro kit pega o endereço que estava no histórico: o endereço atual vence
  const outro = await criarKit({ name: 'Slug Hist Reuso ' + SUFIXO, slug: b });
  assert.equal(outro.status, 201);
  assert.equal((await (await fetch(API_BASE + '/api/kits/' + b)).json()).id, outro.body.id);
  const restante = await pool.query("SELECT 1 FROM slugs_antigos WHERE tipo = 'kit' AND slug = $1", [b]);
  assert.equal(restante.rowCount, 0);
});

test('kit: id inválido ou inexistente na edição responde 404; endereço que nunca existiu responde 404', async () => {
  assert.equal((await editarKit('abc', { name: 'x' })).status, 404);
  assert.equal((await editarKit('999999999', { name: 'x' })).status, 404);
  assert.equal((await fetch(API_BASE + '/api/kits/slug-hist-nunca-existiu-' + SUFIXO)).status, 404);
});

/* ---------------------------------------------------------------- produtos */

test('produto: trocar o endereço mantém o antigo funcionando; sem slug mantém o atual', async () => {
  const antigo = 'slug-hist-produto-' + SUFIXO;
  const novo = 'slug-hist-produto-novo-' + SUFIXO;
  const c = await criarProduto({ name: 'Slug Hist Produto ' + SUFIXO, slug: antigo });
  assert.equal(c.status, 201);

  const e = await editarProduto(c.body.id, { name: 'Slug Hist Produto Renomeado ' + SUFIXO, slug: novo });
  assert.equal(e.status, 200);
  assert.equal(e.body.slug, novo);

  const peloAntigo = await fetch(API_BASE + '/api/products/' + antigo);
  assert.equal(peloAntigo.status, 200);
  const produto = await peloAntigo.json();
  assert.equal(produto.id, c.body.id);
  assert.equal(produto.slug, novo);
  assert.ok(Array.isArray(produto.images));
  assert.equal((await fetch(API_BASE + '/api/products/' + antigo + '/similar')).status, 200);

  // sem slug no corpo: continua o mesmo (antes virava erro 500)
  const semSlug = await chamar('PUT', '/api/products/' + c.body.id, { name: 'Slug Hist Produto ' + SUFIXO, price: 12, stock: true, is_active: false });
  assert.equal(semSlug.status, 200);
  assert.equal((await pool.query('SELECT slug FROM products WHERE id = $1', [c.body.id])).rows[0].slug, novo);
});

test('produto: endereço de outro produto é recusado (409); criar com endereço em uso também', async () => {
  const a = await criarProduto({ name: 'Slug Hist Prod A ' + SUFIXO, slug: 'slug-hist-prod-a-' + SUFIXO });
  const b = await criarProduto({ name: 'Slug Hist Prod B ' + SUFIXO, slug: 'slug-hist-prod-b-' + SUFIXO });
  assert.equal(a.status, 201);
  const e = await editarProduto(b.body.id, { name: 'Slug Hist Prod B ' + SUFIXO, slug: 'slug-hist-prod-a-' + SUFIXO });
  assert.equal(e.status, 409);
  assert.match(e.body.message, /Slug Hist Prod A/);
  const c = await criarProduto({ name: 'Slug Hist Prod C ' + SUFIXO, slug: 'slug-hist-prod-a-' + SUFIXO });
  assert.equal(c.status, 409);
});

test('produto: id inválido na edição responde 404 (antes erro 500)', async () => {
  assert.equal((await editarProduto('abc', { name: 'x', slug: 'x-' + SUFIXO })).status, 404);
  assert.equal((await editarProduto('999999999', { name: 'x', slug: 'x-' + SUFIXO })).status, 404);
});
