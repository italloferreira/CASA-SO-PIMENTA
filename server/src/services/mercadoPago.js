import { MercadoPagoConfig, Payment, MercadoPagoError } from 'mercadopago';
import crypto from 'crypto';

/* =============================================
   MERCADO PAGO — único ponto de contato com a API
   Cartão: API de pagamentos (SDK oficial). Pix: API de Orders (/v1/orders).
   O controller de pagamentos só fala com o Mercado Pago por aqui (mercadoPago()), então os
   testes trocam a implementação inteira por uma simulada com usarMercadoPagoSimulado().
   Em produção a troca é recusada: lá só existe a implementação real.
   ============================================= */

const MP_API = 'https://api.mercadopago.com/v1';

// tempo máximo de cada chamada à API de Orders (os pagamentos usam OPCOES_SDK, abaixo).
// Com limite, nenhuma chamada passa do tempo da trava de pagamento do pedido.
const TIMEOUT_ORDERS_MS = 15000;

/* Tempo e retentativas das chamadas do SDK (cartão). Sem isso, o SDK 3.6 espera até 60 s por
   tentativa e faz até 4 tentativas (quase 4 minutos), bem mais que a trava de pagamento do pedido
   (TRAVA_SEGUNDOS = 120 s no paymentController): uma segunda requisição pegaria a trava com a primeira
   ainda no ar. Fica o mesmo orçamento do SDK 3.1: 10 s por tentativa, 2 tentativas, 2 s entre elas
   (uns 22 s no pior caso; um 429 com Retry-After maior também espera só 2 s). Na retentativa o SDK
   reenvia a MESMA chave de idempotência (os cabeçalhos são montados uma vez só). */
const OPCOES_SDK = Object.freeze({ timeout: 10000, maxRetries: 1, initialDelay: 2000, maxDelay: 2000 });

export function getAccessToken() {
  return process.env.NODE_ENV === 'production'
    ? process.env.MP_ACCESS_TOKEN
    : process.env.MP_ACCESS_TOKEN_TEST;
}

// cliente novo a cada chamada: o SDK grava as requestOptions de uma chamada na configuração do cliente
function clientePagamentos() {
  return new Payment(new MercadoPagoConfig({ accessToken: getAccessToken(), options: { ...OPCOES_SDK } }));
}

/* Chamada à API de Orders. Resposta 2xx devolve o JSON; resposta de erro vira exceção com
   err.status (HTTP) e err.data (corpo). Sem resposta (rede, tempo esgotado) ou resposta 2xx
   ilegível, a exceção sai SEM status: não dá para saber se o Mercado Pago executou o pedido. */
async function chamarOrders(caminho, { method = 'GET', body, idempotencyKey } = {}) {
  const headers = { 'Authorization': `Bearer ${getAccessToken()}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-Idempotency-Key'] = idempotencyKey || crypto.randomUUID();

  const res = await fetch(MP_API + caminho, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_ORDERS_MS)
  });
  const texto = await res.text();
  let data = null;
  try {
    data = texto ? JSON.parse(texto) : {};
  } catch {
    data = null;
  }

  if (!res.ok) {
    console.error('MP API error:', texto && texto.length < 4000 ? texto : res.status);
    if (body !== undefined) console.error('Request body:', JSON.stringify(body, null, 2));
    const msg = (data && (data.errors?.[0]?.message || data.message)) || 'Erro na API do Mercado Pago';
    const err = new Error(msg);
    err.status = res.status;
    err.data = data || {};
    throw err;
  }
  if (data === null) {
    throw new Error('Resposta ilegível da API do Mercado Pago (' + caminho + ').');
  }
  return data;
}

// implementação real (produção e desenvolvimento)
const real = {
  // cartão: POST /v1/payments. O SDK reenvia a MESMA chave de idempotência nas próprias retentativas.
  criarPagamentoCartao({ body, idempotencyKey }) {
    return clientePagamentos().create({ body, requestOptions: { idempotencyKey } });
  },
  buscarPagamento(id) {
    return clientePagamentos().get({ id });
  },
  // pagamentos do pedido (external_reference), mais recentes primeiro
  async pesquisarPagamentos(externalReference) {
    const r = await clientePagamentos().search({
      options: { external_reference: String(externalReference), sort: 'date_created', criteria: 'desc' }
    });
    return Array.isArray(r && r.results) ? r.results : [];
  },
  // Pix: POST /v1/orders
  criarOrdemPix({ body, idempotencyKey }) {
    return chamarOrders('/orders', { method: 'POST', body, idempotencyKey });
  },
  buscarOrdem(id) {
    return chamarOrders('/orders/' + encodeURIComponent(id));
  },
  cancelarOrdem(id) {
    return chamarOrders('/orders/' + encodeURIComponent(id) + '/cancel', {
      method: 'POST',
      idempotencyKey: chaveIdempotencia('cancelar-pix', id, '')
    });
  }
};

const OPERACOES = Object.keys(real);

let atual = real;

export function mercadoPago() {
  return atual;
}

/* Só para testes: troca o Mercado Pago por uma simulação. Operação que a simulação não
   implementa lança erro (nunca cai na API real). Sem argumento, volta à implementação real. */
export function usarMercadoPagoSimulado(simulado) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Mercado Pago simulado não pode ser usado em produção.');
  }
  if (!simulado) {
    atual = real;
    return;
  }
  const trocado = {};
  for (const nome of OPERACOES) {
    trocado[nome] = typeof simulado[nome] === 'function'
      ? simulado[nome].bind(simulado)
      : () => Promise.reject(new Error('Mercado Pago simulado: ' + nome + ' não implementado.'));
  }
  atual = trocado;
}

/* Chave de idempotência estável: a mesma tentativa sempre gera a mesma chave.
   Cartão: pedido + token do cartão (o token é de uso único, então cada tentativa real do cliente
   tem a sua chave e um reenvio da MESMA tentativa devolve o mesmo pagamento em vez de cobrar de novo).
   Formato de UUID (versão 5, variante RFC 4122), aceito em qualquer validação do X-Idempotency-Key.
   O token não fica guardado em lugar nenhum: só o hash entra na chave. */
export function chaveIdempotencia(tipo, id, parte) {
  const h = crypto.createHash('sha256').update(String(tipo) + ':' + String(id) + ':' + String(parte)).digest('hex');
  const variante = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-5' + h.slice(13, 16) + '-' + variante + h.slice(17, 20) + '-' + h.slice(20, 32);
}

/* true quando a chamada falhou SEM uma resposta definitiva do Mercado Pago: tempo esgotado ou
   rede (no SDK 3.6, MPConnectionError com status 0), resposta ilegível, erro 5xx, 408, 409 ou 423
   (outra requisição com a mesma chave em andamento) e 424 (falha interna do Mercado Pago).
   Nesses casos o pagamento pode ter sido criado. Erro 4xx com corpo é recusa: nada foi cobrado. */
const STATUS_SEM_RESPOSTA_DEFINITIVA = [408, 409, 423, 424];

export function erroSemRespostaDefinitiva(err) {
  const status = Number(err && err.status);
  if (!Number.isInteger(status) || status <= 0) return true;
  if (status >= 500) return true;
  return STATUS_SEM_RESPOSTA_DEFINITIVA.includes(status);
}

/* ---------------- erros do Mercado Pago em um formato só ----------------
   O mesmo erro chega em dois formatos:
   - SDK até a 3.2 (e simulações antigas): o corpo da resposta, com message, error (código, ex.:
     "bad_request"), status e cause (lista de { code, description });
   - SDK 3.3 em diante: MercadoPagoError (MPBadRequestError, MPConnectionError...), com message,
     status (0 sem resposta), causes no lugar de cause, e error igual à mensagem. Sem "message" no
     corpo, a mensagem vira o corpo inteiro em JSON (ou "HTTP <status>"), que não é texto para o cliente.
   Erros da API de Orders (chamarOrders) trazem data (o corpo da resposta).
   detalheErroMP devolve { status, codigo, descricao, mensagem, causa } igual nos dois formatos. */

function texto(v) {
  return typeof v === 'string' ? v.trim() : '';
}

// mensagem do erro, sem o JSON/"HTTP <status>" que o SDK 3.3+ usa quando o corpo não tem "message"
function mensagemDoErro(err) {
  const m = texto(err && err.message);
  if (!m || !(err instanceof MercadoPagoError)) return m;
  if (/^HTTP \d+$/.test(m)) return '';
  if (m.charAt(0) === '{') {
    try {
      const corpo = JSON.parse(m);
      return corpo && typeof corpo === 'object' ? texto(corpo.message) : m;
    } catch {
      return m;
    }
  }
  return m;
}

export function detalheErroMP(err) {
  const e = err || {};
  const sdkNovo = e instanceof MercadoPagoError;
  let causas = [];
  if (Array.isArray(e.causes) && e.causes.length > 0) causas = e.causes;
  else if (Array.isArray(e.cause)) causas = e.cause;
  const causa = causas[0] && typeof causas[0] === 'object' ? causas[0] : null;
  const status = Number(e.status);
  return {
    status: Number.isInteger(status) && status > 0 ? status : null,
    // no SDK novo "error" é a própria mensagem: o código só vem da causa
    codigo: (causa && causa.code !== undefined && causa.code !== null ? String(causa.code) : '') ||
      (sdkNovo ? '' : texto(e.error)),
    descricao: causa ? texto(causa.description) : '',
    mensagem: mensagemDoErro(e),
    causa
  };
}
