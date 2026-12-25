/* detalhe-kit.js — página de detalhe do kit.
   Mesma estrutura e ordem do detalhe do produto (detalhe.js): galeria, categoria, nome, preço,
   estoque, quantidade + carrinho, "Itens do kit" (no lugar de "Ingredientes"), descrição e voltar. */

var escHtml = window.escapeHtml || function (s) { return s ? String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;') : ''; };

/* todo kit é montado com pacotes de 100 gramas: o texto vai ao lado do preço, no estilo do selo de medida dos produtos a granel */
var SELO_PACOTES_KIT = '<p class="unidade-de-medida">Pacotes de 100g</p>';

function precoKit(valor) {
  return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
}


// "Orégano (50g)", "Azeite (1 un)"; sem quantidade cadastrada, só o nome
function textoItemKit(item) {
  var nome = escHtml(item.custom_name || item.name || 'Item');
  var qtd = Number(item.quantity);
  if (!(qtd > 0)) return nome;
  var unidade = String(item.unit || '').trim();
  var colada = /^(mg|g|kg|ml|l)$/i.test(unidade);
  return nome + ' (' + String(qtd).replace('.', ',') + (unidade ? (colada ? '' : ' ') + escHtml(unidade) : '') + ')';
}

// dado do cache ou da API só é usado se tiver cara de kit (um erro antigo no cache não pode virar página)
function kitValido(kit) {
  return !!kit && typeof kit === 'object' && kit.id != null && !!kit.name;
}

/* ── Kits semelhantes: mesma seção do detalhe do produto; carregam em paralelo ao kit e só aparecem se houver resultado ── */

var KITS_SEMELHANTES_VALIDADE = 5 * 60 * 1000;

// alt vazio: o nome do kit já está escrito no card
function cartaoKitSemelhante(k) {
  return '<a class="semelhante-card" href="' + escHtml(linkKit(k)) + '">' +
    '<img' + imgAtributos(k.image_url, 'semelhante') + ' alt="" loading="lazy" decoding="async">' +
    '<span class="semelhante-nome">' + escHtml(k.name) + '</span>' +
    '<span class="semelhante-preco">' + precoKit(k.price) + '</span>' +
    SELO_PACOTES_KIT +
  '</a>';
}

function skeletonKitsSemelhantes(qtd) {
  var html = '';
  for (var i = 0; i < qtd; i++) {
    html += '<div class="semelhante-card semelhante-skeleton" aria-hidden="true">' +
      '<span class="skeleton skeleton-semelhante-img"></span>' +
      '<span class="skeleton skeleton-texto"></span>' +
      '<span class="skeleton skeleton-texto curto"></span>' +
    '</div>';
  }
  return html;
}

/* kitId: id ou slug do kit. Devolve uma promessa: true se a API respondeu (com ou sem semelhantes),
   false se falhou (a API antiga, por exemplo, só aceita o id). */
function carregarKitsSemelhantes(kitId) {
  var secao = document.getElementById('produtos-semelhantes');
  var lista = document.getElementById('semelhantesLista');
  if (!secao || !lista) return Promise.resolve(true);

  function esconder() {
    secao.hidden = true;
    lista.innerHTML = '';
  }

  function respostaValida(dados) {
    return !!dados && Array.isArray(dados.kits);
  }

  function renderizar(dados) {
    var kits = (respostaValida(dados) ? dados.kits : [])
      .filter(function (k) { return kitValido(k) && String(k.id) !== String(kitId) && String(k.slug) !== String(kitId); });

    if (kits.length === 0) {
      esconder();
      return;
    }

    lista.innerHTML = kits.map(cartaoKitSemelhante).join('');
    secao.hidden = false;
  }

  var chaveCache = 'kits_semelhantes_v1_' + kitId + '_cache';
  var chaveTempo = 'kits_semelhantes_v1_' + kitId + '_timestamp';

  // cache corrompido ou em outro formato não pode impedir a página de carregar: só busca de novo
  try {
    var cacheSalvo = localStorage.getItem(chaveCache);
    var tempoSalvo = localStorage.getItem(chaveTempo);
    if (cacheSalvo && tempoSalvo && (Date.now() - Number(tempoSalvo) < KITS_SEMELHANTES_VALIDADE)) {
      var dadosCache = JSON.parse(cacheSalvo);
      if (respostaValida(dadosCache)) {
        renderizar(dadosCache);
        return Promise.resolve(true);
      }
    }
  } catch (e) { /* segue para o fetch */ }

  lista.innerHTML = skeletonKitsSemelhantes(4);
  secao.hidden = false;

  return (typeof buscarCatalogo === 'function' ? buscarCatalogo : fetch)((window.API_BASE_URL || 'http://localhost:3333') + '/api/kits/' + encodeURIComponent(kitId) + '/similar?limit=8')
    .then(function (r) {
      // erro ou API sem o endpoint (deploy antigo): a seção apenas não aparece
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (dados) {
      renderizar(dados);
      if (!respostaValida(dados)) return true;
      try {
        localStorage.setItem(chaveCache, JSON.stringify(dados));
        localStorage.setItem(chaveTempo, String(Date.now()));
      } catch (e) { /* sem espaço no localStorage: fica sem cache */ }
      return true;
    })
    .catch(function () {
      esconder();
      return false;
    });
}

/* ── Qual kit abrir ──
   /kit/<slug> (endereço amigável, rewrite do vercel.json) ou o endereço antigo ?id=<id>, que continua valendo. */
function chaveDoKit() {
  var caminho = /^\/kit\/([^\/]+)\/?$/.exec(String((window.location && window.location.pathname) || ''));
  if (caminho) {
    try { return decodeURIComponent(caminho[1]); } catch (e) { return caminho[1]; }
  }
  return new URLSearchParams(window.location.search).get('id');
}

/* Busca o kit pelo id ou pelo slug. 404 = não existe.
   Compatibilidade com a API anterior aos endereços amigáveis (o site pode ir ao ar antes da API): ela só
   busca por id e responde erro para o slug; nesse caso o slug é procurado na lista de kits.
   Depois que a API nova estiver no ar, esse caminho deixa de ser usado. */
function buscarKit(chave) {
  var API = window.API_BASE_URL || 'http://localhost:3333';
  return (typeof buscarCatalogo === 'function' ? buscarCatalogo : fetch)(API + '/api/kits/' + encodeURIComponent(chave))
    .then(function (r) {
      if (r.status === 404) throw new Error('kit-inexistente');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().then(function (kit) {
        if (!kitValido(kit)) throw new Error('resposta inválida');
        return kit;
      });
    })
    .catch(function (erro) {
      if (/^\d+$/.test(String(chave)) || (erro && erro.message === 'kit-inexistente')) throw erro;
      return (typeof buscarCatalogo === 'function' ? buscarCatalogo : fetch)(API + '/api/kits')
        .then(function (r) {
          if (!r.ok) throw erro;
          return r.json();
        })
        .then(function (kits) {
          var lista = Array.isArray(kits) ? kits : [];
          for (var i = 0; i < lista.length; i++) {
            if (lista[i] && lista[i].slug === chave && kitValido(lista[i])) return lista[i];
          }
          throw new Error('kit-inexistente');
        });
    });
}

// kit que não existe: a página avisa e pede ao Google para não guardar o endereço
function kitNaoEncontrado(container) {
  container.innerHTML = '<p class="erro-produto">Kit não encontrado.</p>';
  var robots = document.head && document.head.querySelector ? document.head.querySelector('meta[name="robots"]') : null;
  if (!robots && document.createElement && document.head) {
    robots = document.createElement('meta');
    robots.setAttribute('name', 'robots');
    document.head.appendChild(robots);
  }
  if (robots) robots.setAttribute('content', 'noindex');
}

document.addEventListener('DOMContentLoaded', function () {
  const kitId = chaveDoKit(); // id ou slug

  const container = document.getElementById('produto-detalhe');

  if (!kitId) {
    kitNaoEncontrado(container);
    return;
  }

  // em paralelo ao kit; se a API não aceitar o slug (API antiga), tenta de novo pelo id
  var semelhantes = carregarKitsSemelhantes(kitId);

  function renderizarKit(kit) {
    const itens = Array.isArray(kit.items) ? kit.items : [];

    if (String(kit.id) !== String(kitId)) {
      semelhantes.then(function (respondeu) { if (!respondeu) carregarKitsSemelhantes(kit.id); });
    }

    if (typeof atualizarEnderecoNaBarra === 'function') atualizarEnderecoNaBarra('kit', kit);

    if (window.aplicarSeoItem) {
      window.aplicarSeoItem(window.itemSeoDoKit ? window.itemSeoDoKit(kit) : {
        tipo: 'kit',
        id: kit.id,
        slug: kit.slug,
        nome: kit.name,
        descricao: kit.description,
        preco: kit.price,
        estoque: !!kit.stock,
        imagens: [kit.image_url],
        categoria: 'Kits'
      });
    } else {
      document.title = kit.name + ' | Casa Só Pimenta';
    }

    container.innerHTML = `
      <div class="produto-detalhe-card">
        <div class="produto-galeria">
          <div class="produto-detalhe-img">
            <img id="produtoImagemPrincipal"${imgAtributos(kit.image_url, 'detalhe')} alt="${escHtml(kit.name)}" decoding="async" fetchpriority="high">
          </div>
        </div>

        <div class="produto-detalhe-info">
          <span class="produto-categoria">Kits</span>
          <h1>${escHtml(kit.name)}</h1>

          <div class="div-preço-e-qual-unidade">
            <p class="produto-preco">${precoKit(kit.price)}</p>
            ${SELO_PACOTES_KIT}
          </div>

          <div class="produto-estoque">
            <h3>Estoque</h3>
            <p class="${kit.stock ? 'estoque-disponivel' : 'estoque-indisponivel'}">${kit.stock ? 'Disponível' : 'Indisponível'}</p>
          </div>

          <div class="produto-acoes">
            <div class="produto-quantidade">
              <button onclick="decrementarQtd()">−</button>
              <span id="qtdSelecionada">1</span>
              <button onclick="incrementarQtd()">+</button>
            </div>

            <button class="btn-add-carrinho" onclick="adicionarAoCarrinhoDetalhe()" ${!kit.stock ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}>
              <img src="/site/imgs/icones/carrinho.png" alt="Carrinho">
              ${kit.stock ? 'Adicionar ao carrinho' : 'Indisponível'}
            </button>
          </div>

          ${!kit.stock ? '<a href="#produtos-semelhantes" class="link-semelhantes">Ver opções semelhantes disponíveis ↓</a>' : ''}

          ${itens.length > 0 ? `
          <div class="produto-ingredientes">
            <h3>Itens do kit</h3>
            <ul>
              ${itens.map(function (item) { return '<li>' + textoItemKit(item) + '</li>'; }).join('')}
            </ul>
          </div>
          ` : ''}

          <div class="produto-descricao">
            <h3>Descrição</h3>
            <p>${escHtml(kit.description || 'Kit natural de alta qualidade, selecionado com cuidado pela Casa Só Pimenta.')}</p>
          </div>

          <a href="javascript:history.back()" class="btn-voltar">← Voltar</a>
        </div>
      </div>
    `;

    window._produtoAtual = {
      id: kit.id,
      nome: kit.name,
      valor: kit.price,
      img: imgUrl(kit.image_url, 'carrinho'),
      tipo: 'kit',
      estoque: !!kit.stock
    };
  }

  const chaveCache = 'kit_' + kitId + '_cache';
  const chaveTempo = 'kit_' + kitId + '_timestamp';
  const tempoAgora = Date.now();
  const tempoValidade = 5 * 60 * 1000;

  // cache corrompido ou com uma resposta de erro guardada por versões antigas: ignora e busca de novo
  try {
    const cacheSalvo = localStorage.getItem(chaveCache);
    const tempoSalvo = localStorage.getItem(chaveTempo);
    if (cacheSalvo && tempoSalvo && (tempoAgora - Number(tempoSalvo) < tempoValidade)) {
      const kitCache = JSON.parse(cacheSalvo);
      if (kitValido(kitCache)) {
        renderizarKit(kitCache);
        return;
      }
    }
  } catch (e) { /* segue para o fetch */ }

  // página pronta (gerada na publicação): desenha na hora com os dados que vieram dentro da página;
  // a API confere em seguida e só redesenha se mudou algo que o cliente vê (preço, estoque, fotos...)
  var pronto = typeof window.itemPronto === 'function' ? window.itemPronto('kit', kitId) : null;
  if (pronto && !kitValido(pronto)) pronto = null;
  if (pronto) renderizarKit(pronto);

  // até a resposta chegar, o container mostra o skeleton que já vem no HTML (ou a página pronta)
  buscarKit(kitId)
    .then(function (kit) {
      try {
        localStorage.setItem(chaveCache, JSON.stringify(kit));
        localStorage.setItem(chaveTempo, String(tempoAgora));
      } catch (e) { /* sem espaço no localStorage: fica sem cache */ }
      if (!pronto || window.mudouParaOCliente(pronto, kit)) renderizarKit(kit);
    })
    .catch(function (erro) {
      if (erro && erro.message === 'kit-inexistente') kitNaoEncontrado(container);
      else if (pronto) return; // API fora do ar: fica a página pronta (o checkout confere preço e estoque)
      else container.innerHTML = typeof htmlTentarDeNovo === 'function'
        ? htmlTentarDeNovo('Não foi possível carregar o kit.')
        : '<p class="erro-produto">Não foi possível carregar o kit.</p>';
    });
});

/* controle de quantidade (o detalhe.js, que também define estas funções, não é carregado nesta página) */
window.incrementarQtd = function () {
  const el = document.getElementById('qtdSelecionada');
  el.textContent = Number(el.textContent) + 1;
};

window.decrementarQtd = function () {
  const el = document.getElementById('qtdSelecionada');
  const atual = Number(el.textContent);
  if (atual > 1) el.textContent = atual - 1;
};
