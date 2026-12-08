import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../src/database/connection.js';
import { login, forgotPassword, resetPassword, hashTokenRecuperacao } from '../src/controllers/authController.js';
import { authMiddleware, optionalAuth, usarConsultaDeSessaoSimulada, esquecerSessao } from '../src/middlewares/authMiddleware.js';

/* "Esqueci a senha" com o token guardado só como hash, e sessões antigas revogadas na troca de senha.
   Chama os controllers e os middlewares direto (sem HTTP: os limites de login/recuperação são de
   5 por 15 min), com o banco de verdade. Cria usuários próprios (tst.sessao...) e apaga tudo no fim.
   Nenhum e-mail sai daqui: sem BREVO/SendGrid o link de recuperação só vai para o log. */

delete process.env.BREVO_API_KEY;
delete process.env.SENDGRID_API_KEY;

const SUFIXO = Date.now().toString(36);
const usuarios = [];
const SENHA = 'Senha_Antiga_123';
const SENHA_NOVA = 'Senha_Nova_456';

async function chamar(handler, body, extra = {}) {
  const req = Object.assign({ body, headers: {}, query: {}, params: {}, cookies: {} }, extra);
  const res = {
    statusCode: 200, body: undefined, cookies: [],
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    cookie(nome, valor, opcoes) { this.cookies.push({ nome, valor, opcoes }); return this; },
    clearCookie() { return this; }
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, cookies: res.cookies };
}

// passa a requisição pelo middleware: { status, body } se barrou, { user } se seguiu
async function passar(middleware, { token, cookie } = {}) {
  const req = { headers: {}, cookies: {} };
  if (token) req.headers.authorization = 'Bearer ' + token;
  if (cookie) req.cookies.csp_admin_token = cookie;
  const res = {
    statusCode: 200, body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
  let seguiu = false;
  await middleware(req, res, () => { seguiu = true; });
  return seguiu ? { seguiu, user: req.user } : { seguiu, status: res.statusCode, body: res.body };
}

async function novoUsuario(nome = 'Sessao') {
  const email = 'tst.sessao.' + nome.toLowerCase() + '.' + usuarios.length + '.' + SUFIXO + '@teste.com';
  const r = await pool.query(
    "INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, 'customer') RETURNING id",
    [nome, email, await bcrypt.hash(SENHA, 4)]
  );
  usuarios.push(r.rows[0].id);
  return { id: r.rows[0].id, email };
}

// pede o link de recuperação e devolve o token que foi no link (modo dev: o link vai para o log)
async function pedirLink(email) {
  const original = console.log;
  const linhas = [];
  console.log = (...a) => { linhas.push(a.join(' ')); };
  let r;
  try {
    r = await chamar(forgotPassword, { email });
  } finally {
    console.log = original;
  }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const link = linhas.find((l) => l.includes('reset-password/index.html?token='));
  assert.ok(link, 'link de recuperação no log');
  return new URL(link.trim()).searchParams.get('token');
}

const redefinir = (token, password = SENHA_NOVA) => chamar(resetPassword, { token, password });
const entrar = (email, password = SENHA) => chamar(login, { email, password });
const versao = async (id) => (await pool.query('SELECT session_version FROM users WHERE id = $1', [id])).rows[0].session_version;
const resets = async (id) => (await pool.query('SELECT * FROM password_resets WHERE user_id = $1 ORDER BY id', [id])).rows;

before(() => {
  assert.ok(process.env.JWT_SECRET, 'JWT_SECRET ausente no server/.env');
  process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3333';
});

beforeEach(() => usarConsultaDeSessaoSimulada(null));

after(async () => {
  usarConsultaDeSessaoSimulada(null);
  if (usuarios.length) {
    await pool.query('DELETE FROM login_attempts WHERE email LIKE $1', ['tst.sessao.%' + SUFIXO + '@teste.com']);
    await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [usuarios]);
  }
  await pool.end();
});

/* ---------------- token de recuperação: só o hash no banco ---------------- */

test('recuperação: o banco guarda só o SHA-256 do token; o token do link não aparece em lugar nenhum da linha', async () => {
  const u = await novoUsuario('Hash');
  const token = await pedirLink(u.email);
  assert.match(token, /^[0-9a-f]{64}$/);
  const linhas = await resets(u.id);
  assert.equal(linhas.length, 1);
  const linha = linhas[0];
  assert.equal(linha.token, null, 'coluna de texto puro vazia');
  assert.equal(linha.token_hash, crypto.createHash('sha256').update(token).digest('hex'));
  assert.equal(linha.token_hash, hashTokenRecuperacao(token));
  assert.ok(!JSON.stringify(linha).includes(token), 'o token não está na linha');
  assert.ok(new Date(linha.expires_at).getTime() - Date.now() <= 60 * 60 * 1000 + 5000, 'vale 1 hora');
});

test('recuperação: o link troca a senha uma vez só; o hash (quem leu o banco) não serve de token', async () => {
  const u = await novoUsuario('Uso');
  const token = await pedirLink(u.email);
  const hash = (await resets(u.id))[0].token_hash;

  assert.equal((await redefinir(hash)).status, 400, 'o hash guardado não é um token válido');

  const r = await redefinir(token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const senha = (await pool.query('SELECT password FROM users WHERE id = $1', [u.id])).rows[0].password;
  assert.ok(await bcrypt.compare(SENHA_NOVA, senha));
  assert.equal((await resets(u.id))[0].used, 1);

  const deNovo = await redefinir(token, 'Outra_Senha_789');
  assert.equal(deNovo.status, 400);
  assert.equal(deNovo.body.message, 'Token inválido ou expirado.');
});

test('recuperação: token em texto puro (link de antes do deploy) e token vencido não valem', async () => {
  const u = await novoUsuario('Legado');
  const legado = crypto.randomBytes(32).toString('hex');
  await pool.query("INSERT INTO password_resets (user_id, token, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')", [u.id, legado]);
  assert.equal((await redefinir(legado)).status, 400);

  const vencido = crypto.randomBytes(32).toString('hex');
  await pool.query("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() - INTERVAL '1 second')", [u.id, hashTokenRecuperacao(vencido)]);
  assert.equal((await redefinir(vencido)).status, 400);
  assert.equal(await versao(u.id), 0, 'nada mudou');
});

test('recuperação: entradas fora do formato respondem 400 sem erro interno', async () => {
  for (const corpo of [
    { token: 'abc', password: SENHA_NOVA },
    { token: ['a'.repeat(64)], password: SENHA_NOVA },
    { token: { $ne: '' }, password: SENHA_NOVA },
    { token: 'a'.repeat(64), password: ['12345678', '2', '3', '4', '5', '6', '7', '8'] },
    { token: 'a'.repeat(64), password: 'curta' },
    { token: '', password: SENHA_NOVA }
  ]) {
    const r = await chamar(resetPassword, corpo);
    assert.equal(r.status, 400, JSON.stringify(corpo));
  }
});

test('recuperação: o mesmo link enviado duas vezes ao mesmo tempo troca a senha uma vez só', async () => {
  const u = await novoUsuario('Corrida');
  const token = await pedirLink(u.email);
  const [a, b] = await Promise.all([redefinir(token, 'Primeira_Senha_1'), redefinir(token, 'Segunda_Senha_2')]);
  assert.deepEqual([a.status, b.status].sort(), [200, 400]);
  assert.equal(await versao(u.id), 1, 'versão da sessão sobe uma vez');
});

test('recuperação: trocar a senha invalida os outros links ainda abertos do mesmo usuário', async () => {
  const u = await novoUsuario('Varios');
  const primeiro = await pedirLink(u.email);
  const segundo = await pedirLink(u.email);
  assert.equal((await redefinir(segundo)).status, 200);
  assert.equal((await redefinir(primeiro, 'Mais_Uma_Senha_1')).status, 400);
  assert.ok((await resets(u.id)).every((l) => l.used === 1));
});

/* ---------------- sessões antigas revogadas na troca de senha ---------------- */

test('sessão: o login leva a versão da sessão; trocar a senha derruba os logins anteriores (cabeçalho e cookie)', async () => {
  const u = await novoUsuario('Revoga');
  const l1 = await entrar(u.email);
  assert.equal(l1.status, 200, JSON.stringify(l1.body));
  const t1 = l1.body.token;
  assert.equal(jwt.decode(t1).sv, 0);
  assert.equal(l1.cookies[0].valor, t1, 'o cookie leva o mesmo token');

  let r = await passar(authMiddleware, { token: t1 });
  assert.ok(r.seguiu);
  assert.equal(r.user.id, u.id);
  assert.ok((await passar(authMiddleware, { cookie: t1 })).seguiu);

  const token = await pedirLink(u.email);
  assert.equal((await redefinir(token)).status, 200);
  assert.equal(await versao(u.id), 1);

  for (const forma of [{ token: t1 }, { cookie: t1 }]) {
    r = await passar(authMiddleware, forma);
    assert.equal(r.seguiu, false);
    assert.equal(r.status, 401);
    assert.equal(r.body.session_expired, true, 'o site trata como sessão expirada (volta para o login)');
  }

  assert.equal((await entrar(u.email)).status, 401, 'a senha antiga não entra mais');
  const l2 = await entrar(u.email, SENHA_NOVA);
  assert.equal(l2.status, 200);
  assert.equal(jwt.decode(l2.body.token).sv, 1);
  r = await passar(authMiddleware, { token: l2.body.token });
  assert.ok(r.seguiu, 'o login novo funciona');
});

test('sessão: token de antes desta versão (sem sv) continua valendo no deploy e cai na primeira troca de senha', async () => {
  const u = await novoUsuario('Antigo');
  const antigo = jwt.sign({ id: u.id, role: 'customer' }, process.env.JWT_SECRET, { expiresIn: '7d' });
  assert.ok((await passar(authMiddleware, { token: antigo })).seguiu, 'ninguém é deslogado no deploy');
  assert.ok((await passar(optionalAuth, { token: antigo })).user, 'optionalAuth também aceita');

  assert.equal((await redefinir(await pedirLink(u.email))).status, 200);
  assert.equal((await passar(authMiddleware, { token: antigo })).status, 401);
});

test('sessão: optionalAuth com token revogado segue como visitante (igual a token vencido)', async () => {
  const u = await novoUsuario('Opcional');
  const t = (await entrar(u.email)).body.token;
  assert.equal((await passar(optionalAuth, { token: t })).user.id, u.id);
  assert.equal((await redefinir(await pedirLink(u.email))).status, 200);
  const r = await passar(optionalAuth, { token: t });
  assert.equal(r.seguiu, true);
  assert.equal(r.user, undefined);
});

test('sessão: token de usuário que não existe mais, ou de outra versão, não vale', async () => {
  const u = await novoUsuario('Apagado');
  const t = jwt.sign({ id: u.id, role: 'customer', sv: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.ok((await passar(authMiddleware, { token: t })).seguiu);
  const outraVersao = jwt.sign({ id: u.id, role: 'customer', sv: 3 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await passar(authMiddleware, { token: outraVersao })).status, 401);

  await pool.query('DELETE FROM users WHERE id = $1', [u.id]);
  esquecerSessao(u.id);
  assert.equal((await passar(authMiddleware, { token: t })).status, 401);
  const semId = jwt.sign({ role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await passar(authMiddleware, { token: semId })).status, 401);
});

test('sessão: a versão fica guardada por usuário (uma consulta para várias requisições) e a troca de senha limpa', async () => {
  const consultas = [];
  let versaoNoBanco = 0;
  usarConsultaDeSessaoSimulada(async (id) => { consultas.push(id); return versaoNoBanco; });
  const t = jwt.sign({ id: 424242, role: 'customer', sv: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const juntas = await Promise.all([1, 2, 3, 4, 5].map(() => passar(authMiddleware, { token: t })));
  assert.ok(juntas.every((r) => r.seguiu));
  assert.deepEqual(consultas, [424242], 'requisições ao mesmo tempo dividem a mesma consulta');
  await passar(authMiddleware, { token: t });
  assert.equal(consultas.length, 1, 'guardada');

  versaoNoBanco = 1;
  esquecerSessao(424242);
  assert.equal((await passar(authMiddleware, { token: t })).status, 401);
  assert.equal(consultas.length, 2);
});

test('sessão: banco fora do ar responde 503 (não desloga o cliente, não vira visitante) e a falha não fica guardada', async () => {
  let fora = true;
  usarConsultaDeSessaoSimulada(async () => { if (fora) throw new Error('connection refused'); return 0; });
  const t = jwt.sign({ id: 535353, role: 'customer' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const original = console.error;
  console.error = () => {};
  try {
    const r = await passar(authMiddleware, { token: t });
    assert.equal(r.status, 503);
    assert.notEqual(r.body.session_expired, true);
    assert.equal((await passar(optionalAuth, { token: t })).status, 503);
  } finally {
    console.error = original;
  }
  fora = false;
  assert.ok((await passar(authMiddleware, { token: t })).seguiu);
  // sem token, optionalAuth nem consulta
  fora = true;
  assert.equal((await passar(optionalAuth, {})).seguiu, true);
});

test('sessão: token inválido ou vencido continua 401 sem consultar o banco', async () => {
  const consultas = [];
  usarConsultaDeSessaoSimulada(async (id) => { consultas.push(id); return 0; });
  const vencido = jwt.sign({ id: 1, role: 'admin', exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
  const outraChave = jwt.sign({ id: 1, role: 'admin' }, 'outra-chave');
  assert.equal((await passar(authMiddleware, { token: vencido })).status, 401);
  assert.equal((await passar(authMiddleware, { token: outraChave })).status, 401);
  assert.equal((await passar(authMiddleware, {})).status, 401);
  assert.equal(consultas.length, 0);
});

test('consulta de sessão simulada não pode ser ligada em produção', () => {
  const antes = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(() => usarConsultaDeSessaoSimulada(async () => 0), /produção/);
  } finally {
    process.env.NODE_ENV = antes;
  }
});
