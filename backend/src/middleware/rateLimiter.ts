import rateLimit from 'express-rate-limit';
import { sharedLimiterOptions } from './rateLimitStore';

// Limit quiz generation to 5 requests per 5 minutes per IP
export const quizGenerationLimiter = rateLimit({
  ...sharedLimiterOptions('generate'),
  windowMs: 5 * 60 * 1000,
  max: 5,
  message: {
    error: 'Too many quizzes generated from this IP, please try again in 5 minutes.'
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});

// The page asks every 1.5 seconds while a quiz is written, so one quiz can take a hundred requests.
export const jobLimiter = rateLimit({
  ...sharedLimiterOptions('job'),
  windowMs: 15 * 60 * 1000,
  max: 3000,
  message: { error: 'Too many requests from this network. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Writing a weak-spots summary is one small AI call; 10 per 5 minutes per IP leaves room for regenerating a few times.
export const summaryLimiter = rateLimit({
  ...sharedLimiterOptions('summary'),
  windowMs: 5 * 60 * 1000,
  max: 10,
  message: { error: 'Too many summaries requested from this IP, please try again in 5 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Rewriting one question of a draft: a small call, and a teacher may ask for several in a row.
export const regenerateLimiter = rateLimit({
  ...sharedLimiterOptions('regenerate'),
  windowMs: 5 * 60 * 1000,
  max: 20,
  message: { error: 'Too many rewrites requested from this IP, please try again in 5 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Pictures are fetched once per player and then cached, and a whole class shares one school address.
export const imageViewLimiter = rateLimit({
  ...sharedLimiterOptions('image-view'),
  windowMs: 15 * 60 * 1000,
  max: 6000,
  message: { error: 'Too many requests from this network. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// The library is public and searched while typing, so it does not use up the budget a school shares for everything else.
export const libraryLimiter = rateLimit({
  ...sharedLimiterOptions('library'),
  windowMs: 15 * 60 * 1000,
  max: 900,
  message: { error: 'Too many searches from this network. Please try again in a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const libraryCopyLimiter = rateLimit({
  ...sharedLimiterOptions('library-copy'),
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: { error: 'Too many copies from this network. Please try again in a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const emailOf = (body: unknown) => {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 255) : '';
};

// Credential guessing is bounded per account and per IP. Only failed attempts
// count, so a classroom of teachers behind one Wi-Fi address can all sign in
// and a successful login or page refresh never consumes the budget.
export const loginAccountLimiter = rateLimit({
  ...sharedLimiterOptions('login-account'),
  windowMs: FIFTEEN_MINUTES,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${emailOf(req.body)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many failed sign-in attempts for this account. Please wait 15 minutes.' },
});

export const loginIpLimiter = rateLimit({
  ...sharedLimiterOptions('login-ip'),
  windowMs: FIFTEEN_MINUTES,
  max: 100,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many failed sign-in attempts from this network. Please wait 15 minutes.' },
});

export const registerLimiter = rateLimit({
  ...sharedLimiterOptions('register'),
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many accounts created from this network. Please try again later.' },
});

// Homework students have no account and a whole class shares one school address, so the per-address budget is
// generous; the strict limits are per attempt token (one runaway client) and on starting attempts.
export const studentIpLimiter = rateLimit({
  ...sharedLimiterOptions('student-ip'),
  windowMs: FIFTEEN_MINUTES,
  max: 3000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests from this network. Please try again later.' },
});

export const attemptStartLimiter = rateLimit({
  ...sharedLimiterOptions('attempt-start'),
  windowMs: FIFTEEN_MINUTES,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts started from this network. Please try again later.' },
});

// One student's browser, known by the token it sends.
const perStudent = (name: string, headerName: string) => rateLimit({
  ...sharedLimiterOptions(name),
  windowMs: 60 * 1000,
  max: 120,
  keyGenerator: (req) => {
    const token = req.header(headerName);
    return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? token : `ip:${req.ip}`;
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Slow down a little.' },
});

export const attemptTokenLimiter = perStudent('attempt-token', 'x-attempt-token');
export const practiceLimiter = perStudent('practice', 'x-practice-token');
