import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

/* Ambientes (config.js): produção, local e teste (preview da Vercel e qualquer outro endereço).
   - produção: nada muda (mesma API, nenhum fetch trocado, nenhuma faixa);
   - teste sem API de teste: lê da produção, mas nada que não seja GET/HEAD sai para ela;
   - teste com API de teste: usa a API de teste;
   - pixels (rastreamento.js) só na produção.
   Tudo roda num contexto vm com fetch, XMLHttpRequest, sendBeacon e DOM falsos (sem rede). */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const CONFIG_JS = ler('assets/js/config.js');
const RASTREAMENTO_JS = ler('assets/js/rastreamento.js');

const API_PRODUCAO = 'https://casa-so-pimenta-api.onrender.com';
const PREVIEW = 'casa-so-pimenta-git-teste-loja.vercel.app';

function domFalso() {
  const criados = [];
  const ouvintes = [];
  const body = {
    filhos: [],
    atributos: {},
    appendChild(no) { this.filhos.push(no); return no; },
    setAttribute(k, v) { this.atributos[k] = v; }
  };
  const head = { filhos: [], appendChild(no) { this.filhos.push(no); return no; } };
  return {
    criados,
    ouvintes,
    readyState: 'complete',
    body,
    head,
    documentElement: { style: { setProperty() {} } },
    createElement(tag) {
      const no = { tagName: tag.toUpperCase(), style: {}, atributos: {}, setAttribute(k, v) { this.atributos[k] = v; }, addEventListener() {} };
      criados.push(no);
      return no;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener(tipo, fn, captura) { ouvintes.push({ tipo, fn, captura }); }
  };
}

class XhrFalso {
  constructor() { this.eventos = []; XhrFalso.criados.push(this); }
  open(metodo, url) { this.metodo = metodo; this.url = url; }
  send(corpo) { XhrFalso.enviados.push({ metodo: this.metodo, url: this.url, corpo }); }
  dispatchEvent(ev) {
    this.eventos.push(ev.type);
    if (typeof this['on' + ev.type] === 'function') this['on' + ev.type](ev);
    return true;
  }
}

const LINHA_API_TESTE = /var API_TESTE_URL = '[^']*';/;

/* Roda o config.js como no navegador, num endereço (host) qualquer */
function carregar(host, { apiTeste = '', protocolo = 'https:', semConfig = false } = {}) {
  // cada teste escolhe o cenário (com ou sem API de teste), seja qual for o valor gravado no config.js
  assert.match(CONFIG_JS, LINHA_API_TESTE, 'config.js deve ter a linha var API_TESTE_URL = \'...\';');
  const codigo = CONFIG_JS.replace(LINHA_API_TESTE, "var API_TESTE_URL = '" + apiTeste + "';");
  const origem = protocolo + '//' + host;
  const chamadasFetch = [];
  const beacons = [];
  const avisos = [];
  XhrFalso.criados = [];
  XhrFalso.enviados = [];
  const fetchOriginal = function (entrada, opcoes) {
    chamadasFetch.push({ entrada, opcoes });
    return Promise.resolve({ ok: true, status: 200 });
  };
  const sendBeaconOriginal = function (url, dados) { beacons.push({ url, dados }); return true; };
  const xhrOpen = XhrFalso.prototype.open;
  const xhrSend = XhrFalso.prototype.send;
  // cada contexto ganha uma classe própria, para o config.js não trocar o protótipo dos outros testes
  class Xhr extends XhrFalso {}
  Xhr.prototype.open = xhrOpen;
  Xhr.prototype.send = xhrSend;
  const document = domFalso();
  const timers = [];
  const ctx = {
    location: { hostname: host, origin: origem, href: origem + '/site/pages/index.html', pathname: '/site/pages/index.html' },
    fetch: fetchOriginal,
    XMLHttpRequest: Xhr,
    navigator: { sendBeacon: sendBeaconOriginal },
    document,
    console: { warn: (...a) => avisos.push(a.join(' ')), log() {}, error() {} },
    URL,
    Promise,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout() {},
    ProgressEvent: class { constructor(tipo) { this.type = tipo; } },
    Event: class { constructor(tipo) { this.type = tipo; } }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (!semConfig) vm.runInContext(codigo, ctx);
  // efeitos do bloco "API dormindo" do config.js (pedido que acorda a API, preconnect e o ouvinte do
  // botão "Tentar de novo") são conferidos em verify-api-acordando.test.js; aqui ficam de fora para
  // este arquivo olhar só o bloco de ambientes
  for (let i = chamadasFetch.length - 1; i >= 0; i--) {
    if (/\/api\/health$/.test(String(chamadasFetch[i].entrada))) chamadasFetch.splice(i, 1);
  }
  for (let i = document.ouvintes.length - 1; i >= 0; i--) {
    if (document.ouvintes[i].tipo === 'click') document.ouvintes.splice(i, 1);
  }
  for (let i = document.criados.length - 1; i >= 0; i--) {
    if (document.criados[i].tagName === 'LINK' && document.criados[i].rel === 'preconnect') document.criados.splice(i, 1);
  }
  document.head.filhos = document.head.filhos.filter((n) => !(n.tagName === 'LINK' && n.rel === 'preconnect'));
  const rodarTimers = () => { while (timers.length) timers.shift()(); };
  return { ctx, document, chamadasFetch, beacons, avisos, fetchOriginal, sendBeaconOriginal, Xhr, xhrOpen, xhrSend, rodarTimers };
}

const faixa = (document) => document.body.filhos.find((n) => n.id === 'faixaAmbienteTeste');

/* ── Detecção do ambiente ── */

test('ambiente pelo host: produção, local e teste (qualquer outro endereço)', () => {
  const casos = {
    'www.casasopimenta.com.br': 'producao',
    'casasopimenta.com.br': 'producao',
    'WWW.CasaSoPimenta.com.br': 'producao',
    'www.casasopimenta.com.br.': 'producao',
    localhost: 'local',
    '127.0.0.1': 'local',
    'abc123.lhr.life': 'local',
    [PREVIEW]: 'teste',
    'casa-so-pimenta.vercel.app': 'teste',
    'loja.casasopimenta.com.br': 'teste',
    'casasopimenta.com.br.exemplo.com': 'teste',
    'falsacasasopimenta.com.br': 'teste',
    '192.168.0.10': 'teste',
    '': 'teste'
  };
  for (const [host, esperado] of Object.entries(casos)) {
    assert.equal(carregar(host).ctx.AMBIENTE, esperado, 'host "' + host + '"');
  }
});

test('API por ambiente: produção e local iguais a antes; teste usa a API de teste quando existe', () => {
  assert.equal(carregar('www.casasopimenta.com.br').ctx.API_BASE_URL, API_PRODUCAO);
  assert.equal(carregar('casasopimenta.com.br').ctx.API_BASE_URL, API_PRODUCAO);
  assert.equal(carregar('localhost', { protocolo: 'http:' }).ctx.API_BASE_URL, 'http://localhost:3333');
  assert.equal(carregar('127.0.0.1', { protocolo: 'http:' }).ctx.API_BASE_URL, 'http://localhost:3333');
  assert.equal(carregar('abc123.lhr.life').ctx.API_BASE_URL, 'https://abc123.lhr.life');
  // preview sem API de teste: lê da produção
  assert.equal(carregar(PREVIEW).ctx.API_BASE_URL, API_PRODUCAO);
  // preview com API de teste (a barra do fim sai)
  const apiTeste = 'https://casa-so-pimenta-api-teste.onrender.com';
  assert.equal(carregar(PREVIEW, { apiTeste: apiTeste + '/' }).ctx.API_BASE_URL, apiTeste);
  // a API de teste nunca vale na produção nem no local
  assert.equal(carregar('www.casasopimenta.com.br', { apiTeste }).ctx.API_BASE_URL, API_PRODUCAO);
  assert.equal(carregar('localhost', { apiTeste, protocolo: 'http:' }).ctx.API_BASE_URL, 'http://localhost:3333');
});

test('config.js: a API de teste gravada é vazia ou uma URL https sem barra no fim, e nunca a de produção', () => {
  const valor = CONFIG_JS.match(LINHA_API_TESTE)[0].match(/'([^']*)'/)[1];
  if (valor === '') return;
  assert.match(valor, /^https:\/\/[a-z0-9.-]+$/i, valor);
  assert.notEqual(valor, 'https://casa-so-pimenta-api.onrender.com', 'a API de teste não pode ser a de produção');
});

test('o config.js gravado: preview usa a API de teste configurada; produção continua na API de produção', () => {
  const valor = CONFIG_JS.match(LINHA_API_TESTE)[0].match(/'([^']*)'/)[1];
  // carrega o arquivo exatamente como está gravado (sem trocar a linha)
  const preview = carregar(PREVIEW, { apiTeste: valor });
  const prod = carregar('www.casasopimenta.com.br', { apiTeste: valor });
  assert.equal(preview.ctx.API_BASE_URL, valor || 'https://casa-so-pimenta-api.onrender.com');
  assert.equal(prod.ctx.API_BASE_URL, 'https://casa-so-pimenta-api.onrender.com');
});

/* ── Produção e local: nada muda ── */

for (const [host, opcoes] of [['www.casasopimenta.com.br', {}], ['casasopimenta.com.br', {}],
  ['www.casasopimenta.com.br', { apiTeste: 'https://api-teste.exemplo.com' }], ['localhost', { protocolo: 'http:' }]]) {
  test('produção/local inalterados (' + host + (opcoes.apiTeste ? ', com API de teste preenchida' : '') + ')', async () => {
    const p = carregar(host, opcoes);
    assert.equal(p.ctx.fetch, p.fetchOriginal, 'fetch não pode ser trocado');
    assert.equal(p.ctx.navigator.sendBeacon, p.sendBeaconOriginal, 'sendBeacon não pode ser trocado');
    assert.equal(p.Xhr.prototype.open, p.xhrOpen, 'XMLHttpRequest.open não pode ser trocado');
    assert.equal(p.Xhr.prototype.send, p.xhrSend, 'XMLHttpRequest.send não pode ser trocado');
    assert.equal(p.document.body.filhos.length, 0, 'sem faixa');
    assert.equal(p.document.ouvintes.length, 0, 'sem ouvinte de submit');
    assert.equal(p.document.criados.length, 0);
    // um POST de pedido sai normalmente
    await p.ctx.fetch(p.ctx.API_BASE_URL + '/api/orders', { method: 'POST', body: '{}' });
    assert.equal(p.chamadasFetch.length, 1);
  });
}

/* ── Teste (preview) sem API de teste: só leitura ── */

test('preview sem API de teste: faixa "Ambiente de teste — compras e alterações desativadas"', () => {
  const p = carregar(PREVIEW);
  const f = faixa(p.document);
  assert.ok(f, 'faixa no topo');
  assert.equal(f.textContent, 'Ambiente de teste — compras e alterações desativadas');
  assert.equal(f.atributos.role, 'status');
  assert.ok(/position:fixed/.test(f.style.cssText) && /top:0/.test(f.style.cssText), 'presa no topo');
  assert.ok(/pointer-events:none/.test(f.style.cssText), 'não atrapalha cliques');
});

test('preview sem API de teste: GET e HEAD para a produção passam (catálogo)', async () => {
  const p = carregar(PREVIEW);
  await p.ctx.fetch(API_PRODUCAO + '/api/products?category=molhos');
  await p.ctx.fetch(API_PRODUCAO + '/api/kits', { method: 'GET' });
  await p.ctx.fetch(API_PRODUCAO + '/api/settings', { method: 'head' });
  await p.ctx.fetch(new URL(API_PRODUCAO + '/api/banners'));
  assert.equal(p.chamadasFetch.length, 4);
  assert.equal(p.chamadasFetch[0].entrada, API_PRODUCAO + '/api/products?category=molhos', 'argumentos repassados sem mudança');
});

test('preview sem API de teste: POST, PUT, PATCH e DELETE para a produção são bloqueados com mensagem clara', async () => {
  const p = carregar(PREVIEW);
  const pedidos = [
    [API_PRODUCAO + '/api/orders', { method: 'POST', body: '{}' }],
    [API_PRODUCAO + '/api/payments/process-pix', { method: 'post' }],
    [API_PRODUCAO + '/api/payments/process-card', { method: 'POST' }],
    [API_PRODUCAO + '/api/auth/login', { method: 'POST' }],
    [API_PRODUCAO + '/api/auth/google', { method: 'POST' }],
    [API_PRODUCAO + '/api/coupons/validate', { method: 'POST' }],
    [API_PRODUCAO + '/api/coupons/3', { method: 'PUT' }],
    [API_PRODUCAO + '/api/cart', { method: 'DELETE' }],
    [API_PRODUCAO + '/api/products/9', { method: 'PATCH' }],
    [API_PRODUCAO + '/api/uploads', { method: 'POST' }],
    ['http://casa-so-pimenta-api.onrender.com/api/orders', { method: 'POST' }], // http também
    ['https://CASA-SO-PIMENTA-API.onrender.com/api/orders', { method: 'POST' }],
    ['//casa-so-pimenta-api.onrender.com/api/orders', { method: 'POST' }]
  ];
  for (const [url, opcoes] of pedidos) {
    await assert.rejects(p.ctx.fetch(url, opcoes), /Ambiente de teste: compras e alterações estão desativadas/, url);
  }
  // objeto Request (método dentro dele) e URL
  await assert.rejects(p.ctx.fetch({ url: API_PRODUCAO + '/api/orders', method: 'POST' }), /Ambiente de teste/);
  await assert.rejects(p.ctx.fetch(new URL(API_PRODUCAO + '/api/orders'), { method: 'POST' }), /Ambiente de teste/);
  assert.equal(p.chamadasFetch.length, 0, 'nenhuma escrita chegou ao fetch de verdade');
  assert.ok(p.avisos.some((a) => a.includes('[ambiente de teste] bloqueado: POST ' + API_PRODUCAO + '/api/orders')));
  assert.ok(!p.avisos.some((a) => a.includes('category=')), 'o aviso não mostra a consulta (?...)');
  assert.ok(faixa(p.document).textContent.startsWith('Ação bloqueada'), 'a faixa avisa o bloqueio na hora');
  p.rodarTimers();
  assert.equal(faixa(p.document).textContent, 'Ambiente de teste — compras e alterações desativadas', 'e depois volta ao normal');
});

test('preview sem API de teste: escrever em outros sites continua (CEP, Mercado Pago) e o próprio site também', async () => {
  const p = carregar(PREVIEW);
  await p.ctx.fetch('https://viacep.com.br/ws/30190922/json/');
  await p.ctx.fetch('https://api.mercadopago.com/v1/card_tokens', { method: 'POST' });
  await p.ctx.fetch('/site/pages/index.html', { method: 'POST' });
  await p.ctx.fetch('https://casa-so-pimenta-api.onrender.com.exemplo.com/x', { method: 'POST' });
  assert.equal(p.chamadasFetch.length, 4);
});

test('preview sem API de teste: XMLHttpRequest para a produção — GET passa, POST não sai e dispara "error"', () => {
  const p = carregar(PREVIEW);
  const get = new p.ctx.XMLHttpRequest();
  get.open('GET', API_PRODUCAO + '/api/products');
  get.send();
  const post = new p.ctx.XMLHttpRequest();
  let erro = 0;
  post.onerror = () => { erro++; };
  post.open('POST', API_PRODUCAO + '/api/orders');
  post.send('{}');
  p.rodarTimers();
  assert.deepEqual(XhrFalso.enviados.map((e) => e.metodo + ' ' + e.url), ['GET ' + API_PRODUCAO + '/api/products']);
  assert.equal(erro, 1, 'quem usa XHR recebe o erro de falha de rede');
  assert.deepEqual(post.eventos, ['error', 'loadend']);
});

test('preview sem API de teste: sendBeacon e formulário para a produção bloqueados', () => {
  const p = carregar(PREVIEW);
  assert.equal(p.ctx.navigator.sendBeacon(API_PRODUCAO + '/api/qualquer', 'x'), false);
  assert.equal(p.ctx.navigator.sendBeacon('https://www.facebook.com/tr/', 'x'), true);
  assert.deepEqual(p.beacons.map((b) => b.url), ['https://www.facebook.com/tr/']);

  const submit = p.document.ouvintes.find((o) => o.tipo === 'submit');
  assert.ok(submit && submit.captura, 'ouvinte de submit na fase de captura');
  let cancelado = false;
  submit.fn({ target: { action: API_PRODUCAO + '/api/orders', method: 'post' }, preventDefault() { cancelado = true; } });
  assert.ok(cancelado, 'formulário com action para a API de produção não é enviado');
  cancelado = false;
  submit.fn({ target: { action: 'https://' + PREVIEW + '/site/pages/login/index.html', method: 'get' }, preventDefault() { cancelado = true; } });
  assert.ok(!cancelado);
});

/* ── Teste (preview) com API de teste ── */

test('preview com API de teste: escreve nela à vontade e a faixa avisa que é teste', async () => {
  const apiTeste = 'https://casa-so-pimenta-api-teste.onrender.com';
  const p = carregar(PREVIEW, { apiTeste });
  assert.equal(p.ctx.fetch, p.fetchOriginal, 'com API de teste não há bloqueio');
  await p.ctx.fetch(p.ctx.API_BASE_URL + '/api/orders', { method: 'POST', body: '{}' });
  assert.equal(p.chamadasFetch[0].entrada, apiTeste + '/api/orders');
  assert.equal(faixa(p.document).textContent, 'Ambiente de teste — usando a API de teste');
});

/* ── Pixels só na produção ── */

function rodarRastreamento(host, { comConfig = true, ambiente } = {}) {
  const p = carregar(host, { semConfig: !comConfig });
  if (ambiente) p.ctx.AMBIENTE = ambiente;
  p.ctx.addEventListener = () => {};
  p.ctx.localStorage = {
    dados: { csp_consentimento_cookies_v1: JSON.stringify({ escolha: 'aceito' }) },
    getItem(k) { return k in this.dados ? this.dados[k] : null; },
    setItem(k, v) { this.dados[k] = String(v); },
    removeItem(k) { delete this.dados[k]; }
  };
  p.ctx.Date = Date;
  p.ctx.Math = Math;
  p.ctx.JSON = JSON;
  if (!comConfig) p.ctx.RASTREAMENTO = { metaPixelId: '165650165331755', googleTagIds: ['G-RS6PFGM837'], clarityProjectId: 'zntcluwlug' };
  const criadosAntes = p.document.criados.length; // a faixa do ambiente de teste vem do config.js
  vm.runInContext(RASTREAMENTO_JS, p.ctx);
  p.ctx.rastrear('view_item', { itens: [{ id: 7, nome: 'Molho', preco: 19.9, quantidade: 1 }] });
  p.ctx.rastrear('purchase', { pedidoId: '77', itens: [{ id: 7, nome: 'Molho', preco: 19.9, quantidade: 1 }] });
  const scripts = p.document.head.filhos.filter((n) => n.tagName === 'SCRIPT').map((n) => n.src);
  return { ...p, scripts, criadosPeloRastreamento: p.document.criados.length - criadosAntes };
}

test('pixels: na produção carregam (consentimento aceito) e recebem os eventos', () => {
  const r = rodarRastreamento('www.casasopimenta.com.br');
  assert.equal(r.scripts.length, 3, 'Meta, Google e Clarity: ' + r.scripts);
  assert.ok(r.scripts.some((s) => s.includes('connect.facebook.net')));
  assert.ok(r.scripts.some((s) => s.includes('googletagmanager.com')));
  assert.ok(r.scripts.some((s) => s.includes('clarity.ms')));
  const eventosMeta = r.ctx.fbq.queue.map((a) => Array.from(a)[1]);
  assert.ok(eventosMeta.includes('PageView') && eventosMeta.includes('ViewContent') && eventosMeta.includes('Purchase'));
});

for (const [host, opcoes, nome] of [
  [PREVIEW, {}, 'preview da Vercel'],
  ['localhost', {}, 'localhost'],
  ['127.0.0.1', {}, '127.0.0.1'],
  ['abc.lhr.life', {}, 'túnel lhr.life'],
  ['192.168.0.10', {}, 'IP da rede'],
  [PREVIEW, { comConfig: false }, 'preview, sem config.js (decide pelo host)'],
  ['www.casasopimenta.com.br', { ambiente: 'teste' }, 'window.AMBIENTE manda']
]) {
  test('pixels: fora da produção nada carrega e nenhum evento sai (' + nome + ')', () => {
    const r = rodarRastreamento(host, opcoes);
    assert.deepEqual(r.scripts, [], 'nenhum script de rastreador');
    assert.equal(r.criadosPeloRastreamento, 0, 'nem aviso de cookies, nem CSS, nem script');
    assert.equal(typeof r.ctx.fbq, 'undefined');
    assert.equal(typeof r.ctx.gtag, 'undefined');
    assert.equal(typeof r.ctx.clarity, 'undefined');
    assert.equal(r.ctx.dataLayer, undefined);
    assert.equal(typeof r.ctx.rastrear, 'function', 'window.rastrear existe e não dá erro');
    assert.ok(!r.ctx.localStorage.dados.csp_rastreamento_pedidos_v1, 'purchase não foi marcado como enviado');
  });
}

test('pixels: sem config.js, a produção continua decidindo pelo host', () => {
  const r = rodarRastreamento('www.casasopimenta.com.br', { comConfig: false });
  assert.equal(r.scripts.length, 3);
});
