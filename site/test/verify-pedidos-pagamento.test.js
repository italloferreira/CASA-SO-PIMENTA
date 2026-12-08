import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* "Meus pedidos" (pedidos.js) e o detalhe do pedido (detalhe-pedido.js): a situação do pagamento
   que o cliente vê. Pagamento em conferência nunca aparece como "Aguardando pagamento" (o cliente
   pagaria de novo); Pix vencido/cancelado, cartão em análise e o motivo do cancelamento aparecem
   claros. Roda os dois arquivos de verdade com DOM e API simulados. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ler = (rel) => readFileSync(path.resolve(__dirname, '..', rel), 'utf-8');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

const BASE = {
  id: 12, status: 'pending', payment_status: 'pending', payment_method: 'pix', delivery_type: 'pickup',
  total: 42, subtotal: 42, created_at: '2026-10-20T12:00:00Z', items: [{ item_name: 'Pimenta', quantity: 2, total: 42 }]
};
const pedido = (campos) => Object.assign({}, BASE, campos);
const daquiA = (min) => new Date(Date.now() + min * 60000).toISOString();

function elementoFake() {
  return { innerHTML: '', textContent: '', style: {}, addEventListener() {} };
}

async function renderizar(arquivo, resposta) {
  let aoCarregar = null;
  const conteudo = elementoFake();
  const ctx = {
    document: {
      addEventListener(t, fn) { if (t === 'DOMContentLoaded') aoCarregar = fn; },
      getElementById: (id) => (id === 'pedidosLista' || id === 'detalheConteudo' ? conteudo : elementoFake())
    },
    location: { search: '?id=12', pathname: '/site/pages/pedidos/' },
    URLSearchParams,
    localStorage: { getItem: (k) => (k === 'csp_admin_user' ? JSON.stringify({ name: 'Ana', token: 'tk' }) : null) },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(resposta) }),
    API_BASE_URL: 'http://api.teste'
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler(arquivo), ctx);
  aoCarregar();
  await tick();
  return conteudo.innerHTML;
}

const lista = (p) => renderizar('assets/js/pedidos.js', { orders: [p] });
const detalhe = (p) => renderizar('assets/js/detalhe-pedido.js', p);

// texto sem tags, para comparar o que o cliente lê
const texto = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&middot;/g, '·').replace(/\s+/g, ' ');

test('pagamento em conferência: "Pagamento em conferência" com o aviso de falar com a loja (nunca "Aguardando pagamento")', async () => {
  for (const status of ['pending', 'confirmed', 'cancelled']) {
    const p = pedido({ status, payment_review: 'valor_divergente', payment_status: status === 'confirmed' ? 'paid' : 'pending' });
    const l = await lista(p);
    assert.match(texto(l), /PIX · Pagamento em conferência/, status);
    assert.doesNotMatch(l, /Aguardando pagamento/);
    assert.match(l, /title="[^"]*fale com a loja/);
    const d = await detalhe(p);
    assert.match(texto(d), /Status do Pagamento Pagamento em conferência/);
    assert.match(texto(d), /Pagamento em conferência\. Recebemos um pagamento deste pedido e a loja está conferindo\. Não é preciso pagar de novo\. Se tiver dúvida, fale com a loja\./);
    assert.doesNotMatch(d, /Aguardando pagamento/);
  }
});

test('Pix vencido e cancelado pela rotina: "Pix vencido", motivo e convite para um novo pedido', async () => {
  const p = pedido({ status: 'cancelled', payment_status: 'cancelled', payment_mp_status: 'expired', cancel_reason: 'pix_vencido', pix_expires_at: daquiA(-90) });
  assert.match(texto(await lista(p)), /PIX · Pix vencido/);
  const d = texto(await detalhe(p));
  assert.match(d, /Status do Pagamento Pix vencido/);
  assert.match(d, /Motivo do cancelamento Pix vencido sem pagamento/);
  assert.match(d, /O Pix venceu sem pagamento e o pedido foi cancelado\. Para comprar estes itens, faça um novo pedido\./);
  assert.doesNotMatch(d, /Cancelar Pedido/);
});

test('backend antigo (sem cancel_reason): Pix expirado avisado pelo Mercado Pago também aparece como Pix vencido', async () => {
  const p = pedido({ status: 'cancelled', payment_status: 'cancelled', payment_mp_status: 'expired' });
  assert.match(texto(await lista(p)), /PIX · Pix vencido/);
  const d = texto(await detalhe(p));
  assert.match(d, /Status do Pagamento Pix vencido/);
  assert.doesNotMatch(d, /Motivo do cancelamento/, 'sem motivo gravado, não inventa um');
});

test('Pix que já venceu e ainda não foi cancelado: "Pix vencido"; ainda valendo: "Aguardando pagamento"', async () => {
  const vencido = pedido({ pix_expires_at: daquiA(-5), pix_order_id: 'ORD1' });
  assert.match(texto(await lista(vencido)), /PIX · Pix vencido/);
  assert.match(texto(await detalhe(vencido)), /O Pix venceu sem pagamento e o pedido vai ser cancelado/);

  const valendo = pedido({ pix_expires_at: daquiA(30), pix_order_id: 'ORD1' });
  assert.match(texto(await lista(valendo)), /PIX · Aguardando pagamento/);
  const d = texto(await detalhe(valendo));
  assert.match(d, /Status do Pagamento Aguardando pagamento/);
  assert.match(d, /Cancelar Pedido/);
});

test('cartão em análise no Mercado Pago: "Cartão em análise" (não pague de novo)', async () => {
  const p = pedido({ payment_method: 'cartao', payment_external_id: '123', payment_mp_status: 'in_process' });
  assert.match(texto(await lista(p)), /Cartão · Cartão em análise/);
  assert.match(texto(await detalhe(p)), /A resposta chega por e-mail; não é preciso pagar de novo\./);
  // recusado continua "Recusado"
  assert.match(texto(await lista(pedido({ payment_method: 'cartao', payment_status: 'rejected', payment_external_id: '1', payment_mp_status: 'rejected' }))), /Cartão · Recusado/);
});

test('cancelado pelo cliente sem pagar: "Não pago" (não "Aguardando pagamento") e o motivo', async () => {
  const p = pedido({ status: 'cancelled', cancel_reason: 'cliente' });
  assert.match(texto(await lista(p)), /PIX · Não pago/);
  const d = texto(await detalhe(p));
  assert.match(d, /Motivo do cancelamento Cancelado por você/);
  assert.doesNotMatch(d, /Aguardando pagamento/);
  assert.match(texto(await detalhe(pedido({ status: 'cancelled', payment_status: 'paid', cancel_reason: 'admin' }))), /Motivo do cancelamento Cancelado pela loja/);
});

test('pago e estornado seguem como antes; valor desconhecido do servidor vira texto', async () => {
  assert.match(texto(await lista(pedido({ status: 'confirmed', payment_status: 'paid' }))), /PIX · Pago/);
  assert.match(await lista(pedido({ status: 'confirmed', payment_status: 'paid' })), /badge-pagamento pago/);
  assert.match(texto(await lista(pedido({ status: 'cancelled', payment_status: 'refunded', cancel_reason: 'pagamento_estornado' }))), /PIX · Reembolsado/);
  const estranho = await lista(pedido({ payment_status: '<img src=x onerror=alert(1)>' }));
  assert.doesNotMatch(estranho, /<img src=x/);
  assert.doesNotMatch(await detalhe(pedido({ payment_status: '<img src=x onerror=alert(1)>' })), /<img src=x/);
});
