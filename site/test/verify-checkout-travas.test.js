import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* Checkout x travas contra cobrança duplicada: respostas novas do servidor (409 order_already_paid,
   payment_in_review, payment_in_progress, pix_pending, order_cancelled e o Pix reaproveitado).
   Roda o checkout.js de verdade com DOM falso, API e Mercado Pago simulados; nos testes de
   integração o rastreamento.js de verdade roda junto e os testes olham a fila do Meta (fbq). */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const CHECKOUT_JS = ler('assets/js/checkout.js');
const RASTREAMENTO_JS = ler('assets/js/rastreamento.js');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const copia = (v) => JSON.parse(JSON.stringify(v));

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
        getCardFormData() { return { token: 'tok-' + mp.instancias.length, paymentMethodId: 'visa', installments: '1', issuerId: '1' }; }
      };
      mp.instancias.push(inst);
      return inst;
    },
    vivas() { return mp.instancias.filter((i) => i.desmontado === 0); }
  };
  return mp;
}

const resposta = (status, body) => ({ __status: status, body });
const MOLHO = { id: 1, nome: 'Molho', valor: '50', quantidade: 2, img: '' }; // produtos 100
let proximoPedido = 900;

function montarCheckout({ respostas = {}, integracao = false } = {}) {
  const elementos = new Map();
  const el = (id) => {
    if (!elementos.has(id)) elementos.set(id, elementoFake(id));
    return elementos.get(id);
  };
  const chamadas = [];
  const eventos = [];
  const intervalos = [];
  const tempos = [];
  const alertas = [];
  const criados = [];
  const armazenamento = {
    carrinho: JSON.stringify([MOLHO]),
    csp_admin_user: JSON.stringify({ name: 'Ana', email: 'ana@teste.com', token: 'tk' })
  };
  if (integracao) armazenamento.csp_consentimento_cookies_v1 = JSON.stringify({ escolha: 'aceito' });

  const padrao = {
    '/api/auth/profile': { name: 'Ana', email: 'ana@teste.com', phone: '(11) 98765-4321' },
    '/api/orders': (corpo) => ({ success: true, order: { id: ++proximoPedido, total: corpo.total } }),
    '/api/payments/process-card': (corpo) => ({ success: true, status: 'approved', paymentId: 'mp1', statusDetail: 'accredited', amount: corpo.amount }),
    '/api/payments/process-pix': (corpo) => ({ success: true, paymentId: 'pix1', qrCode: 'copia-e-cola', qrCodeBase64: 'QUJD', amount: corpo.amount }),
    '/api/payments/status/pix1': { status: 'pending' }
  };
  const tabela = Object.assign({}, padrao, respostas);
  const ctx = {
    document: {
      readyState: 'complete', cookie: '',
      head: { appendChild() {} },
      body: elementoFake('body'),
      documentElement: { style: { setProperty() {} } },
      getElementById: el,
      querySelector: (sel) => (sel === '.erro-inline-pagamento' ? null : el('qs:' + sel)),
      querySelectorAll: () => [],
      createElement: () => { const c = elementoFake('criado'); criados.push(c); return c; },
      createTextNode: () => elementoFake('texto'),
      addEventListener() {}
    },
    localStorage: { getItem: (k) => armazenamento[k] ?? null, setItem: (k, v) => { armazenamento[k] = String(v); }, removeItem: (k) => { delete armazenamento[k]; } },
    location: { href: '/site/pages/checkout/index.html', pathname: '/site/pages/checkout/index.html', hostname: 'www.casasopimenta.com.br', reload() {} },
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
    addEventListener() {},
    setTimeout: (fn, ms) => { tempos.push(ms); return tempos.length; }, clearTimeout() {},
    setInterval: (fn) => { intervalos.push(fn); return intervalos.length; }, clearInterval() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (integracao) {
    ctx.RASTREAMENTO = { metaPixelId: '123456789012345', googleTagIds: ['G-TESTE12345'], clarityProjectId: '' };
    vm.runInContext(RASTREAMENTO_JS, ctx);
  } else {
    ctx.rastrear = (nome, dados) => eventos.push(copia([nome, dados]));
  }
  vm.runInContext(CHECKOUT_JS, ctx);

  ctx.mp = mercadoPagoFake();
  ctx.etapaAtual = 3;
  ctx.freteSelecionado = { tipo: 'entrega', valor: 20, name: 'PAC', service: 'PAC' };
  el('consentLGPD').checked = true;
  el('inputNome').value = 'Ana Souza';
  el('inputEmail').value = 'ana@teste.com';
  el('inputTelefone').value = '(11) 98765-4321';
  el('inputCpf').value = '529.982.247-25';
  el('inputCep').value = '30190-922';
  el('inputEndereco').value = 'Rua das Flores';
  el('inputNumero').value = '742';
  el('inputCidade').value = 'Belo Horizonte';
  el('inputEstado').value = 'MG';

  return {
    ctx, el, chamadas, eventos, intervalos, tempos, alertas, armazenamento,
    escolher(metodo) { ctx.selecionarPagamento(elementoFake('pag', { 'data-metodo': metodo })); },
    async pagarCartao() { ctx.mp.vivas()[0].opcoes.callbacks.onSubmit({ preventDefault() {} }); await tick(); },
    async pagarPix() { ctx.confirmarPedido(); await tick(); },
    async polling() { await intervalos[intervalos.length - 1](); await tick(); },
    compras() { return eventos.filter((e) => e[0] === 'purchase'); },
    pedidos() { return chamadas.filter((c) => c.chave === '/api/orders'); },
    pagamentos(tipo) { return chamadas.filter((c) => c.chave === '/api/payments/process-' + tipo); },
    avisos() { return criados.filter((c) => c.className === 'erro-inline-pagamento').map((c) => ({ texto: c.textContent, role: c.attrs.role, estilo: c.style.cssText })); },
    fbqCompras() { return copia(Array.from(ctx.fbq ? ctx.fbq.queue : [], (a) => Array.from(a))).filter((c) => c[0] === 'track' && c[1] === 'Purchase'); }
  };
}

const JA_PAGO = (extra = {}) => resposta(409, Object.assign({
  success: false, error_code: 'order_already_paid', message: 'O pagamento deste pedido já foi confirmado. Não é preciso pagar de novo.',
  status: 'approved', paymentId: 'mp-antigo', amount: 119.5
}, extra));

/* ── pedido já pago ── */

test('cartão: "já pago" mostra a confirmação de pago (não um erro), com o valor do servidor, e não cobra de novo', async () => {
  const t = montarCheckout({ respostas: { '/api/payments/process-card': JA_PAGO({ payment_method: 'cartao' }) } });
  t.escolher('cartao');
  await t.pagarCartao();
  assert.equal(t.el('checkoutConfirmacao').style.display, '', 'tela de confirmação');
  assert.equal(t.el('confirmacaoPagamento').textContent, 'Cartão de Crédito - Pago');
  assert.equal(t.el('confirmacaoTotal').textContent, 'R$ 119,50');
  assert.equal(t.avisos().length, 0, 'sem mensagem de erro');
  assert.equal(t.alertas.length, 0);
  assert.equal(t.armazenamento.carrinho, undefined, 'carrinho esvaziado');
  assert.equal(t.pagamentos('card').length, 1);
  assert.equal(t.compras().length, 1, 'é uma compra aprovada: sai uma vez');
  assert.equal(t.compras()[0][1].valor, 119.5);
});

test('Pix: "já pago" mostra "PIX - Pago" sem QR Code e sem consulta de status', async () => {
  const t = montarCheckout({ respostas: { '/api/payments/process-pix': JA_PAGO({ payment_method: 'pix', amount: 114 }) } });
  t.escolher('pix');
  await t.pagarPix();
  assert.equal(t.el('checkoutConfirmacao').style.display, '');
  assert.equal(t.el('confirmacaoPagamento').textContent, 'PIX - Pago');
  assert.notEqual(t.el('confirmacaoPix').style.display, '', 'QR Code não aparece');
  assert.match(t.el('qs:.confirmacao-subtitle').textContent, /Pagamento confirmado/);
  assert.equal(t.intervalos.length, 0, 'sem polling');
  assert.equal(t.alertas.length, 0);
  assert.equal(t.compras().length, 1);
});

test('integração: compra aprovada e depois "já pago" do mesmo pedido geram UMA compra no pixel', async () => {
  const t = montarCheckout({ integracao: true, respostas: { '/api/payments/process-card': { success: true, status: 'approved', amount: 120 } } });
  t.escolher('cartao');
  await t.pagarCartao();
  assert.equal(t.fbqCompras().length, 1);
  // o mesmo pedido volta como "já pago" (por exemplo, uma resposta repetida da rede)
  t.ctx.fetch = ((original) => (url, op) => (url.endsWith('/api/payments/process-card')
    ? Promise.resolve({ ok: false, status: 409, json: () => Promise.resolve(JA_PAGO().body) })
    : original(url, op)))(t.ctx.fetch);
  await t.ctx.enviarPagamentoCartao({ token: 'tok-2', installments: '1', email: 'ana@teste.com', cpf: '52998224725', amount: 120 });
  await tick();
  assert.equal(t.fbqCompras().length, 1, 'sem compra duplicada');
});

/* ── em análise, em andamento, Pix pendente, sem confirmação ── */

test('cartão em análise (409): aviso neutro, sem compra, carrinho mantido e botão liberado', async () => {
  const msg = 'O pagamento com cartão deste pedido está em análise pelo Mercado Pago. Você recebe a resposta por e-mail assim que sair; não é preciso pagar de novo.';
  const t = montarCheckout({ respostas: { '/api/payments/process-card': resposta(409, { success: false, error_code: 'payment_in_review', message: msg }) } });
  t.escolher('cartao');
  await t.pagarCartao();
  const [aviso] = t.avisos();
  assert.equal(aviso.texto, msg);
  assert.equal(aviso.role, 'status', 'aviso, não erro');
  assert.match(aviso.estilo, /#fff3cd/);
  assert.equal(t.compras().length, 0);
  assert.ok(t.armazenamento.carrinho);
  assert.equal(t.ctx.isSubmitting, false);
  assert.equal(t.el('btnConfirmarPedido').disabled, false);
  assert.equal(t.alertas.length, 0);
  assert.notEqual(t.el('checkoutConfirmacao').style.display, '');
});

test('cartão com resposta "em análise" (200 in_process): mesmo aviso neutro de antes, sem compra', async () => {
  const t = montarCheckout({ respostas: { '/api/payments/process-card': { success: false, status: 'in_process', paymentId: 'mp9' } } });
  t.escolher('cartao');
  await t.pagarCartao();
  const [aviso] = t.avisos();
  assert.match(aviso.texto, /Pagamento em análise/);
  assert.match(aviso.texto, /não é preciso pagar de novo/);
  assert.equal(aviso.role, 'status');
  assert.equal(t.compras().length, 0);
});

test('Pix: em andamento, Pix pendente ou conferência indisponível mostram aviso, sem alert, sem QR e sem polling', async () => {
  for (const [codigo, status] of [['payment_in_progress', 409], ['pix_pending', 409], ['payment_in_review', 409], ['payment_check_unavailable', 503]]) {
    const t = montarCheckout({ respostas: { '/api/payments/process-pix': resposta(status, { success: false, error_code: codigo, message: 'msg ' + codigo }) } });
    t.escolher('pix');
    await t.pagarPix();
    assert.deepEqual(t.avisos().map((a) => a.texto), ['msg ' + codigo], codigo);
    assert.equal(t.alertas.length, 0, codigo);
    assert.equal(t.intervalos.length, 0, codigo);
    assert.notEqual(t.el('checkoutConfirmacao').style.display, '', codigo);
    assert.equal(t.ctx.isSubmitting, false, codigo);
    // nova tentativa reaproveita o mesmo pedido (o servidor decide)
    await t.pagarPix();
    assert.equal(t.pedidos().length, 1, codigo);
    assert.equal(t.pagamentos('pix').length, 2, codigo);
  }
});

/* ── pedido cancelado ── */

test('pedido cancelado (409): a próxima tentativa cria um pedido novo', async () => {
  let n = 0;
  const t = montarCheckout({
    respostas: {
      '/api/payments/process-card': () => (++n === 1
        ? resposta(409, { success: false, error_code: 'order_cancelled', message: 'Este pedido foi cancelado e não pode mais ser pago. Faça um novo pedido.' })
        : { success: true, status: 'approved', amount: 120 })
    }
  });
  t.escolher('cartao');
  await t.pagarCartao();
  assert.match(t.avisos()[0].texto, /cancelado/);
  assert.equal(t.compras().length, 0);
  const primeiro = t.pagamentos('card')[0].corpo.orderId;
  await t.pagarCartao();
  assert.equal(t.pedidos().length, 2, 'pedido novo');
  assert.notEqual(t.pagamentos('card')[1].corpo.orderId, primeiro);
  assert.equal(t.compras().length, 1);
});

/* ── Pix reaproveitado e vencimento ── */

test('Pix reaproveitado (mesmo QR Code): fluxo igual ao de sempre, compra só quando o polling confirma', async () => {
  const t = montarCheckout({
    respostas: {
      '/api/payments/process-pix': { success: true, paymentId: 'pix1', qrCode: 'mesmo-qr', qrCodeBase64: 'QUJD', amount: 115, reused: true, expiresAt: new Date(Date.now() + 40 * 60 * 1000).toISOString() },
      '/api/payments/status/pix1': { status: 'approved' }
    }
  });
  t.escolher('pix');
  await t.pagarPix();
  assert.equal(t.el('pixCopiaCola').value, 'mesmo-qr');
  assert.equal(t.el('pix-qrcode-img').src, 'data:image/png;base64,QUJD');
  assert.equal(t.compras().length, 0);
  await t.polling();
  assert.equal(t.compras().length, 1);
  assert.equal(t.compras()[0][1].valor, 115);
});

test('Pix: a consulta de status vai até o vencimento informado pelo servidor; sem vencimento, 30 minutos', async () => {
  const vence = Date.now() + 60 * 60 * 1000;
  const comVencimento = montarCheckout({ respostas: { '/api/payments/process-pix': { success: true, paymentId: 'pix1', qrCode: 'x', amount: 115, expiresAt: new Date(vence).toISOString() } } });
  comVencimento.escolher('pix');
  await comVencimento.pagarPix();
  const duracao = comVencimento.tempos[comVencimento.tempos.length - 1];
  assert.ok(duracao > 61 * 60 * 1000 && duracao <= 62 * 60 * 1000, 'vencimento + 2 min de folga: ' + duracao);

  const antigo = montarCheckout();
  antigo.escolher('pix');
  await antigo.pagarPix();
  assert.equal(antigo.tempos[antigo.tempos.length - 1], 30 * 60 * 1000);
});

/* ── backend antigo ── */

test('backend antigo (409 sem error_code): continua como erro comum, sem confirmação nem compra', async () => {
  const t = montarCheckout({ respostas: { '/api/payments/process-card': resposta(409, { message: 'Recusado' }) } });
  t.escolher('cartao');
  await t.pagarCartao();
  assert.deepEqual(t.avisos().map((a) => a.texto), ['Recusado']);
  assert.equal(t.avisos()[0].role, 'alert');
  assert.equal(t.compras().length, 0);

  const pix = montarCheckout({ respostas: { '/api/payments/process-pix': resposta(500, { message: 'falhou' }) } });
  pix.escolher('pix');
  await pix.pagarPix();
  assert.deepEqual(pix.alertas, ['falhou']);
});
