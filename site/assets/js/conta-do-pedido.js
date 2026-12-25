/* conta-do-pedido.js — compra sem conta: depois de comprar, "Crie sua conta: só falta a senha".
   Usado na confirmação do checkout e na página do pedido (link do e-mail, com a chave do pedido).
   - montarCaixaCriarConta(alvo, { pedidoId, chave, email }): cria a conta com os dados do pedido
     (POST /api/auth/conta-do-pedido), junta este pedido a ela e já entra. E-mail que já tem conta: mostra
     "Entrar" e, depois do login, a página do pedido oferece juntar.
   - montarCaixaJuntarPedido(alvo, { pedidoId, chave }): cliente logado junta à conta um pedido feito sem
     conta (POST /api/orders/:id/vincular; precisa do mesmo e-mail na conta e no pedido).
   Sem onclick no HTML (funciona com a CSP sem 'unsafe-inline'). */
(function () {
  var API = window.API_BASE_URL || 'http://localhost:3333';

  function esc(v) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function instalarEstilo() {
    if (document.getElementById('estilo-conta-do-pedido')) return;
    var estilo = document.createElement('style');
    estilo.id = 'estilo-conta-do-pedido';
    estilo.textContent =
      '.caixa-conta-pedido{max-width:460px;margin:20px auto;padding:18px;border:1px solid #e8dccb;border-radius:12px;background:#fff;text-align:left}' +
      '.caixa-conta-pedido h3{margin:0 0 6px;font-size:17px}' +
      '.caixa-conta-pedido p{margin:0 0 12px;font-size:14px;color:#555}' +
      '.caixa-conta-pedido label{display:block;font-size:14px;margin:8px 0 4px}' +
      '.caixa-conta-pedido input[type=password]{width:100%;box-sizing:border-box;height:42px;padding:0 12px;border:1px solid #d9d2c7;border-radius:8px;font-size:15px}' +
      '.caixa-conta-pedido .aceite{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:#555}' +
      '.caixa-conta-pedido .aceite input{margin-top:3px}' +
      '.caixa-conta-pedido button{margin-top:12px;width:100%;height:44px;border:0;border-radius:8px;background:#1a1a1a;color:#fff;font-size:15px;cursor:pointer}' +
      '.caixa-conta-pedido button:disabled{opacity:.6;cursor:default}' +
      '.caixa-conta-pedido .msg{margin-top:10px;font-size:14px}' +
      '.caixa-conta-pedido .msg.erro{color:#a61f1f}' +
      '.caixa-conta-pedido .msg.ok{color:#2e6b34}' +
      '.caixa-conta-pedido a{color:#a61f1f;font-weight:600}';
    document.head.appendChild(estilo);
  }

  function linkLoginDeVolta(pedidoId, chave) {
    var volta = 'pedidos/detalhe/index.html?id=' + encodeURIComponent(pedidoId) + (chave ? '#chave=' + chave : '');
    return '/site/pages/login/index.html?redirect=' + encodeURIComponent(volta);
  }

  function entrarComASessao(dados) {
    if (!dados || !dados.user || !dados.token) return;
    var usuario = Object.assign({}, dados.user, { token: dados.token });
    try { localStorage.setItem('csp_admin_user', JSON.stringify(usuario)); } catch (e) { /* sem localStorage: fica o cookie */ }
  }

  window.montarCaixaCriarConta = function (alvo, opcoes) {
    if (!alvo || !opcoes || !opcoes.pedidoId || !opcoes.chave) return;
    instalarEstilo();
    alvo.innerHTML =
      '<div class="caixa-conta-pedido">' +
        '<h3>Crie sua conta: só falta a senha</h3>' +
        '<p>Com a conta você acompanha seus pedidos em "Meus pedidos" e compra mais rápido da próxima vez.' +
          (opcoes.email ? ' A conta usa o e-mail <strong>' + esc(opcoes.email) + '</strong>.' : '') + '</p>' +
        '<form novalidate>' +
          '<label for="senhaContaPedido">Senha (mínimo 8 caracteres)</label>' +
          '<input type="password" id="senhaContaPedido" minlength="8" maxlength="200" autocomplete="new-password" required>' +
          '<label class="aceite"><input type="checkbox" id="aceiteContaPedido"> <span>Li e concordo com os <a href="/site/pages/termos/index.html" target="_blank" rel="noopener">Termos de Uso</a> e a <a href="/site/pages/privacidade/index.html" target="_blank" rel="noopener">Política de Privacidade</a>.</span></label>' +
          '<button type="submit">Criar conta</button>' +
          '<p class="msg" role="status" aria-live="polite"></p>' +
        '</form>' +
      '</div>';
    var form = alvo.querySelector('form');
    var msg = alvo.querySelector('.msg');
    var botao = alvo.querySelector('button');
    function mostrar(texto, tipo, html) {
      msg.className = 'msg ' + (tipo || '');
      if (html) msg.innerHTML = texto; else msg.textContent = texto;
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var senha = alvo.querySelector('#senhaContaPedido').value;
      if (senha.length < 8) return mostrar('A senha deve ter no mínimo 8 caracteres.', 'erro');
      if (!alvo.querySelector('#aceiteContaPedido').checked) return mostrar('Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.', 'erro');
      botao.disabled = true;
      mostrar('Criando sua conta...', '');
      fetch(API + '/api/auth/conta-do-pedido', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Chave-Pedido': opcoes.chave },
        body: JSON.stringify({ orderId: opcoes.pedidoId, password: senha, aceite_termos: true })
      })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, dados: d }; }); })
        .then(function (resp) {
          if (resp.status === 201) {
            entrarComASessao(resp.dados);
            alvo.innerHTML = '<div class="caixa-conta-pedido"><h3>Conta criada!</h3>' +
              '<p>Você já entrou. Este pedido está em <a href="/site/pages/pedidos/index.html">Meus pedidos</a>.</p></div>';
            if (typeof opcoes.aoCriar === 'function') opcoes.aoCriar(resp.dados);
            return;
          }
          botao.disabled = false;
          if (resp.dados && resp.dados.error_code === 'email_ja_cadastrado') {
            return mostrar(esc(resp.dados.message) + ' <a href="' + linkLoginDeVolta(opcoes.pedidoId, opcoes.chave) + '">Entrar</a>', 'erro', true);
          }
          mostrar((resp.dados && resp.dados.message) || 'Não foi possível criar a conta agora. Tente de novo.', 'erro');
        })
        .catch(function () {
          botao.disabled = false;
          mostrar('Não foi possível criar a conta agora. Tente de novo.', 'erro');
        });
    });
  };

  window.montarCaixaJuntarPedido = function (alvo, opcoes) {
    if (!alvo || !opcoes || !opcoes.pedidoId || !opcoes.chave) return;
    instalarEstilo();
    alvo.innerHTML =
      '<div class="caixa-conta-pedido">' +
        '<h3>Juntar este pedido à sua conta</h3>' +
        '<p>Ele passa a aparecer em "Meus pedidos". Funciona se o e-mail da sua conta for o mesmo do pedido.</p>' +
        '<button type="button">Juntar à minha conta</button>' +
        '<p class="msg" role="status" aria-live="polite"></p>' +
      '</div>';
    var botao = alvo.querySelector('button');
    var msg = alvo.querySelector('.msg');
    botao.addEventListener('click', function () {
      botao.disabled = true;
      var cab = { 'X-Chave-Pedido': opcoes.chave };
      try {
        var u = JSON.parse(localStorage.getItem('csp_admin_user') || 'null');
        if (u && u.token) cab.Authorization = 'Bearer ' + u.token;
      } catch (e) { /* sem localStorage: fica o cookie */ }
      fetch(API + '/api/orders/' + encodeURIComponent(opcoes.pedidoId) + '/vincular', { method: 'POST', credentials: 'include', headers: cab })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, dados: d }; }); })
        .then(function (resp) {
          if (resp.ok) {
            alvo.innerHTML = '<div class="caixa-conta-pedido"><h3>Pronto!</h3><p>Este pedido agora está em <a href="/site/pages/pedidos/index.html">Meus pedidos</a>.</p></div>';
            return;
          }
          botao.disabled = false;
          msg.className = 'msg erro';
          msg.textContent = (resp.dados && resp.dados.message) || 'Não foi possível juntar o pedido agora.';
        })
        .catch(function () {
          botao.disabled = false;
          msg.className = 'msg erro';
          msg.textContent = 'Não foi possível juntar o pedido agora.';
        });
    });
  };
})();
