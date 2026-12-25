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

  var pagamentoMetodoLabels = {
    pix: 'PIX',
    cartao: 'Cartão de Crédito'
  };

  var deliveryLabels = {
    delivery: 'Entrega via Correios',
    pickup: 'Retirada na loja',
    negotiate: 'Combinar frete com vendedor'
  };

  function esc(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function statusBadge(status) {
    return '<span class="badge-status badge-' + esc(status) + '">' + esc(statusLabels[status] || status) + '</span>';
  }

  // orders.cancel_reason (servidor novo); pedido cancelado antes disso não tem motivo
  var motivosCancelamento = {
    pix_vencido: 'Pix vencido sem pagamento',
    pagamento_cancelado: 'Pagamento cancelado',
    pagamento_estornado: 'Pagamento estornado',
    cliente: 'Cancelado por você',
    admin: 'Cancelado pela loja'
  };

  /* Situação do pagamento mostrada ao cliente (mesma regra em pedidos.js). Além do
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

  // aviso em destaque no detalhe (mesmas cores dos selos de pagamento)
  var CORES_AVISO = {
    pendente: 'background:#FFF3CD;color:#856404;',
    recusado: 'background:#F8D7DA;color:#721C24;',
    pago: 'background:#D4EDDA;color:#155724;'
  };

  function htmlAvisoPagamento(situacao) {
    if (!situacao.aviso) return '';
    return '<div class="info-item full aviso-pagamento" role="status" style="' + (CORES_AVISO[situacao.classe] || CORES_AVISO.pendente) +
      'padding:12px 14px;border-radius:8px;">' +
      '<p style="color:inherit;"><strong>' + esc(situacao.texto) + '.</strong> ' + esc(situacao.aviso) + '</p>' +
    '</div>';
  }

  function formatData(dataStr) {
    if (!dataStr) return '';
    var d = new Date(dataStr);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function formatPreco(valor) {
    return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
  }

  function getTimelineSteps(deliveryType, currentStatus) {
    if (deliveryType === 'pickup') {
      return ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'withdrawn'];
    }
    return ['pending', 'confirmed', 'shipped', 'delivered'];
  }

  function renderTimeline(deliveryType, currentStatus) {
    var steps = getTimelineSteps(deliveryType, currentStatus);
    var found = false;
    var isCancelled = currentStatus === 'cancelled';

    var html = '<div class="timeline">';

    steps.forEach(function (step, i) {
      var dotClass = 'future';
      var labelClass = '';

      if (step === currentStatus) {
        if (isCancelled) {
          dotClass = 'cancelled';
          labelClass = 'current';
        } else {
          dotClass = 'current';
          labelClass = 'current';
        }
        found = true;
      } else if (!found && !isCancelled) {
        dotClass = 'completed';
        labelClass = 'completed';
      } else if (found || isCancelled) {
        dotClass = 'future';
      }

      if (isCancelled && found) {
        dotClass = 'future';
        labelClass = '';
      }

      var label = statusLabels[step] || step;

      if (i > 0) {
        var lineClass = dotClass === 'future' && !isCancelled && !found ? 'completed' : '';
        lineClass = lineClass || (dotClass === 'current' || dotClass === 'cancelled' ? 'completed' : '');
        if (isCancelled && !found) lineClass = 'completed';
        html += '<div class="timeline-line ' + lineClass + '"></div>';
      }

      html += '<div class="timeline-step">' +
        '<div class="timeline-dot ' + dotClass + '">' + (dotClass === 'completed' ? '✓' : dotClass === 'cancelled' ? '✕' : (i + 1)) + '</div>' +
        '<div class="timeline-label ' + labelClass + '">' + label + '</div>' +
      '</div>';
    });

    html += '</div>';
    return html;
  }

  function renderDetalhe(pedido) {
    var items = pedido.items || [];
    var isCancelled = pedido.status === 'cancelled';

    var pagamentoLabel = pagamentoMetodoLabels[pedido.payment_method] || pedido.payment_method || '—';
    var situacao = situacaoPagamento(pedido);
    var entregaLabel = deliveryLabels[pedido.delivery_type] || pedido.delivery_type || '—';

    var html = '';

    /* Header */
    html += '<div class="detalhe-header">' +
      '<div class="detalhe-header-topo">' +
        '<h1>Pedido #' + pedido.id + ' <span>— ' + items.length + ' item(ns)</span></h1>' +
        statusBadge(pedido.status) +
      '</div>' +
      '<div class="detalhe-header-data">' + formatData(pedido.created_at) + '</div>' +
    '</div>';

    /* Timeline */
    html += '<div class="detalhe-card">' +
      '<h2>Status do Pedido</h2>' +
      renderTimeline(pedido.delivery_type, pedido.status) +
    '</div>';

    /* Itens */
    html += '<div class="detalhe-card">' +
      '<h2>Itens</h2>';

    items.forEach(function (item) {
      html += '<div class="item-linha">' +
        '<span class="item-linha-nome">' + (window.escapeHtml ? window.escapeHtml(item.item_name) : item.item_name) + '</span>' +
        '<span class="item-linha-qtd">x' + item.quantity + '</span>' +
        '<span class="item-linha-preco">' + formatPreco(item.total) + '</span>' +
      '</div>';
    });

    html += '</div>';

    /* Totais */
    var subtotal = Number(pedido.subtotal) || 0;
    var frete = Number(pedido.shipping_amount) || 0;
    var desconto = Number(pedido.coupon_discount) || 0;
    var total = Number(pedido.total) || 0;

    html += '<div class="detalhe-card">' +
      '<h2>Resumo Financeiro</h2>' +
      '<div class="total-linha"><span>Subtotal</span><span>' + formatPreco(subtotal) + '</span></div>' +
      '<div class="total-linha"><span>Frete</span><span>' + (pedido.delivery_type === 'delivery' ? formatPreco(frete) : 'Grátis') + '</span></div>';

    if (desconto > 0) {
      html += '<div class="total-linha"><span>Cupom (' + (window.escapeHtml ? window.escapeHtml(pedido.coupon_code) : pedido.coupon_code) + ')</span><span style="color:var(--cor-verde-primario)">-' + formatPreco(desconto) + '</span></div>';
    }

    html += '<div class="total-linha grande"><span>Total</span><span>' + formatPreco(total) + '</span></div>' +
    '</div>';

    /* Informações */
    html += '<div class="detalhe-card">' +
      '<h2>Informações</h2>' +
      '<div class="info-grid">' +
        htmlAvisoPagamento(situacao) +
        '<div class="info-item">' +
          '<label>Pagamento</label>' +
          '<p>' + esc(pagamentoLabel) + '</p>' +
        '</div>' +
        '<div class="info-item">' +
          '<label>Status do Pagamento</label>' +
          '<p>' + esc(situacao.texto) + '</p>' +
        '</div>' +
        '<div class="info-item">' +
          '<label>Entrega</label>' +
          '<p>' + entregaLabel + '</p>' +
        '</div>';

    if (isCancelled && Object.prototype.hasOwnProperty.call(motivosCancelamento, pedido.cancel_reason || '')) {
      html += '<div class="info-item">' +
        '<label>Motivo do cancelamento</label>' +
        '<p>' + esc(motivosCancelamento[pedido.cancel_reason]) + '</p>' +
      '</div>';
    }

    if (pedido.delivery_type === 'delivery' && pedido.address) {
      html += '<div class="info-item">' +
        '<label>Endereço</label>' +
        '<p>' + (window.escapeHtml ? window.escapeHtml(pedido.address) : pedido.address) +
        (pedido.number ? ', ' + pedido.number : '') +
        (pedido.neighborhood ? ' - ' + pedido.neighborhood : '') +
        (pedido.city ? '<br>' + pedido.city : '') +
        (pedido.state ? '/' + pedido.state : '') +
        '</p>' +
      '</div>';
    }

    if (pedido.delivery_type === 'pickup' && pedido.pickup_code) {
      html += '<div class="info-item full">' +
        '<label>Código de Retirada</label>' +
        '<div class="pickup-code">' + pedido.pickup_code + '</div>' +
        '<p style="font-size:12px;color:var(--cor-cinza-texto-secundario);margin-top:4px;">Apresente este código ao retirar o pedido na loja.</p>' +
      '</div>';
    }

    if (pedido.delivery_type === 'delivery' && pedido.tracking_code) {
      // link de rastreio só http(s); código e serviço sempre escapados
      var urlRastreio = /^https?:\/\//i.test(String(pedido.tracking_url || '')) ? pedido.tracking_url : '';
      var linkHtml = urlRastreio
        ? '<a href="' + esc(urlRastreio) + '" target="_blank" rel="noopener" style="color:var(--cor-vermelho-primario);text-decoration:underline;">' + esc(pedido.tracking_code) + '</a>'
        : '<strong>' + esc(pedido.tracking_code) + '</strong>';
      html += '<div class="info-item full">' +
        '<label>Código de Rastreamento</label>' +
        '<p style="font-size:18px;">' + linkHtml + '</p>' +
        (pedido.shipping_service ? '<p style="font-size:12px;color:var(--cor-cinza-texto-secundario);">Serviço: ' + esc(pedido.shipping_service) + '</p>' : '') +
      '</div>';
    }

    html += '</div></div>';

    /* Cancelar pelo site: só cliente logado, pedido pendente e ainda não pago (mesma regra do servidor,
       services/cancelamentoSeguro.js). Pago, em análise ou visitante: fala com a loja (estorno é da loja). */
    if (podeCancelarPeloSite(pedido)) {
      html += '<div style="text-align:center;margin-top:24px;">' +
        '<button class="btn-cancelar" id="btnCancelarPedido" data-pedido-id="' + esc(pedido.id) + '">Cancelar Pedido</button>' +
      '</div>';
    } else if (pedido.status === 'pending' || pedido.status === 'confirmed') {
      html += '<p class="cancelar-com-a-loja" style="text-align:center;margin-top:24px;font-size:14px;color:var(--cor-cinza-texto-secundario);">' +
        'Precisa cancelar ou mudar algo? ' + linkWhatsAppLoja(pedido.id) + '</p>';
    }

    return html;
  }

  var CARTAO_EM_ANDAMENTO = ['in_process', 'pending', 'authorized', 'in_mediation'];

  function podeCancelarPeloSite(pedido) {
    if (!pedido || pedido.visitante) return false;
    if (pedido.status !== 'pending' || pedido.payment_status !== 'pending') return false;
    if (pedido.payment_review) return false;
    if (pedido.payment_method === 'cartao' && CARTAO_EM_ANDAMENTO.indexOf(String(pedido.payment_mp_status || '')) !== -1) return false;
    return true;
  }

  // "Fale com a loja pelo WhatsApp" com o número da loja (configurações do site), quando houver
  function linkWhatsAppLoja(pedidoId) {
    var texto = 'Fale com a loja pelo WhatsApp informando o pedido #' + esc(pedidoId) + '.';
    var tel = String((window.siteSettings && window.siteSettings.contact_phone) || '').replace(/\D/g, '');
    if (tel.length < 10) return texto;
    if (tel.indexOf('55') !== 0) tel = '55' + tel;
    var msg = encodeURIComponent('Olá! Preciso de ajuda com o pedido #' + pedidoId + '.');
    return '<a href="https://wa.me/' + tel + '?text=' + msg + '" target="_blank" rel="noopener" style="color:var(--cor-vermelho-primario);text-decoration:underline;">' + texto + '</a>';
  }

  function carregarDetalhe() {
    var conteudo = document.getElementById('detalheConteudo');
    if (!conteudo) return;

    var params = new URLSearchParams(window.location.search);
    var pedidoId = params.get('id');

    if (!pedidoId) {
      conteudo.innerHTML = '<div class="pedidos-vazio"><h2>Pedido não encontrado</h2><p>ID do pedido não informado.</p><a href="/site/pages/pedidos/index.html">Voltar para Meus Pedidos</a></div>';
      return;
    }

    // compra sem conta: link do e-mail / da confirmação com a chave do pedido depois do "#"
    var chave = chaveDoLink();
    if (chave) {
      ajustarPaginaVisitante();
    }

    var user = getUser();
    if (!chave && !user) {
      conteudo.innerHTML = '<div class="pedidos-vazio"><h2>Faça login</h2><p>Você precisa estar logado para ver os detalhes do pedido.</p>' +
        '<p style="font-size:14px;">Comprou sem cadastro? Abra o link "Acompanhar pedido" do e-mail de confirmação.</p>' +
        '<a href="/site/pages/login/index.html?redirect=pedidos/detalhe/index.html?id=' + encodeURIComponent(pedidoId) + '">Fazer login</a></div>';
      return;
    }

    // até a resposta chegar, o conteúdo mostra o skeleton que já vem no HTML
    var pedidoPromessa = chave
      ? fetch(API + '/api/orders/acompanhar/' + encodeURIComponent(pedidoId), { headers: { 'X-Chave-Pedido': chave }, cache: 'no-store' })
      : fetch(API + '/api/orders/my/' + encodeURIComponent(pedidoId), {
        headers: Object.assign({ 'Content-Type': 'application/json' }, getAuthHeaders()),
        credentials: 'include'
      });
    pedidoPromessa
      .then(function (r) {
        if (!r.ok) throw new Error('Pedido não encontrado.');
        return r.json();
      })
      .then(function (pedido) {
        conteudo.innerHTML = renderDetalhe(pedido);
        oferecerConta(pedido, chave);

        /* Cancel button handler */
        var btnCancelar = document.getElementById('btnCancelarPedido');
        if (btnCancelar) {
          btnCancelar.addEventListener('click', function () {
            document.getElementById('cancelModalText').textContent = 'Tem certeza que deseja cancelar o Pedido #' + pedido.id + '? Esta ação não pode ser desfeita.';
            document.getElementById('cancelModalOverlay').style.display = 'flex';
          });
        }
      })
      .catch(function () {
        conteudo.innerHTML = chave
          ? '<div class="pedidos-vazio"><h2>Pedido não encontrado</h2><p>Este link não abre nenhum pedido. Confira se copiou o link inteiro do e-mail de confirmação.</p><a href="/site/pages/index.html">Voltar para a loja</a></div>'
          : '<div class="pedidos-vazio"><h2>Pedido não encontrado</h2><p>Não foi possível carregar os detalhes deste pedido.</p><a href="/site/pages/pedidos/index.html">Voltar para Meus Pedidos</a></div>';
      });
  }

  /* Pedido feito sem conta (aberto pelo link com a chave): sem login, oferece criar a conta com os dados do
     pedido; logado, oferece juntar o pedido à conta. Pedido já numa conta: nada a oferecer. */
  function oferecerConta(pedido, chave) {
    var caixa = document.getElementById('contaDoPedido');
    if (!caixa || !chave || !pedido || !pedido.visitante || pedido.na_conta) return;
    if (!getUser()) {
      if (typeof window.montarCaixaCriarConta === 'function') {
        window.montarCaixaCriarConta(caixa, { pedidoId: pedido.id, chave: chave, email: pedido.email_mascarado });
      }
    } else if (typeof window.montarCaixaJuntarPedido === 'function') {
      window.montarCaixaJuntarPedido(caixa, { pedidoId: pedido.id, chave: chave });
    }
  }

  /* chave do pedido de visitante: /site/pages/pedidos/detalhe/index.html?id=<id>#chave=<chave>
     (depois do "#": o navegador não manda para servidor nenhum; a API recebe no cabeçalho X-Chave-Pedido) */
  function chaveDoLink() {
    var m = /(?:^#|&)chave=([A-Za-z0-9_-]{43})(?:&|$)/.exec(String(window.location.hash || ''));
    return m ? m[1] : '';
  }

  // visitante não tem "Meus pedidos": os links de voltar levam à loja
  function ajustarPaginaVisitante() {
    var links = document.querySelectorAll('a[href="/site/pages/pedidos/index.html"]');
    for (var i = 0; i < links.length; i++) {
      if (links[i].classList.contains('btn-voltar')) {
        links[i].setAttribute('href', '/site/pages/index.html');
        links[i].innerHTML = '&larr; Voltar para a loja';
      }
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    carregarDetalhe();

    /* Modal handlers */
    document.getElementById('cancelModalNo').addEventListener('click', function () {
      document.getElementById('cancelModalOverlay').style.display = 'none';
    });
    document.getElementById('cancelModalOverlay').addEventListener('click', function (e) {
      if (e.target === this) {
        this.style.display = 'none';
      }
    });
    document.getElementById('cancelModalYes').addEventListener('click', function () {
      var modal = document.getElementById('cancelModalOverlay');
      modal.style.display = 'none';

      var params = new URLSearchParams(window.location.search);
      var pedidoId = params.get('id');
      if (!pedidoId) return;

      var conteudo = document.getElementById('detalheConteudo');
      conteudo.innerHTML = '<div class="pedidos-loading">Cancelando pedido...</div>';

      fetch(API + '/api/orders/' + pedidoId + '/cancel', {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, getAuthHeaders()),
        credentials: 'include'
      })
        .then(function (r) {
          if (!r.ok) return r.json().then(function (d) { throw new Error(d.message || 'Erro ao cancelar.'); });
          return r.json();
        })
        .then(function () {
          carregarDetalhe();
        })
        .catch(function (err) {
          conteudo.innerHTML = '<div class="pedidos-vazio"><h2>Erro ao cancelar</h2><p>' + err.message + '</p><a href="javascript:void(0)" onclick="location.reload()">Tentar novamente</a></div>';
        });
    });
  });
})();
