import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { instalarLinksEFotos } from './helpers/config-links.js';

/* Kits: detalhe do kit (mesma estrutura do produto, "Pacotes de 100g", kits semelhantes),
   imagens inteiras no detalhe, cards de kit na home e na página de kits.
   Nenhum teste aqui depende da API rodando. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const contar = (s, trecho) => s.split(trecho).length - 1;

const SELO = '<p class="unidade-de-medida">Pacotes de 100g</p>';
const PAGINA_KITS = '/site/pages/produtos/kits/index.html';

/* ---------------------------------------------------------------- simulações */

function localStorageFake(inicial = {}, { cheio = false } = {}) {
  const m = new Map(Object.entries(inicial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (cheio) throw new Error('QuotaExceededError'); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    has: (k) => m.has(k),
    get: (k) => m.get(k)
  };
}

/* respostas liberadas manualmente; o padrão pode ser RegExp (as URLs do kit e dos semelhantes começam igual) */
function fetchControlado() {
  const chamadas = [];
  return {
    chamadas,
    fetch: (url) => new Promise((resolve, reject) => chamadas.push({ url, resolve, reject })),
    pendente(padrao) {
      const casa = (u) => (padrao instanceof RegExp ? padrao.test(u) : u.includes(padrao));
      const c = chamadas.find((x) => !x.feita && casa(x.url));
      assert.ok(c, 'nenhuma requisição pendente para ' + padrao + ' (feitas: ' + chamadas.map((x) => x.url).join(', ') + ')');
      c.feita = true;
      return {
        responder(dados, status = 200) { c.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(dados) }); },
        falhar() { c.reject(new Error('rede indisponível')); }
      };
    }
  };
}

function conteudoInicial(html, id) {
  const abertura = new RegExp('<(\\w+)[^>]*\\sid="' + id + '"[^>]*>').exec(html);
  assert.ok(abertura, 'elemento #' + id + ' não encontrado');
  const tag = abertura[1];
  const re = new RegExp('<' + tag + '\\b|</' + tag + '>', 'g');
  re.lastIndex = abertura.index + abertura[0].length;
  let nivel = 1;
  let m;
  while ((m = re.exec(html))) {
    nivel += m[0].startsWith('</') ? -1 : 1;
    if (nivel === 0) return html.slice(abertura.index + abertura[0].length, m.index);
  }
  throw new Error('fechamento de #' + id + ' não encontrado');
}

function trechoDoMain(rel) {
  const html = ler(rel);
  return html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
}

/* executa detalhe-kit.js (ou detalhe.js) com um DOM mínimo */
function montarDetalhe({ arquivo = 'assets/js/detalhe-kit.js', pagina = 'pages/kits/detalhe/index.html', id = '7', cache = {}, storage = null } = {}) {
  const api = fetchControlado();
  let onDomReady = null;
  const els = {
    'produto-detalhe': { innerHTML: conteudoInicial(ler(pagina), 'produto-detalhe'), querySelectorAll: () => [] },
    'produtos-semelhantes': { hidden: true },
    semelhantesLista: { innerHTML: '' },
    semelhantesVerTodos: { hidden: false, href: PAGINA_KITS, textContent: 'Ver todos os kits →' },
    qtdSelecionada: { textContent: '1' }
  };
  const ls = storage || localStorageFake(cache);
  const ctx = {
    document: {
      title: '',
      addEventListener(t, fn) { if (t === 'DOMContentLoaded') onDomReady = fn; },
      getElementById: (x) => els[x] || null
    },
    location: { search: id === null ? '' : '?id=' + id },
    URLSearchParams,
    localStorage: ls,
    fetch: api.fetch,
    imgUrl: (p) => p || '/site/imgs/logo.png',
    API_BASE_URL: 'http://api.teste',
    CATEGORIAS_GRANEL_100G: ['temperos'],
    PAGINAS_CATEGORIA: { temperos: '/site/pages/produtos/temperos/index.html' },
    console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  instalarLinksEFotos(ctx);
  vm.runInContext(ler(arquivo), ctx);
  onDomReady();
  return { api, ls, ctx, doc: ctx.document, kit: els['produto-detalhe'], secao: els['produtos-semelhantes'], lista: els.semelhantesLista, verTodos: els.semelhantesVerTodos, qtd: els.qtdSelecionada };
}

const SIMILAR = /\/api\/kits\/[^/]+\/similar\?limit=8$/;
const KIT = /\/api\/kits\/[^/]+$/;

const KIT_OK = {
  id: 7, name: 'Kit Churrasco', price: '59.90', stock: true, image_url: '/k7.jpg', description: 'Seleção para o churrasco.',
  items: [
    { custom_name: 'Tempero para Churrasco', quantity: '100.00', unit: 'g' },
    { custom_name: 'Azeite', quantity: '1.00', unit: 'un' },
    { custom_name: 'Sal de Parrilla', quantity: null, unit: null }
  ]
};
const KIT_ESGOTADO = { ...KIT_OK, stock: false };

const SEMELHANTES = {
  kits: [
    { id: 11, name: 'Kit Pimentas', price: '69.90', image_url: '/k11.jpg', stock: true },
    { id: 12, name: 'Kit Doces', price: '39.90', image_url: null, stock: true }
  ]
};

/* sequência de blocos da coluna de informações, na ordem em que aparecem no HTML */
function blocosDaInfo(html) {
  const info = html.slice(html.indexOf('class="produto-detalhe-info"'));
  const tokens = [];
  const re = /<h1>|class="(produto-categoria|div-preço-e-qual-unidade|produto-preco|unidade-de-medida|produto-estoque|produto-acoes|btn-add-carrinho|link-semelhantes|produto-ingredientes|produto-descricao|btn-voltar)"/g;
  let m;
  while ((m = re.exec(info))) tokens.push(m[1] || 'h1');
  return tokens;
}

async function renderizarKit(kit, opcoes) {
  const t = montarDetalhe(opcoes);
  t.api.pendente(KIT).responder(kit);
  await esperar(0);
  return t;
}

async function renderizarProduto(produto) {
  const t = montarDetalhe({ arquivo: 'assets/js/detalhe.js', pagina: 'pages/produtos/detalhe/index.html' });
  t.api.pendente(/\/api\/products\/[^/]+$/).responder(produto);
  await esperar(0);
  return t;
}

/* ---------------------------------------------------------------- HTML e CSS */

test('HTML do kit: seção "Kits semelhantes" no <main>, depois do kit, escondida até ter resultado', () => {
  const main = trechoDoMain('pages/kits/detalhe/index.html');
  const posKit = main.indexOf('id="produto-detalhe"');
  const posSecao = main.indexOf('id="produtos-semelhantes"');
  assert.ok(posKit !== -1 && posSecao > posKit, 'seção deve vir depois do kit');
  assert.match(main, /<section id="produtos-semelhantes" class="semelhantes" aria-labelledby="semelhantesTitulo" hidden>/);
  assert.match(main, /<h2 id="semelhantesTitulo">Kits semelhantes<\/h2>/);
  assert.match(main, /<a id="semelhantesVerTodos" class="semelhantes-ver-todos" href="\/site\/pages\/produtos\/kits\/index\.html">Ver todos os kits →<\/a>/);
  assert.match(main, /<div id="semelhantesLista" class="semelhantes-lista"><\/div>/);
  assert.ok(main.includes('produto-detalhe-skeleton'), 'skeleton do kit continua no HTML');
});

test('HTML do kit: config.js (imgUrl e URL da API) carrega antes do detalhe-kit.js', () => {
  const html = ler('pages/kits/detalhe/index.html');
  assert.ok(html.indexOf('/assets/js/config.js') < html.indexOf('/assets/js/detalhe-kit.js'));
});

function regra(css, seletor) {
  const i = css.indexOf('\n' + seletor + ' {');
  assert.ok(i !== -1, 'regra ' + seletor + ' não encontrada');
  return css.slice(i, css.indexOf('}', i));
}

test('CSS: imagem principal e miniaturas do detalhe aparecem inteiras (contain), nunca cortadas nem esticadas', () => {
  const css = ler('assets/css/detalhe.css');
  for (const sel of ['.produto-detalhe-img img', '.produto-miniatura img']) {
    const r = regra(css, sel);
    assert.match(r, /object-fit: contain/, sel + ' deve usar contain');
    assert.match(r, /width: 100%/);
    assert.match(r, /height: 100%/);
  }
  assert.ok(!/\.produto-(detalhe-img|miniatura) img \{[^}]*object-fit: cover/.test(css), 'nenhuma imagem do detalhe pode usar cover');
  // folga interna: as pontas da foto não encostam nos cantos arredondados
  assert.match(regra(css, '.produto-detalhe-img'), /padding: 12px/);
  assert.match(regra(css, '.produto-miniatura'), /padding: 3px/);
});

test('CSS: moldura da imagem e skeleton têm a mesma altura (nada pula quando a foto carrega)', () => {
  const css = ler('assets/css/detalhe.css');
  const alturaDesktop = 'height: min(550px, 70vh)';
  assert.ok(regra(css, '.produto-detalhe-img').includes(alturaDesktop));
  assert.ok(regra(css, '.skeleton-detalhe-img').includes(alturaDesktop));
  const mobile = css.slice(css.indexOf('@media (max-width: 900px)'));
  assert.match(mobile, /\.produto-detalhe-img,\s*\.skeleton-detalhe-img \{[^}]*height: min\(90vw, 60vh\)/, 'no celular os dois usam a mesma altura, que cabe na tela');
});

test('CSS: selo dos kits na home ao lado do preço, e aviso de indisponível cobre o card na listagem', () => {
  assert.match(ler('assets/css/home.css'), /\.cartao-valor p\.unidade-de-medida\{[^}]*color: var\(--cor-cinza-texto-secundario\)/);
  assert.match(regra(ler('assets/css/produtos.css'), '.cartao.indisponivel .overlay-indisponivel'), /height: auto/);
});

/* ---------------------------------------------------------------- detalhe do kit: estrutura */

test('detalhe do kit: mesma estrutura e ordem do detalhe do produto', async () => {
  const kit = await renderizarKit(KIT_OK);
  const produto = await renderizarProduto({ id: 7, name: 'Pimenta', price: '10', stock: true, category_slug: 'temperos', category_name: 'Temperos', ingredients: 'sal, pimenta', images: [] });
  const esperado = ['produto-categoria', 'h1', 'div-preço-e-qual-unidade', 'produto-preco', 'unidade-de-medida', 'produto-estoque', 'produto-acoes', 'btn-add-carrinho', 'produto-ingredientes', 'produto-descricao', 'btn-voltar'];
  assert.deepEqual(blocosDaInfo(produto.kit.innerHTML), esperado, 'referência: ordem do produto');
  assert.deepEqual(blocosDaInfo(kit.kit.innerHTML), esperado);

  const html = kit.kit.innerHTML;
  const galeria = html.indexOf('class="produto-galeria"');
  assert.ok(galeria !== -1 && galeria < html.indexOf('class="produto-detalhe-img"') && html.indexOf('class="produto-detalhe-img"') < html.indexOf('id="produtoImagemPrincipal"'), 'galeria > moldura > imagem');
  assert.ok(html.indexOf('id="produtoImagemPrincipal"') < html.indexOf('class="produto-detalhe-info"'), 'imagem antes das informações');
});

test('detalhe do kit esgotado: mesma ordem do produto esgotado, com o link para os semelhantes', async () => {
  const kit = await renderizarKit(KIT_ESGOTADO);
  const produto = await renderizarProduto({ id: 7, name: 'Pimenta', price: '10', stock: false, category_slug: 'temperos', ingredients: 'sal', images: [] });
  assert.deepEqual(blocosDaInfo(kit.kit.innerHTML), blocosDaInfo(produto.kit.innerHTML));
  assert.ok(kit.kit.innerHTML.includes('<a href="#produtos-semelhantes" class="link-semelhantes">Ver opções semelhantes disponíveis ↓</a>'));
  assert.match(kit.kit.innerHTML, /<button class="btn-add-carrinho" onclick="adicionarAoCarrinhoDetalhe\(\)" disabled[^>]*>[\s\S]*Indisponível/);
  assert.match(kit.kit.innerHTML, /class="estoque-indisponivel">Indisponível</);
});

test('detalhe do kit: categoria "Kits", preço com "Pacotes de 100g" ao lado, itens e descrição', async () => {
  const { kit } = await renderizarKit(KIT_OK);
  const html = kit.innerHTML;
  assert.ok(html.includes('<span class="produto-categoria">Kits</span>'));
  assert.ok(html.includes('<h1>Kit Churrasco</h1>'));
  assert.match(html, /<div class="div-preço-e-qual-unidade">\s*<p class="produto-preco">R\$ 59,90<\/p>\s*<p class="unidade-de-medida">Pacotes de 100g<\/p>\s*<\/div>/);
  assert.equal(contar(html, 'Pacotes de 100g'), 1);
  assert.ok(html.includes('<h3>Itens do kit</h3>'));
  assert.ok(!html.includes('Ingredientes'));
  assert.ok(html.includes('<li>Tempero para Churrasco (100g)</li>'), 'quantidade sem zeros e unidade colada');
  assert.ok(html.includes('<li>Azeite (1 un)</li>'));
  assert.ok(html.includes('<li>Sal de Parrilla</li>'), 'sem quantidade cadastrada: só o nome');
  assert.ok(html.includes('<p>Seleção para o churrasco.</p>'));
  assert.ok(html.includes('<a href="javascript:history.back()" class="btn-voltar">← Voltar</a>'));
  assert.ok(!html.includes('link-semelhantes'), 'kit disponível não ganha o link de esgotado');
  assert.ok(html.includes('decoding="async"'));
});

test('detalhe do kit: sem itens não mostra a lista; o selo de 100g aparece em todo kit', async () => {
  const { kit } = await renderizarKit({ id: 7, name: 'Kit Simples', price: 20, stock: 1, items: [] });
  assert.ok(!kit.innerHTML.includes('Itens do kit'));
  assert.ok(kit.innerHTML.includes(SELO));
});

test('detalhe do kit: nome, itens, descrição e URL da imagem vindos da API são escapados', async () => {
  const { kit } = await renderizarKit({
    id: 7, name: '<img src=x onerror=alert(1)>', price: 1, stock: true, image_url: '/a.jpg" onerror="alert(2)',
    description: '<script>alert(3)</script>', items: [{ custom_name: '<b>x</b>', quantity: 1, unit: '<i>' }]
  });
  assert.ok(!kit.innerHTML.includes('<img src=x'));
  assert.ok(!kit.innerHTML.includes('<script>'));
  assert.ok(!kit.innerHTML.includes('<b>x</b>'));
  assert.ok(!kit.innerHTML.includes('<i>'));
  assert.ok(!kit.innerHTML.includes('" onerror="alert(2)'));
});

test('detalhe do kit: carrinho recebe o kit (tipo kit) e os botões de quantidade existem nesta página', async () => {
  const t = await renderizarKit(KIT_OK);
  assert.equal(t.ctx._produtoAtual.tipo, 'kit');
  assert.equal(t.ctx._produtoAtual.id, 7);
  assert.equal(t.ctx._produtoAtual.estoque, true);
  // o detalhe.js (que define estas funções no produto) não é carregado na página do kit
  t.ctx.incrementarQtd();
  t.ctx.incrementarQtd();
  t.ctx.decrementarQtd();
  assert.equal(String(t.qtd.textContent), '2');
  t.ctx.decrementarQtd();
  t.ctx.decrementarQtd();
  assert.equal(String(t.qtd.textContent), '1', 'não desce de 1');
});

/* ---------------------------------------------------------------- detalhe do kit: carregamento e cache */

test('detalhe do kit: kit inexistente (404) avisa "Kit não encontrado." e não guarda o erro no cache', async () => {
  const t = montarDetalhe();
  t.api.pendente(KIT).responder({ message: 'Kit não encontrado.' }, 404);
  await esperar(0);
  assert.ok(t.kit.innerHTML.includes('Kit não encontrado.'));
  assert.ok(!t.kit.innerHTML.includes('skeleton'));
  assert.ok(!t.ls.has('kit_7_cache'));
});

test('detalhe do kit: erro do servidor ou resposta estranha mostram a mensagem de erro, sem cache', async () => {
  for (const [dados, status] of [[{ message: 'erro' }, 500], [{ message: 'estranho' }, 200], [null, 200]]) {
    const t = montarDetalhe();
    t.api.pendente(KIT).responder(dados, status);
    await esperar(0);
    assert.ok(t.kit.innerHTML.includes('Não foi possível carregar o kit.'), JSON.stringify(dados));
    assert.ok(!t.ls.has('kit_7_cache'));
  }
});

test('detalhe do kit: sucesso vai para o cache; cache válido renderiza sem buscar o kit de novo', async () => {
  const t = await renderizarKit(KIT_OK);
  assert.equal(JSON.parse(t.ls.get('kit_7_cache')).name, 'Kit Churrasco');

  const c = montarDetalhe({ cache: { kit_7_cache: JSON.stringify(KIT_OK), kit_7_timestamp: String(Date.now()) } });
  assert.ok(!c.api.chamadas.some((x) => KIT.test(x.url)));
  assert.ok(c.kit.innerHTML.includes('<h1>Kit Churrasco</h1>'));
});

for (const [nome, valor] of [
  ['corrompido', '{quebrado'],
  ['com uma resposta de erro guardada pela versão antiga', JSON.stringify({ message: 'Kit não encontrado.' })],
  ['vazio (null)', 'null']
]) {
  test('detalhe do kit: cache ' + nome + ' não quebra a página (busca de novo)', async () => {
    const t = montarDetalhe({ cache: { kit_7_cache: valor, kit_7_timestamp: String(Date.now()) } });
    assert.ok(t.api.chamadas.some((x) => KIT.test(x.url)), 'deveria buscar o kit');
    assert.ok(t.kit.innerHTML.includes('produto-detalhe-skeleton'), 'skeleton continua até a resposta');
    t.api.pendente(KIT).responder(KIT_OK);
    await esperar(0);
    assert.ok(t.kit.innerHTML.includes('<h1>Kit Churrasco</h1>'));
  });
}

test('detalhe do kit: cache vencido busca de novo; localStorage cheio não impede de mostrar', async () => {
  const v = montarDetalhe({ cache: { kit_7_cache: JSON.stringify(KIT_OK), kit_7_timestamp: String(Date.now() - 6 * 60 * 1000) } });
  assert.ok(v.api.chamadas.some((x) => KIT.test(x.url)));

  const cheio = montarDetalhe({ storage: localStorageFake({}, { cheio: true }) });
  cheio.api.pendente(KIT).responder(KIT_OK);
  cheio.api.pendente(SIMILAR).responder(SEMELHANTES);
  await esperar(0);
  assert.ok(cheio.kit.innerHTML.includes('<h1>Kit Churrasco</h1>'));
  assert.equal(contar(cheio.lista.innerHTML, 'class="semelhante-card"'), 2);
});

test('detalhe do kit: sem id na URL avisa e não busca nada', () => {
  const t = montarDetalhe({ id: null });
  assert.equal(t.api.chamadas.length, 0);
  assert.ok(t.kit.innerHTML.includes('Kit não encontrado.'));
  assert.equal(t.secao.hidden, true);
});

test('detalhe do kit: id da URL vai codificado (não monta outro caminho da API)', () => {
  const t = montarDetalhe({ id: encodeURIComponent('1/../../orders') });
  const urls = t.api.chamadas.map((c) => c.url);
  assert.ok(urls.includes('http://api.teste/api/kits/1%2F..%2F..%2Forders'), urls.join(', '));
  assert.ok(urls.includes('http://api.teste/api/kits/1%2F..%2F..%2Forders/similar?limit=8'), urls.join(', '));
});

/* ---------------------------------------------------------------- kits semelhantes */

test('semelhantes: buscados em paralelo ao kit, com skeleton enquanto isso', () => {
  const t = montarDetalhe();
  const urls = t.api.chamadas.map((c) => c.url);
  assert.ok(urls.includes('http://api.teste/api/kits/7/similar?limit=8'), urls.join(', '));
  assert.ok(urls.includes('http://api.teste/api/kits/7'), urls.join(', '));
  assert.equal(t.secao.hidden, false);
  assert.equal(contar(t.lista.innerHTML, 'semelhante-skeleton'), 4);
  assert.ok(t.lista.innerHTML.includes('aria-hidden="true"'));
});

test('semelhantes: cards no mesmo formato do produto, levando ao detalhe do kit, com "Pacotes de 100g"', async () => {
  const t = montarDetalhe();
  t.api.pendente(SIMILAR).responder(SEMELHANTES);
  await esperar(0);
  const html = t.lista.innerHTML;
  assert.equal(contar(html, 'class="semelhante-card"'), 2);
  assert.ok(!html.includes('skeleton'));
  assert.ok(html.includes('<a class="semelhante-card" href="/site/pages/kits/detalhe/index.html?id=11">'));
  assert.ok(html.includes('<img src="/k11.jpg" alt="" loading="lazy" decoding="async">'));
  assert.ok(html.includes('<span class="semelhante-nome">Kit Pimentas</span>'));
  assert.ok(html.includes('<span class="semelhante-preco">R$ 69,90</span>'));
  assert.equal(contar(html, SELO), 2, 'selo em todos os cards de kit');
  assert.ok(html.includes('src="/site/imgs/logo.png"'), 'sem imagem usa o logo');
  assert.equal(t.secao.hidden, false);
  assert.equal(t.verTodos.href, PAGINA_KITS, '"Ver todos os kits" continua apontando para a página de kits');
});

test('semelhantes: o próprio kit nunca aparece, mesmo se a API mandar; itens sem id/nome são ignorados', async () => {
  const t = montarDetalhe();
  t.api.pendente(SIMILAR).responder({ kits: [{ id: 7, name: 'Eu mesmo', price: 1 }, { id: null, name: 'Sem id' }, { id: 13 }, SEMELHANTES.kits[0]] });
  await esperar(0);
  assert.ok(!t.lista.innerHTML.includes('Eu mesmo'));
  assert.equal(contar(t.lista.innerHTML, 'class="semelhante-card"'), 1);
});

test('semelhantes: nome e imagem vindos da API são escapados (sem XSS)', async () => {
  const t = montarDetalhe();
  t.api.pendente(SIMILAR).responder({ kits: [{ id: 13, name: '<img src=x onerror=alert(1)>', price: '1', image_url: '/a.jpg" onerror="alert(2)' }] });
  await esperar(0);
  assert.ok(!t.lista.innerHTML.includes('<img src=x'));
  assert.ok(t.lista.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!t.lista.innerHTML.includes('" onerror="alert(2)'));
});

for (const [nome, resolver] of [
  ['lista vazia', (p) => p.responder({ kits: [] })],
  ['resposta sem "kits"', (p) => p.responder({ products: [{ id: 1, name: 'x' }] })],
  ['HTTP 404 (API ainda sem o endpoint)', (p) => p.responder({ message: 'Not found' }, 404)],
  ['HTTP 500', (p) => p.responder({ message: 'erro' }, 500)],
  ['falha de rede', (p) => p.falhar()]
]) {
  test('semelhantes: ' + nome + ' esconde a seção sem deixar skeleton', async () => {
    const t = montarDetalhe();
    resolver(t.api.pendente(SIMILAR));
    await esperar(0);
    assert.equal(t.secao.hidden, true);
    assert.equal(t.lista.innerHTML, '');
  });
}

test('semelhantes: erro e resposta estranha não vão para o cache; sucesso vai', async () => {
  const erro = montarDetalhe();
  erro.api.pendente(SIMILAR).responder({ message: 'erro' }, 500);
  const estranha = montarDetalhe({ id: '9' });
  estranha.api.pendente(SIMILAR).responder({ message: 'estranho' });
  const ok = montarDetalhe({ id: '8' });
  ok.api.pendente(SIMILAR).responder(SEMELHANTES);
  await esperar(0);
  assert.ok(!erro.ls.has('kits_semelhantes_v1_7_cache'));
  assert.ok(!estranha.ls.has('kits_semelhantes_v1_9_cache'));
  assert.ok(ok.ls.has('kits_semelhantes_v1_8_cache'));
  assert.ok(ok.ls.has('kits_semelhantes_v1_8_timestamp'));
});

test('semelhantes: cache válido renderiza na hora, sem buscar de novo', () => {
  const t = montarDetalhe({ cache: { kits_semelhantes_v1_7_cache: JSON.stringify(SEMELHANTES), kits_semelhantes_v1_7_timestamp: String(Date.now()) } });
  assert.ok(!t.api.chamadas.some((c) => SIMILAR.test(c.url)));
  assert.equal(contar(t.lista.innerHTML, 'class="semelhante-card"'), 2);
  assert.equal(t.secao.hidden, false);
});

for (const [nome, cache] of [
  ['vencido', { kits_semelhantes_v1_7_cache: JSON.stringify(SEMELHANTES), kits_semelhantes_v1_7_timestamp: String(Date.now() - 6 * 60 * 1000) }],
  ['corrompido', { kits_semelhantes_v1_7_cache: '{quebrado', kits_semelhantes_v1_7_timestamp: String(Date.now()) }],
  ['em outro formato', { kits_semelhantes_v1_7_cache: JSON.stringify({ products: [] }), kits_semelhantes_v1_7_timestamp: String(Date.now()) }]
]) {
  test('semelhantes: cache ' + nome + ' busca de novo (e o kit carrega normalmente)', () => {
    const t = montarDetalhe({ cache });
    assert.ok(t.api.chamadas.some((c) => SIMILAR.test(c.url)));
    assert.ok(t.api.chamadas.some((c) => KIT.test(c.url)));
  });
}

test('semelhantes: a chave de cache não colide com a dos semelhantes de produto', () => {
  // mesmo id em produto e kit: o cache de produto não pode virar sugestão de kit
  const t = montarDetalhe({ cache: { semelhantes_v1_7_cache: JSON.stringify({ products: [{ id: 1, name: 'Produto' }] }), semelhantes_v1_7_timestamp: String(Date.now()) } });
  assert.ok(t.api.chamadas.some((c) => SIMILAR.test(c.url)));
});

test('semelhantes: falha nos semelhantes não afeta o kit (e vice-versa)', async () => {
  const t = montarDetalhe();
  t.api.pendente(SIMILAR).falhar();
  t.api.pendente(KIT).responder(KIT_OK);
  await esperar(0);
  assert.ok(t.kit.innerHTML.includes('<h1>Kit Churrasco</h1>'));
  assert.equal(t.secao.hidden, true);

  const u = montarDetalhe({ id: '9' });
  u.api.pendente(KIT).falhar();
  u.api.pendente(SIMILAR).responder(SEMELHANTES);
  await esperar(0);
  assert.ok(u.kit.innerHTML.includes('Não foi possível carregar o kit.'));
  assert.equal(u.secao.hidden, false);
});

/* ---------------------------------------------------------------- home: cards de kit */

function elementoFake(extra = {}) {
  return { innerHTML: '', textContent: '', style: {}, classList: { add() {}, remove() {} }, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, ...extra };
}

async function homeComKits(kits) {
  const api = fetchControlado();
  let onDomReady = null;
  const html = ler('pages/index.html');
  const els = {
    slides: elementoFake({ parentElement: elementoFake() }),
    anterior: elementoFake(),
    proximo: elementoFake(),
    'destaques-section': elementoFake(),
    'cartoes-section': elementoFake({ innerHTML: conteudoInicial(html, 'cartoes-section'), parentElement: elementoFake() })
  };
  const ctx = {
    document: {
      addEventListener(t, fn) { if (t === 'DOMContentLoaded') onDomReady = fn; },
      getElementById: (id) => els[id] || null,
      querySelector: () => elementoFake()
    },
    localStorage: localStorageFake(),
    fetch: api.fetch,
    imgUrl: (p) => p || '/site/imgs/logo.png',
    IntersectionObserver: class { constructor(cb) { this.cb = cb; } observe() { this.cb([{ isIntersecting: true }]); } disconnect() {} },
    setInterval: () => 0,
    clearInterval() {},
    API_BASE_URL: 'http://api.teste',
    console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  instalarLinksEFotos(ctx);
  vm.runInContext(ler('assets/js/home.js'), ctx);
  onDomReady();
  api.pendente('/api/kits').responder(kits);
  await esperar(0);
  return els['cartoes-section'].innerHTML;
}

// cada card começa em <div class="cartao"> ou <div class="cartao indisponivel"> (não em cartao-valor etc.)
function cartoes(html) {
  return html.split(/<div class="cartao(?=(?: indisponivel)?")/).slice(1);
}

test('home: card de kit leva ao detalhe do kit e mostra "Pacotes de 100g" ao lado do preço', async () => {
  const html = await homeComKits([{ id: 9, name: 'Kit Churrasco', price: '59.90', stock: true, is_active: 1, items: [{ custom_name: 'Sal' }] }]);
  const [card] = cartoes(html);
  assert.ok(card.startsWith('" data-href="/site/pages/kits/detalhe/index.html?id=9">'));
  assert.ok(card.includes('<a class="cartao-link" href="/site/pages/kits/detalhe/index.html?id=9">Kit Churrasco</a>'));
  assert.ok(card.includes('<div class="cartao-valor"><p>R$</p><h3>59,90</h3>' + SELO + '</div>'), 'selo dentro do bloco do preço, depois do valor');
  assert.ok(card.includes('data-product-type="kit"'));
  assert.ok(!card.includes('indisponivel'));
});

test('home: kit esgotado segue o card de produto indisponível (sem link e sem carrinho ativo)', async () => {
  const html = await homeComKits([{ id: 9, name: 'Kit Esgotado', price: 10, stock: false, is_active: 1, items: [] }]);
  const [card] = cartoes(html);
  assert.ok(card.startsWith(' indisponivel">'));
  assert.ok(card.includes('<div class="overlay-indisponivel"><span>Indisponível</span></div>'));
  assert.ok(!card.includes('data-href'));
  assert.ok(!card.includes('data-product-id'));
  assert.match(card, /<button class="add-carrinho-botao" disabled>/);
  assert.ok(card.includes(SELO), 'selo também no kit esgotado');
});

/* ---------------------------------------------------------------- página de kits (produtos.js com data-categoria="kits") */

function montarListagem(categoria) {
  const api = fetchControlado();
  let onDomReady = null;
  let onInput = null;
  const section = { dataset: { categoria }, innerHTML: '', filhos: [], appendChild(el) { this.filhos.push(el); } };
  const input = { value: '', addEventListener(t, fn) { if (t === 'input') onInput = fn; } };
  const ctx = {
    document: {
      addEventListener(t, fn) { if (t === 'DOMContentLoaded') onDomReady = fn; },
      querySelector: (s) => (s === '.produtos-section' ? section : s === '.pesquisa' ? input : null),
      createElement() { const el = { style: {}, innerHTML: '', className: '', remove() { section.filhos = section.filhos.filter((f) => f !== el); } }; return el; }
    },
    fetch: api.fetch,
    imgUrl: (p) => p || '/site/imgs/logo.png',
    IntersectionObserver: class { constructor() {} observe() {} disconnect() {} },
    API_BASE_URL: 'http://api.teste',
    CATEGORIAS_GRANEL_100G: [],
    console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  instalarLinksEFotos(ctx);
  vm.runInContext(ler('assets/js/produtos.js'), ctx);
  onDomReady();
  return { api, section, digitar(v) { input.value = v; onInput.call(input); } };
}

const KITS_DA_LOJA = [
  { id: 11, name: 'Kit Churrasco', price: '59.90', image_url: '/k11.jpg', stock: true, is_active: 1, items: [] },
  { id: 15, name: 'Kit Esgotado', price: '99.90', image_url: '/k15.jpg', stock: false, is_active: 1, items: [] }
];

test('página de kits: lista os kits da loja (/api/kits) levando ao detalhe do kit, com "Pacotes de 100g"', async () => {
  const p = montarListagem('kits');
  assert.ok(p.api.chamadas.some((c) => c.url === 'http://api.teste/api/kits?active=true'));
  assert.ok(p.section.innerHTML.includes('cartao-skeleton'), 'skeleton até tudo chegar');
  p.api.pendente('offset=0').responder({ products: [], total: 0 });
  await esperar(0);
  assert.ok(p.section.innerHTML.includes('cartao-skeleton'), 'ainda esperando os kits: não pisca "nenhum produto"');
  p.api.pendente('/api/kits?active=true').responder(KITS_DA_LOJA);
  await esperar(0);

  const [disponivel, esgotado] = cartoes(p.section.innerHTML);
  assert.ok(disponivel.startsWith('" data-href="/site/pages/kits/detalhe/index.html?id=11">'));
  assert.ok(disponivel.includes('<h3><a class="cartao-link" href="/site/pages/kits/detalhe/index.html?id=11">Kit Churrasco</a></h3>' + SELO + '<p>R$ 59,90</p>'), 'selo no mesmo lugar do "100g" dos produtos');
  assert.ok(disponivel.includes('data-product-type="kit"'));
  assert.ok(esgotado.startsWith(' indisponivel">'));
  assert.ok(!esgotado.includes('data-href') && !esgotado.includes('data-product-id'));
  assert.ok(!p.section.innerHTML.includes('Nenhum'));
});

test('página de kits: produtos da categoria "kits" (se houver) continuam aparecendo, depois dos kits da loja', async () => {
  const p = montarListagem('kits');
  p.api.pendente('/api/kits?active=true').responder(KITS_DA_LOJA);
  p.api.pendente('offset=0').responder({ products: [{ id: 3, name: 'Cesta Produto', price: 30, stock: 2, is_active: 1, category_slug: 'kits' }], total: 1 });
  await esperar(0);
  const html = p.section.innerHTML;
  assert.ok(html.indexOf('Kit Churrasco') < html.indexOf('Cesta Produto'));
  assert.ok(html.includes('href="/site/pages/produtos/detalhe/index.html?id=3"'), 'produto continua no detalhe de produto');
});

test('página de kits: se os produtos falharem, os kits continuam; se os kits falharem, fica como antes', async () => {
  const a = montarListagem('kits');
  a.api.pendente('/api/kits?active=true').responder(KITS_DA_LOJA);
  a.api.pendente('offset=0').responder({ message: 'erro' }, 500);
  await esperar(0);
  assert.ok(a.section.innerHTML.includes('Kit Churrasco'));
  assert.ok(!a.section.innerHTML.includes('Não foi possível'));

  const b = montarListagem('kits');
  b.api.pendente('/api/kits?active=true').falhar();
  b.api.pendente('offset=0').responder({ message: 'erro' }, 500);
  await esperar(0);
  assert.ok(b.section.innerHTML.includes('Não foi possível carregar os produtos.'));

  const c = montarListagem('kits');
  c.api.pendente('/api/kits?active=true').responder({ message: 'erro' }, 500);
  c.api.pendente('offset=0').responder({ products: [], total: 0 });
  await esperar(0);
  assert.ok(c.section.innerHTML.includes('Nenhum kit encontrado.'));
});

test('página de kits: a pesquisa filtra os kits pelo nome', async () => {
  const p = montarListagem('kits');
  p.api.pendente('/api/kits?active=true').responder(KITS_DA_LOJA);
  p.api.pendente('offset=0').responder({ products: [], total: 0 });
  await esperar(0);
  p.digitar('churras');
  assert.equal(cartoes(p.section.innerHTML).length, 1);
  assert.ok(p.section.innerHTML.includes('Kit Churrasco'));
  p.digitar('nada disso');
  assert.ok(p.section.innerHTML.includes('Nenhum kit encontrado.'));
  p.digitar('');
  assert.equal(cartoes(p.section.innerHTML).length, 2);
});

test('outras categorias não buscam kits nem mostram o selo de kit', async () => {
  const p = montarListagem('molhos');
  assert.ok(!p.api.chamadas.some((c) => c.url.includes('/api/kits')));
  p.api.pendente('offset=0').responder({ products: [{ id: 1, name: 'Molho', price: 10, stock: 1, is_active: 1, category_slug: 'molhos' }], total: 1 });
  await esperar(0);
  assert.ok(!p.section.innerHTML.includes('Pacotes de 100g'));
  assert.equal(p.api.chamadas.length, 1);
});
