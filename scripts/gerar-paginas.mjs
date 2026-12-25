#!/usr/bin/env node
/* =============================================
   PÁGINAS PRONTAS — roda na publicação da Vercel (vercel.json: "buildCommand")

   Por que: o site é estático e busca o catálogo na API (Render). Com a API dormindo, a primeira visita
   esperava ~30 s; e o WhatsApp, o Instagram e o Facebook não executam JavaScript, então o link de um kit
   mostrava só "Kit | Casa Só Pimenta" e o logo.

   O que gera (na pasta de saída; na Vercel, a própria pasta do projeto, só no servidor de build):
   - /produto/<slug>/index.html e /kit/<slug>/index.html: a página de detalhe de sempre com título,
     descrição, foto e preço nas etiquetas de compartilhamento (og:*), canonical e dados do Google
     (JSON-LD), e os dados do item em <script type="application/json" id="item-pronto"> — o navegador
     desenha na hora e a API confere depois. A Vercel serve o arquivo antes do rewrite do vercel.json;
     produto sem página pronta (novo, slug fora do padrão) continua caindo no rewrite de sempre;
   - home e páginas de categoria com o catálogo do momento dentro (catalogo-pronto / categoria-pronta);
   - /sitemap.xml e /merchant-feed.xml prontos (sem depender da API acordada quando o Google passa);
   - /paginas-prontas.json com o resumo da geração.
   As regras de endereço e de SEO são as do próprio site: este script roda o config.js e o seo.js.

   Espera a API acordar por até 5 minutos (na publicação da produção o Render costuma estar reiniciando a
   API ao mesmo tempo). Se a API não responder: na produção a publicação FALHA (a Vercel mantém o site anterior no ar, com as
   páginas prontas dele); nos previews, publica sem páginas prontas. GERAR_PAGINAS=0 pula a geração.
   Nada é gravado pela metade: tudo é montado na memória e só então escrito.

   Uso local: node scripts/gerar-paginas.mjs --api http://localhost:3333 --saida /tmp/saida
   ============================================= */

import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const API_PRODUCAO = 'https://casa-so-pimenta-api.onrender.com';
export const API_TESTE = 'https://casa-so-pimenta-api-teste.onrender.com';
const MARCA_CONFIG = '<script src="/site/assets/js/config.js"></script>';
const TEMPLATES = {
  produto: 'site/pages/produtos/detalhe/index.html',
  kit: 'site/pages/kits/detalhe/index.html'
};

/* ---------------------------------------------------------------- opções */

export function lerOpcoes(argv = process.argv.slice(2), env = process.env) {
  const arg = (nome) => {
    const i = argv.indexOf('--' + nome);
    return i !== -1 ? argv[i + 1] : undefined;
  };
  const vercel = env.VERCEL_ENV || '';
  const api = (arg('api') || env.CATALOGO_API_URL ||
    (vercel === 'production' ? API_PRODUCAO : vercel === 'preview' ? API_TESTE : 'http://localhost:3333')).replace(/\/+$/, '');
  return {
    api,
    // na Vercel (VERCEL=1) grava na própria pasta do projeto (só no servidor de build); fora dela, só com
    // --saida, para nunca alterar a home e as categorias do repositório sem querer
    saida: arg('saida') ? path.resolve(arg('saida')) : (env.VERCEL ? RAIZ : null),
    obrigatorio: argv.includes('--obrigatorio') || vercel === 'production',
    pular: env.GERAR_PAGINAS === '0',
    prazoApiMs: Number(arg('prazo-api-ms') || env.GERAR_PAGINAS_PRAZO_MS || 300000)
  };
}

/* ---------------------------------------------------------------- texto seguro */

export function escAttr(valor) {
  return String(valor === undefined || valor === null ? '' : valor)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// JSON dentro de <script>: nenhum "</script>" ou "<!--" vindo dos dados fecha a tag
export function jsonNoHtml(dados) {
  return JSON.stringify(dados).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/* ---------------------------------------------------------------- regras do site (config.js + seo.js) */

export function carregarRegrasDoSite(apiBase) {
  const ctx = {
    location: { hostname: 'www.casasopimenta.com.br', origin: 'https://www.casasopimenta.com.br', pathname: '/', search: '', hash: '' },
    console: { log() {}, warn() {}, error() {} },
    setTimeout() { return 0; },
    clearTimeout() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'site/assets/js/config.js'), 'utf-8'), ctx);
  ctx.API_BASE_URL = apiBase; // fotos com caminho relativo vêm da API que gerou a página
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'site/assets/js/seo.js'), 'utf-8'), ctx);
  for (const f of ['caminhoDetalhe', 'itemSeoDoProduto', 'itemSeoDoKit', 'dadosSeoItem']) {
    if (typeof ctx[f] !== 'function') throw new Error('regras do site sem ' + f + ' (config.js/seo.js)');
  }
  if (!ctx.PAGINAS_CATEGORIA) throw new Error('config.js sem PAGINAS_CATEGORIA');
  return {
    // endereço amigável do item (/produto/<slug> ou /kit/<slug>) ou null se o slug não permite
    enderecoAmigavel(tipo, item) {
      const c = ctx.caminhoDetalhe(tipo, item, true);
      return c.startsWith(tipo === 'kit' ? '/kit/' : '/produto/') ? c : null;
    },
    seo(tipo, item) {
      const dados = ctx.dadosSeoItem(tipo === 'kit' ? ctx.itemSeoDoKit(item) : ctx.itemSeoDoProduto(item));
      return JSON.parse(JSON.stringify(dados)); // fora do contexto do vm
    },
    paginasCategoria: JSON.parse(JSON.stringify(ctx.PAGINAS_CATEGORIA))
  };
}

/* ---------------------------------------------------------------- montagem das páginas */

export function inserirAntesDoConfig(html, id, dados) {
  if (!html.includes(MARCA_CONFIG)) throw new Error('página sem o ' + MARCA_CONFIG);
  const tag = '<script type="application/json" id="' + id + '">' + jsonNoHtml(dados) + '</script>\n  ';
  return html.replace(MARCA_CONFIG, tag + MARCA_CONFIG);
}

export function htmlDaPaginaItem(template, tipo, item, seo) {
  const ini = template.indexOf('<!-- SEO -->');
  const fim = template.indexOf('<!-- /SEO -->');
  if (ini === -1 || fim === -1 || !/<title>[^<]*<\/title>/.test(template)) throw new Error('modelo da página de ' + tipo + ' sem <title> ou <!-- SEO -->');
  const imagem = seo.imagens[0];
  const etiquetas = [
    '<!-- SEO (página pronta: scripts/gerar-paginas.mjs) -->',
    '<meta name="description" content="' + escAttr(seo.descricao) + '">',
    '<meta property="og:type" content="product">',
    '<meta property="og:site_name" content="Casa Só Pimenta">',
    '<meta property="og:locale" content="pt_BR">',
    '<meta property="og:title" content="' + escAttr(seo.titulo) + '">',
    '<meta property="og:description" content="' + escAttr(seo.descricao) + '">',
    '<meta property="og:url" content="' + escAttr(seo.url) + '">',
    '<meta property="og:image" content="' + escAttr(imagem) + '">',
    '<meta property="og:image:alt" content="' + escAttr(item.name) + '">',
    '<meta property="product:price:amount" content="' + escAttr(seo.jsonld.offers.price) + '">',
    '<meta property="product:price:currency" content="BRL">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escAttr(seo.titulo) + '">',
    '<meta name="twitter:description" content="' + escAttr(seo.descricao) + '">',
    '<meta name="twitter:image" content="' + escAttr(imagem) + '">',
    '<link rel="canonical" href="' + escAttr(seo.url) + '">',
    '<script type="application/ld+json" id="seo-jsonld">' + jsonNoHtml(seo.jsonld) + '</script>'
  ].join('\n  ');
  let html = template.slice(0, ini) + etiquetas + '\n  ' + template.slice(fim);
  html = html.replace(/<title>[^<]*<\/title>/, '<title>' + escAttr(seo.titulo) + '</title>');
  return inserirAntesDoConfig(html, 'item-pronto', { tipo, item, gerado_em: new Date().toISOString() });
}

/* ---------------------------------------------------------------- API */

async function pedir(api, caminho, { tipo = 'json', tentativas = 3, tempoMs = 30000 } = {}) {
  let ultimoErro;
  for (let t = 1; t <= tentativas; t++) {
    try {
      const r = await fetch(api + caminho, { signal: AbortSignal.timeout(tempoMs), headers: { Accept: tipo === 'json' ? 'application/json' : '*/*' } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return tipo === 'json' ? await r.json() : await r.text();
    } catch (err) {
      ultimoErro = err;
      if (t < tentativas) await new Promise((ok) => setTimeout(ok, 1500 * t));
    }
  }
  throw new Error(caminho + ': ' + (ultimoErro && ultimoErro.message));
}

export async function esperarApi(api, prazoMs) {
  const limite = Date.now() + prazoMs;
  let ultimo = '';
  while (Date.now() < limite) {
    try {
      const r = await fetch(api + '/api/health', { signal: AbortSignal.timeout(60000) });
      if (r.ok) return;
      ultimo = 'HTTP ' + r.status;
    } catch (err) {
      ultimo = err.message;
    }
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  throw new Error('a API ' + api + ' não respondeu em ' + Math.round(prazoMs / 1000) + ' s (' + ultimo + ')');
}

async function emLotes(lista, tamanho, fn) {
  const saida = [];
  for (let i = 0; i < lista.length; i += tamanho) {
    saida.push(...await Promise.all(lista.slice(i, i + tamanho).map(fn)));
  }
  return saida;
}

/* ---------------------------------------------------------------- geração */

// Monta tudo na memória: { arquivos: Map(caminho relativo -> conteúdo), resumo }
export async function gerar({ api, prazoApiMs = 300000, raiz = RAIZ }) {
  await esperarApi(api, prazoApiMs);
  const regras = carregarRegrasDoSite(api);
  const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf-8');
  const arquivos = new Map();

  const lista = await pedir(api, '/api/products?limit=1000');
  const produtos = (lista && lista.products) || [];
  const kits = (await pedir(api, '/api/kits?active=true')) || [];
  const banners = (await pedir(api, '/api/banners')) || [];
  const destaques = await pedir(api, '/api/products?featured=true');

  // páginas de produto e de kit (só ativos, com endereço amigável)
  const gerarItens = async (tipo, itens, caminhoApi) => {
    const modelo = ler(TEMPLATES[tipo]);
    const alvos = itens.filter((i) => i && i.id != null && Number(i.is_active) !== 0 && regras.enderecoAmigavel(tipo, i));
    let feitas = 0;
    await emLotes(alvos, 6, async (resumido) => {
      const item = await pedir(api, caminhoApi + encodeURIComponent(resumido.id));
      if (!item || item.id == null) return;
      const endereco = regras.enderecoAmigavel(tipo, item);
      if (!endereco) return;
      arquivos.set(endereco.slice(1) + '/index.html', htmlDaPaginaItem(modelo, tipo, item, regras.seo(tipo, item)));
      feitas++;
    });
    return feitas;
  };
  const paginasProduto = await gerarItens('produto', produtos, '/api/products/');
  const paginasKit = await gerarItens('kit', kits, '/api/kits/');

  // home com o catálogo do momento
  arquivos.set('site/pages/index.html', inserirAntesDoConfig(ler('site/pages/index.html'), 'catalogo-pronto', {
    gerado_em: new Date().toISOString(),
    dados: { home_banners: banners, home_destaques: destaques, home_kits: kits }
  }));

  // páginas de categoria com a 1ª página de produtos (a de kits também com os kits da loja)
  let paginasCategoria = 0;
  for (const [categoria, endereco] of Object.entries(regras.paginasCategoria)) {
    const rel = String(endereco).replace(/^\//, '');
    if (!fs.existsSync(path.join(raiz, rel))) continue;
    const resposta = await pedir(api, '/api/products?category=' + encodeURIComponent(categoria) + '&limit=20&offset=0');
    const pronta = { categoria, products: (resposta && resposta.products) || [], total: (resposta && resposta.total) || 0, gerado_em: new Date().toISOString() };
    if (categoria === 'kits') pronta.kits = kits;
    arquivos.set(rel, inserirAntesDoConfig(ler(rel), 'categoria-pronta', pronta));
    paginasCategoria++;
  }

  // sitemap e feed do Google prontos
  for (const [arquivo, caminho] of [['sitemap.xml', '/api/sitemap.xml'], ['merchant-feed.xml', '/api/merchant-feed.xml']]) {
    const xml = await pedir(api, caminho, { tipo: 'texto' });
    if (!xml || !xml.trimStart().startsWith('<?xml')) throw new Error(caminho + ' não devolveu XML');
    arquivos.set(arquivo, xml);
  }

  const resumo = { gerado_em: new Date().toISOString(), api, produtos: paginasProduto, kits: paginasKit, categorias: paginasCategoria };
  arquivos.set('paginas-prontas.json', JSON.stringify(resumo, null, 2) + '\n');
  return { arquivos, resumo };
}

export function gravar(arquivos, saida) {
  for (const [rel, conteudo] of arquivos) {
    const destino = path.join(saida, rel);
    if (!destino.startsWith(saida + path.sep)) throw new Error('caminho fora da saída: ' + rel);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, conteudo);
  }
}

async function principal() {
  const op = lerOpcoes();
  if (op.pular) {
    console.log('Páginas prontas: GERAR_PAGINAS=0, geração pulada.');
    return;
  }
  if (!op.saida) {
    console.error('Páginas prontas: fora da Vercel, informe a pasta de saída (--saida /caminho). Nada foi gerado.');
    process.exit(2);
  }
  console.log('Páginas prontas: catálogo de ' + op.api + ' -> ' + op.saida);
  try {
    const { arquivos, resumo } = await gerar(op);
    gravar(arquivos, op.saida);
    console.log('Páginas prontas: ' + resumo.produtos + ' produtos, ' + resumo.kits + ' kits, ' + resumo.categorias + ' categorias, sitemap e feed.');
  } catch (err) {
    if (op.obrigatorio) {
      console.error('Páginas prontas: FALHOU (' + err.message + '). A publicação foi cancelada e o site anterior continua no ar.');
      console.error('Se a API estiver fora do ar e for preciso publicar mesmo assim, defina GERAR_PAGINAS=0 na Vercel.');
      process.exit(1);
    }
    console.warn('Páginas prontas: puladas (' + err.message + '). O site funciona como antes, buscando o catálogo na API.');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal();
}
