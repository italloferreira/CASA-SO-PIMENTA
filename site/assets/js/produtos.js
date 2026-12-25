document.addEventListener('DOMContentLoaded', function () {
  const produtosSection = document.querySelector('.produtos-section');
  if (!produtosSection) return;

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.add-carrinho-botao');
    if (btn) {
      if (btn.disabled) return;
      var data = btn.dataset;
      addCarrinho({
        id: data.productId,
        nome: data.productName,
        valor: data.productPrice,
        img: data.productImg,
        tipo: data.productType
      });
      return;
    }

    // Clique em qualquer outra parte do card abre a página de detalhes
    var card = e.target.closest('.cartao[data-href]');
    if (card) window.location.href = card.dataset.href;
  });

  const categoria = produtosSection.dataset.categoria;
  const API_BASE = window.API_BASE_URL || 'http://localhost:3333';

  var todosProdutos = [];
  var total = 0;
  var loading = false;
  var allLoaded = false;
  var sentinel = null;
  var observer = null;
  var termoAtual = '';
  var buscaId = 0;
  var mostrandoPronta = false;

  // <script type="application/json" id="categoria-pronta">{"categoria": ..., "products": [...], "total": n, "kits": [...]}
  function primeiraPaginaPronta() {
    try {
      var el = document.getElementById ? document.getElementById('categoria-pronta') : null;
      if (!el) return null;
      var pronta = JSON.parse(el.textContent || 'null');
      if (!pronta || pronta.categoria !== categoria || !Array.isArray(pronta.products)) return null;
      return pronta;
    } catch (e) {
      return null;
    }
  }

  /* Página de kits: os kits da loja ficam na tabela kits (/api/kits, os mesmos da home) e abrem o
     detalhe do kit. São poucos e vêm numa resposta só, em paralelo à 1ª página de produtos; aparecem
     antes dos produtos que estiverem cadastrados na categoria "kits". Nas outras categorias nada disso roda. */
  var paginaDeKits = categoria === 'kits';
  var kitsDaLoja = [];
  var kitsCarregados = paginaDeKits ? buscarKitsDaLoja() : null;

  // todo kit é montado com pacotes de 100 gramas (mesmo texto da home e do detalhe do kit)
  var SELO_PACOTES_KIT = '<p class="unidade-de-medida">Pacotes de 100g</p>';

  function estaDisponivel(produto) {
    return !!produto.stock && produto.is_active !== 0;
  }

  function escaparTexto(s) {
    if (window.escapeHtml) return window.escapeHtml(s);
    return s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  // falha nos kits não trava a página: fica só com os produtos da categoria
  function buscarKitsDaLoja() {
    return (typeof buscarCatalogo === 'function' ? buscarCatalogo : fetch)(API_BASE + '/api/kits?active=true')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (kits) {
        kitsDaLoja = Array.isArray(kits) ? kits.filter(function (k) { return k && k.id != null && k.name; }) : [];
      })
      .catch(function () { kitsDaLoja = []; });
  }

  // na página de kits, a tela só é desenhada depois que os kits da loja chegaram (ou falharam)
  function esperarKits(promessa) {
    if (!kitsCarregados) return promessa;
    return promessa.then(
      function (dados) { return kitsCarregados.then(function () { return dados; }); },
      function (erro) { return kitsCarregados.then(function () { throw erro; }); }
    );
  }

  // mesmo card dos produtos, levando ao detalhe do kit e com o carrinho em modo "kit"
  function cartaoKitHtml(kit) {
    var disponivel = estaDisponivel(kit);
    var link = escaparTexto(linkKit(kit));
    var nome = escaparTexto(kit.name);
    var imgCarrinho = escaparTexto(imgUrl(kit.image_url, 'carrinho'));

    return '<div class="cartao' + (disponivel ? '' : ' indisponivel') + '"' + (disponivel ? ' data-href="' + link + '"' : '') + '>' +
      (disponivel ? '' : '<div class="overlay-indisponivel"><span>Indisponível</span></div>') +
      '<img' + imgAtributos(kit.image_url, 'card') + ' alt="' + nome + '" loading="lazy" decoding="async">' +
      '<h3>' + (disponivel ? '<a class="cartao-link" href="' + link + '">' + nome + '</a>' : nome) + '</h3>' +
      SELO_PACOTES_KIT +
      '<p>R$ ' + Number(kit.price).toFixed(2).replace('.', ',') + '</p>' +
      '<div>' +
        '<button class="add-carrinho-botao"' + (disponivel ? ' data-product-id="' + escaparTexto(kit.id) + '" data-product-name="' + nome + '" data-product-price="' + escaparTexto(kit.price) + '" data-product-img="' + imgCarrinho + '" data-product-type="kit"' : ' disabled') + '>' +
          '<img src="/site/imgs/icones/carrinho.png" alt="Adicionar ao carrinho">' +
        '</button>' +
      '</div>' +
    '</div>';
  }

  function cartaoHtml(produto) {
    var venda = produto.compare_price || produto.price;
    var valorFormatado = Number(venda).toFixed(2).replace('.', ',');
    const imgCarrinho = escaparTexto(imgUrl(produto.image_url, 'carrinho'));
    const link = escaparTexto(linkProduto(produto));
    const precoHtml = produto.compare_price
      ? '<span style="text-decoration:line-through;color:#999;font-size:12px;">R$ ' + Number(produto.price).toFixed(2).replace('.', ',') + '</span><br><strong style="color:#c53b22;">R$ ' + valorFormatado + '</strong>'
      : 'R$ ' + valorFormatado;

    var disponivel = estaDisponivel(produto);

    var ehGranel = window.CATEGORIAS_GRANEL_100G && window.CATEGORIAS_GRANEL_100G.indexOf(produto.category_slug) !== -1;

    return '<div class="cartao' + (disponivel ? '' : ' indisponivel') + '"' + (disponivel ? ' data-href="' + link + '"' : '') + '>' +
      (disponivel ? '' : '<div class="overlay-indisponivel"><span>Indisponível</span></div>') +
      '<img' + imgAtributos(produto.image_url, 'card') + ' alt="' + (window.escapeHtml ? window.escapeHtml(produto.name) : produto.name) + '" loading="lazy" decoding="async">' +
      '<h3>' + (disponivel ? '<a class="cartao-link" href="' + link + '">' + (window.escapeHtml ? window.escapeHtml(produto.name) : produto.name) + '</a>' : (window.escapeHtml ? window.escapeHtml(produto.name) : produto.name)) + '</h3>' +
      (ehGranel ? '<p class="unidade-de-medida">100g</p>' : '') +
      '<p>' + precoHtml + '</p>' +
      '<div>' +
        '<button class="add-carrinho-botao"' + (disponivel ? ' data-product-id="' + produto.id + '" data-product-name="' + (window.escapeHtml ? window.escapeHtml(produto.name) : produto.name) + '" data-product-price="' + venda + '" data-product-img="' + imgCarrinho + '" data-product-type="produto" data-product-categoria="' + categoria + '"' : ' disabled') + '>' +
          '<img src="/site/imgs/icones/carrinho.png" alt="Adicionar ao carrinho">' +
        '</button>' +
      '</div>' +
    '</div>';
  }

  // spans em vez de div/p/h3: o .cartao do produtos.css estiliza esses elementos internos
  function skeletonCartoes(qtd, mensagem) {
    var html = '<span class="sr-only">' + mensagem + '</span>';
    for (var i = 0; i < qtd; i++) {
      html += '<div class="cartao cartao-skeleton" aria-hidden="true">' +
        '<span class="skeleton skeleton-img"></span>' +
        '<span class="skeleton skeleton-titulo"></span>' +
        '<span class="skeleton skeleton-preco"></span>' +
        '<span class="skeleton skeleton-botao"></span>' +
      '</div>';
    }
    return html;
  }

  function atualizarSentinel() {
    if (sentinel) sentinel.remove();
    if (observer) observer.disconnect();

    // durante uma pesquisa a lista mostrada já é o resultado completo
    if (allLoaded || termoAtual) return;

    sentinel = document.createElement('div');
    sentinel.className = 'sentinel skeleton-sentinel';
    sentinel.innerHTML = skeletonCartoes(4, 'Carregando mais...');
    produtosSection.appendChild(sentinel);

    observer = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting && !loading && !allLoaded) {
        carregarPagina();
      }
    }, { rootMargin: '300px' });
    observer.observe(sentinel);
  }

  function renderizarProdutos(produtos) {
    produtosSection.innerHTML = '';

    // página de kits: os kits da loja vêm antes (filtrados pela pesquisa, se houver)
    var kits = termoAtual ? filtrarPorNome(kitsDaLoja, termoAtual) : kitsDaLoja;

    if (produtos.length === 0 && kits.length === 0) {
      produtosSection.innerHTML = paginaDeKits ? '<p>Nenhum kit encontrado.</p>' : '<p>Nenhum produto encontrado.</p>';
      return;
    }

    kits.forEach(function (k) {
      produtosSection.innerHTML += cartaoKitHtml(k);
    });

    produtos.forEach(function (p) {
      produtosSection.innerHTML += cartaoHtml(p);
    });
  }

  function carregarPagina() {
    if (loading || allLoaded) return;
    loading = true;

    if (todosProdutos.length === 0) {
      // página pronta (gerada na publicação): a 1ª página da categoria vem dentro do HTML e aparece na
      // hora; a resposta da API substitui quando chegar. Sem ela, o esqueleto de sempre.
      var pronta = primeiraPaginaPronta();
      if (pronta) {
        mostrandoPronta = true;
        if (paginaDeKits && kitsDaLoja.length === 0 && Array.isArray(pronta.kits)) {
          kitsDaLoja = pronta.kits.filter(function (k) { return k && k.id != null && k.name; });
        }
        renderizarProdutos(pronta.products);
      } else {
        produtosSection.innerHTML = skeletonCartoes(8, 'Carregando produtos...');
      }
    }

    esperarKits((typeof buscarCatalogo === 'function' ? buscarCatalogo : fetch)(API_BASE + '/api/products?category=' + encodeURIComponent(categoria) + '&limit=20&offset=' + todosProdutos.length)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }))
      .then(function (data) {
        todosProdutos = todosProdutos.concat(data.products);
        total = data.total;
        allLoaded = todosProdutos.length >= total;
        loading = false;

        // não sobrescreve o resultado de uma pesquisa em andamento
        if (!termoAtual) renderizarProdutos(todosProdutos);
        atualizarSentinel();
      })
      .catch(function () {
        if (todosProdutos.length === 0 && !termoAtual) {
          // API fora do ar: a página pronta continua na tela
          if (mostrandoPronta) { /* nada a trocar */ }
          // página de kits: se só os produtos falharem, os kits da loja continuam na tela
          else if (kitsDaLoja.length > 0) renderizarProdutos([]);
          else produtosSection.innerHTML = typeof htmlTentarDeNovo === 'function'
            ? htmlTentarDeNovo('Não foi possível carregar os produtos.')
            : '<p>Não foi possível carregar os produtos.</p>';
        }
        loading = false;
        // sem recriar a sentinela: visível, ela dispararia o observer na hora e
        // repetiria a requisição em loop enquanto a API estiver fora
        if (sentinel) sentinel.remove();
        if (observer) observer.disconnect();
      });
  }

  function normalizar(texto) {
    return (texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  function filtrarPorNome(produtos, termo) {
    var busca = normalizar(termo);
    return produtos.filter(function (p) {
      return normalizar(p.name).indexOf(busca) !== -1;
    });
  }

  function filterProducts(term) {
    termoAtual = (term || '').trim();
    var id = ++buscaId;

    if (!termoAtual) {
      renderizarProdutos(todosProdutos);
      atualizarSentinel();
      return;
    }

    var locais = filtrarPorNome(todosProdutos, termoAtual);
    atualizarSentinel();

    // categoria inteira já carregada: o filtro local é completo
    if (allLoaded) {
      renderizarProdutos(locais);
      return;
    }

    if (locais.length > 0) {
      renderizarProdutos(locais);
    } else {
      produtosSection.innerHTML = skeletonCartoes(4, 'Buscando...');
    }

    // senão, busca no servidor os produtos desta categoria que ainda não foram carregados
    esperarKits((typeof buscarCatalogo === 'function' ? buscarCatalogo : fetch)(API_BASE + '/api/products/search?q=' + encodeURIComponent(termoAtual) + '&category=' + encodeURIComponent(categoria))
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }))
      .then(function (results) {
        if (id !== buscaId) return; // usuário já digitou outra coisa
        renderizarProdutos(results);
      })
      .catch(function () {
        if (id !== buscaId) return;
        renderizarProdutos(locais);
      });
  }

  var inputPesquisa = document.querySelector('.pesquisa');
  if (inputPesquisa) {
    inputPesquisa.addEventListener('input', function () {
      filterProducts(this.value);
    });
  }

  carregarPagina();
});
