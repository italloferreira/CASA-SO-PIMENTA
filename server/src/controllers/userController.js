import bcrypt from 'bcryptjs';
import { pool } from '../database/connection.js';
import { cartaoEmAnalise, pixPendenteValido } from './paymentController.js';
// namespace: funciona com ou sem as sessões revogáveis (esquecerSessao) no middleware
import * as sessao from '../middlewares/authMiddleware.js';

export async function listUsers(req, res) {
  try {
    const { search, page, limit } = req.query;
    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    let whereClause = ' WHERE u.role = $1';
    let params = ['customer'];
    let paramIndex = 2;

    if (search) {
      whereClause += ` AND (u.name ILIKE $${paramIndex} OR u.email ILIKE $${paramIndex})`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    const countResult = await pool.query(`
      SELECT COUNT(*) AS total FROM users u${whereClause}
    `, params);

    const total = parseInt(countResult.rows[0].total);

    const result = await pool.query(`
      SELECT u.id, u.name, u.email, u.phone, u.cep, u.address, u.city, u.state,
             u.role, u.created_at, u.updated_at,
             COALESCE(o.order_count, 0) AS order_count,
             COALESCE(o.total_spent, 0) AS total_spent,
             o.last_order_date
      FROM users u
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*) AS order_count,
          COALESCE(SUM(total), 0) AS total_spent,
          MAX(created_at) AS last_order_date
        FROM orders
        WHERE user_id = u.id
      ) o ON true
      ${whereClause}
      ORDER BY u.created_at DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `, [...params, limitNum, offset]);

    res.json({
      success: true,
      users: result.rows,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum)
      }
    });
  } catch (err) {
    console.error('Erro ao listar usuários:', err);
    res.status(500).json({ success: false, message: 'Erro ao listar usuários.' });
  }
}

export async function getUserById(req, res) {
  try {
    const { id } = req.params;

    const userResult = await pool.query(`
      SELECT id, name, email, phone, cep, address, city, state,
             role, created_at, updated_at
      FROM users WHERE id = $1
    `, [id]);

    if (userResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado.' });
    }

    const ordersResult = await pool.query(`
      SELECT id, total, status, payment_method, delivery_type, created_at
      FROM orders WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT 50
    `, [id]);

    res.json({
      success: true,
      user: userResult.rows[0],
      orders: ordersResult.rows
    });
  } catch (err) {
    console.error('Erro ao buscar usuário:', err);
    res.status(500).json({ success: false, message: 'Erro ao buscar usuário.' });
  }
}

export async function updateUser(req, res) {
  try {
    const { id } = req.params;
    const { name, email, phone, cep, address, city, state } = req.body;

    const result = await pool.query(`
      UPDATE users
      SET name = COALESCE($1, name),
          email = COALESCE($2, email),
          phone = COALESCE($3, phone),
          cep = COALESCE($4, cep),
          address = COALESCE($5, address),
          city = COALESCE($6, city),
          state = COALESCE($7, state),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $8
      RETURNING id, name, email, phone, cep, address, city, state, role, created_at, updated_at
    `, [name || null, email || null, phone || null, cep || null, address || null, city || null, state || null, id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado.' });
    }

    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    console.error('Erro ao atualizar usuário:', err);
    res.status(500).json({ success: false, message: 'Erro ao atualizar usuário.' });
  }
}

export async function deleteUser(req, res) {
  try {
    const { id } = req.params;

    const orderCheck = await pool.query('SELECT COUNT(*) AS count FROM orders WHERE user_id = $1', [id]);
    if (parseInt(orderCheck.rows[0].count) > 0) {
      await pool.query('UPDATE users SET role = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', ['disabled', id]);
      return res.json({ success: true, message: 'Usuário possui pedidos. Foi desativado.' });
    }

    await pool.query('DELETE FROM users WHERE id = $1', [id]);
    res.json({ success: true, message: 'Usuário excluído.' });
  } catch (err) {
    console.error('Erro ao excluir usuário:', err);
    res.status(500).json({ success: false, message: 'Erro ao excluir usuário.' });
  }
}


/* =============================================
   LGPD — direitos do titular na "Minha conta" (art. 18 da Lei 13.709/2018)
   ============================================= */

const PEDIDO_ENCERRADO = ['delivered', 'withdrawn', 'cancelled'];

// colunas do pedido que interessam ao cliente (sem travas, ids internos e dados técnicos do pagamento)
const COLUNAS_PEDIDO_EXPORTACAO = [
  'id', 'created_at', 'updated_at', 'status', 'payment_status', 'payment_method', 'delivery_type',
  'customer_name', 'customer_email', 'customer_phone', 'cpf',
  'cep', 'address', 'number', 'complement', 'neighborhood', 'city', 'state',
  'subtotal', 'delivery_fee', 'coupon_code', 'coupon_discount', 'total',
  'shipping_service', 'tracking_code', 'tracking_url', 'notes', 'withdrawn_at'
];

/* GET /api/users/me/dados — "baixar meus dados": perfil, pedidos e carrinho do próprio cliente, em JSON */
export async function exportarMeusDados(req, res) {
  try {
    const id = req.user.id;

    const usuario = await pool.query(`
      SELECT id, name, email, phone, cep, address, city, state, role, created_at, updated_at,
             (google_id IS NOT NULL) AS login_com_google
      FROM users WHERE id = $1
    `, [id]);

    if (usuario.rows.length === 0) {
      return res.status(404).json({ message: 'Conta não encontrada.' });
    }

    const pedidos = await pool.query(`
      SELECT ${COLUNAS_PEDIDO_EXPORTACAO.map(function (c) { return 'o.' + c; }).join(', ')},
        COALESCE(
          (SELECT json_agg(json_build_object(
              'item', oi.item_name, 'quantidade', oi.quantity, 'preco_unitario', oi.unit_price, 'total', oi.total,
              'produto_id', oi.product_id, 'kit_id', oi.kit_id
            ) ORDER BY oi.id)
           FROM order_items oi WHERE oi.order_id = o.id),
          '[]'
        ) AS itens
      FROM orders o
      WHERE o.user_id = $1
      ORDER BY o.created_at DESC
    `, [id]);

    const carrinho = await pool.query(`
      SELECT COALESCE(p.name, k.name) AS item, ci.quantity AS quantidade, ci.product_id AS produto_id, ci.kit_id
      FROM carts c
      JOIN cart_items ci ON ci.cart_id = c.id
      LEFT JOIN products p ON p.id = ci.product_id
      LEFT JOIN kits k ON k.id = ci.kit_id
      WHERE c.user_id = $1
      ORDER BY ci.id
    `, [id]);

    const dados = {
      loja: 'Casa Só Pimenta',
      gerado_em: new Date().toISOString(),
      sobre: 'Cópia dos dados pessoais que a loja guarda sobre você (art. 18, II e V, da LGPD): cadastro, ' +
        'pedidos feitos com esta conta e itens do carrinho. Senha: guardamos só uma versão criptografada (hash), ' +
        'que não é exportada. Dados de cartão ficam com o Mercado Pago e não passam pelos nossos servidores. ' +
        'Dúvidas: veja a Política de Privacidade no site.',
      cadastro: usuario.rows[0],
      pedidos: pedidos.rows,
      carrinho: carrinho.rows
    };

    const data = new Date().toISOString().slice(0, 10);
    res.set('Cache-Control', 'no-store');
    res.set('Content-Disposition', 'attachment; filename="meus-dados-casa-so-pimenta-' + data + '.json"');
    res.type('application/json').send(JSON.stringify(dados, null, 2));
  } catch (err) {
    console.error('LGPD: erro ao exportar os dados do cliente:', err.message);
    res.status(500).json({ message: 'Não foi possível gerar o arquivo agora. Tente novamente.' });
  }
}

// pedido que ainda está acontecendo: pago (ou confirmado) e não entregue/retirado, ou com pagamento que ainda pode entrar
export function pedidoEmAndamento(o, agora = Date.now()) {
  if (PEDIDO_ENCERRADO.includes(o.status)) return false;
  if (o.status !== 'pending' || o.payment_status === 'paid') return true;
  return pixPendenteValido(o, agora) || cartaoEmAnalise(o);
}

const CONFIRMACAO_TEXTO = 'EXCLUIR';

/* DELETE /api/users/me — "excluir minha conta"
   Corpo: { senha } ou, para conta criada/ligada ao login com Google (sem senha conhecida), { confirmacao: 'EXCLUIR' }.

   O que acontece (numa transação):
   - o cadastro (nome, e-mail, telefone, endereço, senha, vínculo com o Google) é APAGADO de users, junto com o
     carrinho guardado e os pedidos de troca de senha (ON DELETE CASCADE) e as tentativas de login do e-mail;
   - os pedidos FICAM guardados, com os dados da compra (nome, CPF, contato, endereço, itens, valores), porque a
     loja é obrigada a guardá-los (notas fiscais e livros fiscais: 5 anos — CTN art. 173 e 195, parágrafo único;
     defesa em reclamações de consumo — CDC art. 27). A LGPD permite (art. 16, I e art. 7º, II e VI). Eles perdem o
     vínculo com a conta (user_id = NULL): não aparecem em "Meus pedidos" de ninguém e não servem para entrar;
   - o login acaba: o cookie é apagado e, sem o usuário no banco, os tokens antigos deixam de valer onde o middleware
     confere a sessão (sessões revogáveis). Um cadastro novo com o mesmo e-mail começa do zero.
   Bloqueios: administrador não se exclui por aqui; com pedido em andamento (pago e ainda não entregue/retirado, ou
   com Pix/cartão que ainda pode ser pago) a conta espera o pedido terminar. */
export async function excluirMinhaConta(req, res) {
  const id = req.user.id;
  const { senha, confirmacao } = req.body || {};

  const client = await pool.connect();
  let transacao = false;
  try {
    await client.query('BEGIN');
    transacao = true;

    const r = await client.query(
      'SELECT id, email, password, role, google_id FROM users WHERE id = $1 FOR UPDATE',
      [id]
    );
    const usuario = r.rows[0];

    if (!usuario) {
      await client.query('ROLLBACK');
      transacao = false;
      return res.status(404).json({ message: 'Conta não encontrada.' });
    }

    if (usuario.role === 'admin') {
      await client.query('ROLLBACK');
      transacao = false;
      return res.status(403).json({
        code: 'admin_nao_exclui',
        message: 'Contas de administrador não podem ser excluídas por aqui. Fale com o responsável pela loja.'
      });
    }

    // confirmação: senha (quem tem senha) ou o texto EXCLUIR (conta do login com Google, sem senha conhecida)
    if (typeof senha === 'string' && senha.length > 0) {
      const confere = await bcrypt.compare(senha, usuario.password);
      if (!confere) {
        await client.query('ROLLBACK');
        transacao = false;
        // 403 e não 401: senha errada não é sessão vencida (o site não pode deslogar por isso)
        return res.status(403).json({ code: 'senha_incorreta', message: 'Senha incorreta.' });
      }
    } else if (typeof confirmacao === 'string' && confirmacao.trim().toUpperCase() === CONFIRMACAO_TEXTO) {
      if (!usuario.google_id) {
        await client.query('ROLLBACK');
        transacao = false;
        return res.status(400).json({
          code: 'senha_obrigatoria',
          message: 'Para excluir a conta, confirme com a sua senha. Se esqueceu, use "Esqueci minha senha" no login.'
        });
      }
    } else {
      await client.query('ROLLBACK');
      transacao = false;
      return res.status(400).json({
        code: 'confirmacao_obrigatoria',
        message: usuario.google_id
          ? 'Confirme com a sua senha ou digitando EXCLUIR.'
          : 'Confirme com a sua senha.'
      });
    }

    const pedidos = await client.query('SELECT * FROM orders WHERE user_id = $1 FOR UPDATE', [id]);
    const emAndamento = pedidos.rows.filter(function (o) { return pedidoEmAndamento(o); });
    if (emAndamento.length > 0) {
      await client.query('ROLLBACK');
      transacao = false;
      const numeros = emAndamento.map(function (o) { return '#' + o.id; }).join(', ');
      return res.status(409).json({
        code: 'pedido_em_andamento',
        pedidos: emAndamento.map(function (o) { return o.id; }),
        message: 'Você tem pedido em andamento (' + numeros + '). A conta pode ser excluída depois que ele for ' +
          'entregue ou retirado (ou cancelado). Se precisar de ajuda, fale com a gente pelo WhatsApp.'
      });
    }

    await client.query('UPDATE orders SET user_id = NULL WHERE user_id = $1', [id]);
    await client.query('DELETE FROM login_attempts WHERE LOWER(email) = LOWER($1)', [usuario.email]);
    await client.query('DELETE FROM users WHERE id = $1', [id]);
    await client.query('COMMIT');
    transacao = false;

    if (typeof sessao.esquecerSessao === 'function') sessao.esquecerSessao(id);

    // registro sem dado pessoal: só o número da conta e quantos pedidos ficaram guardados
    console.log('[lgpd] conta ' + id + ' excluída pelo titular; ' + pedidos.rows.length + ' pedido(s) guardado(s) sem vínculo com login');

    res.clearCookie('csp_admin_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/'
    });
    res.json({
      message: 'Sua conta foi excluída.',
      pedidos_guardados: pedidos.rows.length
    });
  } catch (err) {
    if (transacao) await client.query('ROLLBACK').catch(function () {});
    console.error('LGPD: erro ao excluir a conta ' + id + ':', err.message);
    res.status(500).json({ message: 'Não foi possível excluir a conta agora. Tente novamente.' });
  } finally {
    client.release();
  }
}
