import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* Checkout: cupom que vale só em algumas formas de pagamento (ex.: só Pix).
   Roda o checkout.js de verdade com DOM falso, Mercado Pago simulado e API simulada. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const CHECKOUT_JS = ler('assets/js/checkout.js');
const tick = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

const MSG_SO_PIX = 'Este cupom é válido apenas para pagamento via Pix.';
const AVISO_CARTAO = 'O cupom PIX10 é válido apenas para pagamento via Pix. No cartão, o total fica sem o desconto do cupom.';

function elementoFake(id, attrs = {}) {
  const classes = new Set();
  return {
    id, attrs, value: '', checked: false, hidden: false, disabled: false, readOnly: false,
    textContent: '', innerHTML: '', className: '', style: {}, dataset: {},
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    getAttribute: (n) => (n in attrs ? attrs[n] : null),
    setAttribute(n, v) { attrs[n] = v; },
    parentNode: { insertBefore() {} },
    appendChild() {}, insertBefore() {}, remove() {}, focus() {}, addEventListener() {}, scrollIntoView() {},
    querySelector: () => null, querySelectorAll: () => []
  };
}

function mercadoPagoFake() {
  const mp = {
    instancias: [],
    cardForm(opcoes) {
      const inst = {
        opcoes, desmontado: 0,
        unmount() { inst.desmontado++; },
        submit() { opcoes.callbacks.onSubmit({ preventDefault() {} }); },
        getCardFormData() { return { token: 'tok', paymentMethodId: 'visa', installments: '1', issuerId: '1' }; }
      };
      mp.instancias.push(inst);
      return inst;
    },
    vivas() { return mp.instancias.filter((i) => i.desmontado === 0); }
  };
  return mp;
}

const resposta = (status, body) => ({ __status: status, body });

const CUPOM_SO_PIX = { code: 'PIX10', discount_type: 'percentage', discount_value: 10, discount_calculated: 10, min_order_amount: null, allowed_payment_methods: ['pix'] };
const CUPOM_TODOS = Object.assign({}, CUPOM_SO_PIX, { code: 'TODOS', allowed_payment_methods: ['pix', 'cartao'] });
// backend antigo: sem allowed_payment_methods (lá o cupom valia em todas as formas)
const CUPOM_BACKEND_ANTIGO = { code: 'VELHO', discount_type: 'fixed', discount_value: 10, discount_calculated: 10, min_order_amount: null };

let proximoPedido = 100;

function montarCheckout({ cupom = CUPOM_SO_PIX, respostas = {} } = {}) {
  const elementos = new Map();
  const el = (id) => {
    if (!elementos.has(id)) elementos.set(id, elementoFake(id));
    return elementos.get(id);
  };
  const criados = [];
  const chamadas = [];
  const alertas = [];
  const armazenamento = {
    carrinho: JSON.stringify([{ id: 1, nome: 'Molho', valor: '50', quantidade: 2, img: '' }]), // produtos 100
    csp_admin_user: JSON.stringify({ name: 'Ana', email: 'ana@teste.com', token: 'tk' })
  };
  const padrao = {
    '/api/coupons/validate': { success: true, coupon: cupom },
    '/api/orders': (corpo) => ({ success: true, order: { id: ++proximoPedido, total: corpo.total } }),
    '/api/payments/process-card': { success: true, status: 'approved', paymentId: 'mp1', statusDetail: 'accredited' },
    '/api/payments/process-pix': { success: true, paymentId: 'pix1', qrCode: 'copia-e-cola' }
  };
  const tabela = Object.assign({}, padrao, respostas);
  const ctx = {
    document: {
      getElementById: el,
      querySelector: (sel) => (sel === '.erro-inline-pagamento' ? null : el('qs:' + sel)),
      querySelectorAll: () => [],
      createElement: () => { const c = elementoFake('criado'); criados.push(c); return c; },
      addEventListener() {}
    },
    localStorage: { getItem: (k) => armazenamento[k] ?? null, setItem: (k, v) => { armazenamento[k] = String(v); }, removeItem: (k) => { delete armazenamento[k]; } },
    location: { href: '/site/pages/checkout/' },
    fetch(url, opcoes) {
      const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
      const chave = Object.keys(tabela).find((k) => url.endsWith(k));
      chamadas.push({ url, chave, corpo });
      let r = chave ? tabela[chave] : {};
      if (typeof r === 'function') r = r(corpo, chamadas.filter((c) => c.chave === chave).length);
      const status = r && r.__status ? r.__status : 200;
      const dados = r && r.__status ? r.body : r;
      return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(dados) });
    },
    alert: (m) => alertas.push(m), confirm: () => true,
    console: { log() {}, warn() {}, error() {} },
    estaDisponivel: () => true,
    siteSettings: { pix_discount_percent: '5' },
    API_BASE_URL: 'http://api.teste',
    // sem timers de verdade: o polling do Pix não pode prender o processo de teste
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CHECKOUT_JS, ctx);

  const mp = mercadoPagoFake();
  ctx.mp = mp;
  ctx.etapaAtual = 3;
  ctx.freteSelecionado = { tipo: 'entrega', valor: 20, name: 'PAC', service: 'PAC' };
  el('consentLGPD').checked = true;
  el('inputNome').value = 'Ana';
  el('inputEmail').value = 'ana@teste.com';
  el('inputTelefone').value = '(11) 99999-9999';
  el('inputCpf').value = '529.982.247-25';

  return {
    ctx, el, mp, chamadas, criados, alertas,
    escolher(metodo) { ctx.selecionarPagamento(elementoFake('pag', { 'data-metodo': metodo })); },
    async aplicarCupom(codigo = 'pix10') { el('inputCupom').value = codigo; ctx.aplicarCupom(); await tick(); },
    async pagarCartao() { mp.vivas()[0].opcoes.callbacks.onSubmit({ preventDefault() {} }); await tick(); },
    async confirmar() { ctx.confirmarPedido(); await tick(); },
    total() { return el('resumoTotal').textContent; },
    linhaCupom() { return { visivel: el('resumoCupomLinha').style.display !== 'none', texto: el('resumoCupom').textContent }; },
    status() { return { classe: el('cupomStatus').className, texto: el('cupomStatus').textContent }; },
    aviso() { return { visivel: !el('avisoCupomPagamento').hidden, texto: el('avisoCupomPagamentoTexto').textContent }; },
    chamadasDe(chave) { return chamadas.filter((c) => c.chave === chave); },
    errosInline() { return criados.filter((c) => c.className === 'erro-inline-pagamento').map((c) => c.textContent); }
  };
}

/* ---------------------------------------------------------------- */

test('cupom só Pix sem forma escolhida: desconto no resumo e aviso de que vale só no Pix', async () => {
  const t = montarCheckout();
  await t.aplicarCupom();
  assert.equal(t.ctx.cupomAplicado.code, 'PIX10');
  assert.deepEqual(t.status(), { classe: 'cupom-status success', texto: 'Cupom aplicado: PIX10 (10%). Válido apenas para pagamento via Pix.' });
  assert.deepEqual(t.linhaCupom(), { visivel: true, texto: '- R$ 10,00' });
  assert.equal(t.total(), 'R$ 110,00');
  assert.equal(t.aviso().visivel, false);
});

test('Pix: cupom dá o desconto e o desconto Pix não acumula', async () => {
  const t = montarCheckout();
  await t.aplicarCupom();
  t.escolher('pix');
  assert.deepEqual(t.linhaCupom(), { visivel: true, texto: '- R$ 10,00' });
  assert.equal(t.el('resumoDesconto').textContent, 'Não acumula com cupom');
  assert.equal(t.total(), 'R$ 110,00');
  assert.equal(t.ctx.getTotalFinal(), 110);
  assert.equal(t.aviso().visivel, false);
  assert.equal(t.status().classe, 'cupom-status success');
});

test('cartão com cupom só Pix: aviso (não erro), sem desconto no resumo, no total e no formulário do cartão', async () => {
  const t = montarCheckout();
  await t.aplicarCupom();
  t.escolher('cartao');
  assert.deepEqual(t.aviso(), { visivel: true, texto: AVISO_CARTAO });
  assert.deepEqual(t.status(), { classe: 'cupom-status aviso', texto: 'O cupom PIX10 é válido apenas para pagamento via Pix.' });
  assert.ok(!t.status().classe.includes('error'), 'aviso, não erro');
  assert.deepEqual(t.linhaCupom(), { visivel: true, texto: 'Só no Pix' });
  assert.equal(t.total(), 'R$ 120,00');
  assert.equal(t.ctx.getTotalFinal(), 120);
  assert.equal(t.mp.vivas().length, 1);
  assert.equal(t.mp.vivas()[0].opcoes.amount, '120.00', 'formulário do cartão sem o cupom');
  assert.equal(t.ctx.cupomAplicado.code, 'PIX10', 'o cupom continua guardado');
  assert.equal(t.el('inputCupom').readOnly, true);
  assert.equal(t.el('btnAplicarCupom').textContent, 'Remover');
});

test('voltar para o Pix traz o cupom de volta sozinho, sem validar de novo; várias trocas deixam um formulário só', async () => {
  const t = montarCheckout();
  await t.aplicarCupom();
  t.escolher('cartao');
  t.escolher('pix');
  assert.deepEqual(t.linhaCupom(), { visivel: true, texto: '- R$ 10,00' });
  assert.equal(t.total(), 'R$ 110,00');
  assert.equal(t.aviso().visivel, false);
  assert.equal(t.status().classe, 'cupom-status success');

  t.escolher('cartao');
  t.escolher('pix');
  t.escolher('cartao');
  assert.equal(t.total(), 'R$ 120,00');
  assert.equal(t.aviso().visivel, true);
  assert.equal(t.chamadasDe('/api/coupons/validate').length, 1, 'não precisa digitar nem validar de novo');
  assert.equal(t.mp.vivas().length, 1);
  assert.equal(t.mp.vivas()[0].opcoes.amount, '120.00');
});

test('aplicar o cupom só Pix com o cartão já escolhido: guarda o cupom, avisa e não mexe no cartão', async () => {
  const t = montarCheckout();
  t.escolher('cartao');
  await t.aplicarCupom();
  assert.equal(t.ctx.cupomAplicado.code, 'PIX10');
  assert.deepEqual(t.aviso(), { visivel: true, texto: AVISO_CARTAO });
  assert.equal(t.total(), 'R$ 120,00');
  assert.equal(t.mp.instancias.length, 1, 'mesmo valor: o formulário do cartão não é recriado');
  t.escolher('pix');
  assert.equal(t.total(), 'R$ 110,00');
});

test('pedido no cartão com cupom só Pix vai SEM coupon_code; no Pix vai com o cupom', async () => {
  const t = montarCheckout();
  await t.aplicarCupom();
  t.escolher('cartao');
  await t.confirmar();
  const [pedidoCartao] = t.chamadasDe('/api/orders');
  assert.equal(pedidoCartao.corpo.payment_method, 'cartao');
  assert.equal(pedidoCartao.corpo.coupon_code, null);
  assert.ok(!pedidoCartao.corpo.notes.includes('Cupom'));
  assert.equal(pedidoCartao.corpo.total, 120);
  assert.equal(t.chamadasDe('/api/payments/process-card').length, 1);

  const p = montarCheckout();
  await p.aplicarCupom();
  p.escolher('pix');
  await p.confirmar();
  const [pedidoPix] = p.chamadasDe('/api/orders');
  assert.equal(pedidoPix.corpo.payment_method, 'pix');
  assert.equal(pedidoPix.corpo.coupon_code, 'PIX10');
  assert.ok(pedidoPix.corpo.notes.includes('Cupom: PIX10'));
  assert.equal(pedidoPix.corpo.total, 110);
  assert.equal(p.chamadasDe('/api/payments/process-pix')[0].corpo.orderId, p.ctx.pedidoCriado.id);
});

test('cupom liberado para Pix e cartão: desconto nos dois, sem aviso, pedido no cartão leva o cupom', async () => {
  const t = montarCheckout({ cupom: CUPOM_TODOS });
  await t.aplicarCupom('todos');
  assert.deepEqual(t.status(), { classe: 'cupom-status success', texto: 'Cupom aplicado: TODOS (10%)' });
  t.escolher('cartao');
  assert.equal(t.aviso().visivel, false);
  assert.equal(t.total(), 'R$ 110,00');
  assert.equal(t.mp.vivas()[0].opcoes.amount, '110.00');
  await t.confirmar();
  assert.equal(t.chamadasDe('/api/orders')[0].corpo.coupon_code, 'TODOS');
});

test('backend antigo (sem allowed_payment_methods): cupom vale em todas as formas, como antes', async () => {
  const t = montarCheckout({ cupom: CUPOM_BACKEND_ANTIGO });
  await t.aplicarCupom('velho');
  assert.deepEqual(t.status(), { classe: 'cupom-status success', texto: 'Cupom aplicado: VELHO (R$ 10,00)' });
  t.escolher('cartao');
  assert.equal(t.aviso().visivel, false);
  assert.equal(t.total(), 'R$ 110,00');
  await t.confirmar();
  assert.equal(t.chamadasDe('/api/orders')[0].corpo.coupon_code, 'VELHO');
});

test('servidor recusa o cupom no cartão (regra mudou): cupom vira só Pix na tela e a próxima tentativa vai sem ele', async () => {
  // o checkout achava que o cupom valia no cartão; o servidor diz que não
  const t = montarCheckout({
    cupom: CUPOM_BACKEND_ANTIGO,
    respostas: {
      '/api/orders': (corpo, n) => (n === 1
        ? resposta(400, { success: false, message: MSG_SO_PIX, error_code: 'coupon_payment_method', allowed_payment_methods: ['pix'] })
        : { success: true, order: { id: ++proximoPedido, total: corpo.total } })
    }
  });
  await t.aplicarCupom('velho');
  t.escolher('cartao');
  assert.equal(t.mp.vivas()[0].opcoes.amount, '110.00');
  await t.confirmar();
  assert.ok(t.errosInline().includes(MSG_SO_PIX), 'mensagem clara do servidor');
  assert.equal(t.chamadasDe('/api/payments/process-card').length, 0, 'nada foi cobrado');
  assert.deepEqual(t.ctx.cupomAplicado.allowed_payment_methods, ['pix']);
  assert.equal(t.aviso().visivel, true);
  assert.equal(t.total(), 'R$ 120,00');
  assert.equal(t.mp.vivas()[0].opcoes.amount, '120.00', 'formulário recriado sem o cupom');
  assert.equal(t.ctx.isSubmitting, false, 'não trava o checkout');

  await t.confirmar();
  const pedidos = t.chamadasDe('/api/orders');
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[1].corpo.coupon_code, null);
  assert.equal(t.chamadasDe('/api/payments/process-card').length, 1);
});

test('Pix falhou: dá para tentar de novo (mesmo pedido) ou trocar para o cartão (pedido novo, sem o cupom só Pix)', async () => {
  const t = montarCheckout({
    respostas: {
      '/api/payments/process-pix': (corpo, n) => (n === 1 ? resposta(500, { message: 'Erro ao gerar cobrança PIX.' }) : { success: true, paymentId: 'pix1', amount: 110 })
    }
  });
  await t.aplicarCupom();
  t.escolher('pix');
  await t.confirmar();
  assert.deepEqual(t.alertas, ['Erro ao gerar cobrança PIX.']);
  assert.equal(t.ctx.isSubmitting, false, 'antes ficava travado até recarregar a página');
  const pedidoPix = t.ctx.pedidoCriado.id;

  // trocar para o cartão: o pedido do Pix (com cupom só Pix) NÃO é reaproveitado
  t.escolher('cartao');
  await t.confirmar();
  const pedidos = t.chamadasDe('/api/orders');
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[1].corpo.payment_method, 'cartao');
  assert.equal(pedidos[1].corpo.coupon_code, null);
  const cartaoR = t.chamadasDe('/api/payments/process-card');
  assert.equal(cartaoR.length, 1);
  assert.notEqual(cartaoR[0].corpo.orderId, pedidoPix, 'nunca paga no cartão o pedido feito no Pix');
});

test('nova tentativa no Pix sem mudar nada reaproveita o pedido; a confirmação mostra o valor do servidor', async () => {
  const t = montarCheckout({
    respostas: {
      '/api/payments/process-pix': (corpo, n) => (n === 1 ? resposta(500, { message: 'falhou' }) : { success: true, paymentId: 'pix1', amount: 109.99 })
    }
  });
  await t.aplicarCupom();
  t.escolher('pix');
  await t.confirmar();
  await t.confirmar();
  assert.equal(t.chamadasDe('/api/orders').length, 1, 'não cria pedido duplicado nem conta outro uso do cupom');
  const pix = t.chamadasDe('/api/payments/process-pix');
  assert.equal(pix.length, 2);
  assert.equal(pix[0].corpo.orderId, pix[1].corpo.orderId);
  assert.equal(t.el('confirmacaoTotal').textContent, 'R$ 109,99');
});

test('cartão recusado e depois cupom aplicado: cria pedido novo com o cupom (não cobra o pedido antigo sem desconto)', async () => {
  const t = montarCheckout({
    cupom: CUPOM_TODOS,
    respostas: {
      '/api/payments/process-card': (corpo, n) => (n === 1
        ? { success: false, status: 'rejected', statusDetail: 'cc_rejected_other_reason' }
        : { success: true, status: 'approved', paymentId: 'mp2', amount: 110 })
    }
  });
  t.escolher('cartao');
  await t.confirmar();
  const primeiro = t.ctx.pedidoCriado.id;
  assert.equal(t.chamadasDe('/api/orders')[0].corpo.coupon_code, null);

  await t.aplicarCupom('todos');
  await t.confirmar();
  const pedidos = t.chamadasDe('/api/orders');
  assert.equal(pedidos.length, 2, 'o pedido antigo (sem cupom) não é reaproveitado');
  assert.equal(pedidos[1].corpo.coupon_code, 'TODOS');
  const pagamentos = t.chamadasDe('/api/payments/process-card');
  assert.equal(pagamentos[0].corpo.orderId, primeiro);
  assert.notEqual(pagamentos[1].corpo.orderId, primeiro);
  assert.equal(t.el('confirmacaoTotal').textContent, 'R$ 110,00');
});

test('cartão recusado e nova tentativa sem mudar nada: reaproveita o mesmo pedido', async () => {
  const t = montarCheckout({
    respostas: {
      '/api/payments/process-card': (corpo, n) => (n === 1
        ? { success: false, status: 'rejected', statusDetail: 'cc_rejected_other_reason' }
        : { success: true, status: 'approved', paymentId: 'mp2' })
    }
  });
  t.escolher('cartao');
  await t.confirmar();
  await t.confirmar();
  assert.equal(t.chamadasDe('/api/orders').length, 1);
  const pagamentos = t.chamadasDe('/api/payments/process-card');
  assert.equal(pagamentos.length, 2);
  assert.equal(pagamentos[0].corpo.orderId, pagamentos[1].corpo.orderId);
});

test('remover o cupom tira o aviso e volta ao valor cheio', async () => {
  const t = montarCheckout();
  await t.aplicarCupom();
  t.escolher('cartao');
  t.ctx.removerCupom();
  assert.equal(t.ctx.cupomAplicado, null);
  assert.equal(t.aviso().visivel, false);
  assert.deepEqual(t.status(), { classe: 'cupom-status', texto: '' });
  assert.equal(t.linhaCupom().visivel, false);
});

test('cupom inválido continua mostrando a mensagem do servidor em vermelho', async () => {
  const t = montarCheckout({ respostas: { '/api/coupons/validate': resposta(400, { success: false, message: 'Este cupom está inativo.' }) } });
  t.escolher('cartao');
  await t.aplicarCupom('inativo');
  assert.equal(t.ctx.cupomAplicado, null);
  assert.deepEqual(t.status(), { classe: 'cupom-status error', texto: 'Este cupom está inativo.' });
  assert.equal(t.aviso().visivel, false);
});

test('página: aviso da forma de pagamento existe e tem estilo de aviso (não de erro)', () => {
  const html = ler('pages/checkout/index.html');
  assert.ok(html.includes('id="avisoCupomPagamento" role="status" aria-live="polite" hidden'));
  assert.ok(html.includes('id="avisoCupomPagamentoTexto"'));
  const css = ler('assets/css/checkout.css');
  for (const c of ['cupom-status.aviso', 'aviso-cupom-pagamento']) {
    assert.ok(css.includes('.' + c + ' {'), '.' + c + ' sem estilo');
  }
});

/* ---------------- um uso por cliente ---------------- */

const MSG_JA_USADO = 'Você já usou este cupom. Cada cupom pode ser usado uma vez por cliente.';

test('um uso por cliente: o CPF do passo 1 vai na validação do cupom e no pedido', async () => {
  const t = montarCheckout();
  await t.aplicarCupom();
  assert.equal(t.chamadasDe('/api/coupons/validate')[0].corpo.cpf, '52998224725');
  t.escolher('pix');
  await t.confirmar();
  assert.equal(t.chamadasDe('/api/orders')[0].corpo.cpf, '52998224725');
});

test('um uso por cliente: servidor recusa o pedido (já usou) → cupom sai da tela com o motivo e a próxima tentativa vai sem ele', async () => {
  const t = montarCheckout({
    respostas: {
      '/api/orders': (corpo, n) => (n === 1
        ? resposta(400, { success: false, message: MSG_JA_USADO, error_code: 'coupon_already_used' })
        : { success: true, order: { id: ++proximoPedido, total: corpo.total } })
    }
  });
  await t.aplicarCupom();
  t.escolher('pix');
  await t.confirmar();
  assert.equal(t.ctx.cupomAplicado, null, 'cupom removido');
  assert.deepEqual(t.status(), { classe: 'cupom-status error', texto: MSG_JA_USADO });
  assert.ok(t.alertas.includes(MSG_JA_USADO), 'cliente vê o motivo');
  assert.equal(t.linhaCupom().visivel, false);
  assert.equal(t.total(), 'R$ 115,00', 'sem o cupom vale o desconto Pix (100 - 5 + 20)');
  assert.equal(t.chamadasDe('/api/payments/process-pix').length, 0, 'nada foi cobrado');
  assert.equal(t.ctx.isSubmitting, false, 'não trava o checkout');

  await t.confirmar();
  const pedidos = t.chamadasDe('/api/orders');
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[1].corpo.coupon_code, null);
});

test('um uso por cliente: recusa na hora do Pix (CPF já usou) → cupom sai e a nova tentativa cria pedido sem ele', async () => {
  const t = montarCheckout({
    respostas: {
      '/api/payments/process-pix': (corpo, n) => (n === 1
        ? resposta(400, { success: false, message: MSG_JA_USADO, error_code: 'coupon_already_used' })
        : { success: true, paymentId: 'pix1', amount: 115 })
    }
  });
  await t.aplicarCupom();
  t.escolher('pix');
  await t.confirmar();
  assert.equal(t.ctx.cupomAplicado, null);
  assert.equal(t.status().texto, MSG_JA_USADO);

  await t.confirmar();
  const pedidos = t.chamadasDe('/api/orders');
  assert.equal(pedidos.length, 2, 'pedido com cupom não é reaproveitado');
  assert.equal(pedidos[1].corpo.coupon_code, null);
  assert.equal(t.chamadasDe('/api/payments/process-pix').length, 2);
});
