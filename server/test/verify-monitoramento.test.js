import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  configuracaoDoSentry, ambienteDoSentry, limparEvento, limparTexto, limparBreadcrumb,
  deveEnviarErroDoExpress, iniciarMonitoramento, monitoramentoLigado
} from '../src/services/monitoramento.js';

/* Monitoramento de erros (Sentry). Os testes de ponta a ponta usam o SDK de verdade num processo
   filho, apontado para um "Sentry falso" local (nada sai da máquina), e conferem o que chegaria lá. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(__dirname, '..');
const URL_MONITORAMENTO = pathToFileURL(path.join(SERVER_DIR, 'src/services/monitoramento.js')).href;

// dados pessoais e segredos que nunca podem aparecer no que vai para o Sentry
const PROIBIDOS = ['joao.silva@exemplo.com', '529.982.247-25', '52998224725', '98314-3902', '31983143902',
  'segredo-do-cookie', 'eyJhbGciOiJIUzI1NiJ9', 'Rua das Flores', '30190-922'];

/* ---------------- Sentry falso: recebe e guarda os envelopes ---------------- */

let ingest = null;
let envelopes = [];

before(async () => {
  ingest = http.createServer((req, res) => {
    const partes = [];
    req.on('data', (p) => partes.push(p));
    req.on('end', () => {
      let corpo = Buffer.concat(partes);
      if (req.headers['content-encoding'] === 'gzip') corpo = zlib.gunzipSync(corpo);
      envelopes.push({ url: req.url, texto: corpo.toString('utf-8') });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise((r) => ingest.listen(0, '127.0.0.1', r));
});

after(() => new Promise((r) => ingest.close(r)));

const dsn = () => 'http://chavepublicadeteste@127.0.0.1:' + ingest.address().port + '/1';

// eventos (itens "event") de todos os envelopes recebidos
function eventosRecebidos() {
  const eventos = [];
  for (const { texto } of envelopes) {
    const linhas = texto.split('\n').filter(Boolean);
    for (let i = 1; i < linhas.length; i++) {
      let cabecalho;
      try { cabecalho = JSON.parse(linhas[i]); } catch { continue; }
      if (cabecalho && cabecalho.type === 'event') eventos.push(JSON.parse(linhas[i + 1]));
    }
  }
  return eventos;
}

function rodarFilho(codigo, env, tempoMs = 20000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--input-type=module', '-e', codigo], {
      cwd: SERVER_DIR,
      env: { ...process.env, SENTRY_DSN: '', SENTRY_ENVIRONMENT: '', SENTRY_RELEASE: '', ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let saida = '';
    proc.stdout.on('data', (d) => (saida += d));
    proc.stderr.on('data', (d) => (saida += d));
    const relogio = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('filho não terminou: ' + saida)); }, tempoMs);
    proc.on('exit', (codigoSaida) => { clearTimeout(relogio); resolve({ codigo: codigoSaida, saida }); });
  });
}

/* ---------------- configuração ---------------- */

test('SENTRY_DSN vazia ou ausente: desligado', () => {
  assert.equal(configuracaoDoSentry({}), null);
  assert.equal(configuracaoDoSentry({ SENTRY_DSN: '' }), null);
  assert.equal(configuracaoDoSentry({ SENTRY_DSN: '   ' }), null);
});

test('ambiente: SENTRY_ENVIRONMENT manda; sem ela, deduz de NODE_ENV e do nome do serviço no Render', () => {
  assert.equal(ambienteDoSentry({ SENTRY_ENVIRONMENT: 'teste', NODE_ENV: 'production' }), 'teste');
  assert.equal(ambienteDoSentry({ NODE_ENV: 'development' }), 'desenvolvimento');
  assert.equal(ambienteDoSentry({}), 'desenvolvimento');
  assert.equal(ambienteDoSentry({ NODE_ENV: 'production', RENDER_SERVICE_NAME: 'casa-so-pimenta-api' }), 'producao');
  assert.equal(ambienteDoSentry({ NODE_ENV: 'production', RENDER_SERVICE_NAME: 'casa-so-pimenta-api-teste' }), 'teste');
  assert.equal(ambienteDoSentry({ NODE_ENV: 'production' }), 'producao');
});

test('versão: SENTRY_RELEASE ou o commit do deploy no Render (RENDER_GIT_COMMIT)', () => {
  assert.equal(configuracaoDoSentry({ SENTRY_DSN: 'https://a@b.ingest.sentry.io/1', RENDER_GIT_COMMIT: 'abc123' }).release, 'abc123');
  assert.equal(configuracaoDoSentry({ SENTRY_DSN: 'https://a@b.ingest.sentry.io/1', RENDER_GIT_COMMIT: 'abc123', SENTRY_RELEASE: 'v2' }).release, 'v2');
  assert.equal(configuracaoDoSentry({ SENTRY_DSN: 'https://a@b.ingest.sentry.io/1' }).release, undefined);
});

test('desligado: iniciarMonitoramento não liga nada', async () => {
  assert.equal(await iniciarMonitoramento({ SENTRY_DSN: '' }), false);
  assert.equal(monitoramentoLigado(), false);
});

test('desligado: o pacote @sentry/node nem é carregado (API igual a antes, sem memória extra)', async () => {
  const { codigo, saida } = await rodarFilho(`
    import { registerHooks } from 'node:module';
    const vistos = [];
    registerHooks({ resolve(especificador, contexto, proximo) { vistos.push(especificador); return proximo(especificador, contexto); } });
    const m = await import(${JSON.stringify(URL_MONITORAMENTO)});
    const ligado = await m.iniciarMonitoramento(process.env);
    console.log('RESULTADO ' + JSON.stringify({ ligado, sentry: vistos.filter((v) => v.includes('sentry')) }));
  `, {});
  assert.equal(codigo, 0, saida);
  const resultado = JSON.parse(saida.split('RESULTADO ')[1]);
  assert.deepEqual(resultado, { ligado: false, sentry: [] });
});

/* ---------------- limpeza dos eventos ---------------- */

test('limparTexto troca e-mail, CPF, telefone, CEP, cartão e tokens por marcadores', () => {
  const texto = limparTexto('Pedido de joao.silva@exemplo.com, CPF 529.982.247-25 ou 52998224725, tel (31) 98314-3902, ' +
    '+55 31 98314-3902, 31983143902, CEP 30190-922, cartão 4111111111111111, Bearer abc.def-ghi, eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.assinatura123');
  for (const proibido of PROIBIDOS) assert.ok(!texto.includes(proibido), proibido + ' ficou em: ' + texto);
  assert.ok(!texto.includes('4111111111111111'));
  assert.ok(!texto.includes('abc.def-ghi'));
  assert.match(texto, /\[email\]/);
  assert.match(texto, /\[cpf\]/);
  assert.match(texto, /\[telefone\]/);
  assert.match(texto, /\[cep\]/);
  // o que não é dado pessoal continua legível
  assert.equal(limparTexto('Pedido 123 com 2 itens: estoque insuficiente'), 'Pedido 123 com 2 itens: estoque insuficiente');
});

test('limparEvento: sem corpo, cookies, cabeçalhos sensíveis, query, usuário, variáveis locais nem logs do console', () => {
  const evento = {
    message: 'Falha para joao.silva@exemplo.com',
    user: { id: 7, email: 'joao.silva@exemplo.com', ip_address: '200.1.2.3' },
    request: {
      method: 'POST',
      url: 'https://api.exemplo.com/api/orders?email=joao.silva@exemplo.com&cpf=52998224725',
      query_string: 'email=joao.silva@exemplo.com',
      data: { customer_email: 'joao.silva@exemplo.com', cpf: '529.982.247-25', address: 'Rua das Flores, 10' },
      cookies: { token: 'segredo-do-cookie' },
      headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.assinatura123', Cookie: 'token=segredo-do-cookie', 'user-agent': 'UptimeRobot/2.0', 'x-forwarded-for': '200.1.2.3', referer: 'https://www.casasopimenta.com.br/checkout?email=joao.silva@exemplo.com' },
      env: { REMOTE_ADDR: '200.1.2.3' }
    },
    exception: { values: [{ type: 'Error', value: 'CPF 529.982.247-25 inválido', stacktrace: { frames: [{ filename: 'app.js', function: 'criar', vars: { cpf: '52998224725' } }] } }] },
    breadcrumbs: [
      { category: 'console', message: 'Request body: {"cpf":"52998224725"}' },
      { category: 'fetch', data: { url: 'https://api.mercadopago.com/v1/payments/search?external_reference=1&payer.email=joao.silva@exemplo.com', 'http.query': 'payer.email=joao.silva@exemplo.com', method: 'GET' } },
      { category: 'http', message: 'tel 31983143902', data: { telefone: '31983143902' } }
    ],
    extra: { corpo: { email: 'joao.silva@exemplo.com' }, observacao: 'cliente (31) 98314-3902' },
    contexts: { pedido: { cep: '30190-922', id: 15 }, runtime: { name: 'node', version: 'v22.23.5' } },
    tags: { rota: 'POST /api/orders', cliente: 'joao.silva@exemplo.com' }
  };
  const limpo = limparEvento(structuredClone(evento));
  const json = JSON.stringify(limpo);
  for (const proibido of PROIBIDOS) assert.ok(!json.includes(proibido), proibido + ' ficou no evento: ' + json);
  assert.ok(!json.includes('200.1.2.3'), 'IP do cliente');
  assert.equal(limpo.user, undefined);
  assert.deepEqual(limpo.request, { method: 'POST', url: 'https://api.exemplo.com/api/orders', headers: { 'user-agent': 'UptimeRobot/2.0' } });
  assert.equal(limpo.exception.values[0].stacktrace.frames[0].vars, undefined);
  assert.equal(limpo.exception.values[0].stacktrace.frames[0].function, 'criar', 'stack trace continua útil');
  assert.equal(limpo.breadcrumbs.length, 2, 'log do console não vai');
  assert.equal(limpo.breadcrumbs[0].data.url, 'https://api.mercadopago.com/v1/payments/search');
  assert.equal(limpo.breadcrumbs[0].data['http.query'], undefined);
  assert.equal(limpo.contexts.runtime.version, 'v22.23.5');
  assert.equal(limpo.contexts.pedido.id, 15);
  assert.equal(limpo.tags.rota, 'POST /api/orders');
});

test('limparBreadcrumb descarta logs do console', () => {
  assert.equal(limparBreadcrumb({ category: 'console', message: 'qualquer coisa' }), null);
  assert.deepEqual(limparBreadcrumb({ category: 'navigation', message: 'ok' }), { category: 'navigation', message: 'ok' });
});

test('handler do Express: só 5xx viram alerta (nada de 4xx nem origem recusada pelo CORS)', () => {
  assert.equal(deveEnviarErroDoExpress(new Error('falhou')), true);
  assert.equal(deveEnviarErroDoExpress(Object.assign(new Error('x'), { status: 502 })), true);
  assert.equal(deveEnviarErroDoExpress(Object.assign(new Error('JSON inválido'), { status: 400 })), false);
  assert.equal(deveEnviarErroDoExpress(Object.assign(new Error('grande demais'), { statusCode: 413 })), false);
  assert.equal(deveEnviarErroDoExpress(Object.assign(new Error('não achou'), { status: 404 })), false);
  assert.equal(deveEnviarErroDoExpress(new Error('Origem não permitida pelo CORS.')), false);
  assert.equal(deveEnviarErroDoExpress(null), false);
});

/* ---------------- ponta a ponta com o SDK de verdade ---------------- */

const APP_DE_TESTE = `
  import express from 'express';
  import cookieParser from 'cookie-parser';
  const m = await import(${JSON.stringify(URL_MONITORAMENTO)});
  const ligado = await m.iniciarMonitoramento(process.env);
  if (!ligado) { console.error('não ligou'); process.exit(2); }

  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.post('/api/orders/:id', (req) => {
    console.log('Request body:', JSON.stringify(req.body));
    throw new Error('falha ao gravar o pedido de ' + req.body.customer_email + ' (CPF ' + req.body.cpf + ')');
  });
  app.get('/cliente', () => { throw Object.assign(new Error('pedido não encontrado'), { status: 404 }); });
  app.get('/cors', () => { throw new Error('Origem não permitida pelo CORS.'); });
  app.get('/assincrono', async () => { throw new Error('consulta ao banco falhou'); });
  app.use((err, req, res, next) => {
    m.capturarErroDoExpress(err, req);
    res.status(err.status || 500).json({ message: 'Erro interno do servidor.' });
  });
  const servidor = app.listen(0);
  await new Promise((r) => servidor.once('listening', r));
  const base = 'http://127.0.0.1:' + servidor.address().port;

  // requisição de fora (fetch) com query: vira breadcrumb, sem a query
  await fetch(process.env.URL_EXTERNA + '?cpf=52998224725&email=joao.silva@exemplo.com').catch(() => {});

  const r1 = await fetch(base + '/api/orders/15?email=joao.silva@exemplo.com', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.assinatura123',
      Cookie: 'token=segredo-do-cookie',
      'X-Forwarded-For': '200.1.2.3',
      'User-Agent': 'teste-monitoramento'
    },
    body: JSON.stringify({ customer_email: 'joao.silva@exemplo.com', cpf: '529.982.247-25', customer_phone: '(31) 98314-3902', address: 'Rua das Flores, 10', cep: '30190-922' })
  });
  const r2 = await fetch(base + '/cliente');
  const r3 = await fetch(base + '/cors');
  const r4 = await fetch(base + '/assincrono');
  await m.esvaziarMonitoramento(5000);
  console.log('STATUS ' + [r1.status, r2.status, r3.status, r4.status].join(','));
  servidor.close();
  process.exit(0);
`;

test('erro 5xx no Express chega ao Sentry com ambiente e versão, e SEM nenhum dado pessoal', async () => {
  envelopes = [];
  const { codigo, saida } = await rodarFilho(APP_DE_TESTE, {
    SENTRY_DSN: dsn(), SENTRY_ENVIRONMENT: 'teste', SENTRY_RELEASE: 'commit-de-teste-123',
    URL_EXTERNA: 'http://127.0.0.1:' + ingest.address().port + '/externo'
  });
  assert.equal(codigo, 0, saida);
  assert.match(saida, /STATUS 500,404,500,500/);
  assert.match(saida, /Monitoramento de erros \(Sentry\) ligado\. Ambiente: teste, versão commit-de-te\./);

  const eventos = eventosRecebidos();
  const mensagens = eventos.map((e) => e.exception.values[0].value).sort();
  assert.deepEqual(mensagens, ['consulta ao banco falhou', 'falha ao gravar o pedido de [email] (CPF [cpf])'],
    'só os dois 5xx de verdade (404 e CORS ficam de fora)');

  const pedido = eventos.find((e) => e.exception.values[0].value.startsWith('falha ao gravar'));
  assert.equal(pedido.environment, 'teste');
  assert.equal(pedido.release, 'commit-de-teste-123');
  assert.equal(pedido.tags.rota, 'POST /api/orders/15');
  assert.equal(pedido.exception.values[0].mechanism.handled, false);
  assert.ok(pedido.exception.values[0].stacktrace.frames.length > 0, 'stack trace presente');
  assert.equal(pedido.request.method, 'POST');
  assert.match(pedido.request.url, /\/api\/orders\/15$/);
  assert.deepEqual(Object.keys(pedido.request).sort(), ['headers', 'method', 'url']);
  // o SDK já não coleta cabeçalhos (dataCollection) e o beforeSend só deixaria passar os inofensivos
  const permitidos = ['accept', 'content-length', 'content-type', 'origin', 'user-agent'];
  for (const nome of Object.keys(pedido.request.headers || {})) assert.ok(permitidos.includes(nome.toLowerCase()), 'cabeçalho ' + nome);
  assert.equal(pedido.user, undefined);
  assert.ok(!(pedido.breadcrumbs || []).some((b) => b.category === 'console'), 'nenhum log do console');
  const externo = (pedido.breadcrumbs || []).find((b) => String(b.data && b.data.url).includes('/externo'));
  assert.ok(externo, 'breadcrumb da chamada externa: ' + JSON.stringify(pedido.breadcrumbs));
  assert.ok(!externo.data.url.includes('?'), 'sem query string');

  // varredura no envelope inteiro, como chegaria ao Sentry
  const tudo = envelopes.map((e) => e.texto).join('\n');
  for (const proibido of [...PROIBIDOS, '200.1.2.3', 'Bearer', 'token=']) {
    assert.ok(!tudo.includes(proibido), '"' + proibido + '" foi para o Sentry');
  }
  // nomes de cabeçalho/campo sensíveis como chave JSON (a lista de pacotes tem "cookie-parser", por isso a aspa)
  assert.doesNotMatch(tudo, /"(authorization|cookies?|x-forwarded-for|query_string|ip_address)"\s*:/i);
});

test('exceção não tratada: vai para o Sentry e o processo encerra com erro, como antes', async () => {
  envelopes = [];
  const { codigo, saida } = await rodarFilho(`
    const m = await import(${JSON.stringify(URL_MONITORAMENTO)});
    await m.iniciarMonitoramento(process.env);
    setTimeout(() => { throw new Error('quebrou sem catch para joao.silva@exemplo.com'); }, 10);
    setTimeout(() => {}, 10000);
  `, { SENTRY_DSN: dsn(), SENTRY_ENVIRONMENT: 'producao' });
  assert.equal(codigo, 1, saida);
  const [evento] = eventosRecebidos();
  assert.ok(evento, 'evento enviado antes de encerrar: ' + saida);
  assert.equal(evento.exception.values[0].value, 'quebrou sem catch para [email]');
  assert.equal(evento.exception.values[0].mechanism.handled, false);
  assert.equal(evento.environment, 'producao');
});

test('promise rejeitada sem catch: vai para o Sentry e o processo encerra (mesmo comportamento do Node)', async () => {
  envelopes = [];
  const { codigo, saida } = await rodarFilho(`
    const m = await import(${JSON.stringify(URL_MONITORAMENTO)});
    await m.iniciarMonitoramento(process.env);
    Promise.reject(new Error('rejeitada sem catch'));
    setTimeout(() => {}, 10000);
  `, { SENTRY_DSN: dsn() });
  assert.equal(codigo, 1, saida);
  const [evento] = eventosRecebidos();
  assert.ok(evento, 'evento enviado antes de encerrar: ' + saida);
  assert.equal(evento.exception.values[0].value, 'rejeitada sem catch');
  assert.equal(evento.level, 'fatal');
});

test('DSN inválida não derruba a API: segue sem monitoramento', async () => {
  const { codigo, saida } = await rodarFilho(`
    const m = await import(${JSON.stringify(URL_MONITORAMENTO)});
    const ligado = await m.iniciarMonitoramento(process.env);
    console.log('LIGADO ' + ligado + ' ' + m.monitoramentoLigado());
    m.capturarErroDoExpress(new Error('x'), { method: 'GET', url: '/' });
    await m.esvaziarMonitoramento(500);
  `, { SENTRY_DSN: 'isto não é uma dsn' });
  assert.equal(codigo, 0, saida);
  assert.match(saida, /LIGADO (true true|false false)/);
});

/* ---------------- a API de verdade com o Sentry ligado ---------------- */

async function portaLivre() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const porta = s.address().port;
  await new Promise((r) => s.close(r));
  return porta;
}

test('server.js sobe com SENTRY_DSN preenchida e o /api/health responde (sem enviar evento nenhum)', async () => {
  envelopes = [];
  const porta = await portaLivre();
  const proc = spawn(process.execPath, ['src/server.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: String(porta), RUN_MIGRATIONS: 'false', COPIAR_CATALOGO_DE: '', SENTRY_DSN: dsn(), SENTRY_ENVIRONMENT: 'teste' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let saida = '';
  proc.stdout.on('data', (d) => (saida += d));
  proc.stderr.on('data', (d) => (saida += d));
  try {
    const inicio = Date.now();
    while (!saida.includes('Servidor rodando') && Date.now() - inicio < 15000 && proc.exitCode === null) {
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.match(saida, /Servidor rodando/, saida);
    assert.match(saida, /Monitoramento de erros \(Sentry\) ligado\. Ambiente: teste/);
    const res = await fetch('http://127.0.0.1:' + porta + '/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok', banco: 'ok' });
    assert.deepEqual(eventosRecebidos(), []);
  } finally {
    proc.kill('SIGTERM');
    await new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
  }
});
