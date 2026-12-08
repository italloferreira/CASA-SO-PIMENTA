import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import { pool } from '../src/database/connection.js';

/* Integração: cupom por forma de pagamento contra a API local e o banco real.
   Cria cupons e pedidos próprios (códigos TSTCP...), usa retirada (sem frete do Melhor Envio)
   e apaga tudo no fim. Chamadas ao Mercado Pago só acontecem onde o teste quer provar que a
   regra do cupom deixou o pagamento seguir; o cartão vai com token falso, nada é cobrado. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const MSG_SO_PIX = 'Este cupom é válido apenas para pagamento via Pix.';
const MSG_SO_CARTAO = 'Este cupom é válido apenas para pagamento com cartão de crédito.';
const SUFIXO = String(Date.now()).slice(-6);
const COD = {
  soPix: 'TSTCPPIX' + SUFIXO,
  todos: 'TSTCPTODOS' + SUFIXO,
  soCartao: 'TSTCPCARD' + SUFIXO,
  inativo: 'TSTCPOFF' + SUFIXO,
  semForma: 'TSTCPSQL' + SUFIXO,
  erro: 'TSTCPERRO' + SUFIXO
};

let token = '';
let produto = null;
const pedidosCriados = [];

// Cada requisição sai com um IP de teste diferente (faixa reservada para documentação): o limite
// por IP da API (10 pedidos/min, 10 pagamentos/5 min) protege a loja, mas aqui só faria a suíte
// esperar a janela virar (e falhar se outro arquivo de teste criar pedidos ao mesmo tempo).
// A API confia em 1 proxy (trust proxy), então o IP do cliente vem do X-Forwarded-For.
let ipsUsados = 0;
const proximoIpDeTeste = () => '198.51.100.' + (ipsUsados++ % 250 + 1);

async function chamar(metodo, caminho, corpo) {
  for (let tentativa = 0; ; tentativa++) {
    const res = await fetch(API_BASE + caminho, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Forwarded-For': proximoIpDeTeste() },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    // rede de segurança (ex.: API que deixe de confiar no X-Forwarded-For): espera a janela do limite e tenta de novo
    if (res.status === 429 && tentativa < 2) {
      const espera = Math.min(Number(res.headers.get('ratelimit-reset')) || 30, 300);
      await sleep((espera + 1) * 1000);
      continue;
    }
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }
}

const post = (caminho, corpo) => chamar('POST', caminho, corpo);

async function cupomNoBanco(code) {
  const r = await pool.query('SELECT times_used, allowed_payment_methods FROM coupons WHERE code = $1', [code]);
  return r.rows[0];
}

async function pedidoNoBanco(id) {
  const r = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
  return r.rows[0];
}

async function criarPedido(extra) {
  const r = await post('/api/orders', Object.assign({
    customer_name: 'Teste Cupom', customer_phone: '11999999999', customer_email: '',
    delivery_type: 'pickup', items: [{ product_id: produto.id, quantity: 2 }]
  }, extra));
  if (r.status === 201) pedidosCriados.push(r.body.order.id);
  return r;
}

const cartao = (orderId) => post('/api/payments/process-card', {
  orderId, token: 'token-falso-teste', installments: 1, paymentMethodId: 'visa', email: 'teste@exemplo.com', cpf: '52998224725'
});

before(async () => {
  const admin = await pool.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  assert.ok(admin.rows[0], 'precisa de um admin no banco');
  assert.ok(process.env.JWT_SECRET, 'JWT_SECRET ausente no server/.env');
  token = jwt.sign({ id: admin.rows[0].id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const p = await pool.query('SELECT id FROM products WHERE is_active = 1 AND stock ORDER BY id LIMIT 1');
  produto = p.rows[0];
  assert.ok(produto, 'precisa de um produto ativo em estoque');

  const st = await fetch(API_BASE + '/api/categories').then((r) => r.status).catch(() => 0);
  assert.equal(st, 200, 'API indisponível em ' + API_BASE + ' — o servidor está rodando?');
});

after(async () => {
  if (pedidosCriados.length) {
    await pool.query('DELETE FROM order_items WHERE order_id = ANY($1::int[])', [pedidosCriados]);
    await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidosCriados]);
  }
  await pool.query('DELETE FROM coupons WHERE code = ANY($1::text[])', [Object.values(COD)]);
  await pool.end();
});

/* ---------------- banco e admin ---------------- */

test('banco: cupom criado sem informar a forma de pagamento vale só no Pix (padrão da coluna)', async () => {
  await pool.query("INSERT INTO coupons (code, discount_type, discount_value) VALUES ($1, 'fixed', 5)", [COD.semForma]);
  assert.deepEqual((await cupomNoBanco(COD.semForma)).allowed_payment_methods, ['pix']);
  await assert.rejects(
    pool.query("UPDATE coupons SET allowed_payment_methods = '{}' WHERE code = $1", [COD.semForma]),
    /check/i,
    'lista vazia é barrada pelo banco'
  );
});

test('admin: cria cupom com Pix e/ou cartão; sem a informação, novo cupom é só Pix', async () => {
  const soPix = await post('/api/coupons', { code: COD.soPix.toLowerCase(), discount_type: 'percentage', discount_value: 10 });
  assert.equal(soPix.status, 201, JSON.stringify(soPix.body));
  assert.deepEqual(soPix.body.coupon.allowed_payment_methods, ['pix']);

  const todos = await post('/api/coupons', { code: COD.todos, discount_type: 'fixed', discount_value: 4, allowed_payment_methods: ['cartao', 'pix'] });
  assert.equal(todos.status, 201);
  assert.deepEqual(todos.body.coupon.allowed_payment_methods, ['pix', 'cartao']);

  const soCartao = await post('/api/coupons', { code: COD.soCartao, discount_type: 'fixed', discount_value: 3, allowed_payment_methods: ['cartao'] });
  assert.deepEqual(soCartao.body.coupon.allowed_payment_methods, ['cartao']);

  const inativo = await post('/api/coupons', { code: COD.inativo, discount_type: 'fixed', discount_value: 3, is_active: false, allowed_payment_methods: ['pix', 'cartao'] });
  assert.equal(inativo.status, 201);

  for (const invalido of [[], ['boleto'], 'pix,boleto']) {
    const r = await post('/api/coupons', { code: COD.erro, discount_type: 'fixed', discount_value: 1, allowed_payment_methods: invalido });
    assert.equal(r.status, 400, 'aceitou ' + JSON.stringify(invalido));
  }
});

test('admin: editar troca as formas, sem o campo mantém, lista vazia é recusada, lista devolve o campo', async () => {
  const { body } = await chamar('GET', '/api/coupons');
  const c = body.coupons.find((x) => x.code === COD.inativo);
  assert.deepEqual(c.allowed_payment_methods, ['pix', 'cartao']);
  const base = { code: c.code, discount_type: c.discount_type, discount_value: Number(c.discount_value), min_order_amount: null, max_uses: null, expires_at: null, is_active: false };

  let r = await chamar('PUT', '/api/coupons/' + c.id, Object.assign({}, base, { allowed_payment_methods: ['pix'] }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.coupon.allowed_payment_methods, ['pix']);

  r = await chamar('PUT', '/api/coupons/' + c.id, base);
  assert.deepEqual(r.body.coupon.allowed_payment_methods, ['pix'], 'sem o campo, mantém');

  r = await chamar('PUT', '/api/coupons/' + c.id, Object.assign({}, base, { allowed_payment_methods: [] }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /pelo menos uma forma de pagamento/);
  assert.deepEqual((await cupomNoBanco(COD.inativo)).allowed_payment_methods, ['pix'], 'recusado não muda nada');
});

/* ---------------- /api/coupons/validate ---------------- */

test('validate sem forma de pagamento: aceita e diz onde o cupom vale', async () => {
  const r = await post('/api/coupons/validate', { code: COD.soPix.toLowerCase(), subtotal: 80 });
  assert.equal(r.status, 200);
  assert.equal(r.body.coupon.code, COD.soPix);
  assert.equal(r.body.coupon.discount_calculated, 8);
  assert.deepEqual(r.body.coupon.allowed_payment_methods, ['pix']);

  const t = await post('/api/coupons/validate', { code: COD.todos, subtotal: 80 });
  assert.deepEqual(t.body.coupon.allowed_payment_methods, ['pix', 'cartao']);
});

test('validate com forma de pagamento: Pix aceita, cartão recusa com mensagem clara', async () => {
  const pix = await post('/api/coupons/validate', { code: COD.soPix, subtotal: 80, payment_method: 'pix' });
  assert.equal(pix.status, 200);

  const cartaoR = await post('/api/coupons/validate', { code: COD.soPix, subtotal: 80, payment_method: 'cartao' });
  assert.equal(cartaoR.status, 400);
  assert.deepEqual(cartaoR.body, { success: false, message: MSG_SO_PIX, error_code: 'coupon_payment_method', allowed_payment_methods: ['pix'] });

  const todos = await post('/api/coupons/validate', { code: COD.todos, subtotal: 80, payment_method: 'cartao' });
  assert.equal(todos.status, 200);

  const soCartao = await post('/api/coupons/validate', { code: COD.soCartao, subtotal: 80, payment_method: 'pix' });
  assert.equal(soCartao.body.message, MSG_SO_CARTAO);

  const invalida = await post('/api/coupons/validate', { code: COD.soPix, subtotal: 80, payment_method: 'boleto' });
  assert.equal(invalida.status, 400);
});

test('validate: mensagens de antes continuam (inativo, não encontrado)', async () => {
  const inativo = await post('/api/coupons/validate', { code: COD.inativo, subtotal: 80 });
  assert.equal(inativo.status, 400);
  assert.equal(inativo.body.message, 'Este cupom está inativo.');
  const nao = await post('/api/coupons/validate', { code: 'NAOEXISTE' + SUFIXO, subtotal: 80 });
  assert.equal(nao.status, 404);
  assert.equal(nao.body.message, 'Cupom não encontrado.');
});

/* ---------------- pedido e pagamento ---------------- */

let pedidoPixComCupom = null;
let pedidoCartaoComCupom = null;

test('pedido no Pix com cupom só Pix: desconto do cupom, sem desconto Pix, conta um uso', async () => {
  const antes = (await cupomNoBanco(COD.soPix)).times_used;
  const r = await criarPedido({ payment_method: 'pix', coupon_code: COD.soPix });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const o = r.body.order;
  assert.equal(o.payment_method, 'pix');
  assert.equal(o.coupon_code, COD.soPix);
  assert.equal(o.coupon_discount, Math.round(o.subtotal * 10) / 100);
  assert.equal(o.total, Math.round((o.subtotal - o.coupon_discount) * 100) / 100, 'cupom não acumula com o desconto Pix');
  assert.equal((await cupomNoBanco(COD.soPix)).times_used, antes + 1);
  pedidoPixComCupom = o;
});

test('pedido no cartão com cupom só Pix: 400 com a mensagem, sem pedido e sem contar uso', async () => {
  const antes = (await cupomNoBanco(COD.soPix)).times_used;
  // só os pedidos deste arquivo: os outros arquivos de teste criam pedidos ao mesmo tempo
  const contarPedidos = async () => (await pool.query(
    "SELECT COUNT(*)::int AS n FROM orders WHERE customer_name = 'Teste Cupom' AND coupon_code = $1", [COD.soPix]
  )).rows[0].n;
  const qtd = await contarPedidos();
  const r = await criarPedido({ payment_method: 'cartao', coupon_code: COD.soPix });
  assert.equal(r.status, 400);
  assert.deepEqual(r.body, { success: false, message: MSG_SO_PIX, error_code: 'coupon_payment_method', allowed_payment_methods: ['pix'] });
  assert.equal((await cupomNoBanco(COD.soPix)).times_used, antes, 'cupom recusado não conta uso');
  assert.equal(await contarPedidos(), qtd);
});

test('pedido no cartão com cupom liberado para cartão: desconto aplicado e uso contado', async () => {
  const antes = (await cupomNoBanco(COD.todos)).times_used;
  const r = await criarPedido({ payment_method: 'cartao', coupon_code: COD.todos });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const o = r.body.order;
  assert.equal(o.payment_method, 'cartao');
  assert.equal(o.coupon_discount, 4);
  assert.equal(o.total, Math.round((o.subtotal - 4) * 100) / 100);
  assert.equal((await cupomNoBanco(COD.todos)).times_used, antes + 1);
  pedidoCartaoComCupom = o;
});

test('pedido no Pix sem cupom grava o total com o desconto Pix (o mesmo valor do QR Code e do e-mail)', async () => {
  const pct = Number((await pool.query("SELECT value FROM settings WHERE key = 'pix_discount_percent'")).rows[0]?.value) || 0;
  const r = await criarPedido({ payment_method: 'pix' });
  assert.equal(r.status, 201);
  const o = r.body.order;
  assert.equal(o.total, Math.round((o.subtotal - Math.round(o.subtotal * pct) / 100) * 100) / 100);
  assert.equal(Number((await pedidoNoBanco(o.id)).total), o.total);
});

test('forma de pagamento desconhecida no pedido é recusada', async () => {
  const r = await criarPedido({ payment_method: 'boleto' });
  assert.equal(r.status, 400);
});

test('cartão num pedido cujo cupom vale só no Pix: recusado ANTES do Mercado Pago, pedido intacto', async () => {
  assert.ok(pedidoPixComCupom, 'depende do pedido Pix com cupom');
  const antes = await pedidoNoBanco(pedidoPixComCupom.id);
  const r = await cartao(pedidoPixComCupom.id);
  assert.equal(r.status, 400);
  assert.deepEqual(r.body, { success: false, message: MSG_SO_PIX, error_code: 'coupon_payment_method', allowed_payment_methods: ['pix'] });
  const depois = await pedidoNoBanco(pedidoPixComCupom.id);
  assert.equal(depois.payment_method, 'pix');
  assert.equal(depois.payment_external_id, antes.payment_external_id, 'nada foi enviado ao Mercado Pago');
  assert.equal(depois.payment_status, antes.payment_status);
  assert.equal(Number(depois.total), Number(antes.total));
});

test('Pix num pedido cujo cupom vale só no cartão: recusado antes do Mercado Pago', async () => {
  const r = await criarPedido({ payment_method: 'cartao', coupon_code: COD.soCartao });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const pix = await post('/api/payments/process-pix', { orderId: r.body.order.id, email: 'teste@exemplo.com', cpf: '52998224725' });
  assert.equal(pix.status, 400);
  assert.equal(pix.body.message, MSG_SO_CARTAO);
  assert.equal((await pedidoNoBanco(r.body.order.id)).payment_external_id, null);
});

test('cartão num pedido com cupom liberado para cartão: a regra do cupom deixa seguir para o Mercado Pago', async () => {
  assert.ok(pedidoCartaoComCupom, 'depende do pedido no cartão com cupom');
  const r = await cartao(pedidoCartaoComCupom.id);
  // aqui o Mercado Pago (credenciais/token falsos) recusa; o que importa é não ser a recusa do cupom
  assert.notEqual(r.body.error_code, 'coupon_payment_method', JSON.stringify(r.body));
  assert.notEqual(r.body.message, MSG_SO_PIX);
});
