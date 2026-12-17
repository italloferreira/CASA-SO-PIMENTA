import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { instalarLinksEFotos } from './helpers/config-links.js';

/* API dormindo (Render grátis): o bloco "API dormindo" do config.js (acordar a API ao abrir a página,
   novas tentativas nas leituras do catálogo, aviso "Carregando a loja..." e botão "Tentar de novo") e
   a home mostrando o último catálogo visto enquanto busca o novo. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const CONFIG_JS = ler('assets/js/config.js');
const PRODUCAO = 'https://casa-so-pimenta-api.onrender.com';
const microtarefas = () => new Promise((r) => setImmediate(r));

/* ---------------------------------------------------------------- ambiente falso */

function domFalso() {
  const ouvintes = [];
  const no = (tag) => ({
    tagName: tag.toUpperCase(), atributos: {}, filhos: [], parentNode: null, className: '', innerHTML: '', style: {}, addEventListener() {},
    setAttribute(k, v) { this.atributos[k] = v; },
    appendChild(f) { f.parentNode = this; this.filhos.push(f); return f; },
    removeChild(f) { this.filhos = this.filhos.filter((x) => x !== f); f.parentNode = null; return f; }
  });
  const head = no('head');
  const body = no('body');
  return {
    ouvintes, head, body, readyState: 'complete',
    documentElement: { style: { setProperty() {} } },
    createElement: no,
    getElementById: (id) => head.filhos.find((n) => n.id === id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(tipo, fn) { ouvintes.push({ tipo, fn }); }
  };
}

/* Roda o config.js inteiro num host. fetchFalso(url, opcoes) decide cada resposta; relógio e timers
   são controlados pelo teste (avancar(ms) roda os timers vencidos). */
function carregarConfig({ host = 'www.casasopimenta.com.br', fetchFalso, sessao = {} } = {}) {
  const chamadas = [];
  let agora = 1_000_000;
  let timers = [];
  const document = domFalso();
  const recargas = [];
  const sessionStorage = {
    m: new Map(Object.entries(sessao)),
    getItem(k) { return this.m.has(k) ? this.m.get(k) : null; },
    setItem(k, v) { this.m.set(k, String(v)); }
  };
  const ctx = {
    location: { hostname: host, origin: 'https://' + host, pathname: '/', search: '', hash: '', reload: () => recargas.push(1) },
    navigator: { sendBeacon: () => true },
    XMLHttpRequest: class { open() {} send() {} },
    document,
    sessionStorage,
    console: { warn() {}, log() {}, error() {} },
    URL,
    Promise,
    Date: { now: () => agora },
    setTimeout: (fn, ms) => { timers.push({ fn, quando: agora + (ms || 0) }); return timers.length; },
    clearTimeout() {},
    fetch: (url, opcoes) => {
      chamadas.push({ url: String(url), opcoes: opcoes || {} });
      return fetchFalso ? fetchFalso(String(url), opcoes || {}) : Promise.resolve({ ok: true, status: 200 });
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CONFIG_JS, ctx);
  async function avancar(ms) {
    agora += ms;
    for (;;) {
      await microtarefas();
      const vencidos = timers.filter((t) => t.quando <= agora);
      if (!vencidos.length) break;
      timers = timers.filter((t) => t.quando > agora);
      for (const t of vencidos) t.fn();
    }
    await microtarefas();
  }
  const aviso = () => document.body.filhos.find((n) => n.className === 'aviso-api-acordando') || null;
  return { ctx, document, chamadas, avancar, aviso, recargas, sessionStorage };
}

const ok = (dados = {}) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(dados) });
const status = (s) => Promise.resolve({ ok: s >= 200 && s < 300, status: s, json: () => Promise.resolve({}) });

/* ---------------------------------------------------------------- acordar a API */

test('ao abrir a página, um pedido leve acorda a API de produção (no-cors, sem cookies)', () => {
  const c = carregarConfig();
  const ping = c.chamadas.filter((x) => x.url === PRODUCAO + '/api/health');
  assert.equal(ping.length, 1);
  assert.equal(ping[0].opcoes.mode, 'no-cors');
  assert.equal(ping[0].opcoes.credentials, 'omit');
  assert.equal(ping[0].opcoes.cache, 'no-store');
  const pre = c.document.head.filhos.find((n) => n.tagName === 'LINK' && n.rel === 'preconnect');
  assert.ok(pre && pre.href === PRODUCAO, 'preconnect para a API');
});

test('acordar a API: no máximo um pedido a cada 4 minutos por aba', () => {
  const recente = carregarConfig({ sessao: { csp_api_acordada: String(1_000_000 - 60_000) } });
  assert.equal(recente.chamadas.filter((x) => /\/api\/health$/.test(x.url)).length, 0, 'acordou há 1 minuto: não repete');
  const antigo = carregarConfig({ sessao: { csp_api_acordada: String(1_000_000 - 5 * 60_000) } });
  assert.equal(antigo.chamadas.filter((x) => /\/api\/health$/.test(x.url)).length, 1, 'há 5 minutos: acorda de novo');
  assert.equal(antigo.sessionStorage.getItem('csp_api_acordada'), '1000000');
});

test('preview com API de teste acorda a API de teste; local (http) acorda a local sem preconnect', () => {
  const preview = carregarConfig({ host: 'casa-so-pimenta-git-x.vercel.app' });
  assert.ok(preview.chamadas.some((x) => x.url === 'https://casa-so-pimenta-api-teste.onrender.com/api/health'));
  const local = carregarConfig({ host: 'localhost' });
  assert.ok(local.chamadas.some((x) => x.url === 'http://localhost:3333/api/health'));
  assert.ok(!local.document.head.filhos.some((n) => n.rel === 'preconnect'));
});

/* ---------------------------------------------------------------- buscarCatalogo */

test('buscarCatalogo: a API caiu enquanto acordava (sem rede, 503, 502) e tenta de novo até responder', async () => {
  const roteiro = ['rede', 503, 502, 200];
  const c = carregarConfig({
    fetchFalso: (url) => {
      if (/\/api\/health$/.test(url)) return ok();
      const passo = roteiro.shift();
      return passo === 'rede' ? Promise.reject(new TypeError('Failed to fetch')) : passo === 200 ? ok({ products: [1] }) : status(passo);
    }
  });
  let resultado = null;
  c.ctx.buscarCatalogo(PRODUCAO + '/api/kits?active=true').then((r) => { resultado = r; });
  await c.avancar(0);
  assert.equal(resultado, null);
  await c.avancar(1000);  // 1 s depois da falha de rede
  await c.avancar(2000);  // 2 s depois do 503
  await c.avancar(4000);  // 4 s depois do 502
  assert.ok(resultado && resultado.status === 200, 'respondeu na quarta tentativa');
  assert.equal(c.chamadas.filter((x) => /\/api\/kits/.test(x.url)).length, 4);
});

test('buscarCatalogo: desiste depois de 90 segundos e devolve o erro', async () => {
  const c = carregarConfig({ fetchFalso: (url) => (/\/api\/health$/.test(url) ? ok() : Promise.reject(new TypeError('Failed to fetch'))) });
  let erro = null;
  c.ctx.buscarCatalogo(PRODUCAO + '/api/kits').catch((e) => { erro = e; });
  for (let i = 0; i < 20 && !erro; i++) await c.avancar(8000);
  assert.ok(erro, 'devolveu o erro');
  const tentativas = c.chamadas.filter((x) => /\/api\/kits/.test(x.url)).length;
  assert.ok(tentativas >= 10 && tentativas <= 16, 'tentou por cerca de 90 s: ' + tentativas + ' tentativas');
});

test('buscarCatalogo: 404/500 voltam na hora (não é a API acordando) e escrita nunca repete', async () => {
  for (const s of [404, 500]) {
    const c = carregarConfig({ fetchFalso: (url) => (/\/api\/health$/.test(url) ? ok() : status(s)) });
    const r = await c.ctx.buscarCatalogo(PRODUCAO + '/api/kits/999');
    assert.equal(r.status, s);
    assert.equal(c.chamadas.filter((x) => /\/api\/kits/.test(x.url)).length, 1);
  }
  const c = carregarConfig({ fetchFalso: (url) => (/\/api\/health$/.test(url) ? ok() : status(503)) });
  const r = await c.ctx.buscarCatalogo(PRODUCAO + '/api/orders', { method: 'POST', body: '{}' });
  assert.equal(r.status, 503);
  assert.equal(c.chamadas.filter((x) => /\/api\/orders/.test(x.url)).length, 1, 'POST não é repetido');
});

test('aviso "Carregando a loja..." só aparece depois de 3,5 s esperando e some quando a resposta chega', async () => {
  let liberar;
  const c = carregarConfig({
    fetchFalso: (url) => (/\/api\/health$/.test(url) ? ok() : new Promise((r) => { liberar = () => r({ ok: true, status: 200 }); }))
  });
  c.ctx.buscarCatalogo(PRODUCAO + '/api/kits');
  await c.avancar(3000);
  assert.equal(c.aviso(), null, 'com 3 s ainda não aparece');
  await c.avancar(600);
  const aviso = c.aviso();
  assert.ok(aviso, 'aparece depois de 3,5 s');
  assert.equal(aviso.atributos.role, 'status');
  assert.equal(aviso.atributos['aria-live'], 'polite');
  assert.match(aviso.innerHTML, /Carregando a loja/);
  assert.ok(c.document.getElementById('estilo-api-acordando'), 'estilo do aviso instalado');
  liberar();
  await c.avancar(0);
  assert.equal(c.aviso(), null, 'some quando a resposta chega');
});

test('resposta rápida: o aviso nunca aparece', async () => {
  const c = carregarConfig({ fetchFalso: () => ok() });
  await c.ctx.buscarCatalogo(PRODUCAO + '/api/kits');
  await c.avancar(10000);
  assert.equal(c.aviso(), null);
});

/* ---------------------------------------------------------------- Tentar de novo */

test('htmlTentarDeNovo: mensagem escapada e botão que recarrega a página (sem onclick no HTML)', () => {
  const c = carregarConfig();
  const html = c.ctx.htmlTentarDeNovo('Não foi possível <b>carregar</b>');
  assert.match(html, /Não foi possível &lt;b&gt;carregar&lt;\/b&gt;/);
  assert.match(html, /<button type="button" class="btn-tentar-de-novo" data-acao="recarregar-pagina">Tentar de novo<\/button>/);
  assert.ok(!/onclick/i.test(html));
  const clique = c.document.ouvintes.find((o) => o.tipo === 'click');
  let evitou = false;
  clique.fn({ target: { closest: (sel) => (sel === '[data-acao="recarregar-pagina"]' ? {} : null) }, preventDefault: () => { evitou = true; } });
  assert.equal(c.recargas.length, 1);
  assert.ok(evitou);
  clique.fn({ target: { closest: () => null }, preventDefault() {} });
  assert.equal(c.recargas.length, 1, 'outros cliques não recarregam');
});

test('páginas do catálogo usam buscarCatalogo; checkout, carrinho e login não (escrita nunca repete sozinha)', () => {
  for (const f of ['home.js', 'produtos.js', 'marca.js', 'detalhe.js', 'detalhe-kit.js', 'site-settings.js']) {
    assert.match(ler('assets/js/' + f), /buscarCatalogo/, f);
  }
  for (const f of ['checkout.js', 'carrinho.js', 'login.js', 'auth.js', 'conta.js']) {
    assert.ok(!/buscarCatalogo/.test(ler('assets/js/' + f)), f);
  }
  for (const f of ['produtos.js', 'marca.js', 'detalhe.js', 'detalhe-kit.js', 'home.js']) {
    assert.match(ler('assets/js/' + f), /htmlTentarDeNovo\(/, f + ' mostra "Tentar de novo" quando falha');
  }
});

/* ---------------------------------------------------------------- home: último catálogo visto */

function montarHome({ cache = {}, comAjudantes = false } = {}) {
  const m = new Map(Object.entries(cache));
  const storage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const chamadas = [];
  const fetch = (url) => new Promise((resolve, reject) => chamadas.push({ url, resolve, reject }));
  const el = (extra = {}) => ({ innerHTML: '', style: {}, classList: { add() {}, remove() {} }, addEventListener() {}, querySelectorAll: () => [], ...extra });
  const els = {
    slides: el({ innerHTML: 'skeleton-slide', parentElement: el() }),
    anterior: el(), proximo: el(),
    'destaques-section': el({ innerHTML: 'cartao-skeleton' }),
    'cartoes-section': el({ innerHTML: 'cartao-skeleton', parentElement: el() })
  };
  const desenhos = { kits: 0 };
  const wrapper = el();
  let pronto = null;
  const ctx = {
    document: { addEventListener(t, fn) { if (t === 'DOMContentLoaded') pronto = fn; }, getElementById: (id) => els[id] || null, querySelector: () => wrapper },
    localStorage: storage, fetch, imgUrl: (p) => p || '/x.png',
    IntersectionObserver: class { constructor(cb) { this.cb = cb; } observe() { this.cb([{ isIntersecting: true }]); } disconnect() {} },
    setInterval: () => 0, clearInterval() {}, API_BASE_URL: 'http://api.teste', console
  };
  if (comAjudantes) ctx.htmlTentarDeNovo = (msg) => '<div class="tentar-de-novo"><p>' + msg + '</p><button data-acao="recarregar-pagina">Tentar de novo</button></div>';
  ctx.window = ctx;
  vm.createContext(ctx);
  instalarLinksEFotos(ctx);
  vm.runInContext(ler('assets/js/home.js'), ctx);
  const kitsSec = els['cartoes-section'];
  let html = kitsSec.innerHTML;
  Object.defineProperty(kitsSec, 'innerHTML', { get: () => html, set: (v) => { html = v; desenhos.kits++; } });
  pronto();
  const pendente = (trecho) => chamadas.find((c) => !c.feita && c.url.includes(trecho) && (c.feita = true));
  const responder = (trecho, dados) => pendente(trecho).resolve({ ok: true, status: 200, json: () => Promise.resolve(dados) });
  const falhar = (trecho) => pendente(trecho).reject(new Error('sem rede'));
  return { els, chamadas, storage, desenhos, responder, falhar };
}

const KITS_ANTIGOS = [{ id: 1, name: 'Kit Antigo', price: 30, stock: true, items: [] }];
const KITS_NOVOS = [{ id: 1, name: 'Kit Novo', price: 35, stock: true, items: [] }];
const guardado = (minutos, dados) => ({ home_kits: JSON.stringify(dados), home_kits_tempo: String(Date.now() - minutos * 60_000) });

test('home: último catálogo visto (mais de 5 min) aparece na hora e é trocado pelo novo quando chega', async () => {
  const h = montarHome({ cache: guardado(30, KITS_ANTIGOS) });
  assert.match(h.els['cartoes-section'].innerHTML, /Kit Antigo/, 'mostra na hora, sem esperar a API');
  assert.ok(h.chamadas.some((c) => c.url.includes('/api/kits')), 'e pede a versão nova');
  h.responder('/api/kits', KITS_NOVOS);
  await microtarefas();
  assert.match(h.els['cartoes-section'].innerHTML, /Kit Novo/);
  assert.match(h.storage.getItem('home_kits'), /Kit Novo/, 'cache atualizado');
});

test('home: versão nova igual à guardada não redesenha a seção', async () => {
  const h = montarHome({ cache: guardado(30, KITS_ANTIGOS) });
  const antes = h.desenhos.kits;
  h.responder('/api/kits', KITS_ANTIGOS);
  await microtarefas();
  assert.equal(h.desenhos.kits, antes);
});

test('home: API fora com catálogo guardado mantém o guardado na tela (sem trocar por erro)', async () => {
  const h = montarHome({ cache: guardado(30, KITS_ANTIGOS), comAjudantes: true });
  h.falhar('/api/kits');
  await microtarefas();
  assert.match(h.els['cartoes-section'].innerHTML, /Kit Antigo/);
  assert.ok(!/Tentar de novo/.test(h.els['cartoes-section'].innerHTML));
});

test('home: catálogo guardado há mais de 7 dias é ignorado (skeleton até a API responder)', () => {
  const h = montarHome({ cache: guardado(8 * 24 * 60, KITS_ANTIGOS) });
  assert.ok(!/Kit Antigo/.test(h.els['cartoes-section'].innerHTML));
  assert.match(h.els['cartoes-section'].innerHTML, /cartao-skeleton/);
});

test('home: sem catálogo guardado e API fora de vez, aparece "Tentar de novo" (não "Produtos em breve")', async () => {
  const h = montarHome({ comAjudantes: true });
  h.falhar('/api/kits');
  await microtarefas();
  assert.match(h.els['cartoes-section'].innerHTML, /Não foi possível carregar os produtos agora/);
  assert.match(h.els['cartoes-section'].innerHTML, /Tentar de novo/);
  assert.ok(!/Produtos em breve/.test(h.els['cartoes-section'].innerHTML));
});

test('home: loja sem kits cadastrados continua mostrando "Produtos em breve"', async () => {
  const h = montarHome({ comAjudantes: true });
  h.responder('/api/kits', []);
  await microtarefas();
  assert.match(h.els['cartoes-section'].innerHTML, /Produtos em breve/);
});
