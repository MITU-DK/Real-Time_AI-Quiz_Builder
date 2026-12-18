import { Router } from 'express';
import { asyncRoute } from '../middleware/asyncRoute';
import { authenticateToken } from '../middleware/authMiddleware';
import { imageViewLimiter } from '../middleware/rateLimiter';
import { receiveImage, serveImage, uploadImage } from '../controllers/images';

const router = Router();

// POST /api/images — a host uploads one question picture
router.post('/', authenticateToken, receiveImage, asyncRoute(uploadImage));

// GET /api/images/:id — public: players have no account, and the random id cannot be guessed
router.get('/:id', imageViewLimiter, asyncRoute(serveImage));

export default router;
