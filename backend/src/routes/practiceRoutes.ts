import { Router } from 'express';
import { asyncRoute } from '../middleware/asyncRoute';
import { practiceLimiter, studentIpLimiter } from '../middleware/rateLimiter';
import { addMistakes, answerPractice, deletePractice, getPractice } from '../controllers/practice';

// Public routes for students, who have no account; the practice token header says whose list it is.
const router = Router();

router.use(studentIpLimiter);
router.post('/', asyncRoute(addMistakes));
router.get('/', practiceLimiter, asyncRoute(getPractice));
router.post('/answer', practiceLimiter, asyncRoute(answerPractice));
router.delete('/', practiceLimiter, asyncRoute(deletePractice));

export default router;
