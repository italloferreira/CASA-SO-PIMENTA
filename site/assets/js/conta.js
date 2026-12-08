var API_BASE = window.API_BASE_URL || 'http://localhost:3333';

function getAuthHeaders() {
  var headers = { 'Content-Type': 'application/json' };
  var userData = localStorage.getItem('csp_admin_user');
  if (userData) {
    var user = JSON.parse(userData);
    if (user.token) {
      headers['Authorization'] = 'Bearer ' + user.token;
    }
  }
  return headers;
}

export async function getUserProfile() {
  try {
    var res = await fetch(API_BASE + '/api/auth/profile', {
      headers: getAuthHeaders(),
      credentials: 'include'
    });

    if (!res.ok) return null;

    return await res.json();
  } catch {
    return null;
  }
}

/* Sessão vencida ou revogada (a API responde 401, com session_expired): os dados guardados neste
   navegador não valem mais. Limpa a sessão local e leva ao login, em vez de mostrar dados antigos. */
function irParaLogin() {
  try { localStorage.removeItem('csp_admin_user'); } catch (e) { /* sem localStorage */ }
  window.location.href = '/site/pages/login/index.html';
}

function formatarCEP(valor) {
  return valor.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
}

function formatarTelefone(valor) {
  var nums = valor.replace(/\D/g, '').slice(0, 11);
  if (nums.length <= 10) {
    return nums.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').trim();
  }
  return nums.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3').trim();
}

async function buscarCEP(cep) {
  var nums = cep.replace(/\D/g, '');
  if (nums.length !== 8) return;

  var infoEl = document.getElementById('infoCep');
  infoEl.textContent = 'Buscando...';

  try {
    var res = await fetch('https://viacep.com.br/ws/' + nums + '/json/');
    var data = await res.json();

    if (data.erro) {
      infoEl.textContent = 'CEP não encontrado.';
      infoEl.style.color = 'var(--cor-vermelho-primario)';
    } else {
      var endereco = data.logradouro || '';
      var bairro = data.bairro || '';
      var cidade = data.localidade || '';
      var estado = data.uf || '';

      infoEl.textContent = (endereco ? endereco + ', ' : '') + (bairro ? bairro + ' — ' : '') + cidade + '/' + estado;
      infoEl.style.color = 'var(--cor-cinza-texto-secundario)';

      if (document.getElementById('endereco')) document.getElementById('endereco').value = endereco;
      if (document.getElementById('bairro')) document.getElementById('bairro').value = bairro;
      if (document.getElementById('cidade')) document.getElementById('cidade').value = cidade;
      if (document.getElementById('estado')) document.getElementById('estado').value = estado;
    }
  } catch {
    infoEl.textContent = '';
  }
}

document.addEventListener('DOMContentLoaded', function () {
  var userData = localStorage.getItem('csp_admin_user');

  if (!userData) {
    window.location.href = '/site/pages/login/index.html';
    return;
  }

  var currentUser = JSON.parse(userData);

  document.getElementById('nomeUsuario').textContent = currentUser.name || 'Usuário';
  document.getElementById('emailUsuario').textContent = currentUser.email;
  document.getElementById('inputNome').value = currentUser.name || '';
  document.getElementById('email').value = currentUser.email;

  var avatar = document.getElementById('contaAvatar');
  if (avatar) avatar.remove();

  var inputTel = document.getElementById('telefone');
  var inputCep = document.getElementById('cep');

  inputTel.addEventListener('input', function () {
    this.value = formatarTelefone(this.value);
  });

  inputCep.addEventListener('input', function () {
    this.value = formatarCEP(this.value);
    if (this.value.replace(/\D/g, '').length === 8) {
      buscarCEP(this.value);
    } else {
      document.getElementById('infoCep').textContent = '';
    }
  });

  /* Campos preenchidos pelo perfil ficam em skeleton (e travados) até a resposta chegar */
  var camposPerfil = ['telefone', 'cep', 'endereco', 'cidade', 'estado']
    .map(function (id) { return document.getElementById(id); })
    .filter(Boolean);

  camposPerfil.forEach(function (campo) {
    campo.classList.add('skeleton');
    campo.readOnly = true;
  });

  function liberarCamposPerfil() {
    camposPerfil.forEach(function (campo) {
      campo.classList.remove('skeleton');
      campo.readOnly = false;
    });
  }

  /* Carrega perfil completo da API */
  fetch(API_BASE + '/api/auth/profile', {
    headers: getAuthHeaders(),
    credentials: 'include'
  })
    .then(function (r) {
      if (r.status === 401) {
        irParaLogin();
        return null;
      }
      return r.json();
    })
    .then(function (perfil) {
      if (!perfil || perfil.message) return;

      if (perfil.phone) inputTel.value = perfil.phone;
      if (perfil.cep) {
        inputCep.value = perfil.cep;
        buscarCEP(perfil.cep);
      }
      if (perfil.address && document.getElementById('endereco')) document.getElementById('endereco').value = perfil.address;
      if (perfil.city && document.getElementById('cidade')) document.getElementById('cidade').value = perfil.city;
      if (perfil.state && document.getElementById('estado')) document.getElementById('estado').value = perfil.state;
    })
    .catch(function () {})
    .finally(liberarCamposPerfil);

  /* Salvar alterações */
  var btnSalvar = document.getElementById('btnSalvar');

  btnSalvar.addEventListener('click', function () {
    var self = this;
    var novoNome = document.getElementById('inputNome').value.trim();
    var telefone = inputTel.value.trim();
    var cep = inputCep.value.trim();
    var endereco = document.getElementById('endereco') ? document.getElementById('endereco').value.trim() : '';
    var cidade = document.getElementById('cidade') ? document.getElementById('cidade').value.trim() : '';
    var estado = document.getElementById('estado') ? document.getElementById('estado').value.trim() : '';
    var msgEl = document.getElementById('msgSalvar');

    if (!novoNome) {
      msgEl.textContent = 'O nome não pode ficar vazio.';
      msgEl.style.color = 'var(--cor-vermelho-primario)';
      return;
    }

    self.textContent = 'Salvando...';
    self.disabled = true;

    fetch(API_BASE + '/api/auth/profile', {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        name: novoNome,
        phone: telefone,
        cep: cep,
        address: endereco,
        city: cidade,
        state: estado
      })
    })
      .then(function (r) {
        if (r.status === 401) {
          irParaLogin();
          throw new Error('Sessão encerrada.');
        }
        return r.json();
      })
      .then(function (data) {
        if (data.message === 'Perfil atualizado com sucesso.') {
          localStorage.setItem('csp_admin_user', JSON.stringify(data.user));
          document.getElementById('nomeUsuario').textContent = novoNome;
          msgEl.textContent = '✓ Dados salvos com sucesso!';
          msgEl.style.color = 'var(--cor-verde-primario)';
        } else {
          throw new Error(data.message || 'Erro ao salvar.');
        }
      })
      .catch(function () {
        msgEl.textContent = 'Erro ao salvar. Tente novamente.';
        msgEl.style.color = 'var(--cor-vermelho-primario)';
      })
      .finally(function () {
        self.textContent = 'Salvar alterações';
        self.disabled = false;
      });
  });

  /* Sair da conta */
  document.getElementById('btnSair').addEventListener('click', function () {
    fetch(API_BASE + '/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(function () {});
    localStorage.removeItem('csp_admin_user');
    window.location.href = '/site/pages/index.html';
  });

  iniciarPrivacidade();
});

/* ===== Seus dados e privacidade (LGPD) =====
   Baixar meus dados: GET /api/users/me/dados (arquivo JSON com cadastro, pedidos e carrinho).
   Excluir minha conta: DELETE /api/users/me, confirmando com a senha ou, para quem entra com o Google
   e não tem senha, digitando EXCLUIR. A API decide o que vale para cada conta. */
function mostrarMensagem(el, texto, tipo) {
  if (!el) return;
  el.textContent = texto || '';
  el.className = 'msg-privacidade' + (tipo ? ' ' + tipo : '');
}

function iniciarPrivacidade() {
  var btnBaixar = document.getElementById('btnBaixarDados');
  var msgBaixar = document.getElementById('msgBaixarDados');
  var btnAbrir = document.getElementById('btnAbrirExcluir');
  var painel = document.getElementById('painelExcluir');
  var rotulo = document.getElementById('rotuloConfirmacao');
  var campo = document.getElementById('confirmacaoExcluir');
  var btnModo = document.getElementById('btnModoGoogle');
  var btnConfirmar = document.getElementById('btnConfirmarExcluir');
  var btnCancelar = document.getElementById('btnCancelarExcluir');
  var msgExcluir = document.getElementById('msgExcluir');
  if (!btnBaixar || !btnAbrir || !painel || !campo || !btnConfirmar) return;

  var modoTexto = false; // true: confirma digitando EXCLUIR (conta do login com Google)

  btnBaixar.addEventListener('click', function () {
    btnBaixar.disabled = true;
    btnBaixar.textContent = 'Preparando o arquivo...';
    mostrarMensagem(msgBaixar, '');

    fetch(API_BASE + '/api/users/me/dados', {
      headers: getAuthHeaders(),
      credentials: 'include',
      cache: 'no-store'
    })
      .then(function (r) {
        if (r.status === 401) {
          irParaLogin();
          throw new Error('');
        }
        if (!r.ok) {
          return r.json().catch(function () { return {}; }).then(function (d) {
            throw new Error(d.message || 'Não foi possível gerar o arquivo agora. Tente novamente.');
          });
        }
        return r.text();
      })
      .then(function (texto) {
        var nome = 'meus-dados-casa-so-pimenta-' + new Date().toISOString().slice(0, 10) + '.json';
        var url = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
        var link = document.createElement('a');
        link.href = url;
        link.download = nome;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        mostrarMensagem(msgBaixar, 'Pronto! O arquivo ' + nome + ' foi baixado.', 'ok');
      })
      .catch(function (erro) {
        if (erro && erro.message) mostrarMensagem(msgBaixar, erro.message, 'erro');
      })
      .finally(function () {
        btnBaixar.disabled = false;
        btnBaixar.textContent = 'Baixar meus dados';
      });
  });

  function definirModo(texto) {
    modoTexto = texto;
    campo.value = '';
    campo.type = texto ? 'text' : 'password';
    campo.autocomplete = texto ? 'off' : 'current-password';
    rotulo.textContent = texto ? 'Para confirmar, digite EXCLUIR' : 'Para confirmar, digite a sua senha';
    btnModo.textContent = texto ? 'Tenho senha: confirmar com a senha' : 'Entro com o Google e não tenho senha';
  }

  function fecharPainel() {
    painel.hidden = true;
    btnAbrir.setAttribute('aria-expanded', 'false');
    definirModo(false);
    mostrarMensagem(msgExcluir, '');
  }

  btnAbrir.addEventListener('click', function () {
    if (!painel.hidden) return fecharPainel();
    painel.hidden = false;
    btnAbrir.setAttribute('aria-expanded', 'true');
    campo.focus();
  });

  btnModo.addEventListener('click', function () {
    definirModo(!modoTexto);
    mostrarMensagem(msgExcluir, '');
    campo.focus();
  });

  btnCancelar.addEventListener('click', function () {
    fecharPainel();
    btnAbrir.focus();
  });

  campo.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') btnConfirmar.click();
  });

  btnConfirmar.addEventListener('click', function () {
    var valor = campo.value;
    if (modoTexto && valor.trim().toUpperCase() !== 'EXCLUIR') {
      mostrarMensagem(msgExcluir, 'Digite EXCLUIR para confirmar.', 'erro');
      campo.focus();
      return;
    }
    if (!modoTexto && !valor) {
      mostrarMensagem(msgExcluir, 'Digite a sua senha para confirmar.', 'erro');
      campo.focus();
      return;
    }

    btnConfirmar.disabled = true;
    btnConfirmar.textContent = 'Excluindo...';
    mostrarMensagem(msgExcluir, '');

    fetch(API_BASE + '/api/users/me', {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(modoTexto ? { confirmacao: valor } : { senha: valor })
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, dados: d }; });
      })
      .then(function (resp) {
        var d = resp.dados || {};
        if (resp.status === 200) return contaExcluida();
        if (resp.status === 401) return irParaLogin();
        if (d.code === 'senha_obrigatoria') definirModo(false);
        mostrarMensagem(msgExcluir, d.message || 'Não foi possível excluir a conta agora. Tente novamente.', 'erro');
        campo.focus();
      })
      .catch(function () {
        mostrarMensagem(msgExcluir, 'Não foi possível falar com a loja agora. Verifique a internet e tente novamente.', 'erro');
      })
      .finally(function () {
        btnConfirmar.disabled = false;
        btnConfirmar.textContent = 'Excluir minha conta';
      });
  });

  function contaExcluida() {
    // o cookie já foi apagado pela API; o logout garante o mesmo com a configuração de cookie dela
    fetch(API_BASE + '/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(function () {});
    try {
      localStorage.removeItem('csp_admin_user');
      localStorage.removeItem('carrinho');
    } catch (e) { /* sem localStorage */ }
    painel.innerHTML = '<h3>Conta excluída</h3><p>Sua conta foi excluída. Obrigado por ter comprado com a gente. ' +
      'Você vai voltar para a página inicial em instantes.</p>';
    btnAbrir.hidden = true;
    btnBaixar.hidden = true;
    setTimeout(function () { window.location.href = '/site/pages/index.html'; }, 3500);
  }
}