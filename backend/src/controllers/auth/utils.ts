import jwt from "jsonwebtoken";
import { JwtPayload } from "../../types";

export const signToken = (userId: number, email: string): string => {
  const secret = process.env.JWT_SECRET!;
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
