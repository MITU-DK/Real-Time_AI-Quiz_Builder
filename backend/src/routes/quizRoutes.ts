import { asyncRoute } from '../middleware/asyncRoute';
import { Router } from 'express';
import {
  createQuiz,
  getQuizById,
  getMyQuizzes,
  deleteQuiz,
  updateQuiz,
  generateQuizController,
  generateFromMaterialController,
  receiveMaterial,
} from '../controllers/quiz';
import { authenticateToken } from '../middleware/authMiddleware';
import { quizGenerationLimiter } from '../middleware/rateLimiter';

const router = Router();

// All quiz routes are protected — requires a valid JWT
router.use(authenticateToken);

// POST   /api/quizzes/generate — Generate a quiz using Groq AI (rate limited)
router.post('/generate', quizGenerationLimiter, asyncRoute(generateQuizController));

// POST   /api/quizzes/generate-from-material — Generate a quiz from an uploaded PDF/text file or pasted text (same rate limit)
router.post('/generate-from-material', quizGenerationLimiter, receiveMaterial, asyncRoute(generateFromMaterialController));

// GET    /api/quizzes          — List the logged-in host's quizzes, newest first (paginated)
router.get('/', asyncRoute(getMyQuizzes));

// POST   /api/quizzes          — Save a new quiz with questions (atomic transaction)
router.post('/', asyncRoute(createQuiz));

// GET    /api/quizzes/:id      — Get a specific quiz with all its questions
router.get('/:id', asyncRoute(getQuizById));

// PUT    /api/quizzes/:id      — Correct a quiz's title and existing questions
router.put('/:id', asyncRoute(updateQuiz));

// DELETE /api/quizzes/:id      — Archive a quiz (games already played keep their history)
router.delete('/:id', asyncRoute(deleteQuiz));

export default router;
