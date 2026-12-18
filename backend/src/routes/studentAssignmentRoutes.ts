import { Router } from 'express';
import { asyncRoute } from '../middleware/asyncRoute';
import { studentIpLimiter, attemptStartLimiter, attemptTokenLimiter } from '../middleware/rateLimiter';
import { getAssignmentInfo, startAttempt, getAttempt, submitAnswer } from '../controllers/assignment/studentFlow';

// Public routes for students. They have no account; /attempt and /answer need the attempt token header.
const router = Router({ mergeParams: true });

router.use(studentIpLimiter);
router.get('/:code', asyncRoute(getAssignmentInfo));
router.post('/:code/start', attemptStartLimiter, asyncRoute(startAttempt));
router.get('/:code/attempt', attemptTokenLimiter, asyncRoute(getAttempt));
router.post('/:code/answer', attemptTokenLimiter, asyncRoute(submitAnswer));

export default router;
