import { logger } from '../../services/logger';
import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import pool from "../../db/pool";
import { cleanName } from "../../schemas/text";
import { RegisterRequestBody, UserRow } from "../../types";
import { MAX_PASSWORD_BYTES, normalizeEmail, signToken } from "./utils";

export const register = async (req: Request, res: Response): Promise<void> => {
  const { email: rawEmail, password, display_name: rawName } = (req.body ?? {}) as Partial<RegisterRequestBody>;
  const email = normalizeEmail(rawEmail);
  const display_name = cleanName(rawName, Infinity);

  if (!email || typeof password !== "string" || !display_name) {
    res.status(400).json({ error: "A valid email, password and display name are required." });
    return;
  }
  if (display_name.length > 100) {
    res.status(400).json({ error: "Display name must be 100 characters or fewer." });
    return;
  }
  if (password.trim().length < 8) { // spaces at either end do not count, so "        " is not a password
    res.status(400).json({ error: "Password must be at least 8 characters, not counting spaces at the start or end." });
    return;
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    res.status(400).json({ error: "Password must be at most 72 bytes." });
    return;
  }

  try {
    const password_hash = await bcrypt.hash(password, 12);  //salt = 12

    const result = await pool.query<UserRow>(
      `INSERT INTO users (email, password_hash, display_name)
       VALUES ($1, $2, $3)
       RETURNING id, email, display_name, created_at`, [email, password_hash, display_name]
    );

    const newUser = result.rows[0];
    const token = signToken(newUser.id, newUser.email);

    res.status(201).json({
      message: "Account created successfully.",
      token,
      user: {
        id: newUser.id,
        email: newUser.email,
        display_name: newUser.display_name,
      },
    });
  } catch (error: any) {
    // Two concurrent sign-ups for one address both pass the check above. The UNIQUE index decides.
    if (error?.code === "23505") {
      res.status(409).json({ error: "An account with this email already exists." });
      return;
    }
    logger.error('register_failed', { err: error });
    res.status(500).json({ error: "Internal server error." });
  }
};
