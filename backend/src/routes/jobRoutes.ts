import { Router } from 'express';
import { asyncRoute } from '../middleware/asyncRoute';
import { authenticateToken } from '../middleware/authMiddleware';
import { jobLimiter } from '../middleware/rateLimiter';
import { getJob } from '../controllers/quiz/getJob';

const router = Router();
router.use(jobLimiter, authenticateToken);

// GET /api/jobs/:id
router.get('/:id', asyncRoute(getJob));

export default router;
