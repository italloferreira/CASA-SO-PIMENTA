import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { pool } from '../src/database/connection.js';
import { usarMercadoPagoSimulado, chaveIdempotencia, erroSemRespostaDefinitiva } from '../src/services/mercadoPago.js';
import {
  processCard, processPix, handleWebhook, getPaymentStatus, decidirAtualizacao, valoresConferem, bloqueioDoPedido,
  tipoDoIdDePagamento
} from '../src/controllers/paymentController.js';

/* Travas contra cobrança duplicada: chama os controllers de pagamento direto (sem HTTP, sem limite
   de requisições), com o banco de verdade e o Mercado Pago SIMULADO (nenhuma chamada sai daqui).
   Cria pedidos próprios ("Teste Travas Pagamento") e apaga tudo no fim. */

const NOME = 'Teste Travas Pagamento';
const CPF = '52998224725';
const pedidos = [];
const usuarios = [];
let percentPix = 0;
let mp = null;

/* ---------------- Mercado Pago simulado ---------------- */

const copia = (v) => JSON.parse(JSON.stringify(v));

function erroSemStatus(msg) {
  return new Error(msg || 'The operation was aborted due to timeout');
}

function erroMP(status, mensagem) {
  return Object.assign(new Error(mensagem), { status, data: { message: mensagem } });
}

// ids únicos como os do Mercado Pago de verdade (entre testes e entre execuções)
let idsGerados = Date.now() % 100000000;

function criarMpSimulado() {
  const s = {
    chamadas: [],
    pagamentos: new Map(),
    ordens: new Map(),
    porChave: new Map(),
    atraso: 0,
    statusCartao: 'approved',
    erroCartao: null,          // erro na criação do pagamento (sem criar nada)
    cobraECaiNoTempo: false,   // cria o pagamento e a resposta "se perde"
    erroPesquisa: null,
    erroCancelar: null,
    erroBuscarOrdem: null,
    erroBuscarPagamento: null,
    criaPixECaiNoTempo: false,
    feitas(op) { return s.chamadas.filter((c) => c.op === op); },

    async criarPagamentoCartao({ body, idempotencyKey }) {
      s.chamadas.push({ op: 'criarPagamentoCartao', body: copia(body), idempotencyKey });
      if (s.atraso) await sleep(s.atraso);
      if (s.erroCartao) throw s.erroCartao;
      // idempotência: mesma chave devolve o mesmo pagamento, sem cobrar de novo
      if (s.porChave.has(idempotencyKey)) return copia(s.porChave.get(idempotencyKey));
      const p = {
        id: 1000000000 + (++idsGerados), status: s.statusCartao, status_detail: s.statusCartao === 'approved' ? 'accredited' : s.statusCartao,
        transaction_amount: body.transaction_amount, external_reference: body.external_reference,
        payment_method_id: 'visa', payment_type_id: 'credit_card'
      };
      s.pagamentos.set(String(p.id), p);
      s.porChave.set(idempotencyKey, p);
      if (s.cobraECaiNoTempo) throw erroSemStatus();
      return copia(p);
    },
    async buscarPagamento(id) {
      s.chamadas.push({ op: 'buscarPagamento', id: String(id) });
      if (s.erroBuscarPagamento) throw s.erroBuscarPagamento;
      const p = s.pagamentos.get(String(id));
      if (!p) throw erroMP(404, 'Payment not found');
      return copia(p);
    },
    async pesquisarPagamentos(ref) {
      s.chamadas.push({ op: 'pesquisarPagamentos', ref });
      if (s.erroPesquisa) throw s.erroPesquisa;
      return copia([...s.pagamentos.values()].filter((p) => String(p.external_reference) === String(ref)));
    },
    async criarOrdemPix({ body, idempotencyKey }) {
      s.chamadas.push({ op: 'criarOrdemPix', body: copia(body), idempotencyKey });
      if (s.atraso) await sleep(s.atraso);
      if (s.porChave.has(idempotencyKey)) return copia(s.porChave.get(idempotencyKey));
      const n = ++idsGerados;
      const ordem = {
        id: 'ORDTESTE' + n, status: 'action_required', external_reference: body.external_reference,
        total_amount: body.total_amount,
        transactions: {
          payments: [{
            id: 'PAYTESTE' + n, status: 'action_required', status_detail: 'waiting_transfer', amount: body.transactions.payments[0].amount,
            date_of_expiration: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            payment_method: { id: 'pix', type: 'bank_transfer', qr_code: 'pix-copia-e-cola-' + n, qr_code_base64: 'QkFTRTY0LQ==' + n, ticket_url: 'https://mp.teste/ticket/' + n }
          }]
        }
      };
      s.ordens.set(ordem.id, ordem);
      s.porChave.set(idempotencyKey, ordem);
      if (s.criaPixECaiNoTempo) throw erroSemStatus();
      return copia(ordem);
    },
    async buscarOrdem(id) {
      s.chamadas.push({ op: 'buscarOrdem', id: String(id) });
      if (s.erroBuscarOrdem) throw s.erroBuscarOrdem;
      const o = s.ordens.get(String(id));
      if (!o) throw erroMP(404, 'Order not found');
      return copia(o);
    },
    async cancelarOrdem(id) {
      s.chamadas.push({ op: 'cancelarOrdem', id: String(id) });
      if (s.erroCancelar) throw s.erroCancelar;
      const o = s.ordens.get(String(id));
      if (!o) throw erroMP(404, 'Order not found');
      if (o.status !== 'action_required') throw erroMP(409, 'Order cannot be canceled');
      o.status = 'canceled';
      o.transactions.payments[0].status = 'canceled';
      return copia(o);
    },
    // o cliente pagou o Pix no app do banco
    pagarPix(id, valor) {
      const o = s.ordens.get(String(id));
      o.status = 'processed';
      o.transactions.payments[0].status = 'processed';
      o.transactions.payments[0].status_detail = 'accredited';
      o.transactions.payments[0].paid_amount = valor !== undefined ? String(valor) : o.transactions.payments[0].amount;
      o.total_paid_amount = o.transactions.payments[0].paid_amount;
    }
  };
  return s;
}

/* ---------------- chamadas aos controllers ---------------- */

async function chamar(handler, body, extra = {}) {
  const req = Object.assign({ body, user: { id: 1, role: 'customer' }, headers: {}, query: {}, params: {} }, extra);
  const res = {
    statusCode: 200, body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

const cartao = (orderId, token) => chamar(processCard, {
  orderId, token: token || 'tok-' + Math.random().toString(36).slice(2), installments: 1, paymentMethodId: 'visa', email: 'travas@teste.com', cpf: CPF
});
const pix = (orderId) => chamar(processPix, { orderId, email: 'travas@teste.com', cpf: CPF });
const webhook = (type, id) => chamar(handleWebhook, { type, data: { id: String(id) } }, { query: { 'data.id': String(id), type } });

async function novoPedido(campos = {}) {
  const r = await pool.query(`
    INSERT INTO orders (customer_name, customer_email, customer_phone, subtotal, delivery_fee, total, payment_method, delivery_type)
    VALUES ($1, 'travas@teste.com', '11999990000', 100, 0, 100, $2, 'pickup') RETURNING id
  `, [NOME, campos.payment_method || 'cartao']);
  const id = r.rows[0].id;
  pedidos.push(id);
  const extras = Object.keys(campos).filter((c) => c !== 'payment_method');
  if (extras.length) {
    const sets = extras.map((c, i) => c + ' = $' + (i + 2));
    await pool.query('UPDATE orders SET ' + sets.join(', ') + ' WHERE id = $1', [id].concat(extras.map((c) => campos[c])));
  }
  return id;
}

const pedido = async (id) => (await pool.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];
const valorPix = () => Math.round((100 - percentPix) * 100) / 100;

before(async () => {
  percentPix = Number((await pool.query("SELECT value FROM settings WHERE key = 'pix_discount_percent'")).rows[0]?.value) || 0;
});

beforeEach(() => {
  mp = criarMpSimulado();
  usarMercadoPagoSimulado(mp);
});

after(async () => {
  usarMercadoPagoSimulado(null);
  if (pedidos.length) await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidos]);
  if (usuarios.length) await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [usuarios]);
  await pool.end();
});

/* ---------------- regras sem banco ---------------- */

test('idempotência: mesma tentativa (pedido + token) dá sempre a mesma chave; outro token ou pedido, outra', () => {
  const a = chaveIdempotencia('cartao', 10, 'tok-A');
  assert.equal(a, chaveIdempotencia('cartao', 10, 'tok-A'));
  assert.notEqual(a, chaveIdempotencia('cartao', 10, 'tok-B'));
  assert.notEqual(a, chaveIdempotencia('cartao', 11, 'tok-A'));
  assert.notEqual(a, chaveIdempotencia('pix', 10, 'tok-A'));
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'formato de UUID');
  assert.ok(!a.includes('tok-A'), 'o token não aparece na chave');
});

test('erro sem resposta definitiva: tempo esgotado, rede, 5xx, 408 e 409; recusa 4xx é definitiva', () => {
  assert.equal(erroSemRespostaDefinitiva(new Error('fetch failed')), true);
  for (const s of [500, 502, 503, 408, 409]) assert.equal(erroSemRespostaDefinitiva({ status: s }), true, String(s));
  for (const s of [400, 401, 403, 404, 422]) assert.equal(erroSemRespostaDefinitiva({ status: s }), false, String(s));
});

test('valor pago x esperado: diferença de até R$ 0,01 confere; acima, não; sem valor, não', () => {
  assert.equal(valoresConferem(95, '95.00'), true);
  assert.equal(valoresConferem('95.01', 95), true);
  assert.equal(valoresConferem(94.99, '95.00'), true);
  assert.equal(valoresConferem(95.02, 95), false);
  assert.equal(valoresConferem(50, 95), false);
  assert.equal(valoresConferem(null, 95), false);
  assert.equal(valoresConferem(undefined, 95), false);
});

test('aviso de pagamento: "pago" não volta atrás e pedido enviado não volta para "confirmado"', () => {
  const pago = { id: 1, status: 'shipped', payment_status: 'paid', payment_method: 'cartao', payment_external_id: '55', total: '100.00' };
  assert.deepEqual(decidirAtualizacao(pago, { metodo: 'cartao', mpPaymentId: '55', status: 'approved', valorPago: 100 }).campos, {});
  assert.deepEqual(decidirAtualizacao(pago, { metodo: 'cartao', mpPaymentId: '55', status: 'pending' }).campos, {});
  assert.equal(decidirAtualizacao(pago, { metodo: 'cartao', mpPaymentId: '44', status: 'rejected' }).efeito, 'ignorado_outra_tentativa');
  // estorno do próprio pagamento vale
  assert.equal(decidirAtualizacao(pago, { metodo: 'cartao', mpPaymentId: '55', status: 'refunded' }).campos.payment_status, 'refunded');
  assert.equal(bloqueioDoPedido(pago, 'pix'), 'jaPago');
});

/* ---------------- 1. pedido já pago ---------------- */

test('pedido já pago: cartão e Pix recusados com 409 antes do Mercado Pago', async () => {
  const id = await novoPedido({ payment_status: 'paid', status: 'confirmed', payment_external_id: '123' });
  const c = await cartao(id);
  assert.equal(c.status, 409);
  assert.equal(c.body.error_code, 'order_already_paid');
  assert.equal(c.body.amount, 100);
  assert.equal(c.body.status, 'approved');
  const p = await pix(id);
  assert.equal(p.status, 409);
  assert.equal(p.body.error_code, 'order_already_paid');
  assert.equal(mp.chamadas.length, 0, 'nada chegou ao Mercado Pago');
  const o = await pedido(id);
  assert.equal(o.payment_lock_token, null, 'trava liberada');
  assert.equal(Number(o.total), 100);
});

test('pedido cancelado: não pode mais ser pago', async () => {
  const id = await novoPedido({ status: 'cancelled', payment_status: 'cancelled' });
  for (const r of [await cartao(id), await pix(id)]) {
    assert.equal(r.status, 409);
    assert.equal(r.body.error_code, 'order_cancelled');
  }
  assert.equal(mp.chamadas.length, 0);
});

test('caminho feliz no cartão: aprovado marca o pedido pago e confirmado; depois disso, nova cobrança é recusada', async () => {
  const id = await novoPedido();
  const r = await cartao(id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual({ success: r.body.success, status: r.body.status, amount: r.body.amount }, { success: true, status: 'approved', amount: 100 });
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.status, 'confirmed');
  assert.equal(o.payment_external_id, String(r.body.paymentId));
  assert.equal(o.payment_attempt_key, null);
  assert.equal(o.payment_lock_token, null);
  const de_novo = await cartao(id);
  assert.equal(de_novo.body.error_code, 'order_already_paid');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1);
});

/* ---------------- 2. cartão em análise ---------------- */

test('cartão em análise: nova cobrança (cartão ou Pix) bloqueada até o resultado sair; recusado libera', async () => {
  const id = await novoPedido();
  mp.statusCartao = 'in_process';
  const r1 = await cartao(id);
  assert.equal(r1.status, 200);
  assert.equal(r1.body.status, 'in_process');
  const o1 = await pedido(id);
  assert.equal(o1.payment_status, 'pending');
  assert.equal(o1.payment_mp_status, 'in_process');

  const r2 = await cartao(id);
  assert.equal(r2.status, 409);
  assert.equal(r2.body.error_code, 'payment_in_review');
  assert.match(r2.body.message, /em análise/);
  const r3 = await pix(id);
  assert.equal(r3.body.error_code, 'payment_in_review');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1, 'só a primeira tentativa chegou ao Mercado Pago');
  assert.equal(mp.feitas('criarOrdemPix').length, 0);
  assert.ok(mp.feitas('buscarPagamento').length >= 1, 'conferiu no Mercado Pago se o resultado já saiu');

  // o Mercado Pago recusou a análise (o webhook pode ter se perdido): a próxima tentativa segue
  mp.pagamentos.get(String(r1.body.paymentId)).status = 'rejected';
  mp.statusCartao = 'approved';
  const r4 = await cartao(id);
  assert.equal(r4.status, 200, JSON.stringify(r4.body));
  assert.equal(r4.body.status, 'approved');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 2);
  assert.equal((await pedido(id)).payment_status, 'paid');
});

test('cartão em análise aprovado depois: a nova tentativa descobre, marca pago e não cobra de novo', async () => {
  const id = await novoPedido();
  mp.statusCartao = 'in_process';
  const r1 = await cartao(id);
  mp.pagamentos.get(String(r1.body.paymentId)).status = 'approved';
  const r2 = await cartao(id);
  assert.equal(r2.status, 409);
  assert.equal(r2.body.error_code, 'order_already_paid');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.status, 'confirmed');
});

test('cartão em análise e Mercado Pago fora do ar: continua bloqueado (não arrisca cobrar duas vezes)', async () => {
  const id = await novoPedido();
  mp.statusCartao = 'in_process';
  await cartao(id);
  mp.erroBuscarPagamento = erroSemStatus('fetch failed');
  const r = await cartao(id);
  assert.equal(r.body.error_code, 'payment_in_review');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1);
});

/* ---------------- 3. duas requisições ao mesmo tempo ---------------- */

test('clique duplo no cartão: duas requisições ao mesmo tempo, só uma chega ao Mercado Pago', async () => {
  const id = await novoPedido();
  mp.atraso = 150;
  const [a, b] = await Promise.all([cartao(id), cartao(id)]);
  const status = [a.status, b.status].sort();
  assert.deepEqual(status, [200, 409], JSON.stringify([a.body, b.body]));
  const recusada = a.status === 409 ? a : b;
  assert.equal(recusada.body.error_code, 'payment_in_progress');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1);
  // terminada a primeira, a trava foi liberada e o pedido está pago
  const o = await pedido(id);
  assert.equal(o.payment_lock_token, null);
  assert.equal(o.payment_lock_until, null);
  assert.equal(o.payment_status, 'paid');
  assert.equal((await cartao(id)).body.error_code, 'order_already_paid');
});

test('cinco requisições de Pix ao mesmo tempo: um QR Code só; depois, o mesmo QR para todas', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  mp.atraso = 100;
  const respostas = await Promise.all([1, 2, 3, 4, 5].map(() => pix(id)));
  assert.equal(respostas.filter((r) => r.status === 200).length, 1, JSON.stringify(respostas.map((r) => r.body)));
  assert.equal(respostas.filter((r) => r.status === 409 && r.body.error_code === 'payment_in_progress').length, 4);
  assert.equal(mp.feitas('criarOrdemPix').length, 1);
  const primeiro = respostas.find((r) => r.status === 200).body;
  mp.atraso = 0;
  const depois = await pix(id);
  assert.equal(depois.status, 200);
  assert.equal(depois.body.qrCode, primeiro.qrCode);
  assert.equal(depois.body.paymentId, primeiro.paymentId);
  assert.equal(mp.feitas('criarOrdemPix').length, 1);
});

test('trava de outra requisição ainda valendo: 409; trava vencida (processo caiu): segue normalmente', async () => {
  const id = await novoPedido();
  await pool.query("UPDATE orders SET payment_lock_token = 'outro', payment_lock_until = NOW() + interval '60 seconds' WHERE id = $1", [id]);
  const ocupado = await cartao(id);
  assert.equal(ocupado.status, 409);
  assert.equal(ocupado.body.error_code, 'payment_in_progress');
  assert.equal(mp.chamadas.length, 0);
  assert.equal((await pedido(id)).payment_lock_token, 'outro', 'a trava de outra requisição não é solta por quem não a pegou');

  await pool.query("UPDATE orders SET payment_lock_until = NOW() - interval '1 second' WHERE id = $1", [id]);
  const r = await cartao(id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1);
  assert.equal((await pedido(id)).payment_lock_token, null);
});

/* ---------------- trava liberada depois de erro ---------------- */

test('Mercado Pago recusa a requisição (4xx): erro para o cliente, trava liberada, nova tentativa chega ao Mercado Pago', async () => {
  const id = await novoPedido();
  mp.erroCartao = Object.assign(new Error('invalid card token'), { status: 400, cause: [{ code: 3003, description: 'Invalid card token' }] });
  const r = await cartao(id);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Token do cartão inválido/);
  let o = await pedido(id);
  assert.equal(o.payment_lock_token, null, 'trava liberada');
  assert.equal(o.payment_attempt_key, null, 'recusa do Mercado Pago é definitiva: nada a conferir');

  mp.erroCartao = null;
  const r2 = await cartao(id);
  assert.equal(r2.status, 200);
  assert.equal(mp.feitas('criarPagamentoCartao').length, 2);
  assert.equal(mp.feitas('pesquisarPagamentos').length, 0);
  o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
});

test('exceção no SDK sem resposta (tempo esgotado): trava liberada e a próxima tentativa confere no Mercado Pago antes de cobrar', async () => {
  const id = await novoPedido();
  mp.erroCartao = erroSemStatus();
  const r = await cartao(id);
  assert.equal(r.status, 502);
  assert.equal(r.body.error_code, 'payment_uncertain');
  let o = await pedido(id);
  assert.equal(o.payment_lock_token, null, 'trava liberada mesmo com exceção do SDK');
  assert.ok(o.payment_attempt_key, 'tentativa marcada como sem resposta');

  // não houve cobrança: a conferência libera e a nova tentativa cobra
  mp.erroCartao = null;
  const r2 = await cartao(id);
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.equal(mp.feitas('pesquisarPagamentos').length, 1);
  assert.equal(mp.feitas('criarPagamentoCartao').length, 2);
  o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.payment_attempt_key, null);
});

test('cobrança passou mas a resposta se perdeu: a nova tentativa acha o pagamento e NÃO cobra de novo', async () => {
  const id = await novoPedido();
  mp.cobraECaiNoTempo = true;
  const r = await cartao(id, 'tok-perdido');
  assert.equal(r.body.error_code, 'payment_uncertain');
  assert.equal(mp.pagamentos.size, 1, 'o Mercado Pago cobrou');

  mp.cobraECaiNoTempo = false;
  const r2 = await cartao(id, 'tok-novo');
  assert.equal(r2.status, 409);
  assert.equal(r2.body.error_code, 'order_already_paid');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1, 'o segundo cartão nunca foi enviado');
  assert.equal(mp.pagamentos.size, 1);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.payment_external_id, String([...mp.pagamentos.keys()][0]));
});

test('tentativa sem resposta e a conferência também falha: recusa sem cobrar (503) e mantém a marca', async () => {
  const id = await novoPedido();
  mp.erroCartao = erroSemStatus();
  await cartao(id);
  mp.erroCartao = null;
  mp.erroPesquisa = erroSemStatus('fetch failed');
  for (const r of [await cartao(id), await pix(id)]) {
    assert.equal(r.status, 503);
    assert.equal(r.body.error_code, 'payment_check_unavailable');
  }
  assert.equal(mp.feitas('criarPagamentoCartao').length, 1);
  assert.equal(mp.feitas('criarOrdemPix').length, 0);
  const o = await pedido(id);
  assert.ok(o.payment_attempt_key);
  assert.equal(o.payment_lock_token, null);
});

/* ---------------- 4. idempotência ---------------- */

test('reenvio da MESMA tentativa (mesmo token) chega com a mesma chave e devolve o mesmo pagamento', async () => {
  const id = await novoPedido();
  mp.statusCartao = 'rejected';
  const r1 = await cartao(id, 'tok-igual');
  const r2 = await cartao(id, 'tok-igual');
  const r3 = await cartao(id, 'tok-outro');
  const [c1, c2, c3] = mp.feitas('criarPagamentoCartao');
  assert.equal(c1.idempotencyKey, c2.idempotencyKey);
  assert.equal(c1.idempotencyKey, chaveIdempotencia('cartao', id, 'tok-igual'));
  assert.notEqual(c3.idempotencyKey, c1.idempotencyKey);
  assert.equal(r1.body.paymentId, r2.body.paymentId, 'o Mercado Pago devolveu o mesmo pagamento');
  assert.notEqual(r3.body.paymentId, r1.body.paymentId);
  assert.equal(mp.pagamentos.size, 2);
  assert.equal((await pedido(id)).payment_status, 'rejected');
});

/* ---------------- 5. Pix único por pedido ---------------- */

test('Pix pendente e válido do mesmo valor: devolve o mesmo QR Code sem criar outro; vencimento explícito de 1 h', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  const r1 = await pix(id);
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.equal(r1.body.amount, valorPix());
  assert.equal(r1.body.reused, false);
  assert.ok(r1.body.qrCode && r1.body.qrCodeBase64 && r1.body.ticketUrl && r1.body.expiresAt);
  const [criacao] = mp.feitas('criarOrdemPix');
  assert.equal(criacao.body.transactions.payments[0].expiration_time, 'PT1H');
  assert.equal(criacao.body.total_amount, valorPix().toFixed(2));

  const r2 = await pix(id);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.reused, true);
  for (const campo of ['paymentId', 'paymentTransactionId', 'qrCode', 'qrCodeBase64', 'ticketUrl', 'amount', 'expiresAt']) {
    assert.equal(r2.body[campo], r1.body[campo], campo);
  }
  assert.equal(mp.feitas('criarOrdemPix').length, 1);
  assert.equal(mp.feitas('cancelarOrdem').length, 0);

  const o = await pedido(id);
  assert.equal(o.pix_order_id, r1.body.paymentId);
  assert.equal(o.payment_external_id, r1.body.paymentId);
  assert.equal(Number(o.total), valorPix());
});

test('Pix vencido (ou perto de vencer): cancela o anterior no Mercado Pago e cria um novo, com outra chave', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  const r1 = await pix(id);
  await pool.query("UPDATE orders SET pix_expires_at = NOW() + interval '2 minutes' WHERE id = $1", [id]);
  const r2 = await pix(id);
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.notEqual(r2.body.paymentId, r1.body.paymentId);
  assert.notEqual(r2.body.qrCode, r1.body.qrCode);
  assert.deepEqual(mp.feitas('cancelarOrdem').map((c) => c.id), [r1.body.paymentId], 'o anterior foi cancelado antes');
  const [c1, c2] = mp.feitas('criarOrdemPix');
  assert.notEqual(c1.idempotencyKey, c2.idempotencyKey);
  assert.equal(mp.ordens.get(r1.body.paymentId).status, 'canceled');
  const o = await pedido(id);
  assert.equal(o.pix_order_id, r2.body.paymentId);
  assert.equal(o.pix_seq, 1);

  // QR já vencido: mesmo caminho (o Mercado Pago não deixa cancelar; a consulta diz que venceu)
  mp.ordens.get(r2.body.paymentId).status = 'expired';
  mp.ordens.get(r2.body.paymentId).transactions.payments[0].status = 'expired';
  await pool.query("UPDATE orders SET pix_expires_at = NOW() - interval '1 minute' WHERE id = $1", [id]);
  const r3 = await pix(id);
  assert.equal(r3.status, 200);
  assert.notEqual(r3.body.paymentId, r2.body.paymentId);
  assert.equal(mp.feitas('criarOrdemPix').length, 3);
});

test('Pix de outro valor: cancela o anterior e cria um com o valor novo', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  const r1 = await pix(id);
  await pool.query('UPDATE orders SET pix_amount = 99.99 WHERE id = $1', [id]);
  const r2 = await pix(id);
  assert.equal(r2.status, 200);
  assert.notEqual(r2.body.paymentId, r1.body.paymentId);
  assert.equal(r2.body.amount, valorPix());
  assert.equal(mp.feitas('cancelarOrdem').length, 1);
});

test('Pix anterior que não dá para cancelar e ainda vale com outro valor: não cria um segundo QR Code', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  await pix(id);
  await pool.query('UPDATE orders SET pix_amount = 99.99 WHERE id = $1', [id]);
  mp.erroCancelar = erroMP(500, 'internal error');
  const r = await pix(id);
  assert.equal(r.status, 409);
  assert.equal(r.body.error_code, 'pix_pending');
  assert.equal(mp.feitas('criarOrdemPix').length, 1);

  // Mercado Pago fora do ar (nem cancela nem consulta): também não cria
  mp.erroBuscarOrdem = erroSemStatus('fetch failed');
  const r2 = await pix(id);
  assert.equal(r2.status, 503);
  assert.equal(mp.feitas('criarOrdemPix').length, 1);
});

test('Pix anterior que já foi pago (webhook atrasado): marca o pedido pago e não gera outro', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  const r1 = await pix(id);
  mp.pagarPix(r1.body.paymentId);
  await pool.query("UPDATE orders SET pix_expires_at = NOW() - interval '1 minute' WHERE id = $1", [id]);
  const r2 = await pix(id);
  assert.equal(r2.status, 409);
  assert.equal(r2.body.error_code, 'order_already_paid');
  assert.equal(mp.feitas('criarOrdemPix').length, 1);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.status, 'confirmed');
});

test('resposta do Pix perdida: repetir usa a mesma chave e o Mercado Pago devolve a MESMA cobrança', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  mp.criaPixECaiNoTempo = true;
  const r1 = await pix(id);
  assert.equal(r1.status, 502);
  assert.equal(r1.body.error_code, 'payment_uncertain');
  mp.criaPixECaiNoTempo = false;
  const r2 = await pix(id);
  assert.equal(r2.status, 200);
  const [c1, c2] = mp.feitas('criarOrdemPix');
  assert.equal(c1.idempotencyKey, c2.idempotencyKey);
  assert.equal(mp.ordens.size, 1, 'um QR Code só no Mercado Pago');
  assert.equal(r2.body.paymentId, [...mp.ordens.keys()][0]);
});

test('cartão num pedido com Pix válido aguardando pagamento: recusado (o cliente pagaria os dois)', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  await pix(id);
  const r = await cartao(id);
  assert.equal(r.status, 409);
  assert.equal(r.body.error_code, 'pix_pending');
  assert.equal(mp.feitas('criarPagamentoCartao').length, 0);
});

/* ---------------- 6. webhook confere o valor ---------------- */

test('webhook: Pix pago com o valor certo marca pago e confirmado (QR Code descartado)', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  const r = await pix(id);
  mp.pagarPix(r.body.paymentId);
  const w = await webhook('order', r.body.paymentId);
  assert.equal(w.status, 200);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.status, 'confirmed');
  assert.equal(o.payment_review, null);
  assert.equal(o.pix_qr_code_base64, null);
  assert.equal(o.payment_external_id, r.body.paymentId);
  // aviso repetido (o Mercado Pago reenvia): nada muda
  await pool.query("UPDATE orders SET status = 'shipped' WHERE id = $1", [id]);
  await webhook('order', r.body.paymentId);
  assert.equal((await pedido(id)).status, 'shipped', 'pedido enviado não volta para confirmado');
});

test('webhook: diferença de R$ 0,01 é tolerada', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  const r = await pix(id);
  mp.pagarPix(r.body.paymentId, (valorPix() - 0.01).toFixed(2));
  await webhook('order', r.body.paymentId);
  assert.equal((await pedido(id)).payment_status, 'paid');
});

test('webhook: valor pago diferente NÃO marca pago; fica em conferência para o admin, com o pagamento registrado', async () => {
  const id = await novoPedido({ payment_method: 'pix' });
  const r = await pix(id);
  mp.pagarPix(r.body.paymentId, '10.00');
  const w = await webhook('order', r.body.paymentId);
  assert.equal(w.status, 200);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'pending', 'não foi marcado como pago');
  assert.equal(o.status, 'pending', 'continua um status que o admin e a máquina de estados conhecem');
  assert.equal(o.payment_review, 'valor_divergente');
  assert.equal(o.payment_review_external_id, r.body.paymentId);
  assert.equal(Number(o.payment_review_amount), 10);
  assert.ok(o.payment_review_at);
  assert.equal(o.payment_external_id, r.body.paymentId, 'id externo salvo');
  assert.equal(o.payment_mp_status, 'processed', 'status do Mercado Pago salvo');
  // o pedido não pode ser cobrado de novo enquanto estiver em conferência
  const de_novo = await pix(id);
  assert.equal(de_novo.status, 409);
  assert.equal(de_novo.body.error_code, 'payment_in_review');
  assert.equal(mp.feitas('criarOrdemPix').length, 1);
});

test('webhook de cartão: valor certo marca pago; aprovado com outro valor fica em conferência', async () => {
  const certo = await novoPedido();
  mp.statusCartao = 'in_process';
  const r = await cartao(certo);
  mp.pagamentos.get(String(r.body.paymentId)).status = 'approved';
  await webhook('payment', r.body.paymentId);
  assert.equal((await pedido(certo)).payment_status, 'paid');

  const errado = await novoPedido();
  const r2 = await cartao(errado);
  mp.pagamentos.get(String(r2.body.paymentId)).status = 'approved';
  mp.pagamentos.get(String(r2.body.paymentId)).transaction_amount = 1;
  await webhook('payment', r2.body.paymentId);
  const o = await pedido(errado);
  assert.equal(o.payment_status, 'pending');
  assert.equal(o.payment_review, 'valor_divergente');
  assert.equal(Number(o.payment_review_amount), 1);
});

test('webhook: aviso atrasado de tentativa antiga (recusada, QR Code substituído) não mexe no pedido pago nem no Pix novo', async () => {
  // cartão recusado e depois aprovado: o aviso atrasado da recusa chega por último
  const id = await novoPedido();
  mp.statusCartao = 'rejected';
  const recusado = await cartao(id);
  mp.statusCartao = 'approved';
  await cartao(id);
  await webhook('payment', recusado.body.paymentId);
  let o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.status, 'confirmed');

  // QR Code substituído: o aviso de cancelamento do antigo não cancela o pedido
  const idPix = await novoPedido({ payment_method: 'pix' });
  const p1 = await pix(idPix);
  await pool.query("UPDATE orders SET pix_expires_at = NOW() - interval '1 minute' WHERE id = $1", [idPix]);
  const p2 = await pix(idPix);
  assert.notEqual(p2.body.paymentId, p1.body.paymentId);
  await webhook('order', p1.body.paymentId);
  o = await pedido(idPix);
  assert.equal(o.status, 'pending');
  assert.equal(o.payment_status, 'pending');
  assert.equal(o.pix_order_id, p2.body.paymentId);

  // já o Pix atual vencido cancela o pedido, como antes
  mp.ordens.get(p2.body.paymentId).status = 'expired';
  mp.ordens.get(p2.body.paymentId).transactions.payments[0].status = 'expired';
  await webhook('order', p2.body.paymentId);
  o = await pedido(idPix);
  assert.equal(o.payment_status, 'cancelled');
  assert.equal(o.status, 'cancelled');
});

test('webhook: segundo pagamento aprovado num pedido já pago fica registrado em conferência (pagamento duplicado)', async () => {
  const id = await novoPedido();
  const r = await cartao(id);
  // um pagamento por fora (Pix pago) do mesmo pedido
  mp.ordens.set('ORDEXTRA' + id, {
    id: 'ORDEXTRA' + id, status: 'processed', external_reference: String(id), total_amount: '100.00',
    transactions: { payments: [{ id: 'PAYEXTRA' + id, status: 'processed', amount: '100.00', paid_amount: '100.00' }] }
  });
  await webhook('order', 'ORDEXTRA' + id);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.payment_external_id, String(r.body.paymentId), 'o primeiro pagamento continua o do pedido');
  assert.equal(o.payment_review, 'pagamento_duplicado');
  assert.equal(o.payment_review_external_id, 'ORDEXTRA' + id);
});

test('webhook: pagamento aprovado em pedido cancelado é registrado e fica em conferência', async () => {
  const id = await novoPedido({ status: 'cancelled' });
  mp.pagamentos.set('8800' + id, { id: Number('8800' + id), status: 'approved', transaction_amount: 100, external_reference: String(id), payment_type_id: 'credit_card' });
  await webhook('payment', '8800' + id);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.status, 'cancelled');
  assert.equal(o.payment_review, 'pago_em_pedido_cancelado');
});

test('webhook: falha ao consultar o Mercado Pago responde erro para o aviso ser reenviado (pagamento não se perde)', async () => {
  const id = await novoPedido();
  mp.erroBuscarPagamento = erroSemStatus('fetch failed');
  const w = await webhook('payment', '123456');
  assert.equal(w.status, 500);
  mp.erroBuscarPagamento = null;
  // id que o Mercado Pago não conhece: 200 (não adianta reenviar)
  assert.equal((await webhook('payment', '999999999')).status, 200);
  // reenvio depois que o Mercado Pago voltou: registrado
  mp.pagamentos.set('9900' + id, { id: Number('9900' + id), status: 'approved', transaction_amount: 100, external_reference: String(id), payment_type_id: 'credit_card' });
  assert.equal((await webhook('payment', '9900' + id)).status, 200);
  assert.equal((await pedido(id)).payment_status, 'paid');
});

test('Mercado Pago simulado não pode ser ligado em produção', () => {
  const antes = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(() => usarMercadoPagoSimulado({}), /produção/);
  } finally {
    process.env.NODE_ENV = antes;
  }
});

/* ---------------- consulta de status: id validado antes do SDK ---------------- */
/* Mitigação do path traversal do SDK 3.1.0 em Payment.get: só ids no formato que o sistema gera
   (número do pagamento de cartão, "ORD..." da order do Pix) e de um pedido do próprio cliente. */

const consultar = (paymentId, user = { id: 1, role: 'customer' }) =>
  chamar(getPaymentStatus, {}, { params: { paymentId }, user });

async function novoUsuario() {
  const r = await pool.query(
    "INSERT INTO users (name, email, password, role) VALUES ('Teste Travas', $1, 'x', 'customer') RETURNING id",
    ['travas.' + Date.now() + '.' + usuarios.length + '@teste.com']
  );
  usuarios.push(r.rows[0].id);
  return { id: r.rows[0].id, role: 'customer' };
}

test('status: aceita o id numérico do cartão e o id alfanumérico da order do Pix; nada que monte outro caminho', () => {
  assert.equal(tipoDoIdDePagamento('1325718842'), 'pagamento');
  assert.equal(tipoDoIdDePagamento('ORD01JQ4S4KY8HWQ6NA5PXB65B3D3'), 'ordem');
  // o formato exato do id da order não é garantido pela documentação: qualquer id só de letras,
  // números, "-" e "_" passa (quem barra id de outra pessoa é a conferência do dono, logo depois)
  assert.equal(tipoDoIdDePagamento('PAY01JQ4S4KY8HWQ6NA5PXB65B3D3'), 'ordem');
  assert.equal(tipoDoIdDePagamento('ord01abc'), 'ordem');
  assert.equal(tipoDoIdDePagamento('a1b2-c3d4_e5'), 'ordem');
  for (const ruim of ['', '../../v1/payments', '123/../../users/me', '..%2F..%2Fusers', '%2e%2e', '1 OR 1=1', '12.5',
    'x', 'ORD../x', 'ORD01?x=1', 'ORD#x', '123456789012345678901', ' 123', '123\n', 'ORD01\\x', '-ORD01', 'A'.repeat(65),
    undefined, null, 123, ['123']]) {
    assert.equal(tipoDoIdDePagamento(ruim), null, JSON.stringify(ruim));
  }
});

test('status: id fora do formato responde 400 sem chamar o Mercado Pago', async () => {
  for (const ruim of ['../../users/me', '..%2F..%2Fv1%2Fusers%2Fme', '123/../456', 'x', 'ORD/../../v1/payments']) {
    const r = await consultar(ruim);
    assert.equal(r.status, 400, ruim);
    assert.equal(r.body.message, 'Identificador de pagamento inválido.');
  }
  assert.equal(mp.chamadas.length, 0, 'nada chegou ao SDK');
});

test('status: id que não é de um pedido do cliente responde 404 sem chamar o Mercado Pago; o dono e o admin consultam', async () => {
  const dona = await novoUsuario();
  const outra = await novoUsuario();
  const id = await novoPedido({ payment_method: 'pix', user_id: dona.id });
  const criado = await chamar(processPix, { orderId: id, email: 'travas@teste.com', cpf: CPF }, { user: dona });
  assert.equal(criado.status, 200, JSON.stringify(criado.body));
  const ordem = criado.body.paymentId;
  mp.chamadas.length = 0;

  assert.equal((await consultar(ordem, outra)).status, 404, 'pedido de outra pessoa');
  assert.equal((await consultar('ORDNAOEXISTE123', dona)).status, 404, 'id que nenhum pedido tem');
  assert.equal((await consultar('987654321', dona)).status, 404);
  assert.equal(mp.chamadas.length, 0);

  const r = await consultar(ordem, dona);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'action_required');
  assert.deepEqual(mp.chamadas.map((c) => c.op), ['buscarOrdem'], 'id ORD vai direto à API de Orders');
  mp.pagarPix(ordem);
  assert.equal((await consultar(ordem, { id: 999999, role: 'admin' })).body.status, 'processed', 'admin consulta qualquer pedido');
});

test('status: pagamento de cartão do cliente consulta a API de pagamentos', async () => {
  const dono = await novoUsuario();
  const id = await novoPedido({ user_id: dono.id });
  mp.statusCartao = 'in_process';
  const pago = await chamar(processCard, {
    orderId: id, token: 'tok-status', installments: 1, paymentMethodId: 'visa', email: 'travas@teste.com', cpf: CPF
  }, { user: dono });
  mp.chamadas.length = 0;
  const r = await consultar(String(pago.body.paymentId), dono);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'in_process');
  assert.equal(r.body.amount, 100);
  assert.deepEqual(mp.chamadas.map((c) => c.op), ['buscarPagamento']);
});
