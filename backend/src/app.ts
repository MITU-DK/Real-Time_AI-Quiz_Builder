import { allowedOrigin } from "./config/origins";
import express, { ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";

import authRoutes from "./routes/authRoutes";
import quizRoutes from "./routes/quizRoutes";
import gameRoutes from "./routes/gameRoutes";

dotenv.config();

const app = express();

// Trust Railway/Vercel reverse proxy so express-rate-limit can read
// X-Forwarded-For headers correctly. Without this it throwing an ValidationError on every request behind a cloud proxy.
app.set('trust proxy', 1);

// Security Middleware
// Sets secure HTTP headers (X-Content-Type-Options, etc.)
app.use(helmet());

app.use((req, res, next) => {
  if (allowedOrigin(req.headers.origin)) next();
  else res.status(403).json({ error: 'Origin is not allowed.' });
});
app.use(cors({ origin: (origin, cb) => cb(null, allowedOrigin(origin)), credentials: true }));
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: false, limit: '256kb' }));

// Global Rate Limiting, 100 requests per 15 minutes per IP.
// Prevents brute-force attacks on all API endpoints.
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});
app.use("/api", globalLimiter);

// Stricter limiter for auth routes (10 attempts per 15 minutes)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: "Too many login attempts. Please wait 15 minutes." },
});
app.use("/api/auth", authLimiter);

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/quizzes", quizRoutes);
app.use("/api/game", gameRoutes);

// Health Check Endpoint
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

// 404 Handler — catches any unknown routes
app.use((_req, res) => {
  res.status(404).json({ error: "Route not found." });
});

const handleError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status === 413 ? 413 : err.status === 400 ? 400 : 500;
  if (status === 500) console.error('[HTTP]', err);
  res.status(status).json({ error: status === 413 ? 'Request is too large.' :
    status === 400 ? 'Invalid request body.' : 'Internal server error.' });
};
app.use(handleError);
export default app;
