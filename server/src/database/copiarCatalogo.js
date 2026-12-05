// Ambiente de TESTE: copia o catálogo público de outra API (normalmente a de produção) para um banco vazio.
//
// Liga com a variável COPIAR_CATALOGO_DE (ex.: https://casa-so-pimenta-api.onrender.com) e roda no boot.
// - Só LÊ a origem, pelos mesmos endereços públicos que o site usa (GET /api/categories,
//   /api/products, /api/kits): nunca escreve nada lá, nem vê clientes, pedidos ou cupons.
// - Só copia se o banco de destino NÃO tiver nenhum produto: a loja de verdade (que tem produtos)
//   nunca é tocada, mesmo se a variável for posta nela por engano. Rodar de novo não duplica nada.
// - Tudo numa transação: ou copia o catálogo inteiro, ou nada.
// - Falha na cópia não derruba a API: só fica registrada no log.
// As imagens continuam apontando para os mesmos endereços (Cloudinary); nada é reenviado.

const TEMPO_LIMITE_MS = 90 * 1000; // a API de origem pode estar "dormindo" no plano gratuito do Render
const POR_PAGINA = 1000;

function origemValida(origem) {
  try {
    const url = new URL(origem);
    if (url.protocol === 'https:') return url.origin;
    // http só para testes locais
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return url.origin;
  } catch { /* inválida */ }
  return null;
}

async function buscarJson(fetchFn, url) {
  const controle = new AbortController();
  const timer = setTimeout(function () { controle.abort(); }, TEMPO_LIMITE_MS);
  try {
    const r = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: controle.signal });
    if (!r.ok) throw new Error('GET ' + url + ' respondeu ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

async function lerCatalogo(fetchFn, base) {
  const categorias = await buscarJson(fetchFn, base + '/api/categories');
  if (!Array.isArray(categorias)) throw new Error('resposta inesperada de /api/categories');

  const produtos = [];
  for (let offset = 0; ; offset += POR_PAGINA) {
    const pagina = await buscarJson(fetchFn, base + '/api/products?limit=' + POR_PAGINA + '&offset=' + offset);
    if (!pagina || !Array.isArray(pagina.products)) throw new Error('resposta inesperada de /api/products');
    produtos.push(...pagina.products);
    if (pagina.products.length < POR_PAGINA || produtos.length >= Number(pagina.total || 0)) break;
  }

  const kits = await buscarJson(fetchFn, base + '/api/kits?active=true');
  if (!Array.isArray(kits)) throw new Error('resposta inesperada de /api/kits');

  return { categorias, produtos, kits };
}

const num = (v, padrao = null) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? padrao : Number(v));
const flag = (v) => (v === true || Number(v) === 1 ? 1 : 0);

async function gravarCatalogo(client, { categorias, produtos, kits }) {
  // categorias: as do seed já existem; acrescenta as que faltarem e usa o id local de cada slug
  for (const c of categorias) {
    if (!c || !c.slug || !c.name) continue;
    await client.query(`
      INSERT INTO categories (name, slug, color, is_active) VALUES ($1, $2, $3, $4)
      ON CONFLICT (slug) DO UPDATE SET color = COALESCE(categories.color, EXCLUDED.color)
    `, [c.name, c.slug, c.color || null, c.is_active === undefined ? 1 : flag(c.is_active)]);
  }
  const idCategoria = Object.fromEntries(
    (await client.query('SELECT id, slug FROM categories')).rows.map((r) => [r.slug, r.id])
  );

  const idProduto = {}; // id na origem -> id local
  let produtosCopiados = 0;
  for (const p of produtos) {
    if (!p || !p.name || !p.slug || num(p.price) === null) continue;
    const r = await client.query(`
      INSERT INTO products (category_id, name, slug, description, ingredients, price, compare_price,
                            stock, image_url, is_active, is_featured, weight)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (slug) DO NOTHING
      RETURNING id
    `, [
      idCategoria[p.category_slug] || null, p.name, p.slug, p.description || null, p.ingredients || null,
      num(p.price), num(p.compare_price), !!p.stock, p.image_url || null,
      p.is_active === undefined ? 1 : flag(p.is_active), flag(p.is_featured), num(p.weight, 0)
    ]);
    if (!r.rows[0]) continue;
    idProduto[p.id] = r.rows[0].id;
    produtosCopiados++;
    const imagens = Array.isArray(p.images) ? p.images.filter((u) => typeof u === 'string' && u) : [];
    for (let i = 0; i < imagens.length; i++) {
      await client.query('INSERT INTO product_images (product_id, image_url, position) VALUES ($1, $2, $3)',
        [r.rows[0].id, imagens[i], i]);
    }
  }

  let kitsCopiados = 0;
  for (const k of kits) {
    if (!k || !k.name || !k.slug || num(k.price) === null) continue;
    const r = await client.query(`
      INSERT INTO kits (name, slug, description, price, stock, image_url, is_active, is_featured)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (slug) DO NOTHING
      RETURNING id
    `, [k.name, k.slug, k.description || null, num(k.price), !!k.stock, k.image_url || null,
      k.is_active === undefined ? 1 : flag(k.is_active), flag(k.is_featured)]);
    if (!r.rows[0]) continue;
    kitsCopiados++;
    const itens = Array.isArray(k.items) ? k.items : [];
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {};
      await client.query(`
        INSERT INTO kit_items (kit_id, product_id, custom_name, quantity, unit, position)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [r.rows[0].id, idProduto[it.product_id] || null, it.custom_name || null, num(it.quantity), it.unit || null,
        num(it.position, i)]);
    }
  }

  return { categorias: categorias.length, produtos: produtosCopiados, kits: kitsCopiados };
}

/* Devolve { copiado, motivo?, contagem? }. Nunca lança: a API sobe mesmo se a cópia falhar. */
export async function copiarCatalogoSeVazio(db, origem = process.env.COPIAR_CATALOGO_DE, fetchFn = fetch) {
  if (!origem) return { copiado: false, motivo: 'desligado' };
  const base = origemValida(origem);
  if (!base) {
    console.error('[catálogo] COPIAR_CATALOGO_DE inválida (use https://...): ' + origem);
    return { copiado: false, motivo: 'origem_invalida' };
  }

  try {
    const existentes = await db.query('SELECT COUNT(*)::int AS n FROM products');
    if (existentes.rows[0].n > 0) {
      console.log('[catálogo] banco já tem ' + existentes.rows[0].n + ' produto(s): cópia de ' + base + ' não é necessária.');
      return { copiado: false, motivo: 'banco_com_produtos' };
    }

    console.log('[catálogo] banco sem produtos: copiando o catálogo público de ' + base + ' ...');
    const catalogo = await lerCatalogo(fetchFn, base);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const contagem = await gravarCatalogo(client, catalogo);
      await client.query('COMMIT');
      console.log('[catálogo] cópia concluída: ' + contagem.produtos + ' produtos, ' + contagem.kits + ' kits, ' +
        contagem.categorias + ' categorias.');
      return { copiado: true, contagem };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[catálogo] falha ao copiar o catálogo de ' + base + ': ' + err.message);
    return { copiado: false, motivo: 'erro', erro: err.message };
  }
}
