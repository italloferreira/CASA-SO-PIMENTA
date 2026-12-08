/* =============================================
   MONITORAMENTO DE ERROS (Sentry) — só no servidor
   Liga só com SENTRY_DSN preenchida. Sem ela nada do Sentry é carregado (nem o pacote),
   e a API funciona exatamente como antes.
   O que vai para o Sentry: erros não tratados (exceção e promise rejeitada sem catch), erros 5xx
   que chegam ao handler de erro do Express e falha ao iniciar o banco no boot. Cada evento
   leva o ambiente (producao/teste) e a versão (commit do deploy no Render).
   O que NUNCA vai: corpo da requisição, cabeçalhos (Authorization, Cookie...), cookies, query
   string, usuário/IP, variáveis locais e logs do console. Tudo o que sobra (mensagens, extras,
   breadcrumbs) passa por limparEvento(), que troca e-mail, CPF, telefone, CEP e tokens por marcadores.
   ============================================= */

let Sentry = null;

// integrações padrão do SDK que ficam de fora (ou são trocadas por uma versão configurada abaixo)
const INTEGRACOES_REMOVIDAS = new Set([
  'Console', // breadcrumbs com tudo o que vai para o console (logs têm e-mail, corpo de pedido...)
  'LocalVariables', 'LocalVariablesAsync', // valores das variáveis locais no stack trace
  'ProcessSession', // sessões de "release health": tráfego extra sem utilidade numa API
  'Http', 'OnUnhandledRejection' // trocadas pelas versões configuradas em opcoesDoSentry()
]);

// cabeçalhos da requisição que podem ir para o evento (todo o resto é descartado)
const CABECALHOS_PERMITIDOS = new Set(['user-agent', 'content-type', 'content-length', 'accept', 'origin']);

// chaves de objetos (extra, contexts, breadcrumbs) cujo valor é sempre descartado
const CHAVE_SENSIVEL = /senha|password|passwd|token|secret|segredo|authorization|cookie|cpf|cnpj|e-?mail|telefone|phone|celular|whatsapp|endereco|address|^cep$|card|cartao|cvv/i;

const SUBSTITUICOES = [
  [/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}/g, '[token]'], // JWT
  [/\bBearer\s+[\w.~+/=-]+/gi, 'Bearer [token]'],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]'],
  [/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[cnpj]'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf]'],
  [/(\+?55[\s.-]?)?\(\d{2}\)\s?9?\d{4}[\s.-]?\d{4}\b/g, '[telefone]'],
  [/(\+?55[\s.-]?)?\b\d{2}[\s.-]9?\d{4}[\s.-]\d{4}\b/g, '[telefone]'],
  [/\b\d{5}-\d{3}\b/g, '[cep]'],
  // CPF, telefone, CNPJ ou cartão sem pontuação (sequências longas de dígitos)
  [/\b\d{10,19}\b/g, '[numero]']
];

export function limparTexto(texto) {
  if (typeof texto !== 'string' || !texto) return texto;
  let limpo = texto;
  for (const [padrao, marcador] of SUBSTITUICOES) limpo = limpo.replace(padrao, marcador);
  return limpo;
}

function semQuery(url) {
  if (typeof url !== 'string') return url;
  const corte = url.search(/[?#]/);
  return corte === -1 ? url : url.slice(0, corte);
}

// percorre objetos e listas (até uma profundidade segura) limpando textos e chaves sensíveis
export function limparValor(valor, profundidade = 0) {
  if (typeof valor === 'string') return limparTexto(valor);
  if (valor === null || typeof valor !== 'object') return valor;
  if (profundidade > 8) return '[omitido]';
  if (Array.isArray(valor)) return valor.map((item) => limparValor(item, profundidade + 1));
  const limpo = {};
  for (const [chave, item] of Object.entries(valor)) {
    limpo[chave] = CHAVE_SENSIVEL.test(chave) ? '[removido]' : limparValor(item, profundidade + 1);
  }
  return limpo;
}

export function limparBreadcrumb(breadcrumb) {
  if (!breadcrumb) return breadcrumb;
  if (breadcrumb.category === 'console') return null;
  const limpo = { ...breadcrumb };
  if (limpo.message) limpo.message = limparTexto(limpo.message);
  if (limpo.data) {
    const dados = { ...limpo.data };
    delete dados['http.query'];
    delete dados['http.fragment'];
    if (typeof dados.url === 'string') dados.url = semQuery(dados.url);
    limpo.data = limparValor(dados);
  }
  return limpo;
}

function limparRequisicao(requisicao) {
  const cabecalhos = {};
  for (const [nome, valor] of Object.entries(requisicao.headers || {})) {
    if (CABECALHOS_PERMITIDOS.has(nome.toLowerCase())) cabecalhos[nome] = limparTexto(String(valor));
  }
  // sem data (corpo), cookies, query_string, env: só método, endereço sem query e cabeçalhos inofensivos
  return { method: requisicao.method, url: limparTexto(semQuery(requisicao.url)), headers: cabecalhos };
}

// beforeSend: última barreira antes de qualquer evento sair do servidor
export function limparEvento(evento) {
  if (!evento || typeof evento !== 'object') return evento;
  delete evento.user;
  if (evento.request) evento.request = limparRequisicao(evento.request);
  if (evento.message) evento.message = limparTexto(evento.message);
  if (evento.logentry) evento.logentry = limparValor(evento.logentry);
  if (evento.transaction) evento.transaction = limparTexto(semQuery(evento.transaction));
  for (const excecao of (evento.exception && evento.exception.values) || []) {
    if (excecao.value) excecao.value = limparTexto(excecao.value);
    // stack trace fica (arquivos, funções e linhas do código), mas sem variáveis locais
    for (const quadro of (excecao.stacktrace && excecao.stacktrace.frames) || []) delete quadro.vars;
  }
  if (Array.isArray(evento.breadcrumbs)) evento.breadcrumbs = evento.breadcrumbs.map(limparBreadcrumb).filter(Boolean);
  for (const campo of ['extra', 'contexts', 'tags']) {
    if (evento[campo]) evento[campo] = limparValor(evento[campo]);
  }
  return evento;
}

// ambiente do evento: SENTRY_ENVIRONMENT, se preenchida; senão deduz (a API de teste no Render
// também roda com NODE_ENV=production, então o nome do serviço decide entre producao e teste)
export function ambienteDoSentry(env = process.env) {
  const explicito = String(env.SENTRY_ENVIRONMENT || '').trim();
  if (explicito) return explicito;
  if (env.NODE_ENV !== 'production') return 'desenvolvimento';
  return /teste|test|staging/i.test(env.RENDER_SERVICE_NAME || '') ? 'teste' : 'producao';
}

// null = desligado (SENTRY_DSN vazia ou ausente)
export function configuracaoDoSentry(env = process.env) {
  const dsn = String(env.SENTRY_DSN || '').trim();
  if (!dsn) return null;
  return {
    dsn,
    environment: ambienteDoSentry(env),
    release: String(env.SENTRY_RELEASE || env.RENDER_GIT_COMMIT || '').trim() || undefined
  };
}

function opcoesDoSentry(modulo, conf) {
  return {
    dsn: conf.dsn,
    environment: conf.environment,
    release: conf.release,
    // só erros: sem rastreamento de desempenho, sem perfis, sem logs
    tracesSampleRate: undefined,
    enableLogs: false,
    // sem ganchos de carregamento de módulos (instrumentação automática não é usada)
    registerEsmLoaderHooks: false,
    includeLocalVariables: false,
    maxBreadcrumbs: 30,
    // todas as categorias de dados pessoais desligadas, uma por uma (o que ficar de fora volta ao padrão do SDK)
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      queryParams: false,
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      stackFrameVariables: false,
      frameContextLines: 5
    },
    integrations: (padrao) => padrao
      .filter((integracao) => !INTEGRACOES_REMOVIDAS.has(integracao.name))
      .concat([
        // isola cada requisição (método e rota no evento), sem guardar o corpo e sem sessões
        modulo.httpIntegration({ maxIncomingRequestBodySize: 'none', trackIncomingRequestsAsSessions: false }),
        // promise rejeitada sem catch: registra e encerra o processo, como o Node já faz sem o Sentry
        modulo.onUnhandledRejectionIntegration({ mode: 'strict' })
      ]),
    beforeBreadcrumb: limparBreadcrumb,
    beforeSend: limparEvento
  };
}

// chamado no início do server.js. Nunca derruba o boot: se o Sentry falhar, a API sobe sem ele.
export async function iniciarMonitoramento(env = process.env) {
  const conf = configuracaoDoSentry(env);
  if (!conf) return false;
  try {
    const modulo = await import('@sentry/node');
    modulo.init(opcoesDoSentry(modulo, conf));
    Sentry = modulo;
    console.log('Monitoramento de erros (Sentry) ligado. Ambiente: ' + conf.environment + (conf.release ? ', versão ' + conf.release.slice(0, 12) : '') + '.');
    return true;
  } catch (err) {
    console.error('Monitoramento de erros (Sentry) não iniciou; a API segue sem ele:', err.message);
    return false;
  }
}

export function monitoramentoLigado() {
  return Sentry !== null;
}

// erros do handler do Express que valem um alerta: 5xx (ou sem status), menos origem recusada pelo
// CORS (vem de qualquer site/robô e não é defeito da API) e erros de cliente (JSON inválido = 400, etc.)
export function deveEnviarErroDoExpress(err) {
  if (!err) return false;
  const status = Number(err.status || err.statusCode) || 500;
  if (status < 500) return false;
  if (err.message === 'Origem não permitida pelo CORS.') return false;
  return true;
}

export function capturarErroDoExpress(err, req) {
  if (!Sentry || !deveEnviarErroDoExpress(err)) return;
  try {
    Sentry.withScope((escopo) => {
      if (req) escopo.setTag('rota', req.method + ' ' + semQuery(req.originalUrl || req.url || ''));
      Sentry.captureException(err, { mechanism: { type: 'express.errorHandler', handled: false } });
    });
  } catch (falha) {
    console.error('Falha ao enviar erro ao Sentry:', falha.message);
  }
}

export function capturarErro(err, tags = {}) {
  if (!Sentry) return;
  try {
    Sentry.withScope((escopo) => {
      for (const [nome, valor] of Object.entries(tags)) escopo.setTag(nome, valor);
      Sentry.captureException(err);
    });
  } catch (falha) {
    console.error('Falha ao enviar erro ao Sentry:', falha.message);
  }
}

// espera o envio dos eventos pendentes (antes de encerrar o processo de propósito)
export async function esvaziarMonitoramento(tempoMs = 2000) {
  if (!Sentry) return;
  try {
    await Sentry.flush(tempoMs);
  } catch {
    // sem rede para o Sentry: encerra assim mesmo
  }
}
