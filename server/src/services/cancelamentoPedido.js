/* =============================================
   PEDIDO CANCELADO — devolução do uso do cupom
   O uso do cupom (coupons.times_used) sobe quando o pedido é criado. Quando o pedido PASSA a
   cancelado, por qualquer caminho (Pix vencido, aviso do Mercado Pago de cancelado/expirado/
   estornado, cliente ou admin), o uso volta UMA vez só:
   - orders.coupon_use_returned_at marca a devolução no MESMO comando que desconta do cupom, então
     dois cancelamentos ao mesmo tempo, ou o mesmo aviso repetido, nunca devolvem duas vezes;
   - orders.cancelled_at / orders.cancel_reason guardam quando e por quê (fica o primeiro motivo).
   Estoque não é mexido (decisão da loja).
   Quem cancela chama aoCancelarPedido dentro da MESMA transação que mudou o status: o pedido só
   fica cancelado com o cupom devolvido (ou nada muda). Pedidos cancelados antes desta versão não
   são tocados: a devolução só acontece na troca de status.
   ============================================= */

export const MOTIVOS_CANCELAMENTO = {
  pix_vencido: 'Pix vencido sem pagamento',
  pagamento_cancelado: 'Pagamento cancelado no Mercado Pago',
  pagamento_estornado: 'Pagamento estornado',
  cliente: 'Cancelado pelo cliente',
  admin: 'Cancelado pela loja'
};

/* Motivo do cancelamento feito por um aviso do Mercado Pago (webhook, resposta ou conferência).
   info: infoDoPagamento/infoDaOrdem do paymentController. */
export function motivoCancelamentoMercadoPago(info) {
  const status = String((info && info.status) || '').toLowerCase();
  if (status === 'refunded') return 'pagamento_estornado';
  if (status === 'expired' && info && info.metodo === 'pix') return 'pix_vencido';
  return 'pagamento_cancelado';
}

/* Devolve o uso do cupom do pedido cancelado, uma vez só. db: pool ou client (de preferência o
   client da transação que cancelou). Devolve { id, code, times_used } do cupom ou null (pedido sem
   cupom, não cancelado ou uso já devolvido). */
export async function devolverUsoDoCupom(db, orderId) {
  const r = await db.query(`
    WITH pedido AS (
      UPDATE orders
      SET coupon_use_returned_at = NOW()
      WHERE id = $1
        AND status = 'cancelled'
        AND coupon_id IS NOT NULL
        AND coupon_use_returned_at IS NULL
      RETURNING coupon_id
    )
    UPDATE coupons c
    SET times_used = GREATEST(c.times_used - 1, 0), updated_at = CURRENT_TIMESTAMP
    FROM pedido
    WHERE c.id = pedido.coupon_id
    RETURNING c.id, c.code, c.times_used
  `, [orderId]);
  const cupom = r.rows[0] || null;
  if (cupom) {
    console.log('Pedido #' + orderId + ' cancelado: uso do cupom ' + cupom.code + ' devolvido (usos agora: ' + cupom.times_used + ').');
  }
  return cupom;
}

/* Chamar logo depois de o pedido passar a 'cancelled', na mesma transação: grava quando e por quê
   (se ainda não gravados) e devolve o uso do cupom. Pedido que não está cancelado: nada muda.
   Devolve { cancelado, cupom }. */
export async function aoCancelarPedido(db, orderId, motivo) {
  const marcado = await db.query(`
    UPDATE orders
    SET cancelled_at = COALESCE(cancelled_at, NOW()),
        cancel_reason = COALESCE(cancel_reason, $2)
    WHERE id = $1 AND status = 'cancelled'
    RETURNING id
  `, [orderId, motivo || null]);
  if (marcado.rows.length === 0) return { cancelado: false, cupom: null };
  const cupom = await devolverUsoDoCupom(db, orderId);
  return { cancelado: true, cupom };
}
