import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/database/connection.js';
import { usarMercadoPagoSimulado } from '../src/services/mercadoPago.js';
import { registrarPagamento, infoDaOrdem } from '../src/controllers/paymentController.js';
import { cancelMyOrder, updateOrderStatus } from '../src/controllers/orderController.js';
import { cancelarPixVencidos, situacaoDoPix, iniciarRotinaPixVencido, MARGEM_MINUTOS } from '../src/services/pixVencido.js';
import { aoCancelarPedido, devolverUsoDoCupom, motivoCancelamentoMercadoPago } from '../src/services/cancelamentoPedido.js';

/* Pix vencido vira cancelado sozinho e todo cancelamento devolve o uso do cupom UMA vez.
   Chama a rotina e os controllers direto (sem HTTP), com o banco de verdade e o Mercado Pago
   SIMULADO. Cria cupom, usuário e pedidos próprios ("Teste Pix Vencido") e apaga tudo no fim.
   O simulado responde "sem resposta" para Pix que não é destes testes: pedidos de outros testes
   nunca são cancelados por esta rotina aqui (só os vencidos há mais de 24 h, como em produção). */

const NOME = 'Teste Pix Vencido';
const SUFIXO = String(Date.now()).slice(-7);
const pedidos = [];
let cupom = null;
let usuario = null;
let mp = null;
let seq = 0;

/* ---------------- Mercado Pago simulado ---------------- */

function erroMP(status, mensagem) {
  return Object.assign(new Error(mensagem), { status, data: { message: mensagem } });
}

function criarMpSimulado() {
  const s = {
    chamadas: [],
    ordens: new Map(),
    pagamentos: new Map(),
    foraDoAr: false,
    naoCancela: false,
    aoBuscar: null, // (id) => Promise: algo que acontece "no meio" da consulta
    feitas(op) { return s.chamadas.filter((c) => c.op === op); },
    ordem(id, status, valor = '100.00') {
      s.ordens.set(id, {
        id, status, external_reference: null, total_amount: valor,
        transactions: { payments: [{ id: 'PAY' + id, status, amount: valor, paid_amount: status === 'processed' ? valor : undefined }] }
      });
    },
    async buscarOrdem(id) {
      s.chamadas.push({ op: 'buscarOrdem', id: String(id) });
      if (s.aoBuscar) await s.aoBuscar(String(id));
      if (s.foraDoAr) throw new Error('fetch failed');
      const o = s.ordens.get(String(id));
      if (!o) throw new Error('Pix de outro teste: sem resposta'); // nunca "404" para o que não é daqui
      return JSON.parse(JSON.stringify(o));
    },
    async cancelarOrdem(id) {
      s.chamadas.push({ op: 'cancelarOrdem', id: String(id) });
      if (s.foraDoAr) throw new Error('fetch failed');
      const o = s.ordens.get(String(id));
      if (!o) throw new Error('Pix de outro teste: sem resposta');
      if (s.naoCancela || o.status !== 'action_required') throw erroMP(409, 'Order cannot be canceled');
      o.status = 'canceled';
      o.transactions.payments[0].status = 'canceled';
      return JSON.parse(JSON.stringify(o));
    },
    async buscarPagamento(id) {
      s.chamadas.push({ op: 'buscarPagamento', id: String(id) });
      if (s.foraDoAr) throw new Error('fetch failed');
      const p = s.pagamentos.get(String(id));
      if (!p) throw new Error('Pagamento de outro teste: sem resposta');
      return JSON.parse(JSON.stringify(p));
    }
  };
  return s;
}

/* ---------------- dados ---------------- */

async function usosDoCupom() {
  return (await pool.query('SELECT times_used FROM coupons WHERE id = $1', [cupom.id])).rows[0].times_used;
}

const pedido = async (id) => (await pool.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];

/* pedido pendente no Pix com cupom (uso já contado, como na criação do pedido).
   vencidoHaMin: minutos desde o vencimento do Pix (negativo = ainda vale) */
async function pedidoPix({ vencidoHaMin = 30, statusMP = 'expired', comCupom = true, campos = {} } = {}) {
  const pixId = 'ORDPIXV' + SUFIXO + '-' + (++seq);
  const r = await pool.query(`
    INSERT INTO orders (customer_name, customer_email, customer_phone, subtotal, delivery_fee, total, payment_method,
                        delivery_type, user_id, coupon_id, coupon_code, coupon_discount,
                        pix_order_id, pix_payment_id, pix_qr_code, pix_qr_code_base64, pix_amount, pix_expires_at,
                        payment_external_id, payment_mp_status)
    VALUES ($1, 'pixvencido@teste.com', '11988887777', 110, 0, 100, 'pix', 'pickup', $2, $3, $4, $5,
            $6, 'PAY' || $6, 'copia-e-cola', 'QkFTRTY0', 100, NOW() - make_interval(mins => $7), $6, 'action_required')
    RETURNING id
  `, [NOME, usuario.id, comCupom ? cupom.id : null, comCupom ? cupom.code : null, comCupom ? 10 : 0, pixId, vencidoHaMin]);
  const id = r.rows[0].id;
  pedidos.push(id);
  if (comCupom) await pool.query('UPDATE coupons SET times_used = times_used + 1 WHERE id = $1', [cupom.id]);
  if (statusMP) mp.ordem(pixId, statusMP);
  const extras = Object.keys(campos);
  if (extras.length) {
    const sets = extras.map((c, i) => c + ' = $' + (i + 2));
    await pool.query('UPDATE orders SET ' + sets.join(', ') + ' WHERE id = $1', [id].concat(extras.map((c) => campos[c])));
  }
  return { id, pixId };
}

/* aviso do Mercado Pago sobre o Pix do pedido (o que o webhook faz depois de validar e consultar) */
async function avisoDoMercadoPago(id, pixId) {
  const ordem = JSON.parse(JSON.stringify(mp.ordens.get(pixId)));
  ordem.external_reference = String(id);
  return registrarPagamento(id, infoDaOrdem(ordem));
}

async function chamar(handler, { body = {}, params = {}, query = {}, user } = {}) {
  const req = { body, params, query, headers: {}, user: user || { id: usuario.id, role: 'customer' } };
  const res = {
    statusCode: 200, body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

before(async () => {
  const u = await pool.query(
    "INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', 'customer') RETURNING id",
    [NOME, 'pix.vencido.' + SUFIXO + '@teste.com']
  );
  usuario = { id: u.rows[0].id };
  const c = await pool.query(
    "INSERT INTO coupons (code, discount_type, discount_value, max_uses, times_used) VALUES ($1, 'fixed', 10, 50, 5) RETURNING id, code",
    ['TSTPIXV' + SUFIXO]
  );
  cupom = c.rows[0];
});

beforeEach(() => {
  mp = criarMpSimulado();
  usarMercadoPagoSimulado(mp);
});

after(async () => {
  usarMercadoPagoSimulado(null);
  if (pedidos.length) await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidos]);
  if (cupom) await pool.query('DELETE FROM coupons WHERE id = $1', [cupom.id]);
  if (usuario) await pool.query('DELETE FROM users WHERE id = $1', [usuario.id]);
  await pool.end();
});

/* ---------------- regras sem banco ---------------- */

test('situação do Pix no Mercado Pago: pago, encerrado ou ainda aceitando pagamento', () => {
  assert.equal(situacaoDoPix({ status: 'processed', statusOrdem: 'processed' }).situacao, 'pago');
  assert.equal(situacaoDoPix({ status: 'action_required', statusOrdem: 'processed' }).situacao, 'pago');
  assert.equal(situacaoDoPix({ status: 'approved' }).situacao, 'pago', 'API de pagamentos (pedido antigo)');
  for (const s of ['expired', 'canceled', 'cancelled', 'failed', 'rejected', 'refunded']) {
    assert.equal(situacaoDoPix({ status: s, statusOrdem: s }).situacao, 'encerrado', s);
  }
  assert.equal(situacaoDoPix({ status: 'action_required', statusOrdem: 'expired' }).situacao, 'encerrado');
  assert.equal(situacaoDoPix({ status: 'action_required', statusOrdem: 'action_required' }).situacao, 'ativo');
  assert.equal(situacaoDoPix({ status: 'pending' }).situacao, 'ativo');
});

test('motivo do cancelamento pelo Mercado Pago: Pix expirado = Pix vencido; estorno; cancelado', () => {
  assert.equal(motivoCancelamentoMercadoPago({ metodo: 'pix', status: 'expired' }), 'pix_vencido');
  assert.equal(motivoCancelamentoMercadoPago({ metodo: 'pix', status: 'refunded' }), 'pagamento_estornado');
  assert.equal(motivoCancelamentoMercadoPago({ metodo: 'cartao', status: 'refunded' }), 'pagamento_estornado');
  assert.equal(motivoCancelamentoMercadoPago({ metodo: 'pix', status: 'canceled' }), 'pagamento_cancelado');
  assert.equal(motivoCancelamentoMercadoPago({ metodo: 'cartao', status: 'expired' }), 'pagamento_cancelado');
});

/* ---------------- rotina do Pix vencido ---------------- */

test('Pix vencido e encerrado no Mercado Pago: pedido cancelado, uso do cupom volta uma vez, estoque intocado', async () => {
  const estoqueAntes = (await pool.query('SELECT id, stock FROM products ORDER BY id')).rows;
  const { id, pixId } = await pedidoPix({ vencidoHaMin: MARGEM_MINUTOS + 5, statusMP: 'expired' });
  const usos = await usosDoCupom();

  await cancelarPixVencidos();
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.payment_status, 'cancelled');
  assert.equal(o.payment_mp_status, 'expired');
  assert.equal(o.cancel_reason, 'pix_vencido');
  assert.ok(o.cancelled_at, 'cancelled_at gravado');
  assert.ok(o.coupon_use_returned_at, 'devolução do cupom marcada');
  assert.equal(o.pix_qr_code_base64, null, 'QR Code descartado');
  assert.equal(await usosDoCupom(), usos - 1, 'uso do cupom devolvido');
  assert.deepEqual(mp.feitas('cancelarOrdem'), [], 'já estava encerrado: nada a cancelar no Mercado Pago');
  assert.ok(mp.feitas('buscarOrdem').some((c) => c.id === pixId), 'consultou o Mercado Pago antes');

  // de novo: nada muda e o cupom não é devolvido duas vezes
  await cancelarPixVencidos();
  await devolverUsoDoCupom(pool, id);
  await aoCancelarPedido(pool, id, 'admin');
  assert.equal(await usosDoCupom(), usos - 1);
  assert.equal((await pedido(id)).cancel_reason, 'pix_vencido', 'fica o primeiro motivo');
  assert.deepEqual((await pool.query('SELECT id, stock FROM products ORDER BY id')).rows, estoqueAntes, 'estoque não muda');
});

test('Pix vencido que o Mercado Pago ainda aceita: cancela lá primeiro e depois aqui', async () => {
  const { id, pixId } = await pedidoPix({ statusMP: 'action_required' });
  const usos = await usosDoCupom();
  await cancelarPixVencidos();
  assert.deepEqual(mp.feitas('cancelarOrdem').map((c) => c.id), [pixId]);
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.payment_mp_status, 'canceled');
  assert.equal(await usosDoCupom(), usos - 1);
});

test('pago no último segundo: a consulta acha o pagamento, marca pago e NÃO cancela', async () => {
  const { id } = await pedidoPix({ statusMP: 'processed' });
  const usos = await usosDoCupom();
  await cancelarPixVencidos();
  const o = await pedido(id);
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.status, 'confirmed');
  assert.equal(o.cancel_reason, null);
  assert.equal(await usosDoCupom(), usos, 'cupom continua usado');
});

test('Mercado Pago fora do ar: fica para a próxima rodada; vencido há mais de 24 h cancela mesmo assim', async () => {
  mp.foraDoAr = true;
  const recente = await pedidoPix({ statusMP: 'action_required' });
  const antigo = await pedidoPix({ vencidoHaMin: 25 * 60, statusMP: 'action_required' });
  const usos = await usosDoCupom();
  await cancelarPixVencidos();
  assert.equal((await pedido(recente.id)).status, 'pending', 'não arrisca cancelar sem consultar');
  const o = await pedido(antigo.id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.cancel_reason, 'pix_vencido');
  assert.equal(o.payment_mp_status, 'action_required', 'sem confirmar no Mercado Pago, fica o último status conhecido');
  assert.equal(await usosDoCupom(), usos - 1, 'só o antigo devolveu o uso');

  // voltou: o recente é conferido e cancelado
  mp.foraDoAr = false;
  await cancelarPixVencidos();
  assert.equal((await pedido(recente.id)).status, 'cancelled');
  assert.equal(await usosDoCupom(), usos - 2);
});

test('Pix que o Mercado Pago não deixa cancelar e ainda aceita pagamento: espera (não cancela aqui)', async () => {
  mp.naoCancela = true;
  const { id } = await pedidoPix({ statusMP: 'action_required' });
  await cancelarPixVencidos();
  assert.equal((await pedido(id)).status, 'pending');
});

test('nunca cancela: Pix ainda valendo ou recém-vencido, pago, em conferência, cartão em análise, pagamento em andamento, já confirmado', async () => {
  const casos = {
    valendo: await pedidoPix({ vencidoHaMin: -30 }),
    recemVencido: await pedidoPix({ vencidoHaMin: MARGEM_MINUTOS - 5 }),
    pago: await pedidoPix({ campos: { payment_status: 'paid', status: 'confirmed' } }),
    conferencia: await pedidoPix({ campos: { payment_review: 'valor_divergente', payment_review_at: new Date() } }),
    cartaoEmAnalise: await pedidoPix({ campos: { payment_method: 'cartao', payment_mp_status: 'in_process', payment_external_id: '987654321' } }),
    tentativaCartao: await pedidoPix({ campos: { payment_attempt_key: 'chave-em-aberto' } }),
    processando: await pedidoPix({ campos: { payment_lock_token: 'outra-requisicao', payment_lock_until: new Date(Date.now() + 60000) } }),
    confirmadoPeloAdmin: await pedidoPix({ campos: { status: 'confirmed' } })
  };
  const usos = await usosDoCupom();
  await cancelarPixVencidos();
  for (const [nome, { id, pixId }] of Object.entries(casos)) {
    const o = await pedido(id);
    assert.notEqual(o.status, 'cancelled', nome);
    assert.equal(o.cancel_reason, null, nome);
    assert.ok(!mp.chamadas.some((c) => c.id === pixId), nome + ': nem consulta o Mercado Pago');
  }
  assert.equal(await usosDoCupom(), usos);
});

test('pagamento confirmado entre a consulta e o cancelamento: a conferência final não cancela', async () => {
  const { id, pixId } = await pedidoPix({ statusMP: 'expired' });
  mp.aoBuscar = async (pid) => {
    if (pid === pixId) await pool.query("UPDATE orders SET payment_status = 'paid', status = 'confirmed' WHERE id = $1", [id]);
  };
  const usos = await usosDoCupom();
  await cancelarPixVencidos();
  const o = await pedido(id);
  assert.equal(o.status, 'confirmed');
  assert.equal(o.payment_status, 'paid');
  assert.equal(await usosDoCupom(), usos);
});

test('outro Pix gerado entre a consulta e o cancelamento: não cancela pelo Pix antigo', async () => {
  const { id, pixId } = await pedidoPix({ statusMP: 'expired' });
  mp.aoBuscar = async (pid) => {
    if (pid === pixId) {
      await pool.query("UPDATE orders SET pix_order_id = 'ORDNOVO' || id, pix_expires_at = NOW() + interval '1 hour' WHERE id = $1", [id]);
    }
  };
  await cancelarPixVencidos();
  assert.equal((await pedido(id)).status, 'pending');
});

test('duas instâncias ao mesmo tempo: cancela uma vez e devolve o uso do cupom uma vez', async () => {
  const lista = [await pedidoPix(), await pedidoPix(), await pedidoPix({ statusMP: 'action_required' })];
  const usos = await usosDoCupom();
  await Promise.all([cancelarPixVencidos(), cancelarPixVencidos(), cancelarPixVencidos()]);
  for (const { id } of lista) assert.equal((await pedido(id)).status, 'cancelled');
  assert.equal(await usosDoCupom(), usos - lista.length);
});

test('pedido antigo (sem as colunas pix_*): Pix de 24 h pela última atualização; consulta pela API de pagamentos', async () => {
  const pagamentoId = String(800000000 + Number(SUFIXO));
  const { id } = await pedidoPix({ statusMP: null });
  await pool.query(`
    UPDATE orders SET pix_order_id = NULL, pix_payment_id = NULL, pix_expires_at = NULL, payment_external_id = $2,
                      updated_at = LOCALTIMESTAMP - interval '25 hours'
    WHERE id = $1
  `, [id, pagamentoId]);
  mp.pagamentos.set(pagamentoId, { id: Number(pagamentoId), status: 'cancelled', payment_method_id: 'pix', transaction_amount: 100, external_reference: String(id) });
  const usos = await usosDoCupom();
  await cancelarPixVencidos();
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.cancel_reason, 'pix_vencido');
  assert.equal(await usosDoCupom(), usos - 1);
  assert.ok(mp.feitas('buscarPagamento').some((c) => c.id === pagamentoId));
});

test('pedido sem cupom: cancela sem mexer em cupom nenhum', async () => {
  const { id } = await pedidoPix({ comCupom: false });
  const usos = await usosDoCupom();
  await cancelarPixVencidos();
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.coupon_use_returned_at, null);
  assert.equal(await usosDoCupom(), usos);
});

test('rotina: rodadas não se sobrepõem e PIX_VENCIDO_ROTINA=desligada desliga', async () => {
  const antes = process.env.PIX_VENCIDO_ROTINA;
  try {
    process.env.PIX_VENCIDO_ROTINA = 'desligada';
    assert.equal(iniciarRotinaPixVencido({ atrasoInicialMs: 60000 }), null);
    delete process.env.PIX_VENCIDO_ROTINA;
    const rotina = iniciarRotinaPixVencido({ atrasoInicialMs: 60000, intervaloMinutos: 60 });
    try {
      const a = rotina.rodar();
      const b = rotina.rodar();
      assert.equal(a, b, 'a segunda chamada espera a rodada em andamento');
      const resumo = await a;
      assert.ok(resumo && typeof resumo.verificados === 'number');
    } finally {
      rotina.parar();
    }
  } finally {
    if (antes === undefined) delete process.env.PIX_VENCIDO_ROTINA;
    else process.env.PIX_VENCIDO_ROTINA = antes;
  }
});

/* ---------------- outros caminhos de cancelamento ---------------- */

test('aviso do Mercado Pago de Pix expirado: pedido cancelado como Pix vencido e uso do cupom volta uma vez (aviso repetido não devolve de novo)', async () => {
  const { id, pixId } = await pedidoPix({ vencidoHaMin: 1, statusMP: 'expired' });
  const usos = await usosDoCupom();
  assert.equal((await avisoDoMercadoPago(id, pixId)).efeito, 'atualizado');
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.payment_status, 'cancelled');
  assert.equal(o.cancel_reason, 'pix_vencido');
  assert.equal(await usosDoCupom(), usos - 1);
  await avisoDoMercadoPago(id, pixId);
  assert.equal(await usosDoCupom(), usos - 1);
});

test('aviso de estorno num pedido pago: cancelado como estornado e uso do cupom volta', async () => {
  const { id, pixId } = await pedidoPix({ vencidoHaMin: -30, statusMP: 'refunded', campos: { payment_status: 'paid', status: 'confirmed' } });
  const usos = await usosDoCupom();
  await avisoDoMercadoPago(id, pixId);
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.payment_status, 'refunded');
  assert.equal(o.cancel_reason, 'pagamento_estornado');
  assert.equal(await usosDoCupom(), usos - 1);
});

test('pedido cancelado antes desta versão: aviso repetido não devolve o uso (só a troca de status devolve)', async () => {
  const { id, pixId } = await pedidoPix({ vencidoHaMin: 1, statusMP: 'refunded', campos: { status: 'cancelled', payment_status: 'paid' } });
  const usos = await usosDoCupom();
  await avisoDoMercadoPago(id, pixId);
  const o = await pedido(id);
  assert.equal(o.payment_status, 'refunded');
  assert.equal(o.coupon_use_returned_at, null);
  assert.equal(await usosDoCupom(), usos);
});

test('cliente cancela: uso do cupom volta; cancelar de novo é recusado e não devolve outra vez', async () => {
  const { id } = await pedidoPix({ vencidoHaMin: -30 });
  const usos = await usosDoCupom();
  const r = await chamar(cancelMyOrder, { params: { id: String(id) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.cancel_reason, 'cliente');
  assert.equal(await usosDoCupom(), usos - 1);
  const de_novo = await chamar(cancelMyOrder, { params: { id: String(id) } });
  assert.equal(de_novo.status, 400);
  assert.equal(await usosDoCupom(), usos - 1);
  // pedido de outra pessoa: 404, nada muda
  const outro = await pedidoPix({ vencidoHaMin: -30 });
  const alheio = await chamar(cancelMyOrder, { params: { id: String(outro.id) }, user: { id: -1, role: 'customer' } });
  assert.equal(alheio.status, 404);
  assert.equal((await pedido(outro.id)).status, 'pending');
});

test('admin cancela: uso do cupom volta uma vez; trocas que não são cancelamento não mexem no cupom', async () => {
  const { id } = await pedidoPix({ vencidoHaMin: -30, campos: { payment_status: 'paid', status: 'confirmed' } });
  const usos = await usosDoCupom();
  const admin = { id: usuario.id, role: 'admin' };

  const confirmar = await pedidoPix({ vencidoHaMin: -30 });
  const r1 = await chamar(updateOrderStatus, { params: { id: String(confirmar.id) }, body: { status: 'confirmed' }, user: admin });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.equal((await pedido(confirmar.id)).status, 'confirmed');
  assert.equal(await usosDoCupom(), usos + 1, 'o pedido novo contou o uso; confirmar não devolve');

  const r = await chamar(updateOrderStatus, { params: { id: String(id) }, body: { status: 'cancelled' }, user: admin });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const o = await pedido(id);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.cancel_reason, 'admin');
  assert.equal(await usosDoCupom(), usos);

  const r2 = await chamar(updateOrderStatus, { params: { id: String(id) }, body: { status: 'cancelled' }, user: admin });
  assert.equal(r2.status, 400, 'cancelado não volta nem cancela de novo');
  assert.equal(await usosDoCupom(), usos);

  // retirada: "pronto para retirada" segue gerando o código, sem mexer no cupom
  await pool.query("UPDATE orders SET status = 'preparing' WHERE id = $1", [confirmar.id]);
  const r3 = await chamar(updateOrderStatus, { params: { id: String(confirmar.id) }, body: { status: 'ready_for_pickup' }, user: admin });
  assert.equal(r3.status, 200, JSON.stringify(r3.body));
  assert.match(String(r3.body.pickup_code), /^\d{6}$/);
  assert.equal((await pedido(confirmar.id)).pickup_code, r3.body.pickup_code);
});
