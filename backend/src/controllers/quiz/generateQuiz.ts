import { validText, validCount, validDifficulty } from '../../schemas/quizValidation';
import { Request, Response } from 'express';
import { generateQuiz } from '../../services/ai.service';

// POST /api/quizzes/generate
// Accepts a topic and difficulty, calls the Groq AI service, and returns
// the generated quiz JSON for the host to review before saving.
export const generateQuizController = async (req: Request, res: Response): Promise<void> => {

  const { topic, difficulty, numQuestions = 5 } = req.body ?? {};

  if (!validText(topic, 255) || !validDifficulty(difficulty) || !validCount(numQuestions)) {
    res.status(400).json({ error: 'Use a topic of up to 255 characters, a valid difficulty and 1–20 questions.' });
    return;
  }


  try {
    const quizData = await generateQuiz(topic, difficulty, numQuestions);
    res.status(201).json(quizData);
  } catch (error: any) {
    console.error('[generateQuizController] Error:', error);
    res.status(502).json({ error: 'The provider could not produce a valid quiz. Please try again.' });
  }

};
