import { asyncRoute } from '../middleware/asyncRoute';
import { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import { getGameResults } from '../controllers/game/results';
import { getGameReport } from '../controllers/game/report';
import { summariseGame } from '../controllers/game/summary';
import { summaryLimiter } from '../middleware/rateLimiter';
import { hostGame } from '../controllers/game/hostGame';
import { listSessions } from '../controllers/game/listSessions';

const router = Router();

// POST /api/game/host
// Accepts { "quizId": number }. Generates a PIN and creates a live game session.
// Requires a valid JWT (must be the owner of the quiz).
router.post('/host', authenticateToken, asyncRoute(hostGame));

// GET /api/game/sessions
// The host's started games, newest first (paginated).
router.get('/sessions', authenticateToken, asyncRoute(listSessions));

// GET /api/game/:pin/results
// Returns the final leaderboard for a completed game.
// Requires a valid JWT.
router.get('/:pin/results', authenticateToken, asyncRoute(getGameResults));

// GET /api/game/:pin/report
router.get('/:pin/report', authenticateToken, asyncRoute(getGameReport));

// POST /api/game/:pin/summary
// An AI summary of what the class struggled with, from counts only. Cached per game; { regenerate: true } writes a new one.
router.post('/:pin/summary', authenticateToken, summaryLimiter, asyncRoute(summariseGame));

export default router;
