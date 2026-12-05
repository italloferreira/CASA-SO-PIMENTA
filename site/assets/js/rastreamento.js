/* rastreamento.js — pixels de anúncios e de análise, com o aviso de cookies da LGPD

   Ferramentas (IDs em window.RASTREAMENTO, no config.js):
   - Meta Pixel: mede os anúncios do Instagram/Facebook e monta públicos.
   - Google tag (gtag.js): Google Analytics 4 ('G-...') e, se houver, Google Ads ('AW-...').
   - Microsoft Clarity: mapa de calor e gravações de sessão (onde os clientes clicam).

   Como funciona:
   - Sem nenhum ID configurado: não faz nada (nenhuma requisição, nenhum aviso). O site fica igual.
   - Fora da produção (preview da Vercel, localhost, qualquer endereço que não seja
     casasopimenta.com.br ou www.casasopimenta.com.br): também não faz nada, como se não houvesse
     ID, para os testes não sujarem as estatísticas. O ambiente vem de window.AMBIENTE (config.js).
   - Com algum ID: mostra o aviso de cookies no rodapé da tela. As ferramentas só carregam depois
     do "Aceitar". A escolha fica no localStorage (CHAVE_CONSENTIMENTO) e o aviso não volta.
     O link "Preferências de cookies" (criado aqui no rodapé) reabre o aviso para mudar de ideia.
   - Se um rastreador for bloqueado (adblock, rede), as filas fbq/gtag/clarity seguem sem erro.

   Eventos de e-commerce: window.rastrear(nome, dados) — nunca dá erro e, sem consentimento, não envia nada.
   Nomes (os do Google Analytics 4; o Meta recebe o equivalente):
     'view_item'      -> ViewContent       detalhe de produto/kit (seo.js)
     'add_to_cart'    -> AddToCart         carrinho.js
     'begin_checkout' -> InitiateCheckout  checkout.js
     'purchase'       -> Purchase          checkout.js
   dados = {
     itens: [{ id, tipo: 'produto' | 'kit', nome, preco (ou valor), quantidade, categoria }],
     valor,     // opcional: total do evento; sem ele, soma preço x quantidade dos itens
     pedidoId,  // obrigatório no 'purchase' (sem ele o evento é ignorado)
     frete,     // opcional, só no 'purchase'
     cupom      // opcional: código do cupom (letras, números, - e _)
   }
   Os itens do carrinho (localStorage 'carrinho') já estão nesse formato: dá para passar direto.
   Os ids viram 'P-<id>' (produto) e 'KIT-<id>' (kit): os mesmos do feed do Google Merchant
   (server/src/controllers/seoController.js) e do sku do JSON-LD (seo.js), para os anúncios de
   catálogo casarem o evento com o produto. Qualquer outro campo é descartado: nome, e-mail,
   telefone, CPF ou endereço do cliente nunca saem daqui.

   Checkout (para quem for ligar InitiateCheckout e Purchase no checkout.js):
     // ao abrir o checkout com itens no carrinho (1 vez por carregamento de página):
     if (window.rastrear) window.rastrear('begin_checkout', { itens: getCarrinho() });
     // quando o pagamento for APROVADO (cartão aprovado / PIX confirmado), com os itens guardados
     // ANTES de o carrinho ser apagado (mostrarTelaConfirmacao limpa o localStorage):
     if (window.rastrear) window.rastrear('purchase', { pedidoId: pedido.id, valor: totalCobrado, frete: frete, cupom: codigo, itens: itensDoPedido });
   O 'purchase' de um mesmo pedidoId só sai uma vez: a lista dos pedidos já enviados fica no
   localStorage (CHAVE_PEDIDOS), então repetir a chamada (polling do PIX, recarregar a página,
   mostrar a confirmação de novo) não duplica a venda. O id do pedido também vai como
   eventID (Meta) e transaction_id (Google), que as próprias ferramentas usam para deduplicar. */

(function () {
  'use strict';

  if (window.rastrear && window.rastrear.instalado) return; // script incluído duas vezes

  var CHAVE_CONSENTIMENTO = 'csp_consentimento_cookies_v1'; // mude o "v1" para pedir o consentimento de novo
  var CHAVE_PEDIDOS = 'csp_rastreamento_pedidos_v1';
  var POLITICA_URL = '/site/pages/privacidade/index.html#cookies';
  var CSS_URL = '/site/assets/css/rastreamento.css';
  var MOEDA = 'BRL';
  var MAX_FILA = 30;
  var MAX_PEDIDOS_GUARDADOS = 50;

  // link de troca de senha (token na URL): nenhuma ferramenta carrega nesta página
  var PAGINAS_SEM_RASTREAMENTO = /\/login\/reset-password\//;
  // páginas que mostram dados do cliente: o Clarity grava os cliques, mas não os textos
  var PAGINAS_MASCARADAS = /\/(conta|pedidos|checkout|login)\//;
  // primeiro nome do cliente no cabeçalho (auth.js): mascarado no Clarity em todas as páginas
  var SELETOR_NOME_CLIENTE = '.usuario-section, #usuarioNome, .menu-mobile-usuario, #usuarioDropdown';
  // cookies das ferramentas, apagados quando o cliente recusa
  var COOKIES_FERRAMENTAS = /^(_ga|_gid|_gat|_gcl_|_fbp$|_fbc$|_clck$|_clsk$)/;

  var EVENTOS_META = {
    view_item: 'ViewContent',
    add_to_cart: 'AddToCart',
    begin_checkout: 'InitiateCheckout',
    purchase: 'Purchase'
  };

  var cfg = lerConfiguracao(window.RASTREAMENTO);
  if (!naProducao()) cfg.ativo = false; // preview e local: nenhuma ferramenta, nenhum evento, nenhum aviso
  var paginaExcluida = PAGINAS_SEM_RASTREAMENTO.test(caminhoAtual());
  var escolhaEmMemoria = null;    // vale quando o localStorage não funciona (modo privado antigo)
  var ferramentasCarregadas = false;
  var fila = [];                  // eventos à espera do "Aceitar": ficam só na memória da página
  var enviadosNestaPagina = {};   // view_item e begin_checkout: uma vez por carregamento
  var pedidosEmMemoria = {};
  var banner = null;
  var cssPronto = false;
  var focoAntes = null;

  rastrear.instalado = true;
  window.rastrear = rastrear;
  window.abrirPreferenciasCookies = function () { abrirBanner(true); };

  if (!cfg.ativo || paginaExcluida) return; // nada configurado: site exatamente como antes

  if (window.addEventListener) window.addEventListener('resize', atualizarAltura);
  quandoDomPronto(function () {
    injetarCss();
    ligarLinksPreferencias();
    var escolha = escolhaAtual();
    if (escolha === 'aceito') carregarFerramentas();
    else if (escolha !== 'recusado') abrirBanner(false);
  });

  /* ── API pública ── */

  function rastrear(nome, dados) {
    try {
      if (!cfg.ativo || paginaExcluida) return;
      if (escolhaAtual() === 'recusado') return;
      var evento = montarEvento(nome, dados);
      if (!evento) return;
      if (ferramentasCarregadas) enviar(evento);
      else if (fila.length < MAX_FILA) fila.push(evento); // aguardando o "Aceitar": nada sai do navegador
    } catch (e) {
      /* rastreamento nunca quebra a página */
    }
  }

  /* ── Configuração ── */

  function lerConfiguracao(bruta) {
    var c = bruta && typeof bruta === 'object' ? bruta : {};

    var meta = limpo(c.metaPixelId);
    if (meta && !/^\d{6,20}$/.test(meta)) { avisar('metaPixelId inválido (só números)', meta); meta = ''; }

    var google = [];
    var lista = Array.isArray(c.googleTagIds) ? c.googleTagIds : (c.googleTagIds ? [c.googleTagIds] : []);
    lista.forEach(function (id) {
      id = limpo(id).toUpperCase();
      if (!id) return;
      if (!/^(G|AW|GT|DC)-[A-Z0-9]{4,20}$/.test(id)) { avisar('ID do Google inválido (use G-... ou AW-...)', id); return; }
      if (google.indexOf(id) === -1) google.push(id);
    });

    var conversao = limpo(c.googleAdsConversaoCompra);
    if (conversao && !/^AW-\d{6,15}\/[A-Za-z0-9_-]{4,40}$/.test(conversao)) {
      avisar('googleAdsConversaoCompra inválido (use AW-123456789/rotulo)', conversao);
      conversao = '';
    }
    if (conversao && google.indexOf(conversao.split('/')[0]) === -1) google.push(conversao.split('/')[0]);

    var clarity = limpo(c.clarityProjectId).toLowerCase();
    if (clarity && !/^[a-z0-9]{6,20}$/.test(clarity)) { avisar('clarityProjectId inválido', clarity); clarity = ''; }

    return {
      meta: meta,
      google: google,
      temAds: google.some(function (id) { return id.indexOf('AW-') === 0; }),
      conversaoCompra: conversao,
      clarity: clarity,
      ativo: !!(meta || google.length || clarity)
    };
  }

  // mesma regra do config.js; sem o config.js, decide pelo endereço da página
  function naProducao() {
    if (typeof window.AMBIENTE === 'string') return window.AMBIENTE === 'producao';
    var host = '';
    try { host = String(window.location.hostname || '').toLowerCase().replace(/\.$/, ''); } catch (e) { /* sem location */ }
    return host === 'casasopimenta.com.br' || host === 'www.casasopimenta.com.br';
  }

  /* ── Consentimento ── */

  function escolhaAtual() {
    try {
      var bruto = window.localStorage.getItem(CHAVE_CONSENTIMENTO);
      if (bruto) {
        var salvo = JSON.parse(bruto);
        if (salvo && (salvo.escolha === 'aceito' || salvo.escolha === 'recusado')) return salvo.escolha;
      }
    } catch (e) { /* localStorage indisponível: usa a memória */ }
    return escolhaEmMemoria;
  }

  function salvarEscolha(escolha) {
    escolhaEmMemoria = escolha;
    try {
      window.localStorage.setItem(CHAVE_CONSENTIMENTO, JSON.stringify({ escolha: escolha, data: new Date().toISOString() }));
    } catch (e) { /* sem localStorage: vale só nesta página */ }
  }

  function decidir(escolha) {
    var jaRodavam = ferramentasCarregadas;
    salvarEscolha(escolha);
    fecharBanner();
    if (escolha === 'aceito') {
      carregarFerramentas();
      return;
    }
    fila = [];
    apagarCookiesDasFerramentas();
    // as ferramentas já estavam rodando nesta página: recarrega para tirá-las da memória de vez
    if (jaRodavam) {
      try { window.location.reload(); } catch (e) { /* ignora */ }
    }
  }

  function apagarCookiesDasFerramentas() {
    try {
      var nomes = String(document.cookie || '').split(';').map(function (c) {
        return c.split('=')[0].trim();
      }).filter(function (nome) { return COOKIES_FERRAMENTAS.test(nome); });
      if (!nomes.length) return;
      var partes = String(window.location.hostname || '').split('.');
      var dominios = [''];
      for (var i = 0; i < partes.length - 1; i++) dominios.push('; domain=.' + partes.slice(i).join('.'));
      nomes.forEach(function (nome) {
        dominios.forEach(function (dominio) {
          document.cookie = nome + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + dominio;
        });
      });
    } catch (e) { /* ignora */ }
  }

  /* ── Carregamento das ferramentas (só depois do "Aceitar") ── */

  function carregarFerramentas() {
    if (ferramentasCarregadas) return;
    ferramentasCarregadas = true;
    if (cfg.meta) chamar(carregarMeta);
    if (cfg.google.length) chamar(carregarGoogle);
    if (cfg.clarity) chamar(carregarClarity);
    var pendentes = fila;
    fila = [];
    pendentes.forEach(function (evento) { chamar(function () { enviar(evento); }); });
  }

  function carregarMeta() {
    if (typeof window.fbq !== 'function') {
      // mesmo stub do código oficial do Meta Pixel: guarda as chamadas até o fbevents.js chegar
      var fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
        else fbq.queue.push(arguments);
      };
      if (!window._fbq) window._fbq = fbq;
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.queue = [];
      window.fbq = fbq;
      inserirScript('https://connect.facebook.net/en_US/fbevents.js');
    }
    // sem "configuração automática": o pixel não lê sozinho textos de botões nem dados da página
    window.fbq('set', 'autoConfig', false, cfg.meta);
    window.fbq('init', cfg.meta);
    window.fbq('track', 'PageView');
  }

  function carregarGoogle() {
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
      window.gtag = function () { window.dataLayer.push(arguments); };
    }
    // o visitante clicou em "Aceitar": consentimento concedido (Google Consent Mode)
    window.gtag('consent', 'default', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted'
    });
    window.gtag('js', new Date());
    cfg.google.forEach(function (id) { window.gtag('config', id); }); // o config do G- já envia o page_view
    inserirScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(cfg.google[0]));
  }

  function carregarClarity() {
    mascararDadosDoCliente();
    if (typeof window.clarity !== 'function') {
      window.clarity = function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
    }
    inserirScript('https://www.clarity.ms/tag/' + encodeURIComponent(cfg.clarity));
    window.clarity('consent');
  }

  // Clarity: data-clarity-mask esconde os textos do elemento (e dos filhos) nas gravações
  function mascararDadosDoCliente() {
    if (PAGINAS_MASCARADAS.test(caminhoAtual()) && document.body) {
      document.body.setAttribute('data-clarity-mask', 'True');
    }
    var nomes = document.querySelectorAll(SELETOR_NOME_CLIENTE);
    for (var i = 0; i < nomes.length; i++) nomes[i].setAttribute('data-clarity-mask', 'True');
  }

  function inserirScript(src) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    // bloqueado (adblock) ou sem rede: as filas continuam funcionando e o site não muda
    s.onerror = function () {};
    (document.head || document.body || document.documentElement).appendChild(s);
  }

  /* ── Eventos ── */

  function montarEvento(nome, dados) {
    var nomeMeta = EVENTOS_META[nome];
    if (!nomeMeta) return null;
    dados = dados && typeof dados === 'object' ? dados : {};

    var itens = (Array.isArray(dados.itens) ? dados.itens : []).map(normalizarItem).filter(Boolean);
    if (!itens.length) return null;

    var pedidoId = '';
    if (nome === 'purchase') {
      pedidoId = codigo(dados.pedidoId);
      if (!pedidoId) return null; // sem id não dá para evitar compra duplicada
    }

    var valor = numero(dados.valor);
    if (valor === null) {
      valor = arredondar(itens.reduce(function (soma, i) { return soma + i.preco * i.quantidade; }, 0));
    }
    var quantidadeTotal = itens.reduce(function (soma, i) { return soma + i.quantidade; }, 0);

    var meta = {
      content_ids: itens.map(function (i) { return i.id; }),
      content_type: 'product',
      contents: itens.map(function (i) { return { id: i.id, quantity: i.quantidade, item_price: i.preco }; }),
      value: valor,
      currency: MOEDA
    };
    if (itens.length === 1) {
      meta.content_name = itens[0].nome;
      if (itens[0].categoria) meta.content_category = itens[0].categoria;
    }
    if (nome === 'begin_checkout' || nome === 'purchase') meta.num_items = quantidadeTotal;

    var google = {
      currency: MOEDA,
      value: valor,
      items: itens.map(function (i) {
        var g = { item_id: i.id, item_name: i.nome, price: i.preco, quantity: i.quantidade };
        if (i.categoria) g.item_category = i.categoria;
        if (cfg.temAds) g.google_business_vertical = 'retail'; // remarketing dinâmico do Google Ads
        return g;
      })
    };
    if (pedidoId) google.transaction_id = pedidoId;
    var frete = numero(dados.frete);
    if (nome === 'purchase' && frete !== null) google.shipping = frete;
    var cupom = codigo(dados.cupom).toUpperCase();
    if (cupom && (nome === 'begin_checkout' || nome === 'purchase')) google.coupon = cupom;

    return {
      nome: nome,
      nomeMeta: nomeMeta,
      meta: meta,
      google: google,
      pedidoId: pedidoId,
      chave: nome + ':' + meta.content_ids.join(',')
    };
  }

  function normalizarItem(item) {
    if (!item || typeof item !== 'object') return null;
    var id = idItem(item.id, item.tipo);
    if (!id) return null;
    var preco = numero(item.preco !== undefined && item.preco !== null ? item.preco : item.valor);
    var quantidade = Math.floor(Number(item.quantidade));
    return {
      id: id,
      nome: texto(item.nome, 150) || id,
      preco: preco === null ? 0 : preco,
      quantidade: quantidade > 0 ? Math.min(quantidade, 9999) : 1,
      categoria: texto(item.categoria, 100)
    };
  }

  // mesmo formato do feed do Google Merchant: 'P-12' (produto) e 'KIT-3' (kit)
  function idItem(id, tipo) {
    var bruto = String(id === undefined || id === null ? '' : id).trim();
    var prefixado = /^(P|KIT)-(\d{1,12})$/i.exec(bruto);
    if (prefixado) return prefixado[1].toUpperCase() + '-' + prefixado[2];
    if (!/^\d{1,12}$/.test(bruto)) return '';
    return (tipo === 'kit' ? 'KIT-' : 'P-') + bruto;
  }

  function enviar(evento) {
    if (evento.nome === 'purchase') {
      if (pedidoJaEnviado(evento.pedidoId)) return;
      marcarPedidoEnviado(evento.pedidoId);
    } else if (evento.nome === 'view_item' || evento.nome === 'begin_checkout') {
      if (enviadosNestaPagina[evento.chave]) return;
      enviadosNestaPagina[evento.chave] = true;
    }

    if (cfg.meta) {
      chamar(function () {
        if (evento.pedidoId) window.fbq('track', evento.nomeMeta, evento.meta, { eventID: 'pedido-' + evento.pedidoId });
        else window.fbq('track', evento.nomeMeta, evento.meta);
      });
    }
    if (cfg.google.length) {
      chamar(function () { window.gtag('event', evento.nome, evento.google); });
      if (evento.nome === 'purchase' && cfg.conversaoCompra) {
        chamar(function () {
          window.gtag('event', 'conversion', {
            send_to: cfg.conversaoCompra,
            value: evento.google.value,
            currency: MOEDA,
            transaction_id: evento.pedidoId
          });
        });
      }
    }
    if (cfg.clarity) {
      // no Clarity o evento só marca a gravação (dá para filtrar "sessões que compraram")
      chamar(function () { window.clarity('event', evento.nome); });
    }
  }

  function lerPedidosEnviados() {
    try {
      var lista = JSON.parse(window.localStorage.getItem(CHAVE_PEDIDOS) || '[]');
      return Array.isArray(lista) ? lista : [];
    } catch (e) {
      return [];
    }
  }

  function pedidoJaEnviado(id) {
    return !!pedidosEmMemoria[id] || lerPedidosEnviados().indexOf(id) !== -1;
  }

  function marcarPedidoEnviado(id) {
    pedidosEmMemoria[id] = true;
    try {
      var lista = lerPedidosEnviados();
      lista.push(id);
      window.localStorage.setItem(CHAVE_PEDIDOS, JSON.stringify(lista.slice(-MAX_PEDIDOS_GUARDADOS)));
    } catch (e) { /* sem localStorage: a memória evita duplicar nesta página */ }
  }

  /* ── Aviso de cookies ── */

  function injetarCss() {
    if (document.querySelector('link[href="' + CSS_URL + '"]')) { cssPronto = true; return; }
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = CSS_URL;
    css.onload = css.onerror = function () {
      cssPronto = true;
      if (banner) banner.el.style.visibility = '';
      atualizarAltura();
    };
    document.head.appendChild(css);
  }

  function nomesFerramentas() {
    var nomes = [];
    if (cfg.google.length) nomes.push('Google');
    if (cfg.meta) nomes.push('Meta');
    if (cfg.clarity) nomes.push('Microsoft Clarity');
    if (nomes.length < 2) return nomes[0] || '';
    return nomes.slice(0, -1).join(', ') + ' e ' + nomes[nomes.length - 1];
  }

  function criarBotao(rotulo, classe, acao) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = classe;
    b.textContent = rotulo;
    b.addEventListener('click', acao);
    return b;
  }

  function criarBanner() {
    var el = document.createElement('div');
    el.className = 'banner-cookies';
    el.id = 'bannerCookies';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Aviso de cookies');

    var fechar = criarBotao('×', 'banner-cookies-fechar', fecharBanner);
    fechar.setAttribute('aria-label', 'Fechar sem alterar a escolha');
    fechar.hidden = true;

    var texto = document.createElement('p');
    texto.className = 'banner-cookies-texto';
    texto.appendChild(document.createTextNode(
      'Usamos cookies de medição e de anúncios (' + nomesFerramentas() + ') para entender como o site é usado ' +
      'e melhorar nossas campanhas. Eles só são ativados se você aceitar. Saiba mais na '
    ));
    var link = document.createElement('a');
    link.href = POLITICA_URL;
    link.textContent = 'Política de Privacidade';
    texto.appendChild(link);
    texto.appendChild(document.createTextNode('.'));

    var atual = document.createElement('p');
    atual.className = 'banner-cookies-atual';
    atual.hidden = true;

    var botoes = document.createElement('div');
    botoes.className = 'banner-cookies-botoes';
    var recusar = criarBotao('Recusar', 'banner-cookies-botao banner-cookies-recusar', function () { decidir('recusado'); });
    var aceitar = criarBotao('Aceitar', 'banner-cookies-botao banner-cookies-aceitar', function () { decidir('aceito'); });
    botoes.appendChild(recusar);
    botoes.appendChild(aceitar);

    el.appendChild(fechar);
    el.appendChild(texto);
    el.appendChild(atual);
    el.appendChild(botoes);

    el.addEventListener('keydown', function (e) {
      if ((e.key === 'Escape' || e.key === 'Esc') && !fechar.hidden) fecharBanner();
    });

    return { el: el, fechar: fechar, atual: atual, primeiroBotao: recusar };
  }

  // reaberto = veio do link "Preferências de cookies" (mostra a escolha atual e o botão de fechar)
  function abrirBanner(reaberto) {
    if (!cfg.ativo || paginaExcluida) return;
    quandoDomPronto(function () {
      try {
        if (!banner) {
          banner = criarBanner();
          if (!cssPronto) banner.el.style.visibility = 'hidden'; // até o CSS chegar
          document.body.appendChild(banner.el);
        }
        var escolha = escolhaAtual();
        banner.atual.textContent = escolha === 'aceito'
          ? 'Sua escolha atual: cookies aceitos.'
          : escolha === 'recusado' ? 'Sua escolha atual: cookies recusados.' : '';
        banner.atual.hidden = !(reaberto && escolha);
        banner.fechar.hidden = !reaberto;
        banner.el.hidden = false;
        document.body.classList.add('banner-cookies-aberto');
        atualizarAltura();
        if (reaberto) {
          focoAntes = document.activeElement;
          banner.primeiroBotao.focus();
        }
      } catch (e) { /* ignora */ }
    });
  }

  function fecharBanner() {
    if (!banner) return;
    banner.el.hidden = true;
    document.body.classList.remove('banner-cookies-aberto');
    if (focoAntes && typeof focoAntes.focus === 'function') {
      try { focoAntes.focus(); } catch (e) { /* ignora */ }
    }
    focoAntes = null;
  }

  // altura do aviso numa variável CSS: no celular o botão do WhatsApp sobe para não ficar embaixo dele
  function atualizarAltura() {
    try {
      if (!banner || banner.el.hidden) return;
      document.documentElement.style.setProperty('--banner-cookies-altura', banner.el.offsetHeight + 'px');
    } catch (e) { /* ignora */ }
  }

  /* ── "Preferências de cookies": link no rodapé e botões [data-preferencias-cookies] ── */

  function abrirPorLink(e) {
    if (e && e.preventDefault) e.preventDefault();
    abrirBanner(true);
  }

  function ligarLinksPreferencias() {
    var botoes = document.querySelectorAll('[data-preferencias-cookies]');
    for (var i = 0; i < botoes.length; i++) {
      botoes[i].hidden = false;
      botoes[i].addEventListener('click', abrirPorLink);
    }

    var rodape = document.querySelector('footer');
    if (!rodape || rodape.querySelector('.link-preferencias-cookies')) return;

    var link = document.createElement('a');
    link.href = '#preferencias-cookies';
    link.className = 'link-preferencias-cookies';
    link.setAttribute('role', 'button');
    link.addEventListener('click', abrirPorLink);
    link.addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.key === 'Spacebar') abrirPorLink(e);
    });

    // imita a estrutura do link da Política de Privacidade do rodapé, para herdar o mesmo estilo
    var politica = rodape.querySelector('a[href*="/privacidade/"]');
    if (politica && politica.parentNode && politica.parentNode.tagName === 'LI') {
      // <li><a>Privacidade</a></li>
      link.textContent = 'Preferências de cookies';
      var li = document.createElement('li');
      li.appendChild(link);
      politica.parentNode.parentNode.insertBefore(li, politica.parentNode.nextSibling);
    } else if (politica && politica.querySelector('li')) {
      // <a><li>Política de Privacidade</li></a>
      var item = document.createElement('li');
      item.textContent = 'Preferências de cookies';
      link.appendChild(item);
      politica.parentNode.insertBefore(link, politica.nextSibling);
    } else if (politica) {
      link.textContent = 'Preferências de cookies';
      politica.parentNode.insertBefore(link, politica.nextSibling);
    } else {
      // rodapé sem link da política (ex.: página de links da bio)
      link.textContent = 'Preferências de cookies';
      var p = document.createElement('p');
      p.className = 'rodape-preferencias-cookies';
      p.appendChild(link);
      rodape.appendChild(p);
    }
  }

  /* ── Utilitários ── */

  function quandoDomPronto(fn) {
    if (document.body && document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  function chamar(fn) {
    try { fn(); } catch (e) { /* uma ferramenta com problema não derruba as outras nem a página */ }
  }

  function caminhoAtual() {
    try { return String(window.location.pathname || ''); } catch (e) { return ''; }
  }

  function limpo(valor) {
    return typeof valor === 'string' || typeof valor === 'number' ? String(valor).trim() : '';
  }

  function texto(valor, limite) {
    if (typeof valor !== 'string' && typeof valor !== 'number') return '';
    return String(valor).replace(/\s+/g, ' ').trim().slice(0, limite);
  }

  // códigos curtos (id do pedido, cupom): só letras, números, - e _
  function codigo(valor) {
    var s = limpo(valor);
    return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? s : '';
  }

  function numero(valor) {
    if (valor === undefined || valor === null || valor === '' || typeof valor === 'boolean') return null;
    var n = typeof valor === 'string' ? Number(valor.replace(',', '.')) : Number(valor);
    return isFinite(n) && n >= 0 ? arredondar(n) : null;
  }

  function arredondar(n) {
    return Math.round(n * 100) / 100;
  }

  function avisar(mensagem, valor) {
    try { if (window.console) window.console.warn('[rastreamento] ' + mensagem + ':', valor); } catch (e) { /* ignora */ }
  }
})();
