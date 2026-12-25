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
    if (pending <= 0) {
      atualizarPrecosDoCarrinho();
      if (callback) callback();
    }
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

/* O preço guardado no carrinho pode ser de antes (página pronta gerada horas atrás, carrinho de ontem).
   Com o preço atual vindo da conferência de disponibilidade (servidor novo), o carrinho passa a mostrar o
   valor que o pedido vai cobrar e avisa o cliente. precosAtualizados: [{ nome, de, para }] desta visita. */
window.precosAtualizados = [];
function atualizarPrecosDoCarrinho() {
  var carrinho = lerCarrinho();
  var mudou = false;
  carrinho.forEach(function (item) {
    var status = window.disponibilidadeCache[chaveItemCarrinho(item)];
    if (!status || status.preco === undefined || status.preco === null) return;
    var novo = Number(status.preco);
    var atual = Number(item.valor);
    if (!isFinite(novo) || novo <= 0 || Math.abs(novo - atual) < 0.005) return;
    window.precosAtualizados.push({ nome: item.nome, de: atual, para: novo });
    item.valor = novo.toFixed(2);
    mudou = true;
  });
  if (mudou) salvarCarrinho(carrinho);
}

function htmlAvisoPrecos() {
  if (!window.precosAtualizados.length) return '';
  var fmt = function (v) { return 'R$ ' + Number(v).toFixed(2).replace('.', ','); };
  return '<div class="aviso-preco-atualizado" role="status" style="background:#fff7e6;color:#8a5a00;padding:10px 12px;border-radius:8px;margin:0 0 12px;font-size:13px;">' +
    window.precosAtualizados.map(function (p) {
      return 'O preço de <strong>' + escapeHtml(p.nome) + '</strong> mudou de ' + fmt(p.de) + ' para ' + fmt(p.para) + '.';
    }).join('<br>') + '</div>';
}
window.htmlAvisoPrecos = htmlAvisoPrecos;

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

    // compra sem conta: o carrinho abre para todo mundo (total e frete antes de qualquer cadastro)
    var rodape = document.getElementById('carrinhoRodape');
    if (rodape) rodape.style.display = '';
    montarFreteDoCarrinho();
    renderizarCarrinho();
    carregarDisponibilidade(function () { renderizarCarrinho(); });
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

  // compra sem conta: o checkout aceita visitante (quem tem conta pode entrar por lá)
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

  produtoCarrinho.innerHTML = htmlAvisoPrecos() + html;
  totalCarrinho.textContent = 'R$ ' + totalGeral.toFixed(2).replace('.', ',');
  carrinhoMudouParaOFrete();
};

/* ── Frete pelo CEP no carrinho (compra sem conta) ──
   O cliente vê o frete antes de criar conta ou ir ao checkout. O bloco é montado aqui (e não no HTML das
   42 páginas que têm a gaveta do carrinho). O CEP fica guardado no aparelho (csp_cep) e o checkout já
   começa com ele. Mudou o carrinho com o frete na tela: calcula de novo (o peso mudou). */
var CHAVE_CEP = 'csp_cep';
var freteCarrinho = { assinatura: '', timer: null, pedido: 0 };

function formatarCepDigitado(valor) {
  return String(valor || '').replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
}

function moeda(valor) {
  return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
}

function instalarEstiloFrete() {
  if (document.getElementById('estilo-frete-carrinho')) return;
  var estilo = document.createElement('style');
  estilo.id = 'estilo-frete-carrinho';
  estilo.textContent =
    '.frete-carrinho{margin:0 0 14px;font-size:14px}' +
    '.frete-carrinho label{display:block;font-weight:600;margin-bottom:6px}' +
    '.frete-carrinho-linha{display:flex;gap:8px}' +
    '.frete-carrinho-linha input{flex:1;min-width:0;height:40px;padding:0 12px;border:1px solid #d9d2c7;border-radius:8px;font-size:15px}' +
    '.frete-carrinho-linha button{height:40px;padding:0 16px;border:0;border-radius:8px;background:#1a1a1a;color:#fff;font-size:14px;cursor:pointer}' +
    '.frete-carrinho-linha button:disabled{opacity:.6;cursor:default}' +
    '.frete-carrinho-resultado{margin-top:8px}' +
    '.frete-carrinho-resultado ul{list-style:none;margin:0;padding:0}' +
    '.frete-carrinho-resultado li{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid #f0ebe3}' +
    '.frete-carrinho-resultado .prazo{color:#777;font-size:12px}' +
    '.frete-carrinho-resultado .erro{color:#a61f1f}' +
    '.frete-carrinho-resultado .total-com-frete{display:flex;justify-content:space-between;font-weight:600;padding-top:8px}' +
    '.frete-carrinho-resultado .retirada{color:#2e6b34;font-size:13px;padding-top:6px}';
  document.head.appendChild(estilo);
}

function montarFreteDoCarrinho() {
  var rodape = document.getElementById('carrinhoRodape');
  if (!rodape || document.getElementById('freteCarrinho')) return;
  instalarEstiloFrete();
  var bloco = document.createElement('div');
  bloco.className = 'frete-carrinho';
  bloco.id = 'freteCarrinho';
  bloco.innerHTML =
    '<label for="cepCarrinho">Calcular frete</label>' +
    '<div class="frete-carrinho-linha">' +
      '<input type="text" id="cepCarrinho" inputmode="numeric" autocomplete="postal-code" placeholder="Seu CEP" maxlength="9" aria-describedby="freteCarrinhoResultado">' +
      '<button type="button" id="btnCalcularFreteCarrinho">Calcular</button>' +
    '</div>' +
    '<div class="frete-carrinho-resultado" id="freteCarrinhoResultado" aria-live="polite"></div>';
  rodape.insertBefore(bloco, rodape.firstChild);
  // o valor de baixo é só dos produtos: com o frete na tela, "Total" confundiria
  var rotuloTotal = rodape.querySelector ? rodape.querySelector('.total-carrinho span') : null;
  if (rotuloTotal) rotuloTotal.textContent = 'Subtotal:';

  var campo = document.getElementById('cepCarrinho');
  try { campo.value = formatarCepDigitado(localStorage.getItem(CHAVE_CEP) || ''); } catch (e) { /* sem localStorage */ }
  campo.addEventListener('input', function () { campo.value = formatarCepDigitado(campo.value); });
  campo.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); calcularFreteDoCarrinho(); } });
  document.getElementById('btnCalcularFreteCarrinho').addEventListener('click', function () { calcularFreteDoCarrinho(); });
  if (campo.value.replace(/\D/g, '').length === 8 && lerCarrinho().length > 0) calcularFreteDoCarrinho();
}

function itensParaFrete() {
  return lerCarrinho().filter(estaDisponivel).map(function (i) {
    var kit = tipoItemCarrinho(i) === 'kit';
    return { product_id: kit ? null : Number(i.id), kit_id: kit ? Number(i.id) : null, quantity: Number(i.quantidade) || 1 };
  });
}

function subtotalDisponivel() {
  return lerCarrinho().filter(estaDisponivel).reduce(function (soma, i) { return soma + Number(i.valor) * (Number(i.quantidade) || 1); }, 0);
}

function calcularFreteDoCarrinho() {
  var campo = document.getElementById('cepCarrinho');
  var saida = document.getElementById('freteCarrinhoResultado');
  var botao = document.getElementById('btnCalcularFreteCarrinho');
  if (!campo || !saida) return;
  var cep = campo.value.replace(/\D/g, '');
  if (cep.length !== 8) {
    saida.innerHTML = '<p class="erro">Digite os 8 números do CEP.</p>';
    return;
  }
  var itens = itensParaFrete();
  if (itens.length === 0) {
    saida.innerHTML = '';
    return;
  }
  try { localStorage.setItem(CHAVE_CEP, cep); } catch (e) { /* sem localStorage: só não lembra o CEP */ }
  freteCarrinho.assinatura = cep + '|' + JSON.stringify(itens);
  var pedido = ++freteCarrinho.pedido;
  saida.innerHTML = '<p>Calculando o frete...</p>';
  if (botao) botao.disabled = true;

  fetch(API + '/api/orders/calculate-shipping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cep: cep, cart: itens })
  })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, dados: d }; }); })
    .then(function (resp) {
      if (pedido !== freteCarrinho.pedido) return; // já pediram outro cálculo
      var servicos = resp.ok && resp.dados && Array.isArray(resp.dados.services) ? resp.dados.services : [];
      if (!resp.ok || servicos.length === 0) {
        saida.innerHTML = '<p class="erro">' + escapeHtml((resp.dados && resp.dados.message) || 'Nenhuma opção de frete para este CEP.') + '</p>' +
          '<p class="retirada">Retirada na loja: grátis</p>';
        return;
      }
      var maisBarato = servicos.reduce(function (a, b) { return Number(b.price) < Number(a.price) ? b : a; });
      var lista = servicos.map(function (s) {
        var prazo = Number(s.delivery_time) > 0 ? '<span class="prazo">até ' + Number(s.delivery_time) + ' dia' + (Number(s.delivery_time) > 1 ? 's' : '') + ' úteis</span>' : '';
        return '<li><span>' + escapeHtml(s.name || s.service) + ' ' + prazo + '</span><strong>' + moeda(s.price) + '</strong></li>';
      }).join('');
      saida.innerHTML = '<ul>' + lista + '</ul>' +
        '<div class="total-com-frete"><span>Total com ' + escapeHtml(maisBarato.name || maisBarato.service) + ':</span><span>' + moeda(subtotalDisponivel() + Number(maisBarato.price)) + '</span></div>' +
        '<p class="retirada">Retirada na loja: grátis</p>';
    })
    .catch(function () {
      if (pedido !== freteCarrinho.pedido) return;
      saida.innerHTML = '<p class="erro">Não foi possível calcular agora. Tente de novo.</p>';
    })
    .then(function () { if (botao && pedido === freteCarrinho.pedido) botao.disabled = false; });
}

function carrinhoMudouParaOFrete() {
  var saida = document.getElementById('freteCarrinhoResultado');
  var campo = document.getElementById('cepCarrinho');
  if (!saida || !campo || !freteCarrinho.assinatura) return;
  var itens = itensParaFrete();
  if (itens.length === 0) {
    saida.innerHTML = '';
    freteCarrinho.assinatura = '';
    return;
  }
  var assinatura = campo.value.replace(/\D/g, '') + '|' + JSON.stringify(itens);
  if (assinatura === freteCarrinho.assinatura) return;
  clearTimeout(freteCarrinho.timer);
  freteCarrinho.timer = setTimeout(calcularFreteDoCarrinho, 600);
}

window.calcularFreteDoCarrinho = calcularFreteDoCarrinho;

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