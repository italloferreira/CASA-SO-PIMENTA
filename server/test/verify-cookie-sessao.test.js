import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  configCookieSessao, resumoCookieSessao, gravarCookieSessao, apagarCookieSessao, COOKIE_SESSAO, DURACAO_SESSAO_MS
} from '../src/utils/cookieSessao.js';
import { criarVerificadorDeOrigem } from '../src/utils/origensPermitidas.js';

/* Cookie de sessão com atributos por variável (COOKIE_DOMAIN, COOKIE_SAMESITE, COOKIE_SECURE),
   preparando a API em api.casasopimenta.com.br. Sem banco e sem a API: Express local. */

test('cookie: sem variáveis, exatamente como antes (HttpOnly, Lax, Secure só em produção, sem Domain)', () => {
  const dev = configCookieSessao({ NODE_ENV: 'development' });
  assert.deepEqual(dev.opcoes, { httpOnly: true, secure: false, sameSite: 'lax', path: '/' });
  assert.deepEqual(dev.avisos, []);
  const prod = configCookieSessao({ NODE_ENV: 'production', COOKIE_DOMAIN: '', COOKIE_SAMESITE: ' ', COOKIE_SECURE: '' });
  assert.deepEqual(prod.opcoes, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  assert.deepEqual(prod.avisos, []);
});

test('cookie: COOKIE_DOMAIN aceita só um nome de domínio (ponto inicial e maiúsculas normalizados)', () => {
  assert.equal(configCookieSessao({ COOKIE_DOMAIN: 'casasopimenta.com.br' }).opcoes.domain, 'casasopimenta.com.br');
  assert.equal(configCookieSessao({ COOKIE_DOMAIN: ' .CasaSoPimenta.com.br ' }).opcoes.domain, 'casasopimenta.com.br');
  assert.equal(configCookieSessao({ COOKIE_DOMAIN: 'api.casasopimenta.com.br' }).opcoes.domain, 'api.casasopimenta.com.br');
  for (const ruim of ['https://casasopimenta.com.br', 'casasopimenta.com.br/', 'casasopimenta.com.br:443', 'localhost', 'casa so.com', '*.casasopimenta.com.br', 'a..b']) {
    const c = configCookieSessao({ COOKIE_DOMAIN: ruim });
    assert.equal(c.opcoes.domain, undefined, ruim);
    assert.equal(c.avisos.length, 1, ruim);
    assert.match(c.avisos[0], /COOKIE_DOMAIN/);
  }
});

test('cookie: COOKIE_SAMESITE lax/strict/none; inválido vira lax com aviso; none força Secure', () => {
  assert.equal(configCookieSessao({ COOKIE_SAMESITE: 'Strict' }).opcoes.sameSite, 'strict');
  const invalido = configCookieSessao({ COOKIE_SAMESITE: 'qualquer' });
  assert.equal(invalido.opcoes.sameSite, 'lax');
  assert.match(invalido.avisos[0], /COOKIE_SAMESITE/);
  const none = configCookieSessao({ NODE_ENV: 'development', COOKIE_SAMESITE: 'none' });
  assert.equal(none.opcoes.sameSite, 'none');
  assert.equal(none.opcoes.secure, true, 'o navegador recusa SameSite=None sem Secure');
  const noneProd = configCookieSessao({ NODE_ENV: 'production', COOKIE_SAMESITE: 'none' });
  assert.ok(noneProd.avisos.some((a) => /Prefira lax/.test(a)), 'aviso de CSRF em produção');
});

test('cookie: COOKIE_SECURE=true liga fora de produção; false é ignorado em produção', () => {
  assert.equal(configCookieSessao({ NODE_ENV: 'development', COOKIE_SECURE: 'true' }).opcoes.secure, true);
  assert.equal(configCookieSessao({ NODE_ENV: 'development', COOKIE_SECURE: 'false' }).opcoes.secure, false);
  const prod = configCookieSessao({ NODE_ENV: 'production', COOKIE_SECURE: 'false' });
  assert.equal(prod.opcoes.secure, true);
  assert.match(prod.avisos[0], /ignorado em produção/);
  const invalido = configCookieSessao({ NODE_ENV: 'production', COOKIE_SECURE: 'sim' });
  assert.equal(invalido.opcoes.secure, true);
  assert.equal(invalido.avisos.length, 1);
});

test('cookie: resumo do log de boot', () => {
  assert.equal(resumoCookieSessao(configCookieSessao({ NODE_ENV: 'production' }).opcoes),
    'cookie de sessão: só no host da API, SameSite=lax, Secure=sim, HttpOnly');
  assert.equal(resumoCookieSessao(configCookieSessao({ COOKIE_DOMAIN: 'casasopimenta.com.br' }).opcoes),
    'cookie de sessão: Domain=casasopimenta.com.br, SameSite=lax, Secure=não, HttpOnly');
});

/* API "em produção" no subdomínio: o site (www) faz login com credentials: 'include'. Mesma
   configuração de CORS do server.js (lista exata de origens + credentials) e o cookie do login. */
async function subirApi(env) {
  const origemPermitida = criarVerificadorDeOrigem({
    allowedOrigins: 'https://www.casasopimenta.com.br,https://casasopimenta.com.br', nodeEnv: 'production'
  });
  const cors = (await import('cors')).default;
  const app = express();
  app.use(cors({
    origin: (origin, cb) => (origemPermitida(origin) ? cb(null, true) : cb(new Error('Origem não permitida pelo CORS.'))),
    credentials: true
  }));
  app.use(cookieParser());
  app.post('/api/auth/login', (req, res) => { gravarCookieSessao(res, 'token-de-teste', env); res.json({ token: 'token-de-teste' }); });
  app.post('/api/auth/logout', (req, res) => { apagarCookieSessao(res, env); res.json({ ok: true }); });
  app.get('/api/auth/me', (req, res) => res.json({ cookie: req.cookies[COOKIE_SESSAO] || null }));
  app.use((err, req, res, next) => res.status(500).json({ message: err.message })); // eslint-disable-line no-unused-vars
  const servidor = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { base: 'http://127.0.0.1:' + servidor.address().port, fechar: () => servidor.close() };
}

function atributos(setCookie) {
  const [par, ...resto] = setCookie.split(';').map((s) => s.trim());
  const attrs = {};
  for (const a of resto) {
    const i = a.indexOf('=');
    attrs[(i === -1 ? a : a.slice(0, i)).toLowerCase()] = i === -1 ? true : a.slice(i + 1);
  }
  return { par, attrs };
}

test('subdomínio: login do site com credentials recebe CORS com credenciais e o cookie com os atributos configurados', async () => {
  const env = { NODE_ENV: 'production', COOKIE_DOMAIN: '', COOKIE_SAMESITE: 'lax' };
  const api = await subirApi(env);
  try {
    // preflight do fetch com JSON e credentials
    const pre = await fetch(api.base + '/api/auth/login', {
      method: 'OPTIONS',
      headers: { Origin: 'https://www.casasopimenta.com.br', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://www.casasopimenta.com.br');
    assert.equal(pre.headers.get('access-control-allow-credentials'), 'true');

    const r = await fetch(api.base + '/api/auth/login', { method: 'POST', headers: { Origin: 'https://www.casasopimenta.com.br' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), 'https://www.casasopimenta.com.br');
    assert.equal(r.headers.get('access-control-allow-credentials'), 'true');
    assert.match(r.headers.get('vary') || '', /Origin/);
    const { par, attrs } = atributos(r.headers.get('set-cookie'));
    assert.equal(par, COOKIE_SESSAO + '=token-de-teste');
    assert.equal(attrs.httponly, true);
    assert.equal(attrs.secure, true);
    assert.equal(attrs.samesite, 'Lax');
    assert.equal(attrs.path, '/');
    assert.equal(attrs.domain, undefined, 'sem COOKIE_DOMAIN: só no host da API');
    assert.equal(Number(attrs['max-age']), DURACAO_SESSAO_MS / 1000);

    // o navegador manda o cookie de volta: a API lê
    const me = await fetch(api.base + '/api/auth/me', { headers: { Origin: 'https://www.casasopimenta.com.br', Cookie: par } });
    assert.deepEqual(await me.json(), { cookie: 'token-de-teste' });

    // outro site: sem CORS (o navegador nem manda o POST com JSON)
    const fora = await fetch(api.base + '/api/auth/login', { method: 'POST', headers: { Origin: 'https://casasopimenta.com.br.exemplo.com' } });
    assert.equal(fora.status, 500);
    assert.equal(fora.headers.get('access-control-allow-origin'), null);
    const subOutro = await fetch(api.base + '/api/auth/me', { headers: { Origin: 'https://qualquer.casasopimenta.com.br' } });
    assert.equal(subOutro.headers.get('access-control-allow-origin'), null, 'outro subdomínio não entra sem estar na lista');
  } finally {
    api.fechar();
  }
});

test('subdomínio: com COOKIE_DOMAIN o login grava e o logout apaga com o MESMO Domain e Path', async () => {
  const env = { NODE_ENV: 'production', COOKIE_DOMAIN: 'casasopimenta.com.br' };
  const api = await subirApi(env);
  try {
    const login = atributos((await fetch(api.base + '/api/auth/login', { method: 'POST' })).headers.get('set-cookie'));
    assert.equal(login.attrs.domain, 'casasopimenta.com.br');
    const sair = atributos((await fetch(api.base + '/api/auth/logout', { method: 'POST' })).headers.get('set-cookie'));
    assert.equal(sair.par, COOKIE_SESSAO + '=');
    assert.equal(sair.attrs.domain, login.attrs.domain);
    assert.equal(sair.attrs.path, login.attrs.path);
    assert.equal(sair.attrs.samesite, login.attrs.samesite);
    assert.equal(sair.attrs.secure, true);
    assert.ok(new Date(sair.attrs.expires).getTime() <= Date.now(), 'cookie vencido = apagado');
  } finally {
    api.fechar();
  }
});
