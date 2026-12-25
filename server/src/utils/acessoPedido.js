import crypto from 'crypto';

/* Compra sem conta: chave secreta de cada pedido de visitante.

   Os números de pedido são sequenciais (101, 102...): sem uma chave, qualquer pessoa poderia ver ou
   pagar o pedido de outra trocando o número. Cada pedido de visitante ganha um "nonce" aleatório
   (orders.guest_access_nonce) e a chave é HMAC-SHA256(segredo do servidor, "<id>.<nonce>"):
   - o banco não guarda a chave (vazou o banco, não vazaram os links);
   - o servidor recria a chave quando precisa (e-mail de confirmação e de mudança de status);
   - trocar o nonce invalida os links daquele pedido.
   A chave vai no cabeçalho X-Chave-Pedido (nunca na URL da API: não aparece em log nem em Referer).
   No site ela fica depois do "#" do link (/site/pages/pedidos/detalhe/index.html?id=<id>#chave=<chave>),
   parte que o navegador nunca envia a servidor nenhum. */

export const CABECALHO_CHAVE = 'X-Chave-Pedido';
const FORMATO_CHAVE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes em base64url

function chaveMestra() {
  const segredo = process.env.PEDIDO_LINK_SECRET || process.env.JWT_SECRET;
  if (!segredo) throw new Error('JWT_SECRET (ou PEDIDO_LINK_SECRET) não configurado.');
  // separação de domínio: a mesma JWT_SECRET nunca assina duas coisas iguais
  return crypto.createHmac('sha256', segredo).update('casa-so-pimenta:acesso-pedido-visitante:v1').digest();
}

export function novoNonce() {
  return crypto.randomBytes(16).toString('base64url');
}

export function chaveDoPedido(orderId, nonce) {
  return crypto.createHmac('sha256', chaveMestra()).update(String(orderId) + '.' + String(nonce)).digest('base64url');
}

/* A chave recebida é a deste pedido? Comparação em tempo constante. */
export function chaveConfere(order, chave) {
  if (!order || !order.guest_access_nonce || typeof chave !== 'string' || !FORMATO_CHAVE.test(chave)) return false;
  const esperada = Buffer.from(chaveDoPedido(order.id, order.guest_access_nonce));
  const recebida = Buffer.from(chave);
  return esperada.length === recebida.length && crypto.timingSafeEqual(esperada, recebida);
}

export function chaveDaRequisicao(req) {
  const valor = req && typeof req.get === 'function'
    ? req.get(CABECALHO_CHAVE)
    : req && req.headers ? req.headers[CABECALHO_CHAVE.toLowerCase()] : undefined;
  return typeof valor === 'string' ? valor.trim() : '';
}

/* Quem pode pagar e consultar o pedido:
   - admin: qualquer pedido;
   - pedido de conta (user_id): só o dono, logado;
   - pedido de visitante (com nonce): quem tem a chave (link do e-mail ou da tela de confirmação), mesmo
     depois de o pedido ser juntado a uma conta;
   - pedido antigo sem dono e sem nonce: qualquer cliente logado (a regra de antes da compra sem conta).
   Devolve 'ok', 'sessao' (precisa estar logado: sessão vencida ou ausente) ou 'negado'. */
export function acessoAoPedido(req, order) {
  const user = req && req.user;
  if (user && user.role === 'admin') return 'ok';
  // pedido feito sem conta e depois juntado a uma conta: o link do e-mail (com a chave) continua valendo
  if (order.guest_access_nonce && chaveConfere(order, chaveDaRequisicao(req))) return 'ok';
  if (order.user_id) {
    if (!user) return 'sessao';
    return Number(order.user_id) === Number(user.id) ? 'ok' : 'negado';
  }
  if (order.guest_access_nonce) return chaveConfere(order, chaveDaRequisicao(req)) ? 'ok' : 'negado';
  return user ? 'ok' : 'sessao';
}

/* Endereço do site (sem barra no fim): FRONTEND_URL pode vir como a home (.../site/pages/index.html). */
export function enderecoDoSite() {
  const base = String(process.env.FRONTEND_URL || 'http://localhost:3333').trim();
  return base.replace(/\/site\/pages\/index\.html$/, '').replace(/\/+$/, '');
}

/* Link "Acompanhar pedido": com chave para visitante; sem chave (página pede login) para pedido de conta. */
export function linkAcompanharPedido(order) {
  const base = enderecoDoSite() + '/site/pages/pedidos/detalhe/index.html?id=' + Number(order.id);
  if (!order.guest_access_nonce) return base;
  return base + '#chave=' + chaveDoPedido(order.id, order.guest_access_nonce);
}
