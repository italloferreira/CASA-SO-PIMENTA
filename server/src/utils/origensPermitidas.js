// Origens (sites) que podem chamar a API pelo navegador (CORS).
//
// ALLOWED_ORIGINS: lista exata, separada por vírgula (ex.: https://www.casasopimenta.com.br).
// ALLOWED_ORIGIN_PATTERNS: opcional, para o ambiente de TESTE. Padrões com "*" no lugar de um pedaço
//   do endereço, separados por vírgula. Cada "*" vale só letras, números e "-" (nunca "." nem "/"),
//   então o padrão não escapa para outro domínio. Ex. para os previews da Vercel deste projeto:
//   https://casa-so-pimenta-e-commerce-*-itallos-projects-4cf1d2d3.vercel.app
//   Na API de produção, deixe vazio.

function lista(valor) {
  return String(valor || '')
    .split(',')
    .map(function (o) { return o.trim(); })
    .filter(Boolean);
}

// "https://projeto-*-time.vercel.app" -> /^https:\/\/projeto-[a-z0-9-]+-time\.vercel\.app$/i
export function padraoParaRegex(padrao) {
  const partes = String(padrao).split('*').map(function (p) {
    return p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  });
  return new RegExp('^' + partes.join('[a-z0-9-]+') + '$', 'i');
}

export function criarVerificadorDeOrigem({ allowedOrigins, allowedOriginPatterns, nodeEnv } = {}) {
  const exatas = lista(allowedOrigins);
  const padroes = lista(allowedOriginPatterns)
    // só https: um padrão nunca libera origem sem TLS
    .filter(function (p) { return /^https:\/\/[^/]+$/i.test(p); })
    .map(padraoParaRegex);

  return function origemPermitida(origin) {
    if (!origin) return true; // sem Origin: curl, servidor a servidor, mesmo site
    if (exatas.indexOf(origin) !== -1) return true;
    if (padroes.some(function (r) { return r.test(origin); })) return true;
    return nodeEnv !== 'production';
  };
}
