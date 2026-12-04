import { Router } from 'express';
import multer from 'multer';
import { uploadImage } from '../config/cloudinary.js';
import { authMiddleware, adminMiddleware } from '../middlewares/authMiddleware.js';

const router = Router();

// em memória: o arquivo só vai ao Cloudinary depois de passar pelo limite de tamanho
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024
  }
});

router.post(
  '/',
  authMiddleware,
  adminMiddleware,
  function (req, res, next) {
    upload.single('image')(req, res, function (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ message: 'Arquivo muito grande. Máximo permitido: 2 MB.' });
        }
        return res.status(400).json({ message: err.message });
      }
      if (err) {
        return res.status(400).json({ message: err.message });
      }
      next();
    });
  },
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        message: 'Nenhuma imagem enviada.'
      });
    }

    let result;
    try {
      result = await uploadImage(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ message: err.message });
    }

    res.status(201).json({
      message: 'Imagem enviada com sucesso.',
      image_url: result.secure_url
    });
  }
);

export default router;