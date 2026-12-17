import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { instalarLinksEFotos } from './helpers/config-links.js';

/* Endereço antigo de produto/kit (o admin trocou o endereço): a página abre o item pelo histórico da API
   e a barra do navegador passa a mostrar o endereço atual (atualizarEnderecoNaBarra, config.js).
   Também confere o campo "Endereço do kit no site" do admin de kits. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');

function contexto({ host = 'www.casasopimenta.com.br', pathname = '/', search = '', hash = '', semHistory = false } = {}) {
  const trocas = [];
  const ctx = {
    AMBIENTE: host === 'www.casasopimenta.com.br' ? 'producao' : 'local',
    location: { hostname: host, pathname, search, hash },
    history: semHistory ? undefined : {
      state: { antes: 1 },
      replaceState(estado, titulo, url) { trocas.push({ estado, url }); }
    },
    console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  instalarLinksEFotos(ctx);
  return { ctx, trocas };
}

test('endereço antigo de kit: a barra passa a mostrar /kit/<slug atual>, mantendo ?utm e #', () => {
  const { ctx, trocas } = contexto({ pathname: '/kit/teste-natal', search: '?utm_source=story', hash: '#fotos' });
  const trocou = ctx.atualizarEnderecoNaBarra('kit', { id: 5, slug: 'kit-de-natal' });
  assert.equal(trocou, true);
  assert.equal(trocas.length, 1);
  assert.equal(trocas[0].url, '/kit/kit-de-natal?utm_source=story#fotos');
  assert.deepEqual(trocas[0].estado, { antes: 1 }, 'mantém o estado do histórico');
});

test('endereço antigo de produto: a barra passa a mostrar /produto/<slug atual>', () => {
  const { ctx, trocas } = contexto({ pathname: '/produto/molho-velho/' });
  assert.equal(ctx.atualizarEnderecoNaBarra('produto', { id: 9, slug: 'molho-novo' }), true);
  assert.equal(trocas[0].url, '/produto/molho-novo');
});

test('endereço já atual (com ou sem barra no fim, com acento codificado) não mexe na barra', () => {
  for (const pathname of ['/kit/kit-de-natal', '/kit/kit-de-natal/']) {
    const { ctx, trocas } = contexto({ pathname });
    assert.equal(ctx.atualizarEnderecoNaBarra('kit', { id: 5, slug: 'kit-de-natal' }), false, pathname);
    assert.equal(trocas.length, 0, pathname);
  }
});

test('endereço por id (?id=), slug não amigável, fora da Vercel ou sem history: não mexe na barra', () => {
  const casos = [
    [{ pathname: '/site/pages/kits/detalhe/index.html', search: '?id=5' }, { id: 5, slug: 'kit-de-natal' }],
    [{ pathname: '/kit/kit-velho' }, { id: 5, slug: 'Kit De Natal' }],
    [{ pathname: '/kit/kit-velho' }, { id: 5, slug: '2024' }],
    [{ pathname: '/kit/kit-velho', host: 'localhost' }, { id: 5, slug: 'kit-de-natal' }],
    [{ pathname: '/kit/kit-velho', semHistory: true }, { id: 5, slug: 'kit-de-natal' }],
    [{ pathname: '/kit/kit-velho' }, null]
  ];
  for (const [onde, item] of casos) {
    const { ctx, trocas } = contexto(onde);
    assert.equal(ctx.atualizarEnderecoNaBarra('kit', item), false, JSON.stringify(onde));
    assert.equal(trocas.length, 0, JSON.stringify(onde));
  }
});

test('preview *.vercel.app também troca o endereço antigo', () => {
  const { ctx, trocas } = contexto({ host: 'casa-so-pimenta-git-x.vercel.app', pathname: '/kit/kit-velho' });
  assert.equal(ctx.atualizarEnderecoNaBarra('kit', { id: 5, slug: 'kit-novo' }), true);
  assert.equal(trocas[0].url, '/kit/kit-novo');
});

test('páginas de detalhe chamam atualizarEnderecoNaBarra com o item carregado', () => {
  assert.match(ler('assets/js/detalhe-kit.js'), /atualizarEnderecoNaBarra\('kit', kit\)/);
  assert.match(ler('assets/js/detalhe.js'), /atualizarEnderecoNaBarra\('produto', produto\)/);
});

/* ---------------------------------------------------------------- admin de kits */

function carregarAdminKits() {
  const fonte = ler('pages/admin/assets/js/kits.js');
  const inicio = fonte.indexOf('function slugDoKit(');
  const fim = fonte.indexOf('function atualizarPreviaSlug(');
  assert.ok(inicio > -1 && fim > inicio, 'kits.js tem slugDoKit antes de atualizarPreviaSlug');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fonte.slice(inicio, fim), ctx);
  return { ctx, fonte };
}

test('admin de kits: slugDoKit segue a mesma regra do servidor', async () => {
  const { gerarSlug } = await import('../../server/src/utils/slugFormato.js');
  const { ctx } = carregarAdminKits();
  for (const nome of ['Kit de Natal', '  Kit Pães & Geleias (Natal)!  ', 'Açaí, Pequi e Pimenta', '2024', 'Kit ' + 'muito '.repeat(40)]) {
    assert.equal(ctx.slugDoKit(nome), gerarSlug(nome, 'kit'), nome);
  }
  assert.equal(ctx.slugDoKit('!!!'), '', 'nada aproveitável: campo vazio (o servidor gera do nome)');
});

test('admin de kits: campo de endereço, prévia e regras de envio', () => {
  const html = ler('pages/admin/kits/index.html');
  assert.match(html, /id="kitSlug"/);
  assert.match(html, /id="kitSlugPrevia"/);
  assert.match(html, /link antigo continua funcionando/);
  const { fonte } = carregarAdminKits();
  // kit existente nunca troca o endereço sozinho ao mudar o nome
  assert.match(fonte, /getElementById\('kitSlug'\)\.dataset\.autofilled = 'false'/);
  // kit novo só manda slug se o admin editou; existente sempre manda o do campo
  assert.match(fonte, /if \(id \|\| campoSlug\.dataset\.autofilled === 'false'\)/);
  // erro do servidor (endereço em uso) aparece para o admin
  assert.match(fonte, /showToast\(\(err && err\.message\) \|\| 'Erro ao salvar kit\.'/);
});

test('admin de produtos: produto existente não troca o endereço ao mudar o nome', () => {
  const fonte = ler('pages/admin/assets/js/produtos.js');
  assert.match(fonte, /getElementById\('prodSlug'\)\.dataset\.autofilled = 'false'/);
  assert.match(fonte, /delete document\.getElementById\('prodSlug'\)\.dataset\.autofilled/);
  assert.match(ler('pages/admin/produtos/index.html'), /id="prodSlugHint"/);
});
