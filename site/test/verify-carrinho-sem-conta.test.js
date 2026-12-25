import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* Compra sem conta no carrinho: a gaveta abre sem login (total e frete antes de qualquer cadastro),
   "Finalizar pedido" vai direto ao checkout e o frete é calculado pelo CEP, sem login.
   Roda o carrinho.js de verdade com DOM e API simulados. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const CARRINHO_JS = readFileSync(path.join(SITE_DIR, 'assets/js/carrinho.js'), 'utf-8');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

const KIT = { id: '3', nome: 'Kit de Natal', valor: '99.90', img: '/k3.png', tipo: 'kit', quantidade: 1 };
const MOLHO = { id: '7', nome: 'Molho', valor: '20', img: '/p7.png', tipo: 'produto', quantidade: 2 };
const FRETE_OK = { success: true, services: [
  { service: 'PAC', name: 'PAC', price: 22.5, delivery_time: 7 },
  { service: 'SEDEX', name: 'SEDEX', price: 41.9, delivery_time: 2 }
] };

function el(id) {
  const ouvintes = {};
  return {
    id, innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, disabled: false, filhos: [],
    classList: { add() {}, remove() {} },
    setAttribute() {},
    addEventListener(t, fn) { (ouvintes[t] = ouvintes[t] || []).push(fn); },
    disparar(t, ev = {}) { (ouvintes[t] || []).forEach((fn) => fn(Object.assign({ preventDefault() {} }, ev))); },
    contains: () => true,
    insertBefore(no) { this.filhos.unshift(no); this.inserido = true; },
    appendChild(no) { this.filhos.push(no); }
  };
}

function montar({ carrinho = [KIT, MOLHO], logado = false, cepSalvo = null, frete = FRETE_OK, statusFrete = 200, disponibilidade = null } = {}) {
  const armazenamento = new Map([['carrinho', JSON.stringify(carrinho)]]);
  if (logado) armazenamento.set('csp_admin_user', JSON.stringify({ name: 'Ana', token: 'tk' }));
  if (cepSalvo) armazenamento.set('csp_cep', cepSalvo);
  const fixos = { abrirCarrinho: el('abrirCarrinho'), campoCarrinho: el('campoCarrinho'), carrinhoOverlay: el('carrinhoOverlay'),
    produtoCarrinho: el('produtoCarrinho'), totalCarrinho: el('totalCarrinho'), carrinhoRodape: el('carrinhoRodape'), badgeCarrinho: el('badgeCarrinho') };
  const doFrete = { cepCarrinho: el('cepCarrinho'), btnCalcularFreteCarrinho: el('btnCalcularFreteCarrinho'), freteCarrinhoResultado: el('freteCarrinhoResultado') };
  const chamadas = [];
  let timer = null;
  const ctx = {
    API_BASE_URL: 'http://api.teste',
    localStorage: { getItem: (k) => (armazenamento.has(k) ? armazenamento.get(k) : null), setItem: (k, v) => armazenamento.set(k, String(v)), removeItem: (k) => armazenamento.delete(k) },
    location: { href: '/site/pages/index.html' },
    document: {
      body: { style: {} },
      head: { appendChild() {} },
      createElement: () => el('novo'),
      getElementById: (id) => {
        if (fixos[id]) return fixos[id];
        if (id === 'freteCarrinho') return fixos.carrinhoRodape.inserido ? el('freteCarrinho') : null;
        if (doFrete[id]) return fixos.carrinhoRodape.inserido ? doFrete[id] : null;
        if (id === 'estilo-frete-carrinho') return null;
        return null;
      },
      querySelector: () => null,
      addEventListener() {}
    },
    alert() {}, confirm: () => true,
    setTimeout: (fn) => { timer = fn; return 1; },
    clearTimeout() { timer = null; },
    fetch: (url, opcoes) => {
      chamadas.push({ url, opcoes: opcoes || {}, corpo: opcoes && opcoes.body ? JSON.parse(opcoes.body) : null });
      if (url.includes('calculate-shipping')) {
        return Promise.resolve({ ok: statusFrete === 200, status: statusFrete, json: () => Promise.resolve(frete) });
      }
      // disponibilidade: tudo disponível (ou a do teste)
      const d = disponibilidade || { produto: { 7: { stock: true, is_active: 1 } }, kit: { 3: { stock: true, is_active: 1 } } };
      return Promise.resolve({ ok: true, json: () => Promise.resolve(url.includes('/api/kits/status') ? d.kit : d.produto) });
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CARRINHO_JS, ctx);
  return {
    ctx, fixos, doFrete, chamadas, armazenamento,
    abrir() { fixos.abrirCarrinho.disparar('click'); },
    frete: () => chamadas.filter((c) => c.url.includes('calculate-shipping')),
    rodarTimer() { const fn = timer; timer = null; if (fn) fn(); }
  };
}

test('carrinho sem login: abre com os itens e o total (sem "Faça login") e monta o cálculo de frete', () => {
  const c = montar();
  c.abrir();
  assert.ok(!/Faça login/.test(c.fixos.produtoCarrinho.innerHTML), 'sem aviso de login');
  assert.match(c.fixos.produtoCarrinho.innerHTML, /Kit de Natal/);
  assert.match(c.fixos.produtoCarrinho.innerHTML, /Molho/);
  assert.equal(c.fixos.totalCarrinho.textContent, 'R$ 139,90');
  assert.notEqual(c.fixos.carrinhoRodape.style.display, 'none');
  assert.ok(c.fixos.carrinhoRodape.inserido, 'bloco "Calcular frete" no rodapé');
  assert.match(c.fixos.carrinhoRodape.filhos[0].innerHTML, /Calcular frete/);
});

test('"Finalizar pedido" sem login vai direto ao checkout (compra sem conta)', () => {
  const c = montar();
  c.ctx.document.getElementById('x'); // nada
  // finalizarPedido é ligado ao botão no DOMContentLoaded; chamamos a função global do arquivo
  vm.runInContext('finalizarPedido()', c.ctx);
  assert.equal(c.ctx.location.href, '/site/pages/checkout/index.html');
});

test('frete no carrinho: CEP válido consulta a API sem login, mostra PAC/SEDEX e o total com o mais barato', async () => {
  const c = montar();
  c.abrir();
  c.doFrete.cepCarrinho.value = '30190-922';
  c.doFrete.btnCalcularFreteCarrinho.disparar('click');
  await tick();
  const [chamada] = c.frete();
  assert.ok(chamada, 'chamou o cálculo de frete');
  assert.equal(chamada.opcoes.method, 'POST');
  assert.equal(chamada.opcoes.headers.Authorization, undefined, 'sem login');
  assert.deepEqual(JSON.parse(JSON.stringify(chamada.corpo)), {
    cep: '30190922',
    cart: [{ product_id: null, kit_id: 3, quantity: 1 }, { product_id: 7, kit_id: null, quantity: 2 }]
  });
  const html = c.doFrete.freteCarrinhoResultado.innerHTML;
  assert.match(html, /PAC/);
  assert.match(html, /R\$ 22,50/);
  assert.match(html, /SEDEX/);
  assert.match(html, /até 7 dias úteis/);
  assert.match(html, /Total com PAC:<\/span><span>R\$ 162,40/);
  assert.match(html, /Retirada na loja: grátis/);
  assert.equal(c.armazenamento.get('csp_cep'), '30190922', 'CEP guardado para o checkout');
});

test('frete no carrinho: CEP incompleto não consulta; erro da API aparece com a opção de retirada', async () => {
  const c = montar();
  c.abrir();
  c.doFrete.cepCarrinho.value = '3019';
  c.doFrete.btnCalcularFreteCarrinho.disparar('click');
  assert.equal(c.frete().length, 0);
  assert.match(c.doFrete.freteCarrinhoResultado.innerHTML, /8 números do CEP/);

  const e = montar({ frete: { message: 'CEP de destino não atendido pelos Correios.' }, statusFrete: 400 });
  e.abrir();
  e.doFrete.cepCarrinho.value = '69900-000';
  e.doFrete.btnCalcularFreteCarrinho.disparar('click');
  await tick();
  assert.match(e.doFrete.freteCarrinhoResultado.innerHTML, /não atendido pelos Correios/);
  assert.match(e.doFrete.freteCarrinhoResultado.innerHTML, /Retirada na loja/);
});

test('frete no carrinho: CEP já guardado vem preenchido e calcula ao abrir; mudar o carrinho calcula de novo', async () => {
  const c = montar({ cepSalvo: '30190922' });
  c.abrir();
  assert.equal(c.doFrete.cepCarrinho.value, '30190-922');
  await tick();
  assert.equal(c.frete().length, 1);
  c.ctx.aumentarQuantidade('3', 'kit');
  c.rodarTimer();
  await tick();
  assert.equal(c.frete().length, 2, 'peso mudou: nova cotação');
  assert.deepEqual(JSON.parse(JSON.stringify(c.frete()[1].corpo.cart[0])), { product_id: null, kit_id: 3, quantity: 2 });
});

test('preço mudou desde que foi para o carrinho: o carrinho passa a mostrar o preço atual e avisa', async () => {
  const c = montar({ disponibilidade: {
    produto: { 7: { stock: true, is_active: 1, preco: 20 } },
    kit: { 3: { stock: true, is_active: 1, preco: 109.9 } }
  } });
  let chamou = false;
  c.ctx.carregarDisponibilidade(() => { chamou = true; });
  await tick();
  assert.ok(chamou);
  const carrinho = JSON.parse(c.armazenamento.get('carrinho'));
  assert.equal(carrinho.find((i) => i.id === '3').valor, '109.90', 'kit com o preço atual');
  assert.equal(carrinho.find((i) => i.id === '7').valor, '20', 'preço igual: não mexe');
  c.ctx.renderizarCarrinho();
  assert.match(c.fixos.produtoCarrinho.innerHTML, /O preço de <strong>Kit de Natal<\/strong> mudou de R\$ 99,90 para R\$ 109,90/);
  assert.equal(c.fixos.totalCarrinho.textContent, 'R$ 149,90');
});

test('servidor antigo (sem preço na conferência): o carrinho não mexe nos valores', async () => {
  const c = montar();
  c.ctx.carregarDisponibilidade(() => {});
  await tick();
  assert.equal(JSON.parse(c.armazenamento.get('carrinho')).find((i) => i.id === '3').valor, '99.90');
  c.ctx.renderizarCarrinho();
  assert.ok(!/aviso-preco-atualizado/.test(c.fixos.produtoCarrinho.innerHTML));
});
