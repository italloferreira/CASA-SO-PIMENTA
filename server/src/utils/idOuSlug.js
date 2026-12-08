// Produtos e kits podem ser pedidos à API pelo id (só dígitos) ou pelo slug (endereço amigável do
// site: /produto/<slug> e /kit/<slug>). Um slug nunca é só dígitos: esses são sempre lidos como id.
//
// Devolve { campo: 'id' | 'slug', valor } ou null quando o valor não serve como nenhum dos dois
// (id maior que o INTEGER do Postgres, caracteres fora de letras/números/-/_, vazio ou longo demais).

const ID = /^\d{1,9}$/; // até 9 dígitos: cabe no INTEGER do Postgres
const SLUG = /^[A-Za-z0-9_-]{1,255}$/;

export function idOuSlug(valor) {
  const texto = typeof valor === 'string' ? valor : String(valor ?? '');
  if (/^\d+$/.test(texto)) return ID.test(texto) ? { campo: 'id', valor: Number(texto) } : null;
  return SLUG.test(texto) ? { campo: 'slug', valor: texto } : null;
}
