import { Router } from 'express';
import {
  listCoupons,
  getCouponById,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  validateCoupon
} from '../controllers/couponController.js';
import { authMiddleware, adminMiddleware, optionalAuth } from '../middlewares/authMiddleware.js';
import { adminLimiter, couponValidateLimiter } from '../middlewares/rateLimiter.js';

const router = Router();

router.get('/', authMiddleware, adminMiddleware, adminLimiter, listCoupons);
router.get('/:id', authMiddleware, adminMiddleware, adminLimiter, getCouponById);
router.post('/', authMiddleware, adminMiddleware, adminLimiter, createCoupon);
router.put('/:id', authMiddleware, adminMiddleware, adminLimiter, updateCoupon);
router.delete('/:id', authMiddleware, adminMiddleware, adminLimiter, deleteCoupon);

// compra sem conta: visitante também valida cupom (a regra de 1 uso por pessoa usa e-mail, telefone e CPF)
router.post('/validate', optionalAuth, couponValidateLimiter, validateCoupon);

export default router;
