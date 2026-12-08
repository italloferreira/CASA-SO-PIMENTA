import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { pool } from '../src/database/connection.js';
import { idOuSlug } from '../src/utils/idOuSlug.js';
import { slugAmigavel, caminhoProduto, caminhoKit } from '../src/utils/enderecosSite.js';
import { slugDoNome } from '../src/controllers/kitController.js';

/* Endereços amigáveis (/produto/<slug>, /kit/<slug>): regras puras e, contra a API local,
   o slug dos kits novos (criados pelo admin). Os kits criados aqui (nome "Kit URL Teste ...") são apagados no fim. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const SUFIXO = String(Date.now()).slice(-6);
const NOME_KIT = 'Kit URL Teste Ção ' + SUFIXO;
let token = '';
const kitsCriados = [];

test('idOuSlug: dígitos são id (até 9), letras/números/-/_ são slug, o resto é inválido', () => {
  assert.deepEqual(idOuSlug('12'), { campo: 'id', valor: 12 });
  assert.deepEqual(idOuSlug('999999999'), { campo: 'id', valor: 999999999 });
  assert.equal(idOuSlug('9999999999'), null, 'maior que o INTEGER do Postgres');
  assert.deepEqual(idOuSlug('molho-de-pimenta'), { campo: 'slug', valor: 'molho-de-pimenta' });
  assert.deepEqual(idOuSlug('Slug_Antigo-2'), { campo: 'slug', valor: 'Slug_Antigo-2' });
  assert.deepEqual(idOuSlug('1e3'), { campo: 'slug', valor: '1e3' });
  for (const invalido of ['', ' ', '1.5', 'a b', 'a/b', 'ção', 'x'.repeat(256), undefined, null]) {
    assert.equal(idOuSlug(invalido), null, JSON.stringify(invalido));
  }
});

test('slug amigável: só minúsculas, números e hífens, sem ser só números', () => {
  for (const ok of ['molho', 'molho-de-pimenta-200ml', 'kit-churrasco-1733412345678', 'a1', '1e3']) {
    assert.equal(slugAmigavel(ok), true, ok);
  }
  for (const nao of ['', '123', 'Molho', 'molho_x', 'molho--x', '-molho', 'molho-', 'molho x', 'molhõ', 'a/b', 'x'.repeat(201), null, undefined, 5]) {
    assert.equal(slugAmigavel(nao), false, String(nao));
  }
});

test('caminhoProduto/caminhoKit: endereço amigável ou, sem slug limpo, o endereço antigo por id', () => {
  assert.equal(caminhoProduto({ id: 7, slug: 'molho-ardido' }), '/produto/molho-ardido');
  assert.equal(caminhoKit({ id: 3, slug: 'kit-presente' }), '/kit/kit-presente');
  assert.equal(caminhoProduto({ id: 7, slug: 'Molho Ardido' }), '/site/pages/produtos/detalhe/index.html?id=7');
  assert.equal(caminhoProduto({ id: 7, slug: '2024' }), '/site/pages/produtos/detalhe/index.html?id=7');
  assert.equal(caminhoKit({ id: 3 }), '/site/pages/kits/detalhe/index.html?id=3');
});

test('slugDoNome: minúsculas, sem acento, hífens; só dígitos ganha "kit-"; vazio vira "kit"', () => {
  assert.equal(slugDoNome('Kit Churrasco Completo'), 'kit-churrasco-completo');
  assert.equal(slugDoNome('  Kit Pães & Geleias (Natal)!  '), 'kit-paes-geleias-natal');
  assert.equal(slugDoNome('Açaí, Pequi e Pimenta'), 'acai-pequi-e-pimenta');
  assert.equal(slugDoNome('2024'), 'kit-2024');
  assert.equal(slugDoNome('!!!'), 'kit');
  assert.equal(slugDoNome(''), 'kit');
  const longo = slugDoNome('Kit ' + 'muito '.repeat(40));
  assert.ok(longo.length <= 80 && !longo.endsWith('-'), longo);
  for (const nome of ['Kit Churrasco Completo', '2024', 'Açaí, Pequi e Pimenta', 'Kit ' + 'muito '.repeat(40)]) {
    assert.ok(slugAmigavel(slugDoNome(nome)), 'slug gerado precisa ser amigável: ' + nome);
  }
});

before(async () => {
  const admin = await pool.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  assert.ok(admin.rows[0], 'precisa de um admin no banco');
  token = jwt.sign({ id: admin.rows[0].id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '10m' });
});

after(async () => {
  if (kitsCriados.length) await pool.query('DELETE FROM kits WHERE id = ANY($1::int[])', [kitsCriados]);
  await pool.end();
});

async function criarKit(corpo) {
  const res = await fetch(API_BASE + '/api/kits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(Object.assign({ price: 10, stock: true, active: false }, corpo))
  });
  const body = await res.json();
  if (res.status === 201) kitsCriados.push(body.id);
  return { status: res.status, body };
}

test('kit novo sem slug ganha o slug do nome; nomes repetidos ganham -2, -3', async () => {
  const esperado = slugDoNome(NOME_KIT);
  const slugs = [];
  for (let i = 0; i < 3; i++) {
    const r = await criarKit({ name: NOME_KIT });
    assert.equal(r.status, 201);
    const kit = await pool.query('SELECT slug FROM kits WHERE id = $1', [r.body.id]);
    slugs.push(kit.rows[0].slug);
  }
  assert.deepEqual(slugs, [esperado, esperado + '-2', esperado + '-3']);

  // e a API encontra o kit pelo slug novo
  const porSlug = await fetch(API_BASE + '/api/kits/' + esperado + '-2');
  assert.equal(porSlug.status, 200);
  assert.equal((await porSlug.json()).id, kitsCriados[1]);
});

test('kit novo com slug informado usa o slug informado', async () => {
  const r = await criarKit({ name: NOME_KIT + ' manual', slug: 'kit-url-teste-manual-' + SUFIXO });
  assert.equal(r.status, 201);
  const kit = await pool.query('SELECT slug FROM kits WHERE id = $1', [r.body.id]);
  assert.equal(kit.rows[0].slug, 'kit-url-teste-manual-' + SUFIXO);
});
