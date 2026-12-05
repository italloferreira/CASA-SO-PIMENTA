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

function imgUrl(path) {
  if (!path) return '/site/imgs/logo.png';
  if (path.startsWith('http')) return path;
  return (window.API_BASE_URL || 'http://localhost:3333') + path;
}
