import { pool } from '../database/connection.js';

/* Endereços (slugs) de produtos e kits: formato, troca e histórico.

   Quando o admin troca o endereço de um produto ou kit (/produto/<slug>, /kit/<slug>), o endereço antigo
   vai para a tabela slugs_antigos e continua levando ao mesmo item: links de anúncios, stories, Google e
   WhatsApp não quebram. O endereço atual de um item sempre vence o histórico. */

export const TIPOS_COM_SLUG = Object.freeze({ produto: 'products', kit: 'kits' });

export { gerarSlug, normalizarSlugInformado } from './slugFormato.js';

function tabelaDoTipo(tipo) {
  const tabela = TIPOS_COM_SLUG[tipo];
  if (!tabela) throw new Error('tipo sem slug: ' + tipo);
  return tabela;
}

/* Outro item do mesmo tipo já usa esse endereço? Devolve { id, name } ou null. */
export async function donoDoSlug(db, tipo, slug, ignorarId) {
  const tabela = tabelaDoTipo(tipo);
  const r = await db.query(
    `SELECT id, name FROM ${tabela} WHERE slug = $1 AND ($2::int IS NULL OR id <> $2::int) LIMIT 1`,
    [slug, ignorarId == null ? null : Number(ignorarId)]
  );
  return r.rows[0] || null;
}

/* Registra a troca de endereço (dentro da mesma transação do UPDATE/INSERT):
   - o endereço antigo passa a apontar para o item (se já apontava para outro, agora aponta para este);
   - o endereço novo sai do histórico, porque agora é o endereço atual de alguém. */
export async function registrarTrocaDeSlug(db, tipo, itemId, slugAntigo, slugNovo) {
  tabelaDoTipo(tipo);
  if (slugNovo) {
    await db.query('DELETE FROM slugs_antigos WHERE tipo = $1 AND slug = $2', [tipo, slugNovo]);
  }
  if (slugAntigo && slugAntigo !== slugNovo) {
    await db.query(`
      INSERT INTO slugs_antigos (tipo, slug, item_id)
      VALUES ($1, $2, $3)
      ON CONFLICT (tipo, slug) DO UPDATE SET item_id = EXCLUDED.item_id, created_at = CURRENT_TIMESTAMP
    `, [tipo, slugAntigo, Number(itemId)]);
  }
}

/* id do item que já usou esse endereço, ou null. */
export async function idPorSlugAntigo(tipo, slug, db) {
  tabelaDoTipo(tipo);
  const r = await (db || pool).query(
    'SELECT item_id FROM slugs_antigos WHERE tipo = $1 AND slug = $2',
    [tipo, slug]
  );
  return r.rows[0] ? r.rows[0].item_id : null;
}

/* Busca um item pela chave de idOuSlug, caindo no histórico de endereços quando o slug não é o atual.
   consultar(campo, valor) faz a consulta real e devolve a linha ou undefined. */
export async function buscarComHistorico(tipo, chave, consultar) {
  const linha = await consultar(chave.campo, chave.valor);
  if (linha || chave.campo !== 'slug') return linha;
  const id = await idPorSlugAntigo(tipo, chave.valor);
  if (id == null) return undefined;
  return consultar('id', id);
}
