import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* Carrinho: a identidade de cada item é tipo + id. Produto 11 e kit 11 são itens diferentes ao
   somar, mudar a quantidade, remover, na disponibilidade e no checkout. Carrinho antigo salvo no
   navegador (itens sem "tipo") continua funcionando como produto.
   Roda o carrinho.js e o checkout.js de verdade com DOM e API simulados. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const CARRINHO_JS = ler('assets/js/carrinho.js');
const CHECKOUT_JS = ler('assets/js/checkout.js');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

const PRODUTO_11 = { id: '11', nome: 'Pimenta Calabresa', valor: '12.50', img: '/p11.png', tipo: 'produto' };
const KIT_11 = { id: '11', nome: 'Kit Churrasco', valor: '59.90', img: '/k11.png', tipo: 'kit' };

/* ---------------- carrinho.js ---------------- */

function montarCarrinho({ inicial, status = {} } = {}) {
  const armazenamento = new Map();
  if (inicial) armazenamento.set('carrinho', JSON.stringify(inicial));
  const lista = { innerHTML: '', dataset: {}, ouvintes: [], addEventListener(t, fn) { this.ouvintes.push(fn); }, contains: () => true };
  const total = { textContent: '' };
  const badge = { style: {}, textContent: '' };
  const pedidos = [];
  let aoCarregar = null;
  const ctx = {
    API_BASE_URL: 'http://api.teste',
    localStorage: {
      getItem: (k) => (armazenamento.has(k) ? armazenamento.get(k) : null),
      setItem: (k, v) => armazenamento.set(k, String(v)),
      removeItem: (k) => armazenamento.delete(k)
    },
    document: {
      getElementById: (id) => ({ produtoCarrinho: lista, totalCarrinho: total, badgeCarrinho: badge, qtdSelecionada: { textContent: '2' } })[id] || null,
      querySelector: () => ({ innerHTML: '', style: {} }),
      addEventListener: (tipo, fn) => { if (tipo === 'DOMContentLoaded') aoCarregar = fn; }
    },
    setTimeout() {},
    fetch: (url) => {
      pedidos.push(url);
      const dados = url.includes('/api/kits/status') ? status.kits : status.produtos;
      return Promise.resolve({ json: () => Promise.resolve(dados || {}) });
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CARRINHO_JS, ctx);
  return {
    ctx, lista, total, badge, pedidos,
    iniciar() { aoCarregar(); },
    carrinho: () => JSON.parse(armazenamento.get('carrinho') || '[]'),
    resumo() { return this.carrinho().map((i) => (i.tipo || '?') + ':' + i.id + 'x' + i.quantidade); },
    // clique num botão do item como o navegador faria (delegação na lista)
    clicar(acao, id, tipo) {
      const attrs = { 'data-acao-carrinho': acao, 'data-id': id, 'data-tipo': tipo };
      const botao = { disabled: false, getAttribute: (n) => attrs[n] };
      botao.closest = () => botao;
      lista.ouvintes.forEach((fn) => fn({ target: botao }));
    }
  };
}

test('carrinho: produto 11 e kit 11 são itens separados ao adicionar (card e página de detalhe)', () => {
  const c = montarCarrinho();
  c.ctx.addCarrinho(PRODUTO_11);
  c.ctx.addCarrinho(KIT_11);
  c.ctx.addCarrinho(PRODUTO_11);
  assert.deepEqual(c.resumo(), ['produto:11x2', 'kit:11x1']);

  c.ctx._produtoAtual = { id: 11, nome: 'Kit Churrasco', valor: 59.9, img: '/k11.png', tipo: 'kit', estoque: true };
  c.ctx.adicionarAoCarrinhoDetalhe();
  assert.deepEqual(c.resumo(), ['produto:11x2', 'kit:11x3'], 'id numérico e texto são o mesmo item');

  c.ctx._produtoAtual = { id: 11, nome: 'Pimenta Calabresa', valor: 12.5, img: '/p11.png', estoque: true }; // detalhe do produto não manda tipo
  c.ctx.adicionarAoCarrinhoDetalhe();
  assert.deepEqual(c.resumo(), ['produto:11x4', 'kit:11x3']);
  assert.equal(c.badge.textContent, 7);
});

test('carrinho: aumentar, diminuir e remover mexem só no item do mesmo tipo', () => {
  const c = montarCarrinho({ inicial: [Object.assign({ quantidade: 2 }, PRODUTO_11), Object.assign({ quantidade: 1 }, KIT_11)] });
  c.ctx.aumentarQuantidade('11', 'kit');
  assert.deepEqual(c.resumo(), ['produto:11x2', 'kit:11x2']);
  c.ctx.diminuirQuantidade('11', 'produto');
  assert.deepEqual(c.resumo(), ['produto:11x1', 'kit:11x2']);
  c.ctx.diminuirQuantidade('11', 'produto');
  assert.deepEqual(c.resumo(), ['kit:11x2'], 'quantidade zero tira só o produto');
  c.ctx.addCarrinho(PRODUTO_11);
  c.ctx.removerDoCarrinho('11', 'kit');
  assert.deepEqual(c.resumo(), ['produto:11x1']);
  assert.equal(c.badge.textContent, 1, 'o contador acompanha a quantidade');
});

test('carrinho: os botões do item levam id e tipo (sem onclick montado com o id) e o clique acha o item certo', () => {
  const c = montarCarrinho({ inicial: [Object.assign({ quantidade: 1 }, PRODUTO_11), Object.assign({ quantidade: 1 }, KIT_11)] });
  c.iniciar();
  const html = c.lista.innerHTML;
  assert.doesNotMatch(html, /onclick=/);
  assert.equal((html.match(/data-tipo="kit"/g) || []).length, 3, 'diminuir, aumentar e remover do kit');
  assert.equal((html.match(/data-tipo="produto"/g) || []).length, 3);
  assert.match(html, /data-acao-carrinho="remover" data-id="11" data-tipo="kit"/);

  c.clicar('aumentar', '11', 'kit');
  c.clicar('remover', '11', 'produto');
  assert.deepEqual(c.resumo(), ['kit:11x2']);
});

test('carrinho: id estranho no carrinho salvo vira texto no HTML (nada de código)', () => {
  const c = montarCarrinho({ inicial: [{ id: "1');alert(1);//\"><img src=x onerror=alert(2)>", nome: 'X', valor: 1, img: '', quantidade: 1 }] });
  c.ctx.renderizarCarrinho();
  assert.doesNotMatch(c.lista.innerHTML, /<img src=x/);
  assert.doesNotMatch(c.lista.innerHTML, /data-id="[^"]*"[^ >]*onerror/);
  assert.match(c.lista.innerHTML, /data-id="1&#039;\);alert\(1\);\/\/&quot;&gt;&lt;img src=x onerror=alert\(2\)&gt;"/);
});

test('carrinho antigo (itens sem tipo): continua funcionando como produto', () => {
  const antigo = [{ id: 11, nome: 'Pimenta Calabresa', valor: 12.5, img: '/p11.png', quantidade: 2 }];
  const c = montarCarrinho({ inicial: antigo });
  c.ctx.addCarrinho(PRODUTO_11);
  assert.deepEqual(c.resumo(), ['produto:11x3'], 'somou no item antigo em vez de criar outro');
  c.ctx.addCarrinho(KIT_11);
  assert.deepEqual(c.resumo(), ['produto:11x3', 'kit:11x1']);

  // botões antigos (sem tipo) ainda funcionam: sem tipo = produto
  const d = montarCarrinho({ inicial: antigo.concat([Object.assign({ quantidade: 1 }, KIT_11)]) });
  d.ctx.aumentarQuantidade(11);
  d.ctx.removerDoCarrinho('11');
  assert.deepEqual(d.resumo(), ['kit:11x1']);

  // carrinho corrompido no navegador não quebra a página
  const e = montarCarrinho();
  e.ctx.localStorage.setItem('carrinho', '{quebrado');
  assert.doesNotThrow(() => e.ctx.renderizarCarrinho());
  assert.equal(e.ctx.lerCarrinho().length, 0);
});

test('disponibilidade por tipo + id: produto 11 esgotado não derruba o kit 11 (e vice-versa)', async () => {
  const c = montarCarrinho({
    inicial: [
      { id: 11, nome: 'Pimenta antiga sem tipo', valor: 10, img: '', quantidade: 1 },
      Object.assign({ quantidade: 1 }, KIT_11),
      { id: 12, nome: 'Kit 12', valor: 10, img: '', quantidade: 1, tipo: 'kit' }
    ],
    status: {
      produtos: { 11: { stock: false, is_active: 1 } },
      kits: { 11: { stock: true, is_active: 1 }, 12: { stock: true, is_active: 0 } }
    }
  });
  await new Promise((resolve) => c.ctx.carregarDisponibilidade(resolve));
  assert.ok(c.pedidos.some((u) => u.endsWith('/api/products/status?ids=11')), 'item sem tipo é consultado como produto');
  assert.ok(c.pedidos.some((u) => u.endsWith('/api/kits/status?ids=11,12')));
  assert.equal(c.ctx.estaDisponivel({ id: 11 }), false, 'produto 11 esgotado');
  assert.equal(c.ctx.estaDisponivel({ id: '11', tipo: 'produto' }), false);
  assert.equal(c.ctx.estaDisponivel({ id: 11, tipo: 'kit' }), true, 'kit 11 disponível');
  assert.equal(c.ctx.estaDisponivel({ id: 12, tipo: 'kit' }), false, 'kit 12 inativo');
  assert.equal(c.ctx.estaDisponivel({ id: 12, tipo: 'produto' }), true, 'sem informação: disponível');

  c.ctx.renderizarCarrinho();
  assert.equal(c.total.textContent, 'R$ 59,90', 'o total só soma o que está disponível');
});

/* ---------------- checkout.js ---------------- */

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

function montarCheckout(carrinho, disponivel) {
  const elementos = new Map();
  const el = (id) => {
    if (!elementos.has(id)) elementos.set(id, elementoFake(id));
    return elementos.get(id);
  };
  const chamadas = [];
  const confirmacoes = [];
  const armazenamento = {
    carrinho: JSON.stringify(carrinho),
    csp_admin_user: JSON.stringify({ name: 'Ana', email: 'ana@teste.com', token: 'tk' })
  };
  const ctx = {
    document: {
      readyState: 'complete', cookie: '',
      head: { appendChild() {} },
      body: elementoFake('body'),
      documentElement: { style: { setProperty() {} } },
      getElementById: el,
      querySelector: (sel) => el('qs:' + sel),
      querySelectorAll: () => [],
      createElement: () => elementoFake('criado'),
      createTextNode: () => elementoFake('texto'),
      addEventListener() {}
    },
    localStorage: { getItem: (k) => armazenamento[k] ?? null, setItem: (k, v) => { armazenamento[k] = String(v); }, removeItem: (k) => { delete armazenamento[k]; } },
    location: { href: '/site/pages/checkout/index.html', pathname: '/site/pages/checkout/index.html', hostname: 'www.casasopimenta.com.br', reload() {} },
    fetch(url, opcoes) {
      const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
      chamadas.push({ url, corpo });
      let dados = {};
      if (url.endsWith('/api/orders')) dados = { success: true, order: { id: 501, total: corpo.total } };
      if (url.endsWith('/api/payments/process-pix')) dados = { success: true, paymentId: 'pix1', qrCode: 'x', qrCodeBase64: 'QUJD', amount: 1 };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(dados) });
    },
    alert() {}, confirm: (m) => { confirmacoes.push(m); return true; },
    console: { log() {}, warn() {}, error() {} },
    estaDisponivel: disponivel,
    siteSettings: { pix_discount_percent: '5' },
    API_BASE_URL: 'http://api.teste',
    rastrear() {},
    addEventListener() {},
    setTimeout: () => 1, clearTimeout() {},
    setInterval: () => 1, clearInterval() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CHECKOUT_JS, ctx);
  ctx.mp = { cardForm: () => ({ unmount() {}, submit() {}, getCardFormData: () => ({}) }) };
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
  el('inputBairro').value = 'Centro';
  ctx.selecionarPagamento(elementoFake('pag', { 'data-metodo': 'pix' }));
  return {
    ctx, confirmacoes,
    async confirmar() { ctx.confirmarPedido(); await tick(); },
    itensDoPedido() {
      const pedido = chamadas.find((c) => c.url.endsWith('/api/orders'));
      return pedido ? pedido.corpo.items.map((i) => ({ product_id: i.product_id, kit_id: i.kit_id, quantity: i.quantity })) : null;
    }
  };
}

const disponivelSe = (chaves) => (item) => chaves.includes((item.tipo === 'kit' ? 'kit' : 'produto') + ':' + item.id);

test('checkout: kit 11 indisponível sai do pedido sozinho; o produto 11 fica (e vice-versa)', async () => {
  const carrinho = [Object.assign({ quantidade: 2 }, PRODUTO_11), Object.assign({ quantidade: 1 }, KIT_11)];

  const t = montarCheckout(carrinho, disponivelSe(['produto:11']));
  await t.confirmar();
  assert.equal(t.confirmacoes.length, 1);
  assert.match(t.confirmacoes[0], /Kit Churrasco/);
  assert.doesNotMatch(t.confirmacoes[0], /Pimenta Calabresa/, 'o produto 11 não é dado como removido');
  assert.deepEqual(t.itensDoPedido(), [{ product_id: 11, kit_id: null, quantity: 2 }]);

  const u = montarCheckout(carrinho, disponivelSe(['kit:11']));
  await u.confirmar();
  assert.match(u.confirmacoes[0], /Pimenta Calabresa/);
  assert.doesNotMatch(u.confirmacoes[0], /Kit Churrasco/);
  assert.deepEqual(u.itensDoPedido(), [{ product_id: null, kit_id: 11, quantity: 1 }]);

  const v = montarCheckout(carrinho, () => true);
  await v.confirmar();
  assert.equal(v.confirmacoes.length, 0, 'tudo disponível: nada a confirmar');
  assert.deepEqual(v.itensDoPedido(), [{ product_id: 11, kit_id: null, quantity: 2 }, { product_id: null, kit_id: 11, quantity: 1 }]);
});

test('checkout: carrinho antigo (sem tipo) vai como produto', async () => {
  const t = montarCheckout([{ id: 11, nome: 'Pimenta antiga', valor: 10, img: '', quantidade: 3 }], () => true);
  await t.confirmar();
  assert.deepEqual(t.itensDoPedido(), [{ product_id: 11, kit_id: null, quantity: 3 }]);
});
