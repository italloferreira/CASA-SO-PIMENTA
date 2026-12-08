import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { pool } from '../src/database/connection.js';
import { getCart, addItem, removeItem, mergeGuestCart } from '../src/controllers/cartController.js';

/* Carrinho salvo no servidor (/api/cart): a identidade do item é tipo + id. Produto N e kit N (mesmo
   número) são itens diferentes ao somar, remover e ao juntar o carrinho do visitante com o da conta.
   Chama o controller direto, com o banco de verdade. Cria produto, kit e usuário próprios (com o
   MESMO id no produto e no kit) e apaga tudo no fim. */

const N = 900000 + crypto.randomInt(0, 90000);
const SUFIXO = String(Date.now()).slice(-7);
let usuario = null;
const tokens = [];

async function chamar(handler, { body = {}, params = {}, user = null, token = null } = {}) {
  const req = { body, params, query: {}, headers: {}, user, cookies: token ? { csp_cart_token: token } : {} };
  const res = {
    statusCode: 200, body: undefined, cookies: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    cookie(nome, valor) { this.cookies[nome] = valor; return this; },
    clearCookie(nome) { this.cookies[nome] = null; return this; }
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, cookies: res.cookies };
}

const resumo = (cart) => cart.items.map((i) => i.type + ':' + (i.product_id || i.kit_id) + 'x' + i.quantity).sort();

before(async () => {
  await pool.query(
    "INSERT INTO products (id, name, slug, price, stock, is_active) VALUES ($1, 'Produto Teste Carrinho', $2, 10, true, 1)",
    [N, 'produto-teste-carrinho-' + SUFIXO]
  );
  await pool.query(
    "INSERT INTO kits (id, name, slug, price, stock, is_active) VALUES ($1, 'Kit Teste Carrinho', $2, 50, true, 1)",
    [N, 'kit-teste-carrinho-' + SUFIXO]
  );
  const u = await pool.query(
    "INSERT INTO users (name, email, password, role) VALUES ('Teste Carrinho', $1, 'x', 'customer') RETURNING id",
    ['carrinho.' + SUFIXO + '@teste.com']
  );
  usuario = { id: u.rows[0].id, role: 'customer' };
});

after(async () => {
  await pool.query('DELETE FROM carts WHERE user_id = $1 OR cart_token = ANY($2::text[])', [usuario ? usuario.id : null, tokens]);
  await pool.query('DELETE FROM cart_items WHERE product_id = $1 OR kit_id = $1', [N]);
  await pool.query('DELETE FROM products WHERE id = $1', [N]);
  await pool.query('DELETE FROM kits WHERE id = $1', [N]);
  if (usuario) await pool.query('DELETE FROM users WHERE id = $1', [usuario.id]);
  await pool.end();
});

test('visitante: produto N e kit N viram dois itens; somar o produto não mexe no kit', async () => {
  const token = 'tst-carrinho-' + crypto.randomUUID();
  tokens.push(token);
  let r = await chamar(addItem, { body: { product_id: N, quantity: 1 }, token });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await chamar(addItem, { body: { kit_id: N, quantity: 1 }, token });
  r = await chamar(addItem, { body: { product_id: String(N), quantity: 2 }, token });
  assert.deepEqual(resumo(r.body.cart), ['kit:' + N + 'x1', 'product:' + N + 'x3']);

  // remover o kit deixa o produto
  const kit = r.body.cart.items.find((i) => i.type === 'kit');
  r = await chamar(removeItem, { params: { id: String(kit.id) }, token });
  assert.equal(r.status, 200);
  assert.deepEqual(resumo(r.body.cart), ['product:' + N + 'x3']);
});

test('conta: juntar o carrinho do visitante soma cada item no do mesmo tipo', async () => {
  const token = 'tst-carrinho-' + crypto.randomUUID();
  tokens.push(token);
  await chamar(addItem, { body: { kit_id: N, quantity: 1 }, user: usuario });
  await chamar(addItem, { body: { product_id: N, quantity: 1 }, token });
  await chamar(addItem, { body: { kit_id: N, quantity: 2 }, token });

  const r = await chamar(mergeGuestCart, { user: usuario, token });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(resumo(r.body.cart), ['kit:' + N + 'x3', 'product:' + N + 'x1']);
  const conta = await chamar(getCart, { user: usuario });
  assert.deepEqual(resumo(conta.body.cart), ['kit:' + N + 'x3', 'product:' + N + 'x1']);
});

test('ids inválidos ou os dois juntos: 400', async () => {
  const token = 'tst-carrinho-' + crypto.randomUUID();
  tokens.push(token);
  for (const body of [{}, { product_id: N, kit_id: N }, { product_id: 'abc' }, { kit_id: -1 }, { product_id: 1.5 }]) {
    const r = await chamar(addItem, { body, token });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});
