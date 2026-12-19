import { logger } from '../../services/logger';
import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import pool from "../../db/pool";
import { LoginRequestBody, UserRow } from "../../types";
import { MAX_PASSWORD_BYTES, signToken } from "./utils";

// Compared against when the address is unknown, so that both answers take the same time. It must be a complete hash with
// the same cost as a real one (nobody knows its password): bcrypt returns at once for a malformed one.
const NOBODY = "$2a$12$siHmGAGCVE.WYz0H0siCRuOrcBSee965lm2Dknd/LN.hkFnQnGKju";

export const login = async (req: Request, res: Response): Promise<void> => {
  const { email: rawEmail, password } = (req.body ?? {}) as Partial<LoginRequestBody>;
  // Sign-in only canonicalizes. Shape rules apply at registration, so older accounts stay reachable.
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";

  if (!email || email.length > 255 || typeof password !== "string" || !password || Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    res.status(400).json({ error: "email and password are required." });
    return;
  }

  try {
    const result = await pool.query<UserRow>(
      "SELECT * FROM users WHERE email = $1", [email]);

    const user = result.rows[0]; //Every row returned = UserRow object.

    const isValid = await bcrypt.compare(password, user?.password_hash ?? NOBODY);

    if (!user || !isValid) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const token = signToken(user.id, user.email);

    res.status(200).json({
      message: "Login successful.",
      token,
      user: {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
      },
    });
  }
  catch (error) {
    logger.error('login_failed', { err: error });
    res.status(500).json({ error: "Internal server error." });
  }
};
