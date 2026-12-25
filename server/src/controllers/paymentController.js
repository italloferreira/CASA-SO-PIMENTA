import { WebhookSignatureValidator, InvalidWebhookSignatureError } from 'mercadopago';
import { acessoAoPedido } from '../utils/acessoPedido.js';
import { avisarPagamentoConfirmado } from '../services/avisosPedido.js';
import { pool } from '../database/connection.js';
import crypto from 'crypto';
import { calcularValorPagamento, buscarDescontoPixPercent } from '../utils/valorPagamento.js';
import { formasDoCupom, identificarCliente, clienteJaUsouCupom, VALIDACAO_CUPOM_JA_USADO } from '../utils/cupom.js';
import { mercadoPago, chaveIdempotencia, erroSemRespostaDefinitiva, detalheErroMP } from '../services/mercadoPago.js';
import { aoCancelarPedido, motivoCancelamentoMercadoPago } from '../services/cancelamentoPedido.js';

export function getPublicKey() {
  return process.env.NODE_ENV === 'production'
    ? process.env.MP_PUBLIC_KEY
    : process.env.MP_PUBLIC_KEY_TEST;
}

/* =============================================
   TRAVAS CONTRA COBRANÇA DUPLICADA
   1. Pedido já pago (ou com pagamento em conferência), cancelado, com cartão em análise ou com
      Pix válido esperando pagamento: recusado ANTES de chamar o Mercado Pago (409).
   2. Trava atômica por pedido (orders.payment_lock_*): só uma requisição de pagamento por vez
      chega ao Mercado Pago. Liberada no fim de toda requisição (com erro ou não) e, se o
      processo cair no meio, expira sozinha em TRAVA_SEGUNDOS.
   3. Cartão: chave de idempotência = pedido + token do cartão. Tentativa que ficou sem resposta
      definitiva (tempo esgotado, rede, erro 5xx) deixa orders.payment_attempt_key marcada; antes
      de qualquer nova cobrança do pedido o Mercado Pago é consultado.
   4. Pix: um QR Code por pedido. Pix pendente, válido e do mesmo valor é devolvido de novo; para
      criar outro, o anterior é cancelado no Mercado Pago primeiro.
   5. Webhook: pagamento aprovado é sempre registrado, mas só vira "pago" se o valor conferir com
      orders.total; senão fica em conferência para o admin (orders.payment_review).
   ============================================= */

const TRAVA_SEGUNDOS = 120;

/* Validade do Pix: 1 hora, enviada ao Mercado Pago em transactions.payments[].expiration_time
   (duração ISO 8601; a API aceita de 30 minutos a 30 dias e, sem o campo, usa 24 horas).
   Curta o bastante para não deixar QR Code antigo valendo por um dia, com folga sobre o mínimo
   da API e tempo para o cliente abrir o app do banco. */
const PIX_VALIDADE = 'PT1H';
const PIX_VALIDADE_MINUTOS = 60;
// QR Code com menos que isso de validade não é devolvido de novo: o cliente recebe um novo
const PIX_MARGEM_REUSO_MS = 5 * 60 * 1000;
// pedido de antes das colunas pix_*: o Pix dele usava a validade padrão do Mercado Pago (24 h)
const PIX_LEGADO_VALIDADE_MS = 24 * 60 * 60 * 1000;

// diferença tolerada entre o valor pago e orders.total (R$ 0,01)
const TOLERANCIA_CENTAVOS = 1;

const STATUS_MP_APROVADO = ['approved', 'processed'];
// cartão que ainda pode virar cobrança: não deixa cobrar de novo até o resultado sair
const STATUS_MP_EM_ANALISE = ['in_process', 'pending', 'authorized'];
const STATUS_MP_ENCERRADO = ['cancelled', 'canceled', 'expired', 'failed', 'rejected', 'refunded'];
// pedido que já recebeu o dinheiro
const STATUS_PAGAMENTO_RECEBIDO = ['paid', 'chargeback'];

const MSG_SEM_RESPOSTA_CARTAO = 'Não conseguimos confirmar o pagamento com o Mercado Pago. Tente de novo em instantes: se a cobrança tiver passado, o pedido aparece como pago e nada é cobrado de novo.';
const MSG_SEM_RESPOSTA_PIX = 'Não conseguimos gerar o Pix agora. Tente de novo em instantes.';

// respostas das travas (todas antes do Mercado Pago)
export const RECUSAS = {
  jaPago: {
    status: 409, error_code: 'order_already_paid',
    message: 'O pagamento deste pedido já foi confirmado. Não é preciso pagar de novo.'
  },
  emAnalise: {
    status: 409, error_code: 'payment_in_review',
    message: 'O pagamento com cartão deste pedido está em análise pelo Mercado Pago. Você recebe a resposta por e-mail assim que sair; não é preciso pagar de novo.'
  },
  emConferencia: {
    status: 409, error_code: 'payment_in_review',
    message: 'Já recebemos um pagamento para este pedido e ele está em conferência pela loja. Não é preciso pagar de novo; se tiver dúvidas, fale com a gente.'
  },
  processando: {
    status: 409, error_code: 'payment_in_progress',
    message: 'Já estamos processando um pagamento deste pedido. Aguarde alguns segundos antes de tentar de novo.'
  },
  pixPendente: {
    status: 409, error_code: 'pix_pending',
    message: 'Este pedido tem um Pix aguardando pagamento. Pague pelo QR Code ou espere ele vencer para usar outra forma de pagamento.'
  },
  pixSemTroca: {
    status: 409, error_code: 'pix_pending',
    message: 'Este pedido tem um Pix ainda válido que não conseguimos cancelar agora. Tente de novo em alguns minutos.'
  },
  cancelado: {
    status: 409, error_code: 'order_cancelled',
    message: 'Este pedido foi cancelado e não pode mais ser pago. Faça um novo pedido.'
  },
  semConfirmacao: {
    status: 503, error_code: 'payment_check_unavailable',
    message: 'Não conseguimos confirmar com o Mercado Pago se a tentativa anterior foi cobrada. Nada foi cobrado agora: aguarde alguns minutos e tente de novo.'
  }
};

// cupom do pedido, só o que decide onde ele vale. Sem cupom no pedido, null.
async function buscarCupomDoPedido(order) {
  if (!order.coupon_id && !order.coupon_code) return null;
  const result = order.coupon_id
    ? await pool.query('SELECT id, code, allowed_payment_methods FROM coupons WHERE id = $1', [order.coupon_id])
    : await pool.query('SELECT id, code, allowed_payment_methods FROM coupons WHERE code = $1', [String(order.coupon_code).toUpperCase()]);
  // cupom que não existe mais: vale o padrão da coluna (só Pix)
  return result.rows[0] || { code: order.coupon_code, allowed_payment_methods: null };
}

/* Valor a cobrar do pedido na forma pedida, decidido ANTES de chamar o Mercado Pago.
   Sai dos campos originais do pedido (nunca de orders.total). Cupom que não vale nessa forma:
   o pagamento é recusado com a mensagem do cupom, sem cobrar nem com nem sem o desconto. */
async function valorParaCobrar(order, forma, cpf) {
  const cupom = await buscarCupomDoPedido(order);

  // um uso por cliente: trava final antes de cobrar (o CPF do pagador só chega aqui)
  if (cupom) {
    const cliente = identificarCliente({
      userId: order.user_id, email: order.customer_email, telefone: order.customer_phone, cpf
    });
    if (await clienteJaUsouCupom(pool, cupom, cliente, order.id)) {
      return { recusa: { success: false, message: VALIDACAO_CUPOM_JA_USADO.mensagem, error_code: VALIDACAO_CUPOM_JA_USADO.erro } };
    }
  }

  const descontoPixPercent = forma === 'pix' ? await buscarDescontoPixPercent(pool) : 0;
  const valor = calcularValorPagamento(order, forma, { descontoPixPercent, cupom });
  if (!valor.permitido) {
    const corpo = { success: false, message: valor.mensagem, error_code: valor.erro };
    if (valor.erro === 'coupon_payment_method') corpo.allowed_payment_methods = formasDoCupom(cupom);
    return { recusa: corpo };
  }
  if (!(valor.total > 0)) {
    return { recusa: { success: false, message: 'Valor do pedido é inválido para pagamento.' } };
  }
  return { valor };
}

// mensagem para o cliente; igual com o erro no formato do SDK novo (causes) ou do antigo (cause)
export function traduzirErroMP(err) {
  const d = detalheErroMP(err);
  const data = d.causa || (err && err.data) || {};
  const raw = data.description || data.message || d.mensagem || '';
  const map = {
    'invalid users involved': 'Credenciais do Mercado Pago inválidas ou incompatíveis.',
    'el pago no puede ser aprobado': 'O pagamento não pôde ser aprovado.',
    'payment cannot be approved': 'O pagamento não pôde ser aprovado.',
    'invalid card token': 'Token do cartão inválido. Refresque a página e tente novamente.',
    'transaction_amount must be greater than 0': 'Valor do pedido é inválido para pagamento.',
    'payment_method_id: value is required': 'Bandeira do cartão não reconhecida.',
    'issuer_id: value is required': 'Bandeira do cartão não reconhecida.',
    'unexpected error': 'Erro inesperado ao processar o pagamento. Tente novamente.',
    'unauthorized': 'Não autorizado. Verifique as credenciais do Mercado Pago.'
  };
  const lower = String(raw).toLowerCase();
  for (const [key, value] of Object.entries(map)) {
    if (lower.includes(key)) return value;
  }
  return raw || 'Erro ao processar pagamento com cartão.';
}

/* ---------------- valores e situação do pedido (sem banco, testáveis) ---------------- */

function numero(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function centavos(valor) {
  const n = numero(valor);
  return n === null ? null : Math.round(n * 100);
}

// true se o valor pago bate com o esperado (diferença de até R$ 0,01)
export function valoresConferem(pago, esperado) {
  const p = centavos(pago);
  const e = centavos(esperado);
  if (p === null || e === null) return false;
  return Math.abs(p - e) <= TOLERANCIA_CENTAVOS;
}

// última tentativa no cartão ficou em análise/pendente (sem status guardado: pedido de antes desta versão)
export function cartaoEmAnalise(o) {
  return o.payment_method === 'cartao' && o.payment_status === 'pending' && !!o.payment_external_id &&
    (!o.payment_mp_status || STATUS_MP_EM_ANALISE.includes(o.payment_mp_status));
}

// Pix do pedido que ainda pode ser pago
export function pixPendenteValido(o, agora = Date.now()) {
  if (o.payment_method !== 'pix' || o.payment_status !== 'pending') return false;
  if (o.pix_order_id) return !!o.pix_expires_at && new Date(o.pix_expires_at).getTime() > agora;
  // pedido de antes das colunas pix_*: o QR Code pode valer por até 24 h
  if (o.payment_external_id && o.updated_at) return new Date(o.updated_at).getTime() > agora - PIX_LEGADO_VALIDADE_MS;
  return false;
}

// Pix pendente, do mesmo valor e com validade folgada: o mesmo QR Code serve
export function pixReaproveitavel(o, valor, agora = Date.now()) {
  return o.payment_method === 'pix' && o.payment_status === 'pending' && !!o.pix_order_id &&
    !!(o.pix_qr_code || o.pix_qr_code_base64) &&
    centavos(o.pix_amount) !== null && centavos(o.pix_amount) === centavos(valor) &&
    !!o.pix_expires_at && new Date(o.pix_expires_at).getTime() - agora > PIX_MARGEM_REUSO_MS;
}

// Pix anterior do pedido que precisa ser encerrado no Mercado Pago antes de criar outro
function pixAnterior(o) {
  if (o.pix_order_id) return { id: o.pix_order_id, legado: false };
  if (o.payment_method === 'pix' && o.payment_status === 'pending' && o.payment_external_id) {
    return { id: o.payment_external_id, legado: true };
  }
  return null;
}

/* O que impede cobrar o pedido agora (chave de RECUSAS) ou null.
   forma: 'cartao' | 'pix' (null: só o que vale para as duas). */
export function bloqueioDoPedido(o, forma) {
  if (o.payment_review) return 'emConferencia';
  if (STATUS_PAGAMENTO_RECEBIDO.includes(o.payment_status)) return 'jaPago';
  if (o.status === 'cancelled') return 'cancelado';
  if (cartaoEmAnalise(o)) return 'emAnalise';
  if (forma === 'cartao' && pixPendenteValido(o)) return 'pixPendente';
  return null;
}

/* ---------------- o que o Mercado Pago informou ---------------- */

// pagamento da API de pagamentos (cartão, ou Pix avisado como "payment")
export function infoDoPagamento(p) {
  const ehPix = p.payment_method_id === 'pix' || p.payment_type_id === 'bank_transfer';
  return {
    metodo: ehPix ? 'pix' : 'cartao',
    mpPaymentId: p.id !== undefined && p.id !== null ? String(p.id) : null,
    mpOrderId: null,
    status: p.status || null,
    statusDetail: p.status_detail || null,
    valorPago: numero(p.transaction_amount),
    externalReference: p.external_reference ?? null
  };
}

// order da API de Orders (Pix)
export function infoDaOrdem(ordem) {
  const pagamento = ordem.transactions?.payments?.[0];
  return {
    metodo: 'pix',
    mpPaymentId: pagamento?.id ? String(pagamento.id) : null,
    mpOrderId: ordem.id ? String(ordem.id) : null,
    status: pagamento?.status || ordem.status || null,
    statusOrdem: ordem.status || null,
    statusDetail: pagamento?.status_detail || ordem.status_detail || null,
    valorPago: numero(pagamento?.paid_amount ?? pagamento?.amount ?? ordem.total_paid_amount ?? ordem.total_amount),
    externalReference: ordem.external_reference ?? null
  };
}

// dados do QR Code devolvidos na criação do Pix
function dadosDoPix(ordem) {
  const payment = ordem.transactions?.payments?.[0];
  const pmData = payment?.payment_method || payment?.payment_method_data || payment?.payment_methods?.[0] || payment?.payment_data || {};
  const vence = payment?.date_of_expiration ? new Date(payment.date_of_expiration) : null;
  return {
    mpOrderId: ordem.id ? String(ordem.id) : (payment?.order_id ? String(payment.order_id) : null),
    mpPaymentId: payment?.id ? String(payment.id) : (ordem.payment_id ? String(ordem.payment_id) : null),
    status: payment?.status || ordem.status || null,
    qrCode: pmData.qr_code || payment?.qr_code || null,
    qrCodeBase64: pmData.qr_code_base64 || payment?.qr_code_base64 || pmData.data?.qr_code_base64 || null,
    ticketUrl: pmData.ticket_url || payment?.ticket_url || null,
    expiraEm: vence && !isNaN(vence.getTime()) ? vence.toISOString() : null
  };
}

// o aviso é do pagamento que o pedido considera o atual (mesmo meio de pagamento e mesmo id)
export function mesmoPagamento(o, info) {
  const ids = [info.mpPaymentId, info.mpOrderId].filter(Boolean).map(String);
  if (ids.length === 0) return false;
  let doPedido = [];
  if (info.metodo === 'pix' && o.payment_method === 'pix') doPedido = [o.pix_order_id, o.pix_payment_id, o.payment_external_id];
  if (info.metodo === 'cartao' && o.payment_method === 'cartao') doPedido = [o.payment_external_id];
  return doPedido.filter(Boolean).map(String).some((id) => ids.includes(id));
}

// status do Mercado Pago -> payment_status do pedido (e se o pedido é cancelado junto)
function mapearStatus(status) {
  switch (status) {
    case 'rejected':
    case 'failed':
      return { paymentStatus: 'rejected' };
    case 'refunded':
      return { paymentStatus: 'refunded', cancelaPedido: true };
    case 'charged_back':
      return { paymentStatus: 'chargeback' };
    case 'cancelled':
    case 'canceled':
    case 'expired':
      return { paymentStatus: 'cancelled', cancelaPedido: true };
    default: // in_process, pending, authorized, action_required, created, processing
      return { paymentStatus: 'pending' };
  }
}

/* Decide o que muda no pedido com o que o Mercado Pago informou (resposta do cartão, webhook ou
   conferência). Não toca no banco: devolve { efeito, campos }.
   o: linha atual do pedido. info: infoDoPagamento/infoDaOrdem e mais
     tornarAtual    o pagamento passa a ser o atual do pedido (resposta da cobrança que acabamos de fazer)
     chaveTentativa chave da tentativa no cartão que teve resposta (a marca de tentativa em aberto sai)
   Regras:
   - aprovado nunca se perde: vira "pago" se o valor conferir com orders.total; valor diferente,
     segundo pagamento do mesmo pedido ou pagamento de pedido cancelado ficam em payment_review
     (com o id e o valor do Mercado Pago) para o admin conferir;
   - "pago" nunca volta atrás, a não ser por estorno/contestação do próprio pagamento;
   - os demais status só valem para o pagamento atual do pedido (QR Code substituído ou tentativa
     de cartão antiga não mexem no pedido);
   - pedido só passa de "pendente" para "confirmado": não volta um pedido que já foi enviado. */
export function decidirAtualizacao(o, info) {
  const campos = {};
  const status = String(info.status || '').toLowerCase();
  const idPagamento = info.metodo === 'pix' ? (info.mpOrderId || info.mpPaymentId) : info.mpPaymentId;

  if (info.chaveTentativa && o.payment_attempt_key && o.payment_attempt_key === info.chaveTentativa) {
    campos.payment_attempt_key = null;
  }

  function revisao(motivo) {
    if (o.payment_review) return { efeito: motivo + '_sem_registro', campos };
    campos.payment_review = motivo;
    campos.payment_review_external_id = idPagamento || null;
    campos.payment_review_amount = numero(info.valorPago);
    campos.payment_review_at = new Date();
    return { efeito: motivo, campos };
  }

  if (STATUS_MP_APROVADO.includes(status)) {
    const mesmo = mesmoPagamento(o, info);
    if (o.payment_review && idPagamento && String(o.payment_review_external_id) === String(idPagamento)) {
      return { efeito: 'ja_registrado', campos };
    }
    if (STATUS_PAGAMENTO_RECEBIDO.includes(o.payment_status)) {
      if (mesmo) return { efeito: 'ja_registrado', campos };
      // o mesmo Pix avisado pelos dois canais (pagamento e order) chega com ids diferentes
      if (info.metodo === 'pix' && o.payment_method === 'pix') return { efeito: 'pix_ja_registrado', campos };
      return revisao('pagamento_duplicado');
    }
    if (!valoresConferem(info.valorPago, o.total)) {
      if (idPagamento) campos.payment_external_id = idPagamento;
      campos.payment_mp_status = status;
      campos.payment_method = info.metodo;
      return revisao('valor_divergente');
    }
    campos.payment_status = 'paid';
    if (idPagamento) campos.payment_external_id = idPagamento;
    campos.payment_mp_status = status;
    campos.payment_method = info.metodo;
    if (o.pix_qr_code_base64) campos.pix_qr_code_base64 = null; // o QR Code não serve mais
    if (o.status === 'cancelled') return revisao('pago_em_pedido_cancelado');
    if (o.status === 'pending') campos.status = 'confirmed';
    return { efeito: 'pago', campos };
  }

  const atual = !!info.tornarAtual || mesmoPagamento(o, info);
  if (!atual) return { efeito: 'ignorado_outra_tentativa', campos };
  if (STATUS_PAGAMENTO_RECEBIDO.includes(o.payment_status) && status !== 'refunded' && status !== 'charged_back') {
    return { efeito: 'ignorado_pedido_pago', campos };
  }
  const mapa = mapearStatus(status);
  campos.payment_status = mapa.paymentStatus;
  campos.payment_mp_status = status || null;
  if (info.tornarAtual && idPagamento) campos.payment_external_id = idPagamento;
  if (mapa.cancelaPedido) {
    campos.status = 'cancelled';
    if (o.pix_qr_code_base64) campos.pix_qr_code_base64 = null;
  }
  return { efeito: 'atualizado', campos };
}

const COLUNAS_REGISTRO = new Set([
  'payment_status', 'status', 'payment_external_id', 'payment_mp_status', 'payment_method',
  'payment_attempt_key', 'pix_qr_code_base64',
  'payment_review', 'payment_review_external_id', 'payment_review_amount', 'payment_review_at'
]);

const EFEITOS_ALERTA = ['valor_divergente', 'pagamento_duplicado', 'pago_em_pedido_cancelado'];

/* Aplica no pedido o que o Mercado Pago informou. Transação curta com o pedido travado
   (SELECT ... FOR UPDATE): webhook, resposta do cartão e conferência não se atropelam.
   Não depende da trava de pagamento (o webhook nunca espera por ela). Devolve { efeito, order }. */
export async function registrarPagamento(orderId, info) {
  const client = await pool.connect();
  let resultado;
  try {
    await client.query('BEGIN');
    const atual = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    const o = atual.rows[0];
    if (!o) {
      await client.query('ROLLBACK');
      console.warn('Pagamento ' + (info.mpOrderId || info.mpPaymentId) + ' do Mercado Pago aponta para o pedido #' + orderId + ', que não existe.');
      return { efeito: 'pedido_inexistente', order: null };
    }
    const decisao = decidirAtualizacao(o, info);
    let order = o;
    const colunas = Object.keys(decisao.campos);
    if (colunas.length > 0) {
      for (const c of colunas) {
        if (!COLUNAS_REGISTRO.has(c)) throw new Error('Coluna inesperada no registro do pagamento: ' + c);
      }
      const sets = colunas.map((c, i) => c + ' = $' + (i + 2));
      const r = await client.query(
        'UPDATE orders SET ' + sets.join(', ') + ', updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *',
        [orderId].concat(colunas.map((c) => decisao.campos[c]))
      );
      order = r.rows[0];
      // o aviso cancelou o pedido agora: devolve o uso do cupom (uma vez só), na mesma transação
      if (o.status !== 'cancelled' && order.status === 'cancelled') {
        await aoCancelarPedido(client, orderId, motivoCancelamentoMercadoPago(info));
      }
    }
    await client.query('COMMIT');
    resultado = { efeito: decisao.efeito, order };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  const resumo = 'pedido #' + orderId + ', pagamento ' + (info.mpOrderId || info.mpPaymentId) + ' (' + info.metodo + ', ' +
    info.status + ', valor ' + info.valorPago + ', esperado ' + (resultado.order ? resultado.order.total : '?') + ')';
  if (EFEITOS_ALERTA.includes(resultado.efeito) || /_sem_registro$/.test(resultado.efeito)) {
    console.error('========== ALERTA DE PAGAMENTO: ' + resultado.efeito.toUpperCase() + ' ==========');
    console.error('Pagamento NÃO confirmado automaticamente. Confira no Mercado Pago e no admin: ' + resumo);
  } else if (resultado.efeito === 'pago') {
    console.log('Pagamento aprovado: ' + resumo);
  }
  // pagamento aprovado agora: e-mail "Pagamento confirmado" (cliente) e "Pedido pago" (loja), uma vez só
  if (resultado.efeito === 'pago' && resultado.order && resultado.order.payment_status === 'paid') {
    try {
      await avisarPagamentoConfirmado(orderId);
    } catch (err) {
      console.error('Aviso de pagamento confirmado (pedido #' + orderId + ') falhou:', err.message);
    }
  } else if (resultado.efeito.startsWith('ignorado') || resultado.efeito === 'pix_ja_registrado') {
    console.log('Pagamento: aviso ignorado (' + resultado.efeito + '): ' + resumo);
  }
  return resultado;
}

/* ---------------- trava de pagamento do pedido ---------------- */

/* Marca o pedido como "processando pagamento" se ninguém estiver com ele (ou se a trava anterior
   expirou). UPDATE condicional: entre duas requisições ao mesmo tempo, só uma consegue.
   Devolve { token, order } (linha já travada) ou null. */
export async function travarPedido(orderId) {
  const token = crypto.randomUUID();
  const r = await pool.query(`
    UPDATE orders
    SET payment_lock_token = $2, payment_lock_until = NOW() + make_interval(secs => $3)
    WHERE id = $1 AND (payment_lock_until IS NULL OR payment_lock_until < NOW())
    RETURNING *
  `, [orderId, token, TRAVA_SEGUNDOS]);
  return r.rows[0] ? { token, order: r.rows[0] } : null;
}

// só quem travou libera; se falhar, a trava expira sozinha
export async function liberarPedido(orderId, token) {
  try {
    await pool.query(
      'UPDATE orders SET payment_lock_token = NULL, payment_lock_until = NULL WHERE id = $1 AND payment_lock_token = $2',
      [orderId, token]
    );
  } catch (err) {
    console.error('Pagamento: não foi possível liberar a trava do pedido #' + orderId + ' (expira em ' + TRAVA_SEGUNDOS + ' s):', err.message);
  }
}

function respostaRecusa(chave, order) {
  const r = RECUSAS[chave];
  const body = { success: false, message: r.message, error_code: r.error_code };
  if (chave === 'jaPago' && order) {
    body.status = 'approved';
    body.paymentId = order.payment_external_id || null;
    body.payment_method = order.payment_method || null;
    body.amount = numero(order.total);
  }
  console.warn('Pagamento recusado antes do Mercado Pago, pedido #' + (order ? order.id : '?') + ': ' + r.error_code + ' (' + chave + ')');
  return { status: r.status, body };
}

// outra requisição está com a trava: diz o que já se sabe do pedido
async function respostaPedidoOcupado(orderId) {
  const r = await pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
  const o = r.rows[0];
  const bloqueio = o ? bloqueioDoPedido(o, null) : null;
  const chave = bloqueio === 'jaPago' || bloqueio === 'emConferencia' || bloqueio === 'cancelado' ? bloqueio : 'processando';
  return respostaRecusa(chave, o);
}

/* Tentativa no cartão que ficou sem resposta definitiva: pergunta ao Mercado Pago (pagamentos do
   pedido pelo external_reference) antes de cobrar de novo. Achou cobrança aprovada ou em análise:
   registra no pedido. Não achou: libera. Sem resposta do Mercado Pago: null (não cobra). */
async function conciliarTentativaIncerta(o) {
  let pagamentos;
  try {
    pagamentos = await mercadoPago().pesquisarPagamentos(String(o.id));
  } catch (err) {
    console.error('ALERTA pagamento: o pedido #' + o.id + ' tem uma tentativa no cartão sem resposta e a conferência no Mercado Pago falhou:', err.message || err);
    return null;
  }
  const cartoes = (pagamentos || [])
    .filter((p) => p && String(p.external_reference) === String(o.id))
    .map(infoDoPagamento)
    .filter((i) => i.metodo === 'cartao');
  const aprovados = cartoes.filter((i) => STATUS_MP_APROVADO.includes(i.status));
  const emAnalise = cartoes.find((i) => STATUS_MP_EM_ANALISE.includes(i.status));
  const achados = aprovados.length > 0 ? aprovados : (emAnalise ? [emAnalise] : []);

  for (const info of achados) {
    console.warn('Pagamento: a tentativa sem resposta do pedido #' + o.id + ' foi cobrada no Mercado Pago (' + info.mpPaymentId + ', ' + info.status + ').');
    await registrarPagamento(o.id, Object.assign({}, info, { chaveTentativa: o.payment_attempt_key, tornarAtual: true }));
  }
  if (achados.length === 0) {
    console.warn('Pagamento: a tentativa sem resposta do pedido #' + o.id + ' não gerou cobrança no Mercado Pago; nova tentativa liberada.');
  }
  await pool.query('UPDATE orders SET payment_attempt_key = NULL WHERE id = $1 AND payment_attempt_key = $2', [o.id, o.payment_attempt_key]);
  return (await pool.query('SELECT * FROM orders WHERE id = $1', [o.id])).rows[0];
}

// cartão em análise: confere no Mercado Pago se o resultado já saiu (o webhook pode ter se perdido)
async function conferirCartaoEmAnalise(o) {
  try {
    const pagamento = await mercadoPago().buscarPagamento(o.payment_external_id);
    const r = await registrarPagamento(o.id, infoDoPagamento(pagamento));
    return r.order || o;
  } catch (err) {
    console.warn('Pagamento: não foi possível consultar o cartão em análise do pedido #' + o.id + ' (segue bloqueado):', err.message || err);
    return o;
  }
}

/* Tudo que precisa estar resolvido antes de cobrar o pedido (com a trava na mão).
   Devolve { order } ou { recusa, order }. */
async function prepararCobranca(order, forma) {
  let o = order;
  if (o.payment_attempt_key) {
    const conferido = await conciliarTentativaIncerta(o);
    if (!conferido) return { recusa: 'semConfirmacao', order: o };
    o = conferido;
  } else if (cartaoEmAnalise(o)) {
    o = await conferirCartaoEmAnalise(o);
  }
  const bloqueio = bloqueioDoPedido(o, forma);
  return bloqueio ? { recusa: bloqueio, order: o } : { order: o };
}

/* Confere o pedido e o dono, pega a trava e roda a cobrança. A trava é liberada ANTES de a resposta
   sair, com sucesso ou erro (inclusive exceção do Mercado Pago), para o cliente poder tentar de novo. */
async function atenderPagamento(req, res, cobrar, respostaDeErro) {
  const orderId = Number(req.body.orderId);
  let trava = null;
  let resposta;
  try {
    if (!Number.isInteger(orderId) || orderId <= 0) {
      resposta = { status: 404, body: { message: 'Pedido não encontrado.' } };
    } else {
      const orderResult = await pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
      const order = orderResult.rows[0];
      if (!order) {
        resposta = { status: 404, body: { message: 'Pedido não encontrado.' } };
      } else if (acessoAoPedido(req, order) === 'sessao') {
        // pedido de conta sem login válido: a tela leva o cliente a entrar de novo
        resposta = { status: 401, body: { message: 'Sua sessão expirou. Entre de novo para pagar.', session_expired: true } };
      } else if (acessoAoPedido(req, order) === 'negado') {
        resposta = { status: 403, body: { message: 'Acesso negado. Este pedido não pertence a você.' } };
      } else {
        trava = await travarPedido(orderId);
        resposta = trava ? await cobrar(trava.order, req.body) : await respostaPedidoOcupado(orderId);
      }
    }
  } catch (err) {
    resposta = respostaDeErro(err);
  } finally {
    if (trava) await liberarPedido(orderId, trava.token);
  }
  res.status(resposta.status).json(resposta.body);
}

/* ---------------- cartão ---------------- */

async function cobrarCartao(orderTravado, dados) {
  const { token, installments, paymentMethodId, issuerId, email, device_id, registration_date } = dados;
  const cpf = String(dados.cpf).replace(/\D/g, '');

  const preparo = await prepararCobranca(orderTravado, 'cartao');
  if (preparo.recusa) return respostaRecusa(preparo.recusa, preparo.order);
  const order = preparo.order;
  const orderId = order.id;

  const { valor, recusa } = await valorParaCobrar(order, 'cartao', cpf);
  if (recusa) {
    console.warn('Pagamento com cartão recusado antes do Mercado Pago, pedido #' + orderId + ':', recusa.message);
    return { status: 400, body: recusa };
  }
  const amount = valor.total;

  const orderItems = await pool.query(
    'SELECT item_name, unit_price, quantity FROM order_items WHERE order_id = $1',
    [orderId]
  );

  const additionalInfo = {
    shipments: {
      receiver_address: {
        zip_code: order.cep || '',
        city_name: order.city || '',
        state_name: order.state || '',
        street_name: order.address || '',
        street_number: order.number || ''
      }
    },
    items: orderItems.rows.map(function (item) {
      return {
        title: item.item_name,
        unit_price: Number(item.unit_price),
        quantity: item.quantity,
        category_id: 'MLB11878'
      };
    })
  };

  if (registration_date) {
    additionalInfo.payer = {
      registration_date: registration_date
    };
  }

  const paymentBody = {
    transaction_amount: amount,
    token,
    installments: parseInt(installments),
    payment_method_id: paymentMethodId || undefined,
    issuer_id: issuerId || undefined,
    statement_descriptor: 'CASA SO PIMENTA',
    description: 'Casa So Pimenta - Pedido #' + String(orderId),
    payer: {
      email,
      identification: {
        type: 'CPF',
        number: cpf
      }
    },
    additional_info: additionalInfo,
    external_reference: String(orderId)
  };

  if (device_id) {
    paymentBody.device_id = device_id;
  }

  const notificationUrl = process.env.MP_NOTIFICATION_URL || undefined;
  if (notificationUrl) {
    paymentBody.notification_url = notificationUrl;
  }

  // mesma tentativa (mesmo token) = mesma chave: o Mercado Pago devolve o mesmo pagamento
  const idempotencyKey = chaveIdempotencia('cartao', orderId, token);

  // antes do Mercado Pago: o valor desta tentativa (o webhook confere com ele) e a marca de
  // tentativa em aberto (sai quando o Mercado Pago responder)
  await pool.query(`
    UPDATE orders
    SET payment_attempt_key = $2, payment_method = 'cartao', cpf = $3, total = $4, updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
  `, [orderId, idempotencyKey, cpf, amount]);

  let result;
  try {
    result = await mercadoPago().criarPagamentoCartao({ body: paymentBody, idempotencyKey });
  } catch (err) {
    err.chamadaMercadoPago = true;
    if (erroSemRespostaDefinitiva(err)) {
      console.error('ALERTA pagamento: cartão do pedido #' + orderId + ' sem resposta definitiva do Mercado Pago; a próxima tentativa confere no Mercado Pago antes de cobrar.');
    } else {
      // o Mercado Pago recusou a requisição: nada foi cobrado
      await pool.query('UPDATE orders SET payment_attempt_key = NULL WHERE id = $1 AND payment_attempt_key = $2', [orderId, idempotencyKey]);
    }
    throw err;
  }

  const mpPaymentId = result && result.id !== undefined && result.id !== null ? String(result.id) : null;
  if (!mpPaymentId) {
    // sem o id não dá para saber o que aconteceu: a marca fica e a próxima tentativa confere
    throw Object.assign(new Error('Resposta do Mercado Pago sem o pagamento.'), { chamadaMercadoPago: true });
  }

  const valorInformado = numero(result.transaction_amount);
  const registro = await registrarPagamento(orderId, {
    metodo: 'cartao',
    mpPaymentId,
    status: result.status,
    statusDetail: result.status_detail,
    valorPago: valorInformado === null ? amount : valorInformado,
    chaveTentativa: idempotencyKey,
    tornarAtual: true
  });

  return {
    status: 200,
    body: {
      success: !!(registro.order && registro.order.payment_status === 'paid'),
      status: result.status,
      paymentId: mpPaymentId,
      statusDetail: result.status_detail,
      amount
    }
  };
}

function respostaErroCartao(err) {
  console.error('Erro processCard:', err);
  const d = detalheErroMP(err);
  console.error('MP card error -> status:', err.status, '| code:', d.codigo, '| description:', d.descricao || (d.causa && d.causa.message) || '', '| message:', d.mensagem);
  if (err.chamadaMercadoPago && erroSemRespostaDefinitiva(err)) {
    return { status: Number(err.status) >= 500 ? Number(err.status) : 502, body: { message: MSG_SEM_RESPOSTA_CARTAO, error_code: 'payment_uncertain' } };
  }
  return { status: err.status || 500, body: { message: traduzirErroMP(err) } };
}

export async function processCard(req, res) {
  const { orderId, token, installments, email, cpf } = req.body;

  if (!orderId || !token || !installments || !email || !cpf) {
    return res.status(400).json({ message: 'Dados incompletos para pagamento com cartão.' });
  }

  return atenderPagamento(req, res, cobrarCartao, respostaErroCartao);
}

/* ---------------- Pix ---------------- */

function respostaPix(o, reaproveitado) {
  return {
    status: 200,
    body: {
      success: true,
      paymentId: o.pix_order_id,
      paymentTransactionId: o.pix_payment_id || null,
      qrCode: o.pix_qr_code || null,
      qrCodeBase64: o.pix_qr_code_base64 || null,
      ticketUrl: o.pix_ticket_url || null,
      amount: numero(o.pix_amount),
      expiresAt: o.pix_expires_at ? new Date(o.pix_expires_at).toISOString() : null,
      reused: !!reaproveitado
    }
  };
}

/* Encerra no Mercado Pago o Pix anterior do pedido antes de criar outro: nunca dois QR Codes
   valendo ao mesmo tempo. Cancela; se o cancelamento falhar, consulta a situação.
   Devolve { situacao: 'encerrado' | 'pago' | 'ativo' | 'sem_resposta', order }. */
async function encerrarPixAnterior(order, anterior) {
  const mp = mercadoPago();
  let ordem;
  try {
    ordem = await mp.cancelarOrdem(anterior.id);
  } catch (errCancelar) {
    try {
      ordem = await mp.buscarOrdem(anterior.id);
    } catch (errBuscar) {
      if (anterior.legado && Number(errBuscar.status) === 404) {
        ordem = { id: anterior.id, status: 'expired' }; // id antigo que não é de uma order: nada a cancelar
      } else {
        console.error('Pix: não foi possível cancelar nem consultar o Pix ' + anterior.id + ' do pedido #' + order.id + ':', errCancelar.message, '/', errBuscar.message);
        return { situacao: 'sem_resposta', order };
      }
    }
  }

  const info = infoDaOrdem(ordem);
  if (STATUS_MP_APROVADO.includes(info.status) || STATUS_MP_APROVADO.includes(info.statusOrdem)) {
    const status = STATUS_MP_APROVADO.includes(info.status) ? info.status : info.statusOrdem;
    const r = await registrarPagamento(order.id, Object.assign({}, info, { status }));
    return { situacao: 'pago', order: r.order || order };
  }
  if (!STATUS_MP_ENCERRADO.includes(info.statusOrdem) && !STATUS_MP_ENCERRADO.includes(info.status)) {
    return { situacao: 'ativo', order };
  }

  const r = await pool.query(`
    UPDATE orders
    SET pix_order_id = NULL, pix_payment_id = NULL, pix_qr_code = NULL, pix_qr_code_base64 = NULL,
        pix_ticket_url = NULL, pix_amount = NULL, pix_expires_at = NULL, pix_seq = pix_seq + 1,
        payment_external_id = CASE WHEN payment_external_id = $2 THEN NULL ELSE payment_external_id END,
        payment_mp_status = $3, updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *
  `, [order.id, anterior.id, info.statusOrdem || info.status]);
  console.log('Pix ' + anterior.id + ' do pedido #' + order.id + ' encerrado no Mercado Pago (' + (info.statusOrdem || info.status) + ') antes de gerar outro.');
  return { situacao: 'encerrado', order: r.rows[0] };
}

async function cobrarPix(orderTravado, dados) {
  const email = dados.email;
  const cpf = String(dados.cpf).replace(/\D/g, '');

  const preparo = await prepararCobranca(orderTravado, 'pix');
  if (preparo.recusa) return respostaRecusa(preparo.recusa, preparo.order);
  let order = preparo.order;
  const orderId = order.id;

  const { valor, recusa } = await valorParaCobrar(order, 'pix', cpf);
  if (recusa) {
    console.warn('Pix recusado antes do Mercado Pago, pedido #' + orderId + ':', recusa.message);
    return { status: 400, body: recusa };
  }
  const amount = valor.total;

  // 1. Pix pendente, válido e do mesmo valor: o mesmo QR Code
  if (pixReaproveitavel(order, amount)) {
    console.log('Pix do pedido #' + orderId + ' reaproveitado: mesmo QR Code (' + order.pix_order_id + ').');
    return respostaPix(order, true);
  }

  // 2. Pix anterior (vencido, perto de vencer ou de outro valor): encerra antes de criar outro
  const anterior = pixAnterior(order);
  if (anterior) {
    const fim = await encerrarPixAnterior(order, anterior);
    if (fim.situacao === 'pago') return respostaRecusa(bloqueioDoPedido(fim.order, 'pix') || 'jaPago', fim.order);
    if (fim.situacao === 'sem_resposta') return respostaRecusa('semConfirmacao', order);
    if (fim.situacao === 'ativo') {
      // não deu para cancelar e ele ainda vale: se é do mesmo valor, o cliente usa esse mesmo
      const vale = !!order.pix_order_id && !!order.pix_qr_code && centavos(order.pix_amount) === centavos(amount) &&
        !!order.pix_expires_at && new Date(order.pix_expires_at).getTime() > Date.now();
      return vale ? respostaPix(order, true) : respostaRecusa('pixSemTroca', order);
    }
    order = fim.order;
  }

  // 3. novo Pix
  const body = {
    type: 'online',
    processing_mode: 'automatic',
    total_amount: String(amount.toFixed(2)),
    external_reference: String(orderId),
    payer: { email },
    transactions: {
      payments: [{
        amount: String(amount.toFixed(2)),
        payment_method: {
          id: 'pix',
          type: 'bank_transfer'
        },
        expiration_time: PIX_VALIDADE
      }]
    }
  };
  // mesma tentativa (mesmo pedido, mesmo QR da vez e mesmo corpo) = mesma chave: se a resposta se
  // perder, repetir devolve a MESMA order do Mercado Pago em vez de criar outro QR Code
  const idempotencyKey = chaveIdempotencia('pix', orderId, String(order.pix_seq || 0) + ':' + JSON.stringify(body));

  // antes do Mercado Pago: valor desta tentativa (o webhook confere com ele)
  await pool.query(`
    UPDATE orders SET payment_method = 'pix', cpf = $2, total = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1
  `, [orderId, cpf, amount]);

  let ordemMP;
  try {
    ordemMP = await mercadoPago().criarOrdemPix({ body, idempotencyKey });
  } catch (err) {
    err.chamadaMercadoPago = true;
    throw err;
  }
  const pix = dadosDoPix(ordemMP);
  if (!pix.mpOrderId) {
    throw Object.assign(new Error('Resposta do Mercado Pago sem a cobrança Pix.'), { chamadaMercadoPago: true });
  }

  const r = await pool.query(`
    UPDATE orders
    SET payment_status = CASE WHEN payment_status = 'paid' THEN payment_status ELSE 'pending' END,
        payment_external_id = CASE WHEN payment_status = 'paid' THEN payment_external_id ELSE $2 END,
        payment_mp_status = $3,
        pix_order_id = $2, pix_payment_id = $4, pix_qr_code = $5, pix_qr_code_base64 = $6,
        pix_ticket_url = $7, pix_amount = $8,
        pix_expires_at = COALESCE($9::timestamptz, NOW() + make_interval(mins => $10)),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *
  `, [orderId, pix.mpOrderId, pix.status, pix.mpPaymentId, pix.qrCode, pix.qrCodeBase64, pix.ticketUrl, amount, pix.expiraEm, PIX_VALIDADE_MINUTOS]);

  return respostaPix(r.rows[0], false);
}

function respostaErroPix(err) {
  console.error('Erro processPix:', err);
  if (err.chamadaMercadoPago && erroSemRespostaDefinitiva(err)) {
    return { status: Number(err.status) >= 500 ? Number(err.status) : 502, body: { message: MSG_SEM_RESPOSTA_PIX, error_code: 'payment_uncertain' } };
  }
  const data = err.data;
  const message = data?.errors?.[0]?.message || data?.message || detalheErroMP(err).mensagem || 'Erro ao gerar cobrança PIX.';
  return { status: err.status || 500, body: { message } };
}

export async function processPix(req, res) {
  const { orderId, email, cpf } = req.body;

  if (!orderId || !email || !cpf) {
    return res.status(400).json({ message: 'Dados incompletos para pagamento PIX.' });
  }

  return atenderPagamento(req, res, cobrarPix, respostaErroPix);
}

/* ---------------- webhook ---------------- */

/* data.id que entra na assinatura do aviso (x-signature). Pela documentação do Mercado Pago, o
   data.id alfanumérico (order do Pix, ex.: ORD01JQ4S4KY8HWQ6NA5PXB65B3D3) entra em minúsculas; o
   numérico (pagamento) não muda. O SDK até a 3.1 fazia isso sozinho; a partir da 3.2 usa o valor como
   veio, e o aviso do Pix daria 401. Só a assinatura usa este valor: o id consultado é o original. */
export function dataIdDaAssinatura(valor) {
  const v = Array.isArray(valor) ? valor[0] : valor;
  if (v === undefined || v === null) return undefined;
  return String(v).toLowerCase();
}

export async function handleWebhook(req, res) {
  try {
    if (process.env.MP_WEBHOOK_SECRET) {
      try {
        WebhookSignatureValidator.validate({
          xSignature: req.headers['x-signature'],
          xRequestId: req.headers['x-request-id'],
          dataId: dataIdDaAssinatura(req.query['data.id']),
          secret: process.env.MP_WEBHOOK_SECRET
        });
      } catch (err) {
        if (err instanceof InvalidWebhookSignatureError) {
          console.error('Webhook: assinatura inválida');
          return res.status(401).json({ error: 'Assinatura inválida' });
        }
        throw err;
      }
    } else if (process.env.NODE_ENV === 'production') {
      console.error('Webhook: MP_WEBHOOK_SECRET não configurado em produção');
      return res.status(500).json({ error: 'Webhook não configurado' });
    } else {
      console.warn('Webhook: MP_WEBHOOK_SECRET não configurado, validação ignorada (dev)');
    }

    const body = req.body || {};
    const type = body.type || req.query.type;
    const data = body.data || { id: req.query['data.id'] };

    let info = null;
    if (type === 'payment' && data?.id) {
      info = infoDoPagamento(await mercadoPago().buscarPagamento(data.id));
    } else if (type === 'order' && data?.id) {
      info = infoDaOrdem(await mercadoPago().buscarOrdem(data.id));
    }

    const ref = info ? String(info.externalReference ?? '') : '';
    if (!/^\d+$/.test(ref)) {
      return res.status(200).json({ received: true });
    }

    await registrarPagamento(Number(ref), info);
    res.status(200).json({ received: true });
  } catch (err) {
    // falha ao consultar o Mercado Pago ou ao gravar: responde erro para o Mercado Pago reenviar
    // o aviso (pagamento aprovado não pode se perder). Id que o Mercado Pago não conhece (404): não reenvia.
    console.error('Erro handleWebhook:', err);
    if (Number(err && err.status) === 404) return res.status(200).json({ received: true });
    res.status(500).json({ error: 'Falha ao processar o aviso de pagamento.' });
  }
}

/* Ids de pagamento que o próprio sistema gera e guarda no pedido: pagamento de cartão da API de
   pagamentos (número) e order do Pix da API de Orders (letras e números, ex.:
   ORD01JQ4S4KY8HWQ6NA5PXB65B3D3). Até a 3.6.0 o SDK montava a URL com o id sem escapar (path traversal
   em Payment.get, corrigido na 3.6.1; em uso: 3.6.2) e a API de Orders é chamada direto, então, como
   segunda barreira, só passam letras, números, "-" e "_": nada de "/", ".",
   "%", "?", "#", "\" ou espaço, que permitiriam montar outro caminho. O prefixo "ORD" não é exigido
   porque a documentação do Mercado Pago não garante esse formato; quem garante que o id é de um
   pedido do próprio cliente é a consulta ao banco em getPaymentStatus.
   Devolve 'pagamento' | 'ordem' | null. */
const FORMATO_ID_PAGAMENTO = /^[0-9]{1,20}$/;
const FORMATO_ID_ORDEM = /^[A-Za-z][0-9A-Za-z_-]{1,63}$/;

export function tipoDoIdDePagamento(id) {
  if (typeof id !== 'string') return null;
  if (FORMATO_ID_PAGAMENTO.test(id)) return 'pagamento';
  if (FORMATO_ID_ORDEM.test(id)) return 'ordem';
  return null;
}

export async function getPaymentStatus(req, res) {
  const { paymentId } = req.params;

  const tipo = tipoDoIdDePagamento(paymentId);
  if (!tipo) {
    return res.status(400).json({ message: 'Identificador de pagamento inválido.' });
  }

  try {
    // só pagamento de um pedido que a pessoa pode ver (mesma regra do pagamento, utils/acessoPedido.js):
    // pedido de conta com o login do dono, pedido de visitante com a chave do pedido, admin vê todos
    const pedidos = await pool.query(`
      SELECT id, user_id, guest_access_nonce FROM orders
      WHERE pix_order_id = $1 OR payment_external_id = $1
      LIMIT 5
    `, [paymentId]);
    const acessos = pedidos.rows.map(function (o) { return acessoAoPedido(req, o); });
    if (!acessos.includes('ok')) {
      if (acessos.includes('sessao') && !req.user) {
        return res.status(401).json({ message: 'Sua sessão expirou. Entre de novo.', session_expired: true });
      }
      return res.status(404).json({ message: 'Pagamento não encontrado.' });
    }
  } catch (err) {
    console.error('Erro getPaymentStatus:', err);
    return res.status(500).json({ message: 'Erro ao consultar status do pagamento.' });
  }

  const mp = mercadoPago();
  try {
    if (tipo === 'pagamento') {
      const result = await mp.buscarPagamento(paymentId);
      return res.json({
        status: result.status,
        statusDetail: result.status_detail,
        amount: result.transaction_amount
      });
    }
    const result = await mp.buscarOrdem(paymentId);
    const payment = result.transactions?.payments?.[0];
    return res.json({
      status: payment?.status || result.status,
      statusDetail: payment?.status_detail,
      amount: result.total_amount
    });
  } catch (err) {
    if (err && err.status) {
      return res.status(404).json({ message: 'Pagamento não encontrado no Mercado Pago.' });
    }
    console.error('Erro getPaymentStatus:', err);
    res.status(500).json({ message: 'Erro ao consultar status do pagamento.' });
  }
}

export async function getMpPublicKey(req, res) {
  res.json({ publicKey: getPublicKey() });
}
