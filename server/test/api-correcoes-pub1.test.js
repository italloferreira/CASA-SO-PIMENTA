import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/database/connection.js';
import { usarMercadoPagoSimulado } from '../src/services/mercadoPago.js';
import { usarEnvioSimulado } from '../src/utils/mailer.js';
import { registrarPagamento, infoDaOrdem } from '../src/controllers/paymentController.js';
import { cancelMyOrder, updateOrderStatus, createOrder } from '../src/controllers/orderController.js';
import { validarRastreio } from '../src/utils/rastreio.js';
import { clientePodeCancelar, temPixEmAberto } from '../src/services/cancelamentoSeguro.js';

/* Publicação 1: rastreio validado no servidor, cancelamento seguro (Pix encerrado no Mercado Pago antes)
   e e-mails certos ("falta pagar o Pix", nada no cartão, "Pagamento confirmado" uma vez só).
   Controllers chamados direto, banco de verdade, Mercado Pago e e-mail SIMULADOS (nada sai daqui).
   Pedidos e o cliente criados aqui ("Teste Pub1") são apagados no fim. */

const NOME = 'Teste Pub1';
const SUF = String(Date.now()).slice(-6);
const pedidos = [];
let clienteId = null;
let produto = null;
let emails = [];
let mp = null;

/* ---------------- Mercado Pago simulado (só o Pix por Orders) ---------------- */
function mpSimulado() {
  const s = {
    ordens: new Map(),
    chamadas: [],
    foraDoAr: false,
    pagarAoCancelar: false, // o cliente paga no exato momento do cancelamento
    criar(id, valor) {
      const o = {
        id, status: 'action_required', total_amount: String(valor),
        transactions: { payments: [{ id: 'PAY' + id, status: 'action_required', status_detail: 'waiting_transfer', amount: String(valor),
          payment_method: { id: 'pix', type: 'bank_transfer' } }] }
      };
      s.ordens.set(id, o);
      return o;
    },
    pagar(id) {
      const o = s.ordens.get(id);
      o.status = 'processed';
      Object.assign(o.transactions.payments[0], { status: 'processed', status_detail: 'accredited', paid_amount: o.transactions.payments[0].amount });
      o.total_paid_amount = o.transactions.payments[0].amount;
    },
    async buscarOrdem(id) {
      s.chamadas.push({ op: 'buscarOrdem', id });
      if (s.foraDoAr) throw Object.assign(new Error('timeout'), { status: 503 });
      const o = s.ordens.get(String(id));
      if (!o) throw Object.assign(new Error('Order not found'), { status: 404 });
      return JSON.parse(JSON.stringify(o));
    },
    async cancelarOrdem(id) {
      s.chamadas.push({ op: 'cancelarOrdem', id });
      if (s.foraDoAr) throw Object.assign(new Error('timeout'), { status: 503 });
      const o = s.ordens.get(String(id));
      if (s.pagarAoCancelar) { s.pagar(id); throw Object.assign(new Error('Order cannot be canceled'), { status: 409 }); }
      o.status = 'canceled';
      o.transactions.payments[0].status = 'canceled';
      return JSON.parse(JSON.stringify(o));
    },
    feitas(op) { return s.chamadas.filter((c) => c.op === op); }
  };
  return s;
}

/* ---------------- chamadas aos controllers ---------------- */
async function chamar(handler, { params = {}, body = {}, user = null } = {}) {
  const req = { params, body, user, query: {}, headers: {}, get: () => undefined };
  const res = {
    statusCode: 200, body: undefined,
    status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, set() { return this; }
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

async function novoPedido(campos = {}) {
  const base = Object.assign({
    user_id: clienteId, customer_name: NOME, customer_email: 'pub1-' + SUF + '@teste.com', customer_phone: '11955554444',
    subtotal: 100, delivery_fee: 0, total: 100, payment_method: 'pix', delivery_type: 'pickup', status: 'pending', payment_status: 'pending'
  }, campos);
  const cols = Object.keys(base);
  const r = await pool.query(
    'INSERT INTO orders (' + cols.join(', ') + ') VALUES (' + cols.map((_, i) => '$' + (i + 1)).join(', ') + ') RETURNING id',
    cols.map((c) => base[c])
  );
  pedidos.push(r.rows[0].id);
  return r.rows[0].id;
}

async function pedidoComPixAberto(extra = {}) {
  const pix = 'ORDPUB1' + SUF + pedidos.length;
  const id = await novoPedido(Object.assign({ pix_order_id: pix }, extra));
  await pool.query("UPDATE orders SET pix_expires_at = NOW() + interval '50 minutes' WHERE id = $1", [id]);
  const o = mp.criar(pix, 100);
  o.external_reference = String(id);
  return { id, pix };
}

const pedido = async (id) => (await pool.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];
const cancelarComoCliente = (id) => chamar(cancelMyOrder, { params: { id: String(id) }, user: { id: clienteId, role: 'customer' } });
const statusComoAdmin = (id, body) => chamar(updateOrderStatus, { params: { id: String(id) }, body, user: { id: 1, role: 'admin' } });

before(async () => {
  const u = await pool.query(
    "INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', 'customer') RETURNING id",
    [NOME, 'cliente-pub1-' + SUF + '@teste.com']
  );
  clienteId = u.rows[0].id;
  produto = (await pool.query('SELECT id FROM products WHERE is_active = 1 AND stock = true ORDER BY id LIMIT 1')).rows[0];
  usarEnvioSimulado((m) => { emails.push(m); });
});

beforeEach(() => {
  mp = mpSimulado();
  usarMercadoPagoSimulado(mp);
  emails = [];
});

after(async () => {
  usarMercadoPagoSimulado(null);
  usarEnvioSimulado(null);
  if (pedidos.length) await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidos]);
  if (clienteId) {
    await pool.query('DELETE FROM orders WHERE user_id = $1', [clienteId]);
    await pool.query('DELETE FROM users WHERE id = $1', [clienteId]);
  }
  await pool.end();
});

/* ---------------------------------------------------------------- item 4: rastreio */

test('rastreio: código só letras/números/traço; link só http(s) completo; vazio é "não informado"', () => {
  assert.deepEqual(validarRastreio({ tracking_code: ' AA123456789BR ', tracking_url: 'https://rastreamento.correios.com.br/app/index.php' }),
    { ok: true, codigo: 'AA123456789BR', url: 'https://rastreamento.correios.com.br/app/index.php' });
  assert.deepEqual(validarRastreio({ tracking_code: '', tracking_url: '  ' }), { ok: true, codigo: null, url: null });
  assert.deepEqual(validarRastreio({}), { ok: true, codigo: null, url: null });
  for (const codigo of ['AA 123', '<script>', 'x'.repeat(41), '-ABC', 'AB"C']) {
    assert.equal(validarRastreio({ tracking_code: codigo }).ok, false, codigo);
  }
  for (const url of ['javascript:alert(1)', 'data:text/html,oi', 'ftp://x.com/a', 'www.correios.com.br', 'https://x .com', 'https://localhost/x', 'https://a.com/' + 'x'.repeat(500)]) {
    assert.equal(validarRastreio({ tracking_url: url }).ok, false, url);
  }
  assert.equal(validarRastreio({ tracking_url: 'http://melhorrastreio.com.br/rastreio/AA123' }).ok, true);
});

test('rastreio: admin marcando "enviado" com link perigoso é recusado e nada muda; link certo é gravado', async () => {
  const id = await novoPedido({ status: 'confirmed', payment_status: 'paid', delivery_type: 'delivery', cep: '30190922' });
  const ruim = await statusComoAdmin(id, { status: 'shipped', tracking_code: 'AA123456789BR', tracking_url: 'javascript:alert(1)' });
  assert.equal(ruim.status, 400);
  assert.match(ruim.body.message, /Link de rastreio inválido/);
  assert.equal((await pedido(id)).status, 'confirmed');

  const bom = await statusComoAdmin(id, { status: 'shipped', tracking_code: 'AA123456789BR', tracking_url: 'https://www.linkcorreios.com.br/AA123456789BR' });
  assert.equal(bom.status, 200, JSON.stringify(bom.body));
  const o = await pedido(id);
  assert.equal(o.status, 'shipped');
  assert.equal(o.tracking_code, 'AA123456789BR');
  assert.equal(o.tracking_url, 'https://www.linkcorreios.com.br/AA123456789BR');
});

/* ---------------------------------------------------------------- item 1: cancelamento seguro */

test('regra do cliente: só pendente e não pago; pago, em conferência ou cartão em análise fala com a loja', () => {
  const base = { id: 9, status: 'pending', payment_status: 'pending', payment_method: 'pix' };
  assert.equal(clientePodeCancelar(base).pode, true);
  for (const extra of [{ status: 'confirmed', payment_status: 'paid' }, { payment_review: 'valor_divergente' }, { payment_attempt_key: 'k' },
    { payment_method: 'cartao', payment_mp_status: 'in_process' }, { status: 'shipped' }]) {
    const r = clientePodeCancelar(Object.assign({}, base, extra));
    assert.equal(r.pode, false, JSON.stringify(extra));
    assert.equal(r.codigo, 'cancel_contact_store');
    assert.match(r.mensagem, /fale com a loja pelo WhatsApp/);
  }
  assert.equal(clientePodeCancelar(Object.assign({}, base, { status: 'cancelled' })).codigo, 'already_cancelled');
  assert.equal(temPixEmAberto(Object.assign({}, base, { pix_order_id: 'ORD1' })), true);
  assert.equal(temPixEmAberto(base), false, 'sem Pix gerado: nada a encerrar no Mercado Pago');
});

test('cliente cancela pedido com Pix aberto: o Pix é cancelado no Mercado Pago antes, e o pedido na loja', async () => {
  const { id, pix } = await pedidoComPixAberto();
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(mp.feitas('cancelarOrdem').length, 1);
  assert.equal(mp.ordens.get(pix).status, 'canceled', 'QR Code não pode mais ser pago');
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.payment_lock_until, null, 'trava liberada');
});

test('cliente cancela, mas o Pix tinha acabado de ser pago: NÃO cancela, o pedido vira pago e o e-mail de confirmação sai', async () => {
  const { id, pix } = await pedidoComPixAberto();
  mp.pagar(pix);
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 409);
  assert.equal(r.body.error_code, 'order_already_paid');
  const o = await pedido(id);
  assert.notEqual(o.status, 'cancelled');
  assert.equal(o.payment_status, 'paid');
  assert.equal(emails.filter((m) => /Pagamento confirmado/.test(m.subject)).length, 1);
});

test('pago no exato momento do cancelamento no Mercado Pago: não cancela', async () => {
  const { id } = await pedidoComPixAberto();
  mp.pagarAoCancelar = true;
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 409);
  assert.equal((await pedido(id)).payment_status, 'paid');
});

test('Mercado Pago fora do ar: não cancela nada e pede para tentar de novo', async () => {
  const { id } = await pedidoComPixAberto();
  mp.foraDoAr = true;
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 503);
  assert.equal(r.body.error_code, 'payment_check_unavailable');
  const o = await pedido(id);
  assert.equal(o.status, 'pending');
  assert.equal(o.payment_lock_until, null, 'trava liberada');
});

test('pagamento sendo processado agora (trava ativa): não cancela', async () => {
  const { id } = await pedidoComPixAberto();
  await pool.query("UPDATE orders SET payment_lock_token = 'outro', payment_lock_until = NOW() + interval '1 minute' WHERE id = $1", [id]);
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 409);
  assert.equal(r.body.error_code, 'payment_in_progress');
  assert.equal((await pedido(id)).status, 'pending');
  assert.equal(mp.chamadas.length, 0);
});

test('pedido pago: o cliente não cancela pelo site (400 com "fale com a loja")', async () => {
  const id = await novoPedido({ status: 'confirmed', payment_status: 'paid' });
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 400);
  assert.equal(r.body.error_code, 'cancel_contact_store');
  assert.equal((await pedido(id)).status, 'confirmed');
});

test('pedido sem Pix gerado: cancela direto, sem chamar o Mercado Pago', async () => {
  const id = await novoPedido();
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(mp.chamadas.length, 0);
  assert.equal((await pedido(id)).status, 'cancelled');
});

test('pedido de outro cliente: 404', async () => {
  const id = await novoPedido({ user_id: null });
  const r = await cancelarComoCliente(id);
  assert.equal(r.status, 404);
});

test('admin cancela pedido com Pix aberto: também encerra o Pix no Mercado Pago antes', async () => {
  const { id, pix } = await pedidoComPixAberto();
  const r = await statusComoAdmin(id, { status: 'cancelled' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(mp.ordens.get(pix).status, 'canceled');
  assert.equal((await pedido(id)).status, 'cancelled');

  const pago = await pedidoComPixAberto();
  mp.pagar(pago.pix);
  const r2 = await statusComoAdmin(pago.id, { status: 'cancelled' });
  assert.equal(r2.status, 409, 'o cliente acabou de pagar: não cancela sem estorno');
  assert.equal((await pedido(pago.id)).payment_status, 'paid');
});

/* ---------------------------------------------------------------- item 2: e-mails */

test('pagamento aprovado: "Pagamento confirmado" ao cliente e "Pedido pago" à loja, uma vez só mesmo com avisos repetidos', async () => {
  const { id, pix } = await pedidoComPixAberto({ user_id: null, guest_access_nonce: 'nonce-teste-pub1-' + SUF });
  mp.pagar(pix);
  const info = infoDaOrdem(await mp.buscarOrdem(pix));
  await registrarPagamento(id, info);
  await registrarPagamento(id, info);
  await Promise.all([registrarPagamento(id, info), registrarPagamento(id, info)]);
  const cliente = emails.filter((m) => m.to === 'pub1-' + SUF + '@teste.com');
  const loja = emails.filter((m) => /Pedido #\d+ pago/.test(m.subject));
  assert.equal(cliente.length, 1, 'um e-mail para o cliente');
  assert.match(cliente[0].subject, /Pagamento confirmado: pedido #\d+/);
  assert.match(cliente[0].html, /Recebemos o pagamento do seu pedido/);
  assert.match(cliente[0].html, /#chave=/, 'pedido sem conta: link de acompanhar com a chave');
  assert.equal(loja.length, 1, 'um e-mail para a loja');
  assert.ok((await pedido(id)).payment_confirmed_email_at, 'marcado no banco');
});

test('pedido criado: Pix manda "falta pagar o Pix"; cartão não manda e-mail ao cliente; loja recebe "(aguardando pagamento)"', async () => {
  const corpo = (forma) => ({
    customer_name: NOME, customer_email: 'novo-' + forma + '-' + SUF + '@teste.com', customer_phone: '11944443333', cpf: '52998224725',
    delivery_type: 'pickup', payment_method: forma, items: [{ product_id: produto.id, quantity: 1 }]
  });
  const pix = await chamar(createOrder, { body: corpo('pix') });
  assert.equal(pix.status, 201, JSON.stringify(pix.body));
  pedidos.push(pix.body.order.id);
  const paraCliente = emails.filter((m) => m.to === 'novo-pix-' + SUF + '@teste.com');
  assert.equal(paraCliente.length, 1);
  assert.match(paraCliente[0].subject, /recebido: falta pagar o Pix/);
  assert.match(paraCliente[0].html, /Aguardando o pagamento do Pix/);
  assert.ok(!/Pedido confirmado!/.test(paraCliente[0].html), 'não diz "confirmado" antes de pagar');
  assert.ok(emails.some((m) => /Novo pedido #\d+ \(aguardando pagamento\)/.test(m.subject)));

  emails = [];
  const cartao = await chamar(createOrder, { body: corpo('cartao') });
  assert.equal(cartao.status, 201, JSON.stringify(cartao.body));
  pedidos.push(cartao.body.order.id);
  assert.equal(emails.filter((m) => m.to === 'novo-cartao-' + SUF + '@teste.com').length, 0, 'cartão: nada ao cliente antes da aprovação');
  assert.ok(emails.some((m) => /aguardando pagamento/.test(m.subject)), 'a loja é avisada do pedido');
});
