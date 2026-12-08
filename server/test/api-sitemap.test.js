import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caminhoProduto, caminhoKit } from '../src/utils/enderecosSite.js';

const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';

async function getSitemap() {
  const res = await fetch(API_BASE + '/api/sitemap.xml');
  assert.equal(res.status, 200, 'GET /api/sitemap.xml deve retornar 200');
  assert.match(res.headers.get('content-type'), /xml/);
  const xml = await res.text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
}

test('sitemap lista home, categorias e produtos ativos', async () => {
  const locs = await getSitemap();
  assert.ok(locs.includes('https://www.casasopimenta.com.br/site/pages/index.html'));
  assert.ok(locs.includes('https://www.casasopimenta.com.br/site/pages/produtos/molhos/index.html'));
  assert.ok(locs.some(l => l.startsWith('https://www.casasopimenta.com.br/produto/')), 'deve ter páginas de produto');
});

test('produtos e kits ativos entram pelo endereço amigável (/produto/<slug>, /kit/<slug>)', async () => {
  const locs = await getSitemap();
  const produtos = (await (await fetch(API_BASE + '/api/products?limit=1000')).json()).products;
  const kits = await (await fetch(API_BASE + '/api/kits?active=true')).json();
  assert.ok(produtos.length > 0 && kits.length > 0);
  for (const p of produtos) {
    assert.ok(locs.includes('https://www.casasopimenta.com.br' + caminhoProduto(p)), 'falta o produto ' + p.id + ' (' + p.slug + ')');
  }
  for (const k of kits) {
    assert.ok(locs.includes('https://www.casasopimenta.com.br' + caminhoKit(k)), 'falta o kit ' + k.id + ' (' + k.slug + ')');
  }
  // o catálogo de teste só tem slugs limpos: nenhum produto ou kit fica no endereço antigo
  assert.ok(!locs.some(l => l.includes('/detalhe/index.html')), 'detalhe por ?id= não deveria aparecer');
});

test('sitemap não expõe páginas privadas nem redirecionamentos', async () => {
  const locs = await getSitemap();
  const proibidas = ['/admin/', '/checkout/', '/conta/', '/login/', '/pedidos/', '/404/', '/produtos/pimentas/'];
  for (const loc of locs) {
    for (const p of proibidas) assert.ok(!loc.includes(p), loc + ' não deveria estar no sitemap');
  }
});

test('sitemap não repete URLs', async () => {
  const locs = await getSitemap();
  assert.equal(new Set(locs).size, locs.length);
});
