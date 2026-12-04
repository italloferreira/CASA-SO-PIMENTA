import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

/* Pixels (Meta, Google, Clarity) e aviso de cookies da LGPD: rastreamento.js rodando num DOM
   mínimo simulado (sem navegador e sem rede). As ferramentas nunca carregam de verdade aqui: os
   testes olham quais <script> o rastreamento.js insere e o que fica nas filas fbq/dataLayer/clarity. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const RASTREAMENTO_JS = ler('assets/js/rastreamento.js');

const CHAVE_CONSENTIMENTO = 'csp_consentimento_cookies_v1';
const CHAVE_PEDIDOS = 'csp_rastreamento_pedidos_v1';
const TAG = '<script defer src="/site/assets/js/rastreamento.js"></script>';
const CONFIG_COMPLETA = {
  metaPixelId: '123456789012345',
  googleTagIds: ['G-TESTE12345', 'AW-987654321'],
  clarityProjectId: 'abc123xyz'
};
const DOMINIOS_RASTREADORES = /facebook|fbevents|googletagmanager|google-analytics|clarity\.ms/;

/* ── DOM mínimo ── */

function partesDoSeletor(seletor) {
  const partes = [];
  let atual = '';
  let colchete = 0;
  for (const ch of seletor.trim()) {
    if (ch === '[') colchete++;
    if (ch === ']') colchete--;
    if (ch === ' ' && !colchete) { if (atual) partes.push(atual); atual = ''; } else atual += ch;
  }
  if (atual) partes.push(atual);
  return partes;
}

function casaSimples(no, composto) {
  if (no.tagName === '#TEXT') return false;
  let resto = composto;
  const tag = /^[a-zA-Z][\w-]*/.exec(resto);
  if (tag) {
    if (no.tagName !== tag[0].toUpperCase()) return false;
    resto = resto.slice(tag[0].length);
  }
  while (resto) {
    let m;
    if ((m = /^#([\w-]+)/.exec(resto))) {
      if (no.id !== m[1]) return false;
    } else if ((m = /^\.([\w-]+)/.exec(resto))) {
      if (!no.classList.contains(m[1])) return false;
    } else if ((m = /^\[([\w-]+)(?:(\*?=)"([^"]*)")?\]/.exec(resto))) {
      const valor = no.getAttribute(m[1]);
      if (valor === null) return false;
      if (m[2] === '=' && valor !== m[3]) return false;
      if (m[2] === '*=' && !valor.includes(m[3])) return false;
    } else {
      throw new Error('seletor não suportado no DOM de teste: ' + composto);
    }
    resto = resto.slice(m[0].length);
  }
  return true;
}

function casa(no, seletor) {
  return seletor.split(',').some((s) => {
    const partes = partesDoSeletor(s);
    if (!casaSimples(no, partes[partes.length - 1])) return false;
    let i = partes.length - 2;
    let ancestral = no.parentNode;
    while (i >= 0 && ancestral) {
      if (casaSimples(ancestral, partes[i])) i--;
      ancestral = ancestral.parentNode;
    }
    return i < 0;
  });
}

class No {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.childNodes = [];
    this.parentNode = null;
    this.atributos = {};
    this.style = { setProperty(k, v) { this[k] = v; } };
    this.ouvintes = {};
    this.className = '';
    this.id = '';
    this.hidden = false;
    this.offsetHeight = 150;
    this._texto = '';
  }

  get classList() {
    const no = this;
    const lista = () => no.className.split(/\s+/).filter(Boolean);
    return {
      add(c) { if (!lista().includes(c)) no.className = lista().concat(c).join(' '); },
      remove(c) { no.className = lista().filter((x) => x !== c).join(' '); },
      contains(c) { return lista().includes(c); }
    };
  }

  get nextSibling() {
    if (!this.parentNode) return null;
    const irmaos = this.parentNode.childNodes;
    return irmaos[irmaos.indexOf(this) + 1] || null;
  }

  appendChild(no) { return this.insertBefore(no, null); }

  insertBefore(no, referencia) {
    if (no.parentNode) no.parentNode.childNodes.splice(no.parentNode.childNodes.indexOf(no), 1);
    no.parentNode = this;
    const i = referencia ? this.childNodes.indexOf(referencia) : -1;
    if (i === -1) this.childNodes.push(no); else this.childNodes.splice(i, 0, no);
    return no;
  }

  setAttribute(k, v) {
    if (k === 'id') this.id = String(v);
    else if (k === 'class') this.className = String(v);
    else this.atributos[k] = String(v);
  }

  getAttribute(k) {
    if (k === 'id') return this.id || null;
    if (k === 'class') return this.className || null;
    if (k === 'hidden') return this.hidden ? '' : null;
    if (k === 'href' && this.href !== undefined) return String(this.href);
    return Object.prototype.hasOwnProperty.call(this.atributos, k) ? this.atributos[k] : null;
  }

  addEventListener(tipo, fn) { (this.ouvintes[tipo] = this.ouvintes[tipo] || []).push(fn); }

  disparar(tipo, extra = {}) {
    const evento = { type: tipo, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
    (this.ouvintes[tipo] || []).slice().forEach((fn) => fn.call(this, evento));
    return evento;
  }

  click() { return this.disparar('click'); }

  focus() { this.ownerDocument.activeElement = this; }

  get textContent() {
    if (this.tagName === '#TEXT') return this._texto;
    return this._texto + this.childNodes.map((n) => n.textContent).join('');
  }

  set textContent(v) { this.childNodes = []; this._texto = String(v); }

  todos() {
    return this.childNodes.flatMap((n) => [n, ...n.todos()]);
  }

  querySelectorAll(seletor) { return this.todos().filter((n) => casa(n, seletor)); }

  querySelector(seletor) { return this.querySelectorAll(seletor)[0] || null; }
}

function el(doc, tag, props = {}, filhos = []) {
  const no = new No(tag, doc);
  Object.assign(no, props);
  filhos.forEach((f) => no.appendChild(typeof f === 'string' ? texto(doc, f) : f));
  return no;
}

function texto(doc, conteudo) {
  const no = new No('#text', doc);
  no._texto = String(conteudo);
  return no;
}

function criarDocumento(cookiesIniciais) {
  const doc = { activeElement: null, readyState: 'interactive', ouvintes: {}, cookiesEscritos: [] };
  doc.documentElement = new No('html', doc);
  doc.head = new No('head', doc);
  doc.body = new No('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.createElement = (tag) => new No(tag, doc);
  doc.createTextNode = (t) => texto(doc, t);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.getElementById = (id) => doc.documentElement.querySelector('#' + id);
  doc.addEventListener = (tipo, fn) => { (doc.ouvintes[tipo] = doc.ouvintes[tipo] || []).push(fn); };
  Object.defineProperty(doc, 'cookie', {
    get: () => cookiesIniciais,
    set: (v) => { doc.cookiesEscritos.push(v); }
  });
  return doc;
}

// rodapé como nas páginas da loja: <a href="..."><li>Política de Privacidade</li></a>
function rodapeDaLoja(doc) {
  return el(doc, 'footer', {}, [
    el(doc, 'ul', { className: 'navegacao-section' }, [
      el(doc, 'a', { href: '/site/pages/termos/index.html' }, [el(doc, 'li', {}, ['Termos de Uso'])]),
      el(doc, 'a', { href: '/site/pages/privacidade/index.html' }, [el(doc, 'li', {}, ['Política de Privacidade'])])
    ])
  ]);
}

function criarArmazenamento() {
  return new Map();
}

// arrays e argumentos criados dentro do vm vêm de outro "realm": copia para comparar com deepEqual
const copia = (lista) => JSON.parse(JSON.stringify(Array.from(lista || [], (a) => Array.from(a))));

function montarPagina(opcoes = {}) {
  const config = 'config' in opcoes ? opcoes.config : CONFIG_COMPLETA;
  return montarPaginaCom({ ...opcoes, config });
}

function montarPaginaCom({
  config,
  caminho = '/site/pages/index.html',
  armazenamento = criarArmazenamento(),
  rodape = rodapeDaLoja,
  cookies = '',
  localStorageQuebrado = false,
  antesDoScript = null
} = {}) {
  const doc = criarDocumento(cookies);
  const nomeCliente = el(doc, 'p', { id: 'usuarioNome' }, ['Maria']);
  doc.body.appendChild(el(doc, 'header', {}, [el(doc, 'a', { className: 'usuario-section' }, [nomeCliente])]));
  doc.body.appendChild(el(doc, 'main', {}, ['Conteúdo']));
  if (rodape) doc.body.appendChild(rodape(doc));

  const avisos = [];
  const localStorage = {
    getItem(k) { if (localStorageQuebrado) throw new Error('SecurityError'); return armazenamento.has(k) ? armazenamento.get(k) : null; },
    setItem(k, v) { if (localStorageQuebrado) throw new Error('QuotaExceededError'); armazenamento.set(k, String(v)); },
    removeItem(k) { armazenamento.delete(k); }
  };
  const ctx = {
    document: doc,
    localStorage,
    location: { pathname: caminho, hostname: 'www.casasopimenta.com.br', recargas: 0, reload() { this.recargas++; } },
    console: { warn: (...a) => avisos.push(a.join(' ')), log() {}, error() {} },
    addEventListener() {},
    RASTREAMENTO: config
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (antesDoScript) antesDoScript(ctx);
  vm.runInContext(RASTREAMENTO_JS, ctx);

  const pagina = {
    ctx, doc, avisos, armazenamento, nomeCliente,
    banner: () => doc.getElementById('bannerCookies'),
    bannerVisivel: () => { const b = doc.getElementById('bannerCookies'); return !!b && !b.hidden; },
    botao: (rotulo) => doc.querySelectorAll('button').find((b) => b.textContent === rotulo && !b.hidden),
    scripts: () => doc.querySelectorAll('script').map((s) => s.src),
    rastreadores: () => doc.querySelectorAll('script').map((s) => s.src).filter((src) => DOMINIOS_RASTREADORES.test(src)),
    css: () => doc.querySelectorAll('link').map((l) => l.href),
    fbq: () => copia(ctx.fbq && ctx.fbq.queue),
    gtag: () => copia(ctx.dataLayer),
    clarity: () => copia(ctx.clarity && ctx.clarity.q),
    escolhaSalva: () => (armazenamento.has(CHAVE_CONSENTIMENTO) ? JSON.parse(armazenamento.get(CHAVE_CONSENTIMENTO)).escolha : null),
    rastrear: (...a) => ctx.rastrear(...a)
  };
  pagina.metaEventos = (nome) => pagina.fbq().filter((c) => c[0] === 'track' && c[1] === nome);
  pagina.googleEventos = (nome) => pagina.gtag().filter((c) => c[0] === 'event' && c[1] === nome);
  return pagina;
}

function aceitar(pagina) { pagina.botao('Aceitar').click(); return pagina; }

function paginaAceita(opcoes = {}) {
  const armazenamento = opcoes.armazenamento || criarArmazenamento();
  armazenamento.set(CHAVE_CONSENTIMENTO, JSON.stringify({ escolha: 'aceito', data: '2026-12-01T10:00:00.000Z' }));
  return montarPagina({ ...opcoes, armazenamento });
}

const itemProduto = { id: 12, tipo: 'produto', nome: 'Molho de Pimenta Biquinho', preco: 19.9, quantidade: 1, categoria: 'Molhos' };

/* ── Páginas HTML ── */

function paginasHtml() {
  const paginas = [];
  (function andar(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) andar(p);
      else if (e.name === 'index.html') paginas.push(p);
    }
  })(path.join(SITE_DIR, 'pages'));
  return paginas.map((p) => ({ rel: path.relative(SITE_DIR, p).split(path.sep).join('/'), html: readFileSync(p, 'utf-8') }));
}

test('páginas: toda página pública carrega o rastreamento.js logo depois do config.js', () => {
  const publicas = paginasHtml().filter((p) => !p.rel.startsWith('pages/admin/') && !/http-equiv="refresh"/.test(p.html));
  assert.ok(publicas.length >= 43, 'esperava pelo menos 43 páginas públicas, achei ' + publicas.length);
  for (const { rel, html } of publicas) {
    const linhas = html.split('\n').map((l) => l.trim());
    const iConfig = linhas.indexOf('<script src="/site/assets/js/config.js"></script>');
    assert.ok(iConfig !== -1, rel + ' deve carregar o config.js');
    assert.equal(linhas[iConfig + 1], TAG, rel + ': a tag do rastreamento.js deve vir logo depois do config.js');
    assert.equal(html.split('rastreamento.js').length - 1, 1, rel + ' deve incluir o rastreamento.js uma vez só');
  }
});

test('páginas: o admin e os redirecionamentos não carregam o rastreamento.js', () => {
  const fora = paginasHtml().filter((p) => p.rel.startsWith('pages/admin/') || /http-equiv="refresh"/.test(p.html));
  assert.ok(fora.length >= 10);
  for (const { rel, html } of fora) assert.ok(!html.includes('rastreamento'), rel + ' não deve ter rastreamento');
});

test('config.js: bloco window.RASTREAMENTO com os campos esperados', () => {
  const ctx = { location: { hostname: 'www.casasopimenta.com.br', origin: 'https://www.casasopimenta.com.br' } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('assets/js/config.js'), ctx);
  const r = ctx.RASTREAMENTO;
  assert.ok(r && typeof r === 'object', 'config.js deve definir window.RASTREAMENTO');
  assert.equal(typeof r.metaPixelId, 'string');
  assert.ok(Array.isArray(r.googleTagIds));
  assert.equal(typeof r.googleAdsConversaoCompra, 'string');
  assert.equal(typeof r.clarityProjectId, 'string');
});

/* ── Sem IDs: site igual a antes ── */

test('sem IDs: nada carrega, sem aviso, sem link no rodapé e rastrear não faz nada', () => {
  for (const config of [undefined, null, {}, { metaPixelId: '', googleTagIds: [], googleAdsConversaoCompra: '', clarityProjectId: '' }]) {
    const p = montarPagina({ config });
    assert.deepEqual(p.scripts(), [], 'nenhum script inserido');
    assert.deepEqual(p.css(), [], 'nenhum CSS inserido');
    assert.equal(p.banner(), null, 'sem aviso de cookies');
    assert.equal(p.doc.querySelector('.link-preferencias-cookies'), null, 'sem link no rodapé');
    p.rastrear('view_item', { itens: [itemProduto] });
    p.rastrear('purchase', { pedidoId: 1, itens: [itemProduto] });
    p.ctx.abrirPreferenciasCookies();
    assert.equal(p.banner(), null);
    for (const global of ['fbq', 'gtag', 'dataLayer', 'clarity', '_fbq']) assert.equal(p.ctx[global], undefined, global + ' não deve existir');
    assert.equal(p.armazenamento.size, 0, 'nada gravado no localStorage');
    assert.equal(typeof p.ctx.rastrear, 'function', 'rastrear existe mesmo sem IDs (quem chama não precisa testar)');
  }
});

/* ── Com IDs: aviso e consentimento ── */

test('com IDs e sem escolha: mostra o aviso e não carrega nenhuma ferramenta', () => {
  const p = montarPagina();
  assert.ok(p.bannerVisivel(), 'aviso visível');
  const b = p.banner();
  assert.equal(b.getAttribute('role'), 'region');
  assert.equal(b.getAttribute('aria-label'), 'Aviso de cookies');
  assert.match(b.textContent, /Google, Meta e Microsoft Clarity/);
  assert.match(b.textContent, /só são ativados se você aceitar/);
  const link = b.querySelector('a');
  assert.equal(link.href, '/site/pages/privacidade/index.html#cookies');
  assert.ok(p.botao('Aceitar') && p.botao('Recusar'), 'botões Aceitar e Recusar');
  assert.equal(p.botao('×'), undefined, 'sem botão de fechar na primeira vez (tem que escolher)');
  assert.ok(p.doc.body.classList.contains('banner-cookies-aberto'));

  assert.deepEqual(p.rastreadores(), [], 'nenhum rastreador antes do Aceitar');
  p.rastrear('view_item', { itens: [itemProduto] });
  p.rastrear('add_to_cart', { itens: [itemProduto] });
  for (const global of ['fbq', 'gtag', 'dataLayer', 'clarity']) assert.equal(p.ctx[global], undefined, global + ' não deve existir antes do Aceitar');
  assert.equal(p.escolhaSalva(), null);

  // o aviso fica escondido até o CSS chegar (sem "piscar" sem estilo)
  assert.deepEqual(p.css(), ['/site/assets/css/rastreamento.css']);
  assert.equal(b.style.visibility, 'hidden');
  p.doc.querySelector('link').onload();
  assert.equal(b.style.visibility, '');
  assert.equal(p.doc.documentElement.style['--banner-cookies-altura'], '150px', 'altura do aviso exposta para o CSS do WhatsApp');
});

test('Aceitar: carrega Meta, Google e Clarity e envia os eventos que esperavam a escolha', () => {
  const p = montarPagina();
  p.rastrear('view_item', { itens: [itemProduto] });
  aceitar(p);

  assert.equal(p.escolhaSalva(), 'aceito');
  assert.ok(!p.bannerVisivel(), 'aviso some');
  assert.ok(!p.doc.body.classList.contains('banner-cookies-aberto'));
  assert.deepEqual(p.rastreadores(), [
    'https://connect.facebook.net/en_US/fbevents.js',
    'https://www.googletagmanager.com/gtag/js?id=G-TESTE12345',
    'https://www.clarity.ms/tag/abc123xyz'
  ]);
  assert.ok(p.doc.querySelectorAll('script').every((s) => s.async === true), 'scripts assíncronos');

  const fbq = p.fbq();
  assert.deepEqual(fbq.slice(0, 3), [
    ['set', 'autoConfig', false, '123456789012345'],
    ['init', '123456789012345'],
    ['track', 'PageView']
  ]);
  assert.deepEqual(p.metaEventos('ViewContent'), [['track', 'ViewContent', {
    content_ids: ['P-12'],
    content_type: 'product',
    contents: [{ id: 'P-12', quantity: 1, item_price: 19.9 }],
    value: 19.9,
    currency: 'BRL',
    content_name: 'Molho de Pimenta Biquinho',
    content_category: 'Molhos'
  }]]);

  const gtag = p.gtag();
  assert.deepEqual(gtag[0], ['consent', 'default', { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' }]);
  assert.equal(gtag[1][0], 'js');
  assert.deepEqual(gtag.filter((c) => c[0] === 'config'), [['config', 'G-TESTE12345'], ['config', 'AW-987654321']]);
  assert.deepEqual(p.googleEventos('view_item'), [['event', 'view_item', {
    currency: 'BRL',
    value: 19.9,
    items: [{ item_id: 'P-12', item_name: 'Molho de Pimenta Biquinho', price: 19.9, quantity: 1, item_category: 'Molhos', google_business_vertical: 'retail' }]
  }]]);

  assert.deepEqual(p.clarity(), [['consent'], ['event', 'view_item']]);
});

test('visita seguinte com "aceito": sem aviso, ferramentas carregam na hora e AddToCart de kit usa KIT-', () => {
  const armazenamento = criarArmazenamento();
  aceitar(montarPagina({ armazenamento }));
  const p = montarPagina({ armazenamento });
  assert.equal(p.banner(), null, 'aviso não volta');
  assert.equal(p.rastreadores().length, 3);
  p.rastrear('add_to_cart', { itens: [{ id: '5', tipo: 'kit', nome: 'Kit Churrasco', valor: '89.90', quantidade: 2 }] });
  const [, , params] = p.metaEventos('AddToCart')[0];
  assert.deepEqual(params.content_ids, ['KIT-5']);
  assert.equal(params.value, 179.8);
  assert.deepEqual(params.contents, [{ id: 'KIT-5', quantity: 2, item_price: 89.9 }]);
  const [, , g] = p.googleEventos('add_to_cart')[0];
  assert.equal(g.items[0].item_id, 'KIT-5');
  assert.equal(g.items[0].quantity, 2);
  assert.deepEqual(p.clarity().slice(-1), [['event', 'add_to_cart']]);
});

test('Recusar: nada carrega agora nem nas próximas visitas, e rastrear continua sem efeito', () => {
  const armazenamento = criarArmazenamento();
  const p = montarPagina({ armazenamento });
  p.rastrear('view_item', { itens: [itemProduto] });
  p.botao('Recusar').click();
  assert.equal(p.escolhaSalva(), 'recusado');
  assert.ok(!p.bannerVisivel());
  assert.deepEqual(p.rastreadores(), []);
  p.rastrear('add_to_cart', { itens: [itemProduto] });
  p.rastrear('purchase', { pedidoId: 9, itens: [itemProduto] });
  for (const global of ['fbq', 'gtag', 'dataLayer', 'clarity']) assert.equal(p.ctx[global], undefined);
  assert.equal(p.ctx.location.recargas, 0, 'sem ferramentas rodando, não precisa recarregar');
  assert.ok(!armazenamento.has(CHAVE_PEDIDOS));

  const depois = montarPagina({ armazenamento });
  assert.equal(depois.banner(), null, 'aviso não volta');
  assert.deepEqual(depois.rastreadores(), []);
  depois.rastrear('view_item', { itens: [itemProduto] });
  assert.equal(depois.ctx.fbq, undefined);
});

test('mudar de ideia: link "Preferências de cookies" no rodapé reabre o aviso; recusar depois de aceitar apaga cookies e recarrega', () => {
  const p = paginaAceita({ cookies: 'sessao=abc; _ga=GA1.1.1; _ga_TESTE12345=GS1; _fbp=fb.1.2; _clck=xyz; _gcl_au=1.1' });
  const link = p.doc.querySelector('.link-preferencias-cookies');
  assert.ok(link, 'link criado no rodapé');
  const politica = p.doc.querySelector('a[href*="/privacidade/"]');
  assert.equal(politica.nextSibling, link, 'logo depois do link da Política de Privacidade');
  assert.equal(link.textContent, 'Preferências de cookies');
  assert.equal(link.querySelector('li').textContent, 'Preferências de cookies', 'mesma estrutura <a><li> do rodapé');
  assert.equal(link.getAttribute('role'), 'button');

  const clique = link.click();
  assert.ok(clique.defaultPrevented);
  assert.ok(p.bannerVisivel());
  assert.match(p.doc.querySelector('.banner-cookies-atual').textContent, /cookies aceitos/);
  assert.equal(p.doc.activeElement, p.botao('Recusar'), 'foco vai para o aviso');
  assert.ok(p.botao('×'), 'botão de fechar sem alterar');

  // Esc fecha sem mudar nada e devolve o foco
  p.banner().disparar('keydown', { key: 'Escape' });
  assert.ok(!p.bannerVisivel());
  assert.equal(p.escolhaSalva(), 'aceito');

  link.disparar('keydown', { key: ' ' });
  assert.ok(p.bannerVisivel(), 'espaço também abre (role=button)');
  p.botao('Recusar').click();
  assert.equal(p.escolhaSalva(), 'recusado');
  assert.equal(p.ctx.location.recargas, 1, 'ferramentas já rodavam: recarrega para tirá-las da página');
  const apagados = p.doc.cookiesEscritos.map((c) => c.split('=')[0]);
  for (const nome of ['_ga', '_ga_TESTE12345', '_fbp', '_clck', '_gcl_au']) assert.ok(apagados.includes(nome), nome + ' deve ser apagado');
  assert.ok(!apagados.includes('sessao'), 'cookie do site não é mexido');
  assert.ok(p.doc.cookiesEscritos.every((c) => /expires=Thu, 01 Jan 1970/.test(c)));
  assert.ok(p.doc.cookiesEscritos.some((c) => c.endsWith('domain=.casasopimenta.com.br')));
  p.rastrear('add_to_cart', { itens: [itemProduto] });
  assert.equal(p.metaEventos('AddToCart').length, 0, 'depois de recusar, nada mais é enviado');
});

test('mudar de ideia: quem recusou pode aceitar depois e as ferramentas carregam sem recarregar', () => {
  const armazenamento = criarArmazenamento();
  armazenamento.set(CHAVE_CONSENTIMENTO, JSON.stringify({ escolha: 'recusado' }));
  const p = montarPagina({ armazenamento });
  assert.equal(p.banner(), null);
  p.ctx.abrirPreferenciasCookies();
  assert.match(p.doc.querySelector('.banner-cookies-atual').textContent, /recusados/);
  aceitar(p);
  assert.equal(p.escolhaSalva(), 'aceito');
  assert.equal(p.rastreadores().length, 3);
  assert.equal(p.ctx.location.recargas, 0);
});

test('link de preferências: rodapé <li><a>, rodapé sem link da política e botão da Política de Privacidade', () => {
  // 404: <li><a href="...privacidade...">Privacidade</a></li>
  const p404 = montarPagina({
    rodape: (doc) => el(doc, 'footer', {}, [el(doc, 'ul', {}, [
      el(doc, 'li', {}, [el(doc, 'a', { href: '/site/pages/privacidade/index.html' }, ['Privacidade'])]),
      el(doc, 'li', {}, [el(doc, 'a', { href: '/site/pages/termos/index.html' }, ['Termos de uso'])])
    ])])
  });
  const link404 = p404.doc.querySelector('.link-preferencias-cookies');
  assert.equal(link404.parentNode.tagName, 'LI');
  assert.equal(link404.parentNode.parentNode.childNodes.indexOf(link404.parentNode), 1, 'novo <li> logo depois do da Privacidade');

  // página de links da bio: rodapé sem link da política
  const pLinks = montarPagina({ rodape: (doc) => el(doc, 'footer', {}, [el(doc, 'p', { className: 'txt1' }, ['Casa Só Pimenta'])]) });
  const linkBio = pLinks.doc.querySelector('.link-preferencias-cookies');
  assert.equal(linkBio.parentNode.className, 'rodape-preferencias-cookies');

  // sem rodapé: não quebra
  assert.doesNotThrow(() => montarPagina({ rodape: null }));

  // Política de Privacidade: botão escondido até haver ferramenta configurada
  const comBotao = (config) => montarPagina({
    config,
    rodape: (doc) => el(doc, 'footer', {}, [el(doc, 'button', { hidden: true, atributos: { 'data-preferencias-cookies': '' } }, ['Alterar minhas preferências de cookies'])])
  });
  const semIds = comBotao({});
  assert.equal(semIds.doc.querySelector('[data-preferencias-cookies]').hidden, true, 'sem IDs o botão continua escondido');
  const comIds = comBotao(CONFIG_COMPLETA);
  const botao = comIds.doc.querySelector('[data-preferencias-cookies]');
  assert.equal(botao.hidden, false);
  aceitar(comIds);
  botao.click();
  assert.ok(comIds.bannerVisivel());
});

test('só as ferramentas configuradas carregam (ex.: só o Clarity)', () => {
  const p = montarPagina({ config: { metaPixelId: '', googleTagIds: [], clarityProjectId: 'abc123xyz' } });
  assert.match(p.banner().textContent, /\(Microsoft Clarity\)/);
  aceitar(p);
  assert.deepEqual(p.rastreadores(), ['https://www.clarity.ms/tag/abc123xyz']);
  p.rastrear('add_to_cart', { itens: [itemProduto] });
  for (const global of ['fbq', 'gtag', 'dataLayer']) assert.equal(p.ctx[global], undefined);
  assert.deepEqual(p.clarity(), [['consent'], ['event', 'add_to_cart']]);

  const soMeta = aceitar(montarPagina({ config: { metaPixelId: '123456789012345' } }));
  assert.deepEqual(soMeta.rastreadores(), ['https://connect.facebook.net/en_US/fbevents.js']);
});

test('IDs inválidos são ignorados com aviso no console (nada de código colado no lugar do ID)', () => {
  const p = montarPagina({ config: { metaPixelId: '<script>alert(1)</script>', googleTagIds: ['UA-1234-1', ' g-ok12345678 ', 'G-OK12345678'], clarityProjectId: 'x"><' } });
  aceitar(p);
  assert.deepEqual(p.rastreadores(), ['https://www.googletagmanager.com/gtag/js?id=G-OK12345678']);
  assert.deepEqual(p.gtag().filter((c) => c[0] === 'config'), [['config', 'G-OK12345678']], 'ID repetido vira um só');
  assert.equal(p.avisos.length, 3);

  const tudoInvalido = montarPagina({ config: { metaPixelId: 'abc', googleTagIds: 'UA-1', clarityProjectId: '!' } });
  assert.equal(tudoInvalido.banner(), null, 'tudo inválido = sem ferramentas = sem aviso');
});

/* ── rastrear: robustez, dados pessoais e compras ── */

test('rastrear nunca dá erro, com qualquer entrada e em qualquer estado', () => {
  const circular = { itens: [] };
  circular.itens.push({ id: 1, nome: circular });
  const traicoeiro = {};
  Object.defineProperty(traicoeiro, 'itens', { get() { throw new Error('getter quebrado'); } });
  const entradas = [
    [], [undefined], [null], ['purchase'], ['qualquer_coisa', {}], [123, 456], ['view_item', 'texto'],
    ['view_item', { itens: null }], ['view_item', { itens: [null, 5, 'x', { id: {} }, { id: 'abc' }, { id: -1 }] }],
    ['add_to_cart', circular], ['view_item', traicoeiro], ['purchase', { pedidoId: { a: 1 }, itens: [itemProduto] }],
    ['view_item', { itens: [{ id: 1, preco: 'abc', quantidade: 'muitos' }] }], ['add_to_cart', { itens: [{ id: 2, preco: Infinity, quantidade: -3 }] }]
  ];
  const estados = {
    'sem IDs': () => montarPagina({ config: {} }),
    pendente: () => montarPagina(),
    aceito: () => paginaAceita(),
    recusado: () => { const p = montarPagina(); p.botao('Recusar').click(); return p; },
    'localStorage quebrado': () => aceitar(montarPagina({ localStorageQuebrado: true })),
    'fbq quebrado': () => { const p = paginaAceita(); p.ctx.fbq = () => { throw new Error('fbq'); }; return p; }
  };
  for (const [estado, criar] of Object.entries(estados)) {
    const p = criar();
    for (const args of entradas) {
      assert.doesNotThrow(() => p.rastrear(...args), estado + ': rastrear(' + args.map(String).join(', ') + ')');
    }
  }

  // item com id inválido é descartado; preço inválido vira 0 e quantidade inválida vira 1
  const p = paginaAceita();
  p.rastrear('view_item', { itens: [{ id: 'abc' }] });
  assert.equal(p.metaEventos('ViewContent').length, 0);
  p.rastrear('add_to_cart', { itens: [{ id: 2, preco: 'abc', quantidade: 'muitos' }] });
  assert.deepEqual(p.metaEventos('AddToCart')[0][2].contents, [{ id: 'P-2', quantity: 1, item_price: 0 }]);
});

test('localStorage indisponível: o aviso aparece e a escolha vale para a página', () => {
  const p = montarPagina({ localStorageQuebrado: true });
  assert.ok(p.bannerVisivel());
  aceitar(p);
  assert.equal(p.rastreadores().length, 3);
  p.rastrear('purchase', { pedidoId: 50, itens: [itemProduto] });
  p.rastrear('purchase', { pedidoId: 50, itens: [itemProduto] });
  assert.equal(p.metaEventos('Purchase').length, 1, 'sem localStorage a memória evita a duplicata');
});

test('nenhum dado pessoal sai nos eventos (só campos permitidos)', () => {
  const p = paginaAceita();
  const pessoais = ['cliente@exemplo.com', '123.456.789-09', '12345678909', '(31) 99999-8888', 'Maria da Silva', 'Rua das Flores', '30190-922', 'Belo Horizonte'];
  const dadosDoCliente = {
    email: 'cliente@exemplo.com', cpf: '123.456.789-09', telefone: '(31) 99999-8888', nome: 'Maria da Silva',
    endereco: 'Rua das Flores, 10', cep: '30190-922', cidade: 'Belo Horizonte',
    cliente: { nome: 'Maria da Silva', email: 'cliente@exemplo.com', document: '12345678909' }
  };
  const itens = [{
    id: 3, nome: 'Molho Ardente', valor: 65, quantidade: 2, img: 'http://x/y.png',
    email: 'cliente@exemplo.com', cpf: '123.456.789-09', comprador: 'Maria da Silva'
  }];
  p.rastrear('view_item', { ...dadosDoCliente, itens });
  p.rastrear('add_to_cart', { ...dadosDoCliente, itens });
  p.rastrear('begin_checkout', { ...dadosDoCliente, itens, cupom: 'pimenta10' });
  p.rastrear('purchase', { ...dadosDoCliente, itens, pedidoId: 77, valor: 150, frete: 20, cupom: 'pimenta10' });

  const tudo = JSON.stringify([p.fbq(), p.gtag(), p.clarity()]);
  for (const dado of pessoais) assert.ok(!tudo.includes(dado), 'dado pessoal vazou: ' + dado);

  const chavesMeta = ['content_ids', 'content_type', 'contents', 'value', 'currency', 'content_name', 'content_category', 'num_items'];
  const chavesGoogle = ['currency', 'value', 'items', 'transaction_id', 'shipping', 'coupon'];
  const chavesItem = ['item_id', 'item_name', 'price', 'quantity', 'item_category', 'google_business_vertical'];
  for (const [, nome, params, opcoes] of p.fbq().filter((c) => c[0] === 'track' && c[1] !== 'PageView')) {
    for (const k of Object.keys(params)) assert.ok(chavesMeta.includes(k), 'Meta ' + nome + ': campo inesperado ' + k);
    if (opcoes) assert.deepEqual(Object.keys(opcoes), ['eventID']);
  }
  for (const [, nome, params] of p.gtag().filter((c) => c[0] === 'event')) {
    for (const k of Object.keys(params)) assert.ok(chavesGoogle.includes(k), 'Google ' + nome + ': campo inesperado ' + k);
    for (const item of params.items) for (const k of Object.keys(item)) assert.ok(chavesItem.includes(k), 'item: campo inesperado ' + k);
  }

  const [, , compra, opcoes] = p.metaEventos('Purchase')[0];
  assert.deepEqual(compra, {
    content_ids: ['P-3'], content_type: 'product', contents: [{ id: 'P-3', quantity: 2, item_price: 65 }],
    value: 150, currency: 'BRL', content_name: 'Molho Ardente', num_items: 2
  });
  assert.deepEqual(opcoes, { eventID: 'pedido-77' });
  const [, , gCompra] = p.googleEventos('purchase')[0];
  assert.equal(gCompra.transaction_id, '77');
  assert.equal(gCompra.shipping, 20);
  assert.equal(gCompra.coupon, 'PIMENTA10');
  assert.equal(gCompra.value, 150);
  assert.equal(p.metaEventos('InitiateCheckout')[0][2].num_items, 2);
});

test('Purchase não duplica para o mesmo pedido (nem recarregando a página) e exige pedidoId', () => {
  const armazenamento = criarArmazenamento();
  const p = paginaAceita({ armazenamento });
  const compra = { pedidoId: 123, valor: 84.9, itens: [itemProduto] };
  p.rastrear('purchase', compra);
  p.rastrear('purchase', compra);
  p.rastrear('purchase', { ...compra, pedidoId: '123' });
  assert.equal(p.metaEventos('Purchase').length, 1);
  assert.equal(p.googleEventos('purchase').length, 1);
  assert.deepEqual(JSON.parse(armazenamento.get(CHAVE_PEDIDOS)), ['123']);

  const recarregada = paginaAceita({ armazenamento });
  recarregada.rastrear('purchase', compra);
  assert.equal(recarregada.metaEventos('Purchase').length, 0, 'mesmo pedido depois de recarregar');
  recarregada.rastrear('purchase', { ...compra, pedidoId: 124 });
  assert.equal(recarregada.metaEventos('Purchase').length, 1, 'pedido novo é enviado');
  recarregada.rastrear('purchase', { valor: 10, itens: [itemProduto] });
  assert.equal(recarregada.metaEventos('Purchase').length, 1, 'sem pedidoId é ignorado');

  // compra antes da escolha: espera o Aceitar e sai uma vez só
  const pendente = montarPagina({ armazenamento: criarArmazenamento() });
  pendente.rastrear('purchase', { ...compra, pedidoId: 200 });
  pendente.rastrear('purchase', { ...compra, pedidoId: 200 });
  assert.equal(pendente.ctx.fbq, undefined);
  aceitar(pendente);
  assert.equal(pendente.metaEventos('Purchase').length, 1);

  // a lista guardada não cresce para sempre
  const muitas = paginaAceita();
  for (let i = 1; i <= 60; i++) muitas.rastrear('purchase', { ...compra, pedidoId: i });
  assert.equal(JSON.parse(muitas.armazenamento.get(CHAVE_PEDIDOS)).length, 50);
});

test('ViewContent e InitiateCheckout saem uma vez por página para o mesmo item', () => {
  const p = paginaAceita();
  p.rastrear('view_item', { itens: [itemProduto] });
  p.rastrear('view_item', { itens: [itemProduto] });
  p.rastrear('view_item', { itens: [{ ...itemProduto, id: 13 }] });
  assert.equal(p.metaEventos('ViewContent').length, 2);
  p.rastrear('begin_checkout', { itens: [itemProduto] });
  p.rastrear('begin_checkout', { itens: [itemProduto] });
  assert.equal(p.googleEventos('begin_checkout').length, 1);
  p.rastrear('add_to_cart', { itens: [itemProduto] });
  p.rastrear('add_to_cart', { itens: [itemProduto] });
  assert.equal(p.metaEventos('AddToCart').length, 2, 'adicionar duas vezes conta duas vezes');
});

test('Google Ads: rótulo de conversão de compra gera o evento "conversion" e configura o AW-', () => {
  const p = paginaAceita({ config: { googleTagIds: ['G-TESTE12345'], googleAdsConversaoCompra: 'AW-123456789/AbCdEf123' } });
  assert.deepEqual(p.gtag().filter((c) => c[0] === 'config'), [['config', 'G-TESTE12345'], ['config', 'AW-123456789']]);
  p.rastrear('purchase', { pedidoId: 9, valor: 40, itens: [itemProduto] });
  assert.deepEqual(p.googleEventos('conversion'), [['event', 'conversion', { send_to: 'AW-123456789/AbCdEf123', value: 40, currency: 'BRL', transaction_id: '9' }]]);

  const semAds = paginaAceita({ config: { googleTagIds: ['G-TESTE12345'] } });
  semAds.rastrear('purchase', { pedidoId: 9, itens: [itemProduto] });
  assert.equal(semAds.googleEventos('conversion').length, 0);
  assert.ok(!('google_business_vertical' in semAds.googleEventos('purchase')[0][2].items[0]), 'sem Google Ads, item sem campo de remarketing');
});

test('página de troca de senha (token na URL): nenhuma ferramenta, mesmo com "aceito"', () => {
  const p = paginaAceita({ caminho: '/site/pages/login/reset-password/index.html' });
  assert.deepEqual(p.scripts(), []);
  assert.equal(p.banner(), null);
  assert.equal(p.doc.querySelector('.link-preferencias-cookies'), null);
  p.rastrear('view_item', { itens: [itemProduto] });
  assert.equal(p.ctx.fbq, undefined);
  const pendente = montarPagina({ caminho: '/site/pages/login/reset-password/index.html' });
  assert.equal(pendente.banner(), null);
});

test('Clarity: textos das páginas com dados do cliente e o nome no cabeçalho ficam mascarados', () => {
  for (const caminho of ['/site/pages/checkout/index.html', '/site/pages/conta/index.html', '/site/pages/pedidos/detalhe/index.html', '/site/pages/login/index.html']) {
    const p = paginaAceita({ caminho });
    assert.equal(p.doc.body.getAttribute('data-clarity-mask'), 'True', caminho);
  }
  const home = paginaAceita();
  assert.equal(home.doc.body.getAttribute('data-clarity-mask'), null, 'loja normal: Clarity vê a página');
  assert.equal(home.nomeCliente.getAttribute('data-clarity-mask'), 'True', 'nome do cliente no cabeçalho mascarado');
  assert.equal(home.doc.querySelector('.usuario-section').getAttribute('data-clarity-mask'), 'True');

  const semClarity = paginaAceita({ caminho: '/site/pages/checkout/index.html', config: { metaPixelId: '123456789012345' } });
  assert.equal(semClarity.doc.body.getAttribute('data-clarity-mask'), null, 'sem Clarity, nada muda no HTML');
});

test('script incluído duas vezes não duplica aviso nem ferramentas', () => {
  const p = montarPagina();
  vm.runInContext(RASTREAMENTO_JS, p.ctx);
  assert.equal(p.doc.querySelectorAll('.banner-cookies').length, 1);
  assert.equal(p.doc.querySelectorAll('.link-preferencias-cookies').length, 1);
  aceitar(p);
  assert.equal(p.rastreadores().length, 3);
});

/* ── Ganchos no seo.js e no carrinho.js ── */

test('seo.js: detalhe de produto/kit dispara view_item com o mesmo id do sku/feed (P-/KIT-)', () => {
  const p = paginaAceita();
  vm.runInContext(ler('assets/js/seo.js'), p.ctx);
  p.ctx.aplicarSeoItem({ tipo: 'kit', id: 4, nome: 'Kit Pimentas', descricao: 'Três molhos', preco: 99.9, estoque: true, imagens: ['/uploads/kit.jpg'], categoria: 'Kits' });
  const sku = JSON.parse(p.doc.getElementById('seo-jsonld').textContent).sku;
  assert.equal(sku, 'KIT-4');
  const [, , params] = p.metaEventos('ViewContent')[0];
  assert.deepEqual(params.content_ids, [sku], 'id do evento = sku do JSON-LD = g:id do feed');
  assert.equal(params.value, 99.9);
  assert.equal(params.content_category, 'Kits');

  p.ctx.aplicarSeoItem({ tipo: 'produto', id: 31, nome: 'Azeite', preco: '45.50', imagens: [] });
  assert.deepEqual(p.metaEventos('ViewContent')[1][2].content_ids, ['P-31']);

  // sem rastreamento.js na página, o seo.js segue funcionando
  const ctx = { document: criarDocumento(''), API_BASE_URL: 'http://api' };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('assets/js/seo.js'), ctx);
  assert.doesNotThrow(() => ctx.aplicarSeoItem({ tipo: 'produto', id: 1, nome: 'X', preco: 1 }));
});

test('feed do Merchant e seo.js usam os mesmos prefixos de id que o rastreamento.js', () => {
  const feed = readFileSync(path.resolve(SITE_DIR, '..', 'server/src/controllers/seoController.js'), 'utf-8');
  assert.match(feed, /id: 'P-' \+ p\.id/);
  assert.match(feed, /id: 'KIT-' \+ k\.id/);
  assert.match(ler('assets/js/seo.js'), /\(item\.tipo === 'kit' \? 'KIT-' : 'P-'\) \+ item\.id/);
});

function montarCarrinho(rastrear) {
  const armazenamento = new Map();
  const botao = { innerHTML: 'Adicionar', style: {} };
  const ctx = {
    API_BASE_URL: 'http://api.teste',
    localStorage: {
      getItem: (k) => (armazenamento.has(k) ? armazenamento.get(k) : null),
      setItem: (k, v) => armazenamento.set(k, String(v)),
      removeItem: (k) => armazenamento.delete(k)
    },
    document: {
      getElementById: (id) => (id === 'qtdSelecionada' ? { textContent: '3' } : null),
      querySelector: (s) => (s === '.btn-add-carrinho' ? botao : null),
      addEventListener() {}
    },
    setTimeout() {},
    fetch: () => new Promise(() => {}),
    rastrear
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('assets/js/carrinho.js'), ctx);
  return { ctx, carrinho: () => JSON.parse(armazenamento.get('carrinho') || '[]') };
}

test('carrinho.js: os dois jeitos de adicionar ao carrinho disparam add_to_cart', () => {
  const chamadas = [];
  const c = montarCarrinho((nome, dados) => chamadas.push(JSON.parse(JSON.stringify([nome, dados]))));

  c.ctx.addCarrinho({ id: '7', nome: 'Pimenta Calabresa', valor: '12.50', img: '/x.png', tipo: 'produto' });
  assert.deepEqual(chamadas[0], ['add_to_cart', { itens: [{ id: '7', tipo: 'produto', nome: 'Pimenta Calabresa', preco: '12.50', quantidade: 1 }] }]);

  c.ctx._produtoAtual = { id: 4, nome: 'Kit Churrasco', valor: 80, img: '/k.png', tipo: 'kit', estoque: true };
  c.ctx.adicionarAoCarrinhoDetalhe();
  assert.deepEqual(chamadas[1], ['add_to_cart', { itens: [{ id: 4, tipo: 'kit', nome: 'Kit Churrasco', preco: 80, quantidade: 3 }] }]);

  c.ctx._produtoAtual = { id: 9, nome: 'Azeite', valor: 45, img: '/a.png', estoque: true };
  c.ctx.adicionarAoCarrinhoDetalhe();
  assert.equal(chamadas[2][1].itens[0].tipo, 'produto', 'detalhe de produto (sem tipo) conta como produto');
  assert.equal(c.carrinho().length, 3);
});

test('carrinho.js: o carrinho funciona mesmo se o rastreamento falhar ou não existir', () => {
  const quebrado = montarCarrinho(() => { throw new Error('pixel quebrado'); });
  assert.doesNotThrow(() => quebrado.ctx.addCarrinho({ id: '7', nome: 'Pimenta', valor: 10, img: '', tipo: 'produto' }));
  assert.equal(quebrado.carrinho().length, 1);

  const sem = montarCarrinho(undefined);
  assert.doesNotThrow(() => sem.ctx.addCarrinho({ id: '8', nome: 'Sal', valor: 5, img: '', tipo: 'produto' }));
  assert.equal(sem.carrinho().length, 1);
});

/* ── Política de Privacidade e CSS ── */

test('Política de Privacidade: seção de cookies com as ferramentas e como mudar a escolha', () => {
  const html = ler('pages/privacidade/index.html');
  const inicio = html.indexOf('id="cookies"');
  assert.ok(inicio !== -1, 'seção com id="cookies" (o aviso aponta para #cookies)');
  const secao = html.slice(inicio, html.indexOf('</div>', html.indexOf('data-preferencias-cookies')));
  for (const trecho of ['Google Analytics', 'Google Ads', 'Meta Pixel', 'Microsoft Clarity', 'Aceitar', 'Recusar', 'Preferências de cookies']) {
    assert.ok(secao.includes(trecho), 'a seção deve citar ' + trecho);
  }
  assert.match(secao, /<button type="button" class="botao-preferencias-cookies" data-preferencias-cookies hidden>/);
  assert.match(secao, /Não enviamos a elas seu nome, e-mail, telefone, CPF nem endereço/);
});

test('CSS do aviso: acima do WhatsApp e abaixo do carrinho/menu, e o WhatsApp sobe no celular', () => {
  assert.ok(existsSync(path.join(SITE_DIR, 'assets/css/rastreamento.css')));
  const css = ler('assets/css/rastreamento.css');
  const bloco = css.slice(css.indexOf('.banner-cookies {'), css.indexOf('}', css.indexOf('.banner-cookies {')));
  const z = Number((/z-index:\s*(\d+)/.exec(bloco) || [])[1]);
  assert.ok(z > 90 && z < 999, 'z-index entre o WhatsApp (90) e o carrinho/menu (999/1000), achei ' + z);
  assert.match(css, /body\.banner-cookies-aberto \.whatsapp-flutuante\s*\{[^}]*--banner-cookies-altura/);
  assert.match(css, /body:has\(#campoCarrinho\.ativo\) \.banner-cookies/);
  assert.match(css, /\.banner-cookies\[hidden\]/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /min-height:\s*44px/, 'botões com área de toque confortável');
});
