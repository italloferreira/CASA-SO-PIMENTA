import { pool } from '../database/connection.js';
import { mercadoPago } from './mercadoPago.js';
import { infoDaOrdem, infoDoPagamento, registrarPagamento, tipoDoIdDePagamento } from '../controllers/paymentController.js';
import { aoCancelarPedido } from './cancelamentoPedido.js';

/* =============================================
   PIX VENCIDO — cancelamento automático
   Pedido no Pix que não foi pago até o vencimento do QR Code (orders.pix_expires_at, 1 hora) vira
   "cancelado" sozinho, e o uso do cupom volta (cancelamentoPedido.js). Estoque não é mexido.

   Quando: no boot do servidor (o Render "dorme" e acorda com um processo novo) e a cada
   PIX_VENCIDO_INTERVALO_MINUTOS (padrão 5). Segura para várias instâncias ao mesmo tempo: cada
   pedido é conferido e cancelado numa transação curta com o pedido travado (FOR UPDATE), que repete
   todas as condições; quem chegar depois encontra o pedido já cancelado e não faz nada.

   Só cancela pedido que, no momento do cancelamento:
   - está "pendente", no Pix, com pagamento "pendente";
   - não tem pagamento em conferência (payment_review), nem tentativa de cartão em aberto
     (payment_attempt_key), nem pagamento sendo processado agora (payment_lock_*: o cliente pode
     estar gerando outro Pix ou pagando com cartão; fica para a próxima rodada);
   - tem o Pix vencido há mais de MARGEM_MINUTOS (o aviso de um pagamento feito no último segundo
     tem tempo de chegar) e é o MESMO Pix que foi conferido no Mercado Pago.
   Pedido pago, cartão em análise ou pagamento em conferência nunca são cancelados.

   Antes de cancelar, o Mercado Pago é consultado:
   - pago: registra o pagamento pelo fluxo de sempre (registrarPagamento) e NÃO cancela;
   - vencido/cancelado (ou o Mercado Pago não conhece o Pix): cancela;
   - ainda aceitando pagamento: cancela o Pix lá primeiro (o QR Code não pode ser pago depois);
     se não der, tenta na próxima rodada;
   - sem resposta (fora do ar, rede): tenta na próxima rodada. Passadas LIMITE_HORAS do vencimento
     sem conseguir confirmar, cancela mesmo assim (com aviso no log). Se um pagamento aprovado chegar
     depois num pedido cancelado, o fluxo de "pagamento em conferência" registra para o admin.

   Pedido antigo, de antes das colunas pix_* (só payment_external_id): o Pix dele valia 24 horas
   desde a última atualização do pedido (mesma regra de pixPendenteValido no paymentController).
   ============================================= */

export const MARGEM_MINUTOS = 10;
export const LIMITE_HORAS = 24;
const LEGADO_VALIDADE_HORAS = 24;
const LOTE = 100;
const INTERVALO_PADRAO_MINUTOS = 5;
const ATRASO_NO_BOOT_MS = 15 * 1000;

// mesmas listas do paymentController (status do Mercado Pago)
const STATUS_APROVADO = ['approved', 'processed'];
const STATUS_ENCERRADO = ['cancelled', 'canceled', 'expired', 'failed', 'rejected', 'refunded'];

/* Condição de "Pix vencido que pode ser cancelado", em SQL (relógio do banco).
   Os números são constantes deste arquivo, nunca dados de fora. */
const SQL_PIX_VENCIDO = `
  status = 'pending'
  AND payment_method = 'pix'
  AND payment_status = 'pending'
  AND payment_review IS NULL
  AND payment_attempt_key IS NULL
  AND (payment_lock_until IS NULL OR payment_lock_until < NOW())
  AND (
    (pix_expires_at IS NOT NULL AND pix_expires_at < NOW() - make_interval(mins => ${MARGEM_MINUTOS}))
    OR (pix_order_id IS NULL AND pix_expires_at IS NULL AND payment_external_id IS NOT NULL
        AND updated_at < LOCALTIMESTAMP - make_interval(hours => ${LEGADO_VALIDADE_HORAS}, mins => ${MARGEM_MINUTOS}))
  )`;

// vencido há tanto tempo que cancela mesmo sem confirmar no Mercado Pago
const SQL_PASSOU_DO_LIMITE = `
  CASE WHEN pix_expires_at IS NOT NULL
       THEN pix_expires_at < NOW() - make_interval(hours => ${LIMITE_HORAS})
       ELSE updated_at < LOCALTIMESTAMP - make_interval(hours => ${LEGADO_VALIDADE_HORAS + LIMITE_HORAS})
  END`;

/* O que o Mercado Pago diz do Pix (sem tocar no banco). Olha o status do pagamento e o da order.
   Devolve { situacao: 'pago' | 'encerrado' | 'ativo', info?, statusMP }. */
export function situacaoDoPix(info) {
  const status = [info.status, info.statusOrdem];
  const aprovado = status.find((s) => STATUS_APROVADO.includes(s));
  if (aprovado) return { situacao: 'pago', info: Object.assign({}, info, { status: aprovado }), statusMP: aprovado };
  const encerrado = [info.statusOrdem, info.status].find((s) => STATUS_ENCERRADO.includes(s));
  if (encerrado) return { situacao: 'encerrado', statusMP: encerrado };
  return { situacao: 'ativo', statusMP: info.status || info.statusOrdem || null };
}

function naoEncontrado(err) {
  return Number(err && err.status) === 404;
}

export async function consultarPixNoMercadoPago(o) {
  const mp = mercadoPago();

  // Pix atual (API de Orders)
  if (o.pix_order_id) {
    let ordem;
    try {
      ordem = await mp.buscarOrdem(o.pix_order_id);
    } catch (err) {
      if (naoEncontrado(err)) return { situacao: 'encerrado', statusMP: null };
      return { situacao: 'sem_resposta', erro: err };
    }
    const antes = situacaoDoPix(infoDaOrdem(ordem));
    if (antes.situacao !== 'ativo') return antes;

    // ainda aceita pagamento: encerra lá antes de cancelar aqui
    try {
      ordem = await mp.cancelarOrdem(o.pix_order_id);
    } catch (errCancelar) {
      // o cancelamento falhou (pode ter sido pago no meio): consulta de novo
      try {
        ordem = await mp.buscarOrdem(o.pix_order_id);
      } catch (errBuscar) {
        return { situacao: 'sem_resposta', erro: errBuscar };
      }
    }
    return situacaoDoPix(infoDaOrdem(ordem));
  }

  // pedido antigo: id do pagamento (número) ou da order guardado em payment_external_id
  const id = String(o.payment_external_id || '');
  const tipo = tipoDoIdDePagamento(id);
  if (!tipo) return { situacao: 'sem_resposta', erro: new Error('id de pagamento fora do formato') };
  try {
    const info = tipo === 'pagamento' ? infoDoPagamento(await mp.buscarPagamento(id)) : infoDaOrdem(await mp.buscarOrdem(id));
    return situacaoDoPix(info);
  } catch (err) {
    if (naoEncontrado(err)) return { situacao: 'encerrado', statusMP: null };
    return { situacao: 'sem_resposta', erro: err };
  }
}

/* Cancela o pedido se ele AINDA é o mesmo Pix vencido que foi conferido (tudo de novo, com o pedido
   travado). Devolve true se cancelou. */
async function cancelarSeAindaVencido(conferido, statusMP) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `SELECT id FROM orders
       WHERE id = $1 AND ${SQL_PIX_VENCIDO}
         AND pix_order_id IS NOT DISTINCT FROM $2
         AND payment_external_id IS NOT DISTINCT FROM $3
       FOR UPDATE`,
      [conferido.id, conferido.pix_order_id, conferido.payment_external_id]
    );
    if (r.rows.length === 0) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query(`
      UPDATE orders
      SET status = 'cancelled', payment_status = 'cancelled',
          payment_mp_status = COALESCE($2, payment_mp_status, 'expired'),
          pix_qr_code_base64 = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
    `, [conferido.id, statusMP || null]);
    await aoCancelarPedido(client, conferido.id, 'pix_vencido');
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/* Um pedido candidato. Devolve 'cancelado' | 'pago' | 'adiado' | 'ignorado'. */
async function verificarPedido(candidato) {
  const consulta = await consultarPixNoMercadoPago(candidato);

  if (consulta.situacao === 'pago') {
    const r = await registrarPagamento(candidato.id, consulta.info);
    console.log('Pix vencido: o pedido #' + candidato.id + ' foi pago no Mercado Pago (' + consulta.statusMP + '); não foi cancelado (' + r.efeito + ').');
    return 'pago';
  }

  let statusMP = consulta.statusMP || null;
  if (consulta.situacao === 'ativo' || consulta.situacao === 'sem_resposta') {
    if (!candidato.passou_do_limite) return 'adiado';
    console.warn('Pix vencido: o pedido #' + candidato.id + ' venceu há mais de ' + LIMITE_HORAS + ' h e o Mercado Pago não confirmou o encerramento (' +
      (consulta.situacao === 'ativo' ? 'status ' + statusMP : 'sem resposta: ' + ((consulta.erro && consulta.erro.message) || '?')) +
      '); cancelando mesmo assim. Pagamento que chegar depois fica em conferência.');
    if (consulta.situacao === 'sem_resposta') statusMP = null;
  }

  const cancelou = await cancelarSeAindaVencido(candidato, statusMP);
  if (cancelou) console.log('Pix vencido: pedido #' + candidato.id + ' cancelado (Pix ' + (candidato.pix_order_id || candidato.payment_external_id) + ', ' + (statusMP || 'sem status do Mercado Pago') + ').');
  return cancelou ? 'cancelado' : 'ignorado';
}

/* Uma rodada: confere os pedidos com Pix vencido e cancela os que não foram pagos.
   Erro num pedido não impede os outros. Devolve o resumo da rodada. */
export async function cancelarPixVencidos({ limite = LOTE } = {}) {
  const resumo = { verificados: 0, cancelados: 0, pagos: 0, adiados: 0, ignorados: 0, erros: 0 };
  const candidatos = await pool.query(
    `SELECT id, pix_order_id, payment_external_id, (${SQL_PASSOU_DO_LIMITE}) AS passou_do_limite
     FROM orders
     WHERE ${SQL_PIX_VENCIDO}
     ORDER BY id
     LIMIT $1`,
    [limite]
  );

  for (const candidato of candidatos.rows) {
    resumo.verificados++;
    try {
      const efeito = await verificarPedido(candidato);
      if (efeito === 'cancelado') resumo.cancelados++;
      else if (efeito === 'pago') resumo.pagos++;
      else if (efeito === 'adiado') resumo.adiados++;
      else resumo.ignorados++;
    } catch (err) {
      resumo.erros++;
      console.error('Pix vencido: erro ao conferir o pedido #' + candidato.id + ':', err.message || err);
    }
  }
  return resumo;
}

function intervaloConfigurado() {
  const n = Number(process.env.PIX_VENCIDO_INTERVALO_MINUTOS);
  if (!Number.isFinite(n) || n <= 0) return INTERVALO_PADRAO_MINUTOS;
  return Math.min(Math.max(n, 1), 60);
}

/* Liga a rotina: primeira rodada logo depois do boot e depois a cada intervalo
   (PIX_VENCIDO_INTERVALO_MINUTOS, de 1 a 60; padrão 5). Rodadas nunca se sobrepõem no mesmo processo
   e erros só vão para o log (nunca derrubam o servidor). PIX_VENCIDO_ROTINA=desligada desliga
   (ex.: um servidor só para testes). Devolve { rodar, parar } ou null se desligada. */
export function iniciarRotinaPixVencido({ intervaloMinutos = intervaloConfigurado(), atrasoInicialMs = ATRASO_NO_BOOT_MS } = {}) {
  if (String(process.env.PIX_VENCIDO_ROTINA || '').toLowerCase() === 'desligada') {
    console.log('Rotina do Pix vencido desligada (PIX_VENCIDO_ROTINA=desligada).');
    return null;
  }

  let emAndamento = null;
  function rodar() {
    if (emAndamento) return emAndamento;
    emAndamento = cancelarPixVencidos()
      .then((resumo) => {
        if (resumo.cancelados || resumo.pagos || resumo.erros) {
          console.log('Rotina do Pix vencido: ' + JSON.stringify(resumo));
        }
        return resumo;
      })
      .catch((err) => {
        console.error('Rotina do Pix vencido falhou (tenta de novo na próxima rodada):', err.message || err);
        return null;
      })
      .finally(() => { emAndamento = null; });
    return emAndamento;
  }

  const primeira = setTimeout(rodar, atrasoInicialMs);
  const periodica = setInterval(rodar, intervaloMinutos * 60 * 1000);
  // não seguram o processo vivo (encerramento limpo)
  if (primeira.unref) primeira.unref();
  if (periodica.unref) periodica.unref();
  console.log('Rotina do Pix vencido ligada: no boot e a cada ' + intervaloMinutos + ' min.');

  return {
    rodar,
    parar() {
      clearTimeout(primeira);
      clearInterval(periodica);
    }
  };
}
