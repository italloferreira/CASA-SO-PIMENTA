/* Cookie de sessão (csp_admin_token, httpOnly), criado no login junto com o token da resposta.

   Hoje o site (www.casasopimenta.com.br) e a API (casa-so-pimenta-api.onrender.com) são sites
   diferentes: o navegador não manda o cookie SameSite=Lax nas chamadas do site para a API e o site
   usa o token do localStorage. Com a API em api.casasopimenta.com.br (mesmo site), o cookie passa a
   ir junto nas chamadas com credentials: 'include'. Passo a passo no README ("API no subdomínio").

   Variáveis (todas opcionais; vazias = o comportamento de sempre):
   - COOKIE_DOMAIN: atributo Domain. Vazio = o cookie fica só no host da API (recomendado: o site
     chama a API direto, então não precisa do cookie em mais nenhum endereço). Com
     "casasopimenta.com.br" ele iria também para o site na Vercel e qualquer outro subdomínio.
     Só o nome do domínio: sem https://, sem barra, sem porta.
   - COOKIE_SAMESITE: lax (padrão), strict ou none. Com none o cookie vai em chamadas de QUALQUER
     site (proteção contra CSRF a menos) e o navegador exige Secure: não use em produção.
   - COOKIE_SECURE: true/false. Vazio = true em produção e false fora dela (localhost sem https).
     Em produção é sempre true: "false" é ignorado. */

export const COOKIE_SESSAO = 'csp_admin_token';
export const DURACAO_SESSAO_MS = 7 * 24 * 60 * 60 * 1000;

const SAMESITE_VALIDOS = ['lax', 'strict', 'none'];
// nome de domínio: rótulos de letras, números e "-", separados por ponto, com pelo menos um ponto
const FORMATO_DOMINIO = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function textoDe(valor) {
  return String(valor === undefined || valor === null ? '' : valor).trim();
}

/* Lê as variáveis e devolve { opcoes, avisos }. opcoes vai para res.cookie (com maxAge) e
   res.clearCookie (o navegador só apaga o cookie com o mesmo Domain e Path). */
export function configCookieSessao(env = process.env) {
  const producao = env.NODE_ENV === 'production';
  const avisos = [];

  let sameSite = textoDe(env.COOKIE_SAMESITE).toLowerCase();
  if (!sameSite) sameSite = 'lax';
  else if (!SAMESITE_VALIDOS.includes(sameSite)) {
    avisos.push('COOKIE_SAMESITE="' + env.COOKIE_SAMESITE + '" inválido (use lax, strict ou none): usando lax.');
    sameSite = 'lax';
  }

  const secureTexto = textoDe(env.COOKIE_SECURE).toLowerCase();
  let secure = producao;
  if (secureTexto === 'true') secure = true;
  else if (secureTexto === 'false') {
    if (producao) avisos.push('COOKIE_SECURE=false ignorado em produção: o cookie de sessão é sempre Secure.');
    else secure = false;
  } else if (secureTexto) {
    avisos.push('COOKIE_SECURE="' + env.COOKIE_SECURE + '" inválido (use true ou false): usando ' + secure + '.');
  }
  if (sameSite === 'none') {
    if (!secure) avisos.push('COOKIE_SAMESITE=none exige Secure: cookie marcado como Secure.');
    secure = true;
    if (producao) avisos.push('COOKIE_SAMESITE=none em produção: o cookie vai em chamadas de qualquer site. Prefira lax.');
  }

  const opcoes = { httpOnly: true, secure, sameSite, path: '/' };

  const dominioTexto = textoDe(env.COOKIE_DOMAIN).toLowerCase().replace(/^\./, '');
  if (dominioTexto) {
    if (FORMATO_DOMINIO.test(dominioTexto)) opcoes.domain = dominioTexto;
    else avisos.push('COOKIE_DOMAIN="' + env.COOKIE_DOMAIN + '" inválido (só o domínio, ex.: casasopimenta.com.br): cookie só no host da API.');
  }

  return { opcoes, avisos };
}

// resumo para o log de boot (sem segredo nenhum)
export function resumoCookieSessao(opcoes) {
  return 'cookie de sessão: ' + (opcoes.domain ? 'Domain=' + opcoes.domain : 'só no host da API') +
    ', SameSite=' + opcoes.sameSite + ', Secure=' + (opcoes.secure ? 'sim' : 'não') + ', HttpOnly';
}

export function gravarCookieSessao(res, token, env = process.env) {
  const { opcoes } = configCookieSessao(env);
  res.cookie(COOKIE_SESSAO, token, Object.assign({}, opcoes, { maxAge: DURACAO_SESSAO_MS }));
}

export function apagarCookieSessao(res, env = process.env) {
  const { opcoes } = configCookieSessao(env);
  res.clearCookie(COOKIE_SESSAO, opcoes);
}
