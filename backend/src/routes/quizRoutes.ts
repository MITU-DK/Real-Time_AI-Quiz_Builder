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
  duplicateQuiz,
  regenerateQuestion,
} from '../controllers/quiz';
import { setPublication } from '../controllers/library';
import { authenticateToken } from '../middleware/authMiddleware';
import { quizGenerationLimiter, regenerateLimiter } from '../middleware/rateLimiter';

const router = Router();

// All quiz routes are protected — requires a valid JWT
router.use(authenticateToken);

// POST   /api/quizzes/generate — Generate a quiz using Groq AI (rate limited)
router.post('/generate', quizGenerationLimiter, asyncRoute(generateQuizController));

// POST   /api/quizzes/generate-from-material — Generate a quiz from an uploaded PDF/text file or pasted text (same rate limit)
router.post('/generate-from-material', quizGenerationLimiter, receiveMaterial, asyncRoute(generateFromMaterialController));

// POST   /api/quizzes/regenerate-question — Ask the AI to rewrite one question of a draft
router.post('/regenerate-question', regenerateLimiter, asyncRoute(regenerateQuestion));

// GET    /api/quizzes          — List the logged-in host's quizzes, newest first (paginated)
router.get('/', asyncRoute(getMyQuizzes));

// POST   /api/quizzes          — Save a new quiz with questions (atomic transaction)
router.post('/', asyncRoute(createQuiz));

// GET    /api/quizzes/:id      — Get a specific quiz with all its questions
router.get('/:id', asyncRoute(getQuizById));

// POST   /api/quizzes/:id/duplicate — An independent copy in the same library
router.post('/:id/duplicate', asyncRoute(duplicateQuiz));

// PUT    /api/quizzes/:id/publication — Publish a quiz in the public library, or take it back
router.put('/:id/publication', asyncRoute(setPublication));

// PUT    /api/quizzes/:id      — Replace a quiz's title and questions (past games keep the version they were played with)
router.put('/:id', asyncRoute(updateQuiz));

// DELETE /api/quizzes/:id      — Archive a quiz (games already played keep their history)
router.delete('/:id', asyncRoute(deleteQuiz));

export default router;
