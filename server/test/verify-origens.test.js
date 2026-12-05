import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarVerificadorDeOrigem, padraoParaRegex } from '../src/utils/origensPermitidas.js';

/* CORS: lista exata (produção) e, só no ambiente de teste, padrões para os previews da Vercel. */

const PREVIEW = 'https://casa-so-pimenta-e-commerce-*-itallos-projects-4cf1d2d3.vercel.app';

test('produção: só as origens exatas (e pedidos sem Origin); nenhum preview', () => {
  const ok = criarVerificadorDeOrigem({
    allowedOrigins: 'https://www.casasopimenta.com.br, https://casasopimenta.com.br',
    nodeEnv: 'production'
  });
  assert.equal(ok('https://www.casasopimenta.com.br'), true);
  assert.equal(ok('https://casasopimenta.com.br'), true);
  assert.equal(ok(undefined), true, 'sem Origin: curl, servidor a servidor');
  assert.equal(ok('https://casa-so-pimenta-e-commerce-git-teste-itallos-projects-4cf1d2d3.vercel.app'), false);
  assert.equal(ok('https://evil.com'), false);
});

test('teste: o padrão libera os previews deste projeto e deste time', () => {
  const ok = criarVerificadorDeOrigem({ allowedOrigins: '', allowedOriginPatterns: PREVIEW, nodeEnv: 'production' });
  assert.equal(ok('https://casa-so-pimenta-e-commerce-git-claude-relaxed-planck-owub8c-itallos-projects-4cf1d2d3.vercel.app'), true);
  assert.equal(ok('https://casa-so-pimenta-e-commerce-h7k2m9xqz-itallos-projects-4cf1d2d3.vercel.app'), true);
  assert.equal(ok('https://CASA-SO-PIMENTA-E-COMMERCE-ABC-ITALLOS-PROJECTS-4CF1D2D3.VERCEL.APP'), true, 'maiúsculas');
});

test('teste: o padrão nunca escapa para outro domínio, outro time ou http', () => {
  const ok = criarVerificadorDeOrigem({ allowedOrigins: '', allowedOriginPatterns: PREVIEW, nodeEnv: 'production' });
  for (const ruim of [
    'https://casa-so-pimenta-e-commerce-abc-outro-time.vercel.app',
    'https://casa-so-pimenta-e-commerce-a.b-itallos-projects-4cf1d2d3.vercel.app', // "." no lugar do curinga
    'https://casa-so-pimenta-e-commerce-abc-itallos-projects-4cf1d2d3.vercel.app.evil.com',
    'https://x.casa-so-pimenta-e-commerce-abc-itallos-projects-4cf1d2d3.vercel.app',
    'https://casa-so-pimenta-e-commerce--itallos-projects-4cf1d2d3.vercel.app', // curinga vazio
    'http://casa-so-pimenta-e-commerce-abc-itallos-projects-4cf1d2d3.vercel.app',
    'https://casa-so-pimenta-e-commerce-abc-itallos-projects-4cf1d2d3.vercel.app/x',
    'https://casa-so-pimenta-e-commerce-abc-itallos-projects-4cf1d2d3.vercel.app:8443'
  ]) {
    assert.equal(ok(ruim), false, ruim);
  }
});

test('padrão sem https (ou com caminho) é ignorado', () => {
  const ok = criarVerificadorDeOrigem({
    allowedOrigins: '', allowedOriginPatterns: 'http://*.vercel.app, https://*.vercel.app/x, *', nodeEnv: 'production'
  });
  assert.equal(ok('http://abc.vercel.app'), false);
  assert.equal(ok('https://abc.vercel.app'), false);
  assert.equal(ok('https://qualquer.coisa'), false);
});

test('fora de produção continua aceitando qualquer origem (como antes)', () => {
  const ok = criarVerificadorDeOrigem({ allowedOrigins: 'http://localhost:5500', nodeEnv: 'development' });
  assert.equal(ok('http://localhost:5500'), true);
  assert.equal(ok('http://127.0.0.1:8080'), true);
});

test('padraoParaRegex escapa os caracteres especiais do endereço', () => {
  const r = padraoParaRegex('https://a.b-*.vercel.app');
  assert.equal(r.test('https://a.b-x1.vercel.app'), true);
  assert.equal(r.test('https://aXb-x1.vercel.app'), false, 'o "." é literal');
});
