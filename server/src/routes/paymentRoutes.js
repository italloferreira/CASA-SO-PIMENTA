import { Router } from 'express';
import { optionalAuth } from '../middlewares/authMiddleware.js';
import { paymentLimiter, guestOrderLimiter } from '../middlewares/rateLimiter.js';
import {
  processCard,
  processPix,
  handleWebhook,
  getPaymentStatus,
  getMpPublicKey
} from '../controllers/paymentController.js';

const router = Router();

/* Compra sem conta: pagar e consultar o status aceitam visitante. Quem pode cada pedido é decidido no
   controller (utils/acessoPedido.js): pedido de conta só com o login do dono; pedido de visitante só
   com a chave do pedido (cabeçalho X-Chave-Pedido). */
router.post('/process-card', optionalAuth, paymentLimiter, processCard);
router.post('/process-pix', optionalAuth, paymentLimiter, processPix);
router.post('/webhook', handleWebhook);
router.get('/status/:paymentId', optionalAuth, guestOrderLimiter, getPaymentStatus);

export default router;
