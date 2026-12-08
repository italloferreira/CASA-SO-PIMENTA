import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import { pool } from '../src/database/connection.js';
import { identificarCliente, normalizarTelefone } from '../src/utils/cupom.js';

/* Integração: cada cliente usa cada cupom UMA vez (regra fixa, vale para todo cupom).
   Mesmo cliente = mesma conta, CPF, e-mail ou telefone de um pedido PAGO com o cupom.
   Cria cupom, usuários e pedidos próprios (TSTUNI...) contra a API local e apaga tudo no fim.
   Os pagamentos recusados pela regra nunca chegam ao Mercado Pago (payment_external_id fica vazio). */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const MSG_JA_USADO = 'Você já usou este cupom. Cada cupom pode ser usado uma vez por cliente.';
const SUFIXO = String(Date.now()).slice(-6);
const CUPOM = 'TSTUNI' + SUFIXO;
const CUPOM_LIMITE = 'TSTUNILIM' + SUFIXO;

// cliente A (o que vai usar o cupom) e cliente B (outra pessoa)
const A = { email: 'tst.uni.a' + SUFIXO + '@teste.com', telefone: '(11) 98888-' + SUFIXO.slice(-4), cpf: '52998224725' };
const B = { email: 'tst.uni.b' + SUFIXO + '@teste.com', telefone: '(21) 97777-' + SUFIXO.slice(-4), cpf: '11144477735' };

const usuarios = {};
const pedidosCriados = [];
let produto = null;

// Cada requisição sai com um IP de teste diferente (faixa reservada para documentação): o limite
// por IP da API (10 pedidos/min, 10 pagamentos/5 min) protege a loja, mas aqui só faria a suíte
// esperar a janela virar (e falhar se outro arquivo de teste criar pedidos ao mesmo tempo).
// A API confia em 1 proxy (trust proxy), então o IP do cliente vem do X-Forwarded-For.
let ipsUsados = 0;
const proximoIpDeTeste = () => '203.0.113.' + (ipsUsados++ % 250 + 1);

async function chamar(metodo, caminho, corpo, quem) {
  for (let tentativa = 0; ; tentativa++) {
    const res = await fetch(API_BASE + caminho, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + usuarios[quem].token, 'X-Forwarded-For': proximoIpDeTeste() },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    // rede de segurança (ex.: API que deixe de confiar no X-Forwarded-For): espera a janela do limite e tenta de novo
    if (res.status === 429 && tentativa < 2) {
      const espera = Math.min(Number(res.headers.get('ratelimit-reset')) || 30, 300);
      await sleep((espera + 1) * 1000);
      continue;
    }
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
}

async function criarPedido(quem, dados, extra = {}) {
  const r = await chamar('POST', '/api/orders', Object.assign({
    customer_name: 'Teste Uso Único', customer_email: dados.email, customer_phone: dados.telefone,
    delivery_type: 'pickup', payment_method: 'pix', coupon_code: CUPOM,
    items: [{ product_id: produto.id, quantity: 1 }]
  }, extra), quem);
  if (r.status === 201) pedidosCriados.push(r.body.order.id);
  return r;
}

const marcarPago = (id, cpf, status = 'paid') =>
  pool.query('UPDATE orders SET payment_status = $1, cpf = $2 WHERE id = $3', [status, cpf, id]);

const pedidoNoBanco = async (id) => (await pool.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];

async function criarUsuario(nome, email, telefone) {
  const r = await pool.query(
    "INSERT INTO users (name, email, password, phone, role) VALUES ($1, $2, 'x', $3, 'customer') RETURNING id",
    [nome, email, telefone]
  );
  return { id: r.rows[0].id, token: jwt.sign({ id: r.rows[0].id, role: 'customer' }, process.env.JWT_SECRET, { expiresIn: '1h' }) };
}

before(async () => {
  assert.ok(process.env.JWT_SECRET, 'JWT_SECRET ausente no server/.env');
  const st = await fetch(API_BASE + '/api/categories').then((r) => r.status).catch(() => 0);
  assert.equal(st, 200, 'API indisponível em ' + API_BASE + ' — o servidor está rodando?');

  produto = (await pool.query('SELECT id FROM products WHERE is_active = 1 AND stock ORDER BY id LIMIT 1')).rows[0];
  assert.ok(produto, 'precisa de um produto ativo em estoque');

  usuarios.a = await criarUsuario('Cliente A', A.email, A.telefone);
  usuarios.a2 = await criarUsuario('Cliente A (outra conta)', 'tst.uni.a2' + SUFIXO + '@teste.com', null);
  usuarios.b = await criarUsuario('Cliente B', B.email, B.telefone);

  await pool.query(
    "INSERT INTO coupons (code, discount_type, discount_value, allowed_payment_methods) VALUES ($1, 'percentage', 10, ARRAY['pix','cartao'])",
    [CUPOM]
  );
});

after(async () => {
  if (pedidosCriados.length) {
    await pool.query('DELETE FROM order_items WHERE order_id = ANY($1::int[])', [pedidosCriados]);
    await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidosCriados]);
  }
  await pool.query('DELETE FROM coupons WHERE code = ANY($1::text[])', [[CUPOM, CUPOM_LIMITE]]);
  const ids = Object.values(usuarios).map((u) => u.id);
  if (ids.length) await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
  await pool.end();
});

/* ---------------- identificação do cliente ---------------- */

test('identificação: telefone, e-mail e CPF em formatos diferentes viram o mesmo dado', () => {
  for (const t of ['(31) 98314-3902', '31983143902', '+55 31 98314-3902', '55 (31) 98314 3902']) {
    assert.equal(normalizarTelefone(t), '31983143902', t);
  }
  assert.equal(normalizarTelefone('123'), '', 'telefone curto não identifica ninguém');
  const c = identificarCliente({ userId: '7', email: '  Ana@Teste.COM ', telefone: '(11) 3333-4444', cpf: '529.982.247-25' });
  assert.deepEqual(c, { userId: 7, email: 'ana@teste.com', telefone: '1133334444', cpf: '52998224725' });
  assert.deepEqual(identificarCliente({ email: 'sem-arroba', cpf: '123' }), { userId: null, email: '', telefone: '', cpf: '' });
});

/* ---------------- a regra ---------------- */

let pedidoPagoA = null;

test('pedido NÃO pago não conta: Pix abandonado deixa o cliente tentar de novo', async () => {
  const r1 = await criarPedido('a', A);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  const r2 = await criarPedido('a', A);
  assert.equal(r2.status, 201, 'o primeiro pedido não foi pago: o cupom ainda não foi usado');
  pedidoPagoA = r1.body.order.id;
  await marcarPago(pedidoPagoA, A.cpf);
});

test('depois de pago: a mesma conta não consegue aplicar o cupom de novo', async () => {
  const r = await chamar('POST', '/api/coupons/validate', { code: CUPOM.toLowerCase(), subtotal: 50 }, 'a');
  assert.equal(r.status, 400);
  assert.deepEqual(r.body, { success: false, message: MSG_JA_USADO, error_code: 'coupon_already_used' });
});

test('depois de pago: a mesma conta não cria outro pedido com o cupom (e o uso não é contado)', async () => {
  const antes = (await pool.query('SELECT times_used FROM coupons WHERE code = $1', [CUPOM])).rows[0].times_used;
  const r = await criarPedido('a', A);
  assert.equal(r.status, 400);
  assert.equal(r.body.error_code, 'coupon_already_used');
  assert.equal(r.body.message, MSG_JA_USADO);
  const depois = (await pool.query('SELECT times_used FROM coupons WHERE code = $1', [CUPOM])).rows[0].times_used;
  assert.equal(depois, antes, 'pedido recusado não conta uso');
});

test('outra conta com o MESMO e-mail (maiúsculas e espaços diferentes): recusado', async () => {
  const r = await criarPedido('a2', { email: '  ' + A.email.toUpperCase(), telefone: '(41) 90000-0000' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error_code, 'coupon_already_used');
});

test('outra conta com o MESMO telefone (com +55 e outra formatação): recusado', async () => {
  const r = await criarPedido('a2', { email: 'outro' + SUFIXO + '@teste.com', telefone: '+55 ' + A.telefone.replace(/\D/g, '') });
  assert.equal(r.status, 400);
  assert.equal(r.body.error_code, 'coupon_already_used');
});

test('outra conta com o MESMO CPF (informado no checkout): recusado', async () => {
  const r = await criarPedido('a2', { email: 'outro2' + SUFIXO + '@teste.com', telefone: '(41) 91111-1111' }, { cpf: '529.982.247-25' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error_code, 'coupon_already_used');
});

test('outra pessoa (conta, e-mail, telefone e CPF diferentes) usa o cupom normalmente', async () => {
  const v = await chamar('POST', '/api/coupons/validate', { code: CUPOM, subtotal: 50, cpf: B.cpf }, 'b');
  assert.equal(v.status, 200, JSON.stringify(v.body));
  const r = await criarPedido('b', B, { cpf: B.cpf });
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

test('trava final no Pix: pedido criado sem CPF, mas o CPF do pagamento já usou o cupom → recusado antes do Mercado Pago', async () => {
  const r = await criarPedido('a2', { email: 'outro3' + SUFIXO + '@teste.com', telefone: '(41) 92222-2222' });
  assert.equal(r.status, 201, 'sem CPF no pedido, só o pagamento descobre');
  const pix = await chamar('POST', '/api/payments/process-pix', { orderId: r.body.order.id, email: 'x@teste.com', cpf: A.cpf }, 'a2');
  assert.equal(pix.status, 400);
  assert.deepEqual(pix.body, { success: false, message: MSG_JA_USADO, error_code: 'coupon_already_used' });
  assert.equal((await pedidoNoBanco(r.body.order.id)).payment_external_id, null, 'nada foi enviado ao Mercado Pago');
});

test('trava final no cartão: pedido antigo ainda não pago de quem já usou o cupom → recusado antes do Mercado Pago', async () => {
  // o 2º pedido do cliente A foi criado antes de o 1º ser pago; agora não pode mais ser pago com o cupom
  const pendente = pedidosCriados[1];
  const r = await chamar('POST', '/api/payments/process-card', {
    orderId: pendente, token: 'token-falso', installments: 1, paymentMethodId: 'visa', email: A.email, cpf: A.cpf
  }, 'a');
  assert.equal(r.status, 400);
  assert.equal(r.body.error_code, 'coupon_already_used');
  const p = await pedidoNoBanco(pendente);
  assert.equal(p.payment_external_id, null, 'nada foi enviado ao Mercado Pago');
  assert.equal(p.payment_status, 'pending');
});

test('o pedido já pago não é barrado por ele mesmo (nova consulta de pagamento do mesmo pedido segue)', async () => {
  const pix = await chamar('POST', '/api/payments/process-pix', { orderId: pedidoPagoA, email: A.email, cpf: A.cpf }, 'a');
  assert.notEqual(pix.body.error_code, 'coupon_already_used', JSON.stringify(pix.body));
});

test('cupom reconhecido pelo código: mesmo sem o vínculo pelo id, quem já pagou continua barrado', async () => {
  await pool.query('UPDATE orders SET coupon_id = NULL WHERE id = $1', [pedidoPagoA]);
  const r = await criarPedido('a', A);
  assert.equal(r.status, 400);
  assert.equal(r.body.error_code, 'coupon_already_used');
});

test('pagamento estornado não conta como uso: o cliente pode usar o cupom de novo', async () => {
  await marcarPago(pedidoPagoA, A.cpf, 'refunded');
  const r = await criarPedido('a', A);
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

test('o limite total de usos do cupom continua valendo junto com a regra por cliente', async () => {
  await pool.query(
    "INSERT INTO coupons (code, discount_type, discount_value, max_uses, allowed_payment_methods) VALUES ($1, 'fixed', 5, 1, ARRAY['pix'])",
    [CUPOM_LIMITE]
  );
  const r1 = await criarPedido('b', B, { coupon_code: CUPOM_LIMITE });
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  const r2 = await criarPedido('a2', { email: 'outro4' + SUFIXO + '@teste.com', telefone: '(41) 93333-3333' }, { coupon_code: CUPOM_LIMITE });
  assert.equal(r2.status, 400);
  assert.equal(r2.body.message, 'Este cupom atingiu o limite de usos.');
});
