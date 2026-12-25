import { adminNewOrderEmail, customerOrderConfirmationEmail, orderStatusChangeEmail } from '../utils/emailTemplates.js';
import { pool } from '../database/connection.js';
import { canTransition, isValidStatusForType } from '../config/orderStatusMachine.js';
import { freteDoPedido } from './shippingController.js';
import { novoNonce, chaveDoPedido, chaveConfere, chaveDaRequisicao, linkAcompanharPedido } from '../utils/acessoPedido.js';
import { getMailFrom } from '../utils/mailFrom.js';
import { sendMail } from '../utils/mailer.js';
import { calcularValorPagamento, buscarDescontoPixPercent } from '../utils/valorPagamento.js';
import { formaPagamentoValida, validarCupom, calcularDescontoCupom, agoraParaCupom, respostaErroCupom, identificarCliente, clienteJaUsouCupom, VALIDACAO_CUPOM_JA_USADO } from '../utils/cupom.js';
import { aoCancelarPedido } from '../services/cancelamentoPedido.js';
import { validarRastreio } from '../utils/rastreio.js';
import { temPixEmAberto, clientePodeCancelar, encerrarPixComTrava, soltarTrava, aindaPodeCancelarDepoisDoPix, RESPOSTAS_CANCELAMENTO } from '../services/cancelamentoSeguro.js';
import crypto from 'crypto';

function generatePickupCode() {
  return String(crypto.randomInt(100000, 999999));
}

const VALID_DELIVERY_TYPES = ['delivery', 'pickup', 'negotiate'];

export async function createOrder(req, res) {
  const {
    customer_name,
    customer_email,
    customer_phone,
    delivery_type,
    cep, address, number, neighborhood, complement,
    city, state,
    items,
    delivery_fee: _delivery_fee_raw,
    shipping_service,
    shipping_amount,
    box_amount: box_amount_raw,
    total_weight,
    selected_box,
    notes,
    payment_method,
    coupon_code
  } = req.body;

  if (!customer_name || !customer_phone || !items || items.length === 0) {
    return res.status(400).json({
      message: 'Dados do cliente e itens são obrigatórios.'
    });
  }

  if (delivery_type && !VALID_DELIVERY_TYPES.includes(delivery_type)) {
    return res.status(400).json({
      message: 'Tipo de entrega inválido. Valores aceitos: delivery, pickup, negotiate.'
    });
  }

  const effectiveDeliveryType = delivery_type || 'delivery';

  // a forma de pagamento decide se o cupom vale e quanto será cobrado
  const formaPagamento = payment_method || 'pix';
  if (!formaPagamentoValida(formaPagamento)) {
    return res.status(400).json({
      success: false,
      message: 'Forma de pagamento inválida. Valores aceitos: pix, cartao.'
    });
  }

  if (effectiveDeliveryType === 'delivery' && !cep) {
    return res.status(400).json({
      message: 'CEP é obrigatório para entrega.'
    });
  }

  // compra sem conta: o e-mail é por onde o cliente recebe a confirmação e o link do pedido
  if (!req.user && !/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(String(customer_email || '').trim())) {
    return res.status(400).json({
      message: 'Informe um e-mail válido para receber a confirmação do pedido.'
    });
  }

  let subtotal = 0;
  const orderItems = [];

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    for (const item of items) {
      if (!item.product_id && !item.kit_id) {
        throw Object.assign(new Error('Cada item deve ter product_id ou kit_id.'), { status: 400 });
      }
      if (item.product_id && item.kit_id) {
        throw Object.assign(new Error('Item deve ter product_id ou kit_id, não ambos.'), { status: 400 });
      }

      if (item.product_id) {
        const productResult = await client.query(`
          SELECT * FROM products
          WHERE id = $1 AND is_active = 1
          FOR UPDATE
        `, [item.product_id]);

        const product = productResult.rows[0];

        if (!product) {
          throw Object.assign(new Error(`Produto ${item.product_id} não encontrado.`), { status: 400 });
        }

        if (!product.stock) {
          throw Object.assign(new Error(`O produto "${product.name}" está fora de estoque.`), { status: 400 });
        }

        const salePrice = product.compare_price ? Number(product.compare_price) : Number(product.price);
        const total = salePrice * item.quantity;
        subtotal += total;

        orderItems.push({
          product_id: product.id,
          kit_id: null,
          item_name: product.name,
          unit_price: salePrice,
          quantity: item.quantity,
          total
        });
      }

      if (item.kit_id) {
        const kitResult = await client.query(`
          SELECT * FROM kits
          WHERE id = $1 AND is_active = 1
          FOR UPDATE
        `, [item.kit_id]);

        const kit = kitResult.rows[0];

        if (!kit) {
          throw Object.assign(new Error(`Kit ${item.kit_id} não encontrado.`), { status: 400 });
        }

        if (!kit.stock) {
          throw Object.assign(new Error(`O kit "${kit.name}" está fora de estoque.`), { status: 400 });
        }

        const total = Number(kit.price) * item.quantity;
        subtotal += total;

        orderItems.push({
          product_id: null,
          kit_id: kit.id,
          item_name: kit.name,
          unit_price: Number(kit.price),
          quantity: item.quantity,
          total
        });
      }
    }

    // frete do serviço escolhido na tela (PAC ou SEDEX), cotado de novo no servidor como na tela
    let serverDeliveryFee = 0;
    let servicoDoFrete = null;
    if (effectiveDeliveryType === 'delivery') {
      const frete = await freteDoPedido(items, cep, shipping_service, client);
      if (frete.erro) {
        throw Object.assign(new Error(frete.erro), { status: 400 });
      }
      serverDeliveryFee = frete.valor;
      servicoDoFrete = frete.servico;
    }
    const deliveryFeeValue = serverDeliveryFee;
    const boxAmountValue = Number(box_amount_raw) || 0;
    let couponData = null;
    let couponDiscount = 0;

    if (coupon_code) {
      // FOR UPDATE: dois pedidos ao mesmo tempo não passam juntos do limite de usos
      const couponResult = await client.query('SELECT * FROM coupons WHERE code = $1 FOR UPDATE', [String(coupon_code).toUpperCase()]);
      const coupon = couponResult.rows[0];

      const validacao = validarCupom(coupon, {
        agora: await agoraParaCupom(client, coupon),
        subtotal,
        formaPagamento
      });
      if (!validacao.valido) {
        throw Object.assign(new Error(validacao.mensagem), { status: 400, success: false, cupom: { validacao, coupon } });
      }

      // um uso por cliente (mesma conta, CPF, e-mail ou telefone de um pedido pago com este cupom)
      const cliente = identificarCliente({ userId: req.user?.id, email: customer_email, telefone: customer_phone, cpf: req.body.cpf });
      if (await clienteJaUsouCupom(client, coupon, cliente)) {
        throw Object.assign(new Error(VALIDACAO_CUPOM_JA_USADO.mensagem), {
          status: 400, success: false, cupom: { validacao: VALIDACAO_CUPOM_JA_USADO, coupon }
        });
      }

      couponDiscount = calcularDescontoCupom(coupon, subtotal);
      couponData = { id: coupon.id, code: coupon.code, discount: couponDiscount, allowed_payment_methods: coupon.allowed_payment_methods };
    }

    // total gravado = valor que será cobrado na forma escolhida (com o desconto Pix, quando houver)
    const descontoPixPercent = formaPagamento === 'pix' ? await buscarDescontoPixPercent(client) : 0;
    const valor = calcularValorPagamento(
      { subtotal, delivery_fee: deliveryFeeValue, coupon_discount: couponDiscount, coupon_code: couponData ? couponData.code : null },
      formaPagamento,
      { descontoPixPercent, cupom: couponData }
    );
    if (!valor.permitido) {
      throw Object.assign(new Error(valor.mensagem), { status: 400, success: false });
    }
    const total = valor.total;

    const orderResult = await client.query(`
      INSERT INTO orders (
        user_id, customer_name, customer_email, customer_phone,
        delivery_type, cep, address, number, neighborhood, complement,
        city, state,
        subtotal, delivery_fee, total,
        total_weight, selected_box, shipping_service,
        shipping_amount, box_amount,
        notes, payment_method,
        coupon_id, coupon_code, coupon_discount,
        guest_access_nonce
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
              $11, $12, $13, $14, $15,
              $16, $17, $18, $19, $20, $21, $22,
              $23, $24, $25, $26)
      RETURNING id, user_id, guest_access_nonce, total, subtotal, delivery_fee, status,
                payment_method, delivery_type, created_at,
                coupon_code, coupon_discount
    `, [
      req.user?.id || null,
      customer_name,
      customer_email || null,
      customer_phone,
      effectiveDeliveryType,
      effectiveDeliveryType === 'delivery' ? (cep || null) : null,
      effectiveDeliveryType === 'delivery' ? (address || null) : null,
      effectiveDeliveryType === 'delivery' ? (number || null) : null,
      effectiveDeliveryType === 'delivery' ? (neighborhood || null) : null,
      effectiveDeliveryType === 'delivery' ? (complement || null) : null,
      effectiveDeliveryType === 'delivery' ? (city || null) : null,
      effectiveDeliveryType === 'delivery' ? (state || null) : null,
      subtotal,
      deliveryFeeValue,
      total,
      total_weight || null,
      selected_box || null,
      // serviço e valor do frete que o servidor cotou (não os que vieram da tela)
      effectiveDeliveryType === 'delivery' ? servicoDoFrete : (shipping_service || null),
      effectiveDeliveryType === 'delivery' ? serverDeliveryFee : null,
      boxAmountValue || null,
      notes || null,
      formaPagamento,
      couponData ? couponData.id : null,
      couponData ? couponData.code : null,
      couponData ? couponData.discount : 0,
      // pedido de visitante ganha a chave de acesso (pedido de conta usa o login)
      req.user?.id ? null : novoNonce()
    ]);

    const orderId = orderResult.rows[0].id;

    for (const orderItem of orderItems) {
      await client.query(`
        INSERT INTO order_items (order_id, product_id, kit_id, item_name, unit_price, quantity, total)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        orderId,
        orderItem.product_id,
        orderItem.kit_id,
        orderItem.item_name,
        orderItem.unit_price,
        orderItem.quantity,
        orderItem.total
      ]);
    }

    if (couponData) {
      await client.query(`
        UPDATE coupons SET times_used = times_used + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1
      `, [couponData.id]);
    }

    await client.query('COMMIT');

    const orderData = orderResult.rows[0];

    try {
      const adminEmailResult = await pool.query(`SELECT value FROM settings WHERE key = 'contact_email'`);
      const adminEmail = adminEmailResult.rows[0]?.value || getMailFrom().email;

      // mesmo valor que será cobrado no Pix/cartão (o e-mail sai antes do pagamento)
      const orderForEmail = {
        id: orderData.id,
        customer_name,
        customer_email: customer_email || '',
        customer_phone,
        address, number, neighborhood, city, state, cep,
        delivery_type: orderData.delivery_type,
        payment_method: orderData.payment_method || 'pix',
        items: orderItems,
        subtotal: Number(orderData.subtotal),
        delivery_fee: Number(orderData.delivery_fee),
        total: valor.total,
        coupon_code: orderData.coupon_code,
        coupon_discount: valor.descontoCupom,
        pix_discount: valor.descontoPix,
        acompanhar_url: linkAcompanharPedido(orderData)
      };

      const fromAddr = getMailFrom();

      if (adminEmail) {
        await sendMail({
          to: adminEmail,
          from: fromAddr,
          subject: 'Novo pedido #' + orderData.id + ' (aguardando pagamento) — Casa Só Pimenta',
          html: adminNewOrderEmail(orderForEmail)
        });
      }

      /* Cliente: no Pix, "pedido recebido, falta pagar" (o QR Code vale 1 hora). No cartão, nada agora:
         quem teve o cartão recusado não recebe "pedido recebido". Nos dois, o e-mail "Pagamento
         confirmado" sai quando o pagamento é aprovado (services/avisosPedido.js). */
      if (customer_email && formaPagamento === 'pix') {
        await sendMail({
          to: customer_email,
          from: fromAddr,
          subject: 'Pedido #' + orderData.id + ' recebido: falta pagar o Pix — Casa Só Pimenta',
          html: customerOrderConfirmationEmail(orderForEmail)
        });
      }
    } catch (emailErr) {
      console.error('Erro ao enviar email de notificação:', emailErr.message);
    }

    res.status(201).json({
      success: true,
      order: {
        id: orderData.id,
        total: Number(orderData.total),
        subtotal: Number(orderData.subtotal),
        delivery_fee: Number(orderData.delivery_fee),
        status: orderData.status,
        payment_method: orderData.payment_method,
        delivery_type: orderData.delivery_type,
        created_at: orderData.created_at,
        customer_name,
        customer_email,
        customer_phone,
        cep,
        address,
        city,
        state,
        coupon_code: orderData.coupon_code,
        coupon_discount: orderData.coupon_discount ? Number(orderData.coupon_discount) : 0,
        // compra sem conta: só nesta resposta (e no link do e-mail) o cliente recebe a chave do pedido
        access_key: orderData.guest_access_nonce ? chaveDoPedido(orderData.id, orderData.guest_access_nonce) : undefined
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.cupom) {
      // cupom recusado: resposta com o motivo (e onde ele vale, quando é a forma de pagamento)
      console.warn('Pedido recusado pelo cupom:', err.message);
      return res.status(400).json(respostaErroCupom(err.cupom.validacao, err.cupom.coupon));
    }
    console.error('Erro ao criar pedido:', err);
    res.status(err.status || 500).json({
      success: err.success !== undefined ? err.success : undefined,
      message: err.message || 'Erro ao criar pedido.'
    });
  } finally {
    client.release();
  }
}

export async function listOrders(req, res) {
  try {
    const { delivery_type, status, limit, offset } = req.query;
    let query = 'SELECT * FROM orders';
    const params = [];
    const conditions = [];

    if (delivery_type) {
      params.push(delivery_type);
      conditions.push(`delivery_type = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' ORDER BY created_at DESC';

    const limitVal = Math.min(Math.max(parseInt(limit) || 100, 1), 500);
    const offsetVal = Math.max(parseInt(offset) || 0, 0);

    params.push(limitVal);
    query += ` LIMIT $${params.length}`;
    params.push(offsetVal);
    query += ` OFFSET $${params.length}`;

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('Erro ao listar pedidos:', err);
    res.status(500).json({ message: 'Erro ao listar pedidos.' });
  }
}

export async function getOrderById(req, res) {
  try {
    const { id } = req.params;

    const orderResult = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    const order = orderResult.rows[0];

    if (!order) {
      return res.status(404).json({ message: 'Pedido não encontrado.' });
    }

    const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [id]);

    res.json({ ...order, items: itemsResult.rows });
  } catch (err) {
    console.error('Erro ao buscar pedido:', err);
    res.status(500).json({ message: 'Erro ao buscar pedido.' });
  }
}

export async function getMyOrders(req, res) {
  try {
    const userId = req.user.id;

    const ordersResult = await pool.query(`
      SELECT o.*,
        COALESCE(
          json_agg(
            CASE WHEN oi.id IS NOT NULL THEN
              json_build_object(
                'id', oi.id, 'order_id', oi.order_id, 'product_id', oi.product_id,
                'kit_id', oi.kit_id, 'item_name', oi.item_name, 'unit_price', oi.unit_price,
                'quantity', oi.quantity, 'total', oi.total
              )
            END
          ) FILTER (WHERE oi.id IS NOT NULL),
          '[]'
        ) as items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.user_id = $1
      GROUP BY o.id
      ORDER BY o.created_at DESC
    `, [userId]);

    res.json({ orders: ordersResult.rows });
  } catch (err) {
    console.error('Erro ao listar pedidos do usuário:', err);
    res.status(500).json({ message: 'Erro ao listar seus pedidos.' });
  }
}

export async function getMyOrderById(req, res) {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const orderResult = await pool.query(`
      SELECT o.*,
        COALESCE(
          json_agg(
            CASE WHEN oi.id IS NOT NULL THEN
              json_build_object(
                'id', oi.id, 'order_id', oi.order_id, 'product_id', oi.product_id,
                'kit_id', oi.kit_id, 'item_name', oi.item_name, 'unit_price', oi.unit_price,
                'quantity', oi.quantity, 'total', oi.total
              )
            END
          ) FILTER (WHERE oi.id IS NOT NULL),
          '[]'
        ) as items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.id = $1 AND o.user_id = $2
      GROUP BY o.id
    `, [id, userId]);

    const order = orderResult.rows[0];

    if (!order) {
      return res.status(404).json({ message: 'Pedido não encontrado.' });
    }

    res.json(order);
  } catch (err) {
    console.error('Erro ao buscar pedido:', err);
    res.status(500).json({ message: 'Erro ao buscar pedido.' });
  }
}

/* GET /api/orders/acompanhar/:id — pedido de visitante, com a chave no cabeçalho X-Chave-Pedido
   (link do e-mail / da tela de confirmação). Sem a chave certa responde 404, igual a pedido que não
   existe: não revela quais números de pedido existem. Só os campos que a página do pedido mostra. */
const CAMPOS_PEDIDO_VISITANTE = [
  'id', 'status', 'created_at', 'customer_name', 'delivery_type', 'cep', 'address', 'number', 'neighborhood',
  'complement', 'city', 'state', 'payment_method', 'payment_status', 'payment_mp_status', 'payment_review',
  'payment_external_id', 'pix_expires_at', 'subtotal', 'delivery_fee', 'shipping_amount', 'shipping_service',
  'total', 'coupon_code', 'coupon_discount', 'tracking_code', 'tracking_url', 'pickup_code', 'cancel_reason', 'items'
];

// "an***@gmail.com": a página mostra para qual e-mail a conta seria criada, sem expor o endereço inteiro
function mascararEmail(email) {
  const m = /^([^@]{1,64})@(.+)$/.exec(String(email || '').trim());
  if (!m) return null;
  return m[1].slice(0, 2) + '***@' + m[2];
}

/* POST /api/orders/:id/vincular — cliente logado junta à conta um pedido que fez sem conta.
   Precisa da chave do pedido (X-Chave-Pedido) E do mesmo e-mail na conta e no pedido: link vazado não
   basta para alguém puxar o pedido de outra pessoa para a própria conta. */
export async function vincularPedido(req, res) {
  const naoEncontrado = () => res.status(404).json({ message: 'Pedido não encontrado.' });
  const id = String(req.params.id || '');
  if (!/^\d{1,9}$/.test(id)) return naoEncontrado();
  const pedido = (await pool.query('SELECT * FROM orders WHERE id = $1', [Number(id)])).rows[0];
  if (!pedido || !chaveConfere(pedido, chaveDaRequisicao(req))) return naoEncontrado();
  if (Number(pedido.user_id) === Number(req.user.id)) return res.json({ message: 'Este pedido já está na sua conta.', vinculado: true });
  if (pedido.user_id) return res.status(409).json({ message: 'Este pedido já está em outra conta.', error_code: 'pedido_ja_vinculado' });
  const usuario = (await pool.query('SELECT email FROM users WHERE id = $1', [req.user.id])).rows[0];
  const mesmo = usuario && String(usuario.email || '').trim().toLowerCase() === String(pedido.customer_email || '').trim().toLowerCase();
  if (!mesmo) {
    return res.status(403).json({ message: 'Este pedido foi feito com outro e-mail. Entre na conta com o mesmo e-mail do pedido.', error_code: 'email_diferente' });
  }
  const r = await pool.query('UPDATE orders SET user_id = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id IS NULL', [req.user.id, pedido.id]);
  if (r.rowCount !== 1) return res.status(409).json({ message: 'Este pedido já está em outra conta.', error_code: 'pedido_ja_vinculado' });
  res.json({ message: 'Pedido juntado à sua conta.', vinculado: true });
}

export async function getGuestOrder(req, res) {
  const naoEncontrado = () => res.status(404).json({ message: 'Pedido não encontrado.' });
  try {
    const id = String(req.params.id || '');
    if (!/^\d{1,9}$/.test(id)) return naoEncontrado();
    const chave = chaveDaRequisicao(req);
    if (!chave) return naoEncontrado();

    const result = await pool.query(`
      SELECT o.*,
        COALESCE(
          json_agg(
            CASE WHEN oi.id IS NOT NULL THEN
              json_build_object(
                'id', oi.id, 'order_id', oi.order_id, 'product_id', oi.product_id,
                'kit_id', oi.kit_id, 'item_name', oi.item_name, 'unit_price', oi.unit_price,
                'quantity', oi.quantity, 'total', oi.total
              )
            END
          ) FILTER (WHERE oi.id IS NOT NULL),
          '[]'
        ) as items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.id = $1 AND o.guest_access_nonce IS NOT NULL
      GROUP BY o.id
    `, [Number(id)]);

    const order = result.rows[0];
    if (!order || !chaveConfere(order, chave)) return naoEncontrado();

    const resposta = {};
    for (const campo of CAMPOS_PEDIDO_VISITANTE) resposta[campo] = order[campo];
    resposta.visitante = true;
    resposta.na_conta = !!order.user_id; // já juntado a uma conta (a página não oferece criar conta de novo)
    resposta.email_mascarado = mascararEmail(order.customer_email);
    res.set('Cache-Control', 'no-store');
    res.json(resposta);
  } catch (err) {
    console.error('Erro ao buscar pedido de visitante:', err);
    res.status(500).json({ message: 'Erro ao buscar pedido.' });
  }
}

export async function updateOrderStatus(req, res) {
  try {
    const { id } = req.params;
    const { status: newStatus } = req.body;

    // código e link de rastreio vão para a página do pedido e para o e-mail: só formatos seguros
    const rastreio = validarRastreio(req.body);
    if (!rastreio.ok) {
      return res.status(400).json({ message: rastreio.mensagem });
    }
    const tracking_code = rastreio.codigo;
    const tracking_url = rastreio.url;

    if (!/^\d{1,9}$/.test(String(id))) {
      return res.status(404).json({ message: 'Pedido não encontrado.' });
    }

    // admin cancelando pedido com Pix gerado: encerra o QR Code no Mercado Pago antes (mesma regra do cliente)
    let travaPix = null;
    if (newStatus === 'cancelled') {
      const previa = (await pool.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];
      if (previa && temPixEmAberto(previa)) {
        const encerramento = await encerrarPixComTrava(previa.id);
        if (!encerramento.ok) {
          const r = RESPOSTAS_CANCELAMENTO[encerramento.efeito];
          return res.status(r.status).json(r.body);
        }
        travaPix = encerramento.trava;
      }
    }

    /* troca de status com o pedido travado (FOR UPDATE): não atropela o aviso de pagamento nem a
       rotina do Pix vencido. Cancelamento devolve o uso do cupom na mesma transação. */
    const client = await pool.connect();
    let order;
    let pickupCode = null;
    try {
      await client.query('BEGIN');
      const orderResult = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id]);
      order = orderResult.rows[0];

      if (!order) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Pedido não encontrado.' });
      }

      // o Pix foi encerrado no Mercado Pago, mas o pedido mudou no meio (ex.: pagamento chegou): não cancela
      if (travaPix && !aindaPodeCancelarDepoisDoPix(order, travaPix)) {
        await client.query('ROLLBACK');
        return res.status(409).json(order.payment_status !== 'pending'
          ? RESPOSTAS_CANCELAMENTO.ja_pago.body
          : { message: 'O pedido mudou enquanto cancelávamos. Confira e tente de novo.', error_code: 'order_changed' });
      }

      if (!canTransition(order.status, newStatus, order.delivery_type)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message: `Transição de "${order.status}" para "${newStatus}" não é permitida para ${order.delivery_type === 'pickup' ? 'retirada' : 'entrega'}.`
        });
      }

      if (newStatus === 'withdrawn') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message: 'Confirmação de retirada deve ser feita com validação do código de retirada.'
        });
      }

      if (order.delivery_type === 'pickup' && newStatus === 'ready_for_pickup') {
        pickupCode = generatePickupCode();
        await client.query(`
          UPDATE orders
          SET status = $1, pickup_code = $2, pickup_code_generated_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $3
        `, [newStatus, pickupCode, id]);
      } else {
        await client.query(`
          UPDATE orders
          SET status = $1,
              tracking_code = COALESCE($2, tracking_code),
              tracking_url = COALESCE($3, tracking_url),
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $4
        `, [newStatus, tracking_code || null, tracking_url || null, id]);
        if (newStatus === 'cancelled') {
          await aoCancelarPedido(client, order.id, 'admin');
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
      await soltarTrava(id, travaPix);
    }

    const currentStatus = order.status;
    const fromAddr = getMailFrom();

    async function sendStatusEmail(updatedFields, subject) {
      if (!order.customer_email) return;
      try {
        const updatedOrder = { ...order, ...updatedFields };
        await sendMail({
          to: order.customer_email,
          from: fromAddr,
          subject: subject,
          html: orderStatusChangeEmail(updatedOrder, currentStatus, newStatus)
        });
      } catch (emailErr) {
        console.error('Erro ao enviar email de status:', emailErr.message);
      }
    }

    if (pickupCode) {
      console.log(`Pedido #${id} pronto para retirada. Código: ${pickupCode}`);

      await sendStatusEmail(
        { status: newStatus, pickup_code: pickupCode },
        'Pedido #' + id + ' pronto para retirada! — Casa Só Pimenta'
      );

      return res.json({
        message: 'Pedido marcado como pronto para retirada.',
        pickup_code: pickupCode
      });
    }

    const subjectLabels = {
      confirmed: 'confirmado',
      shipped: 'enviado',
      delivered: 'entregue',
      preparing: 'em preparação',
      cancelled: 'cancelado'
    };
    const label = subjectLabels[newStatus] || newStatus;

    await sendStatusEmail(
      { status: newStatus, tracking_code, tracking_url },
      'Pedido #' + id + ' ' + label + ' — Casa Só Pimenta'
    );

    res.json({
      message: 'Status do pedido atualizado.',
      tracking_code: tracking_code || undefined,
      tracking_url: tracking_url || undefined
    });
  } catch (err) {
    console.error('Erro ao atualizar status do pedido:', err);
    res.status(500).json({ message: 'Erro ao atualizar status do pedido.' });
  }
}

export async function confirmPickup(req, res) {
  try {
    const { id } = req.params;
    const { pickup_code } = req.body;

    if (!pickup_code) {
      return res.status(400).json({ message: 'Código de retirada é obrigatório.' });
    }

    const orderResult = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    const order = orderResult.rows[0];

    if (!order) {
      return res.status(404).json({ message: 'Pedido não encontrado.' });
    }

    if (order.delivery_type !== 'pickup') {
      return res.status(400).json({ message: 'Este pedido não é do tipo retirada.' });
    }

    if (order.status !== 'ready_for_pickup') {
      return res.status(400).json({
        message: `Pedido está "${order.status}". Só é possível retirar pedidos "pronto para retirada".`
      });
    }

    if (!order.pickup_code) {
      return res.status(400).json({ message: 'Este pedido não possui código de retirada.' });
    }

    if (order.pickup_code !== pickup_code) {
      console.log(`Tentativa de retirada inválida para pedido #${id}: código incorreto.`);
      return res.status(400).json({ message: 'Código de retirada inválido.' });
    }

    await pool.query(`
      UPDATE orders
      SET status = 'withdrawn', pickup_code = NULL,
          pickup_code_generated_at = NULL,
          withdrawn_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
    `, [id]);

    console.log(`Pedido #${id} retirado com sucesso pelo admin.`);

    if (order.customer_email) {
      try {
        const fromAddr = getMailFrom();
        const updatedOrder = { ...order, status: 'withdrawn' };
        await sendMail({
          to: order.customer_email,
          from: fromAddr,
          subject: 'Pedido #' + id + ' retirado — Casa Só Pimenta',
          html: orderStatusChangeEmail(updatedOrder, 'ready_for_pickup', 'withdrawn')
        });
      } catch (emailErr) {
        console.error('Erro ao enviar email de retirada:', emailErr.message);
      }
    }

    res.json({ message: 'Retirada confirmada com sucesso.' });
  } catch (err) {
    console.error('Erro ao confirmar retirada:', err);
    res.status(500).json({ message: 'Erro ao confirmar retirada.' });
  }
}

export async function cancelMyOrder(req, res) {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    if (!/^\d{1,9}$/.test(String(id))) {
      return res.status(404).json({ message: 'Pedido não encontrado.' });
    }

    // regra do cliente: só pedido pendente e ainda não pago (pago ou em análise: fala com a loja)
    const previa = (await pool.query('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [id, userId])).rows[0];
    if (!previa) {
      return res.status(404).json({ message: 'Pedido não encontrado.' });
    }
    const regra = clientePodeCancelar(previa);
    if (!regra.pode) {
      return res.status(400).json({ message: regra.mensagem, error_code: regra.codigo });
    }

    // Pix gerado: encerra o QR Code no Mercado Pago antes (pago no meio: não cancela; sem resposta: não cancela)
    let travaPix = null;
    if (temPixEmAberto(previa)) {
      const encerramento = await encerrarPixComTrava(previa.id);
      if (!encerramento.ok) {
        const r = RESPOSTAS_CANCELAMENTO[encerramento.efeito];
        return res.status(r.status).json(r.body);
      }
      travaPix = encerramento.trava;
    }

    /* pedido travado (FOR UPDATE) da conferência até o cancelamento: um pagamento confirmado no
       meio não é atropelado. O uso do cupom volta na mesma transação. */
    const client = await pool.connect();
    let order;
    try {
      await client.query('BEGIN');
      const orderResult = await client.query('SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, userId]);
      order = orderResult.rows[0];

      const deNovo = clientePodeCancelar(order);
      if (!deNovo.pode || !aindaPodeCancelarDepoisDoPix(order, travaPix)) {
        await client.query('ROLLBACK');
        const mudou = order && order.payment_status !== 'pending';
        return mudou
          ? res.status(409).json(RESPOSTAS_CANCELAMENTO.ja_pago.body)
          : res.status(deNovo.pode ? 409 : (deNovo.codigo === 'not_found' ? 404 : 400)).json({
            message: deNovo.pode ? 'O pedido mudou enquanto cancelávamos. Confira e tente de novo.' : deNovo.mensagem,
            error_code: deNovo.codigo || 'order_changed'
          });
      }

      await client.query(`
        UPDATE orders SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = $1
      `, [order.id]);
      await aoCancelarPedido(client, order.id, 'cliente');
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
      await soltarTrava(id, travaPix);
    }

    console.log(`Pedido #${id} cancelado pelo cliente ${userId}.`);

    /* Notificar cliente */
    if (order.customer_email) {
      try {
        const fromAddr = getMailFrom();
        const updatedOrder = { ...order, status: 'cancelled' };
        await sendMail({
          to: order.customer_email,
          from: fromAddr,
          subject: 'Pedido #' + id + ' cancelado — Casa Só Pimenta',
          html: orderStatusChangeEmail(updatedOrder, order.status, 'cancelled')
        });
      } catch (emailErr) {
        console.error('Erro ao enviar email de cancelamento:', emailErr.message);
      }
    }

    /* Notificar admin */
    try {
      const adminResult = await pool.query("SELECT email FROM users WHERE role = 'admin' LIMIT 1");
      if (adminResult.rows.length > 0) {
        const adminEmail = adminResult.rows[0].email;
        const fromAddr = getMailFrom();
        const adminSiteUrl = (process.env.FRONTEND_URL || 'http://localhost:5500/site/pages/index.html').replace('/site/pages/index.html', '');
        const safeName = String(order.customer_name).replace(/[&<>"']/g, function (m) {
          if (m === '&') return '&amp;'; if (m === '<') return '&lt;'; if (m === '>') return '&gt;'; if (m === '"') return '&quot;'; return '&#39;';
        });
        await sendMail({
          to: adminEmail,
          from: fromAddr,
          subject: 'Pedido #' + id + ' cancelado pelo cliente — Casa Só Pimenta',
          html: '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;">' +
            '<h2 style="color:#dc2626;">Pedido cancelado pelo cliente</h2>' +
            '<p>O pedido <strong>#' + Number(id) + '</strong> foi cancelado pelo cliente <strong>' + safeName + '</strong>.</p>' +
            '<p style="color:#666;font-size:14px;">Acesse o painel admin para mais detalhes e para realizar o estorno se necess\u00e1rio.</p>' +
            '<a href="' + adminSiteUrl + '/site/pages/admin/pedidos/index.html" style="display:inline-block;padding:12px 24px;background:#dc2626;color:white;text-decoration:none;border-radius:6px;">Ver no painel</a>' +
          '</div>'
        });
      }
    } catch (emailErr) {
      console.error('Erro ao notificar admin sobre cancelamento:', emailErr.message);
    }

    res.json({ message: 'Pedido cancelado com sucesso.' });
  } catch (err) {
    console.error('Erro ao cancelar pedido:', err);
    res.status(500).json({ message: 'Erro ao cancelar pedido.' });
  }
}
