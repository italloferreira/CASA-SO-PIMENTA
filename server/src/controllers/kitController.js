import { pool } from '../database/connection.js';
import { rankearKitsSemelhantes } from '../utils/similarity.js';
import { idOuSlug } from '../utils/idOuSlug.js';
import {
  gerarSlug, normalizarSlugInformado, donoDoSlug, registrarTrocaDeSlug, buscarComHistorico
} from '../utils/slugs.js';

export async function listKits(req, res) {
  const { active } = req.query;

  let sql = `
    SELECT k.*,
      COALESCE(
        json_agg(
          json_build_object(
            'id', ki.id,
            'product_id', ki.product_id,
            'custom_name', ki.custom_name,
            'quantity', ki.quantity,
            'unit', ki.unit,
            'position', ki.position
          ) ORDER BY ki.position
        ) FILTER (WHERE ki.id IS NOT NULL),
        '[]'::json
      ) AS items
    FROM kits k
    LEFT JOIN kit_items ki ON ki.kit_id = k.id
  `;
  const params = [];

  if (active === 'true') {
    sql += ' WHERE k.is_active = 1';
  }

  sql += ' GROUP BY k.id ORDER BY k.created_at DESC';

  const result = await pool.query(sql, params);
  res.json(result.rows);
}

// GET /api/kits/:id — :id pode ser o id ou o slug (página /kit/<slug> do site)
export async function getKitById(req, res) {
  const chave = idOuSlug(req.params.id);

  if (!chave) {
    return res.status(400).json({ message: 'Kit inválido.' });
  }

  // endereço antigo (trocado no admin) continua achando o kit; a resposta traz o slug atual
  const kit = await buscarComHistorico('kit', chave, async function (campo, valor) {
    const r = await pool.query(`SELECT * FROM kits WHERE ${campo} = $1`, [valor]);
    return r.rows[0];
  });

  if (!kit) {
    return res.status(404).json({
      message: 'Kit não encontrado.'
    });
  }

  const itemsResult = await pool.query(`
    SELECT * FROM kit_items
    WHERE kit_id = $1
    ORDER BY position ASC
  `, [kit.id]);

  res.json({
    ...kit,
    items: itemsResult.rows
  });
}

// GET /api/kits/:id/similar?limit=8 — mesmas garantias de /api/products/:id/similar:
// só kits ativos e em estoque, nunca o próprio kit, kit esgotado também recebe sugestões.
// :id pode ser o id ou o slug do kit
export async function getSimilarKits(req, res) {
  try {
    const chave = idOuSlug(req.params.id);

    if (!chave) {
      return res.status(400).json({ message: 'ID de kit inválido.' });
    }

    const limite = Math.min(Math.max(parseInt(req.query.limit) || 8, 1), 12);

    const base = await buscarComHistorico('kit', chave, async function (campo, valor) {
      const r = await pool.query(`SELECT id, name, price FROM kits WHERE ${campo} = $1`, [valor]);
      return r.rows[0];
    });

    if (!base) {
      return res.status(404).json({ message: 'Kit não encontrado.' });
    }

    const candidatos = await pool.query(`
      SELECT id, slug, name, price, image_url, stock, is_active
      FROM kits
      WHERE is_active = 1 AND stock = true AND id <> $1
    `, [base.id]);

    res.json({ kits: rankearKitsSemelhantes(base, candidatos.rows, limite) });
  } catch (err) {
    console.error('Erro ao buscar kits semelhantes:', err);
    res.status(500).json({ message: 'Erro ao buscar kits semelhantes.' });
  }
}

// "Kit Churrasco Completo" -> "kit-churrasco-completo" (minúsculas, sem acentos, só letras, números e hífens).
// Slug só de dígitos seria lido como id pela API: ganha o prefixo "kit-".
export function slugDoNome(nome) {
  return gerarSlug(nome, 'kit');
}

const ID_KIT = /^\d{1,9}$/;

function mensagemSlugEmUso(dono) {
  return 'Esse endereço já é usado pelo kit "' + dono.name + '". Escolha outro.';
}

// primeiro slug livre entre "base", "base-2", "base-3"...
async function slugLivreDeKit(base) {
  const existentes = await pool.query(
    'SELECT slug FROM kits WHERE slug = $1 OR slug LIKE $2',
    [base, base + '-%']
  );
  const usados = new Set(existentes.rows.map(function (r) { return r.slug; }));
  if (!usados.has(base)) return base;
  let n = 2;
  while (usados.has(base + '-' + n)) n++;
  return base + '-' + n;
}

export async function createKit(req, res) {
  const {
    name,
    slug,
    description,
    price,
    stock,
    image_url,
    active,
    is_active,
    is_featured
  } = req.body;

  if (!name || price === undefined) {
    return res.status(400).json({
      message: 'Nome e preço são obrigatórios.'
    });
  }

  const finalActive = active !== undefined ? active : (is_active !== undefined ? is_active : true);

  async function inserir(slugFinal) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(`
        INSERT INTO kits (name, slug, description, price, stock, image_url, is_active, is_featured)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id, slug
      `, [
        name,
        slugFinal,
        description || null,
        Number(price),
        stock === true || stock === 1 || stock === '1' || stock === 'true',
        image_url || null,
        finalActive ? 1 : 0,
        is_featured ? 1 : 0
      ]);
      // o endereço agora é deste kit: sai do histórico de endereços antigos de outro kit
      await registrarTrocaDeSlug(client, 'kit', r.rows[0].id, null, slugFinal);
      await client.query('COMMIT');
      return r;
    } catch (err) {
      await client.query('ROLLBACK').catch(function () {});
      throw err;
    } finally {
      client.release();
    }
  }

  const slugInformado = normalizarSlugInformado(slug, 'kit');

  let result;
  if (slugInformado) {
    const dono = await donoDoSlug(pool, 'kit', slugInformado, null);
    if (dono) return res.status(409).json({ message: mensagemSlugEmUso(dono) });
    try {
      result = await inserir(slugInformado);
    } catch (err) {
      if (err.code !== '23505') throw err;
      return res.status(409).json({ message: 'Esse endereço já é usado por outro kit. Escolha outro.' });
    }
  } else {
    // sem slug informado, vem do nome (endereço /kit/<slug> do site)
    const slugGerado = await slugLivreDeKit(slugDoNome(name));
    try {
      result = await inserir(slugGerado);
    } catch (err) {
      // outro kit com o mesmo nome criado ao mesmo tempo: o horário desempata
      if (err.code !== '23505') throw err;
      result = await inserir(slugGerado + '-' + Date.now());
    }
  }

  res.status(201).json({
    id: result.rows[0].id,
    slug: result.rows[0].slug,
    message: 'Kit criado com sucesso.'
  });
}

/* PUT /api/kits/:id — o endereço (slug) só muda quando vem preenchido; trocar o nome não muda o
   endereço. O endereço antigo vai para o histórico e continua levando ao kit. */
export async function updateKit(req, res) {
  const { id } = req.params;

  const {
    name,
    slug,
    description,
    price,
    stock,
    image_url,
    active,
    is_active,
    is_featured
  } = req.body;

  if (!name) {
    return res.status(400).json({ message: 'Nome é obrigatório.' });
  }

  if (!ID_KIT.test(String(id))) {
    return res.status(404).json({ message: 'Kit não encontrado.' });
  }

  const finalActive = active !== undefined ? active : (is_active !== undefined ? is_active : true);
  const slugInformado = normalizarSlugInformado(slug, 'kit');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const atual = await client.query('SELECT slug FROM kits WHERE id = $1 FOR UPDATE', [Number(id)]);
    if (!atual.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Kit não encontrado.' });
    }

    const slugAntigo = atual.rows[0].slug;
    const slugFinal = slugInformado || slugAntigo;

    if (slugFinal !== slugAntigo) {
      const dono = await donoDoSlug(client, 'kit', slugFinal, Number(id));
      if (dono) {
        await client.query('ROLLBACK');
        return res.status(409).json({ message: mensagemSlugEmUso(dono) });
      }
    }

    await client.query(`
      UPDATE kits
      SET
        name = $1,
        slug = $2,
        description = $3,
        price = $4,
        stock = $5,
        image_url = $6,
        is_active = $7,
        is_featured = $8,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $9
    `, [
      name,
      slugFinal,
      description || null,
      Number(price),
      stock === true || stock === 1 || stock === '1' || stock === 'true',
      image_url || null,
      finalActive ? 1 : 0,
      is_featured ? 1 : 0,
      Number(id)
    ]);

    if (slugFinal !== slugAntigo) {
      await registrarTrocaDeSlug(client, 'kit', Number(id), slugAntigo, slugFinal);
    }

    await client.query('COMMIT');

    res.json({
      message: 'Kit atualizado com sucesso.',
      slug: slugFinal
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(function () {});
    if (err.code === '23505') {
      return res.status(409).json({ message: 'Esse endereço já é usado por outro kit. Escolha outro.' });
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function addKitItem(req, res) {
  const { id } = req.params;

  const {
    product_id,
    custom_name,
    quantity,
    unit,
    position
  } = req.body;

  const result = await pool.query(`
    INSERT INTO kit_items (kit_id, product_id, custom_name, quantity, unit, position)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id
  `, [
    id,
    product_id || null,
    custom_name || null,
    quantity || null,
    unit || null,
    position || 0
  ]);

  res.status(201).json({
    id: result.rows[0].id,
    message: 'Item adicionado ao kit.'
  });
}

export async function deleteKitItems(req, res) {
  const { id } = req.params;

  await pool.query(`
    DELETE FROM kit_items WHERE kit_id = $1
  `, [id]);

  res.json({
    message: 'Itens do kit removidos com sucesso.'
  });
}

export async function getKitsStatus(req, res) {
  const { ids } = req.query;

  if (!ids) {
    return res.json({});
  }

  const idList = String(ids).split(',').map(Number).filter(function (n) { return Number.isInteger(n) && n > 0 && n < 1e9; }).slice(0, 100);

  if (idList.length === 0) {
    return res.json({});
  }

  const placeholders = idList.map(function (_, i) { return '$' + (i + 1); }).join(',');
  const result = await pool.query(
    `SELECT id, stock, is_active, price FROM kits WHERE id IN (${placeholders})`,
    idList
  );

  // preco: valor atual do kit (o mesmo que o pedido cobra), para o carrinho conferir o que está na tela
  var statusMap = {};
  result.rows.forEach(function (row) {
    statusMap[String(row.id)] = { stock: !!row.stock, is_active: row.is_active, preco: Number(row.price) };
  });

  res.json(statusMap);
}

export async function deleteKit(req, res) {
  const { id } = req.params;

  const result = await pool.query(`
    UPDATE kits
    SET is_active = 0, updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
  `, [id]);

  if (result.rowCount === 0) {
    return res.status(404).json({
      message: 'Kit não encontrado.'
    });
  }

  res.json({
    message: 'Kit desativado com sucesso.'
  });
}
