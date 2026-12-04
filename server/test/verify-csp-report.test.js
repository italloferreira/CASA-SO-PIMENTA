import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import cspReportRoutes, { criarRotaCspReport, resumirRelatorio, limparUrl } from '../src/routes/cspReportRoutes.js';

/* POST /api/csp-report: recebe os relatórios da Content-Security-Policy do site e só registra
   uma linha resumida no log. Aqui a rota roda num Express próprio (porta livre), com o log
   capturado; o último teste confere a rota registrada na API que está no ar. */

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const servidores = [];

async function subir(opcoes = {}) {
  const linhas = [];
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/csp-report', criarRotaCspReport({ registrar: (l) => linhas.push(l), ...opcoes }));
  const servidor = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  servidores.push(servidor);
  const base = 'http://localhost:' + servidor.address().port + '/api/csp-report';
  return { base, linhas };
}

after(() => { for (const s of servidores) s.close(); });

function enviar(base, corpo, tipo = 'application/csp-report', extras = {}) {
  return fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': tipo, ...(extras.headers || {}) },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo)
  });
}

const RELATORIO_ANTIGO = {
  'csp-report': {
    'document-uri': 'https://www.casasopimenta.com.br/site/pages/login/reset-password/index.html?token=SEGREDO123&email=cliente@exemplo.com#topo',
    referrer: 'https://www.google.com/search?q=nome+do+cliente',
    'violated-directive': 'script-src-elem',
    'effective-directive': 'script-src-elem',
    'original-policy': "default-src 'self'; report-uri https://casa-so-pimenta-api.onrender.com/api/csp-report",
    disposition: 'report',
    'blocked-uri': 'https://exemplo.com/rastreador.js?cpf=12345678900',
    'line-number': 42,
    'column-number': 7,
    'source-file': 'https://www.casasopimenta.com.br/site/assets/js/login.js?v=2',
    'status-code': 200,
    'script-sample': 'senha=minhaSenha'
  }
};

const RELATORIOS_NOVOS = [
  {
    type: 'csp-violation',
    age: 10,
    url: 'https://www.casasopimenta.com.br/site/pages/checkout/index.html?cupom=X',
    user_agent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/153',
    body: {
      documentURL: 'https://www.casasopimenta.com.br/site/pages/checkout/index.html?cupom=X',
      effectiveDirective: 'connect-src',
      blockedURL: 'https://api.mercadopago.com/v1/card_tokens?public_key=APP_USR-123',
      disposition: 'report',
      sourceFile: 'https://sdk.mercadopago.com/js/v2',
      lineNumber: 1,
      columnNumber: 5000,
      sample: ''
    }
  },
  {
    type: 'csp-violation',
    url: 'https://www.casasopimenta.com.br/site/pages/index.html',
    body: { documentURL: 'https://www.casasopimenta.com.br/site/pages/index.html', effectiveDirective: 'script-src-elem', blockedURL: 'inline', disposition: 'report' }
  },
  { type: 'deprecation', url: 'https://www.casasopimenta.com.br/', body: { id: 'x', message: 'y' } }
];

test('aceita application/csp-report (report-uri) e registra uma linha sem dados pessoais', async () => {
  const { base, linhas } = await subir();
  const res = await enviar(base, RELATORIO_ANTIGO);
  assert.equal(res.status, 204);
  assert.equal(linhas.length, 1);
  const linha = linhas[0];
  assert.equal(linha,
    '[csp-report] modo=report diretiva=script-src-elem bloqueado=https://exemplo.com/rastreador.js ' +
    'pagina=https://www.casasopimenta.com.br/site/pages/login/reset-password/index.html ' +
    'origem=https://www.casasopimenta.com.br/site/assets/js/login.js:42:7');
  for (const segredo of ['SEGREDO123', 'cliente@exemplo.com', '12345678900', 'minhaSenha', 'nome+do+cliente', 'google.com', 'v=2', '127.0.0.1', '::1']) {
    assert.ok(!linha.includes(segredo), 'o log não pode ter "' + segredo + '"');
  }
});

test('aceita application/reports+json (report-to) com vários relatórios e ignora os que não são de CSP', async () => {
  const { base, linhas } = await subir();
  const res = await enviar(base, RELATORIOS_NOVOS, 'application/reports+json');
  assert.equal(res.status, 204);
  assert.deepEqual(linhas, [
    '[csp-report] modo=report diretiva=connect-src bloqueado=https://api.mercadopago.com/v1/card_tokens ' +
      'pagina=https://www.casasopimenta.com.br/site/pages/checkout/index.html origem=https://sdk.mercadopago.com/js/v2:1:5000',
    '[csp-report] modo=report diretiva=script-src-elem bloqueado=inline pagina=https://www.casasopimenta.com.br/site/pages/index.html'
  ]);
  assert.ok(!linhas.join('\n').includes('APP_USR'), 'sem a chave pública na consulta');
  assert.ok(!linhas.join('\n').includes('Mozilla'), 'sem o navegador do visitante');
});

test('pré-requisição CORS do report-to (OPTIONS) e resposta sem corpo, aberta a qualquer origem', async () => {
  const { base } = await subir();
  const pre = await fetch(base, {
    method: 'OPTIONS',
    headers: { Origin: 'https://casa-so-pimenta-git-x.vercel.app', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
  });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
  assert.match(pre.headers.get('access-control-allow-headers'), /Content-Type/i);
  const res = await enviar(base, RELATORIO_ANTIGO, 'application/csp-report', { headers: { Origin: 'https://www.casasopimenta.com.br' } });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(await res.text(), '');
});

test('limite de tamanho: corpo acima de 16 KB recebe 413 e nada vai para o log', async () => {
  const { base, linhas } = await subir();
  const grande = JSON.parse(JSON.stringify(RELATORIO_ANTIGO));
  grande['csp-report']['original-policy'] = 'x'.repeat(17 * 1024);
  const res = await enviar(base, grande);
  assert.equal(res.status, 413);
  assert.equal(linhas.length, 0);
  // e continua funcionando depois
  assert.equal((await enviar(base, RELATORIO_ANTIGO)).status, 204);
  assert.equal(linhas.length, 1);
});

test('não quebra com lixo: JSON inválido, tipo errado, corpo vazio, campos estranhos', async () => {
  const { base, linhas } = await subir();
  assert.equal((await enviar(base, '{quebrado')).status, 400);
  assert.equal((await enviar(base, 'oi', 'text/plain')).status, 415);
  assert.equal((await fetch(base, { method: 'POST' })).status, 415);
  assert.equal((await enviar(base, '')).status, 204);
  assert.equal((await enviar(base, 'null')).status, 400, 'JSON que não é objeto nem lista');
  assert.equal((await enviar(base, [1, 'a', null, { type: 'csp-violation' }], 'application/reports+json')).status, 204);
  assert.equal((await enviar(base, { 'csp-report': { 'effective-directive': 'script-src\n[csp-report] falso' } })).status, 204);
  assert.equal((await enviar(base, { 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://a.com/\n[csp-report] falso', 'document-uri': 12 } })).status, 204);
  assert.equal(linhas.length, 2, 'só relatórios com diretiva válida viram linha: ' + linhas);
  for (const linha of linhas) {
    assert.ok(!/[\r\n]/.test(linha), 'nenhuma quebra de linha forjada no log: ' + linha);
    assert.equal(linha.split('[csp-report]').length, 2, 'uma linha não finge ser outra: ' + linha);
  }
  assert.equal((await enviar(base, RELATORIO_ANTIGO)).status, 204, 'a rota segue de pé');
});

test('limite de requisições por IP: passou do limite, 429', async () => {
  const { base, linhas } = await subir({ limitePorMinuto: 3 });
  const status = [];
  for (let i = 0; i < 5; i++) status.push((await enviar(base, RELATORIO_ANTIGO)).status);
  assert.deepEqual(status, [204, 204, 204, 429, 429]);
  assert.equal(linhas.length, 1, 'relatórios iguais viram uma linha só');
});

test('relatórios repetidos: uma linha por janela, com a contagem dos repetidos na próxima', async () => {
  let agora = 1_000_000;
  const { base, linhas } = await subir({ agora: () => agora, janelaRepetidosMs: 60_000 });
  for (let i = 0; i < 4; i++) await enviar(base, RELATORIO_ANTIGO);
  assert.equal(linhas.length, 1);
  agora += 61_000;
  await enviar(base, RELATORIO_ANTIGO);
  assert.equal(linhas.length, 2);
  assert.match(linhas[1], /\(\+3 iguais nos últimos minutos\)$/);
});

test('limite global de linhas por minuto: o excesso só é contado', async () => {
  let agora = 5_000_000 * 60_000;
  const { base, linhas } = await subir({ agora: () => agora, linhasPorMinuto: 2 });
  for (let i = 0; i < 5; i++) {
    await enviar(base, { 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://img' + i + '.exemplo.com/a.png', 'document-uri': 'https://www.casasopimenta.com.br/' } });
  }
  assert.equal(linhas.length, 2);
  agora += 60_000;
  await enviar(base, { 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://outro.exemplo.com/a.png', 'document-uri': 'https://www.casasopimenta.com.br/' } });
  assert.equal(linhas[2], '[csp-report] 3 relatórios não registrados (limite de 2 linhas por minuto)');
  assert.equal(linhas.length, 4);
});

test('limparUrl e resumirRelatorio: só o necessário', () => {
  assert.equal(limparUrl('https://user:senha@site.com:8443/a/b?x=1#y'), 'https://site.com:8443/a/b');
  assert.equal(limparUrl('data:image/png;base64,AAAA'), 'data:');
  assert.equal(limparUrl('blob:https://site.com/123'), 'blob:');
  assert.equal(limparUrl('eval'), 'eval');
  assert.equal(limparUrl('inline'), 'inline');
  assert.equal(limparUrl(42), '');
  assert.equal(limparUrl('https://a.com/' + 'x'.repeat(500)).length, 200);
  assert.equal(resumirRelatorio(null), null);
  assert.equal(resumirRelatorio({ type: 'intervention', body: {} }), null);
  assert.deepEqual(resumirRelatorio({ 'csp-report': { 'violated-directive': "img-src 'self'", 'blocked-uri': 'https://x.com/a.png?u=1' } }),
    { modo: '', diretiva: 'img-src', bloqueado: 'https://x.com/a.png', pagina: '(desconhecida)' });
});

test('server.js: rota registrada antes do CORS (o navegador manda de qualquer página)', () => {
  const fonte = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  const rota = fonte.indexOf("app.use('/api/csp-report', cspReportRoutes)");
  assert.ok(rota !== -1, 'rota /api/csp-report registrada');
  assert.ok(rota < fonte.indexOf('app.use(cors('), 'antes do CORS');
  assert.equal(typeof cspReportRoutes, 'function');
});

test('API no ar: POST /api/csp-report responde 204', async () => {
  const res = await fetch(API_BASE + '/api/csp-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/csp-report', Origin: 'https://casa-so-pimenta-git-teste.vercel.app' },
    body: JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://teste-automatizado.invalid/a.png', 'document-uri': 'https://teste-automatizado.invalid/', disposition: 'report' } })
  });
  assert.equal(res.status, 204, 'API indisponível em ' + API_BASE + ' ou rota ausente');
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});
