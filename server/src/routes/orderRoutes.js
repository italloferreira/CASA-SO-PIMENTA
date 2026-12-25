import { Router } from 'express';

import {
  createOrder,
  listOrders,
  getOrderById,
  getMyOrders,
  getMyOrderById,
  updateOrderStatus,
  confirmPickup,
  cancelMyOrder,
  getGuestOrder,
  vincularPedido
} from '../controllers/orderController.js';

import { calculateShipping } from '../controllers/shippingController.js';

import { authMiddleware, adminMiddleware, optionalAuth } from '../middlewares/authMiddleware.js';
import { orderLimiter, shippingLimiter, pickupLimiter, guestOrderLimiter } from '../middlewares/rateLimiter.js';

const router = Router();

router.post('/', optionalAuth, orderLimiter, createOrder);
router.get('/my', authMiddleware, getMyOrders);
router.get('/my/:id', authMiddleware, getMyOrderById);
// compra sem conta: pedido de visitante pela chave do link (cabeçalho X-Chave-Pedido)
router.get('/acompanhar/:id', guestOrderLimiter, getGuestOrder);
// cliente logado junta à conta um pedido que fez sem conta (chave do pedido + mesmo e-mail)
router.post('/:id/vincular', authMiddleware, guestOrderLimiter, vincularPedido);
router.get('/', authMiddleware, adminMiddleware, listOrders);
router.get('/:id', authMiddleware, adminMiddleware, getOrderById);
router.patch('/:id/status', authMiddleware, adminMiddleware, updateOrderStatus);
router.post('/:id/confirm-pickup', authMiddleware, adminMiddleware, pickupLimiter, confirmPickup);
router.post('/:id/cancel', authMiddleware, cancelMyOrder);

// frete pelo CEP sem login (carrinho e checkout de visitante); limite por IP e cotação guardada por CEP + peso
router.post('/calculate-shipping', shippingLimiter, calculateShipping);

export default router;
