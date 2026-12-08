import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../src/database/connection.js';
import { pedidoEmAndamento } from '../src/controllers/userController.js';

/* LGPD na "Minha conta": baixar meus dados (GET /api/users/me/dados) e excluir minha conta (DELETE /api/users/me),
   contra a API local e o banco real. Cria clientes próprios (e-mails lgpd-...@teste.local) e apaga tudo no fim. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const SUFIXO = Date.now().toString(36);
const SENHA = 'Senha_Teste_123';
const usuarios = {};
const pedidosCriados = [];

const email = (nome) => 'lgpd-' + nome + '-' + SUFIXO + '@teste.local';
const tokenDe = (u) => jwt.sign({ id: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' });

async function criarUsuario(nome, { google = false, role = 'customer' } = {}) {
  const senha = await bcrypt.hash(google ? 'aleatoria-' + Math.random() : SENHA, 4);
  const r = await pool.query(`
    INSERT INTO users (name, email, password, phone, cep, address, city, state, role, google_id)
    VALUES ($1, $2, $3, '31999990000', '30190922', 'Rua Teste, 1', 'Belo Horizonte', 'MG', $4, $5)
    RETURNING id, role, email
  `, ['Cliente ' + nome, email(nome), senha, role, google ? 'google-' + nome + '-' + SUFIXO : null]);
  usuarios[nome] = r.rows[0];
  return r.rows[0];
}

async function criarPedido(usuario, campos = {}) {
  const c = Object.assign({ status: 'delivered', payment_status: 'paid', payment_method: 'pix' }, campos);
  const r = await pool.query(`
    INSERT INTO orders (user_id, customer_name, customer_email, customer_phone, cpf, cep, address, city, state,
      subtotal, total, status, payment_status, payment_method, pix_order_id, pix_expires_at, delivery_type)
    VALUES ($1, 'Cliente Pedido', $2, '31999990000', '52998224725', '30190922', 'Rua Teste, 1', 'Belo Horizonte', 'MG',
      20, 20, $3, $4, $5, $6, $7, 'pickup')
    RETURNING id
  `, [usuario.id, usuario.email, c.status, c.payment_status, c.payment_method, c.pix_order_id || null, c.pix_expires_at || null]);
  const id = r.rows[0].id;
  pedidosCriados.push(id);
  await pool.query(`INSERT INTO order_items (order_id, item_name, unit_price, quantity, total) VALUES ($1, 'Molho Teste', 10, 2, 20)`, [id]);
  return id;
}

async function chamar(metodo, caminho, { token, corpo } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(API_BASE + caminho, { method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const texto = await res.text();
  let body = null;
  try { body = JSON.parse(texto); } catch { body = texto; }
  return { status: res.status, body, headers: res.headers };
}

const existe = async (id) => (await pool.query('SELECT 1 FROM users WHERE id = $1', [id])).rows.length === 1;

before(async () => {
  assert.ok(process.env.JWT_SECRET, 'JWT_SECRET ausente no server/.env');
  await criarUsuario('senha');
  await criarUsuario('google', { google: true });
  await criarUsuario('andamento');
  await criarUsuario('pix');
  await criarUsuario('outro');
  await criarUsuario('admin', { role: 'admin' });

  // cliente "senha": um pedido entregue, um Pix abandonado (sem QR Code valendo), carrinho e tentativas de login
  await criarPedido(usuarios.senha);
  await criarPedido(usuarios.senha, { status: 'pending', payment_status: 'pending' });
  const carrinho = await pool.query('INSERT INTO carts (user_id) VALUES ($1) RETURNING id', [usuarios.senha.id]);
  const produto = await pool.query('SELECT id FROM products ORDER BY id LIMIT 1');
  await pool.query('INSERT INTO cart_items (cart_id, product_id, quantity) VALUES ($1, $2, 3)', [carrinho.rows[0].id, produto.rows[0].id]);
  await pool.query('INSERT INTO login_attempts (email) VALUES ($1)', [usuarios.senha.email]);

  await criarPedido(usuarios.outro);
  await criarPedido(usuarios.andamento, { status: 'confirmed', payment_status: 'paid' });
  await criarPedido(usuarios.pix, { status: 'pending', payment_status: 'pending', pix_order_id: 'ORDTESTE' + SUFIXO, pix_expires_at: new Date(Date.now() + 30 * 60 * 1000) });
});

after(async () => {
  if (pedidosCriados.length) {
    await pool.query('DELETE FROM order_items WHERE order_id = ANY($1::int[])', [pedidosCriados]);
    await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidosCriados]);
  }
  await pool.query("DELETE FROM login_attempts WHERE email LIKE $1", ['lgpd-%-' + SUFIXO + '@teste.local']);
  await pool.query("DELETE FROM users WHERE email LIKE $1", ['lgpd-%-' + SUFIXO + '@teste.local']);
  await pool.end();
});

test('pedidoEmAndamento: pago e não entregue, ou com Pix/cartão que ainda pode ser pago', () => {
  const agora = Date.now();
  assert.equal(pedidoEmAndamento({ status: 'confirmed', payment_status: 'paid' }), true);
  assert.equal(pedidoEmAndamento({ status: 'shipped', payment_status: 'paid' }), true);
  assert.equal(pedidoEmAndamento({ status: 'ready_for_pickup', payment_status: 'paid' }), true);
  assert.equal(pedidoEmAndamento({ status: 'pending', payment_status: 'paid' }), true);
  for (const status of ['delivered', 'withdrawn', 'cancelled']) {
    assert.equal(pedidoEmAndamento({ status, payment_status: 'paid' }), false, status);
  }
  assert.equal(pedidoEmAndamento({ status: 'pending', payment_status: 'pending', payment_method: 'pix' }), false, 'Pix sem QR Code: abandonado');
  assert.equal(pedidoEmAndamento({ status: 'pending', payment_status: 'pending', payment_method: 'pix', pix_order_id: 'X', pix_expires_at: new Date(agora + 60000) }, agora), true, 'Pix valendo');
  assert.equal(pedidoEmAndamento({ status: 'pending', payment_status: 'pending', payment_method: 'pix', pix_order_id: 'X', pix_expires_at: new Date(agora - 60000) }, agora), false, 'Pix vencido');
  assert.equal(pedidoEmAndamento({ status: 'pending', payment_status: 'pending', payment_method: 'cartao', payment_external_id: '1', payment_mp_status: 'in_process' }), true, 'cartão em análise');
});

test('baixar meus dados: exige login', async () => {
  const r = await chamar('GET', '/api/users/me/dados');
  assert.equal(r.status, 401);
});

test('baixar meus dados: cadastro, pedidos com itens e carrinho do próprio cliente, como arquivo, sem senha', async () => {
  const r = await chamar('GET', '/api/users/me/dados', { token: tokenDe(usuarios.senha) });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="meus-dados-casa-so-pimenta-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.equal(r.headers.get('cache-control'), 'no-store');

  const d = r.body;
  assert.equal(d.cadastro.id, usuarios.senha.id);
  assert.equal(d.cadastro.email, usuarios.senha.email);
  assert.equal(d.cadastro.phone, '31999990000');
  assert.equal(d.cadastro.login_com_google, false);
  assert.ok(!('password' in d.cadastro) && !('google_id' in d.cadastro));
  assert.ok(!JSON.stringify(d).includes('$2'), 'nenhum hash de senha no arquivo');

  assert.equal(d.pedidos.length, 2);
  assert.ok(d.pedidos.every((p) => p.customer_email === usuarios.senha.email && p.cpf === '52998224725'));
  assert.deepEqual(d.pedidos[0].itens.map((i) => [i.item, i.quantidade]), [['Molho Teste', 2]]);
  for (const interno of ['payment_lock_token', 'payment_attempt_key', 'pix_qr_code_base64', 'pickup_code', 'user_id']) {
    assert.ok(!(interno in d.pedidos[0]), interno + ' não vai no arquivo');
  }
  assert.equal(d.carrinho.length, 1);
  assert.equal(d.carrinho[0].quantidade, 3);
  assert.ok(d.gerado_em && d.sobre);

  const google = await chamar('GET', '/api/users/me/dados', { token: tokenDe(usuarios.google) });
  assert.equal(google.body.cadastro.login_com_google, true);
  assert.deepEqual(google.body.pedidos, [], 'só os pedidos do próprio cliente');
});

test('excluir: sem confirmação, senha errada ou "EXCLUIR" numa conta com senha são recusados e nada muda', async () => {
  const token = tokenDe(usuarios.senha);
  const sem = await chamar('DELETE', '/api/users/me', { token, corpo: {} });
  assert.equal(sem.status, 400);
  assert.equal(sem.body.code, 'confirmacao_obrigatoria');

  const errada = await chamar('DELETE', '/api/users/me', { token, corpo: { senha: 'outra-senha' } });
  assert.equal(errada.status, 403, 'senha errada não é 401 (o site não desloga por isso)');
  assert.equal(errada.body.code, 'senha_incorreta');

  const texto = await chamar('DELETE', '/api/users/me', { token, corpo: { confirmacao: 'EXCLUIR' } });
  assert.equal(texto.status, 400);
  assert.equal(texto.body.code, 'senha_obrigatoria');

  assert.equal(await existe(usuarios.senha.id), true);
});

test('excluir: administrador não se exclui por aqui', async () => {
  const r = await chamar('DELETE', '/api/users/me', { token: tokenDe(usuarios.admin), corpo: { senha: SENHA } });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'admin_nao_exclui');
  assert.equal(await existe(usuarios.admin.id), true);
});

test('excluir: pedido pago ainda não entregue ou Pix que ainda pode ser pago seguram a exclusão', async () => {
  const andamento = await chamar('DELETE', '/api/users/me', { token: tokenDe(usuarios.andamento), corpo: { senha: SENHA } });
  assert.equal(andamento.status, 409);
  assert.equal(andamento.body.code, 'pedido_em_andamento');
  assert.equal(andamento.body.pedidos.length, 1);
  assert.match(andamento.body.message, /#\d+/);
  assert.equal(await existe(usuarios.andamento.id), true);

  const pix = await chamar('DELETE', '/api/users/me', { token: tokenDe(usuarios.pix), corpo: { senha: SENHA } });
  assert.equal(pix.status, 409);
  assert.equal(await existe(usuarios.pix.id), true);

  // depois de entregue, pode
  await pool.query("UPDATE orders SET status = 'delivered' WHERE user_id = $1", [usuarios.andamento.id]);
  const depois = await chamar('DELETE', '/api/users/me', { token: tokenDe(usuarios.andamento), corpo: { senha: SENHA } });
  assert.equal(depois.status, 200);
});

test('excluir com a senha: apaga o cadastro, carrinho e tentativas de login; os pedidos ficam guardados sem a conta', async () => {
  const u = usuarios.senha;
  const token = tokenDe(u);
  const r = await chamar('DELETE', '/api/users/me', { token, corpo: { senha: SENHA } });
  assert.equal(r.status, 200);
  assert.equal(r.body.pedidos_guardados, 2);
  assert.match(r.headers.get('set-cookie') || '', /csp_admin_token=;/, 'cookie de sessão apagado');

  assert.equal(await existe(u.id), false);
  assert.equal((await pool.query('SELECT 1 FROM carts WHERE user_id = $1', [u.id])).rows.length, 0);
  assert.equal((await pool.query('SELECT 1 FROM login_attempts WHERE email = $1', [u.email])).rows.length, 0);

  // pedidos: guardados (obrigação fiscal), com os dados da compra, mas sem vínculo com login
  const pedidos = await pool.query('SELECT user_id, customer_email, cpf, total FROM orders WHERE customer_email = $1', [u.email]);
  assert.equal(pedidos.rows.length, 2);
  assert.ok(pedidos.rows.every((p) => p.user_id === null && p.cpf === '52998224725'));

  // o token antigo não serve para mais nada (401 com sessões revogáveis; sem elas, nada a mostrar)
  const dados = await chamar('GET', '/api/users/me/dados', { token });
  assert.ok([401, 404].includes(dados.status), 'veio ' + dados.status);
  const meus = await chamar('GET', '/api/orders/my', { token });
  assert.ok(meus.status === 401 || (meus.status === 200 && meus.body.orders.length === 0), 'pedidos não aparecem mais: ' + meus.status);

  // nem a senha antiga entra (429: o limite de logins por IP, dividido com outros testes, já estourou)
  const login = await chamar('POST', '/api/auth/login', { corpo: { email: u.email, password: SENHA } });
  assert.ok([401, 429].includes(login.status), 'login veio ' + login.status);

  // pedidos do outro cliente continuam com ele
  assert.equal((await pool.query('SELECT 1 FROM orders WHERE user_id = $1', [usuarios.outro.id])).rows.length, 1);
});

test('conta do login com Google (sem senha conhecida): confirma digitando EXCLUIR', async () => {
  const u = usuarios.google;
  const r = await chamar('DELETE', '/api/users/me', { token: tokenDe(u), corpo: { confirmacao: ' excluir ' } });
  assert.equal(r.status, 200);
  assert.equal(await existe(u.id), false);
  assert.equal((await pool.query('SELECT 1 FROM users WHERE google_id = $1', ['google-google-' + SUFIXO])).rows.length, 0, 'vínculo com o Google apagado');
});

test('mesmo e-mail pode criar uma conta nova, que começa sem os pedidos antigos', async () => {
  const u = usuarios.senha;
  const r = await chamar('POST', '/api/auth/register', { corpo: { name: 'Nova', email: u.email, password: SENHA } });
  assert.equal(r.status, 201);
  const novo = (await pool.query('SELECT id, role FROM users WHERE email = $1', [u.email])).rows[0];
  assert.notEqual(novo.id, u.id);
  const meus = await chamar('GET', '/api/orders/my', { token: tokenDe(novo) });
  assert.equal(meus.status, 200);
  assert.deepEqual(meus.body.orders, []);
});
