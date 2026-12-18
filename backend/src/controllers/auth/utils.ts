import jwt from "jsonwebtoken";
import { JwtPayload } from "../../types";

// Fail at boot rather than on the first sign-in after the account row already exists.
export const assertAuthConfig = (): void => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set.');
  if (process.env.NODE_ENV === 'production' && secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// One canonical form for every lookup and insert, so "Ann@x.com " and "ann@x.com" are the same account.
export const normalizeEmail = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 255 && EMAIL_PATTERN.test(email) ? email : null;
};

// bcrypt ignores everything past 72 bytes, so longer inputs would silently weaken the password.
export const MAX_PASSWORD_BYTES = 72;

export const signToken = (userId: number, email: string): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set.');
  const expiresIn = process.env.JWT_EXPIRES_IN || "7d";
  const payload: JwtPayload = { userId, email };
  return jwt.sign(payload as object, secret, { expiresIn } as jwt.SignOptions);
};

export const verifyHostToken = (token: unknown): JwtPayload & { exp: number } => {
  const secret = process.env.JWT_SECRET;
  if (!secret || typeof token !== "string") throw new Error("Missing host credential.");

  const claims = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (typeof claims === "string" || !Number.isSafeInteger(claims.userId) ||
      claims.userId <= 0 || typeof claims.email !== "string" || typeof claims.exp !== "number") {
    throw new Error("Invalid host credential.");
  }
  return { userId: claims.userId, email: claims.email, exp: claims.exp };
};
