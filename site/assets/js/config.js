/* config.js — URL base da API */

/* categorias vendidas a granel — fonte unica usada por produtos.js e detalhe.js */
window.CATEGORIAS_GRANEL_100G = ['farinhas', 'castanhas', 'chas', 'sementes', 'liofilizados', 'aveias', 'desidratados', 'cocos', 'graos', 'temperos', 'farofas', 'produtos-de-limpeza', 'sal', 'tira-gostos', 'granjeados', 'acucares'];

/* pagina de cada categoria (slug -> URL), conferida por teste contra o data-categoria das paginas */
window.PAGINAS_CATEGORIA = {
  'acucares': '/site/pages/produtos/outro/acucares/index.html',
  'aveias': '/site/pages/produtos/produtosNaturais/aveias/index.html',
  'azeites': '/site/pages/produtos/azeites/index.html',
  'castanhas': '/site/pages/produtos/produtosNaturais/castanhas/index.html',
  'chas': '/site/pages/produtos/produtosNaturais/chas/index.html',
  'cocos': '/site/pages/produtos/produtosNaturais/cocos/index.html',
  'conservas': '/site/pages/produtos/conservas/index.html',
  'desidratados': '/site/pages/produtos/produtosNaturais/desidratados/index.html',
  'farinhas': '/site/pages/produtos/produtosNaturais/farinhas/index.html',
  'farofas': '/site/pages/produtos/farofas/index.html',
  'geleias': '/site/pages/produtos/geleias/index.html',
  'graos': '/site/pages/produtos/produtosNaturais/graos/index.html',
  'granjeados': '/site/pages/produtos/outro/granjeados/index.html',
  'kits': '/site/pages/produtos/kits/index.html',
  'liofilizados': '/site/pages/produtos/produtosNaturais/liofilizados/index.html',
  'mantegas': '/site/pages/produtos/mantegas/index.html',
  'mel': '/site/pages/produtos/mel/index.html',
  'molhos': '/site/pages/produtos/molhos/index.html',
  'outros': '/site/pages/produtos/outro/index.html',
  'pastosas': '/site/pages/produtos/pastosas/index.html',
  'pequi': '/site/pages/produtos/pequi/index.html',
  'produtos-de-limpeza': '/site/pages/produtos/produtosDeLimpeza/index.html',
  'sal': '/site/pages/produtos/sal/index.html',
  'sementes': '/site/pages/produtos/produtosNaturais/sementes/index.html',
  'temperos': '/site/pages/produtos/temperos/index.html',
  'tira-gostos': '/site/pages/produtos/tira-gostos/index.html',
  'vinagres': '/site/pages/produtos/vinagres/index.html'
};

/* marcas da secao "Aqui voce encontra" (home) e da pagina /site/pages/marcas/?marca=slug.
   nome = exatamente o que vem depois do " - " no titulo dos produtos (maiusculas/acentos nao importam).
   A home lista as mesmas marcas no HTML; um teste confere que as duas listas batem. */
window.MARCAS = [
  { slug: 'brasileirissimo', nome: 'Brasileiríssimo', logo: '/site/imgs/marcas/brasileirissimo.webp' },
  { slug: 'maria-da-fe', nome: 'Maria da Fé', logo: '/site/imgs/marcas/maria-da-fe.webp' },
  { slug: 'nativa-alimentos', nome: 'Nativa Alimentos', logo: '/site/imgs/marcas/nativa-alimentos.webp' },
  { slug: 'fogo-mineiro', nome: 'Fogo Mineiro', logo: '/site/imgs/marcas/fogo-mineiro.webp' },
  { slug: 'mendez', nome: 'Mendez', logo: '/site/imgs/marcas/mendez.webp' }
];

/* ===== Rastreamento: pixels de anúncios e mapa de cliques (usado pelo rastreamento.js) =====
   Cole aqui os IDs das ferramentas, entre as aspas. Campo vazio = ferramenta desligada.
   Com tudo vazio o site não carrega nenhum rastreador e não mostra o aviso de cookies.
   Com pelo menos um ID, o site mostra o aviso de cookies (LGPD) e só carrega as ferramentas
   depois que o visitante clicar em "Aceitar".
   - metaPixelId: ID do Pixel da Meta (anúncios no Instagram e no Facebook). Só números,
     ex.: '123456789012345'. Fica no Gerenciador de Eventos da Meta, em "Fontes de dados".
   - googleTagIds: lista de IDs do Google, cada um entre aspas, separados por vírgula.
     Google Analytics 4 começa com 'G-' e Google Ads começa com 'AW-'.
     ex.: ['G-ABC123DEF4'] ou ['G-ABC123DEF4', 'AW-123456789']
   - googleAdsConversaoCompra: opcional. Conversão de compra do Google Ads no formato
     'AW-123456789/AbCdEfGhIjK' (ID/rótulo). Deixe vazio se as conversões do Google Ads
     vierem importadas do Google Analytics.
   - clarityProjectId: ID do projeto no Microsoft Clarity (mapa de calor e gravações),
     ex.: 'abcd1234ef'. Fica no Clarity em Settings > Overview (Project ID). */
window.RASTREAMENTO = {
  metaPixelId: '165650165331755',
  googleTagIds: ['G-RS6PFGM837'],
  googleAdsConversaoCompra: '',
  clarityProjectId: 'zntcluwlug'
};

/* ===== Ambientes: produção, local e teste =====
   O site descobre onde está pelo endereço (host) da página:
   - produção: casasopimenta.com.br e www.casasopimenta.com.br -> API de produção (tudo funciona).
   - local: localhost, 127.0.0.1 e *.lhr.life (túnel) -> API local, como sempre foi.
   - teste: QUALQUER outro endereço (preview da Vercel *.vercel.app, IP da rede etc.):
       - com API_TESTE_URL preenchida: usa a API de teste (banco e Mercado Pago de teste);
       - com API_TESTE_URL vazia: só LÊ da API de produção (catálogo, para revisar o visual).
         Toda requisição que não seja GET/HEAD para a API de produção é bloqueada aqui no
         navegador (pedido, pagamento, carrinho, login, cupom, admin...).
       Nos dois casos aparece uma faixa discreta "Ambiente de teste" no topo da página.
   Os pixels (rastreamento.js) só carregam na produção: teste e local não sujam as estatísticas.
   window.AMBIENTE guarda o resultado: 'producao', 'local' ou 'teste'. */
var API_PRODUCAO_URL = 'https://casa-so-pimenta-api.onrender.com';

/* URL da API de teste, sem barra no fim (ex.: 'https://casa-so-pimenta-api-teste.onrender.com').
   Vazia = os previews só leem da produção. Ao preencher, coloque a mesma URL também no
   vercel.json (Content-Security-Policy-Report-Only: connect-src e img-src); um teste confere. */
var API_TESTE_URL = 'https://casa-so-pimenta-api-teste.onrender.com';

window.AMBIENTE = (function () {
  var host = String((window.location && window.location.hostname) || '').toLowerCase().replace(/\.$/, '');
  if (host === 'casasopimenta.com.br' || host === 'www.casasopimenta.com.br') return 'producao';
  if (host === 'localhost' || host === '127.0.0.1' || /\.lhr\.life$/.test(host)) return 'local';
  return 'teste';
})();

var API_BASE_URL = (function () {
  if (window.AMBIENTE === 'local') {
    return /\.lhr\.life\.?$/i.test(window.location.hostname) ? window.location.origin : 'http://localhost:3333';
  }
  if (window.AMBIENTE === 'teste' && API_TESTE_URL) return API_TESTE_URL.replace(/\/+$/, '');
  return API_PRODUCAO_URL;
})();

/* Ambiente de teste: faixa no topo e, sem API de teste, nenhuma escrita na produção.
   O bloqueio troca window.fetch, XMLHttpRequest e navigator.sendBeacon antes de qualquer outro
   script da página (o config.js é o primeiro), então vale para scripts clássicos, módulos e admin.
   Na produção e no local este bloco não faz nada. */
(function () {
  if (window.AMBIENTE !== 'teste') return;

  var HOST_PRODUCAO = hostDe(API_PRODUCAO_URL);
  var MENSAGEM = 'Ambiente de teste: compras e alterações estão desativadas neste endereço. ' +
    'Para comprar, use www.casasopimenta.com.br.';
  var TEXTO_FAIXA = API_TESTE_URL
    ? 'Ambiente de teste — usando a API de teste'
    : 'Ambiente de teste — compras e alterações desativadas';
  var faixa = null;
  var timerFaixa = null;

  quandoPronto(mostrarFaixa);
  if (API_TESTE_URL) return; // com API de teste, pedidos e alterações vão para o banco de teste

  if (typeof window.fetch === 'function') {
    var fetchOriginal = window.fetch;
    window.fetch = function (entrada, opcoes) {
      var ehRequest = !!entrada && typeof entrada === 'object' && typeof entrada.url === 'string' && typeof entrada.method === 'string';
      var metodo = opcoes && opcoes.method ? opcoes.method : (ehRequest ? entrada.method : 'GET');
      var url = ehRequest ? entrada.url : entrada;
      if (deveBloquear(metodo, url)) return Promise.reject(bloquear(metodo, url));
      return fetchOriginal.apply(window, arguments);
    };
  }

  var XHR = window.XMLHttpRequest;
  if (XHR && XHR.prototype) {
    var abrirOriginal = XHR.prototype.open;
    var enviarOriginal = XHR.prototype.send;
    XHR.prototype.open = function (metodo, url) {
      this._bloqueioAmbienteTeste = deveBloquear(metodo, url) ? { metodo: metodo, url: url } : null;
      return abrirOriginal.apply(this, arguments);
    };
    XHR.prototype.send = function () {
      var bloqueio = this._bloqueioAmbienteTeste;
      if (!bloqueio) return enviarOriginal.apply(this, arguments);
      var xhr = this;
      bloquear(bloqueio.metodo, bloqueio.url);
      // a requisição não sai: quem usa XHR recebe o mesmo "error" de uma falha de rede
      window.setTimeout(function () { disparar(xhr, 'error'); disparar(xhr, 'loadend'); }, 0);
    };
  }

  var nav = window.navigator;
  if (nav && typeof nav.sendBeacon === 'function') {
    var beaconOriginal = nav.sendBeacon;
    nav.sendBeacon = function (url) {
      if (deveBloquear('POST', url)) { bloquear('POST', url); return false; }
      return beaconOriginal.apply(nav, arguments);
    };
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (form && form.action && deveBloquear(form.method, form.action)) {
        e.preventDefault();
        bloquear(form.method, form.action);
      }
    }, true);
  }

  function deveBloquear(metodo, url) {
    var m = String(metodo || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD') return false;
    return hostDe(url) === HOST_PRODUCAO;
  }

  function hostDe(url) {
    try {
      if (typeof URL === 'function') return new URL(String(url), window.location.href).hostname.toLowerCase();
    } catch (e) { /* URL estranha: tenta pelo texto */ }
    var m = /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^\/?#:@]+)/i.exec(String(url || '').trim());
    return m ? m[1].toLowerCase().replace(/\.$/, '') : '';
  }

  function bloquear(metodo, url) {
    try {
      window.console.warn('[ambiente de teste] bloqueado: ' + String(metodo || '').toUpperCase() + ' ' +
        String(url).split(/[?#]/)[0] + ' — ' + MENSAGEM);
    } catch (e) { /* ignora */ }
    quandoPronto(function () {
      mostrarFaixa();
      if (!faixa) return;
      faixa.textContent = 'Ação bloqueada — ambiente de teste: compras e alterações desativadas';
      faixa.style.background = '#f8d7da';
      faixa.style.color = '#721c24';
      window.clearTimeout(timerFaixa);
      timerFaixa = window.setTimeout(function () {
        faixa.textContent = TEXTO_FAIXA;
        faixa.style.background = '#fff3cd';
        faixa.style.color = '#5c4400';
      }, 5000);
    });
    return new Error(MENSAGEM);
  }

  function disparar(alvo, tipo) {
    try {
      alvo.dispatchEvent(typeof ProgressEvent === 'function' ? new ProgressEvent(tipo) : new Event(tipo));
    } catch (e) { /* ignora */ }
  }

  function mostrarFaixa() {
    if (faixa || !document.body) return;
    faixa = document.createElement('div');
    faixa.id = 'faixaAmbienteTeste';
    faixa.setAttribute('role', 'status');
    faixa.textContent = TEXTO_FAIXA;
    // estilo pelo CSSOM (element.style), que a Content-Security-Policy não bloqueia
    faixa.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483000;' +
      'max-width:calc(100% - 16px);box-sizing:border-box;padding:3px 12px;border-radius:0 0 8px 8px;' +
      'background:#fff3cd;color:#5c4400;border:1px solid #e6c766;border-top:0;' +
      'font:600 12px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center;' +
      'pointer-events:none;box-shadow:0 1px 4px rgba(0,0,0,.15)';
    document.body.appendChild(faixa);
  }

  function quandoPronto(fn) {
    if (typeof document === 'undefined' || !document) return;
    if (document.body) fn();
    else if (document.addEventListener) document.addEventListener('DOMContentLoaded', fn);
  }
})();

/* ===== API dormindo (Render) =====
   No plano grátis do Render a API dorme depois de 15 minutos sem visitas e leva cerca de um minuto para
   acordar. Para a primeira visita não virar uma tela vazia:
   1. acordarApi: assim que a página abre, um pedido leve (/api/health) já acorda a API, antes mesmo de a
      parte da página que usa o catálogo pedir alguma coisa (no máximo um a cada 4 minutos por aba);
   2. buscarCatalogo(url): para LEITURAS do catálogo (GET). Se a API cair no meio do caminho (sem rede,
      502/503/504 enquanto acorda), tenta de novo sozinha por até 90 segundos, esperando 1, 2, 4, 8 s...
      Depois de 3,5 s sem resposta aparece um aviso discreto "Carregando a loja..." no rodapé da tela,
      que some quando as respostas chegam. Nunca usar para pedido, pagamento, login ou admin;
   3. htmlTentarDeNovo(mensagem): mensagem com o botão "Tentar de novo" (recarrega a página), para quando
      nem as novas tentativas resolveram. */
(function () {
  var REPETIR_STATUS = [502, 503, 504];
  var PRAZO_MS = 90000;
  var AVISO_APOS_MS = 3500;
  var pendentes = 0;
  var timerAviso = null;
  var aviso = null;

  function agendar(fn, ms) { return setTimeout(fn, ms); }

  function instalarEstilo() {
    if (typeof document === 'undefined' || !document || !document.head || document.getElementById('estilo-api-acordando')) return;
    var estilo = document.createElement('style');
    estilo.id = 'estilo-api-acordando';
    estilo.textContent =
      '.aviso-api-acordando{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:10000;' +
      'display:flex;align-items:center;gap:10px;max-width:calc(100% - 32px);box-sizing:border-box;' +
      'padding:10px 16px;border-radius:999px;background:#fff;color:#3a2a1a;border:1px solid #e8dccb;' +
      'box-shadow:0 4px 18px rgba(0,0,0,.12);font:500 14px/1.35 Poppins,system-ui,sans-serif}' +
      '.aviso-api-acordando .roda{flex:0 0 auto;width:16px;height:16px;border-radius:50%;' +
      'border:2px solid #e8dccb;border-top-color:#a61f1f;animation:girar-api-acordando .8s linear infinite}' +
      '@keyframes girar-api-acordando{to{transform:rotate(360deg)}}' +
      '@media (prefers-reduced-motion:reduce){.aviso-api-acordando .roda{animation:none}}' +
      // celular: encostado à esquerda, sem cobrir o botão do WhatsApp (canto direito)
      '@media (max-width:600px){.aviso-api-acordando{left:12px;right:84px;transform:none;' +
      'border-radius:14px;padding:8px 12px;font-size:13px}}' +
      '.tentar-de-novo{grid-column:1/-1;text-align:center;padding:24px 16px}' +
      '.tentar-de-novo p{margin:0 0 12px}' +
      '.btn-tentar-de-novo{cursor:pointer;padding:10px 22px;border-radius:8px;border:0;background:#a61f1f;' +
      'color:#fff;font:600 15px/1.2 Poppins,system-ui,sans-serif}' +
      '.btn-tentar-de-novo:focus-visible{outline:3px solid #f3b33d;outline-offset:2px}';
    document.head.appendChild(estilo);
  }

  function mostrarAviso() {
    timerAviso = null;
    if (pendentes <= 0 || typeof document === 'undefined' || !document || !document.body) return;
    instalarEstilo();
    if (!aviso) {
      aviso = document.createElement('div');
      aviso.className = 'aviso-api-acordando';
      aviso.setAttribute('role', 'status');
      aviso.setAttribute('aria-live', 'polite');
      aviso.innerHTML = '<span class="roda" aria-hidden="true"></span>' +
        '<span>Carregando a loja&hellip; na primeira visita pode levar alguns segundos.</span>';
    }
    if (!aviso.parentNode) document.body.appendChild(aviso);
  }

  function esconderAviso() {
    if (timerAviso) { clearTimeout(timerAviso); timerAviso = null; }
    if (aviso && aviso.parentNode) aviso.parentNode.removeChild(aviso);
  }

  function comecou() {
    pendentes++;
    if (!timerAviso && !(aviso && aviso.parentNode)) timerAviso = agendar(mostrarAviso, AVISO_APOS_MS);
  }

  function terminou() {
    pendentes = Math.max(0, pendentes - 1);
    if (pendentes === 0) esconderAviso();
  }

  window.buscarCatalogo = function (url, opcoes) {
    var metodo = String((opcoes && opcoes.method) || 'GET').toUpperCase();
    if (metodo !== 'GET' && metodo !== 'HEAD') return fetch(url, opcoes); // escrita nunca repete
    var inicio = Date.now();
    var tentativa = 0;

    function esperarETentar() {
      tentativa++;
      var espera = Math.min(1000 * Math.pow(2, tentativa - 1), 8000);
      return new Promise(function (pronto) { agendar(pronto, espera); }).then(tentar);
    }

    function tentar() {
      return fetch(url, opcoes).then(function (resposta) {
        if (REPETIR_STATUS.indexOf(resposta.status) !== -1 && Date.now() - inicio < PRAZO_MS) return esperarETentar();
        return resposta;
      }, function (erro) {
        if (Date.now() - inicio < PRAZO_MS) return esperarETentar();
        throw erro;
      });
    }

    comecou();
    return tentar().then(
      function (resposta) { terminou(); return resposta; },
      function (erro) { terminou(); throw erro; }
    );
  };

  window.htmlTentarDeNovo = function (mensagem) {
    instalarEstilo();
    var texto = String(mensagem || 'Não foi possível carregar agora.')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return '<div class="tentar-de-novo"><p>' + texto + '</p>' +
      '<button type="button" class="btn-tentar-de-novo" data-acao="recarregar-pagina">Tentar de novo</button></div>';
  };

  // botão "Tentar de novo" (sem onclick no HTML: funciona com a CSP sem 'unsafe-inline')
  if (typeof document !== 'undefined' && document && document.addEventListener) {
    document.addEventListener('click', function (e) {
      var alvo = e.target && e.target.closest ? e.target.closest('[data-acao="recarregar-pagina"]') : null;
      if (!alvo) return;
      e.preventDefault();
      window.location.reload();
    });
  }

  function acordarApi() {
    var base = String(window.API_BASE_URL || '');
    if (!/^https?:\/\//.test(base)) return;
    try {
      var ultimo = Number(window.sessionStorage.getItem('csp_api_acordada') || 0);
      if (Date.now() - ultimo < 4 * 60 * 1000) return;
      window.sessionStorage.setItem('csp_api_acordada', String(Date.now()));
    } catch (e) { /* sem sessionStorage: acorda mesmo assim */ }
    try {
      // no-cors: só precisa chegar à API (resposta opaca, sem aviso de CORS no console)
      fetch(base + '/api/health', { mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).catch(function () {});
    } catch (e) { /* navegador sem fetch: segue sem acordar */ }
  }

  function preconectar() {
    try {
      var origem = String(window.API_BASE_URL || '').replace(/^(https?:\/\/[^\/]+).*$/, '$1');
      if (!/^https:\/\//.test(origem) || !document.head || document.querySelector('link[rel="preconnect"][href="' + origem + '"]')) return;
      var link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = origem;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    } catch (e) { /* sem preconnect: só fica um pouco mais lento */ }
  }

  if (typeof document !== 'undefined' && document) {
    preconectar();
    acordarApi();
  }
})();

/* ===== Páginas prontas (scripts/gerar-paginas.mjs) =====
   Na publicação, a Vercel gera uma página para cada produto e kit com os dados dele dentro, em
   <script type="application/json" id="item-pronto">{"tipo": "produto"|"kit", "item": {...}}</script>
   (os mesmos campos de /api/products/:id e /api/kits/:id). A página desenha na hora com esses dados, sem
   esperar a API (que pode estar dormindo), e depois confere com a API. itemPronto devolve o item só se ele
   for o mesmo do endereço; mudouParaOCliente diz se a resposta da API muda algo que o cliente vê. */
window.itemPronto = function (tipo, chave) {
  try {
    var el = typeof document !== 'undefined' && document && document.getElementById ? document.getElementById('item-pronto') : null;
    if (!el) return null;
    var dados = JSON.parse(el.textContent || 'null');
    if (!dados || dados.tipo !== tipo || !dados.item || dados.item.id == null) return null;
    var item = dados.item;
    if (String(item.id) !== String(chave) && String(item.slug) !== String(chave)) return null;
    return item;
  } catch (e) {
    return null; // página pronta com dados estragados: segue o caminho normal (API)
  }
};

window.mudouParaOCliente = function (antes, depois) {
  if (!antes || !depois) return true;
  var campos = ['id', 'slug', 'name', 'price', 'compare_price', 'stock', 'is_active', 'description', 'ingredients', 'image_url', 'images', 'items', 'category_slug', 'weight'];
  for (var i = 0; i < campos.length; i++) {
    if (JSON.stringify(antes[campos[i]] === undefined ? null : antes[campos[i]]) !== JSON.stringify(depois[campos[i]] === undefined ? null : depois[campos[i]])) return true;
  }
  return false;
};

/* ===== Endereços das páginas de produto e de kit =====
   Endereço amigável: /produto/<slug> e /kit/<slug>. Na Vercel (produção e previews *.vercel.app), os
   rewrites do vercel.json servem neles as páginas de detalhe, que leem o slug do caminho.
   O endereço antigo (/site/pages/produtos/detalhe/index.html?id=<id>, idem kits) continua funcionando
   e é o usado:
   - fora da Vercel (API local servindo /site, Live Server, túnel), que não tem os rewrites;
   - quando o slug não é "limpo" (maiúsculas, acentos, espaços... digitados à mão no admin) ou é só números.
   A regra do slug é a mesma da API (server/src/utils/enderecosSite.js, que monta o sitemap e o feed do
   Google); site/test/verify-urls-amigaveis.test.js confere que as duas batem. */
window.ROTAS_AMIGAVEIS = (function () {
  var host = String((window.location && window.location.hostname) || '').toLowerCase().replace(/\.$/, '');
  return window.AMBIENTE === 'producao' || /\.vercel\.app$/.test(host);
})();

var SLUG_AMIGAVEL = /^(?!\d+$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/* tipo: 'produto' ou 'kit'; item: { id, slug }; amigavel = false força o endereço antigo (por id) */
function caminhoDetalhe(tipo, item, amigavel) {
  var slug = item && typeof item.slug === 'string' ? item.slug : '';
  if (amigavel !== false && slug.length <= 200 && SLUG_AMIGAVEL.test(slug)) {
    return (tipo === 'kit' ? '/kit/' : '/produto/') + slug;
  }
  return (tipo === 'kit' ? '/site/pages/kits/detalhe/index.html' : '/site/pages/produtos/detalhe/index.html') +
    '?id=' + encodeURIComponent(item && item.id != null ? item.id : '');
}

/* link para o detalhe, conforme o lugar onde o site está aberto (veja ROTAS_AMIGAVEIS) */
function linkProduto(produto) {
  return caminhoDetalhe('produto', produto, window.ROTAS_AMIGAVEIS);
}

function linkKit(kit) {
  return caminhoDetalhe('kit', kit, window.ROTAS_AMIGAVEIS);
}

/* Endereço antigo na barra do navegador: o admin trocou o endereço do produto/kit e alguém abriu o link
   antigo (anúncio, story, Google). A API acha o item pelo histórico de endereços e a barra passa a mostrar
   o endereço atual, sem recarregar a página: quem copiar ou compartilhar já leva o novo. O canonical
   (seo.js) também aponta para o atual. Só age nos endereços amigáveis (/produto/..., /kit/...). */
function atualizarEnderecoNaBarra(tipo, item) {
  try {
    if (!item || !window.history || typeof window.history.replaceState !== 'function') return false;
    var prefixo = tipo === 'kit' ? '/kit/' : '/produto/';
    var caminho = String((window.location && window.location.pathname) || '');
    if (caminho.indexOf(prefixo) !== 0) return false;
    var novo = caminhoDetalhe(tipo, item, window.ROTAS_AMIGAVEIS);
    if (novo.indexOf(prefixo) !== 0) return false; // sem slug limpo: deixa como está
    var atual = caminho.replace(/\/+$/, '');
    try { atual = decodeURIComponent(atual); } catch (e) { /* mantém como veio */ }
    if (atual === novo) return false;
    window.history.replaceState(window.history.state, '', novo + (window.location.search || '') + (window.location.hash || ''));
    return true;
  } catch (e) {
    return false;
  }
}

/* ===== Fotos no tamanho de cada lugar (Cloudinary) =====
   As fotos de produtos, kits e banners ficam no Cloudinary (https://res.cloudinary.com/<conta>/image/upload/...).
   Em vez da foto original (até 2 MB), o site pede a largura de cada lugar:
   f_auto (WebP/AVIF quando o navegador aceita), q_auto (qualidade automática) e c_limit,w_<largura>
   (reduz até essa largura e nunca aumenta uma foto menor). Com srcset/sizes o navegador escolhe a largura
   pelo tamanho na tela e pela densidade de pixels. Qualquer outra URL (imagens do próprio site, uploads
   locais da API, imagens de teste) fica exatamente como está. */
var TAMANHOS_FOTO = {
  // card das listas (home, categorias, marcas, kits): até 4 colunas no computador, 80% da tela no celular
  card: { larguras: [200, 300, 400, 600, 800], padrao: 400, sizes: '(max-width: 1000px) 80vw, 25vw' },
  // foto grande do detalhe: moldura de até 480px no computador, 90% da tela no celular
  detalhe: { larguras: [480, 720, 960, 1200], padrao: 960, sizes: '(max-width: 900px) 90vw, 480px' },
  // miniaturas da galeria do detalhe (64px)
  miniatura: { larguras: [160], padrao: 160 },
  // cards de semelhantes: 4 colunas de até ~260px no computador, ~40% da tela no celular
  semelhante: { larguras: [200, 300, 400, 600], padrao: 300, sizes: '(max-width: 900px) 40vw, 260px' },
  // foto que vai para o carrinho (80px no carrinho, 40px no resumo do checkout)
  carrinho: { larguras: [200], padrao: 200 },
  // banners da home: 90% da largura da tela
  banner: { larguras: [640, 960, 1280, 1600, 1920], padrao: 1280, sizes: '90vw' }
};

var CLOUDINARY_UPLOAD = /^(https?:\/\/res\.cloudinary\.com\/[^\/?#]+\/image\/upload\/)([^?#]+)([?#].*)?$/;
var CLOUDINARY_PARTE_TRANSFORMACAO = /^[a-z]{1,3}_[^,\/]+(?:,[a-z]{1,3}_[^,\/]+)*$/;
var CLOUDINARY_NOSSA_TRANSFORMACAO = /^f_auto,q_auto,c_limit,w_\d+$/;

/* URL do Cloudinary pedindo a largura informada; outra URL volta igual.
   Formato: .../image/upload/[transformações/][v<versão>/]<pasta>/<arquivo>. Transformações que já vierem
   na URL continuam valendo e a nossa entra depois delas (a nossa, se já estiver lá, só troca a largura). */
function fotoCloudinary(url, largura) {
  var m = CLOUDINARY_UPLOAD.exec(String(url || ''));
  if (!m) return url;
  var partes = m[2].split('/');
  var i = 0;
  var versao = -1;
  for (var j = 0; j < partes.length - 1; j++) {
    if (/^v\d+$/.test(partes[j])) { versao = j; break; }
  }
  if (versao >= 0) i = versao; // antes da versão só há transformações
  else while (i < partes.length - 1 && CLOUDINARY_PARTE_TRANSFORMACAO.test(partes[i])) i++;
  var nossa = 'f_auto,q_auto,c_limit,w_' + largura;
  if (i > 0 && CLOUDINARY_NOSSA_TRANSFORMACAO.test(partes[i - 1])) partes[i - 1] = nossa;
  else partes.splice(i, 0, nossa);
  return m[1] + partes.join('/') + (m[3] || '');
}

/* lugar (opcional): uma chave de TAMANHOS_FOTO; sem ele, a foto original */
function imgUrl(path, lugar) {
  if (!path) return '/site/imgs/logo.png';
  path = String(path);
  if (path.startsWith('http')) {
    var tamanho = lugar && TAMANHOS_FOTO[lugar];
    return tamanho ? fotoCloudinary(path, tamanho.padrao) : path;
  }
  return (window.API_BASE_URL || 'http://localhost:3333') + path;
}

/* srcset do lugar ('' quando a foto não é do Cloudinary ou o lugar tem uma largura só) */
function imgSrcset(path, lugar) {
  var tamanho = TAMANHOS_FOTO[lugar];
  if (!path || !tamanho || tamanho.larguras.length < 2 || !CLOUDINARY_UPLOAD.test(String(path))) return '';
  return tamanho.larguras.map(function (largura) {
    return fotoCloudinary(String(path), largura) + ' ' + largura + 'w';
  }).join(', ');
}

/* atributos src (e srcset/sizes, se houver) de um <img>, já escapados: '<img' + imgAtributos(url, 'card') + ' alt="...">' */
function imgAtributos(path, lugar) {
  var srcset = imgSrcset(path, lugar);
  return ' src="' + escAtributoFoto(imgUrl(path, lugar)) + '"' +
    (srcset ? ' srcset="' + escAtributoFoto(srcset) + '" sizes="' + TAMANHOS_FOTO[lugar].sizes + '"' : '');
}

function escAtributoFoto(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
