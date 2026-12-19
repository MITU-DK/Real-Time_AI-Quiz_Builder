import { logger } from './services/logger';
import { snapshot, prometheusText } from './services/metrics';
import { INSTANCE_ID } from './config/instance';
import { storable } from './schemas/text';
import { allowedOrigin } from "./config/origins";
import express, { ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { sharedLimiterOptions } from "./middleware/rateLimitStore";
import dotenv from "dotenv";

import pool from "./db/pool";
import { redis } from "./config/redis";
import authRoutes from "./routes/authRoutes";
import quizRoutes from "./routes/quizRoutes";
import gameRoutes from "./routes/gameRoutes";
import jobRoutes from "./routes/jobRoutes";
import imageRoutes from "./routes/imageRoutes";
import practiceRoutes from "./routes/practiceRoutes";
import libraryRoutes from "./routes/libraryRoutes";
import docsRoutes from "./routes/docsRoutes";
import studentAssignmentRoutes from "./routes/studentAssignmentRoutes";
import assignmentRoutes from "./routes/assignmentRoutes";
import usageRoutes from "./routes/usageRoutes";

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
app.use(express.json({ limit: '256kb', reviver: (_key, value) => (typeof value === 'string' ? storable(value) : value) }));
app.use(express.urlencoded({ extended: false, limit: '256kb' }));

// Global rate limiting, 300 requests per 15 minutes per IP. The budget is sized for
// several hosts sharing one school or office address. Credential guessing has its own
// stricter, failure-only limiters on the auth routes.
const globalLimiter = rateLimit({
  ...sharedLimiterOptions("global"),
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
  // Homework students share a school address, so they have their own limits (see rateLimiter.ts).
  // So do question pictures, which every player in the room loads, the public library, and the page that asks every
  // second or so whether a quiz is ready.
  skip: (req) => /^\/(a|practice)(\/|$)/.test(req.path) || (req.method === "GET" && /^\/(images|library|jobs)(\/|$)/.test(req.path)),
});
app.use("/api", globalLimiter);

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/quizzes", quizRoutes);
app.use("/api/game", gameRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/docs", docsRoutes);
app.use("/api/images", imageRoutes);
app.use("/api/library", libraryRoutes);
app.use("/api/practice", practiceRoutes);
app.use("/api/a", studentAssignmentRoutes);
app.use("/api/assignments", assignmentRoutes);
app.use("/api/usage", usageRoutes);

// Liveness: the process is up and serving HTTP. Says nothing about dependencies.
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString(), instance: INSTANCE_ID });
});

// Readiness: games can only run if both data stores answer. Orchestrators should
// route traffic on this endpoint and restart on /health.
const within = <T,>(work: Promise<T>, ms: number) => Promise.race([
  work,
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms).unref()),
]);
app.get("/ready", async (_req, res) => {
  const probe = async (check: () => Promise<unknown>) => {
    try { await within(check(), 2000); return "up"; } catch { return "down"; }
  };
  const [postgres, redisStatus] = await Promise.all([
    probe(() => pool.query("SELECT 1")),
    probe(() => redis.ping()),
  ]);
  const ready = postgres === "up" && redisStatus === "up";
  res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable", postgres, redis: redisStatus });
});

// Operational counters (scheduler lateness, stalled sessions, retries). Disabled unless METRICS_TOKEN is set,
// then readable only with that bearer token. Contains no participant data.
const metricsGuard: express.RequestHandler = (req, res, next) => {
  const token = process.env.METRICS_TOKEN;
  if (!token) { res.status(404).json({ error: "Route not found." }); return; }
  if (req.headers.authorization !== `Bearer ${token}`) { res.status(401).json({ error: "Unauthorized." }); return; }
  next();
};
app.get("/metrics", metricsGuard, (_req, res) => { res.status(200).json(snapshot()); });
// The same data in Prometheus text format. Point a scraper here with the bearer token.
app.get("/metrics/prometheus", metricsGuard, (_req, res) => {
  res.status(200).set("Content-Type", "text/plain; version=0.0.4; charset=utf-8").send(prometheusText());
});

// 404 Handler — catches any unknown routes
app.use((_req, res) => {
  res.status(404).json({ error: "Route not found." });
});

const handleError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status === 413 ? 413 : err.status === 400 ? 400 : 500;
  if (status === 500) logger.error('http_unhandled_error', { err });
  res.status(status).json({ error: status === 413 ? 'Request is too large.' :
    status === 400 ? 'Invalid request body.' : 'Internal server error.' });
};
app.use(handleError);
export default app;
