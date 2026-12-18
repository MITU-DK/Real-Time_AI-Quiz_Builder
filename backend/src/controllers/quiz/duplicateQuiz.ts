import { Request, Response } from "express";
import { parseId } from "../../schemas/params";
import { copyQuiz } from "./copyQuiz";

// POST /api/quizzes/:id/duplicate — an independent copy in the same library.
export const duplicateQuiz = async (req: Request, res: Response): Promise<void> => {
  const quizId = parseId(req.params.id);
  if (quizId === null) { res.status(400).json({ error: "Invalid quiz ID." }); return; }
  const quiz = await copyQuiz(quizId, req.user!.userId, "own");
  if (!quiz) { res.status(404).json({ error: "Quiz not found." }); return; }
  res.status(201).json({ quiz });
};
