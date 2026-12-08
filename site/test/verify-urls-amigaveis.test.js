import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { iniciarSimuladorVercel, carregarRegras } from './helpers/vercel-sim.js';
import { TRECHO_LINKS_E_FOTOS, instalarLinksEFotos } from './helpers/config-links.js';
import { caminhoProduto, caminhoKit } from '../../server/src/utils/enderecosSite.js';

/* Endereços amigáveis /produto/<slug> e /kit/<slug>:
   - vercel.json provado num simulador da Vercel (rewrites, redirects e cabeçalhos);
   - sitemap e feed do Google: cada endereço abre a página certa (precisa da API em API_TEST_URL);
   - links do site, canonical e leitura do slug no detalhe (com a API nova e com a antiga). */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const RAIZ = path.resolve(SITE_DIR, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const VERCEL = JSON.parse(readFileSync(path.join(RAIZ, 'vercel.json'), 'utf-8'));
const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const PRODUCAO = 'https://www.casasopimenta.com.br';
const PAGINA_PRODUTO = '/site/pages/produtos/detalhe/index.html';
const PAGINA_KIT = '/site/pages/kits/detalhe/index.html';

let sim;
before(async () => {
  sim = await iniciarSimuladorVercel({
    raiz: RAIZ,
    vercel: VERCEL,
    destinosExternos: { 'https://casa-so-pimenta-api.onrender.com': API_BASE }
  });
});
after(() => sim && sim.fechar());

const pedir = (caminho, opcoes) => fetch(sim.url + caminho, { redirect: 'manual', ...opcoes });

/* ---------------------------------------------------------------- vercel.json */

test('vercel.json: /produto/:slug e /kit/:slug mostram as páginas de detalhe (rewrite, sem mudar o endereço)', () => {
  const rw = (fonte) => VERCEL.rewrites.find((r) => r.source === fonte);
  assert.equal(rw('/produto/:slug').destination, PAGINA_PRODUTO);
  assert.equal(rw('/kit/:slug').destination, PAGINA_KIT);
  assert.ok(existsSync(path.join(RAIZ, PAGINA_PRODUTO)) && existsSync(path.join(RAIZ, PAGINA_KIT)));
  for (const fonte of ['/produto/:slug/', '/kit/:slug/']) {
    const r = VERCEL.redirects.find((x) => x.source === fonte);
    assert.ok(r && r.permanent === true && r.destination === fonte.slice(0, -1), 'barra no fim redireciona: ' + fonte);
  }
  // o simulador entende todas as regras do vercel.json (senão recusaria)
  assert.doesNotThrow(() => carregarRegras(VERCEL));
});

test('simulador da Vercel: /produto/<slug> e /kit/<slug> servem o detalhe certo, com os cabeçalhos de segurança', async () => {
  const produto = await pedir('/produto/molho-de-pimenta-fogo-mineiro?utm_source=google');
  assert.equal(produto.status, 200);
  assert.match(produto.headers.get('content-type'), /text\/html/);
  const htmlProduto = await produto.text();
  assert.ok(htmlProduto.includes('/site/assets/js/detalhe.js') && !htmlProduto.includes('detalhe-kit.js'));

  const kit = await pedir('/kit/kit-churrasco-completo');
  assert.equal(kit.status, 200);
  const htmlKit = await kit.text();
  assert.ok(htmlKit.includes('/site/assets/js/detalhe-kit.js'));

  const home = await pedir('/site/pages/index.html');
  for (const nome of ['strict-transport-security', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'permissions-policy', 'content-security-policy-report-only']) {
    assert.ok(home.headers.get(nome), 'home sem ' + nome);
    assert.equal(produto.headers.get(nome), home.headers.get(nome), nome + ' igual na página do produto');
    assert.equal(kit.headers.get(nome), home.headers.get(nome), nome + ' igual na página do kit');
  }
});

test('simulador da Vercel: barra no fim redireciona (308, com a query); endereços inválidos dão 404; o antigo continua', async () => {
  const comBarra = await pedir('/produto/molho-x/?utm_source=a');
  assert.equal(comBarra.status, 308);
  assert.equal(comBarra.headers.get('location'), '/produto/molho-x?utm_source=a');
  const kitBarra = await pedir('/kit/kit-x/');
  assert.equal(kitBarra.status, 308);
  assert.equal(kitBarra.headers.get('location'), '/kit/kit-x');

  for (const caminho of ['/produto/', '/produto', '/produto/a/b', '/kit/', '/Produto/molho-x', '/produtos/molho-x']) {
    assert.equal((await pedir(caminho)).status, 404, caminho);
  }

  const antigo = await pedir(PAGINA_PRODUTO + '?id=3');
  assert.equal(antigo.status, 200);
  assert.equal((await pedir(PAGINA_KIT + '?id=1')).status, 200);
  assert.equal((await pedir('/')).headers.get('location'), '/site/pages/index.html', 'redirect da raiz continua');
});

test('páginas de detalhe só usam caminhos absolutos (funcionam em /produto/<slug> e /kit/<slug>)', () => {
  for (const pagina of [PAGINA_PRODUTO, PAGINA_KIT]) {
    const html = readFileSync(path.join(RAIZ, pagina), 'utf-8');
    const relativos = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map((m) => m[1])
      .filter((u) => !/^(\/|https?:|#|javascript:|mailto:|tel:)/.test(u));
    assert.deepEqual(relativos, [], pagina + ' tem caminho relativo');
  }
});

/* ---------------------------------------------------------------- sitemap e feed (API) */

async function abrirNoSimulador(endereco) {
  assert.ok(endereco.startsWith(PRODUCAO + '/'), endereco);
  const r = await pedir(endereco.slice(PRODUCAO.length));
  return { status: r.status, html: r.status === 200 ? await r.text() : '' };
}

test('sitemap (pelo rewrite /sitemap.xml): todo endereço abre no simulador; produtos e kits pelo endereço amigável', async () => {
  const r = await pedir('/sitemap.xml');
  assert.equal(r.status, 200, 'API em ' + API_BASE + ' está rodando?');
  const locs = [...(await r.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const produtos = locs.filter((l) => l.startsWith(PRODUCAO + '/produto/'));
  const kits = locs.filter((l) => l.startsWith(PRODUCAO + '/kit/'));
  assert.ok(produtos.length > 10 && kits.length > 0, 'sitemap sem produtos/kits amigáveis');
  for (const loc of locs) {
    const pagina = await abrirNoSimulador(loc);
    assert.equal(pagina.status, 200, loc);
    if (produtos.includes(loc)) assert.ok(pagina.html.includes('/site/assets/js/detalhe.js'), loc);
    if (kits.includes(loc)) assert.ok(pagina.html.includes('/site/assets/js/detalhe-kit.js'), loc);
  }
});

test('feed do Google (pelo rewrite /merchant-feed.xml): cada link abre o detalhe e a API acha o mesmo item pelo slug', async () => {
  const r = await pedir('/merchant-feed.xml');
  assert.equal(r.status, 200);
  const itens = [...(await r.text()).matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({
    id: /<g:id>([^<]+)<\/g:id>/.exec(m[1])[1],
    link: /<g:link>([^<]+)<\/g:link>/.exec(m[1])[1].replace(/&amp;/g, '&')
  }));
  assert.ok(itens.length > 10);
  for (const item of itens) {
    const kit = item.id.startsWith('KIT-');
    const prefixo = PRODUCAO + (kit ? '/kit/' : '/produto/');
    assert.ok(item.link.startsWith(prefixo), item.id + ' -> ' + item.link);
    const pagina = await abrirNoSimulador(item.link);
    assert.equal(pagina.status, 200, item.link);
    assert.ok(pagina.html.includes(kit ? '/site/assets/js/detalhe-kit.js' : '/site/assets/js/detalhe.js'), item.link);
    const slug = item.link.slice(prefixo.length);
    const api = await fetch(API_BASE + (kit ? '/api/kits/' : '/api/products/') + slug);
    assert.equal(api.status, 200, slug);
    assert.equal((kit ? 'KIT-' : 'P-') + (await api.json()).id, item.id, 'o slug do link leva ao mesmo item do g:id');
  }
});

/* ---------------------------------------------------------------- mesma regra no site e na API */

function contextoLinks({ ambiente = 'producao', host = 'www.casasopimenta.com.br', extra = {} } = {}) {
  const ctx = { AMBIENTE: ambiente, location: { hostname: host }, API_BASE_URL: 'http://api.teste', ...extra };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(TRECHO_LINKS_E_FOTOS, ctx);
  return ctx;
}

test('regra do slug: caminhoDetalhe (config.js) = caminhoProduto/caminhoKit da API (sitemap e feed)', () => {
  const ctx = contextoLinks();
  const slugs = ['molho', 'molho-de-pimenta-200ml', 'kit-churrasco-1733412345678', '1e3', 'a', '123', 'Molho', 'molho_x',
    'molho--x', '-molho', 'molho-', 'molho x', 'molhõ', 'a/b', 'a?b', 'x'.repeat(200), 'x'.repeat(201), '', null, undefined, 42];
  for (const slug of slugs) {
    const item = { id: 9, slug };
    assert.equal(ctx.caminhoDetalhe('produto', item, true), caminhoProduto(item), 'produto ' + JSON.stringify(slug));
    assert.equal(ctx.caminhoDetalhe('kit', item, true), caminhoKit(item), 'kit ' + JSON.stringify(slug));
  }
  assert.equal(ctx.caminhoDetalhe('produto', { id: 9, slug: 'molho' }, false), PAGINA_PRODUTO + '?id=9', 'amigavel=false força o antigo');
  assert.equal(ctx.caminhoDetalhe('kit', { id: '1/2', slug: 'Kit X' }, true), PAGINA_KIT + '?id=1%2F2', 'id codificado');
});

test('links amigáveis só onde há os rewrites da Vercel: produção e previews *.vercel.app', () => {
  const casos = [
    ['producao', 'www.casasopimenta.com.br', true],
    ['producao', 'casasopimenta.com.br', true],
    ['teste', 'casa-so-pimenta-git-x-time.vercel.app', true],
    ['teste', 'CASA-SO-PIMENTA.VERCEL.APP.', true],
    ['local', 'localhost', false],
    ['local', '127.0.0.1', false],
    ['local', 'abc123.lhr.life', false],
    ['teste', '192.168.0.10', false],
    ['teste', 'vercel.app.exemplo.com', false]
  ];
  for (const [ambiente, host, esperado] of casos) {
    const ctx = contextoLinks({ ambiente, host });
    assert.equal(ctx.ROTAS_AMIGAVEIS, esperado, host);
    assert.equal(ctx.linkProduto({ id: 5, slug: 'molho-x' }), esperado ? '/produto/molho-x' : PAGINA_PRODUTO + '?id=5', host);
    assert.equal(ctx.linkKit({ id: 2, slug: 'kit-x' }), esperado ? '/kit/kit-x' : PAGINA_KIT + '?id=2', host);
  }
});

test('nenhum script monta à mão o link do detalhe de produto/kit (todos passam por linkProduto/linkKit)', () => {
  const pasta = path.join(SITE_DIR, 'assets/js');
  for (const nome of readdirSync(pasta)) {
    if (!nome.endsWith('.js') || nome === 'config.js' || nome === 'seo.js') continue;
    const codigo = readFileSync(path.join(pasta, nome), 'utf-8');
    assert.ok(!/(produtos|kits)\/detalhe\/index\.html/.test(codigo), nome + ' monta o endereço do detalhe à mão');
  }
  for (const [arquivo, funcoes] of [['home.js', ['linkProduto(', 'linkKit(']], ['produtos.js', ['linkProduto(', 'linkKit(']], ['marca.js', ['linkProduto(']], ['detalhe.js', ['linkProduto(']], ['detalhe-kit.js', ['linkKit(']]]) {
    for (const f of funcoes) assert.ok(ler('assets/js/' + arquivo).includes(f), arquivo + ' deveria usar ' + f);
  }
});

/* ---------------------------------------------------------------- links nas listas (produção) */

test('home: cards de produto e de kit levam ao endereço amigável (produção)', () => {
  const ctx = contextoLinks({ extra: { document: { addEventListener() {} }, console } });
  vm.runInContext(ler('assets/js/home.js'), ctx);
  const card = ctx.renderProductCard({ id: 4, slug: 'molho-ardido', name: 'Molho Ardido', price: '10', stock: true, is_active: 1, image_url: 'http://localhost:4000/quadrada.png' });
  assert.ok(card.includes('data-href="/produto/molho-ardido"'));
  assert.ok(card.includes('<a class="cartao-link" href="/produto/molho-ardido">Molho Ardido</a>'));
  const semSlugLimpo = ctx.renderProductCard({ id: 4, slug: 'Molho Ardido', name: 'X', price: '10', stock: true });
  assert.ok(semSlugLimpo.includes('href="' + PAGINA_PRODUTO + '?id=4"'), 'slug fora do padrão usa o endereço antigo');
});

function rodarProdutos({ categoria = 'kits', produtos = [], kits = [] } = {}) {
  const secao = { dataset: { categoria }, innerHTML: '', appendChild() {} };
  let pronto = null;
  const ctx = contextoLinks({
    extra: {
      document: {
        addEventListener(t, fn) { if (t === 'DOMContentLoaded') pronto = fn; },
        querySelector: (s) => (s === '.produtos-section' ? secao : null),
        createElement: () => ({ remove() {}, set innerHTML(v) {} })
      },
      IntersectionObserver: class { observe() {} disconnect() {} },
      fetch: (url) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(url.includes('/api/kits') ? kits : { products: produtos, total: produtos.length }) }),
      console
    }
  });
  vm.runInContext(ler('assets/js/produtos.js'), ctx);
  pronto();
  return secao;
}

test('categorias e página de kits: cards levam ao endereço amigável (produção)', async () => {
  const secao = rodarProdutos({
    produtos: [{ id: 3, slug: 'molho-verde', name: 'Molho Verde', price: '9', stock: true, is_active: 1 }],
    kits: [{ id: 11, slug: 'kit-churrasco', name: 'Kit Churrasco', price: '59.9', stock: true, is_active: 1 }]
  });
  await esperar(5);
  assert.ok(secao.innerHTML.includes('data-href="/kit/kit-churrasco"'));
  assert.ok(secao.innerHTML.includes('href="/kit/kit-churrasco">Kit Churrasco</a>'));
  assert.ok(secao.innerHTML.includes('data-href="/produto/molho-verde"'));
  assert.ok(secao.innerHTML.includes('href="/produto/molho-verde">Molho Verde</a>'));
});

test('marcas: cards levam ao endereço amigável (produção)', async () => {
  const secao = { innerHTML: '' };
  let pronto = null;
  const ctx = contextoLinks({
    host: 'www.casasopimenta.com.br',
    extra: {
      document: {
        head: { querySelector: () => null, appendChild() {} },
        addEventListener(t, fn) { if (t === 'DOMContentLoaded') pronto = fn; },
        querySelector: (s) => (s === '.produtos-section' ? secao : null),
        getElementById: () => null,
        createElement: () => ({ setAttribute() {} })
      },
      URLSearchParams,
      MARCAS: [{ slug: 'mendez', nome: 'Mendez', logo: '/x.webp' }],
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ products: [{ id: 8, slug: 'azeite-mendez', name: 'Azeite - Mendez', price: '30', stock: true, is_active: 1 }] }) })
    }
  });
  ctx.location.search = '?marca=mendez';
  vm.runInContext(ler('assets/js/marca.js'), ctx);
  pronto();
  await esperar(5);
  assert.ok(secao.innerHTML.includes('data-href="/produto/azeite-mendez"'));
  assert.ok(secao.innerHTML.includes('href="/produto/azeite-mendez">Azeite - Mendez</a>'));
});

/* ---------------------------------------------------------------- detalhe: lê o slug do caminho */

function respostaFalsa(dados, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(dados) };
}

/* roda detalhe.js / detalhe-kit.js num endereço; rotas: [RegExp, (url) => resposta] na ordem */
function montarDetalhe({ arquivo, pathname, search = '', rotas = [], cache = {} }) {
  const chamadas = [];
  let pronto = null;
  const metas = [];
  const els = {
    'produto-detalhe': { innerHTML: 'skeleton', querySelectorAll: () => [] },
    'produtos-semelhantes': { hidden: true },
    semelhantesLista: { innerHTML: '' },
    semelhantesVerTodos: { hidden: true },
    qtdSelecionada: { textContent: '1' }
  };
  const ls = new Map(Object.entries(cache));
  const seo = [];
  const ctx = contextoLinks({
    extra: {
      document: {
        head: { querySelector: (s) => metas.find((m) => s === 'meta[name="' + m.attrs.name + '"]') || null, appendChild: (m) => metas.push(m) },
        createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }),
        addEventListener(t, fn) { if (t === 'DOMContentLoaded') pronto = fn; },
        getElementById: (id) => els[id] || null
      },
      URLSearchParams,
      localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) },
      fetch: (url) => {
        chamadas.push(url);
        const rota = rotas.find(([padrao]) => padrao.test(url));
        return rota ? Promise.resolve(rota[1](url)) : Promise.reject(new Error('sem rota: ' + url));
      },
      aplicarSeoItem: (item) => seo.push(item),
      CATEGORIAS_GRANEL_100G: [],
      PAGINAS_CATEGORIA: {},
      console
    }
  });
  ctx.location.pathname = pathname;
  ctx.location.search = search;
  vm.runInContext(ler(arquivo), ctx);
  pronto();
  return { ctx, chamadas, html: () => els['produto-detalhe'].innerHTML, lista: els.semelhantesLista, metas, seo, ls };
}

const PRODUTO = { id: 7, slug: 'molho-ardido', name: 'Molho Ardido', price: '15', stock: true, image_url: 'https://res.cloudinary.com/casa/image/upload/v1/casa-so-pimenta/m.jpg', images: [], category_name: 'Molhos' };
const KIT = { id: 3, slug: 'kit-presente', name: 'Kit Presente', price: '80', stock: true, image_url: null, items: [] };
const API = 'http://api.teste';

test('detalhe do produto em /produto/<slug>: busca pelo slug (produto e semelhantes) e mostra o produto', async () => {
  const t = montarDetalhe({
    arquivo: 'assets/js/detalhe.js', pathname: '/produto/molho-ardido',
    rotas: [
      [/\/similar/, () => respostaFalsa({ products: [{ id: 8, slug: 'molho-verde', name: 'Molho Verde', price: '9' }] })],
      [/\/api\/products\/molho-ardido$/, () => respostaFalsa(PRODUTO)]
    ]
  });
  await esperar(5);
  assert.deepEqual(t.chamadas.sort(), [API + '/api/products/molho-ardido', API + '/api/products/molho-ardido/similar?limit=8'].sort());
  assert.ok(t.html().includes('<h1>Molho Ardido</h1>'));
  assert.equal(t.seo[0].slug, 'molho-ardido', 'o seo.js recebe o slug para o canonical');
  assert.ok(t.lista.innerHTML.includes('href="/produto/molho-verde"'), 'semelhante leva ao endereço amigável');
  assert.match(t.ctx._produtoAtual.img, /\/upload\/f_auto,q_auto,c_limit,w_200\/v1\//, 'carrinho recebe a foto pequena');
  assert.ok(t.ls.has('produto_v3_molho-ardido_cache'));
});

test('detalhe do produto: ?id= continua funcionando; o caminho /produto/<slug> vale mais que um ?id= junto', async () => {
  const antigo = montarDetalhe({ arquivo: 'assets/js/detalhe.js', pathname: PAGINA_PRODUTO, search: '?id=7&categoria=molhos', rotas: [[/\/similar/, () => respostaFalsa({ products: [] })], [/\/api\/products\/7$/, () => respostaFalsa(PRODUTO)]] });
  await esperar(5);
  assert.ok(antigo.chamadas.includes(API + '/api/products/7'));
  assert.ok(antigo.html().includes('<h1>Molho Ardido</h1>'));

  const ambos = montarDetalhe({ arquivo: 'assets/js/detalhe.js', pathname: '/produto/molho-ardido', search: '?id=99', rotas: [] });
  assert.ok(ambos.chamadas.includes(API + '/api/products/molho-ardido'));
  assert.ok(!ambos.chamadas.some((u) => u.includes('/99')));

  const barra = montarDetalhe({ arquivo: 'assets/js/detalhe.js', pathname: '/produto/molho%20x/', rotas: [] });
  assert.ok(barra.chamadas.includes(API + '/api/products/molho%20x'), 'slug decodificado e codificado de novo');
});

test('detalhe do produto: slug inexistente (404) avisa e marca noindex; sem chamar a lista', async () => {
  const t = montarDetalhe({ arquivo: 'assets/js/detalhe.js', pathname: '/produto/nao-existe', rotas: [[/\/similar/, () => respostaFalsa({ message: 'x' }, 404)], [/\/api\/products\/nao-existe$/, () => respostaFalsa({ message: 'Produto não encontrado.' }, 404)]] });
  await esperar(5);
  assert.ok(t.html().includes('Produto não encontrado.'));
  assert.equal(t.metas.length, 1);
  assert.deepEqual(t.metas[0].attrs, { name: 'robots', content: 'noindex' });
  assert.ok(!t.chamadas.some((u) => u.includes('limit=1000')));
  assert.ok(!t.ls.has('produto_v3_nao-existe_cache'), 'erro não vai para o cache');
});

test('detalhe do produto com a API antiga (sem busca por slug): acha o slug na lista e os semelhantes vêm pelo id', async () => {
  const t = montarDetalhe({
    arquivo: 'assets/js/detalhe.js', pathname: '/produto/molho-ardido',
    rotas: [
      [/\/api\/products\/molho-ardido\/similar/, () => respostaFalsa({ message: 'ID de produto inválido.' }, 400)],
      [/\/api\/products\/7\/similar/, () => respostaFalsa({ products: [{ id: 8, slug: 'molho-verde', name: 'Molho Verde', price: '9' }] })],
      [/\/api\/products\/molho-ardido$/, () => respostaFalsa({ message: 'Erro ao buscar produto.' }, 500)],
      [/\/api\/products\?limit=1000$/, () => respostaFalsa({ products: [{ id: 1, slug: 'outro', name: 'Outro' }, PRODUTO], total: 2 })]
    ]
  });
  await esperar(10);
  assert.ok(t.html().includes('<h1>Molho Ardido</h1>'));
  assert.ok(t.chamadas.includes(API + '/api/products/7/similar?limit=8'), 'semelhantes de novo pelo id');
  assert.ok(t.lista.innerHTML.includes('Molho Verde'));

  const sumiu = montarDetalhe({ arquivo: 'assets/js/detalhe.js', pathname: '/produto/sumiu', rotas: [[/\/similar/, () => respostaFalsa({}, 400)], [/\/api\/products\/sumiu$/, () => respostaFalsa({}, 500)], [/limit=1000/, () => respostaFalsa({ products: [PRODUTO] })]] });
  await esperar(10);
  assert.ok(sumiu.html().includes('Produto não encontrado.'));

  const fora = montarDetalhe({ arquivo: 'assets/js/detalhe.js', pathname: '/produto/molho-ardido', rotas: [[/\/similar/, () => respostaFalsa({}, 500)], [/\/api\/products\/molho-ardido$/, () => respostaFalsa({}, 500)], [/limit=1000/, () => respostaFalsa({}, 500)]] });
  await esperar(10);
  assert.ok(fora.html().includes('Não foi possível carregar o produto.'));
});

test('detalhe do kit em /kit/<slug>: busca pelo slug; com a API antiga acha o slug na lista de kits', async () => {
  const t = montarDetalhe({ arquivo: 'assets/js/detalhe-kit.js', pathname: '/kit/kit-presente', rotas: [[/\/similar/, () => respostaFalsa({ kits: [{ id: 4, slug: 'kit-doce', name: 'Kit Doce', price: '30' }] })], [/\/api\/kits\/kit-presente$/, () => respostaFalsa(KIT)]] });
  await esperar(5);
  assert.ok(t.chamadas.includes(API + '/api/kits/kit-presente'));
  assert.ok(t.chamadas.includes(API + '/api/kits/kit-presente/similar?limit=8'));
  assert.ok(t.html().includes('<h1>Kit Presente</h1>'));
  assert.equal(t.seo[0].slug, 'kit-presente');
  assert.ok(t.lista.innerHTML.includes('href="/kit/kit-doce"'));

  const antiga = montarDetalhe({
    arquivo: 'assets/js/detalhe-kit.js', pathname: '/kit/kit-presente',
    rotas: [
      [/\/api\/kits\/kit-presente\/similar/, () => respostaFalsa({ message: 'ID de kit inválido.' }, 400)],
      [/\/api\/kits\/3\/similar/, () => respostaFalsa({ kits: [] })],
      [/\/api\/kits\/kit-presente$/, () => respostaFalsa({ message: 'invalid input syntax' }, 500)],
      [/\/api\/kits$/, () => respostaFalsa([{ id: 9, slug: 'outro', name: 'Outro' }, KIT])]
    ]
  });
  await esperar(10);
  assert.ok(antiga.html().includes('<h1>Kit Presente</h1>'));
  assert.ok(antiga.chamadas.includes(API + '/api/kits/3/similar?limit=8'));

  const inexistente = montarDetalhe({ arquivo: 'assets/js/detalhe-kit.js', pathname: '/kit/nao-existe', rotas: [[/\/similar/, () => respostaFalsa({}, 404)], [/\/api\/kits\/nao-existe$/, () => respostaFalsa({ message: 'Kit não encontrado.' }, 404)]] });
  await esperar(5);
  assert.ok(inexistente.html().includes('Kit não encontrado.'));
  assert.deepEqual(inexistente.metas[0].attrs, { name: 'robots', content: 'noindex' });
});

/* ---------------------------------------------------------------- canonical (seo.js) */

function rodarSeo(item, { ambiente = 'local', host = 'localhost' } = {}) {
  const nodes = [];
  const criar = (tag) => ({ tag, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } });
  const head = {
    querySelector(sel) {
      const meta = /^meta\[(name|property)="([^"]+)"\]$/.exec(sel);
      if (meta) return nodes.find((n) => n.tag === 'meta' && n.attrs[meta[1]] === meta[2]) || null;
      if (sel === 'link[rel="canonical"]') return nodes.find((n) => n.tag === 'link' && n.rel === 'canonical') || null;
      return null;
    },
    appendChild: (n) => nodes.push(n)
  };
  const ctx = contextoLinks({ ambiente, host, extra: { document: { head, title: '', createElement: criar, getElementById: (id) => nodes.find((n) => n.id === id) || null } } });
  vm.runInContext(ler('assets/js/seo.js'), ctx);
  ctx.aplicarSeoItem(item);
  const meta = (k) => nodes.find((n) => n.tag === 'meta' && n.attrs.property === k).attrs.content;
  return {
    canonical: nodes.find((n) => n.rel === 'canonical').href,
    ogUrl: meta('og:url'),
    jsonld: JSON.parse(nodes.find((n) => n.id === 'seo-jsonld').textContent)
  };
}

test('seo.js: canonical, og:url e JSON-LD no endereço amigável de produção, mesmo aberto pelo ?id= ou no local', () => {
  const p = rodarSeo({ tipo: 'produto', id: 7, slug: 'molho-ardido', nome: 'Molho', preco: '15', estoque: true, imagens: [] });
  assert.equal(p.canonical, PRODUCAO + '/produto/molho-ardido');
  assert.equal(p.ogUrl, p.canonical);
  assert.equal(p.jsonld.offers.url, p.canonical);
  assert.equal(p.jsonld.sku, 'P-7', 'sku (= g:id do feed e id dos pixels) não muda');

  const k = rodarSeo({ tipo: 'kit', id: 3, slug: 'kit-presente', nome: 'Kit', preco: '80', imagens: [] }, { ambiente: 'producao', host: 'www.casasopimenta.com.br' });
  assert.equal(k.canonical, PRODUCAO + '/kit/kit-presente');
  assert.equal(k.jsonld.sku, 'KIT-3');

  const semSlug = rodarSeo({ tipo: 'produto', id: 7, slug: 'Molho Ardido', nome: 'Molho', preco: '15', imagens: [] });
  assert.equal(semSlug.canonical, PRODUCAO + PAGINA_PRODUTO + '?id=7', 'slug fora do padrão: canonical no endereço antigo (o mesmo do sitemap)');
});

/* ---------------------------------------------------------------- testes antigos continuam valendo fora da Vercel */

test('fora da Vercel (local) os contextos dos outros testes continuam no endereço antigo', () => {
  const ctx = { location: { search: '' } };
  ctx.window = ctx;
  vm.createContext(ctx);
  instalarLinksEFotos(ctx);
  assert.equal(ctx.ROTAS_AMIGAVEIS, false);
  assert.equal(ctx.linkProduto({ id: 1, slug: 'x' }), PAGINA_PRODUTO + '?id=1');
});
