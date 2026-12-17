import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* Checkout x pixels: begin_checkout ao abrir e purchase só com o pagamento aprovado.
   Roda o checkout.js de verdade com DOM falso, API e Mercado Pago simulados. Nos testes de
   integração o rastreamento.js de verdade roda junto (com "aceito" salvo) e os testes olham o que
   chega às filas do Meta (fbq), do Google (dataLayer) e do Clarity. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const CHECKOUT_JS = ler('assets/js/checkout.js');
const RASTREAMENTO_JS = ler('assets/js/rastreamento.js');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
// arrays e argumentos criados dentro do vm vêm de outro "realm": copia para comparar com deepEqual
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

const CLIENTE = {
  nome: 'Ana Souza', email: 'ana.souza@teste.com', telefone: '(11) 98765-4321', cpf: '529.982.247-25',
  cep: '30190-922', endereco: 'Rua das Flores', numero: '742', bairro: 'Centro', cidade: 'Belo Horizonte', estado: 'MG'
};
const PESSOAIS = ['Ana Souza', 'ana.souza@teste.com', '98765-4321', '529.982.247-25', '52998224725', '30190-922', '30190922', 'Rua das Flores', 'Belo Horizonte'];
const CUPOM_SO_PIX = { code: 'PIX10', discount_type: 'percentage', discount_value: 10, discount_calculated: 10, min_order_amount: null, allowed_payment_methods: ['pix'] };
const CUPOM_TODOS = Object.assign({}, CUPOM_SO_PIX, { code: 'TODOS', allowed_payment_methods: ['pix', 'cartao'] });
const MOLHO = { id: 1, nome: 'Molho', valor: '50', quantidade: 2, img: '' }; // produtos 100
const KIT = { id: 11, nome: 'Kit Churrasco', valor: '59.90', quantidade: 1, img: '', tipo: 'kit' };

let proximoPedido = 500;

function montarCheckout({
  carrinho = [MOLHO], logado = true, cupom = CUPOM_SO_PIX, respostas = {}, comRastrear = true,
  integracao = null // 'aceito' | 'recusado': roda o rastreamento.js de verdade antes do checkout.js
} = {}) {
  const elementos = new Map();
  const el = (id) => {
    if (!elementos.has(id)) elementos.set(id, elementoFake(id));
    return elementos.get(id);
  };
  const chamadas = [];
  const eventos = [];
  const intervalos = [];
  const aoCarregar = [];
  const armazenamento = { carrinho: JSON.stringify(carrinho) };
  if (logado) armazenamento.csp_admin_user = JSON.stringify({ name: CLIENTE.nome, email: CLIENTE.email, token: 'tk' });
  if (integracao) armazenamento.csp_consentimento_cookies_v1 = JSON.stringify({ escolha: integracao });

  const padrao = {
    '/api/auth/profile': { name: CLIENTE.nome, email: CLIENTE.email, phone: CLIENTE.telefone },
    '/api/coupons/validate': { success: true, coupon: cupom },
    '/api/orders': (corpo) => ({ success: true, order: { id: ++proximoPedido, total: corpo.total } }),
    '/api/payments/process-card': (corpo) => ({ success: true, status: 'approved', paymentId: 'mp1', statusDetail: 'accredited', amount: corpo.amount }),
    '/api/payments/process-pix': (corpo) => ({ success: true, paymentId: 'pix1', qrCode: 'copia-e-cola', amount: corpo.amount }),
    '/api/payments/status/pix1': { status: 'pending' }
  };
  const tabela = Object.assign({}, padrao, respostas);
  const scripts = [];
  const ctx = {
    document: {
      readyState: 'complete',
      cookie: '',
      head: { appendChild: (s) => scripts.push(s.src) },
      body: elementoFake('body'),
      documentElement: { style: { setProperty() {} } },
      getElementById: el,
      querySelector: (sel) => (sel === '.erro-inline-pagamento' ? null : el('qs:' + sel)),
      querySelectorAll: () => [],
      createElement: () => elementoFake('criado'),
      createTextNode: () => elementoFake('texto'),
      addEventListener: (tipo, fn) => { if (tipo === 'DOMContentLoaded') aoCarregar.push(fn); }
    },
    localStorage: { getItem: (k) => armazenamento[k] ?? null, setItem: (k, v) => { armazenamento[k] = String(v); }, removeItem: (k) => { delete armazenamento[k]; } },
    location: { href: '/site/pages/checkout/index.html', pathname: '/site/pages/checkout/index.html', hostname: 'www.casasopimenta.com.br', reload() {} },
    fetch(url, opcoes) {
      const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
      const chave = Object.keys(tabela).find((k) => url.endsWith(k));
      chamadas.push({ url, chave, corpo, cabecalhos: Object.assign({}, opcoes && opcoes.headers) });
      let r = chave ? tabela[chave] : {};
      if (typeof r === 'function') r = r(corpo, chamadas.filter((c) => c.chave === chave).length);
      const status = r && r.__status ? r.__status : 200;
      const dados = r && r.__status ? r.body : r;
      return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(dados) });
    },
    alert() {}, confirm: () => true,
    console: { log() {}, warn() {}, error() {} },
    estaDisponivel: () => true,
    siteSettings: { pix_discount_percent: '5' },
    API_BASE_URL: 'http://api.teste',
    addEventListener() {},
    // polling do Pix guardado para os testes dispararem na mão
    setTimeout: () => 0, clearTimeout() {}, setInterval: (fn) => { intervalos.push(fn); return intervalos.length; }, clearInterval() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (integracao) {
    ctx.RASTREAMENTO = { metaPixelId: '123456789012345', googleTagIds: ['G-TESTE12345'], clarityProjectId: 'abc123xyz' };
    vm.runInContext(RASTREAMENTO_JS, ctx);
  } else if (comRastrear) {
    ctx.rastrear = (nome, dados) => eventos.push(copia([nome, dados]));
  }
  vm.runInContext(CHECKOUT_JS, ctx);

  ctx.mp = mercadoPagoFake();
  ctx.etapaAtual = 3;
  ctx.freteSelecionado = { tipo: 'entrega', valor: 20, name: 'PAC', service: 'PAC' };
  el('consentLGPD').checked = true;
  el('inputNome').value = CLIENTE.nome;
  el('inputEmail').value = CLIENTE.email;
  el('inputTelefone').value = CLIENTE.telefone;
  el('inputCpf').value = CLIENTE.cpf;
  el('inputCep').value = CLIENTE.cep;
  el('inputEndereco').value = CLIENTE.endereco;
  el('inputNumero').value = CLIENTE.numero;
  el('inputBairro').value = CLIENTE.bairro;
  el('inputCidade').value = CLIENTE.cidade;
  el('inputEstado').value = CLIENTE.estado;

  return {
    ctx, el, chamadas, eventos, intervalos, armazenamento, scripts,
    abrirPagina() { aoCarregar.forEach((fn) => fn()); },
    escolher(metodo) { ctx.selecionarPagamento(elementoFake('pag', { 'data-metodo': metodo })); },
    async aplicarCupom(codigo = 'pix10') { el('inputCupom').value = codigo; ctx.aplicarCupom(); await tick(); },
    async pagarCartao() { ctx.mp.vivas()[0].opcoes.callbacks.onSubmit({ preventDefault() {} }); await tick(); },
    async pagarPix() { ctx.confirmarPedido(); await tick(); },
    async polling() { await intervalos[intervalos.length - 1](); await tick(); },
    compras() { return eventos.filter((e) => e[0] === 'purchase'); },
    pedidos() { return chamadas.filter((c) => c.chave === '/api/orders'); },
    fbq: () => copia(Array.from(ctx.fbq ? ctx.fbq.queue : [], (a) => Array.from(a))),
    dataLayer: () => copia(Array.from(ctx.dataLayer || [], (a) => Array.from(a))),
    clarity: () => copia(Array.from(ctx.clarity && ctx.clarity.q ? ctx.clarity.q : [], (a) => Array.from(a)))
  };
}

const respostaPolling = (status) => ({ '/api/payments/status/pix1': { status } });

/* ── begin_checkout ── */

test('begin_checkout: uma vez ao abrir o checkout, com os itens do carrinho', () => {
  const t = montarCheckout({ carrinho: [MOLHO, KIT] });
  t.abrirPagina();
  assert.deepEqual(t.eventos, [['begin_checkout', { itens: [MOLHO, KIT] }]]);
});

test('begin_checkout: visitante também dispara (compra sem conta); carrinho vazio não; sem o rastreamento.js não quebra', () => {
  const semLogin = montarCheckout({ logado: false });
  semLogin.abrirPagina();
  assert.equal(semLogin.eventos.length, 1, 'visitante compra sem conta: o início do checkout conta');
  assert.equal(semLogin.eventos[0][0], 'begin_checkout');

  const vazio = montarCheckout({ carrinho: [] });
  vazio.abrirPagina();
  assert.equal(vazio.eventos.length, 0);

  const semRastrear = montarCheckout({ comRastrear: false });
  assert.doesNotThrow(() => semRastrear.abrirPagina());
});

/* ── purchase no Pix ── */

test('Pix: purchase só quando o polling confirma, com o valor da cobrança, frete e itens do pedido', async () => {
  const t = montarCheckout({ respostas: { '/api/payments/process-pix': { success: true, paymentId: 'pix1', qrCode: 'x', amount: 114.5 } } });
  t.escolher('pix');
  await t.pagarPix();
  assert.equal(t.pedidos().length, 1);
  assert.equal(t.compras().length, 0, 'QR Code gerado (aguardando pagamento) não é compra');

  await t.polling(); // pending
  assert.equal(t.compras().length, 0, 'pendente não é compra');

  t.ctx.fetch = ((original) => (url, op) => (url.endsWith('/api/payments/status/pix1')
    ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ status: 'approved' }) })
    : original(url, op)))(t.ctx.fetch);
  await t.polling();
  const pedidoId = t.ctx.pedidoCriado.id;
  assert.deepEqual(t.compras(), [['purchase', {
    pedidoId,
    valor: 114.5, // o da cobrança devolvida pelo servidor (a tela calculou 115)
    frete: 20,
    cupom: '',
    itens: [{ id: 1, tipo: 'produto', nome: 'Molho', preco: 50, quantidade: 2 }]
  }]]);
  assert.equal(t.armazenamento.carrinho, undefined, 'carrinho apagado e mesmo assim os itens foram na compra');
});

test('Pix: o cupom aplicado no Pix vai na compra; status recusado, cancelado ou em análise não vira compra', async () => {
  const comCupom = montarCheckout({ respostas: respostaPolling('approved') });
  await comCupom.aplicarCupom('pix10');
  comCupom.escolher('pix');
  await comCupom.pagarPix();
  await comCupom.polling();
  const [, compra] = comCupom.compras()[0];
  assert.equal(compra.cupom, 'PIX10');
  assert.equal(compra.valor, 110, 'produtos 100 + frete 20 - cupom 10 (o desconto Pix não acumula)');

  for (const status of ['rejected', 'cancelled', 'in_process', 'pending', undefined]) {
    const t = montarCheckout({ respostas: respostaPolling(status) });
    t.escolher('pix');
    await t.pagarPix();
    await t.polling();
    assert.equal(t.compras().length, 0, 'status ' + status + ' não é compra');
  }
});

test('Pix: erro ao gerar a cobrança não vira compra; a nova tentativa reaproveita o pedido e a compra sai uma vez', async () => {
  let tentativa = 0;
  const t = montarCheckout({
    respostas: {
      '/api/payments/process-pix': (corpo) => (++tentativa === 1 ? resposta(500, { message: 'falhou' }) : { success: true, paymentId: 'pix1', amount: corpo.amount }),
      '/api/payments/status/pix1': { status: 'approved' }
    }
  });
  t.escolher('pix');
  await t.pagarPix();
  assert.equal(t.compras().length, 0);
  assert.equal(t.intervalos.length, 0, 'sem cobrança, sem polling');
  await t.pagarPix();
  assert.equal(t.pedidos().length, 1, 'mesmo pedido reaproveitado');
  await t.polling();
  assert.equal(t.compras().length, 1);
  assert.equal(t.compras()[0][1].pedidoId, t.ctx.pedidoCriado.id);
  assert.equal(t.compras()[0][1].valor, 115, 'produtos 100 - 5% Pix (só sobre os produtos) + frete 20');
});

/* ── purchase no cartão ── */

test('cartão aprovado: purchase com o valor que o servidor cobrou (data.amount)', async () => {
  for (const status of ['approved', 'processed']) {
    const t = montarCheckout({ respostas: { '/api/payments/process-card': { success: true, status, amount: 119.9 } } });
    t.escolher('cartao');
    await t.pagarCartao();
    assert.deepEqual(t.compras(), [['purchase', {
      pedidoId: t.ctx.pedidoCriado.id,
      valor: 119.9,
      frete: 20,
      cupom: '',
      itens: [{ id: 1, tipo: 'produto', nome: 'Molho', preco: 50, quantidade: 2 }]
    }]], status);
    assert.equal(t.armazenamento.carrinho, undefined);
  }

  // backend antigo, sem amount: usa o valor do pedido
  const antigo = montarCheckout({ respostas: { '/api/payments/process-card': { success: true, status: 'approved' } } });
  antigo.escolher('cartao');
  await antigo.pagarCartao();
  assert.equal(antigo.compras()[0][1].valor, 120);
});

test('cartão: cupom só Pix não foi aplicado e não vai na compra; cupom que vale no cartão vai', async () => {
  const soPix = montarCheckout();
  await soPix.aplicarCupom('pix10');
  soPix.escolher('cartao');
  await soPix.pagarCartao();
  const [, compraSoPix] = soPix.compras()[0];
  assert.equal(compraSoPix.cupom, '', 'o pedido no cartão vai sem o cupom só Pix');
  assert.equal(compraSoPix.valor, 120, 'e sem o desconto dele');

  const todos = montarCheckout({ cupom: CUPOM_TODOS });
  await todos.aplicarCupom('todos');
  todos.escolher('cartao');
  await todos.pagarCartao();
  const [, compraTodos] = todos.compras()[0];
  assert.equal(compraTodos.cupom, 'TODOS');
  assert.equal(compraTodos.valor, 110);
});

test('cartão: em análise, pendente, recusado ou erro do servidor não vira compra', async () => {
  const casos = {
    in_process: { success: true, status: 'in_process' },
    pending: { success: true, status: 'pending' },
    rejected: { success: true, status: 'rejected', statusDetail: 'cc_rejected_insufficient_amount' },
    'erro 400': resposta(400, { success: false, message: 'Recusado' }),
    'erro 500': resposta(500, { success: false })
  };
  for (const [nome, corpo] of Object.entries(casos)) {
    const t = montarCheckout({ respostas: { '/api/payments/process-card': corpo } });
    t.escolher('cartao');
    await t.pagarCartao();
    assert.equal(t.compras().length, 0, nome + ' não é compra');
    assert.ok(t.armazenamento.carrinho, nome + ': carrinho continua');
  }
});

test('retirada na loja: frete 0 na compra; kit vai como kit', async () => {
  const t = montarCheckout({ carrinho: [KIT], respostas: { '/api/payments/process-card': { success: true, status: 'approved', amount: 59.9 } } });
  t.ctx.selecionarTipoEntrega('pickup');
  t.escolher('cartao');
  await t.pagarCartao();
  assert.deepEqual(t.compras()[0][1].itens, [{ id: 11, tipo: 'kit', nome: 'Kit Churrasco', preco: 59.9, quantidade: 1 }]);
  assert.equal(t.compras()[0][1].frete, 0);
});

test('checkout funciona mesmo se o rastreamento der erro', async () => {
  const t = montarCheckout({ comRastrear: false, respostas: { '/api/payments/process-card': { success: true, status: 'approved', amount: 120 } } });
  t.ctx.rastrear = () => { throw new Error('pixel quebrado'); };
  assert.doesNotThrow(() => t.abrirPagina());
  t.escolher('cartao');
  await t.pagarCartao();
  assert.equal(t.el('confirmacaoCartao').style.display, '', 'tela de confirmação mostrada');
  assert.equal(t.armazenamento.carrinho, undefined);
});

/* ── Integração com o rastreamento.js de verdade ── */

test('integração: Pix confirmado duas vezes (polling sobreposto) gera uma compra só no Meta e no Google', async () => {
  const t = montarCheckout({ integracao: 'aceito', carrinho: [MOLHO, KIT], respostas: respostaPolling('approved') });
  t.abrirPagina();
  t.escolher('pix');
  await t.pagarPix();
  // duas execuções do polling em andamento ao mesmo tempo: as duas veem "approved"
  await Promise.all([t.intervalos[0](), t.intervalos[0]()]);
  await tick();
  const compras = t.fbq().filter((c) => c[0] === 'track' && c[1] === 'Purchase');
  assert.equal(compras.length, 1);
  const pedidoId = String(t.ctx.pedidoCriado.id);
  assert.deepEqual(compras[0][2].content_ids, ['P-1', 'KIT-11']);
  assert.deepEqual(compras[0][3], { eventID: 'pedido-' + pedidoId });
  const ga = t.dataLayer().filter((c) => c[0] === 'event' && c[1] === 'purchase');
  assert.equal(ga.length, 1);
  assert.equal(ga[0][2].transaction_id, pedidoId);
  assert.equal(ga[0][2].shipping, 20);
  assert.equal(t.fbq().filter((c) => c[1] === 'InitiateCheckout').length, 1, 'InitiateCheckout ao abrir');
  assert.deepEqual(JSON.parse(t.armazenamento.csp_rastreamento_pedidos_v1), [pedidoId]);
});

test('integração: nenhum dado pessoal do cliente chega ao Meta, ao Google ou ao Clarity', async () => {
  const pix = montarCheckout({ integracao: 'aceito', respostas: respostaPolling('approved') });
  pix.abrirPagina();
  await pix.aplicarCupom('pix10');
  pix.escolher('pix');
  await pix.pagarPix();
  await pix.polling();

  const cartao = montarCheckout({ integracao: 'aceito', cupom: CUPOM_TODOS });
  cartao.abrirPagina();
  await cartao.aplicarCupom('todos');
  cartao.escolher('cartao');
  await cartao.pagarCartao();

  for (const t of [pix, cartao]) {
    assert.equal(t.fbq().filter((c) => c[1] === 'Purchase').length, 1);
    const enviado = JSON.stringify([t.fbq(), t.dataLayer(), t.clarity()]);
    for (const dado of PESSOAIS) assert.ok(!enviado.includes(dado), 'dado pessoal vazou: ' + dado);
    // o pedido enviado à API tem os dados do cliente (é para isso que ele existe), os pixels não
    const pedido = JSON.stringify(t.pedidos()[0].corpo);
    assert.ok(pedido.includes(CLIENTE.email) && pedido.includes(CLIENTE.nome));
  }
  const [, , gaPix] = pix.dataLayer().find((c) => c[0] === 'event' && c[1] === 'purchase');
  assert.equal(gaPix.coupon, 'PIX10');
});

test('integração: sem consentimento (recusado), a compra não sai para nenhuma ferramenta', async () => {
  const t = montarCheckout({ integracao: 'recusado', respostas: respostaPolling('approved') });
  t.abrirPagina();
  t.escolher('pix');
  await t.pagarPix();
  await t.polling();
  assert.equal(t.ctx.fbq, undefined);
  assert.equal(t.ctx.dataLayer, undefined);
  assert.equal(t.scripts.length, 0);
  assert.equal(t.armazenamento.csp_rastreamento_pedidos_v1, undefined);
});

/* ── Compra sem conta (visitante) ── */

const CHAVE = 'k'.repeat(43);
const comChave = (corpo) => ({ success: true, order: { id: ++proximoPedido, total: corpo.total, access_key: CHAVE } });

test('visitante: o checkout abre sem mandar para o login, com os campos liberados e o link "Já tem conta? Entrar"', () => {
  const t = montarCheckout({ logado: false });
  t.abrirPagina();
  assert.equal(t.ctx.location.href, '/site/pages/checkout/index.html', 'não redireciona');
  for (const id of ['inputNome', 'inputEmail', 'inputTelefone']) assert.equal(t.el(id).readOnly, false, id);
  assert.match(t.el('bemVindoBanner').innerHTML, /Comprando sem cadastro/);
  assert.match(t.el('bemVindoBanner').innerHTML, /href="\/site\/pages\/login\/index\.html\?redirect=checkout"/);
  assert.equal(t.el('btnEditarDados').style.display, 'none');
  assert.ok(!t.chamadas.some((c) => c.chave === '/api/auth/profile'), 'visitante não busca perfil');
});

test('visitante: Pix e consulta do status vão com a chave do pedido (sem login); a confirmação mostra o link de acompanhar', async () => {
  const t = montarCheckout({ logado: false, respostas: { '/api/orders': comChave } });
  t.abrirPagina();
  t.escolher('pix');
  await t.pagarPix();
  const pix = t.chamadas.find((c) => c.chave === '/api/payments/process-pix');
  assert.ok(pix, 'gerou o Pix');
  assert.equal(pix.cabecalhos['X-Chave-Pedido'], CHAVE);
  assert.equal(pix.cabecalhos.Authorization, undefined);
  await t.polling();
  const status = t.chamadas.find((c) => c.chave === '/api/payments/status/pix1');
  assert.equal(status.cabecalhos['X-Chave-Pedido'], CHAVE);
  assert.match(t.el('linkAcompanharPedido').href, new RegExp('/site/pages/pedidos/detalhe/index\\.html\\?id=\\d+#chave=' + CHAVE + '$'));
  assert.match(t.el('textoAcompanharPedido').textContent, /sem precisar de cadastro/);
  assert.equal(t.el('confirmacaoAcompanhar').style.display, '');
});

test('visitante: cartão vai com a chave do pedido', async () => {
  const t = montarCheckout({ logado: false, respostas: { '/api/orders': comChave } });
  t.abrirPagina();
  t.escolher('cartao');
  await t.pagarCartao();
  const cartao = t.chamadas.find((c) => c.chave === '/api/payments/process-card');
  assert.ok(cartao, 'pagou com cartão');
  assert.equal(cartao.cabecalhos['X-Chave-Pedido'], CHAVE);
});

test('visitante: validar cupom manda e-mail e telefone (regra de 1 uso por pessoa)', async () => {
  const t = montarCheckout({ logado: false });
  t.abrirPagina();
  await t.aplicarCupom('pix10');
  const v = t.chamadas.find((c) => c.chave === '/api/coupons/validate');
  assert.equal(v.corpo.email, CLIENTE.email);
  assert.equal(v.corpo.phone, CLIENTE.telefone);
  assert.equal(v.cabecalhos.Authorization, undefined);
});

test('cliente logado: continua como antes (login no cabeçalho, sem chave de pedido)', async () => {
  const t = montarCheckout();
  t.abrirPagina();
  t.escolher('pix');
  await t.pagarPix();
  const pix = t.chamadas.find((c) => c.chave === '/api/payments/process-pix');
  assert.equal(pix.cabecalhos.Authorization, 'Bearer tk');
  assert.equal(pix.cabecalhos['X-Chave-Pedido'], undefined);
  assert.match(t.el('linkAcompanharPedido').href, /^\/site\/pages\/pedidos\/detalhe\/index\.html\?id=\d+$/, 'sem chave: a página usa o login');
  assert.match(t.el('textoAcompanharPedido').textContent, /Meus pedidos/);
});
