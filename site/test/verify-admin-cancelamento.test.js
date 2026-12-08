import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/* Painel de pedidos: o selo de "Cancelado" mostra por que o pedido foi cancelado (orders.cancel_reason),
   por exemplo o Pix que venceu sem pagamento e foi cancelado sozinho. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const status = await import(pathToFileURL(path.resolve(__dirname, '../pages/admin/assets/js/pedidos-status.js')).href);

test('admin: cancelado mostra o motivo e quando; sem motivo (pedido antigo) fica só "Cancelado"', () => {
  const html = status.htmlSeloFinal({ id: 1, status: 'cancelled', delivery_type: 'pickup', cancel_reason: 'pix_vencido', cancelled_at: '2026-12-01T15:30:00Z' });
  assert.match(html, /badge-danger">Cancelado<\/span>/);
  assert.match(html, /<small class="status-final-detalhe">Pix vencido sem pagamento · \d{2}\/\d{2}, \d{2}:\d{2}<\/small>/);
  assert.match(status.htmlSeloFinal({ id: 2, status: 'cancelled', cancel_reason: 'cliente' }), /Cancelado pelo cliente<\/small>/);
  assert.match(status.htmlSeloFinal({ id: 3, status: 'cancelled', cancel_reason: 'pagamento_estornado' }), /Pagamento estornado/);
  assert.doesNotMatch(status.htmlSeloFinal({ id: 4, status: 'cancelled' }), /status-final-detalhe/);
  assert.doesNotMatch(status.htmlSeloFinal({ id: 5, status: 'cancelled', cancel_reason: '__proto__' }), /status-final-detalhe/);
  // retirado continua como antes
  assert.match(status.htmlSeloFinal({ id: 6, status: 'withdrawn', withdrawn_at: '2026-12-01T15:30:00Z' }), /Código validado/);
  assert.equal(status.motivoCancelamento({ status: 'confirmed', cancel_reason: 'admin' }), '');
});
