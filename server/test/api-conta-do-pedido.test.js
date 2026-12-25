import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/database/connection.js';

/* Item 10: depois de comprar sem conta, "Crie sua conta: só falta a senha" (POST /api/auth/conta-do-pedido)
   e juntar à conta um pedido feito sem conta (POST /api/orders/:id/vincular). Contra a API local.
   Pedidos e usuários criados aqui ("Teste Conta Pedido") são apagados no fim. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const SUF = String(Date.now()).slice(-6);
const NOME = 'Teste Conta Pedido';
const pedidos = [];
const emails = [];
let produto = null;
let ip = 1;
const proximoIp = () => '198.18.4.' + (ip++ % 250 + 1);

function http(metodo, caminho, corpo, cab = {}) {
  return fetch(API_BASE + caminho, {
    method: metodo,
    headers: Object.assign({ 'Content-Type': 'application/json', 'X-Forwarded-For': proximoIp() }, cab),
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
}

async function pedidoSemConta(email) {
  emails.push(email.toLowerCase());
  const r = await http('POST', '/api/orders', {
    customer_name: NOME, customer_email: email, customer_phone: '31977776666', cpf: '52998224725',
    delivery_type: 'pickup', payment_method: 'pix', items: [{ product_id: produto.id, quantity: 1 }]
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  pedidos.push(r.body.order.id);
  return { id: r.body.order.id, chave: r.body.order.access_key };
}

const criarConta = (id, chave, corpo = {}) => http('POST', '/api/auth/conta-do-pedido',
  Object.assign({ orderId: id, password: 'Senha_Nova_123', aceite_termos: true }, corpo), chave ? { 'X-Chave-Pedido': chave } : {});

before(async () => {
  produto = (await pool.query('SELECT id FROM products WHERE is_active = 1 AND stock = true ORDER BY id LIMIT 1')).rows[0];
});

after(async () => {
  if (pedidos.length) await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidos]);
  if (emails.length) {
    await pool.query('DELETE FROM orders WHERE user_id IN (SELECT id FROM users WHERE lower(email) = ANY($1::text[]))', [emails]);
    await pool.query('DELETE FROM users WHERE lower(email) = ANY($1::text[])', [emails]);
  }
  await pool.end();
});

test('criar conta pelo pedido: sem chave, chave errada, sem aceite ou senha curta são recusados', async () => {
  const p = await pedidoSemConta('conta-recusas-' + SUF + '@teste.com');
  assert.equal((await criarConta(p.id, null)).status, 404);
  assert.equal((await criarConta(p.id, 'x'.repeat(43))).status, 404);
  assert.equal((await criarConta(p.id, p.chave, { aceite_termos: false })).status, 400);
  assert.equal((await criarConta(p.id, p.chave, { password: '1234567' })).status, 400);
  assert.equal((await criarConta('abc', p.chave)).status, 404);
  const u = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1', ['conta-recusas-' + SUF + '@teste.com']);
  assert.equal(u.rowCount, 0, 'nenhuma conta criada');
});

test('criar conta pelo pedido: cria com os dados do pedido, junta o pedido, entra e o link do e-mail continua valendo', async () => {
  const email = 'Conta-Nova-' + SUF + '@teste.com';
  const p = await pedidoSemConta(email);
  const r = await criarConta(p.id, p.chave);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.ok(r.body.token, 'já entra (sessão)');
  assert.equal(r.body.user.email, email);
  assert.equal(r.body.user.name, NOME);
  const pedido = (await pool.query('SELECT user_id FROM orders WHERE id = $1', [p.id])).rows[0];
  assert.equal(pedido.user_id, r.body.user.id, 'pedido na conta nova');

  const meus = await http('GET', '/api/orders/my/' + p.id, undefined, { Authorization: 'Bearer ' + r.body.token });
  assert.equal(meus.status, 200, 'aparece em Meus pedidos');
  const link = await http('GET', '/api/orders/acompanhar/' + p.id, undefined, { 'X-Chave-Pedido': p.chave });
  assert.equal(link.status, 200, 'o link do e-mail continua abrindo o pedido');
  assert.equal(link.body.na_conta, true);

  const deNovo = await criarConta(p.id, p.chave);
  assert.equal(deNovo.status, 409);
  assert.equal(deNovo.body.error_code, 'pedido_ja_vinculado');

  const login = await http('POST', '/api/auth/login', { email, password: 'Senha_Nova_123' });
  assert.equal(login.status, 200, 'entra depois com a senha criada');
});

test('e-mail que já tem conta: 409 para entrar; depois de entrar, junta o pedido (mesmo e-mail + chave)', async () => {
  const email = 'ja-tem-conta-' + SUF + '@teste.com';
  emails.push(email);
  const cadastro = await http('POST', '/api/auth/register', { name: 'Cliente Antigo', email, password: 'Senha_Antiga_123' });
  assert.equal(cadastro.status, 201, JSON.stringify(cadastro.body));
  const p = await pedidoSemConta(email.toUpperCase());
  const r = await criarConta(p.id, p.chave);
  assert.equal(r.status, 409);
  assert.equal(r.body.error_code, 'email_ja_cadastrado');

  const login = await http('POST', '/api/auth/login', { email, password: 'Senha_Antiga_123' });
  const token = login.body.token;
  const semChave = await http('POST', '/api/orders/' + p.id + '/vincular', undefined, { Authorization: 'Bearer ' + token });
  assert.equal(semChave.status, 404, 'sem a chave não junta');
  const junta = await http('POST', '/api/orders/' + p.id + '/vincular', undefined, { Authorization: 'Bearer ' + token, 'X-Chave-Pedido': p.chave });
  assert.equal(junta.status, 200, JSON.stringify(junta.body));
  assert.equal((await pool.query('SELECT user_id FROM orders WHERE id = $1', [p.id])).rows[0].user_id, login.body.user.id);
  const repete = await http('POST', '/api/orders/' + p.id + '/vincular', undefined, { Authorization: 'Bearer ' + token, 'X-Chave-Pedido': p.chave });
  assert.equal(repete.status, 200, 'juntar de novo: já está na conta');
});

test('juntar pedido: conta com outro e-mail é recusada mesmo com a chave; sem login, 401', async () => {
  const outro = 'outro-email-' + SUF + '@teste.com';
  emails.push(outro);
  await http('POST', '/api/auth/register', { name: 'Outra Pessoa', email: outro, password: 'Senha_Outra_123' });
  const login = await http('POST', '/api/auth/login', { email: outro, password: 'Senha_Outra_123' });
  const p = await pedidoSemConta('dono-do-pedido-' + SUF + '@teste.com');
  const r = await http('POST', '/api/orders/' + p.id + '/vincular', undefined, { Authorization: 'Bearer ' + login.body.token, 'X-Chave-Pedido': p.chave });
  assert.equal(r.status, 403);
  assert.equal(r.body.error_code, 'email_diferente');
  assert.equal((await pool.query('SELECT user_id FROM orders WHERE id = $1', [p.id])).rows[0].user_id, null);
  assert.equal((await http('POST', '/api/orders/' + p.id + '/vincular', undefined, { 'X-Chave-Pedido': p.chave })).status, 401);
});

test('acompanhar pedido mostra o e-mail mascarado (a página diz para qual e-mail a conta seria criada)', async () => {
  const p = await pedidoSemConta('mascara-' + SUF + '@teste.com');
  const r = await http('GET', '/api/orders/acompanhar/' + p.id, undefined, { 'X-Chave-Pedido': p.chave });
  assert.equal(r.body.email_mascarado, 'ma***@teste.com');
  assert.equal(r.body.na_conta, false);
  assert.ok(!('customer_email' in r.body));
});
