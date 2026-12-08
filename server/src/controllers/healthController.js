import { pool as poolPadrao } from '../database/connection.js';

/* =============================================
   GET /api/health — para monitor de queda (UptimeRobot, Better Stack...)
   200 {"status":"ok","banco":"ok"} quando a API responde e o banco aceita um SELECT 1;
   503 {"status":"erro","banco":"indisponivel"} quando o banco falha ou demora mais que o limite.
   Responde rápido mesmo com o banco travado (tempo limite curto) e não expõe nada interno
   (sem versão, sem mensagem de erro, sem dados do banco).
   Fica fora de CORS, log de acesso e limites de requisição (montada antes deles no server.js):
   um monitor a cada poucos minutos nunca é bloqueado. Para uma enxurrada de chamadas não virar
   carga no banco, as chamadas simultâneas dividem a mesma consulta e o resultado vale por 1 segundo.
   ============================================= */

export const TEMPO_LIMITE_BANCO_MS = 3000;
const VALIDADE_RESULTADO_MS = 1000;

export function criarVerificadorDoBanco({ pool = poolPadrao, tempoLimiteMs = TEMPO_LIMITE_BANCO_MS, validadeMs = VALIDADE_RESULTADO_MS } = {}) {
  let emAndamento = null;
  let ultimo = null; // { ok, em }
  let estavaOk = true;

  async function consultar() {
    let temporizador;
    const limite = new Promise((resolve) => {
      temporizador = setTimeout(() => resolve(new Error('tempo limite de ' + tempoLimiteMs + ' ms')), tempoLimiteMs);
    });
    // query_timeout encerra a consulta no próprio pg; a corrida cobre também a espera por conexão
    const consulta = pool.query({ text: 'SELECT 1', query_timeout: tempoLimiteMs }).then(() => null, (err) => err);
    const erro = await Promise.race([consulta, limite]);
    clearTimeout(temporizador);

    const ok = erro === null;
    // só registra quando o estado muda, para o log não encher com o monitor batendo a cada minuto
    if (!ok && estavaOk) console.error('Health: banco indisponível (' + (erro && erro.message) + ').');
    if (ok && !estavaOk) console.log('Health: banco voltou a responder.');
    estavaOk = ok;
    return ok;
  }

  return function verificarBanco() {
    if (ultimo && Date.now() - ultimo.em < validadeMs) return Promise.resolve(ultimo.ok);
    if (!emAndamento) {
      emAndamento = consultar()
        .catch(() => false)
        .then((ok) => {
          ultimo = { ok, em: Date.now() };
          emAndamento = null;
          return ok;
        });
    }
    return emAndamento;
  };
}

export function criarRotaDeSaude(opcoes) {
  const verificarBanco = criarVerificadorDoBanco(opcoes);
  return async function rotaDeSaude(req, res) {
    const bancoOk = await verificarBanco();
    res.set('Cache-Control', 'no-store');
    res.status(bancoOk ? 200 : 503).json(bancoOk
      ? { status: 'ok', banco: 'ok' }
      : { status: 'erro', banco: 'indisponivel' });
  };
}

export const getHealth = criarRotaDeSaude();
