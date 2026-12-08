(function () {
  var API = window.API_BASE_URL || 'http://localhost:3333';

  function getAuthHeaders() {
    var headers = {};
    var userData = localStorage.getItem('csp_admin_user');
    if (userData) {
      var user = JSON.parse(userData);
      if (user.token) headers['Authorization'] = 'Bearer ' + user.token;
    }
    return headers;
  }

  function getUser() {
    var data = localStorage.getItem('csp_admin_user');
    return data ? JSON.parse(data) : null;
  }

  var statusLabels = {
    pending: 'Pendente',
    confirmed: 'Confirmado',
    preparing: 'Preparando',
    shipped: 'Enviado',
    ready_for_pickup: 'Pronto para retirada',
    delivered: 'Entregue',
    withdrawn: 'Retirado',
    cancelled: 'Cancelado'
  };

  var pagamentoLabels = {
    pending: 'Aguardando pagamento',
    paid: 'Pago',
    rejected: 'Recusado',
    refunded: 'Reembolsado',
    chargeback: 'Chargeback',
    cancelled: 'Cancelado'
  };

  function esc(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function statusBadge(status) {
    var label = statusLabels[status] || status;
    return '<span class="badge-status badge-' + esc(status) + '">' + esc(label) + '</span>';
  }

  /* Situação do pagamento mostrada ao cliente (mesma regra em detalhe-pedido.js). Além do
     payment_status, olha:
     - payment_review: pagamento recebido que a loja está conferindo (trava contra cobrança
       duplicada) — nunca "Aguardando pagamento", que faria o cliente pagar de novo;
     - Pix vencido: cancelado pela rotina do Pix vencido (cancel_reason) ou pelo aviso de Pix
       expirado do Mercado Pago, ou Pix que já venceu e ainda vai ser cancelado;
     - cartão em análise no Mercado Pago.
     Backend antigo (sem cancel_reason): cai nos outros sinais ou no rótulo de sempre. */
  var STATUS_MP_EM_ANALISE = ['in_process', 'pending', 'authorized'];
  var PAGAMENTO_RECUSADO = ['rejected', 'refunded', 'chargeback', 'cancelled'];

  function pixVencido(pedido) {
    if (pedido.payment_method !== 'pix' || pedido.payment_status === 'paid') return false;
    if (pedido.status === 'cancelled') {
      return pedido.cancel_reason === 'pix_vencido' || (!pedido.cancel_reason && pedido.payment_mp_status === 'expired');
    }
    if (pedido.status !== 'pending' || pedido.payment_status !== 'pending' || !pedido.pix_expires_at) return false;
    var vence = new Date(pedido.pix_expires_at).getTime();
    return !isNaN(vence) && vence < Date.now();
  }

  function situacaoPagamento(pedido) {
    if (pedido.payment_review) {
      return {
        texto: 'Pagamento em conferência', classe: 'pendente',
        aviso: 'Recebemos um pagamento deste pedido e a loja está conferindo. Não é preciso pagar de novo. Se tiver dúvida, fale com a loja.'
      };
    }
    if (pixVencido(pedido)) {
      return {
        texto: 'Pix vencido', classe: 'recusado',
        aviso: pedido.status === 'cancelled'
          ? 'O Pix venceu sem pagamento e o pedido foi cancelado. Para comprar estes itens, faça um novo pedido.'
          : 'O Pix venceu sem pagamento e o pedido vai ser cancelado. Para comprar estes itens, faça um novo pedido.'
      };
    }
    if (pedido.payment_status === 'pending' && pedido.payment_method === 'cartao' && pedido.payment_external_id &&
        (!pedido.payment_mp_status || STATUS_MP_EM_ANALISE.indexOf(pedido.payment_mp_status) !== -1)) {
      return {
        texto: 'Cartão em análise', classe: 'pendente',
        aviso: 'O Mercado Pago está analisando o pagamento com cartão. A resposta chega por e-mail; não é preciso pagar de novo.'
      };
    }
    if (pedido.status === 'cancelled' && pedido.payment_status === 'pending') {
      return { texto: 'Não pago', classe: 'recusado', aviso: '' };
    }
    var classe = 'pendente';
    if (pedido.payment_status === 'paid') classe = 'pago';
    else if (PAGAMENTO_RECUSADO.indexOf(pedido.payment_status) !== -1) classe = 'recusado';
    return { texto: pagamentoLabels[pedido.payment_status] || pedido.payment_status || '—', classe: classe, aviso: '' };
  }

  function pagamentoBadge(pedido) {
    var situacao = situacaoPagamento(pedido);
    var method = pedido.payment_method === 'pix' ? 'PIX' : pedido.payment_method === 'cartao' ? 'Cartão' : pedido.payment_method;
    return '<span class="badge-pagamento ' + situacao.classe + '"' + (situacao.aviso ? ' title="' + esc(situacao.aviso) + '"' : '') + '>' +
      esc(method) + ' &middot; ' + esc(situacao.texto) + '</span>';
  }

  function formatData(dataStr) {
    if (!dataStr) return '';
    var d = new Date(dataStr);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function formatPreco(valor) {
    return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
  }

  function renderCard(pedido) {
    var totalItens = (pedido.items || []).reduce(function (sum, i) { return sum + Number(i.quantity); }, 0);

    return '<div class="pedido-card" onclick="window.location.href=\'/site/pages/pedidos/detalhe/index.html?id=' + pedido.id + '\'">' +
      '<div class="pedido-card-topo">' +
        '<div class="pedido-card-numero">Pedido #' + pedido.id + ' <span>— ' + totalItens + ' item(ns)</span></div>' +
        statusBadge(pedido.status) +
      '</div>' +
      '<div class="pedido-card-info">' +
        '<span>' + formatData(pedido.created_at) + '</span>' +
        '<span>' + (pedido.delivery_type === 'delivery' ? 'Entrega' : pedido.delivery_type === 'pickup' ? 'Retirada' : 'Combinar frete') + '</span>' +
      '</div>' +
      '<div class="pedido-card-footer">' +
        '<span>' + pagamentoBadge(pedido) + '</span>' +
        '<span class="pedido-card-total">' + formatPreco(pedido.total) + '</span>' +
      '</div>' +
    '</div>';
  }

  function carregarPedidos() {
    var lista = document.getElementById('pedidosLista');
    if (!lista) return;

    var user = getUser();
    if (!user) {
      lista.innerHTML = '<div class="pedidos-vazio"><div class="icone">🔒</div><h2>Faça login para ver seus pedidos</h2><p>Você precisa estar logado para acessar o histórico de pedidos.</p><a href="/site/pages/login/index.html?redirect=pedidos">Fazer login</a></div>';
      return;
    }

    // até a resposta chegar, a lista mostra o skeleton que já vem no HTML
    fetch(API + '/api/orders/my', {
      headers: Object.assign({ 'Content-Type': 'application/json' }, getAuthHeaders()),
      credentials: 'include'
    })
      .then(function (r) {
        if (!r.ok) throw new Error('Erro ao carregar pedidos.');
        return r.json();
      })
      .then(function (data) {
        var pedidos = data.orders || [];

        if (pedidos.length === 0) {
          lista.innerHTML = '<div class="pedidos-vazio"><div class="icone">📦</div><h2>Nenhum pedido encontrado</h2><p>Você ainda não realizou nenhuma compra conosco.</p><a href="/site/pages/index.html">Começar a comprar</a></div>';
          return;
        }

        lista.innerHTML = pedidos.map(renderCard).join('');
      })
      .catch(function () {
        lista.innerHTML = '<div class="pedidos-vazio"><div class="icone">⚠️</div><h2>Erro ao carregar</h2><p>Não foi possível carregar seus pedidos. Tente novamente mais tarde.</p><a href="javascript:location.reload()">Tentar novamente</a></div>';
      });
  }

  document.addEventListener('DOMContentLoaded', carregarPedidos);
})();
