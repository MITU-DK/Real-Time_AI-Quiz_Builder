import { asyncRoute } from '../middleware/asyncRoute';
import { Router } from "express";
import { register, login, getMe } from "../controllers/auth";
import { authenticateToken } from "../middleware/authMiddleware";
import { loginAccountLimiter, loginIpLimiter, registerLimiter } from "../middleware/rateLimiter";

const router = Router();

// POST /api/auth/register — Create a new host account
router.post("/register", registerLimiter, asyncRoute(register));

// POST /api/auth/login — Login and receive a JWT
router.post("/login", loginIpLimiter, loginAccountLimiter, asyncRoute(login));

// GET /api/auth/me — Get current host profile (fresh from DB, token only in localStorage)
router.get("/me", authenticateToken, asyncRoute(getMe));

export default router;

