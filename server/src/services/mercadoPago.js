import { MercadoPagoConfig, Payment } from 'mercadopago';
import crypto from 'crypto';

/* =============================================
   MERCADO PAGO — único ponto de contato com a API
   Cartão: API de pagamentos (SDK oficial). Pix: API de Orders (/v1/orders).
   O controller de pagamentos só fala com o Mercado Pago por aqui (mercadoPago()), então os
   testes trocam a implementação inteira por uma simulada com usarMercadoPagoSimulado().
   Em produção a troca é recusada: lá só existe a implementação real.
   ============================================= */

const MP_API = 'https://api.mercadopago.com/v1';

// tempo máximo de cada chamada à API de Orders (o SDK usa 10 s por tentativa nos pagamentos).
// Com limite, nenhuma chamada passa do tempo da trava de pagamento do pedido.
const TIMEOUT_ORDERS_MS = 15000;

export function getAccessToken() {
  return process.env.NODE_ENV === 'production'
    ? process.env.MP_ACCESS_TOKEN
    : process.env.MP_ACCESS_TOKEN_TEST;
}

function clientePagamentos() {
  return new Payment(new MercadoPagoConfig({ accessToken: getAccessToken() }));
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

/* true quando a chamada falhou SEM uma resposta definitiva do Mercado Pago: tempo esgotado,
   rede, resposta ilegível, erro 5xx, 408 ou 409 (outra requisição com a mesma chave em andamento).
   Nesses casos o pagamento pode ter sido criado. Erro 4xx com corpo é recusa: nada foi cobrado. */
export function erroSemRespostaDefinitiva(err) {
  const status = Number(err && err.status);
  if (!Number.isInteger(status) || status <= 0) return true;
  if (status >= 500) return true;
  return status === 408 || status === 409;
}
