import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { iniciarSimuladorVercel } from './helpers/vercel-sim.js';
import {
  lerOpcoes, escAttr, jsonNoHtml, htmlDaPaginaItem, inserirAntesDoConfig, carregarRegrasDoSite, gerar, gravar,
  API_PRODUCAO, API_TESTE
} from '../../scripts/gerar-paginas.mjs';

/* Páginas prontas (scripts/gerar-paginas.mjs, roda na publicação da Vercel): regras puras, geração contra
   a API local (API_TEST_URL), o simulador da Vercel servindo a página pronta antes do rewrite e a leitura
   dos dados embutidos no navegador (config.js, home.js). */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(__dirname, '../..');
const SCRIPT = path.join(RAIZ, 'scripts/gerar-paginas.mjs');
const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const VERCEL = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf-8'));
const ler = (rel) => fs.readFileSync(path.join(RAIZ, rel), 'utf-8');

function jsonEmbutido(html, id) {
  const m = new RegExp('<script type="application/json" id="' + id + '">([\\s\\S]*?)</script>').exec(html);
  return m ? JSON.parse(m[1]) : null;
}
function meta(html, chave) {
  const m = new RegExp('<meta (?:property|name)="' + chave.replace(/[.:]/g, '\\$&') + '" content="([^"]*)"').exec(html);
  return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null;
}

/* ---------------------------------------------------------------- opções e texto seguro */

test('opções: produção usa a API de produção e é obrigatória; preview usa a de teste; fora da Vercel exige --saida', () => {
  const prod = lerOpcoes([], { VERCEL: '1', VERCEL_ENV: 'production' });
  assert.equal(prod.api, API_PRODUCAO);
  assert.equal(prod.obrigatorio, true);
  assert.equal(prod.saida, RAIZ);
  const prev = lerOpcoes([], { VERCEL: '1', VERCEL_ENV: 'preview' });
  assert.equal(prev.api, API_TESTE);
  assert.equal(prev.obrigatorio, false);
  const local = lerOpcoes([], {});
  assert.equal(local.saida, null, 'fora da Vercel nunca grava no projeto sem --saida');
  assert.equal(lerOpcoes(['--saida', '/tmp/x', '--api', 'http://a.b/'], {}).api, 'http://a.b');
  assert.equal(lerOpcoes([], { GERAR_PAGINAS: '0' }).pular, true);
});

test('texto seguro: atributos escapados e JSON embutido não fecha a tag <script>', () => {
  assert.equal(escAttr('a"b<c>&\'d'), 'a&quot;b&lt;c&gt;&amp;&#39;d');
  const perigoso = { d: '</script><script>alert(1)</script><!-- \u2028' };
  const texto = jsonNoHtml(perigoso);
  assert.ok(!/<\/script|<!--/i.test(texto));
  assert.deepEqual(JSON.parse(texto), perigoso);
});

test('página do item: título, etiquetas de compartilhamento, canonical, JSON-LD e dados embutidos', () => {
  const regras = carregarRegrasDoSite(API_PRODUCAO);
  const kit = { id: 7, slug: 'kit-de-natal', name: 'Kit "Natal" <Especial>', description: 'Castanhas </script><script>alert(1)</script> e frutas', price: '61.90', stock: true, image_url: 'https://res.cloudinary.com/x/kit.jpg', is_active: 1, items: [] };
  const html = htmlDaPaginaItem(ler('site/pages/kits/detalhe/index.html'), 'kit', kit, regras.seo('kit', kit));
  assert.match(html, /<title>Kit &quot;Natal&quot; &lt;Especial&gt; \| Casa Só Pimenta<\/title>/);
  assert.equal(meta(html, 'og:title'), 'Kit "Natal" <Especial> | Casa Só Pimenta');
  assert.equal(meta(html, 'og:image'), 'https://res.cloudinary.com/x/kit.jpg');
  assert.equal(meta(html, 'og:url'), 'https://www.casasopimenta.com.br/kit/kit-de-natal');
  assert.equal(meta(html, 'product:price:amount'), '61.90');
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.casasopimenta\.com\.br\/kit\/kit-de-natal">/);
  assert.equal((html.match(/<script>alert/g) || []).length, 0, 'descrição não injeta script');
  const ld = JSON.parse(/<script type="application\/ld\+json" id="seo-jsonld">([\s\S]*?)<\/script>/.exec(html)[1]);
  assert.equal(ld.sku, 'KIT-7');
  assert.equal(ld.offers.price, '61.90');
  const embutido = jsonEmbutido(html, 'item-pronto');
  assert.equal(embutido.tipo, 'kit');
  assert.deepEqual(embutido.item, kit);
  assert.equal((html.match(/og:title/g) || []).length, 1, 'uma etiqueta de cada (o bloco SEO do modelo foi trocado)');
  assert.ok(html.indexOf('id="item-pronto"') < html.indexOf('/site/assets/js/config.js'), 'dados antes dos scripts');
});

test('endereço amigável: só slug limpo ganha página pronta (o resto continua no endereço por id)', () => {
  const regras = carregarRegrasDoSite(API_PRODUCAO);
  assert.equal(regras.enderecoAmigavel('kit', { id: 1, slug: 'kit-de-natal' }), '/kit/kit-de-natal');
  assert.equal(regras.enderecoAmigavel('produto', { id: 1, slug: 'molho-ardido' }), '/produto/molho-ardido');
  for (const slug of ['Kit De Natal', '2024', '', null, 'kit_natal']) {
    assert.equal(regras.enderecoAmigavel('kit', { id: 1, slug }), null, String(slug));
  }
});

test('inserirAntesDoConfig recusa página sem o config.js (não publica página quebrada)', () => {
  assert.throws(() => inserirAntesDoConfig('<html></html>', 'x', {}), /config\.js/);
});

/* ---------------------------------------------------------------- navegador: dados embutidos */

test('config.js: itemPronto só devolve o item do mesmo endereço; mudouParaOCliente olha preço, estoque, fotos...', () => {
  const dados = { tipo: 'kit', item: { id: 5, slug: 'kit-de-natal', name: 'Kit', price: '10.00', stock: true } };
  const ctx = {
    location: { hostname: 'www.casasopimenta.com.br', pathname: '/', search: '', hash: '' },
    document: { getElementById: (id) => (id === 'item-pronto' ? { textContent: JSON.stringify(dados) } : null) },
    console: { log() {}, warn() {}, error() {} }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('site/assets/js/config.js'), ctx);
  assert.equal(ctx.itemPronto('kit', 'kit-de-natal').id, 5);
  assert.equal(ctx.itemPronto('kit', '5').id, 5);
  assert.equal(ctx.itemPronto('kit', 'outro-kit'), null);
  assert.equal(ctx.itemPronto('produto', 'kit-de-natal'), null);
  const base = dados.item;
  assert.equal(ctx.mudouParaOCliente(base, Object.assign({}, base, { updated_at: 'x' })), false, 'campo invisível não redesenha');
  assert.equal(ctx.mudouParaOCliente(base, Object.assign({}, base, { price: '12.00' })), true);
  assert.equal(ctx.mudouParaOCliente(base, Object.assign({}, base, { stock: false })), true);
});

test('home.js: sem catálogo guardado, o catálogo da página pronta aparece na hora e a API confere depois', async () => {
  const kits = [{ id: 3, name: 'Kit Pronto', price: 20, stock: true, items: [] }];
  const pronto = { gerado_em: '2026-12-25T00:00:00Z', dados: { home_kits: kits, home_banners: [], home_destaques: { products: [] } } };
  const chamadas = [];
  const el = (extra = {}) => ({ innerHTML: 'cartao-skeleton', style: {}, classList: { add() {}, remove() {} }, addEventListener() {}, querySelectorAll: () => [], ...extra });
  const els = { slides: el({ parentElement: el() }), anterior: el(), proximo: el(), 'destaques-section': el(), 'cartoes-section': el({ parentElement: el() }),
    'catalogo-pronto': { textContent: JSON.stringify(pronto) } };
  let pronta = null;
  const ctx = {
    document: { addEventListener(t, fn) { if (t === 'DOMContentLoaded') pronta = fn; }, getElementById: (id) => els[id] || null, querySelector: () => el() },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: (url) => { chamadas.push(url); return new Promise(() => {}); }, // API dormindo: nunca responde
    imgUrl: (p) => p || '/x.png', imgAtributos: () => ' src="/x.png"', linkKit: (k) => '/kit/' + k.id, linkProduto: (p) => '/produto/' + p.id,
    IntersectionObserver: class { constructor(cb) { this.cb = cb; } observe() { this.cb([{ isIntersecting: true }]); } disconnect() {} },
    setInterval: () => 0, clearInterval() {}, API_BASE_URL: 'http://api.teste', console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('site/assets/js/home.js'), ctx);
  pronta();
  assert.match(els['cartoes-section'].innerHTML, /Kit Pronto/, 'kits na tela sem a API');
  assert.ok(chamadas.some((u) => u.includes('/api/kits')), 'e a API é consultada');
});

/* ---------------------------------------------------------------- geração contra a API local */

let saida = null;
let sim = null;
let resultado = null;

before(async () => {
  saida = fs.mkdtempSync(path.join(os.tmpdir(), 'paginas-prontas-'));
  resultado = await gerar({ api: API_BASE, prazoApiMs: 20000 });
  gravar(resultado.arquivos, saida);
  // a API "de produção" do simulador aponta para um endereço morto: o que vier de arquivo prova que é a página pronta
  sim = await iniciarSimuladorVercel({ raiz: RAIZ, vercel: VERCEL, camadas: [saida], destinosExternos: { 'https://casa-so-pimenta-api.onrender.com': 'http://127.0.0.1:9' } });
});

after(async () => {
  if (sim) await sim.fechar();
  if (saida) fs.rmSync(saida, { recursive: true, force: true });
});

test('geração: uma página por produto e kit ativos com endereço amigável, home, categorias, sitemap e feed', async () => {
  const regras = carregarRegrasDoSite(API_BASE);
  const lista = (await (await fetch(API_BASE + '/api/products?limit=1000')).json()).products;
  const kits = await (await fetch(API_BASE + '/api/kits?active=true')).json();
  const esperadosP = lista.filter((p) => regras.enderecoAmigavel('produto', p));
  const esperadosK = kits.filter((k) => Number(k.is_active) !== 0 && regras.enderecoAmigavel('kit', k));
  assert.ok(esperadosP.length > 0 && esperadosK.length > 0, 'o catálogo de teste tem produtos e kits');
  for (const p of esperadosP) assert.ok(resultado.arquivos.has('produto/' + p.slug + '/index.html'), 'página de ' + p.slug);
  for (const k of esperadosK) assert.ok(resultado.arquivos.has('kit/' + k.slug + '/index.html'), 'página de ' + k.slug);
  assert.equal(resultado.resumo.produtos, esperadosP.length);
  assert.equal(resultado.resumo.kits, esperadosK.length);
  assert.ok(jsonEmbutido(resultado.arquivos.get('site/pages/index.html'), 'catalogo-pronto').dados.home_kits.length > 0);
  const molhos = jsonEmbutido(resultado.arquivos.get('site/pages/produtos/molhos/index.html'), 'categoria-pronta');
  assert.equal(molhos.categoria, 'molhos');
  assert.ok(Array.isArray(molhos.products));
  assert.ok(Array.isArray(jsonEmbutido(resultado.arquivos.get('site/pages/produtos/kits/index.html'), 'categoria-pronta').kits));
  assert.match(resultado.arquivos.get('sitemap.xml'), /^<\?xml/);
  assert.match(resultado.arquivos.get('merchant-feed.xml'), /^<\?xml/);
});

test('simulador da Vercel: /kit/<slug> serve a página pronta (sem JavaScript, como o WhatsApp lê)', async () => {
  const kit = [...resultado.arquivos.keys()].find((k) => k.startsWith('kit/'));
  const slug = kit.split('/')[1];
  const r = await fetch(sim.url + '/kit/' + slug, { redirect: 'manual' });
  assert.equal(r.status, 200);
  const html = await r.text();
  const item = jsonEmbutido(html, 'item-pronto').item;
  assert.equal(meta(html, 'og:title'), item.name + ' | Casa Só Pimenta');
  assert.notEqual(meta(html, 'og:image'), 'https://www.casasopimenta.com.br/site/imgs/logo.png');
  assert.equal(r.headers.get('content-security-policy-report-only') !== null, true, 'mesmos cabeçalhos de segurança');
});

test('simulador da Vercel: kit sem página pronta continua no modelo de sempre (rewrite); barra no fim redireciona', async () => {
  const r = await fetch(sim.url + '/kit/kit-que-nao-existe-ainda', { redirect: 'manual' });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.equal(meta(html, 'og:title'), 'Kit | Casa Só Pimenta');
  assert.equal(jsonEmbutido(html, 'item-pronto'), null);
  const barra = await fetch(sim.url + '/kit/qualquer/', { redirect: 'manual' });
  assert.equal(barra.status, 308);
});

test('simulador da Vercel: sitemap pronto servido do arquivo (sem a API)', async () => {
  const r = await fetch(sim.url + '/sitemap.xml');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<urlset/);
});

test('API fora do ar: na produção a publicação falha sem gravar nada; no preview publica sem páginas prontas', () => {
  for (const [ambiente, codigo] of [['production', 1], ['preview', 0]]) {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'paginas-falha-'));
    const r = spawnSync(process.execPath, [SCRIPT, '--saida', pasta], {
      env: Object.assign({}, process.env, { VERCEL: '1', VERCEL_ENV: ambiente, CATALOGO_API_URL: 'http://127.0.0.1:9', GERAR_PAGINAS_PRAZO_MS: '1500' }),
      encoding: 'utf-8'
    });
    assert.equal(r.status, codigo, ambiente + ': ' + r.stderr + r.stdout);
    assert.deepEqual(fs.readdirSync(pasta), [], ambiente + ': nada gravado pela metade');
    if (ambiente === 'production') assert.match(r.stderr, /site anterior continua no ar/);
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test('GERAR_PAGINAS=0 pula a geração (escape para publicar com a API fora do ar)', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--saida', os.tmpdir()], {
    env: Object.assign({}, process.env, { VERCEL: '1', VERCEL_ENV: 'production', GERAR_PAGINAS: '0' }), encoding: 'utf-8'
  });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /geração pulada/);
});

test('vercel.json: a publicação roda o gerador, sem instalar dependências, servindo a pasta do projeto', () => {
  assert.equal(VERCEL.buildCommand, 'node scripts/gerar-paginas.mjs');
  assert.equal(VERCEL.outputDirectory, '.');
  assert.ok(VERCEL.installCommand && !/npm|yarn|pnpm/.test(VERCEL.installCommand));
});
