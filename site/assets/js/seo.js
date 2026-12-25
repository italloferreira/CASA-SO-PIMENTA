/* seo.js — metatags e dados estruturados das páginas montadas via JS (produto e kit) */

var SITE_URL = 'https://www.casasopimenta.com.br';

function setMeta(attr, nome, valor) {
  var el = document.head.querySelector('meta[' + attr + '="' + nome + '"]');
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, nome);
    document.head.appendChild(el);
  }
  el.setAttribute('content', valor);
}

function resumo(texto, limite) {
  texto = String(texto || '').replace(/\s+/g, ' ').trim();
  if (texto.length <= limite) return texto;
  return texto.slice(0, limite - 1).replace(/\s+\S*$/, '') + '…';
}

function urlAbsoluta(url) {
  if (!url) return SITE_URL + '/site/imgs/logo.png';
  if (url.startsWith('http')) return url;
  return (url.startsWith('/site/') ? SITE_URL : (window.API_BASE_URL || SITE_URL)) + url;
}

/* endereço oficial (canonical) do produto/kit: o amigável (/produto/<slug>, /kit/<slug>) sempre que o slug
   permitir, mesmo quem chegou pelo endereço antigo ?id= (que continua funcionando); é o mesmo do sitemap e do
   feed do Google. A regra mora em caminhoDetalhe() (config.js). */
function caminhoCanonico(item) {
  if (typeof window.caminhoDetalhe === 'function') return window.caminhoDetalhe(item.tipo, item, true);
  var caminho = item.tipo === 'kit' ? '/site/pages/kits/detalhe/index.html' : '/site/pages/produtos/detalhe/index.html';
  return caminho + '?id=' + encodeURIComponent(item.id);
}

/* Dados de SEO de um produto/kit vindo da API (mesmos campos que /api/products/:id e /api/kits/:id devolvem).
   Usados pelas páginas de detalhe e pelo gerador de páginas prontas (scripts/gerar-paginas.mjs), que roda
   este mesmo arquivo: a página pronta e a página montada no navegador têm as mesmas etiquetas. */
window.itemSeoDoProduto = function (produto) {
  var imagens = (produto.images && produto.images.length) ? produto.images : [produto.image_url];
  return {
    tipo: 'produto',
    id: produto.id,
    slug: produto.slug,
    nome: produto.name,
    descricao: produto.description,
    preco: produto.compare_price || produto.price,
    estoque: !!produto.stock,
    imagens: imagens,
    categoria: produto.category_name
  };
};

window.itemSeoDoKit = function (kit) {
  return {
    tipo: 'kit',
    id: kit.id,
    slug: kit.slug,
    nome: kit.name,
    descricao: kit.description,
    preco: kit.price,
    estoque: !!kit.stock,
    imagens: [kit.image_url],
    categoria: 'Kits'
  };
};

/* item: { tipo: 'produto' | 'kit', id, slug, nome, descricao, preco, estoque, imagens[], categoria }
   -> { url, titulo, descricao, imagens[], jsonld } (sem mexer na página) */
window.dadosSeoItem = function (item) {
  var url = SITE_URL + caminhoCanonico(item);
  var titulo = item.nome + ' | Casa Só Pimenta';
  var descricao = resumo(item.descricao, 155) ||
    resumo(item.nome + (item.categoria ? ' (' + item.categoria + ')' : '') + '. Compre online na Casa Só Pimenta, loja do Mercado Central de BH desde 2005.', 155);
  var imagens = (item.imagens || []).filter(Boolean).map(urlAbsoluta);
  if (!imagens.length) imagens = [urlAbsoluta(null)];
  var dados = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.nome,
    description: descricao,
    image: imagens,
    sku: (item.tipo === 'kit' ? 'KIT-' : 'P-') + item.id,
    offers: {
      '@type': 'Offer',
      url: url,
      priceCurrency: 'BRL',
      price: Number(item.preco).toFixed(2),
      availability: item.estoque ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'Casa Só Pimenta' }
    }
  };
  if (item.categoria) dados.category = item.categoria;

  return { url: url, titulo: titulo, descricao: descricao, imagens: imagens, jsonld: dados };
};

var viewItemEnviado = {}; // a página pode ser desenhada duas vezes (página pronta e depois a API): o evento sai uma vez

window.aplicarSeoItem = function (item) {
  var d = window.dadosSeoItem(item);
  var url = d.url;
  var titulo = d.titulo;
  var descricao = d.descricao;
  var imagens = d.imagens;
  var dados = d.jsonld;

  document.title = titulo;
  setMeta('name', 'description', descricao);
  setMeta('property', 'og:type', 'product');
  setMeta('property', 'og:title', titulo);
  setMeta('property', 'og:description', descricao);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:image', imagens[0]);

  var canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = url;

  var script = document.getElementById('seo-jsonld');
  if (!script) {
    script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = 'seo-jsonld';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(dados);

  // pixels: ViewContent / view_item (o rastreamento.js só envia com o consentimento do visitante)
  var chaveEvento = item.tipo + ':' + item.id;
  if (viewItemEnviado[chaveEvento]) return;
  viewItemEnviado[chaveEvento] = true;
  if (typeof window.rastrear === 'function') {
    window.rastrear('view_item', {
      itens: [{ id: item.id, tipo: item.tipo, nome: item.nome, preco: item.preco, quantidade: 1, categoria: item.categoria }]
    });
  }
};
