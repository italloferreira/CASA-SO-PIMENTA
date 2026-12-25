import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* Compra sem conta: a página do pedido (/site/pages/pedidos/detalhe/index.html?id=<id>#chave=<chave>)
   abre o pedido do visitante sem login, mandando a chave no cabeçalho X-Chave-Pedido. Sem chave e sem
   login, continua pedindo login. Roda o detalhe-pedido.js de verdade com DOM e API simulados. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const JS = readFileSync(path.join(SITE_DIR, 'assets/js/detalhe-pedido.js'), 'utf-8');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const CHAVE = 'AbC_-123'.repeat(5) + 'xyz'; // 43 caracteres

const PEDIDO = {
  id: 321, status: 'confirmed', created_at: '2026-12-10T12:00:00Z', delivery_type: 'delivery', payment_method: 'pix',
  payment_status: 'paid', subtotal: 99.9, delivery_fee: 22.5, shipping_amount: 22.5, shipping_service: 'PAC', total: 122.4,
  address: 'Rua A', number: '1', city: 'BH', state: 'MG', tracking_code: 'BR123<script>', tracking_url: 'javascript:alert(1)',
  items: [{ item_name: 'Kit de Natal', quantity: 1, unit_price: 99.9, total: 99.9 }], visitante: true
};

function montar({ search = '?id=321', hash = '', logado = false, resposta = PEDIDO, status = 200, siteSettings = undefined, caixas = null } = {}) {
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, innerHTML: '', style: {}, textContent: '', addEventListener() {} });
  const voltar = { classList: { contains: (c) => c === 'btn-voltar' }, href: '/site/pages/pedidos/index.html', innerHTML: '', setAttribute(n, v) { this[n] = v; } };
  const chamadas = [];
  let pronto = null;
  const armazenamento = logado ? { csp_admin_user: JSON.stringify({ name: 'Ana', token: 'tk' }) } : {};
  const ctx = {
    API_BASE_URL: 'http://api.teste',
    siteSettings,
    montarCaixaCriarConta: caixas ? (alvo, op) => caixas.push(['criar', op]) : undefined,
    montarCaixaJuntarPedido: caixas ? (alvo, op) => caixas.push(['juntar', op]) : undefined,
    location: { search, hash },
    localStorage: { getItem: (k) => armazenamento[k] ?? null },
    URLSearchParams,
    document: {
      getElementById: el,
      querySelectorAll: (sel) => (sel === 'a[href="/site/pages/pedidos/index.html"]' ? [voltar] : []),
      addEventListener: (t, fn) => { if (t === 'DOMContentLoaded') pronto = fn; }
    },
    fetch: (url, opcoes) => {
      chamadas.push({ url, opcoes: opcoes || {} });
      return Promise.resolve({ ok: status === 200, status, json: () => Promise.resolve(resposta) });
    },
    console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(JS, ctx);
  pronto();
  return { ctx, el, chamadas, voltar };
}

test('com a chave do link: busca o pedido de visitante sem login, com a chave no cabeçalho', async () => {
  const p = montar({ hash: '#chave=' + CHAVE });
  await tick();
  assert.equal(p.chamadas.length, 1);
  assert.equal(p.chamadas[0].url, 'http://api.teste/api/orders/acompanhar/321');
  assert.equal(p.chamadas[0].opcoes.headers['X-Chave-Pedido'], CHAVE);
  assert.ok(!p.chamadas[0].url.includes(CHAVE), 'a chave nunca vai na URL da API');
  const html = p.el('detalheConteudo').innerHTML;
  assert.match(html, /Kit de Natal/);
  assert.ok(!/btnCancelarPedido/.test(html), 'visitante não cancela online');
  assert.match(html, /Fale com a loja pelo WhatsApp/);
  assert.equal(p.voltar.href, '/site/pages/index.html', '"Voltar" leva à loja');
});

test('rastreio escapado e link de rastreio só http(s)', async () => {
  const p = montar({ hash: '#chave=' + CHAVE });
  await tick();
  const html = p.el('detalheConteudo').innerHTML;
  assert.ok(html.includes('BR123&lt;script&gt;'));
  assert.ok(!html.includes('javascript:alert'));
});

test('chave errada ou pedido inexistente: mensagem de link inválido (sem pedir login)', async () => {
  const p = montar({ hash: '#chave=' + CHAVE, status: 404, resposta: { message: 'Pedido não encontrado.' } });
  await tick();
  assert.match(p.el('detalheConteudo').innerHTML, /Este link não abre nenhum pedido/);
});

test('sem chave e sem login: pede login (e lembra do link do e-mail para quem comprou sem cadastro)', async () => {
  const p = montar();
  await tick();
  assert.equal(p.chamadas.length, 0);
  assert.match(p.el('detalheConteudo').innerHTML, /Faça login/);
  assert.match(p.el('detalheConteudo').innerHTML, /Comprou sem cadastro/);
});

test('cliente logado sem chave: continua usando /api/orders/my com o login', async () => {
  const p = montar({ logado: true, resposta: Object.assign({}, PEDIDO, { visitante: undefined }) });
  await tick();
  assert.equal(p.chamadas[0].url, 'http://api.teste/api/orders/my/321');
  assert.equal(p.chamadas[0].opcoes.headers.Authorization, 'Bearer tk');
});

test('cancelar pelo site: só pedido pendente e não pago; pago, em análise ou cartão em andamento fala com a loja', async () => {
  const base = Object.assign({}, PEDIDO, { visitante: undefined });
  const casos = [
    [{ status: 'pending', payment_status: 'pending' }, true, 'pendente e não pago'],
    [{ status: 'confirmed', payment_status: 'paid' }, false, 'pago'],
    [{ status: 'pending', payment_status: 'pending', payment_review: 'pago_em_pedido_cancelado' }, false, 'em conferência'],
    [{ status: 'pending', payment_status: 'pending', payment_method: 'cartao', payment_mp_status: 'in_process' }, false, 'cartão em análise'],
    [{ status: 'shipped', payment_status: 'paid' }, false, 'enviado']
  ];
  for (const [campos, botao, nome] of casos) {
    const p = montar({ logado: true, resposta: Object.assign({}, base, campos) });
    await tick();
    const html = p.el('detalheConteudo').innerHTML;
    assert.equal(/btnCancelarPedido/.test(html), botao, nome);
    if (!botao && campos.status !== 'shipped') assert.match(html, /Fale com a loja pelo WhatsApp/, nome);
  }
});

test('"Fale com a loja" vira link do WhatsApp com o número das configurações do site', async () => {
  const q = montar({ logado: true, resposta: Object.assign({}, PEDIDO, { visitante: undefined, status: 'confirmed', payment_status: 'paid' }), siteSettings: { contact_phone: '(31) 98314-3902' } });
  await tick();
  assert.match(q.el('detalheConteudo').innerHTML, /href="https:\/\/wa\.me\/5531983143902\?text=/);
});

test('chave com formato inválido no link é ignorada (não vai para a API)', async () => {
  const p = montar({ hash: '#chave=curta' });
  await tick();
  assert.equal(p.chamadas.length, 0);
  assert.match(p.el('detalheConteudo').innerHTML, /Faça login/);
});

test('pedido feito sem conta: sem login oferece "Crie sua conta"; logado oferece juntar; já na conta, nada', async () => {
  const comEmail = Object.assign({}, PEDIDO, { email_mascarado: 'an***@teste.com', na_conta: false });
  const a = [];
  montar({ hash: '#chave=' + CHAVE, resposta: comEmail, caixas: a });
  await tick();
  assert.equal(a.length, 1);
  assert.equal(a[0][0], 'criar');
  assert.deepEqual(JSON.parse(JSON.stringify(a[0][1])), { pedidoId: 321, chave: CHAVE, email: 'an***@teste.com' });

  const b = [];
  montar({ hash: '#chave=' + CHAVE, resposta: comEmail, logado: true, caixas: b });
  await tick();
  assert.equal(b.length, 1);
  assert.equal(b[0][0], 'juntar');

  const c = [];
  montar({ hash: '#chave=' + CHAVE, resposta: Object.assign({}, comEmail, { na_conta: true }), caixas: c });
  await tick();
  assert.equal(c.length, 0, 'pedido já numa conta: nada a oferecer');

  const d = [];
  montar({ logado: true, resposta: Object.assign({}, PEDIDO, { visitante: undefined }), caixas: d });
  await tick();
  assert.equal(d.length, 0, 'pedido de conta (sem chave): nada a oferecer');
});

test('login: depois de entrar, volta para a página do pedido só nesse formato (sem redirecionamento aberto)', () => {
  const fonte = readFileSync(path.join(SITE_DIR, 'assets/js/login.js'), 'utf-8');
  const m = /redirect && (\/\^pedidos.*?\$\/)\.test\(redirect\)/.exec(fonte);
  assert.ok(m, 'login.js tem a regra de volta para o pedido');
  const regra = eval(m[1]);
  assert.ok(regra.test('pedidos/detalhe/index.html?id=321'));
  assert.ok(regra.test('pedidos/detalhe/index.html?id=321#chave=' + CHAVE));
  for (const ruim of ['https://evil.com', '//evil.com', 'pedidos/detalhe/index.html?id=1&x=//evil.com', '../admin/index.html', 'pedidos/detalhe/index.html?id=1#chave=curta']) {
    assert.equal(regra.test(ruim), false, ruim);
  }
});
