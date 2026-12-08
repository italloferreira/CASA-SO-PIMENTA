import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { listUsers, getUserById, updateUser, deleteUser, exportarMeusDados, excluirMinhaConta } from '../controllers/userController.js';
import { authMiddleware, adminMiddleware } from '../middlewares/authMiddleware.js';
import { adminLimiter } from '../middlewares/rateLimiter.js';

const router = Router();

// LGPD, para o próprio cliente logado. Limites próprios, contados por conta (vêm depois do authMiddleware):
// a exclusão confere a senha, então não pode virar um jeito de adivinhar a senha de quem deixou a sessão aberta
function porConta(req) {
  return 'conta-' + req.user.id;
}

const exportarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: porConta,
  message: { message: 'Muitos pedidos de cópia dos dados. Tente novamente em 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false
});

const excluirLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: porConta,
  message: { message: 'Muitas tentativas. Tente novamente em 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false
});

// antes de "/:id" (que é só para administradores)
router.get('/me/dados', authMiddleware, exportarLimiter, exportarMeusDados);
router.delete('/me', authMiddleware, excluirLimiter, excluirMinhaConta);

router.get('/', authMiddleware, adminMiddleware, adminLimiter, listUsers);
router.get('/:id', authMiddleware, adminMiddleware, adminLimiter, getUserById);
router.put('/:id', authMiddleware, adminMiddleware, adminLimiter, updateUser);
router.delete('/:id', authMiddleware, adminMiddleware, adminLimiter, deleteUser);

export default router;
