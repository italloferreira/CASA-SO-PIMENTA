/* detalhe-kit.js — página de detalhe do kit.
   Mesma estrutura e ordem do detalhe do produto (detalhe.js): galeria, categoria, nome, preço,
   estoque, quantidade + carrinho, "Itens do kit" (no lugar de "Ingredientes"), descrição e voltar. */

var escHtml = window.escapeHtml || function (s) { return s ? String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;') : ''; };

/* todo kit é montado com pacotes de 100 gramas: o texto vai ao lado do preço, no estilo do selo de medida dos produtos a granel */
var SELO_PACOTES_KIT = '<p class="unidade-de-medida">Pacotes de 100g</p>';

function precoKit(valor) {
  return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
}

function linkDetalheKit(id) {
  return '/site/pages/kits/detalhe/index.html?id=' + encodeURIComponent(id);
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
  return '<a class="semelhante-card" href="' + linkDetalheKit(k.id) + '">' +
    '<img src="' + escHtml(imgUrl(k.image_url)) + '" alt="" loading="lazy" decoding="async">' +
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

function carregarKitsSemelhantes(kitId) {
  var secao = document.getElementById('produtos-semelhantes');
  var lista = document.getElementById('semelhantesLista');
  if (!secao || !lista) return;

  function esconder() {
    secao.hidden = true;
    lista.innerHTML = '';
  }

  function respostaValida(dados) {
    return !!dados && Array.isArray(dados.kits);
  }

  function renderizar(dados) {
    var kits = (respostaValida(dados) ? dados.kits : [])
      .filter(function (k) { return kitValido(k) && String(k.id) !== String(kitId); });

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
        return;
      }
    }
  } catch (e) { /* segue para o fetch */ }

  lista.innerHTML = skeletonKitsSemelhantes(4);
  secao.hidden = false;

  fetch((window.API_BASE_URL || 'http://localhost:3333') + '/api/kits/' + encodeURIComponent(kitId) + '/similar?limit=8')
    .then(function (r) {
      // erro ou API sem o endpoint (deploy antigo): a seção apenas não aparece
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (dados) {
      renderizar(dados);
      if (!respostaValida(dados)) return;
      try {
        localStorage.setItem(chaveCache, JSON.stringify(dados));
        localStorage.setItem(chaveTempo, String(Date.now()));
      } catch (e) { /* sem espaço no localStorage: fica sem cache */ }
    })
    .catch(esconder);
}

document.addEventListener('DOMContentLoaded', function () {
  const params = new URLSearchParams(window.location.search);
  const kitId = params.get('id');

  const container = document.getElementById('produto-detalhe');

  if (!kitId) {
    container.innerHTML = '<p class="erro-produto">Kit não encontrado.</p>';
    return;
  }

  carregarKitsSemelhantes(kitId);

  function renderizarKit(kit) {
    const imgSrc = imgUrl(kit.image_url);
    const itens = Array.isArray(kit.items) ? kit.items : [];

    if (window.aplicarSeoItem) {
      window.aplicarSeoItem({
        tipo: 'kit',
        id: kit.id,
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
            <img id="produtoImagemPrincipal" src="${escHtml(imgSrc)}" alt="${escHtml(kit.name)}" decoding="async">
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
      img: imgSrc,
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

  // até a resposta chegar, o container mostra o skeleton que já vem no HTML
  fetch((window.API_BASE_URL || 'http://localhost:3333') + '/api/kits/' + encodeURIComponent(kitId))
    .then(function (r) {
      if (r.status === 404) throw new Error('kit-inexistente');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (kit) {
      if (!kitValido(kit)) throw new Error('resposta inválida');
      try {
        localStorage.setItem(chaveCache, JSON.stringify(kit));
        localStorage.setItem(chaveTempo, String(tempoAgora));
      } catch (e) { /* sem espaço no localStorage: fica sem cache */ }
      renderizarKit(kit);
    })
    .catch(function (erro) {
      container.innerHTML = erro && erro.message === 'kit-inexistente'
        ? '<p class="erro-produto">Kit não encontrado.</p>'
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
