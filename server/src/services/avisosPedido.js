import { pool } from '../database/connection.js';
import { sendMail } from '../utils/mailer.js';
import { getMailFrom } from '../utils/mailFrom.js';
import { paymentConfirmedEmail, adminOrderPaidEmail } from '../utils/emailTemplates.js';
import { linkAcompanharPedido } from '../utils/acessoPedido.js';

/* =============================================
   E-MAIL "PAGAMENTO CONFIRMADO" (cliente) e "PEDIDO PAGO" (admin)
   Chamado quando o pagamento passa a aprovado (registrarPagamento, efeito 'pago'): webhook do
   Mercado Pago, resposta do cartão, conferência do Pix vencido ou do cancelamento.
   Sai UMA vez por pedido: orders.payment_confirmed_email_at é marcado num UPDATE condicional antes
   do envio, então avisos repetidos ou simultâneos do Mercado Pago não mandam dois e-mails.
   Falha no envio fica só no log: o pagamento já está registrado e não depende do e-mail.
   ============================================= */

export async function avisarPagamentoConfirmado(orderId) {
  const marcado = await pool.query(`
    UPDATE orders SET payment_confirmed_email_at = NOW()
    WHERE id = $1 AND payment_status = 'paid' AND payment_confirmed_email_at IS NULL
    RETURNING *
  `, [orderId]);
  const pedido = marcado.rows[0];
  if (!pedido) return { enviado: false };

  const itens = await pool.query(
    'SELECT item_name, quantity, unit_price, total FROM order_items WHERE order_id = $1 ORDER BY id',
    [orderId]
  );
  const dados = Object.assign({}, pedido, { items: itens.rows, acompanhar_url: linkAcompanharPedido(pedido) });
  const de = getMailFrom();
  const enviados = [];

  if (pedido.customer_email) {
    try {
      await sendMail({
        to: pedido.customer_email,
        from: de,
        subject: 'Pagamento confirmado: pedido #' + pedido.id + ' — Casa Só Pimenta',
        html: paymentConfirmedEmail(dados)
      });
      enviados.push('cliente');
    } catch (err) {
      console.error('E-mail de pagamento confirmado (pedido #' + pedido.id + ') não foi enviado:', err.message);
    }
  }

  try {
    const r = await pool.query("SELECT value FROM settings WHERE key = 'contact_email'");
    const admin = (r.rows[0] && r.rows[0].value) || de.email;
    if (admin) {
      await sendMail({
        to: admin,
        from: de,
        subject: 'Pedido #' + pedido.id + ' pago — Casa Só Pimenta',
        html: adminOrderPaidEmail(dados)
      });
      enviados.push('admin');
    }
  } catch (err) {
    console.error('E-mail de pedido pago para a loja (pedido #' + pedido.id + ') não foi enviado:', err.message);
  }

  return { enviado: true, para: enviados };
}
