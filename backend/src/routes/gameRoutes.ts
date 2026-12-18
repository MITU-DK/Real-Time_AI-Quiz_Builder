import { asyncRoute } from '../middleware/asyncRoute';
import { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import { getGameResults } from '../controllers/game/results';
import { getGameReport } from '../controllers/game/report';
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

export default router;
