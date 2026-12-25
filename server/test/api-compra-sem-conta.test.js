import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { pool } from '../src/database/connection.js';
import { usarMercadoPagoSimulado } from '../src/services/mercadoPago.js';
import { processPix, getPaymentStatus } from '../src/controllers/paymentController.js';
import {
  novoNonce, chaveDoPedido, chaveConfere, acessoAoPedido, linkAcompanharPedido, CABECALHO_CHAVE
} from '../src/utils/acessoPedido.js';
import { servicosDosCorreios, chaveDaCotacao } from '../src/controllers/shippingController.js';
import { orderStatusChangeEmail, customerOrderConfirmationEmail } from '../src/utils/emailTemplates.js';

/* Compra sem conta (visitante): chave secreta de cada pedido, rotas de frete/cupom/pagamento sem login
   e a página "acompanhar pedido". Contra a API local (HTTP) e chamando o controller de pagamento direto
   com o Mercado Pago SIMULADO. Pedidos e cupons criados aqui ("Teste Sem Conta") são apagados no fim. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const SUFIXO = String(Date.now()).slice(-6);
const NOME = 'Teste Sem Conta';
const CPF = '52998224725';
const pedidos = [];
const cupons = [];
let produto = null;
let tokenCliente = '';
let clienteId = null;

// IPs de teste (faixa reservada para testes de rede): o limite de 10 pedidos/min por IP protege a loja,
// mas aqui faria a suíte esperar a janela virar. A API confia em 1 proxy (X-Forwarded-For).
let ipsUsados = 0;
const proximoIp = () => '198.18.0.' + (ipsUsados++ % 250 + 1);

function http(metodo, caminho, corpo, cabecalhos = {}) {
  return fetch(API_BASE + caminho, {
    method: metodo,
    headers: Object.assign({ 'Content-Type': 'application/json', 'X-Forwarded-For': proximoIp() }, cabecalhos),
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
}

function pedidoDeVisitante(extra = {}) {
  return Object.assign({
    customer_name: NOME,
    customer_email: 'visitante' + SUFIXO + '@teste.com',
    customer_phone: '(11) 98888-' + SUFIXO.slice(-4),
    cpf: CPF,
    delivery_type: 'pickup',
    payment_method: 'pix',
    items: [{ product_id: produto.id, quantity: 1 }]
  }, extra);
}

async function criarPedido(corpo, cabecalhos) {
  const r = await http('POST', '/api/orders', corpo, cabecalhos);
  if (r.body && r.body.order && r.body.order.id) pedidos.push(r.body.order.id);
  return r;
}

before(async () => {
  const p = await pool.query("SELECT id FROM products WHERE is_active = 1 AND stock = true ORDER BY id LIMIT 1");
  produto = p.rows[0];
  assert.ok(produto, 'precisa de um produto ativo com estoque');
  // cliente de teste próprio (apagado no fim), com sessão válida
  const u = await pool.query(`
    INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', 'customer') RETURNING id, session_version
  `, [NOME, 'cliente-sem-conta-' + SUFIXO + '@teste.com']);
  clienteId = u.rows[0].id;
  tokenCliente = jwt.sign({ id: clienteId, role: 'customer', sv: u.rows[0].session_version }, process.env.JWT_SECRET, { expiresIn: '10m' });
});

after(async () => {
  usarMercadoPagoSimulado(null);
  if (pedidos.length) await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidos]);
  if (cupons.length) await pool.query('DELETE FROM coupons WHERE id = ANY($1::int[])', [cupons]);
  if (clienteId) await pool.query('DELETE FROM users WHERE id = $1', [clienteId]);
  await pool.end();
});

/* ---------------------------------------------------------------- regras puras */

test('chave do pedido: 43 caracteres, muda com o id e com o nonce, confere em tempo constante', () => {
  const nonce = novoNonce();
  const chave = chaveDoPedido(10, nonce);
  assert.match(chave, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(chave, chaveDoPedido(10, nonce), 'sempre a mesma para o mesmo pedido');
  assert.notEqual(chave, chaveDoPedido(11, nonce));
  assert.notEqual(chave, chaveDoPedido(10, novoNonce()));
  const pedido = { id: 10, guest_access_nonce: nonce };
  assert.equal(chaveConfere(pedido, chave), true);
  assert.equal(chaveConfere(pedido, chave.slice(0, -1) + (chave.endsWith('A') ? 'B' : 'A')), false);
  for (const ruim of ['', 'x', chave + 'x', null, undefined, 123]) assert.equal(chaveConfere(pedido, ruim), false, String(ruim));
  assert.equal(chaveConfere({ id: 10, guest_access_nonce: null }, chave), false, 'pedido sem nonce não aceita chave');
});

test('acessoAoPedido: conta só com o dono logado; visitante só com a chave; antigo sem dono só logado; admin tudo', () => {
  const nonce = novoNonce();
  const visitante = { id: 50, user_id: null, guest_access_nonce: nonce };
  const conta = { id: 51, user_id: 7, guest_access_nonce: null };
  const antigo = { id: 52, user_id: null, guest_access_nonce: null };
  const req = (user, chave) => ({ user, headers: chave ? { 'x-chave-pedido': chave } : {} });
  const chave = chaveDoPedido(50, nonce);

  assert.equal(acessoAoPedido(req(null, chave), visitante), 'ok');
  assert.equal(acessoAoPedido(req(null, null), visitante), 'negado');
  assert.equal(acessoAoPedido(req(null, chaveDoPedido(51, nonce)), visitante), 'negado', 'chave de outro pedido');
  assert.equal(acessoAoPedido(req({ id: 7, role: 'customer' }, null), visitante), 'negado', 'outro cliente logado sem a chave');

  assert.equal(acessoAoPedido(req({ id: 7, role: 'customer' }), conta), 'ok');
  assert.equal(acessoAoPedido(req({ id: 8, role: 'customer' }), conta), 'negado');
  assert.equal(acessoAoPedido(req(null, chave), conta), 'sessao', 'pedido de conta sem login: entrar de novo');

  assert.equal(acessoAoPedido(req({ id: 8, role: 'customer' }), antigo), 'ok', 'regra de antes');
  assert.equal(acessoAoPedido(req(null), antigo), 'sessao');

  for (const p of [visitante, conta, antigo]) assert.equal(acessoAoPedido(req({ id: 1, role: 'admin' }), p), 'ok');
  // a chave também chega por req.get (Express)
  assert.equal(acessoAoPedido({ user: null, get: (h) => (h === CABECALHO_CHAVE ? chave : undefined) }, visitante), 'ok');
});

test('link "Acompanhar pedido": visitante leva a chave depois do #; pedido de conta, sem chave', () => {
  const nonce = novoNonce();
  const anterior = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = 'https://www.casasopimenta.com.br/site/pages/index.html';
  try {
    assert.equal(linkAcompanharPedido({ id: 9, user_id: 3 }), 'https://www.casasopimenta.com.br/site/pages/pedidos/detalhe/index.html?id=9');
    assert.equal(linkAcompanharPedido({ id: 9, user_id: null, guest_access_nonce: nonce }),
      'https://www.casasopimenta.com.br/site/pages/pedidos/detalhe/index.html?id=9#chave=' + chaveDoPedido(9, nonce));
  } finally {
    if (anterior === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = anterior;
  }
});

test('e-mails: confirmação e mudança de status do visitante trazem o link com a chave', () => {
  const nonce = novoNonce();
  const pedido = { id: 77, user_id: null, guest_access_nonce: nonce, customer_name: 'Ana', status: 'shipped' };
  const htmlStatus = orderStatusChangeEmail(pedido, 'confirmed', 'shipped');
  assert.ok(htmlStatus.includes('#chave=' + chaveDoPedido(77, nonce)));
  const htmlConta = orderStatusChangeEmail({ id: 78, user_id: 4, customer_name: 'Bia' }, 'confirmed', 'shipped');
  assert.ok(htmlConta.includes('detalhe/index.html?id=78"') && !htmlConta.includes('#chave='));
  const conf = customerOrderConfirmationEmail({
    id: 77, customer_name: 'Ana', payment_method: 'pix', delivery_type: 'pickup', items: [], total: 10,
    acompanhar_url: 'https://x/site/pages/pedidos/detalhe/index.html?id=77#chave=abc'
  });
  assert.ok(conf.includes('Acompanhar pedido') && conf.includes('#chave=abc') && conf.includes('sem precisar de cadastro'));
});

test('frete: PAC e SEDEX reconhecidos pela mesma regra; cotação guardada por CEP + peso', () => {
  const opcoes = servicosDosCorreios([
    { id: 1, name: 'PAC', price: '22.50', delivery_time: 7, company: { name: 'Correios' } },
    { id: 2, name: 'SEDEX', price: '41.90', delivery_time: 2, company: { name: 'Correios' } },
    { id: 3, name: '.Package', price: '15.00' },
    { name: 'PAC', price: '19.00' },
    { id: 4, name: 'PAC Mini', error: 'Peso excedido' }
  ]);
  assert.deepEqual(opcoes.map((o) => [o.service, o.price]), [['PAC', 22.5], ['SEDEX', 41.9], ['PAC', 19]], '.Package (id 3) não é PAC; sem id, vale o nome');
  assert.notEqual(chaveDaCotacao('30190-922', 0.5), chaveDaCotacao('30190922', 2.5), 'peso diferente, cotação diferente');
  assert.equal(chaveDaCotacao('30190-922', 0.5), chaveDaCotacao('30190922', 0.5));
});

/* ---------------------------------------------------------------- HTTP: pedido de visitante */

test('visitante: pedido sem e-mail válido é recusado; com e-mail ganha a chave (só nesta resposta)', async () => {
  const semEmail = await criarPedido(pedidoDeVisitante({ customer_email: '' }));
  assert.equal(semEmail.status, 400);
  assert.match(semEmail.body.message, /e-mail válido/);
  const emailRuim = await criarPedido(pedidoDeVisitante({ customer_email: 'nao-e-email' }));
  assert.equal(emailRuim.status, 400);

  const r = await criarPedido(pedidoDeVisitante());
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.order.access_key, /^[A-Za-z0-9_-]{43}$/);
  const banco = (await pool.query('SELECT user_id, guest_access_nonce FROM orders WHERE id = $1', [r.body.order.id])).rows[0];
  assert.equal(banco.user_id, null);
  assert.ok(banco.guest_access_nonce, 'nonce gravado');
  assert.ok(!JSON.stringify(banco).includes(r.body.order.access_key), 'o banco não guarda a chave');
});

test('cliente logado: pedido continua como antes, sem chave', async () => {
  const r = await criarPedido(pedidoDeVisitante({ customer_email: '' }), { Authorization: 'Bearer ' + tokenCliente });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.order.access_key, undefined);
  const banco = (await pool.query('SELECT user_id, guest_access_nonce FROM orders WHERE id = $1', [r.body.order.id])).rows[0];
  assert.equal(banco.user_id, clienteId);
  assert.equal(banco.guest_access_nonce, null);
});

test('acompanhar pedido: só com a chave certa; sem chave, chave errada ou pedido de conta = 404', async () => {
  const r = await criarPedido(pedidoDeVisitante());
  const id = r.body.order.id;
  const chave = r.body.order.access_key;

  const ok = await http('GET', '/api/orders/acompanhar/' + id, undefined, { 'X-Chave-Pedido': chave });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.id, id);
  assert.equal(ok.body.visitante, true);
  assert.ok(Array.isArray(ok.body.items) && ok.body.items.length === 1);
  for (const segredo of ['guest_access_nonce', 'customer_email', 'customer_phone', 'payment_lock_until', 'user_id', 'pix_qr_code']) {
    assert.ok(!(segredo in ok.body), segredo + ' não sai na resposta');
  }

  const outra = await criarPedido(pedidoDeVisitante());
  for (const [cab, motivo] of [[{}, 'sem chave'], [{ 'X-Chave-Pedido': 'x'.repeat(43) }, 'chave errada'], [{ 'X-Chave-Pedido': outra.body.order.access_key }, 'chave de outro pedido']]) {
    const n = await http('GET', '/api/orders/acompanhar/' + id, undefined, cab);
    assert.equal(n.status, 404, motivo);
  }
  assert.equal((await http('GET', '/api/orders/acompanhar/abc', undefined, { 'X-Chave-Pedido': chave })).status, 404);
});

test('frete pelo CEP sem login: não pede mais conta (CEP inválido responde 400, não 401)', async () => {
  const r = await http('POST', '/api/orders/calculate-shipping', { cep: '123', cart: [{ product_id: produto.id, quantity: 1 }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /CEP inválido/);
  const ruim = await http('POST', '/api/orders/calculate-shipping', { cep: '30190922', cart: 'nao-e-lista' });
  assert.equal(ruim.status, 400);
});

test('cupom sem login: valida; visitante que já usou (mesmo e-mail em pedido pago) é recusado', async () => {
  const codigo = 'SEMCONTA' + SUFIXO;
  const c = await pool.query(`
    INSERT INTO coupons (code, discount_type, discount_value, is_active, allowed_payment_methods)
    VALUES ($1, 'percentage', 10, 1, '{pix,cartao}') RETURNING id
  `, [codigo]);
  cupons.push(c.rows[0].id);

  const valido = await http('POST', '/api/coupons/validate', { code: codigo, subtotal: 100, email: 'novo' + SUFIXO + '@teste.com' });
  assert.equal(valido.status, 200, JSON.stringify(valido.body));
  assert.equal(valido.body.success, true);

  const email = 'usou' + SUFIXO + '@teste.com';
  const pago = await pool.query(`
    INSERT INTO orders (customer_name, customer_email, customer_phone, subtotal, delivery_fee, total, payment_method,
      delivery_type, coupon_id, coupon_code, payment_status, status)
    VALUES ($1, $2, '11911112222', 100, 0, 90, 'pix', 'pickup', $3, $4, 'paid', 'confirmed') RETURNING id
  `, [NOME, email, c.rows[0].id, codigo]);
  pedidos.push(pago.rows[0].id);
  const usado = await http('POST', '/api/coupons/validate', { code: codigo, subtotal: 100, email: email.toUpperCase() });
  assert.equal(usado.status, 400);
  assert.equal(usado.body.success, false);
  assert.equal(usado.body.error_code, 'coupon_already_used');
});

/* ---------------------------------------------------------------- pagamento de visitante (controller) */

function mpSimulado() {
  let n = Date.now() % 1e8;
  const ordens = new Map();
  return {
    async criarOrdemPix({ body }) {
      const id = 'ORDSEMCONTA' + (++n);
      const o = {
        id, status: 'action_required', external_reference: body.external_reference, total_amount: body.total_amount,
        transactions: { payments: [{ id: 'PAYSC' + n, status: 'action_required', amount: body.transactions.payments[0].amount,
          date_of_expiration: new Date(Date.now() + 3600e3).toISOString(),
          payment_method: { id: 'pix', qr_code: 'pix-' + n, qr_code_base64: 'QQ==', ticket_url: 'https://mp.teste/' + n } }] }
      };
      ordens.set(id, o);
      return JSON.parse(JSON.stringify(o));
    },
    async buscarOrdem(id) {
      const o = ordens.get(String(id));
      if (!o) throw Object.assign(new Error('not found'), { status: 404 });
      return JSON.parse(JSON.stringify(o));
    },
    async cancelarOrdem() { return {}; },
    async pesquisarPagamentos() { return { results: [] }; },
    async buscarPagamento() { throw Object.assign(new Error('not found'), { status: 404 }); }
  };
}

async function chamar(handler, { body = {}, params = {}, user = null, chave = null } = {}) {
  const headers = chave ? { 'x-chave-pedido': chave } : {};
  const req = { body, params, query: {}, user, headers, get: (h) => headers[String(h).toLowerCase()] };
  const res = { statusCode: 200, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, set() { return this; } };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

test('Pix de visitante: só com a chave do pedido; status do pagamento também', async () => {
  usarMercadoPagoSimulado(mpSimulado());
  const r = await criarPedido(pedidoDeVisitante());
  const id = r.body.order.id;
  const chave = r.body.order.access_key;
  const corpo = { orderId: id, email: 'visitante' + SUFIXO + '@teste.com', cpf: CPF };

  const semChave = await chamar(processPix, { body: corpo });
  assert.equal(semChave.status, 403);
  const outroLogado = await chamar(processPix, { body: corpo, user: { id: 999999, role: 'customer' } });
  assert.equal(outroLogado.status, 403, 'cliente logado sem a chave não paga pedido de visitante');

  const comChave = await chamar(processPix, { body: corpo, chave });
  assert.equal(comChave.status, 200, JSON.stringify(comChave.body));
  assert.ok(comChave.body.paymentId && comChave.body.qrCode);

  const statusSemChave = await chamar(getPaymentStatus, { params: { paymentId: comChave.body.paymentId } });
  assert.equal(statusSemChave.status, 404);
  const statusComChave = await chamar(getPaymentStatus, { params: { paymentId: comChave.body.paymentId }, chave });
  assert.equal(statusComChave.status, 200, JSON.stringify(statusComChave.body));
});

test('pedido de conta sem login (sessão vencida) responde 401 session_expired, como antes', async () => {
  usarMercadoPagoSimulado(mpSimulado());
  const o = await pool.query(`
    INSERT INTO orders (user_id, customer_name, customer_email, customer_phone, subtotal, delivery_fee, total, payment_method, delivery_type)
    VALUES ($1, $2, 'conta@teste.com', '11999990000', 100, 0, 100, 'pix', 'pickup') RETURNING id
  `, [clienteId, NOME]);
  pedidos.push(o.rows[0].id);
  const r = await chamar(processPix, { body: { orderId: o.rows[0].id, email: 'conta@teste.com', cpf: CPF } });
  assert.equal(r.status, 401);
  assert.equal(r.body.session_expired, true);
});
