/* carrinho.js — carrinho local + checkout via API */

var API = window.API_BASE_URL || 'http://localhost:3333';

window.disponibilidadeCache = {};

window.escapeHtml = function (str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

/* ── Identidade dos itens: tipo + id ──
   Produto e kit têm ids independentes (produto 11 e kit 11 são coisas diferentes), então todo item
   do carrinho é identificado pelo par tipo + id: somar, diminuir, remover e a disponibilidade.
   Item salvo antes do campo "tipo" existir (carrinho antigo no navegador) é um produto. */
function tipoItemCarrinho(item) {
  return item && item.tipo === 'kit' ? 'kit' : 'produto';
}

function chaveItemCarrinho(item) {
  return tipoItemCarrinho(item) + ':' + String(item && item.id);
}

function mesmoItemCarrinho(a, b) {
  return chaveItemCarrinho(a) === chaveItemCarrinho(b);
}

window.tipoItemCarrinho = tipoItemCarrinho;
window.chaveItemCarrinho = chaveItemCarrinho;
window.mesmoItemCarrinho = mesmoItemCarrinho;

/* lê o carrinho do navegador; item sem tipo vira produto (vale para os carrinhos antigos) */
function lerCarrinho() {
  var carrinho;
  try {
    carrinho = JSON.parse(localStorage.getItem('carrinho'));
  } catch (e) {
    carrinho = null;
  }
  if (!Array.isArray(carrinho)) return [];
  return carrinho.filter(function (item) { return item && item.id !== undefined && item.id !== null; })
    .map(function (item) {
      item.tipo = tipoItemCarrinho(item);
      return item;
    });
}

window.lerCarrinho = lerCarrinho;

/* disponibilidadeCache: { 'produto:11': { stock, is_active }, 'kit:11': {...} } */
function guardarDisponibilidade(tipo, dados) {
  if (!dados || typeof dados !== 'object') return;
  Object.keys(dados).forEach(function (id) {
    window.disponibilidadeCache[tipo + ':' + id] = dados[id];
  });
}

function idsDoTipo(carrinho, tipo) {
  var ids = [];
  carrinho.forEach(function (item) {
    var id = String(item.id);
    if (tipoItemCarrinho(item) === tipo && ids.indexOf(id) === -1) ids.push(id);
  });
  return ids;
}

window.carregarDisponibilidade = function (callback) {
  var carrinho = lerCarrinho();
  var productIds = idsDoTipo(carrinho, 'produto');
  var kitIds = idsDoTipo(carrinho, 'kit');

  var pending = 0;
  function done() {
    pending--;
    if (pending <= 0 && callback) callback();
  }

  if (productIds.length > 0) {
    pending++;
    fetch(API + '/api/products/status?ids=' + productIds.map(encodeURIComponent).join(','))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        guardarDisponibilidade('produto', data);
        done();
      })
      .catch(function () { done(); });
  }

  if (kitIds.length > 0) {
    pending++;
    fetch(API + '/api/kits/status?ids=' + kitIds.map(encodeURIComponent).join(','))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        guardarDisponibilidade('kit', data);
        done();
      })
      .catch(function () { done(); });
  }

  if (pending === 0) {
    if (callback) callback();
  }
};

function estaDisponivel(item) {
  var status = window.disponibilidadeCache[chaveItemCarrinho(item)];
  if (!status) return true;
  return !!status.stock && status.is_active !== 0;
}

window.estaDisponivel = estaDisponivel;

function getDadosUsuario() {
  var data = localStorage.getItem('csp_admin_user');
  return data ? JSON.parse(data) : null;
}

/* ── Helpers local ── */
function salvarCarrinho(carrinho) {
  localStorage.setItem('carrinho', JSON.stringify(carrinho));
}

/* pixels: AddToCart / add_to_cart (o rastreamento.js só envia com o consentimento do visitante) */
function rastrearAdicaoAoCarrinho(item, quantidade) {
  try {
    if (typeof window.rastrear !== 'function') return;
    window.rastrear('add_to_cart', {
      itens: [{ id: item.id, tipo: item.tipo || 'produto', nome: item.nome, preco: item.valor, quantidade: quantidade }]
    });
  } catch (e) { /* o carrinho nunca depende do rastreamento */ }
}

/* ── Drawer do carrinho ── */
const abrirCarrinho   = document.getElementById('abrirCarrinho');
const fecharCarrinho  = document.getElementById('fecharCarrinho');
const campoCarrinho   = document.getElementById('campoCarrinho');
const carrinhoOverlay = document.getElementById('carrinhoOverlay');

if (abrirCarrinho) {
  abrirCarrinho.addEventListener('click', function (e) {
    e.preventDefault();
    campoCarrinho.classList.add('ativo');
    carrinhoOverlay.classList.add('ativo');
    document.body.style.overflow = 'hidden';

    if (!getDadosUsuario()) {
      var rodape = document.getElementById('carrinhoRodape');
      if (rodape) rodape.style.display = 'none';
      document.getElementById('produtoCarrinho').innerHTML =
        '<div class="carrinho-login-aviso">' +
          '<p>Faça login para acessar seu carrinho.</p>' +
          '<a href="/site/pages/login/index.html" class="btn-carrinho-login">Entrar / Cadastrar</a>' +
        '</div>';
    } else {
      var rodape = document.getElementById('carrinhoRodape');
      if (rodape) rodape.style.display = '';
      renderizarCarrinho();
      carregarDisponibilidade(function () { renderizarCarrinho(); });
    }
  });
}

if (fecharCarrinho) {
  fecharCarrinho.addEventListener('click', function () {
    campoCarrinho.classList.remove('ativo');
    carrinhoOverlay.classList.remove('ativo');
    document.body.style.overflow = 'auto';
  });
}

if (carrinhoOverlay) {
  carrinhoOverlay.addEventListener('click', function () {
    campoCarrinho.classList.remove('ativo');
    carrinhoOverlay.classList.remove('ativo');
    document.body.style.overflow = 'auto';
  });
}

/* ── Finalizar pedido ── */
function finalizarPedido() {
  const carrinho = lerCarrinho();

  if (carrinho.length === 0) {
    alert('Seu carrinho está vazio.');
    return;
  }

  var itensIndisponiveis = carrinho.filter(function (item) { return !estaDisponivel(item); });
  if (itensIndisponiveis.length > 0) {
    var nomes = itensIndisponiveis.map(function (i) { return i.nome; }).join(', ');
    var continuar = confirm('Os seguintes itens estão indisponíveis e serão removidos do pedido:\n\n' + nomes + '\n\nDeseja continuar?');
    if (!continuar) return;

    var carrinhoFiltrado = carrinho.filter(function (item) { return estaDisponivel(item); });
    salvarCarrinho(carrinhoFiltrado);
    renderizarCarrinho();
    atualizarBadgeCarrinho();
  }

  const usuario = getDadosUsuario();

  if (!usuario) {
    window.location.href = '/site/pages/login/index.html?redirect=checkout';
    return;
  }

  window.location.href = '/site/pages/checkout/index.html';
}

/* ── Funções do carrinho ──
   Item novo ou já no carrinho: decide pelo tipo + id (produto 11 e kit 11 ficam separados). */
function somarAoCarrinho(produto, quantidade) {
  var carrinho = lerCarrinho();
  var novo = {
    id: produto.id,
    nome: produto.nome,
    valor: Number(produto.valor),
    img: produto.img,
    quantidade: quantidade,
    tipo: tipoItemCarrinho(produto)
  };
  var existente = carrinho.find(function (item) { return mesmoItemCarrinho(item, novo); });

  if (existente) {
    existente.quantidade += quantidade;
  } else {
    carrinho.push(novo);
  }

  salvarCarrinho(carrinho);
}

window.addCarrinho = function (produto) {
  somarAoCarrinho(produto, 1);
  renderizarCarrinho();
  atualizarBadgeCarrinho();
  rastrearAdicaoAoCarrinho(produto, 1);
};

/* id e tipo do item (sem tipo: produto, como nos carrinhos antigos) */
window.aumentarQuantidade = function (id, tipo) {
  var alvo = { id: id, tipo: tipo };
  var carrinho = lerCarrinho();
  var item = carrinho.find(function (p) { return mesmoItemCarrinho(p, alvo); });
  if (item) item.quantidade += 1;
  salvarCarrinho(carrinho);
  renderizarCarrinho();
  atualizarBadgeCarrinho();
};

window.diminuirQuantidade = function (id, tipo) {
  var alvo = { id: id, tipo: tipo };
  var carrinho = lerCarrinho();
  var item = carrinho.find(function (p) { return mesmoItemCarrinho(p, alvo); });
  if (item) {
    item.quantidade -= 1;
    if (item.quantidade <= 0) carrinho = carrinho.filter(function (p) { return !mesmoItemCarrinho(p, alvo); });
  }
  salvarCarrinho(carrinho);
  renderizarCarrinho();
  atualizarBadgeCarrinho();
};

window.removerDoCarrinho = function (id, tipo) {
  var alvo = { id: id, tipo: tipo };
  var carrinho = lerCarrinho().filter(function (item) { return !mesmoItemCarrinho(item, alvo); });
  salvarCarrinho(carrinho);
  renderizarCarrinho();
  atualizarBadgeCarrinho();
};

/* botões do item: id e tipo vão em data-* (escapados) e o clique é tratado em ouvirBotoesDoCarrinho */
function botaoDoItem(acao, item, conteudo, desabilitado) {
  return '<button type="button" data-acao-carrinho="' + acao + '" data-id="' + escapeHtml(String(item.id)) + '"' +
    ' data-tipo="' + tipoItemCarrinho(item) + '"' + (desabilitado ? ' disabled' : '') + '>' + conteudo + '</button>';
}

window.renderizarCarrinho = function () {
  const produtoCarrinho = document.getElementById('produtoCarrinho');
  const totalCarrinho   = document.getElementById('totalCarrinho');

  if (!produtoCarrinho || !totalCarrinho) return;

  const carrinho = lerCarrinho();

  produtoCarrinho.innerHTML = '';

  if (carrinho.length === 0) {
    produtoCarrinho.innerHTML = '<p class="carrinho-vazio">Seu carrinho está vazio.</p>';
    totalCarrinho.textContent = 'R$ 0,00';
    return;
  }

  let totalGeral = 0;
  let html = '';

  carrinho.forEach(function (item) {
    const valor = Number(item.valor);
    const subtotalNumero = valor * item.quantidade;
    const disponivel = estaDisponivel(item);

    if (disponivel) {
      totalGeral += subtotalNumero;
    }

    const valorFormatado = valor.toFixed(2).replace('.', ',');
    const subtotal = subtotalNumero.toFixed(2).replace('.', ',');

    html += `
      <div class="item-carrinho${disponivel ? '' : ' item-carrinho-indisponivel'}">
        ${disponivel ? '' : '<div class="overlay-indisponivel-carrinho"><span>Indisponível</span></div>'}
        <div class="item-carrinho-img">
          <img src="${escapeHtml(item.img)}" alt="${escapeHtml(item.nome)}">
        </div>
        <div class="item-carrinho-info">
          <h3>${escapeHtml(item.nome)}</h3>
          <p>R$ ${valorFormatado}</p>
          <div class="controle-qtd">
            ${botaoDoItem('diminuir', item, '-', !disponivel)}
            <span>${escapeHtml(String(item.quantidade))}</span>
            ${botaoDoItem('aumentar', item, '+', !disponivel)}
          </div>
          <p>Subtotal: R$ ${subtotal}</p>
          ${botaoDoItem('remover', item, '<img class="removerImg" src="/site/imgs/icones/lixo.png" alt="Remover">', false)}
        </div>
      </div>
    `;
  });

  produtoCarrinho.innerHTML = html;
  totalCarrinho.textContent = 'R$ ' + totalGeral.toFixed(2).replace('.', ',');
};

var ACOES_CARRINHO = {
  aumentar: function (id, tipo) { window.aumentarQuantidade(id, tipo); },
  diminuir: function (id, tipo) { window.diminuirQuantidade(id, tipo); },
  remover: function (id, tipo) { window.removerDoCarrinho(id, tipo); }
};

/* um ouvinte só na lista do carrinho (o HTML dela é refeito a cada mudança) */
function ouvirBotoesDoCarrinho() {
  var lista = document.getElementById('produtoCarrinho');
  if (!lista || lista.dataset.botoesCarrinho) return;
  lista.dataset.botoesCarrinho = '1';
  lista.addEventListener('click', function (e) {
    var botao = e.target && e.target.closest ? e.target.closest('button[data-acao-carrinho]') : null;
    if (!botao || botao.disabled || !lista.contains(botao)) return;
    var acao = ACOES_CARRINHO[botao.getAttribute('data-acao-carrinho')];
    if (acao) acao(botao.getAttribute('data-id'), botao.getAttribute('data-tipo'));
  });
}

window.atualizarBadgeCarrinho = function () {
  const badge = document.getElementById('badgeCarrinho');
  if (!badge) return;
  const carrinho = lerCarrinho();
  let totalItens = 0;

  if (carrinho.length === 0) {
    badge.style.display = 'none';
  } else {
    badge.style.display = 'flex';
    carrinho.forEach(item => { totalItens += item.quantidade; });
    badge.textContent = totalItens;
  }
};

/* ── Adicionar ao carrinho (página de detalhe) ── */
window.adicionarAoCarrinhoDetalhe = function () {
  const produto = window._produtoAtual;
  if (!produto || produto.estoque <= 0) return;

  const qtd = Number(document.getElementById('qtdSelecionada').textContent);

  somarAoCarrinho(produto, qtd);
  window.renderizarCarrinho();
  window.atualizarBadgeCarrinho();
  rastrearAdicaoAoCarrinho(produto, qtd);

  const btn = document.querySelector('.btn-add-carrinho');
  const textoOriginal = btn.innerHTML;
  btn.innerHTML = '✓ Adicionado!';
  btn.style.background = 'var(--cor-verde-primario)';
  btn.style.color = 'var(--cor-branco)';
  setTimeout(function () {
    btn.innerHTML = textoOriginal;
    btn.style.background = '';
    btn.style.color = '';
  }, 1500);
};

/* ── Inicialização ── */
document.addEventListener('DOMContentLoaded', function () {
  ouvirBotoesDoCarrinho();
  renderizarCarrinho();
  atualizarBadgeCarrinho();
  carregarDisponibilidade(function () { renderizarCarrinho(); });

  const btnFinalizar = document.getElementById('btnFinalizarPedido');
  if (btnFinalizar) {
    btnFinalizar.addEventListener('click', finalizarPedido);
  }
});

window.salvarCarrinho = salvarCarrinho;