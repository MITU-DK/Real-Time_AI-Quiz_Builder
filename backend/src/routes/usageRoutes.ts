import { Router } from 'express';
import { asyncRoute } from '../middleware/asyncRoute';
import { authenticateToken } from '../middleware/authMiddleware';
import { aiUsage } from '../services/aiQuota';

const router = Router();

// GET /api/usage — how much of today's AI allowance the signed-in teacher has used
router.get('/', authenticateToken, asyncRoute(async (req, res) => { res.json(await aiUsage(req.user!.userId)); }));

export default router;
