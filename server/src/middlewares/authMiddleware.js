import jwt from 'jsonwebtoken';
import { COOKIE_SESSAO } from '../utils/cookieSessao.js';

/* =============================================
   SESSÃO (token de login, JWT de 7 dias)
   O token vem do cookie httpOnly csp_admin_token ou do cabeçalho Authorization: Bearer.
   Sessões revogadas: o token leva a versão das sessões do usuário (sv) e trocar a senha soma 1 em
   users.session_version; token com outra versão deixa de valer. Token sem sv (emitido antes desta
   versão) vale como versão 0, o valor inicial da coluna: ninguém é deslogado no deploy.
   Desempenho: a versão de cada usuário fica guardada aqui por CACHE_SESSAO_MS (uma consulta pela
   chave primária a cada 30 s por usuário ativo). A troca de senha limpa o cache deste processo na
   hora; com mais de uma instância da API, as outras percebem em até 30 s.
   ============================================= */

const CACHE_SESSAO_MS = 30 * 1000;
const CACHE_SESSAO_MAX = 10000;
const cacheSessao = new Map(); // id do usuário -> { promessa (versão; null = usuário não existe), ate }

// conexão carregada na primeira consulta: o middleware pode ser importado sem banco configurado
// (testes de rotas que simulam a consulta com usarConsultaDeSessaoSimulada)
async function consultarVersaoNoBanco(userId) {
  const { pool } = await import('../database/connection.js');
  const r = await pool.query('SELECT session_version FROM users WHERE id = $1', [userId]);
  if (r.rows.length === 0) return null;
  return Number(r.rows[0].session_version) || 0;
}

let consultarVersao = consultarVersaoNoBanco;

function versaoAtual(userId) {
  const agora = Date.now();
  const guardada = cacheSessao.get(userId);
  if (guardada && guardada.ate > agora) return guardada.promessa;
  if (cacheSessao.size >= CACHE_SESSAO_MAX) cacheSessao.clear();
  const promessa = Promise.resolve().then(() => consultarVersao(userId));
  cacheSessao.set(userId, { promessa, ate: agora + CACHE_SESSAO_MS });
  // falha no banco não fica guardada: a próxima requisição consulta de novo
  promessa.catch(() => {
    if (cacheSessao.get(userId)?.promessa === promessa) cacheSessao.delete(userId);
  });
  return promessa;
}

// a senha do usuário mudou: a próxima requisição dele consulta a versão nova no banco
export function esquecerSessao(userId) {
  cacheSessao.delete(Number(userId));
}

// versão das sessões que vai no token de login
export function versaoDaSessao(user) {
  const v = Number(user && user.session_version);
  return Number.isInteger(v) && v >= 0 ? v : 0;
}

/* Só para testes: troca a consulta da versão (sem argumento, volta ao banco). Recusada em produção. */
export function usarConsultaDeSessaoSimulada(consulta) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Consulta de sessão simulada não pode ser usada em produção.');
  }
  consultarVersao = typeof consulta === 'function' ? consulta : consultarVersaoNoBanco;
  cacheSessao.clear();
}

function tokenDaRequisicao(req) {
  if (req.cookies && req.cookies[COOKIE_SESSAO]) return req.cookies[COOKIE_SESSAO];
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const parts = authHeader.split(' ');
    if (parts.length === 2) return parts[1];
  }
  return null;
}

/* Confere o token: assinatura, validade e versão da sessão.
   Devolve os dados do token, null (inválido, vencido, revogado ou de usuário que não existe mais)
   ou lança erro se não deu para consultar o banco. */
async function sessaoValida(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
  const userId = Number(decoded && decoded.id);
  if (!Number.isInteger(userId) || userId <= 0) return null;
  const versaoDoToken = decoded.sv === undefined ? 0 : decoded.sv;
  const versao = await versaoAtual(userId);
  if (versao === null || versaoDoToken !== versao) return null;
  return decoded;
}

const SESSAO_EXPIRADA = {
  message: 'Sessão expirada. Faça login novamente.',
  session_expired: true
};

const SESSAO_INDISPONIVEL = {
  message: 'Não foi possível conferir a sua sessão agora. Tente novamente em instantes.'
};

export async function authMiddleware(req, res, next) {
  const token = tokenDaRequisicao(req);

  if (!token) {
    return res.status(401).json({
      message: 'Token não informado.'
    });
  }

  let decoded;
  try {
    decoded = await sessaoValida(token);
  } catch (err) {
    console.error('Sessão: não foi possível consultar a versão da sessão:', err.message);
    return res.status(503).json(SESSAO_INDISPONIVEL);
  }
  if (!decoded) return res.status(401).json(SESSAO_EXPIRADA);

  req.user = decoded;
  next();
}

export function adminMiddleware(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      message: 'Acesso negado. Apenas administradores.'
    });
  }

  next();
}

export async function optionalAuth(req, res, next) {
  const token = tokenDaRequisicao(req);

  if (!token) return next();

  let decoded;
  try {
    decoded = await sessaoValida(token);
  } catch (err) {
    // com token e sem banco: não trata como visitante (o pedido ou o carrinho iria para outro dono)
    console.error('Sessão: não foi possível consultar a versão da sessão:', err.message);
    return res.status(503).json(SESSAO_INDISPONIVEL);
  }
  // token inválido, vencido ou revogado: apenas segue sem autenticação
  if (decoded) req.user = decoded;

  next();
}
