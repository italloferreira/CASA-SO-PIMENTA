// =============================================
//  REGRAS DE CUPOM — um lugar só
//  Usado pela validação do checkout (/api/coupons/validate), pela criação do pedido
//  e pelo pagamento. Para criar uma regra nova (primeira compra, categorias, frete grátis...),
//  basta acrescentar um item em REGRAS_CUPOM.
// =============================================

// mesmos valores gravados em orders.payment_method
export const FORMAS_PAGAMENTO = ['pix', 'cartao'];

// mesmo DEFAULT da coluna coupons.allowed_payment_methods: cupom sem a informação vale só no Pix
export const FORMAS_PADRAO_CUPOM = ['pix'];

const NOME_FORMA = {
  pix: 'via Pix',
  cartao: 'com cartão de crédito'
};

export const MSG_CUPOM_NAO_ENCONTRADO = 'Cupom não encontrado.';

export function formaPagamentoValida(forma) {
  return FORMAS_PAGAMENTO.includes(forma);
}

// formas de pagamento em que o cupom vale, na ordem de FORMAS_PAGAMENTO
export function formasDoCupom(cupom) {
  const lista = cupom && Array.isArray(cupom.allowed_payment_methods) ? cupom.allowed_payment_methods : [];
  const formas = FORMAS_PAGAMENTO.filter((f) => lista.includes(f));
  return formas.length > 0 ? formas : FORMAS_PADRAO_CUPOM.slice();
}

export function cupomAceitaForma(cupom, forma) {
  return formasDoCupom(cupom).includes(forma);
}

export function mensagemFormaNaoAceita(cupom) {
  const formas = formasDoCupom(cupom);
  if (formas.length === 1) {
    return `Este cupom é válido apenas para pagamento ${NOME_FORMA[formas[0]]}.`;
  }
  return 'Este cupom não é válido para esta forma de pagamento.';
}

// Normaliza o que vem do admin. Devolve { formas } ou { erro }.
export function normalizarFormasPagamento(valor) {
  const lista = Array.isArray(valor) ? valor : (typeof valor === 'string' ? [valor] : null);
  if (!lista) {
    return { erro: 'Formas de pagamento do cupom inválidas.' };
  }
  const limpas = lista.map((f) => String(f).trim().toLowerCase());
  const invalida = limpas.find((f) => !formaPagamentoValida(f));
  if (invalida !== undefined) {
    return { erro: 'Forma de pagamento inválida para o cupom: ' + invalida + '.' };
  }
  const formas = FORMAS_PAGAMENTO.filter((f) => limpas.includes(f));
  if (formas.length === 0) {
    return { erro: 'Escolha pelo menos uma forma de pagamento para o cupom.' };
  }
  return { formas };
}

function formatarReais(valor) {
  return Number(valor).toFixed(2).replace('.', ',');
}

/*
  Cada regra recebe o cupom (linha da tabela coupons) e o contexto:
    agora          Date usada para a validade (o NOW() do banco)
    subtotal       valor dos produtos; sem ele a regra de pedido mínimo não é checada
    formaPagamento 'pix' | 'cartao'; sem ela a regra de forma de pagamento não é checada
  e devolve null (passou) ou a mensagem para o cliente.
  A ordem é a ordem das mensagens: a primeira regra que falhar é a que aparece.
*/
export const REGRAS_CUPOM = [
  {
    erro: 'coupon_inactive',
    verificar: (cupom) => (cupom.is_active ? null : 'Este cupom está inativo.')
  },
  {
    erro: 'coupon_expired',
    verificar: (cupom, ctx) => (
      cupom.expires_at && new Date(cupom.expires_at) < (ctx.agora || new Date()) ? 'Este cupom expirou.' : null
    )
  },
  {
    erro: 'coupon_max_uses',
    verificar: (cupom) => (
      cupom.max_uses && cupom.times_used >= cupom.max_uses ? 'Este cupom atingiu o limite de usos.' : null
    )
  },
  {
    erro: 'coupon_min_order',
    verificar: (cupom, ctx) => (
      cupom.min_order_amount && ctx.subtotal !== undefined &&
      Number(ctx.subtotal) < Number(cupom.min_order_amount)
        ? `Pedido mínimo de ${formatarReais(cupom.min_order_amount)} para usar este cupom.`
        : null
    )
  },
  {
    erro: 'coupon_payment_method',
    verificar: (cupom, ctx) => (
      ctx.formaPagamento && !cupomAceitaForma(cupom, ctx.formaPagamento) ? mensagemFormaNaoAceita(cupom) : null
    )
  }
];

// { valido: true } ou { valido: false, erro, mensagem }
export function validarCupom(cupom, contexto = {}) {
  if (!cupom) {
    return { valido: false, erro: 'coupon_not_found', mensagem: MSG_CUPOM_NAO_ENCONTRADO };
  }
  for (const regra of REGRAS_CUPOM) {
    const mensagem = regra.verificar(cupom, contexto);
    if (mensagem) return { valido: false, erro: regra.erro, mensagem };
  }
  return { valido: true };
}

// Desconto do cupom sobre os produtos (o frete nunca recebe desconto), em centavos exatos.
// Sem subtotal (validação sem carrinho), o percentual dá 0 e o fixo não é limitado.
export function calcularDescontoCupom(cupom, subtotal) {
  const temSubtotal = subtotal !== undefined;
  const base = temSubtotal ? Number(subtotal) || 0 : 0;
  let desconto = 0;
  if (cupom.discount_type === 'fixed') {
    desconto = Number(cupom.discount_value) || 0;
    if (temSubtotal && desconto > base) desconto = base;
  } else if (cupom.discount_type === 'percentage') {
    desconto = ((Number(cupom.discount_value) || 0) / 100) * base;
  }
  return Math.round(desconto * 100) / 100;
}

// o NOW() do banco só é consultado quando o cupom tem validade (mesmo comportamento de antes)
export async function agoraParaCupom(db, cupom) {
  if (!cupom || !cupom.expires_at) return new Date();
  const result = await db.query('SELECT NOW() AS now_ts');
  return result.rows[0].now_ts;
}

// corpo de erro padrão das respostas 400 de cupom
export function respostaErroCupom(resultado, cupom) {
  const corpo = { success: false, message: resultado.mensagem, error_code: resultado.erro };
  if (resultado.erro === 'coupon_payment_method') {
    corpo.allowed_payment_methods = formasDoCupom(cupom);
  }
  return corpo;
}
