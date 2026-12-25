import { consultarPixNoMercadoPago } from './pixVencido.js';
import { registrarPagamento, travarPedido, liberarPedido } from '../controllers/paymentController.js';

/* =============================================
   CANCELAMENTO SEGURO (cliente e admin)
   Antes: cancelar um pedido "aguardando Pix" só mudava o status na loja. O QR Code continuava
   valendo no banco: se o cliente pagasse depois, o dinheiro caía num pedido cancelado (estorno na mão).

   Agora, pedido com Pix gerado e ainda não pago:
   1. trava o pagamento do pedido (payment_lock_*: ninguém gera outro Pix nem paga com cartão no meio);
   2. consulta o Mercado Pago (mesma peça da rotina do Pix vencido) e, se o Pix ainda aceita pagamento,
      cancela o Pix lá primeiro;
   3. Mercado Pago diz que JÁ FOI PAGO: registra o pagamento pelo fluxo de sempre e NÃO cancela;
      Mercado Pago não responde: NÃO cancela (tenta de novo depois);
      Pix encerrado: o pedido é cancelado na loja, ainda com a trava, numa transação que confere tudo de novo.

   Regra do cliente (pelo site): só cancela pedido pendente e ainda não pago, sem pagamento em análise
   e sem cartão em andamento. Pedido pago, cartão em análise ou pagamento em conferência: fala com a loja
   (estorno é decisão da loja). O admin continua podendo cancelar pelos status de sempre.
   ============================================= */

const CARTAO_EM_ANDAMENTO = ['in_process', 'pending', 'authorized', 'in_mediation'];

/* Pedido com Pix gerado, pendente e não pago: o QR Code pode estar valendo no Mercado Pago. */
export function temPixEmAberto(o) {
  return !!o && o.status === 'pending' && o.payment_method === 'pix' && o.payment_status === 'pending'
    && !!(o.pix_order_id || o.payment_external_id);
}

/* O cliente pode cancelar pelo site? { pode: true } ou { pode: false, codigo, mensagem } */
export function clientePodeCancelar(o) {
  if (!o) return { pode: false, codigo: 'not_found', mensagem: 'Pedido não encontrado.' };
  if (o.status === 'cancelled') return { pode: false, codigo: 'already_cancelled', mensagem: 'Este pedido já foi cancelado.' };
  const emAnalise = o.payment_review || o.payment_attempt_key
    || (o.payment_method === 'cartao' && CARTAO_EM_ANDAMENTO.includes(String(o.payment_mp_status || '')));
  if (o.status !== 'pending' || o.payment_status !== 'pending' || emAnalise) {
    return {
      pode: false,
      codigo: 'cancel_contact_store',
      mensagem: 'Este pedido já foi pago ou está com o pagamento em análise. Para cancelar, fale com a loja pelo WhatsApp informando o pedido #' + o.id + '.'
    };
  }
  return { pode: true };
}

/* Respostas para quem pediu o cancelamento (cliente ou admin). */
export const RESPOSTAS_CANCELAMENTO = {
  ja_pago: {
    status: 409,
    body: {
      message: 'O pagamento deste pedido acabou de ser aprovado, então ele não foi cancelado. Para cancelar agora, é preciso estornar.',
      error_code: 'order_already_paid'
    }
  },
  sem_resposta: {
    status: 503,
    body: {
      message: 'Não foi possível confirmar com o Mercado Pago agora, então o pedido não foi cancelado. Tente de novo em alguns minutos.',
      error_code: 'payment_check_unavailable'
    }
  },
  em_andamento: {
    status: 409,
    body: {
      message: 'Há um pagamento sendo processado neste pedido agora. Tente cancelar de novo em instantes.',
      error_code: 'payment_in_progress'
    }
  }
};

/* Trava o pedido e encerra o Pix no Mercado Pago.
   { ok: true, trava } -> pode cancelar (a trava continua: chame soltarTrava depois da transação)
   { ok: true, trava: null } -> não havia Pix em aberto (nada a encerrar)
   { ok: false, efeito: 'ja_pago' | 'sem_resposta' | 'em_andamento' } -> NÃO cancelar */
export async function encerrarPixComTrava(orderId) {
  const trava = await travarPedido(orderId);
  if (!trava) return { ok: false, efeito: 'em_andamento' };
  let manterTrava = false;
  try {
    const o = trava.order;
    if (!temPixEmAberto(o)) return { ok: true, trava: null };
    const r = await consultarPixNoMercadoPago(o);
    if (r.situacao === 'pago') {
      await registrarPagamento(o.id, r.info);
      return { ok: false, efeito: 'ja_pago' };
    }
    if (r.situacao === 'encerrado') {
      manterTrava = true;
      return { ok: true, trava: { token: trava.token, pix_order_id: o.pix_order_id, payment_external_id: o.payment_external_id } };
    }
    if (r.erro) console.error('Cancelamento: Mercado Pago sem resposta para o pedido #' + o.id + ':', r.erro.message || r.erro);
    return { ok: false, efeito: 'sem_resposta' };
  } finally {
    if (!manterTrava) await liberarPedido(orderId, trava.token);
  }
}

export async function soltarTrava(orderId, trava) {
  if (trava && trava.token) await liberarPedido(orderId, trava.token);
}

/* Dentro da transação de cancelamento (pedido já com FOR UPDATE): o pedido ainda é o mesmo Pix que foi
   encerrado no Mercado Pago e continua sem pagamento? */
export function aindaPodeCancelarDepoisDoPix(o, trava) {
  if (!trava) return true;
  return o.payment_status === 'pending'
    && (o.pix_order_id || null) === (trava.pix_order_id || null)
    && (o.payment_external_id || null) === (trava.payment_external_id || null);
}
