import { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import { asyncRoute } from '../middleware/asyncRoute';
import { createAssignment, listAssignments, getSubmissions, getAssignmentReport } from '../controllers/assignment/hostAssignments';

const router = Router();

router.post('/', authenticateToken, asyncRoute(createAssignment));
router.get('/', authenticateToken, asyncRoute(listAssignments));
router.get('/:id/submissions', authenticateToken, asyncRoute(getSubmissions));
router.get('/:id/report', authenticateToken, asyncRoute(getAssignmentReport));

export default router;
