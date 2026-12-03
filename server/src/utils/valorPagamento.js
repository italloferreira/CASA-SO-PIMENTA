import { FORMAS_PAGAMENTO, cupomAceitaForma, mensagemFormaNaoAceita } from './cupom.js';

function centavos(valor) {
  return Math.round(valor * 100) / 100;
}

/*
  Valor a cobrar de um pedido em cada forma de pagamento. Única fonte do valor enviado ao
  Mercado Pago, do total gravado no pedido e do total dos e-mails.

  Sai sempre dos campos originais do pedido (subtotal, delivery_fee, coupon_discount, coupon_code),
  nunca de orders.total, que é reescrito a cada tentativa de pagamento: calcular de novo dá o mesmo
  valor, e trocar de Pix para cartão no mesmo pedido não leva o desconto do Pix para o cartão.

    Pix:    produtos - cupom (se o cupom vale no Pix) + frete; desconto Pix só quando não há cupom
    Cartão: produtos - cupom (se o cupom vale no cartão) + frete; nunca desconto Pix

  Pedido com cupom que não vale na forma pedida NÃO tem valor: devolve { permitido: false, mensagem }.
  Tirar o cupom e cobrar o valor cheio seria cobrar mais do que o cliente viu ao fechar o pedido.

  opcoes.descontoPixPercent  percentual do desconto Pix configurado no admin (0 = sem desconto)
  opcoes.cupom               cupom do pedido (precisa de allowed_payment_methods); sem ele vale o
                             padrão da coluna, só Pix
*/
export function calcularValorPagamento(pedido, forma, opcoes = {}) {
  if (!FORMAS_PAGAMENTO.includes(forma)) {
    return { permitido: false, erro: 'payment_method_invalid', mensagem: 'Forma de pagamento inválida.' };
  }

  const subtotal = Number(pedido.subtotal) || 0;
  const frete = Number(pedido.delivery_fee) || 0;
  const descontoCupom = Number(pedido.coupon_discount) || 0;
  const temCupom = descontoCupom > 0 || !!pedido.coupon_code;

  if (temCupom && !cupomAceitaForma(opcoes.cupom, forma)) {
    return { permitido: false, erro: 'coupon_payment_method', mensagem: mensagemFormaNaoAceita(opcoes.cupom) };
  }

  const percent = Number(opcoes.descontoPixPercent) || 0;
  // desconto do Pix só sobre os produtos e não acumula com cupom
  const descontoPix = forma === 'pix' && percent > 0 && !temCupom ? Math.round(subtotal * percent) / 100 : 0;
  const produtos = Math.max(subtotal - descontoCupom - descontoPix, 0);

  return {
    permitido: true,
    forma,
    subtotal: centavos(subtotal),
    frete: centavos(frete),
    descontoCupom: centavos(descontoCupom),
    descontoPix,
    total: centavos(produtos + frete)
  };
}

// percentual do desconto Pix configurado no admin
export async function buscarDescontoPixPercent(db) {
  const result = await db.query("SELECT value FROM settings WHERE key = 'pix_discount_percent'");
  return Number(result.rows[0]?.value) || 0;
}
