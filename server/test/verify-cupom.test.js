import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FORMAS_PAGAMENTO,
  REGRAS_CUPOM,
  formasDoCupom,
  cupomAceitaForma,
  mensagemFormaNaoAceita,
  normalizarFormasPagamento,
  validarCupom,
  calcularDescontoCupom,
  respostaErroCupom
} from '../src/utils/cupom.js';
import { calcularValorPagamento } from '../src/utils/valorPagamento.js';

/* Unitários: regras de cupom (server/src/utils/cupom.js) e valor a cobrar por forma de pagamento
   (server/src/utils/valorPagamento.js). Não dependem da API nem do banco. */

const MSG_SO_PIX = 'Este cupom é válido apenas para pagamento via Pix.';
const MSG_SO_CARTAO = 'Este cupom é válido apenas para pagamento com cartão de crédito.';

function cupom(extra) {
  return Object.assign({
    id: 1, code: 'PIX10', discount_type: 'percentage', discount_value: '10.00',
    min_order_amount: null, max_uses: null, times_used: 0, expires_at: null, is_active: 1,
    allowed_payment_methods: ['pix']
  }, extra);
}

const SO_PIX = cupom();
const PIX_E_CARTAO = cupom({ code: 'TODOS', allowed_payment_methods: ['pix', 'cartao'] });
const SO_CARTAO = cupom({ code: 'CARTAO', allowed_payment_methods: ['cartao'] });

/* ---------------- formas de pagamento do cupom ---------------- */

test('formas do cupom: padrão é só Pix (igual ao DEFAULT da coluna), na ordem pix, cartao', () => {
  assert.deepEqual(FORMAS_PAGAMENTO, ['pix', 'cartao']);
  assert.deepEqual(formasDoCupom(null), ['pix']);
  assert.deepEqual(formasDoCupom({}), ['pix']);
  assert.deepEqual(formasDoCupom({ allowed_payment_methods: null }), ['pix']);
  assert.deepEqual(formasDoCupom({ allowed_payment_methods: [] }), ['pix']);
  assert.deepEqual(formasDoCupom({ allowed_payment_methods: ['boleto'] }), ['pix'], 'valor desconhecido não libera nada');
  assert.deepEqual(formasDoCupom({ allowed_payment_methods: ['cartao', 'pix'] }), ['pix', 'cartao']);
  assert.deepEqual(formasDoCupom(SO_CARTAO), ['cartao']);
});

test('cupom aceita forma: só Pix, Pix + cartão e só cartão', () => {
  assert.equal(cupomAceitaForma(SO_PIX, 'pix'), true);
  assert.equal(cupomAceitaForma(SO_PIX, 'cartao'), false);
  assert.equal(cupomAceitaForma(PIX_E_CARTAO, 'pix'), true);
  assert.equal(cupomAceitaForma(PIX_E_CARTAO, 'cartao'), true);
  assert.equal(cupomAceitaForma(SO_CARTAO, 'pix'), false);
  assert.equal(cupomAceitaForma(SO_CARTAO, 'cartao'), true);
  assert.equal(cupomAceitaForma(PIX_E_CARTAO, 'boleto'), false);
});

test('mensagem clara de onde o cupom vale', () => {
  assert.equal(mensagemFormaNaoAceita(SO_PIX), MSG_SO_PIX);
  assert.equal(mensagemFormaNaoAceita(SO_CARTAO), MSG_SO_CARTAO);
  assert.equal(mensagemFormaNaoAceita(PIX_E_CARTAO), 'Este cupom não é válido para esta forma de pagamento.');
});

test('normalizar formas vindas do admin', () => {
  assert.deepEqual(normalizarFormasPagamento(['cartao', 'PIX ', 'pix']), { formas: ['pix', 'cartao'] });
  assert.deepEqual(normalizarFormasPagamento('pix'), { formas: ['pix'] });
  assert.ok(normalizarFormasPagamento([]).erro.includes('pelo menos uma'));
  assert.ok(normalizarFormasPagamento(['pix', 'boleto']).erro.includes('boleto'));
  assert.ok(normalizarFormasPagamento(null).erro);
  assert.ok(normalizarFormasPagamento(5).erro);
});

/* ---------------- regras ---------------- */

const AGORA = new Date('2026-06-15T12:00:00Z');

test('cupom válido passa em todas as regras (com e sem forma de pagamento)', () => {
  assert.deepEqual(validarCupom(SO_PIX, { agora: AGORA, subtotal: 100 }), { valido: true });
  assert.deepEqual(validarCupom(SO_PIX, { agora: AGORA, subtotal: 100, formaPagamento: 'pix' }), { valido: true });
  assert.deepEqual(validarCupom(PIX_E_CARTAO, { agora: AGORA, subtotal: 100, formaPagamento: 'cartao' }), { valido: true });
});

test('cada regra mantém a mensagem de antes, e a forma de pagamento tem a sua', () => {
  const casos = [
    [null, {}, 'coupon_not_found', 'Cupom não encontrado.'],
    [cupom({ is_active: 0 }), {}, 'coupon_inactive', 'Este cupom está inativo.'],
    [cupom({ expires_at: new Date('2026-06-14T00:00:00Z') }), {}, 'coupon_expired', 'Este cupom expirou.'],
    [cupom({ max_uses: 3, times_used: 3 }), {}, 'coupon_max_uses', 'Este cupom atingiu o limite de usos.'],
    [cupom({ min_order_amount: '30.00' }), { subtotal: 29.99 }, 'coupon_min_order', 'Pedido mínimo de 30,00 para usar este cupom.'],
    [SO_PIX, { formaPagamento: 'cartao' }, 'coupon_payment_method', MSG_SO_PIX],
    [SO_CARTAO, { formaPagamento: 'pix' }, 'coupon_payment_method', MSG_SO_CARTAO]
  ];
  for (const [c, ctx, erro, mensagem] of casos) {
    assert.deepEqual(validarCupom(c, Object.assign({ agora: AGORA, subtotal: 100 }, ctx)), { valido: false, erro, mensagem });
  }
});

test('limites das regras: validade no futuro, usos abaixo do limite, mínimo exato e sem subtotal', () => {
  assert.equal(validarCupom(cupom({ expires_at: new Date('2026-06-16T00:00:00Z') }), { agora: AGORA }).valido, true);
  assert.equal(validarCupom(cupom({ max_uses: 3, times_used: 2 }), { agora: AGORA }).valido, true);
  assert.equal(validarCupom(cupom({ min_order_amount: '30.00' }), { agora: AGORA, subtotal: 30 }).valido, true);
  assert.equal(validarCupom(cupom({ min_order_amount: '30.00' }), { agora: AGORA }).valido, true, 'sem subtotal, não checa o mínimo');
  assert.equal(validarCupom(cupom({ min_order_amount: '30.00' }), { agora: AGORA, subtotal: '29.99' }).valido, false, 'subtotal em texto');
});

test('a primeira regra que falha é a que aparece (inativo antes da forma de pagamento)', () => {
  const r = validarCupom(cupom({ is_active: 0, max_uses: 1, times_used: 1 }), { agora: AGORA, subtotal: 1, formaPagamento: 'cartao' });
  assert.equal(r.erro, 'coupon_inactive');
});

test('regra nova é só mais um item da lista', () => {
  const primeiraCompra = { erro: 'coupon_first_order', verificar: (c, ctx) => (ctx.jaComprou ? 'Cupom só para a primeira compra.' : null) };
  REGRAS_CUPOM.push(primeiraCompra);
  try {
    assert.deepEqual(validarCupom(SO_PIX, { agora: AGORA, jaComprou: true }), { valido: false, erro: 'coupon_first_order', mensagem: 'Cupom só para a primeira compra.' });
    assert.deepEqual(validarCupom(SO_PIX, { agora: AGORA, jaComprou: false }), { valido: true });
  } finally {
    REGRAS_CUPOM.pop();
  }
});

test('resposta de erro: forma de pagamento devolve onde o cupom vale', () => {
  const r = validarCupom(SO_PIX, { agora: AGORA, formaPagamento: 'cartao' });
  assert.deepEqual(respostaErroCupom(r, SO_PIX), { success: false, message: MSG_SO_PIX, error_code: 'coupon_payment_method', allowed_payment_methods: ['pix'] });
  const inativo = validarCupom(cupom({ is_active: 0 }), { agora: AGORA });
  assert.deepEqual(respostaErroCupom(inativo, null), { success: false, message: 'Este cupom está inativo.', error_code: 'coupon_inactive' });
});

/* ---------------- desconto do cupom ---------------- */

test('desconto do cupom: fixo limitado aos produtos, percentual em centavos', () => {
  assert.equal(calcularDescontoCupom(cupom({ discount_type: 'fixed', discount_value: '5.00' }), 100), 5);
  assert.equal(calcularDescontoCupom(cupom({ discount_type: 'fixed', discount_value: '50.00' }), 30), 30);
  assert.equal(calcularDescontoCupom(cupom({ discount_type: 'percentage', discount_value: '10.00' }), 199.9), 19.99);
  assert.equal(calcularDescontoCupom(cupom({ discount_type: 'percentage', discount_value: '15.00' }), 33.33), 5);
  assert.equal(calcularDescontoCupom(cupom({ discount_type: 'percentage', discount_value: '10.00' }), '80.00'), 8);
  // sem subtotal (validação sem carrinho): percentual 0 e fixo cheio, como antes
  assert.equal(calcularDescontoCupom(cupom({ discount_type: 'percentage' }), undefined), 0);
  assert.equal(calcularDescontoCupom(cupom({ discount_type: 'fixed', discount_value: '5.00' }), undefined), 5);
});

/* ---------------- valor a cobrar por forma de pagamento ---------------- */

const CUPONS = {
  sem: null,
  soPix: SO_PIX,
  pixECartao: PIX_E_CARTAO
};

// regra escrita de novo, à mão, para conferir o módulo
function esperado({ forma, tipoCupom, percent, frete }) {
  const subtotal = 200;
  const descontoCupom = tipoCupom === 'sem' ? 0 : 20;
  if (tipoCupom === 'soPix' && forma === 'cartao') return { permitido: false };
  const descontoPix = forma === 'pix' && descontoCupom === 0 ? subtotal * percent / 100 : 0;
  return { permitido: true, descontoCupom, descontoPix, total: subtotal - descontoCupom - descontoPix + frete };
}

test('valor a cobrar: todas as combinações (forma x cupom x desconto Pix x frete/retirada)', () => {
  let casos = 0;
  for (const forma of ['pix', 'cartao']) {
    for (const tipoCupom of Object.keys(CUPONS)) {
      for (const percent of [0, 5]) {
        for (const frete of [30, 0]) {
          const pedido = {
            subtotal: '200.00', delivery_fee: String(frete), coupon_discount: tipoCupom === 'sem' ? '0.00' : '20.00',
            coupon_code: tipoCupom === 'sem' ? null : CUPONS[tipoCupom].code,
            total: '999.99' // total gravado nunca é usado
          };
          const r = calcularValorPagamento(pedido, forma, { descontoPixPercent: percent, cupom: CUPONS[tipoCupom] });
          const e = esperado({ forma, tipoCupom, percent, frete });
          const nome = [forma, tipoCupom, percent + '%', frete ? 'frete' : 'retirada'].join(' / ');
          assert.equal(r.permitido, e.permitido, nome);
          if (!e.permitido) {
            assert.equal(r.mensagem, MSG_SO_PIX, nome);
            assert.equal(r.erro, 'coupon_payment_method', nome);
            assert.equal(r.total, undefined, nome + ': sem valor para cobrar');
          } else {
            assert.equal(r.descontoCupom, e.descontoCupom, nome);
            assert.equal(r.descontoPix, e.descontoPix, nome);
            assert.equal(r.total, e.total, nome);
            assert.equal(r.frete, frete, nome + ': frete sempre inteiro');
          }
          casos++;
        }
      }
    }
  }
  assert.equal(casos, 24);
});

test('cartão nunca recebe desconto Pix; Pix com cupom não acumula', () => {
  const pedido = { subtotal: 100, delivery_fee: 10, coupon_discount: 0 };
  assert.equal(calcularValorPagamento(pedido, 'cartao', { descontoPixPercent: 50 }).total, 110);
  assert.equal(calcularValorPagamento(pedido, 'pix', { descontoPixPercent: 5 }).total, 105);
  const comCupom = { subtotal: 100, delivery_fee: 10, coupon_discount: 2, coupon_code: 'X' };
  assert.equal(calcularValorPagamento(comCupom, 'pix', { descontoPixPercent: 5, cupom: SO_PIX }).total, 108);
});

test('pedido com cupom só no cartão: Pix recusado, cartão cobra com o cupom', () => {
  const pedido = { subtotal: 100, delivery_fee: 10, coupon_discount: 10, coupon_code: 'CARTAO' };
  const pix = calcularValorPagamento(pedido, 'pix', { descontoPixPercent: 5, cupom: SO_CARTAO });
  assert.equal(pix.permitido, false);
  assert.equal(pix.mensagem, MSG_SO_CARTAO);
  assert.equal(calcularValorPagamento(pedido, 'cartao', { cupom: SO_CARTAO }).total, 100);
});

test('pedido com cupom e sem informação do cupom: vale o padrão (só Pix), cartão recusado', () => {
  const pedido = { subtotal: 100, delivery_fee: 0, coupon_discount: 10, coupon_code: 'SUMIU' };
  assert.equal(calcularValorPagamento(pedido, 'cartao', {}).permitido, false);
  assert.equal(calcularValorPagamento(pedido, 'pix', {}).total, 90);
});

test('trocar Pix -> cartão no mesmo pedido não leva o desconto Pix (total reescrito é ignorado)', () => {
  const pedido = { subtotal: 100, delivery_fee: 30, coupon_discount: 0, total: 130 };
  const pix = calcularValorPagamento(pedido, 'pix', { descontoPixPercent: 5 });
  assert.equal(pix.total, 125);
  // processPix grava total = 125; o cartão continua 130 e um novo Pix continua 125
  const depoisDoPix = { ...pedido, total: pix.total };
  assert.equal(calcularValorPagamento(depoisDoPix, 'cartao', {}).total, 130);
  assert.equal(calcularValorPagamento(depoisDoPix, 'pix', { descontoPixPercent: 5 }).total, 125);
});

test('forma de pagamento desconhecida não tem valor', () => {
  const r = calcularValorPagamento({ subtotal: 10, delivery_fee: 0, coupon_discount: 0 }, 'boleto', {});
  assert.equal(r.permitido, false);
  assert.equal(r.mensagem, 'Forma de pagamento inválida.');
});

test('valores sempre em centavos e nunca negativos', () => {
  for (const subtotal of [0.01, 9.99, 33.33, 123.45, 999.99]) {
    for (const forma of ['pix', 'cartao']) {
      const r = calcularValorPagamento({ subtotal, delivery_fee: 7.77, coupon_discount: 0 }, forma, { descontoPixPercent: 5 });
      assert.equal(Math.round(r.total * 100) / 100, r.total);
      assert.equal(Math.round(r.descontoPix * 100) / 100, r.descontoPix);
    }
  }
  const r = calcularValorPagamento({ subtotal: 20, delivery_fee: 5, coupon_discount: 50, coupon_code: 'X' }, 'cartao', { cupom: PIX_E_CARTAO });
  assert.equal(r.total, 5, 'cupom maior que os produtos não come o frete');
});
