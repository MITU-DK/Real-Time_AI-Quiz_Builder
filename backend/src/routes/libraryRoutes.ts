import { Router } from 'express';
import { asyncRoute } from '../middleware/asyncRoute';
import { authenticateToken } from '../middleware/authMiddleware';
import { libraryCopyLimiter, libraryLimiter } from '../middleware/rateLimiter';
import { browseLibrary, copyFromLibrary, previewQuiz } from '../controllers/library';

const router = Router();

// GET  /api/library          — public: browse and search published quizzes
router.get('/', libraryLimiter, asyncRoute(browseLibrary));

// GET  /api/library/:id      — public: one published quiz, without its answers
router.get('/:id', libraryLimiter, asyncRoute(previewQuiz));

// POST /api/library/:id/copy — copy it into the signed-in teacher's quizzes
router.post('/:id/copy', libraryCopyLimiter, authenticateToken, asyncRoute(copyFromLibrary));

export default router;
