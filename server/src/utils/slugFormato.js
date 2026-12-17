/* Formato dos endereços (slugs) de produtos e kits: regras puras, sem banco (usadas pela API,
   pelos testes do site e iguais às do admin de kits). */

// mesmo formato aceito por idOuSlug (letras/números/-/_), nunca só dígitos (esses são sempre id)
const SLUG_ACEITO = /^[A-Za-z0-9_-]{1,255}$/;

// "Kit Churrasco Completo" -> "kit-churrasco-completo" (minúsculas, sem acentos, só letras, números e
// hífens, até 80 caracteres). Só dígitos ganha o prefixo ("kit-2024"); vazio vira o próprio prefixo.
export function gerarSlug(texto, prefixo) {
  const base = prefixo || 'item';
  const slug = String(texto || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
  if (!slug) return base;
  return /^\d+$/.test(slug) ? base + '-' + slug : slug;
}

/* Endereço digitado pelo admin. Um endereço que a API já aceita fica como está (inclusive os antigos com
   maiúsculas ou "_", para não mudar sozinho o link de quem só salvou o item); qualquer outro texto
   ("Kit de Natal", "kit/natal", "ção") vira o formato limpo. Vazio, null ou undefined: ''. */
export function normalizarSlugInformado(valor, prefixo) {
  if (valor === undefined || valor === null) return '';
  const texto = String(valor).trim();
  if (!texto) return '';
  if (SLUG_ACEITO.test(texto) && !/^\d+$/.test(texto)) return texto;
  return gerarSlug(texto, prefixo);
}
