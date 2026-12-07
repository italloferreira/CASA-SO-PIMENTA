// Endereços das páginas de produto e de kit no site.
//
// Endereço amigável: /produto/<slug> e /kit/<slug> (rewrites do vercel.json para as páginas de detalhe).
// Só vira endereço amigável o slug "limpo" (letras minúsculas, números e hífens, sem ser só números,
// até 200 caracteres), que vai na URL sem precisar de codificação. Slug digitado à mão com outros
// caracteres continua no endereço antigo, que sempre funciona: /site/pages/.../detalhe/index.html?id=<id>.
//
// É a mesma regra de caminhoDetalhe() em site/assets/js/config.js (o site monta os links e o canonical;
// a API monta o sitemap e o feed do Google). site/test/verify-urls-amigaveis.test.js confere que as duas batem.

export const SLUG_AMIGAVEL = /^(?!\d+$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

const PAGINA_PRODUTO = '/site/pages/produtos/detalhe/index.html';
const PAGINA_KIT = '/site/pages/kits/detalhe/index.html';

export function slugAmigavel(slug) {
  return typeof slug === 'string' && slug.length <= 200 && SLUG_AMIGAVEL.test(slug);
}

// item: { id, slug }
export function caminhoProduto(item) {
  return slugAmigavel(item.slug) ? '/produto/' + item.slug : PAGINA_PRODUTO + '?id=' + encodeURIComponent(item.id);
}

export function caminhoKit(item) {
  return slugAmigavel(item.slug) ? '/kit/' + item.slug : PAGINA_KIT + '?id=' + encodeURIComponent(item.id);
}
