import { test, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { buildError, MPConnectionError, MPBadRequestError, WebhookSignatureValidator } from 'mercadopago';
import { pool } from '../src/database/connection.js';
import { mercadoPago, usarMercadoPagoSimulado, erroSemRespostaDefinitiva, detalheErroMP } from '../src/services/mercadoPago.js';
import { processCard, processPix, handleWebhook, traduzirErroMP, dataIdDaAssinatura } from '../src/controllers/paymentController.js';

/* SDK do Mercado Pago (3.6.x): o que mudou desde a 3.1.0 e o sistema precisa acompanhar.
   - erros tipados (causes no lugar de cause, "error" igual à mensagem, status 0 sem resposta):
     o cliente recebe as MESMAS mensagens com o erro no formato novo e no antigo;
   - o validador do webhook não põe mais o data.id em minúsculas: a assinatura documentada pelo
     Mercado Pago (id alfanumérico em minúsculas) continua aceita;
   - tempo e retentativas do SDK: o sistema fixa o mesmo orçamento da 3.1.0 (cabe na trava do pedido).
   Nenhuma chamada sai daqui: o fetch é simulado (SDK de verdade) ou o Mercado Pago inteiro é simulado. */

const require = createRequire(import.meta.url);
const NOME = 'Teste SDK Pagamento';
const CPF = '52998224725';
const pedidos = [];

after(async () => {
  usarMercadoPagoSimulado(null);
  if (pedidos.length) await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [pedidos]);
  await pool.end();
});

/* ---------------- versão instalada ---------------- */

test('SDK: versão fixa no package.json, igual à instalada e com o path traversal de Payment.get corrigido (>= 3.6.1)', () => {
  const pacote = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const declarada = pacote.dependencies.mercadopago;
  assert.match(declarada, /^\d+\.\d+\.\d+$/, 'versão exata, sem ^ nem ~');
  const instalada = require('mercadopago/package.json').version;
  assert.equal(instalada, declarada, 'node_modules igual ao package.json (rode npm ci)');
  const [maior, menor, correcao] = instalada.split('.').map(Number);
  assert.ok(maior > 3 || (maior === 3 && (menor > 6 || (menor === 6 && correcao >= 1))), instalada);
});

/* ---------------- SDK de verdade com o fetch simulado ---------------- */

let chamadasFetch = [];
let fetchOriginal = null;

function simularFetch(responder) {
  chamadasFetch = [];
  fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const chamada = { url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body, signal: init.signal };
    chamadasFetch.push(chamada);
    return responder(chamada, chamadasFetch.length);
  };
}

function resposta(status, corpo) {
  return new Response(corpo === undefined ? '' : JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  if (fetchOriginal) globalThis.fetch = fetchOriginal;
  fetchOriginal = null;
  mock.timers.reset();
});

beforeEach(() => {
  usarMercadoPagoSimulado(null); // implementação real (o fetch é que é simulado, quando for o caso)
  process.env.MP_ACCESS_TOKEN_TEST = process.env.MP_ACCESS_TOKEN_TEST || 'TEST-token-de-teste';
});

const corpoCartao = { transaction_amount: 100, token: 'tok', installments: 1, payer: { email: 'sdk@teste.com' }, external_reference: '1' };

test('SDK: Payment.get escapa o id na URL (não dá para montar outro caminho)', async () => {
  simularFetch(() => resposta(404, { message: 'not found', status: 404 }));
  await assert.rejects(mercadoPago().buscarPagamento('../../users/me?x=1'), (err) => err.status === 404);
  assert.equal(chamadasFetch.length, 1);
  assert.equal(chamadasFetch[0].url, 'https://api.mercadopago.com/v1/payments/..%2F..%2Fusers%2Fme%3Fx%3D1');
  assert.equal(chamadasFetch[0].method, 'GET');
});

test('SDK: Payment.search manda o external_reference e a ordem; devolve só a lista de resultados', async () => {
  simularFetch(() => resposta(200, { results: [{ id: 5, external_reference: '42' }], paging: { total: 1 } }));
  const r = await mercadoPago().pesquisarPagamentos(42);
  assert.deepEqual(r, [{ id: 5, external_reference: '42' }]);
  const url = new URL(chamadasFetch[0].url);
  assert.equal(url.pathname, '/v1/payments/search');
  assert.equal(url.searchParams.get('external_reference'), '42');
  assert.equal(url.searchParams.get('sort'), 'date_created');
  assert.equal(url.searchParams.get('criteria'), 'desc');
});

test('SDK: Payment.create com erro 5xx tenta de novo UMA vez, com a MESMA chave de idempotência', async () => {
  simularFetch((c, n) => n === 1
    ? resposta(500, { message: 'internal_error', status: 500 })
    : resposta(201, { id: 123, status: 'approved', transaction_amount: 100 }));
  const r = await mercadoPago().criarPagamentoCartao({ body: corpoCartao, idempotencyKey: 'chave-fixa-1' });
  assert.equal(r.id, 123);
  assert.equal(chamadasFetch.length, 2);
  for (const c of chamadasFetch) {
    assert.equal(c.method, 'POST');
    assert.equal(new URL(c.url).pathname, '/v1/payments');
    assert.equal(c.headers['X-Idempotency-Key'], 'chave-fixa-1');
    assert.equal(c.headers.Authorization, 'Bearer ' + process.env.MP_ACCESS_TOKEN_TEST);
  }
});

test('SDK: 5xx nas duas tentativas vira erro tipado com status (sem resposta definitiva: pode ter cobrado)', async () => {
  simularFetch(() => resposta(503, { message: 'service unavailable', status: 503 }));
  await assert.rejects(mercadoPago().criarPagamentoCartao({ body: corpoCartao, idempotencyKey: 'k2' }), (err) => {
    assert.equal(err.status, 503);
    assert.equal(erroSemRespostaDefinitiva(err), true);
    return true;
  });
  assert.equal(chamadasFetch.length, 2, 'duas tentativas no total');
});

test('SDK: recusa 4xx não é repetida e chega tipada (causes); a mensagem ao cliente é a mesma do formato antigo', async () => {
  const corpo = { message: 'Invalid users involved', error: 'bad_request', status: 400, cause: [{ code: 2034, description: 'Invalid users involved' }] };
  simularFetch(() => resposta(400, corpo));
  let erro;
  await assert.rejects(mercadoPago().criarPagamentoCartao({ body: corpoCartao, idempotencyKey: 'k3' }), (err) => { erro = err; return true; });
  assert.equal(chamadasFetch.length, 1);
  assert.ok(erro instanceof MPBadRequestError);
  assert.equal(erro.cause, undefined, 'o SDK novo não tem mais "cause"');
  assert.deepEqual(erro.causes, corpo.cause);
  assert.equal(erroSemRespostaDefinitiva(erro), false);
  assert.equal(traduzirErroMP(erro), 'Credenciais do Mercado Pago inválidas ou incompatíveis.');
  assert.equal(traduzirErroMP(erro), traduzirErroMP(JSON.parse(JSON.stringify(corpo))));
});

test('SDK: sem resposta (rede) vira MPConnectionError com status 0 = sem resposta definitiva', async () => {
  simularFetch(() => { throw new TypeError('fetch failed'); });
  mock.timers.enable({ apis: ['setTimeout'] });
  const p = mercadoPago().criarPagamentoCartao({ body: corpoCartao, idempotencyKey: 'k4' }).then(() => null, (e) => e);
  await esvaziar();
  mock.timers.tick(2000); // espera entre as tentativas
  const erro = await p;
  assert.ok(erro instanceof MPConnectionError, String(erro));
  assert.equal(erro.status, 0);
  assert.equal(erroSemRespostaDefinitiva(erro), true);
  assert.equal(chamadasFetch.length, 2);
});

async function esvaziar() {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
}

test('SDK: cada tentativa espera no máximo 10 s, são 2 tentativas com 2 s entre elas (cabe na trava de 120 s do pedido)', async () => {
  // fetch que nunca responde: só termina quando o SDK aborta pelo tempo
  simularFetch((c) => new Promise((resolve, reject) => {
    c.signal.addEventListener('abort', () => reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })));
  }));
  mock.timers.enable({ apis: ['setTimeout'] });
  let fim = null;
  const p = mercadoPago().criarPagamentoCartao({ body: corpoCartao, idempotencyKey: 'k5' }).then(() => { fim = 'ok'; }, (e) => { fim = e; });
  await esvaziar();
  assert.equal(chamadasFetch.length, 1);

  mock.timers.tick(9999); await esvaziar();
  assert.equal(chamadasFetch[0].signal.aborted, false, 'ainda dentro dos 10 s');
  mock.timers.tick(1); await esvaziar();
  assert.equal(chamadasFetch[0].signal.aborted, true, 'abortada aos 10 s');

  mock.timers.tick(1999); await esvaziar();
  assert.equal(chamadasFetch.length, 1, 'espera 2 s antes de tentar de novo');
  mock.timers.tick(1); await esvaziar();
  assert.equal(chamadasFetch.length, 2);
  assert.equal(chamadasFetch[1].headers['X-Idempotency-Key'], 'k5');

  mock.timers.tick(10000); await esvaziar();
  await p;
  assert.ok(fim instanceof MPConnectionError, 'depois da segunda tentativa desiste: ' + String(fim));
  assert.equal(chamadasFetch.length, 2, 'nenhuma terceira tentativa');
  assert.equal(erroSemRespostaDefinitiva(fim), true);
});

/* ---------------- mesmas mensagens nos dois formatos de erro ---------------- */

// corpos de erro como a API de pagamentos responde
const CASOS = [
  { nome: 'token do cartão inválido', status: 400, corpo: { message: 'invalid card token', error: 'bad_request', status: 400, cause: [{ code: 3003, description: 'Invalid card token' }] }, esperado: 'Token do cartão inválido. Refresque a página e tente novamente.' },
  { nome: 'credenciais', status: 400, corpo: { message: 'Invalid users involved', error: 'bad_request', status: 400, cause: [{ code: 2034, description: 'Invalid users involved' }] }, esperado: 'Credenciais do Mercado Pago inválidas ou incompatíveis.' },
  { nome: 'sem autorização, sem causa', status: 401, corpo: { message: 'unauthorized', error: 'unauthorized', status: 401, cause: [] }, esperado: 'Não autorizado. Verifique as credenciais do Mercado Pago.' },
  { nome: 'bandeira', status: 400, corpo: { message: 'bad request', error: 'bad_request', status: 400, cause: [{ code: 4033, description: 'payment_method_id: value is required' }] }, esperado: 'Bandeira do cartão não reconhecida.' },
  { nome: 'causa sem descrição usa a mensagem', status: 400, corpo: { message: 'Payment cannot be approved', error: 'bad_request', status: 400, cause: [{ code: 1 }] }, esperado: 'O pagamento não pôde ser aprovado.' },
  { nome: 'mensagem desconhecida passa como veio', status: 422, corpo: { message: 'Something else happened', error: 'unprocessable', status: 422, cause: [{ code: 9, description: 'Something else happened' }] }, esperado: 'Something else happened' },
  { nome: 'corpo sem message e sem causa', status: 400, corpo: { error: 'bad_request', status: 400, cause: [] }, esperado: 'Erro ao processar pagamento com cartão.' },
  { nome: 'corpo sem message, com causa', status: 400, corpo: { error: 'bad_request', status: 400, cause: [{ code: 3034, description: 'Invalid card token' }] }, esperado: 'Token do cartão inválido. Refresque a página e tente novamente.' }
];

// formato antigo: o SDK 3.1.0 lançava o próprio corpo da resposta
const formatoAntigo = (caso) => JSON.parse(JSON.stringify(caso.corpo));
// formato novo: o SDK 3.6 lança o erro tipado que monta a partir do status e do corpo
const formatoNovo = (caso) => buildError(caso.status, JSON.parse(JSON.stringify(caso.corpo)));

test('erros: a mensagem para o cliente é a mesma no formato novo (causes) e no antigo (cause)', () => {
  for (const caso of CASOS) {
    const antigo = formatoAntigo(caso);
    const novo = formatoNovo(caso);
    assert.equal(traduzirErroMP(antigo), caso.esperado, caso.nome + ' (antigo)');
    assert.equal(traduzirErroMP(novo), caso.esperado, caso.nome + ' (novo)');
    assert.equal(erroSemRespostaDefinitiva(novo), erroSemRespostaDefinitiva(antigo), caso.nome + ' (classificação)');
    assert.equal(detalheErroMP(novo).status, detalheErroMP(antigo).status, caso.nome + ' (status)');
    assert.equal(detalheErroMP(novo).descricao, detalheErroMP(antigo).descricao, caso.nome + ' (descrição)');
  }
});

test('erros: o JSON/"HTTP <status>" que o SDK novo põe na mensagem nunca chega ao cliente', () => {
  const semCorpo = buildError(403, {});
  assert.match(semCorpo.message, /^\{/, 'o SDK novo põe o corpo em JSON na mensagem');
  assert.equal(detalheErroMP(semCorpo).mensagem, '');
  assert.equal(traduzirErroMP(semCorpo), 'Erro ao processar pagamento com cartão.');
  // erro comum (nosso, ou do formato antigo) que começa com "{" não é mexido
  assert.equal(detalheErroMP(new Error('{x}')).mensagem, '{x}');
});

test('erros: código da causa para o log nos dois formatos; no antigo sem causa, o campo "error"', () => {
  const caso = CASOS[0];
  assert.equal(detalheErroMP(formatoAntigo(caso)).codigo, '3003');
  assert.equal(detalheErroMP(formatoNovo(caso)).codigo, '3003');
  assert.equal(detalheErroMP({ status: 401, error: 'unauthorized', message: 'x', cause: [] }).codigo, 'unauthorized');
  // no SDK novo "error" é a própria mensagem: não serve de código
  assert.equal(detalheErroMP(buildError(401, { message: 'x', error: 'unauthorized' })).codigo, '');
});

test('erros: sem resposta definitiva = sem status (rede, SDK novo com status 0), 5xx, 408, 409, 423 e 424', () => {
  assert.equal(erroSemRespostaDefinitiva(new MPConnectionError(new Error('fetch failed'))), true);
  assert.equal(erroSemRespostaDefinitiva(new Error('The operation was aborted due to timeout')), true);
  for (const s of [500, 502, 503, 504, 408, 409, 423, 424]) {
    assert.equal(erroSemRespostaDefinitiva(buildError(s, { message: 'x' })), true, 'novo ' + s);
    assert.equal(erroSemRespostaDefinitiva({ status: s, message: 'x' }), true, 'antigo ' + s);
  }
  for (const s of [400, 401, 402, 403, 404, 422, 429]) {
    assert.equal(erroSemRespostaDefinitiva(buildError(s, { message: 'x' })), false, 'novo ' + s);
    assert.equal(erroSemRespostaDefinitiva({ status: s, message: 'x' }), false, 'antigo ' + s);
  }
});

/* ---------------- controllers com o Mercado Pago simulado (banco de verdade) ---------------- */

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

async function novoPedido(metodo = 'cartao') {
  const r = await pool.query(`
    INSERT INTO orders (customer_name, customer_email, customer_phone, subtotal, delivery_fee, total, payment_method, delivery_type)
    VALUES ($1, 'sdk@teste.com', '11999990000', 100, 0, 100, $2, 'pickup') RETURNING id
  `, [NOME, metodo]);
  pedidos.push(r.rows[0].id);
  return r.rows[0].id;
}

const pedido = async (id) => (await pool.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];

// cada chamada do cliente silencia os logs de erro esperados
async function semLogs(fn) {
  const original = console.error;
  const linhas = [];
  console.error = (...a) => { linhas.push(a.map(String).join(' ')); };
  try {
    return { r: await fn(), linhas };
  } finally {
    console.error = original;
  }
}

test('cartão: erro no formato novo e no antigo dão a mesma resposta ao cliente e o mesmo efeito no pedido', async () => {
  for (const caso of CASOS) {
    const respostas = [];
    for (const erro of [formatoAntigo(caso), formatoNovo(caso)]) {
      const id = await novoPedido();
      usarMercadoPagoSimulado({ criarPagamentoCartao: async () => { throw erro; } });
      const { r, linhas } = await semLogs(() => chamar(processCard, {
        orderId: id, token: 'tok-' + id, installments: 1, paymentMethodId: 'visa', email: 'sdk@teste.com', cpf: CPF
      }));
      const o = await pedido(id);
      assert.equal(o.payment_attempt_key, null, caso.nome + ': recusa definitiva, nada a conferir');
      assert.equal(o.payment_lock_token, null, caso.nome + ': trava liberada');
      const log = linhas.find((l) => l.startsWith('MP card error'));
      assert.ok(log && !/undefined/.test(log), caso.nome + ': log legível: ' + log);
      if (caso.corpo.cause.length && caso.corpo.cause[0].code) assert.ok(log.includes('code: ' + caso.corpo.cause[0].code), log);
      respostas.push(r);
    }
    assert.deepEqual(respostas[1], respostas[0], caso.nome);
    assert.equal(respostas[0].status, caso.status, caso.nome);
    assert.deepEqual(respostas[0].body, { message: caso.esperado }, caso.nome);
  }
});

test('cartão: sem resposta no formato novo (MPConnectionError, 5xx) e no antigo dão "payment_uncertain" e mantêm a conferência', async () => {
  const pares = [
    [new Error('The operation was aborted due to timeout'), new MPConnectionError(new Error('This operation was aborted'))],
    [{ message: 'internal_error', error: 'internal_error', status: 500, cause: [] }, buildError(500, { message: 'internal_error', error: 'internal_error', status: 500, cause: [] })],
    [{ message: 'locked', status: 423 }, buildError(423, { message: 'locked' })]
  ];
  for (const par of pares) {
    const respostas = [];
    for (const erro of par) {
      const id = await novoPedido();
      usarMercadoPagoSimulado({ criarPagamentoCartao: async () => { throw erro; } });
      const { r } = await semLogs(() => chamar(processCard, {
        orderId: id, token: 'tok-' + id, installments: 1, paymentMethodId: 'visa', email: 'sdk@teste.com', cpf: CPF
      }));
      assert.equal(r.body.error_code, 'payment_uncertain', String(erro.status));
      assert.ok((await pedido(id)).payment_attempt_key, 'a próxima tentativa confere no Mercado Pago antes de cobrar');
      respostas.push(r);
    }
    assert.deepEqual(respostas[1], respostas[0]);
  }
});

test('Pix: erro tipado do SDK sem "message" não manda JSON ao cliente', async () => {
  const id = await novoPedido('pix');
  usarMercadoPagoSimulado({ criarOrdemPix: async () => { throw buildError(400, { error: 'bad_request' }); } });
  const { r } = await semLogs(() => chamar(processPix, { orderId: id, email: 'sdk@teste.com', cpf: CPF }));
  assert.equal(r.status, 400);
  assert.deepEqual(r.body, { message: 'Erro ao gerar cobrança PIX.' });

  // erro da API de Orders (chamarOrders): continua igual
  const id2 = await novoPedido('pix');
  usarMercadoPagoSimulado({ criarOrdemPix: async () => { throw Object.assign(new Error('x'), { status: 400, data: { errors: [{ message: 'payer.email inválido' }] } }); } });
  const { r: r2 } = await semLogs(() => chamar(processPix, { orderId: id2, email: 'sdk@teste.com', cpf: CPF }));
  assert.deepEqual(r2.body, { message: 'payer.email inválido' });
});

/* ---------------- webhook: assinatura como a documentação descreve ---------------- */

const SEGREDO = 'segredo-de-teste-do-webhook';

/* Documentação do Mercado Pago (Notificações > Webhooks > validar a origem):
   manifest = "id:<data.id>;request-id:<x-request-id>;ts:<ts>;", com o data.id em minúsculas quando
   alfanumérico; HMAC-SHA256 do manifest com a assinatura secreta, em hex; x-signature = "ts=<ts>,v1=<hash>". */
function assinar(dataId, requestId, ts, segredo = SEGREDO, { minusculas = true } = {}) {
  const id = minusculas ? String(dataId).toLowerCase() : String(dataId);
  const manifest = 'id:' + id + ';request-id:' + requestId + ';ts:' + ts + ';';
  return 'ts=' + ts + ',v1=' + crypto.createHmac('sha256', segredo).update(manifest).digest('hex');
}

function avisar(type, dataId, assinatura, requestId) {
  return chamar(handleWebhook, { type, data: { id: String(dataId) } }, {
    query: { 'data.id': String(dataId), type },
    headers: assinatura === null ? { 'x-request-id': requestId } : { 'x-signature': assinatura, 'x-request-id': requestId }
  });
}

function mpComPixPago(idPedido, idOrdem, valor = '100.00') {
  const chamadas = [];
  usarMercadoPagoSimulado({
    async buscarOrdem(id) {
      chamadas.push(id);
      if (id !== idOrdem) throw Object.assign(new Error('Order not found'), { status: 404 });
      return {
        id: idOrdem, status: 'processed', external_reference: String(idPedido), total_amount: valor, total_paid_amount: valor,
        transactions: { payments: [{ id: 'PAY' + idOrdem, status: 'processed', status_detail: 'accredited', amount: valor, paid_amount: valor }] }
      };
    },
    async buscarPagamento(id) {
      chamadas.push(id);
      return { id: Number(id), status: 'approved', status_detail: 'accredited', transaction_amount: 100, external_reference: String(idPedido), payment_method_id: 'visa', payment_type_id: 'credit_card' };
    }
  });
  return chamadas;
}

test('webhook: dataIdDaAssinatura põe em minúsculas, pega o primeiro de uma lista e não inventa id', () => {
  assert.equal(dataIdDaAssinatura('ORD01JQ4S4KY8HWQ6NA5PXB65B3D3'), 'ord01jq4s4ky8hwq6na5pxb65b3d3');
  assert.equal(dataIdDaAssinatura('1325718842'), '1325718842');
  assert.equal(dataIdDaAssinatura(['ORDA', 'ORDB']), 'orda');
  assert.equal(dataIdDaAssinatura(undefined), undefined);
  assert.equal(dataIdDaAssinatura(null), undefined);
});

test('webhook: o SDK novo não põe mais o data.id em minúsculas (por isso o sistema põe)', () => {
  const ts = '1704908010';
  const assinatura = assinar('ORD01ABC', 'req-1', ts);
  assert.throws(() => WebhookSignatureValidator.validate({ xSignature: assinatura, xRequestId: 'req-1', dataId: 'ORD01ABC', secret: SEGREDO }));
  assert.doesNotThrow(() => WebhookSignatureValidator.validate({ xSignature: assinatura, xRequestId: 'req-1', dataId: dataIdDaAssinatura('ORD01ABC'), secret: SEGREDO }));
});

test('webhook: Pix (id alfanumérico) com a assinatura da documentação é aceito e marca o pedido pago', async () => {
  const antes = process.env.MP_WEBHOOK_SECRET;
  process.env.MP_WEBHOOK_SECRET = SEGREDO;
  try {
    const id = await novoPedido('pix');
    const idOrdem = 'ORD01JQ4S4KY8HWQ6NA5PX' + id;
    const consultas = mpComPixPago(id, idOrdem);
    const ts = String(Math.floor(Date.now() / 1000));
    const w = await avisar('order', idOrdem, assinar(idOrdem, 'req-pix-' + id, ts), 'req-pix-' + id);
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.deepEqual(consultas, [idOrdem], 'o Mercado Pago é consultado com o id original (maiúsculas)');
    const o = await pedido(id);
    assert.equal(o.payment_status, 'paid');
    assert.equal(o.status, 'confirmed');
  } finally {
    if (antes === undefined) delete process.env.MP_WEBHOOK_SECRET; else process.env.MP_WEBHOOK_SECRET = antes;
  }
});

test('webhook: pagamento (id numérico) com a assinatura da documentação é aceito', async () => {
  const antes = process.env.MP_WEBHOOK_SECRET;
  process.env.MP_WEBHOOK_SECRET = SEGREDO;
  try {
    const id = await novoPedido('cartao');
    const idPagamento = '77' + id;
    mpComPixPago(id, 'nenhuma');
    const ts = String(Math.floor(Date.now() / 1000));
    const w = await avisar('payment', idPagamento, assinar(idPagamento, 'req-card-' + id, ts), 'req-card-' + id);
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.equal((await pedido(id)).payment_status, 'paid');
  } finally {
    if (antes === undefined) delete process.env.MP_WEBHOOK_SECRET; else process.env.MP_WEBHOOK_SECRET = antes;
  }
});

test('webhook: assinatura errada responde 401 sem consultar o Mercado Pago nem mexer no pedido', async () => {
  const antes = process.env.MP_WEBHOOK_SECRET;
  process.env.MP_WEBHOOK_SECRET = SEGREDO;
  try {
    const id = await novoPedido('pix');
    const idOrdem = 'ORD01JQ4S4KY8HWQ6NA5PX' + id;
    const consultas = mpComPixPago(id, idOrdem);
    const ts = String(Math.floor(Date.now() / 1000));
    const casos = [
      ['id em maiúsculas no manifest (fora da documentação)', assinar(idOrdem, 'r1', ts, SEGREDO, { minusculas: false }), 'r1'],
      ['outra assinatura secreta', assinar(idOrdem, 'r2', ts, 'outro-segredo'), 'r2'],
      ['assinatura de outro id', assinar('ORD0OUTRO', 'r3', ts), 'r3'],
      ['outro x-request-id', assinar(idOrdem, 'r4', ts), 'r4-trocado'],
      ['sem x-signature', null, 'r5'],
      ['x-signature malformado', 'v1=abc', 'r6']
    ];
    for (const [nome, assinatura, requestId] of casos) {
      const { r } = await semLogs(() => avisar('order', idOrdem, assinatura, requestId));
      assert.equal(r.status, 401, nome);
    }
    assert.equal(consultas.length, 0);
    assert.equal((await pedido(id)).payment_status, 'pending');
  } finally {
    if (antes === undefined) delete process.env.MP_WEBHOOK_SECRET; else process.env.MP_WEBHOOK_SECRET = antes;
  }
});
