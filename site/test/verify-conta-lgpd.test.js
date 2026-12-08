import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

/* "Minha conta": sessão vencida/revogada (401) leva ao login; LGPD — baixar meus dados e excluir a conta;
   Política de Privacidade com os direitos e o tempo de guarda. Sem API: o fetch é simulado. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const CONTA_JS = ler('assets/js/conta.js').replace(/^export\s+/gm, '');
const USUARIO = { id: 5, name: 'Maria', email: 'maria@teste.com', token: 'tok-123' };

function elemento(id) {
  return {
    id, value: '', textContent: '', innerHTML: '', className: '', hidden: false, disabled: false, type: 'text',
    autocomplete: '', readOnly: false, style: {}, attrs: {}, ouvintes: {}, focado: 0,
    classList: { add() {}, remove() {} },
    addEventListener(t, fn) { this.ouvintes[t] = fn; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    focus() { this.focado++; },
    remove() {},
    click() { if (this.ouvintes.click) this.ouvintes.click.call(this, {}); }
  };
}

/* rotas: { 'GET /api/auth/profile': (opcoes) => ({ status, corpo }) } */
function montarConta({ rotas = {}, usuario = USUARIO } = {}) {
  const els = {};
  const pegar = (id) => (els[id] = els[id] || elemento(id));
  // painel começa escondido, como no HTML
  pegar('painelExcluir').hidden = true;
  const armazenamento = new Map(usuario ? [['csp_admin_user', JSON.stringify(usuario)], ['carrinho', '[{"id":1}]']] : []);
  const chamadas = [];
  const timers = [];
  const baixados = [];
  let pronto = null;
  const location = { href: '/site/pages/conta/index.html' };
  const ctx = {
    document: {
      addEventListener(t, fn) { if (t === 'DOMContentLoaded') pronto = fn; },
      getElementById: (id) => pegar(id),
      createElement: (tag) => Object.assign(elemento(tag), { click() { baixados.push({ href: this.href, nome: this.download }); } }),
      body: { appendChild() {} }
    },
    window: null,
    localStorage: {
      getItem: (k) => (armazenamento.has(k) ? armazenamento.get(k) : null),
      setItem: (k, v) => armazenamento.set(k, String(v)),
      removeItem: (k) => armazenamento.delete(k)
    },
    fetch(url, opcoes = {}) {
      const metodo = (opcoes.method || 'GET').toUpperCase();
      const caminho = url.replace('http://api.teste', '');
      chamadas.push({ metodo, caminho, opcoes });
      const rota = rotas[metodo + ' ' + caminho];
      if (!rota) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('{}') });
      const r = rota(opcoes);
      if (r instanceof Error) return Promise.reject(r);
      const corpo = r.corpo === undefined ? {} : r.corpo;
      return Promise.resolve({
        ok: r.status >= 200 && r.status < 300,
        status: r.status,
        json: () => Promise.resolve(corpo),
        text: () => Promise.resolve(typeof corpo === 'string' ? corpo : JSON.stringify(corpo))
      });
    },
    Blob,
    URL: { createObjectURL: () => 'blob:arquivo', revokeObjectURL() {} },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    API_BASE_URL: 'http://api.teste',
    location,
    console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CONTA_JS, ctx);
  pronto();
  return { ctx, els, pegar, armazenamento, chamadas, timers, baixados, location };
}

const corpoDe = (c) => JSON.parse(c.opcoes.body);

/* ---------------------------------------------------------------- sessão vencida ou revogada */

test('conta: perfil com 401 (sessão vencida/revogada) limpa a sessão local e leva ao login', async () => {
  const t = montarConta({ rotas: { 'GET /api/auth/profile': () => ({ status: 401, corpo: { message: 'Sessão expirada. Faça login novamente.', session_expired: true } }) } });
  await esperar(5);
  assert.equal(t.armazenamento.has('csp_admin_user'), false);
  assert.equal(t.location.href, '/site/pages/login/index.html');
});

test('conta: perfil ok preenche os campos e não desloga', async () => {
  const t = montarConta({ rotas: { 'GET /api/auth/profile': () => ({ status: 200, corpo: { phone: '31999990000', city: 'BH' } }) } });
  await esperar(5);
  assert.equal(t.pegar('telefone').value, '31999990000');
  assert.equal(t.armazenamento.has('csp_admin_user'), true);
  assert.equal(t.location.href, '/site/pages/conta/index.html');
});

test('conta: salvar com 401 também leva ao login', async () => {
  const t = montarConta({ rotas: { 'PUT /api/auth/profile': () => ({ status: 401, corpo: { session_expired: true } }) } });
  await esperar(5);
  t.pegar('inputNome').value = 'Maria Souza';
  t.pegar('btnSalvar').click();
  await esperar(5);
  assert.equal(t.armazenamento.has('csp_admin_user'), false);
  assert.equal(t.location.href, '/site/pages/login/index.html');
});

/* ---------------------------------------------------------------- baixar meus dados */

test('baixar meus dados: pede à API com o token e baixa o arquivo JSON', async () => {
  const arquivo = JSON.stringify({ cadastro: { email: 'maria@teste.com' }, pedidos: [] });
  const t = montarConta({ rotas: { 'GET /api/users/me/dados': () => ({ status: 200, corpo: arquivo }) } });
  t.pegar('btnBaixarDados').click();
  await esperar(5);
  const c = t.chamadas.find((x) => x.caminho === '/api/users/me/dados');
  assert.equal(c.opcoes.headers.Authorization, 'Bearer tok-123');
  assert.equal(t.baixados.length, 1);
  assert.match(t.baixados[0].nome, /^meus-dados-casa-so-pimenta-\d{4}-\d{2}-\d{2}\.json$/);
  assert.match(t.pegar('msgBaixarDados').textContent, /Pronto!/);
  assert.equal(t.pegar('btnBaixarDados').disabled, false);
});

test('baixar meus dados: erro mostra a mensagem; 401 leva ao login', async () => {
  const erro = montarConta({ rotas: { 'GET /api/users/me/dados': () => ({ status: 500, corpo: { message: 'Não foi possível gerar o arquivo agora. Tente novamente.' } }) } });
  erro.pegar('btnBaixarDados').click();
  await esperar(5);
  assert.equal(erro.baixados.length, 0);
  assert.match(erro.pegar('msgBaixarDados').textContent, /Não foi possível/);
  assert.match(erro.pegar('msgBaixarDados').className, /erro/);

  const vencida = montarConta({ rotas: { 'GET /api/users/me/dados': () => ({ status: 401, corpo: { session_expired: true } }) } });
  vencida.pegar('btnBaixarDados').click();
  await esperar(5);
  assert.equal(vencida.location.href, '/site/pages/login/index.html');
});

/* ---------------------------------------------------------------- excluir minha conta */

test('excluir: abre o painel; sem senha não chama a API', async () => {
  const t = montarConta();
  t.pegar('btnAbrirExcluir').click();
  assert.equal(t.pegar('painelExcluir').hidden, false);
  assert.equal(t.pegar('btnAbrirExcluir').attrs['aria-expanded'], 'true');
  t.pegar('btnConfirmarExcluir').click();
  await esperar(5);
  assert.ok(!t.chamadas.some((c) => c.metodo === 'DELETE'));
  assert.match(t.pegar('msgExcluir').textContent, /senha/);
  t.pegar('btnCancelarExcluir').click();
  assert.equal(t.pegar('painelExcluir').hidden, true);
});

test('excluir com a senha: manda { senha }; senha errada mostra o erro e não desloga', async () => {
  const t = montarConta({ rotas: { 'DELETE /api/users/me': () => ({ status: 403, corpo: { code: 'senha_incorreta', message: 'Senha incorreta.' } }) } });
  t.pegar('btnAbrirExcluir').click();
  t.pegar('confirmacaoExcluir').value = 'errada';
  t.pegar('btnConfirmarExcluir').click();
  await esperar(5);
  const c = t.chamadas.find((x) => x.metodo === 'DELETE');
  assert.deepEqual(corpoDe(c), { senha: 'errada' });
  assert.equal(c.opcoes.headers.Authorization, 'Bearer tok-123');
  assert.equal(t.pegar('msgExcluir').textContent, 'Senha incorreta.');
  assert.equal(t.armazenamento.has('csp_admin_user'), true);
  assert.equal(t.location.href, '/site/pages/conta/index.html');
});

test('excluir pelo modo Google: campo vira texto e manda { confirmacao: "EXCLUIR" }; outra palavra não envia', async () => {
  const t = montarConta({ rotas: { 'DELETE /api/users/me': () => ({ status: 400, corpo: { code: 'senha_obrigatoria', message: 'Para excluir a conta, confirme com a sua senha.' } }) } });
  t.pegar('btnAbrirExcluir').click();
  t.pegar('btnModoGoogle').click();
  assert.equal(t.pegar('confirmacaoExcluir').type, 'text');
  assert.match(t.pegar('rotuloConfirmacao').textContent, /EXCLUIR/);

  t.pegar('confirmacaoExcluir').value = 'apagar';
  t.pegar('btnConfirmarExcluir').click();
  await esperar(5);
  assert.ok(!t.chamadas.some((c) => c.metodo === 'DELETE'));

  t.pegar('confirmacaoExcluir').value = 'excluir';
  t.pegar('btnConfirmarExcluir').click();
  await esperar(5);
  assert.deepEqual(corpoDe(t.chamadas.find((x) => x.metodo === 'DELETE')), { confirmacao: 'excluir' });
  // conta com senha: a API pede a senha e o campo volta para senha
  assert.equal(t.pegar('confirmacaoExcluir').type, 'password');
  assert.match(t.pegar('msgExcluir').textContent, /senha/);
});

test('excluir: pedido em andamento mostra o aviso da API', async () => {
  const msg = 'Você tem pedido em andamento (#12). A conta pode ser excluída depois que ele for entregue ou retirado (ou cancelado).';
  const t = montarConta({ rotas: { 'DELETE /api/users/me': () => ({ status: 409, corpo: { code: 'pedido_em_andamento', message: msg } }) } });
  t.pegar('btnAbrirExcluir').click();
  t.pegar('confirmacaoExcluir').value = 'Senha_123';
  t.pegar('btnConfirmarExcluir').click();
  await esperar(5);
  assert.equal(t.pegar('msgExcluir').textContent, msg);
  assert.equal(t.armazenamento.has('csp_admin_user'), true);
});

test('excluir com sucesso: limpa sessão e carrinho deste navegador, encerra o login e volta para a home', async () => {
  const t = montarConta({ rotas: { 'DELETE /api/users/me': () => ({ status: 200, corpo: { message: 'Sua conta foi excluída.', pedidos_guardados: 2 } }) } });
  t.pegar('btnAbrirExcluir').click();
  t.pegar('confirmacaoExcluir').value = 'Senha_123';
  t.pegar('btnConfirmarExcluir').click();
  await esperar(5);
  assert.equal(t.armazenamento.has('csp_admin_user'), false);
  assert.equal(t.armazenamento.has('carrinho'), false);
  assert.ok(t.chamadas.some((c) => c.metodo === 'POST' && c.caminho === '/api/auth/logout'), 'chama o logout (apaga o cookie com a configuração da API)');
  assert.match(t.pegar('painelExcluir').innerHTML, /Conta excluída/);
  t.timers.forEach((fn) => fn());
  assert.equal(t.location.href, '/site/pages/index.html');
});

test('excluir: falha de rede avisa sem deslogar', async () => {
  const t = montarConta({ rotas: { 'DELETE /api/users/me': () => new Error('rede') } });
  t.pegar('btnAbrirExcluir').click();
  t.pegar('confirmacaoExcluir').value = 'Senha_123';
  t.pegar('btnConfirmarExcluir').click();
  await esperar(5);
  assert.match(t.pegar('msgExcluir').textContent, /internet/);
  assert.equal(t.armazenamento.has('csp_admin_user'), true);
  assert.equal(t.pegar('btnConfirmarExcluir').disabled, false);
});

/* ---------------------------------------------------------------- HTML da conta e Política de Privacidade */

test('página da conta: seção "Seus dados e privacidade" com os botões, o painel escondido e o link da política', () => {
  const html = ler('pages/conta/index.html');
  for (const id of ['btnBaixarDados', 'btnAbrirExcluir', 'painelExcluir', 'confirmacaoExcluir', 'btnModoGoogle', 'btnConfirmarExcluir', 'btnCancelarExcluir', 'msgExcluir']) {
    assert.ok(html.includes('id="' + id + '"'), 'falta #' + id);
  }
  assert.match(html, /<div class="painel-excluir" id="painelExcluir" hidden>/);
  assert.match(html, /<input type="password" id="confirmacaoExcluir" autocomplete="current-password">/);
  assert.ok(html.includes('href="/site/pages/privacidade/index.html"'));
  assert.match(html, /5 anos/);
});

test('Política de Privacidade: direitos na própria conta e tempo de guarda dos pedidos e do CPF', () => {
  const html = ler('pages/privacidade/index.html');
  assert.ok(html.includes('Baixar meus dados') && html.includes('Excluir minha conta'));
  assert.ok(html.includes('href="/site/pages/conta/index.html"'));
  assert.match(html, /CPF:<\/strong> pedido só na finalização da compra/);
  assert.match(html, /<strong>5 anos<\/strong> depois da compra/);
  assert.match(html, /art\. 16, I/);
  assert.match(html, /arts\. 173 e 195/);
  assert.match(html, /digitando EXCLUIR/);
  assert.ok(!html.includes('data de nascimento'), 'o site não coleta data de nascimento');
  assert.ok(!html.includes('em até 30 dias'), 'prazo antigo de exclusão saiu');
});
